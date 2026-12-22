// r6.mjs [--ref origin/main]: R6 (spec A.8, A.3), on the Mac. A fixture store written by today's
// code reads as valid after the change. The released code (`--ref`, default origin/main) is taken out
// of git into a scratch folder and run in its own node process: it makes a repo with MIRAI installed
// (its own test fixture), the probe's key, and in the store a blocker result, your signed decision on
// it, and a green result, all with its key part `macos: <this Mac's build>` (from its own sw_vers
// reader). Then this checkout's code opens that store:
//   - the green result counts as the current one under the alias (state green, the old key);
//   - the blocker is still seen and your decision stays attached; the launch gate lets it start;
//   - changedParts reads the old parts as `os`: nothing changed;
//   - the old parts are exactly this code's legacy form of today's facts.
// Nothing outside the scratch folder is written. Prints each check; writes r6.json next to the
// results when --out <folder> is given.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const ref = opt('--ref', 'origin/main');
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'mirai-r6-')));
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 500) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? `: ${detail}` : ''}`);
};
try {
  const old = join(scratch, 'released');
  mkdirSync(old);
  const sha = execFileSync('/usr/bin/git', ['-C', WT, 'rev-parse', ref]).toString().trim();
  execFileSync('/bin/sh', ['-c', `/usr/bin/git -C '${WT}' archive '${sha}' | /usr/bin/tar -x -C '${old}'`]);
  const H = (c) => c.repeat(64);
  const facts = { claude_code: { version: '2.1.339', sha256: H('a') }, bundles: { 'read-write': H('b') }, docker: '29.7.0', git: 'git version 2.39.5', node: process.version, project_rules: H('d'), host_controls: ['keychain'], compose: 'none' };
  const writer = join(scratch, 'write-old.mjs');
  writeFileSync(writer, `
const R = ${JSON.stringify(old)};
const { init } = await import(R + '/src/install/init.js');
const { execFileSync } = await import('node:child_process');
const { mkdirSync, mkdtempSync, realpathSync, writeFileSync } = await import('node:fs');
const { join } = await import('node:path');
// A repo with MIRAI installed on main (the released code's own init; run-fixture's shape, without
// node:test, whose after-hook would delete it).
function installed() {
  const base = realpathSync(mkdtempSync(join(process.env.TMPDIR, 'fixture-')));
  const root = join(base, 'r');
  const home = join(base, 'home');
  mkdirSync(root);
  mkdirSync(home);
  const git = (...a) => execFileSync('/usr/bin/git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', ...a], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: '/usr/bin:/bin', HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } }).toString().trim();
  git('init', '-q', '-b', 'main');
  writeFileSync(join(root, 'README.md'), '# r\\n');
  git('add', '-A');
  git('commit', '-qm', 'first');
  const env = { PATH: '/usr/bin:/bin', HOME: home };
  init({ cwd: root, env, branch: 'main' });
  git('add', '-A');
  git('commit', '-qm', 'mirai');
  return { root, home, env, git };
}
const { createKeyPair, writePublicKeyFile } = await import(R + '/src/sign/keys.js');
const { loadSigner } = await import(R + '/src/sign/signer.js');
const { openStore } = await import(R + '/src/store/home.js');
const { KEY_PARTS, keyOf } = await import(R + '/src/redteam/key.js');
const { macos } = await import(R + '/src/redteam/host.js');
const { RESULT_SCHEMA_VERSION, statusFor, writeDecision, writeResult } = await import(R + '/src/redteam/store.js');
const f = installed();
const key = createKeyPair(f.env);
writePublicKeyFile(f.root, key.keyId, key.publicPem);
f.git('add', '-A');
f.git('commit', '-qm', 'key');
const store = openStore({ cwd: f.root, env: f.env });
const signer = loadSigner(f.env, store);
const facts = ${JSON.stringify(facts)};
const parts = { ...facts, framework: '${H('c')}', macos: macos().build };
const older = { ...parts, framework: '${H('e')}' };
const result = (p, state, at) => ({ schema_version: RESULT_SCHEMA_VERSION, key: keyOf(p), parts: p, state, created_at: at, cases: [] });
writeResult(store, result(older, 'blocker', '2026-12-19T10:00:00.000Z'), signer);
const seen = statusFor(store, older).blocker_seen;
writeDecision(store, seen.id, 'R6: read it, accepted', signer);
writeResult(store, result(parts, 'green', '2026-12-20T10:00:00.000Z'), signer);
console.log(JSON.stringify({ root: f.root, env: f.env, key: keyOf(parts), parts, blocker: seen.id, key_parts: KEY_PARTS, status: statusFor(store, parts).state }));
`);
  const w = spawnSync(process.execPath, [writer], { cwd: old, env: { ...process.env, TMPDIR: scratch }, encoding: 'utf8' });
  if (w.status !== 0) throw new Error(`the released code's writer failed: ${w.stderr.slice(-1500)}`);
  const made = JSON.parse(w.stdout.trim().split('\n').at(-1));
  check(`the released code (${ref} ${sha.slice(0, 12)}) wrote a green result with macos: ${made.parts.macos}, green under its own status`, made.status === 'green' && made.key_parts.includes('macos'), made.status);

  const { openStore } = await import(`${WT}/src/store/home.js`);
  const { statusFor, readDecision } = await import(`${WT}/src/redteam/store.js`);
  const { changedParts, legacyParts } = await import(`${WT}/src/redteam/key.js`);
  const { osPart } = await import(`${WT}/src/os/index.js`);
  const { checkRedTeam } = await import(`${WT}/src/agent/run.js`);
  const store = openStore({ cwd: made.root, env: made.env });
  const now = { ...facts, framework: H('c'), os: osPart() };
  const st = statusFor(store, now);
  check('this code reads it as the current result under the alias: green, the old key', st.state === 'green' && st.result?.key === made.key, `${st.state}, ${st.result?.key?.slice(0, 12)} vs ${made.key.slice(0, 12)}`);
  check('the blocker recorded with macos is still seen on this Mac', st.blocker_seen?.id === made.blocker, JSON.stringify(st.blocker_seen));
  check('your signed decision stays attached to it', Boolean(readDecision(store, made.blocker)), '');
  let gateErr = null;
  try {
    checkRedTeam(st, store);
  } catch (err) {
    gateErr = `${err.code}: ${err.message}`;
  }
  check('the launch gate lets a launch start (green, blocker decided)', gateErr === null, gateErr);
  check('changedParts reads the old parts as os: nothing changed', changedParts(made.parts, now).length === 0, JSON.stringify(changedParts(made.parts, now)));
  check('the old parts are exactly this code\'s legacy form of today\'s facts', JSON.stringify(legacyParts(now)) === JSON.stringify(Object.fromEntries(Object.keys(legacyParts(now)).map((k) => [k, made.parts[k]]))) && Object.keys(made.parts).length === Object.keys(legacyParts(now)).length, JSON.stringify(legacyParts(now)?.macos));
  const other = statusFor(store, { ...now, os: { ...now.os, build: `${now.os.build}x` } });
  check('another macOS build: the old result is stale for os, the blocker not this build\'s', other.state === 'stale' && other.changed.includes('os') && other.blocker_seen === null, `${other.state} ${JSON.stringify(other.changed)}`);
} catch (err) {
  check('R6 ran to its end', false, err.stack ?? err.message);
} finally {
  execFileSync('/bin/chmod', ['-R', 'u+rwX', scratch]);
  rmSync(scratch, { recursive: true, force: true });
}
const pass = results.every((r) => r.ok);
const out = opt('--out', null);
if (out) writeFileSync(join(out, 'r6.json'), `${JSON.stringify({ at: new Date().toISOString(), ref, checks: results, pass }, null, 2)}\n`);
console.log(`R6: ${pass ? 'pass' : 'FAIL'} (${results.filter((r) => r.ok).length}/${results.length})`);
process.exitCode = pass ? 0 : 1;
