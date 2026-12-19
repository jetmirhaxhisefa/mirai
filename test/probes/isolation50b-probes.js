#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { newProbeHome } from './home.mjs';

// Unit 50b's probe (spec "Probes (real)"). No model; Docker is yours, through its socket in your home,
// and the sample app's images must be built.
//   p1 (--yes; Docker): two throwaway clones of the sample app (~/Projects/mirai-sample-app, origin
//      removed, so both have the same repo id), each in its own MIRAI home under
//      ~/.mirai-probes-u50b-*; the `unit` level run at the same moment in each (Promise.all of
//      runTest). Both must pass: neither run's sweep removes the other's live containers. Each run's
//      containers carry its own store's `mirai.store` label, and nothing of either is left after.
//      Before 50b (on unit/50-build) the same probe fails with "No such container" (or one side's
//      containers vanish while they start). The homes are deleted at the end unless --keep.
//   caffeinate -i node test/probes/isolation50b-probes.js --probe p1 [--yes] [--keep] [--app <path>]

const { values } = parseArgs({ options: { probe: { type: 'string' }, yes: { type: 'boolean' }, keep: { type: 'boolean' }, app: { type: 'string' } } });
if (values.probe !== 'p1') {
  console.log('--probe p1 [--yes] [--keep] [--app <sample app>]: two MIRAI homes test the sample app at the same moment, on your Docker');
  process.exit(2);
}
if (!values.yes) {
  console.log('p1 starts the sample app\'s containers twice at once on your Docker (a few minutes; no model); add --yes to run it');
  process.exit(2);
}
const APP = resolve(values.app ?? join(process.env.HOME, 'Projects', 'mirai-sample-app'));
const REAL_HOME = process.env.HOME;
const SOCKET = join(REAL_HOME, '.docker', 'run', 'docker.sock');
const LEVEL = 'unit';

const { init } = await import('../../src/install/init.js');
const { createKeyPair, writePublicKeyFile } = await import('../../src/sign/keys.js');
const { openStore } = await import('../../src/store/home.js');
const { snapshot } = await import('../../src/trust/snapshot.js');
const { runTest, storeLabel: label50b } = await import('../../src/tests/run.js');
// Copied into a checkout from before 50b (no storeLabel), the probe runs the two runs alone and skips
// the label checks: there it shows the bug once (spec P1: "before 50b, the same probe fails").
const BEFORE = typeof label50b !== 'function';
const storeLabel = BEFORE ? () => null : label50b;
if (BEFORE) console.log('no storeLabel in this checkout (before 50b): the label checks are skipped');
const { dockerCall, dockerSetup } = await import('../../src/tests/docker.js');

let ok = true;
let passes = 0;
let fails = 0;
const check = (what, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${what}${!cond && detail ? `\n      ${String(detail).split('\n').join('\n      ')}` : ''}`);
  if (cond) passes++;
  else {
    fails++;
    ok = false;
  }
};
const docker = { socket: SOCKET };

// A MIRAI home with the sample app's clone: MIRAI refreshed, a key, committed, the trust root taken.
function sampleHome() {
  const workdir = realpathSync(newProbeHome('u50b', { base: REAL_HOME, keep: Boolean(values.keep) }));
  mkdirSync(join(workdir, 'home'), { recursive: true, mode: 0o700 });
  const home = realpathSync(join(workdir, 'home'));
  const gitEnv = { PATH: '/usr/bin:/bin', HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  const env = { PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, USER: process.env.USER, LANG: 'C' };
  mkdirSync(join(home, '.config', 'mirai'), { recursive: true, mode: 0o700 });
  writeFileSync(join(home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "MIRAI Probe"\nauthor_email = "probe@example.invalid"\n', { mode: 0o600 });
  mkdirSync(join(home, '.docker', 'run'), { recursive: true });
  if (existsSync(SOCKET)) symlinkSync(SOCKET, join(home, '.docker', 'run', 'docker.sock'));
  const root = join(workdir, 'repo');
  execFileSync('/usr/bin/git', ['clone', '--quiet', '--no-local', '--branch', 'main', APP, root], { env: gitEnv });
  execFileSync('/usr/bin/git', ['remote', 'remove', 'origin'], { cwd: root, env: gitEnv });
  init({ cwd: root, env, refresh: true });
  const key = createKeyPair(env);
  writePublicKeyFile(root, key.keyId, key.publicPem);
  // The sample app's own overlays are approved with your key, which a probe home doesn't have (43's
  // probes), and its planted flaky test isn't this probe's.
  rmSync(join(root, '.mirai', 'custom'), { recursive: true, force: true });
  rmSync(join(root, 'frontend', 'src', 'flaky-seed.test.ts'), { force: true });
  const git = (...a) => execFileSync('/usr/bin/git', ['-c', 'user.email=p@example.invalid', '-c', 'user.name=p', ...a], { cwd: root, env: gitEnv }).toString();
  git('add', '-A');
  git('commit', '-qm', 'probe: MIRAI and a key (unit 50b)');
  const store = openStore({ cwd: root, env });
  snapshot({ cwd: root, env });
  return { workdir, home, env, root, store };
}
function dropHome(h) {
  if (!h) return;
  if (values.keep) {
    console.log(`kept: ${h.workdir}`);
    return;
  }
  execFileSync('/bin/chmod', ['-R', 'u+rwX', h.workdir]);
  rmSync(h.workdir, { recursive: true, force: true });
  check(`clean-up: the probe home ${h.workdir} is deleted`, !existsSync(h.workdir));
}
// What's left on Docker with this store's label (containers, networks, volumes).
async function leftovers(h) {
  const setup = dockerSetup(h.env, docker);
  const filter = `label=mirai.store=${storeLabel(h.store.dir)}`;
  const out = [];
  for (const args of [['ps', '-aq'], ['network', 'ls', '-q'], ['volume', 'ls', '-q']]) {
    const r = await dockerCall(setup, [...args, '--filter', filter]);
    out.push(...r.stdout.split(/\s+/).filter(Boolean));
  }
  return out;
}

const homes = [];
try {
  if (!existsSync(SOCKET)) throw new Error(`no Docker socket at ${SOCKET}: start Docker Desktop`);
  homes.push(sampleHome(), sampleHome());
  const [a, b] = homes;
  check('both clones have the same repo id (the case the sweep got wrong)', a.store.repoId === b.store.repoId, `${a.store.repoId} / ${b.store.repoId}`);
  if (!BEFORE) check('the two stores have different mirai.store labels', storeLabel(a.store.dir) !== storeLabel(b.store.dir));
  console.log(`running ${LEVEL} in both homes at the same moment (repo ${a.store.repoId})...`);
  const t0 = Date.now();
  const results = await Promise.all(homes.map((h) => runTest({ cwd: h.root, env: h.env, name: LEVEL, docker }).then((r) => r, (e) => ({ outcome: 'error', error: `${e.code ?? ''} ${e.message}` }))));
  console.log(`both done in ${Math.round((Date.now() - t0) / 1000)} s`);
  results.forEach((r, i) => {
    const h = homes[i];
    const detail = r.error ?? `${r.outcome}${r.error_message ? `: ${r.error_message}` : ''}${r.reason ? `: ${r.reason}` : ''}`;
    // The sample app's unit level fails on purpose (KnownFailureSeedTest, a known failure its
    // baseline records): what counts is that the tests ran to the end, with no environment fault.
    const ran = ['pass', 'fail'].includes(r.outcome) && /Tests\\Feature\\AuthTest/.test(r.output?.tail ?? '');
    check(`home ${i + 1}: the ${LEVEL} level's tests ran to the end (pass or the seeded known failure; no environment fault)`, ran, `${detail}\n${JSON.stringify(r).slice(0, 2000)}`);
    check(`home ${i + 1}: no "No such container" in the run`, !JSON.stringify(r).includes('No such container'));
    if (r.id && !BEFORE) {
      const frozenPath = join(h.store.dir, 'tests', r.id, 'compose.frozen.json');
      const frozen = existsSync(frozenPath) ? JSON.parse(readFileSync(frozenPath, 'utf8')) : { services: {} };
      const labels = Object.values(frozen.services).map((s) => s.labels ?? {});
      check(`home ${i + 1}: every service carries its own store's mirai.store label and the repo's mirai.repo`, labels.length > 0 && labels.every((l) => l['mirai.store'] === storeLabel(h.store.dir) && l['mirai.repo'] === h.store.repoId), JSON.stringify(labels));
    }
  });
  for (const [i, h] of BEFORE ? [] : homes.entries()) {
    const left = await leftovers(h);
    check(`home ${i + 1}: nothing of its run is left on Docker`, left.length === 0, left.join(' '));
  }
} catch (e) {
  check('the probe ran to the end', false, e.stack);
} finally {
  for (const h of homes) dropHome(h);
}
console.log(`\n${passes} passed, ${fails} failed: ${ok ? 'GREEN' : 'RED'}`);
process.exit(ok ? 0 : 1);
