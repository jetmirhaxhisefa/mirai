// Unit 57 (57-54, F189): probe homes, made and finished in one place. Every probe or rehearsal
// script that makes a `~/.mirai-probes-<kind>-*` home makes it here (a source scan in
// test/probes/home.test.js refuses one made anywhere else):
//   probeHome(kind, { base, span, keep, results }) makes the home and returns its path. A home of
//   one script (`span` false) is finished when the process exits: exit code 0 → its named result
//   files copied out, then the home deleted; any other code → kept, its path printed.
//   A rehearsal that spans scripts (`span: true`) is finished by its last script's pass:
//   finish(home, { ok, results }) copies the named result files to
//   ~/.mirai-probe-results/<kind>/<stamp>/ (outside the home), first, then deletes the home on
//   pass and keeps it on failure, printing its path.
// Before 57, every full run left its homes behind (~19 GB by 2026-12-19, F189). Node's own modules only.
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { userInfo } from 'node:os';

export const PREFIX = '.mirai-probes-';
export const RESULTS = '.mirai-probe-results';

// The real home folder (a probe may have set HOME to its own folder).
export const realHome = () => process.env.MIRAI_REAL_HOME ?? userInfo().homedir;

// The kind of a home from its name: ~/.mirai-probes-u57-r1-AbC123 → u57-r1 (a bare one: probe).
export function kindOf(home) {
  const name = basename(home);
  if (!name.startsWith(PREFIX)) return 'probe';
  const rest = name.slice(PREFIX.length);
  const at = rest.lastIndexOf('-');
  return at > 0 ? rest.slice(0, at) : 'probe';
}

const prefixOf = (kind) => (String(kind ?? '').startsWith(PREFIX) ? String(kind) : kind ? `${PREFIX}${kind}-` : PREFIX);

// Writable again (MIRAI keeps its trust trees read-only), so the home can be deleted.
function writable(path) {
  let st;
  try {
    st = lstatSync(path);
  } catch {
    return;
  }
  if (st.isSymbolicLink()) return;
  try {
    chmodSync(path, st.mode | (st.isDirectory() ? 0o700 : 0o600));
  } catch {
    // rmSync says what it couldn't delete
  }
  if (st.isDirectory()) for (const n of readdirSync(path)) writable(join(path, n));
}

const stampNow = () => new Date().toISOString().replace(/[:.]/g, '-');

// Finishes a home: the result files first (relative to the home, or absolute), then the delete on
// pass. Returns { kept, results } (`results`: the folder they went to, or null when none were named).
export function finish(home, { ok, results = [], kind = kindOf(home), base = dirname(home), stamp = stampNow(), say = (l) => process.stderr.write(`${l}\n`) } = {}) {
  let dir = null;
  const files = results.filter(Boolean);
  if (files.length) {
    dir = join(base, RESULTS, kind, stamp);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    for (const f of files) {
      const src = isAbsolute(f) ? f : join(home, f);
      if (existsSync(src) && lstatSync(src).isFile()) copyFileSync(src, join(dir, basename(src)));
      else say(`probe home: no result file ${src}`);
    }
  }
  if (!ok) {
    say(`probe home kept (a step failed): ${home}`);
    return { kept: true, results: dir };
  }
  if (!basename(home).startsWith(PREFIX)) throw new Error(`${home} isn't a probe home: nothing deleted`);
  writable(home);
  rmSync(home, { recursive: true, force: true });
  return { kept: false, results: dir };
}

// Makes a home. `span`: a rehearsal across scripts (finished by its last script); `keep`: never
// deleted (a --keep flag); `results`: the files a one-script home copies out at its exit.
export function probeHome(kind = '', { base = realHome(), span = false, keep = false, results = [] } = {}) {
  const home = mkdtempSync(join(base, prefixOf(kind)));
  if (!span) {
    process.on('exit', (code) => {
      try {
        if (keep) process.stderr.write(`probe home kept (--keep): ${home}\n`);
        else finish(home, { ok: code === 0, results, base });
      } catch (err) {
        process.stderr.write(`probe home ${home}: ${err.message}\n`);
      }
    });
  }
  return home;
}
export const newProbeHome = probeHome;
