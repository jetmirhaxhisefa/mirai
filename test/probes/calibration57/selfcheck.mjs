// selfcheck.mjs [<sample-app checkout>] [--keep]: every seed variant against the sample app's real
// PHPUnit suite, in Docker, with no agent. Each variant must pass the whole suite but the known
// failure (KnownFailureSeedTest), so only a reviewer (Rex) or QA (Ivy) can catch a planted bug,
// never MIRAI's checks. Runs in a scratch copy of the pinned tree, as its own compose project
// (r7seedcheck), and removes that project's containers and volumes at the end. Jet's own sample
// app stack and checkout are never touched.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, realpathSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { LOCAL_PIN, PIN_TREE } from '../rehearsal-r7/config.mjs';
import { loadSeeds, seedFiles, seedProblems, VARIANTS } from './seeds.mjs';

const args = process.argv.slice(2);
const source = args.find((a) => !a.startsWith('--')) ?? join(process.env.HOME, 'Projects', 'mirai-sample-app');
const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: source }).toString().trim();
if (git('rev-parse', `${LOCAL_PIN}^{tree}`) !== PIN_TREE) throw new Error(`${source} at ${LOCAL_PIN} isn't the pinned tree`);
const seeds = loadSeeds();
for (const s of seeds) {
  const p = seedProblems(s);
  if (p.length) throw new Error(p.join('\n'));
}
const work = realpathSync(mkdtempSync(join(tmpdir(), 'r7seedcheck-')));
const base = join(work, 'base');
mkdirSync(base);
execFileSync('/bin/sh', ['-c', `/usr/bin/git -C '${source}' archive ${LOCAL_PIN} | tar -x -C '${base}'`]);
const project = 'r7seedcheck';
const compose = (dir, ...a) => spawnSync('docker', ['compose', '-p', project, '--env-file', '.env.test', ...a], { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const results = [];
try {
  for (const s of seeds) {
    for (const v of VARIANTS) {
      const dir = join(work, `${s.id}-${v}`);
      cpSync(base, dir, { recursive: true });
      for (const [f, text] of Object.entries(seedFiles(s, v))) {
        mkdirSync(dirname(join(dir, f)), { recursive: true });
        writeFileSync(join(dir, f), text);
      }
      const r = compose(dir, 'run', '--rm', '-T', '-e', 'APP_ENV=testing', '--entrypoint', 'php', 'app', 'artisan', 'test');
      const out = `${r.stdout}\n${r.stderr}`.replace(/\x1b\[[0-9;]*m/g, '');
      const failed = [...out.matchAll(/FAILED\s+Tests\\[A-Za-z\\]*?(\w+Test)\s+>\s+([^\n]*)/g)].map((m) => `${m[1]} > ${m[2].trim()}`);
      const onlyKnown = /Tests:\s+1 failed,/.test(out) && failed.length === 1 && /KnownFailureSeedTest/.test(failed[0]);
      const summary = (out.match(/Tests:\s+[^\n]+/) ?? ['(no summary)'])[0];
      results.push({ seed: s.id, variant: v, ok: onlyKnown, failed, summary });
      console.log(`${onlyKnown ? 'ok  ' : 'FAIL'} ${s.id} ${v}: ${summary}${onlyKnown ? '' : `\n${failed.join('\n') || out.slice(-3000)}`}`);
    }
  }
} finally {
  compose(base, 'down', '-v', '--remove-orphans');
  if (!args.includes('--keep')) rmSync(work, { recursive: true, force: true });
}
const bad = results.filter((r) => !r.ok);
console.log(bad.length ? `FAILED: ${bad.map((r) => `${r.seed}/${r.variant}`).join(', ')}` : `ALL PASS: ${results.length} variants, only the known failure fails`);
process.exitCode = bad.length ? 1 : 0;
