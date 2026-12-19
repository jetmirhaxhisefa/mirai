#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { newProbeHome } from './home.mjs';

// Unit 51f's login probe: the real login check (`mirai setup done verify-app`'s proveLogin) on a
// throwaway clone of the sample app, in a probe home under ~/.mirai-probes-u51f-*, with MIRAI's
// real executor, your Docker and the Playwright container's real browser. No model, no Claude
// token, no key of yours.
//   p1: the seeded user logs in.
//   p2: the playwright service's password variable holds a wrong value: refused by the app, said so.
//   p3: no password variable: said before anything starts.
//   caffeinate -i node test/probes/login51f-probes.js [--keep]

const { init } = await import('../../src/install/init.js');
const { createKeyPair, writePublicKeyFile } = await import('../../src/sign/keys.js');
const { openStore } = await import('../../src/store/home.js');
const { runTest } = await import('../../src/tests/run.js');
const { projectInputs } = await import('../../src/install/render.js');
const { proveLogin } = await import('../../src/setup/login-proof.js');

const REAL_HOME = process.env.HOME;
const APP = join(REAL_HOME, 'Projects', 'mirai-sample-app');
const SOCKET = join(REAL_HOME, '.docker', 'run', 'docker.sock');
const keep = process.argv.includes('--keep');
let ok = true;
const check = (what, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${what}${!cond && detail ? `\n      ${String(detail).split('\n').join('\n      ')}` : ''}`);
  if (!cond) ok = false;
};

const workdir = realpathSync(newProbeHome('u51f', { base: REAL_HOME }));
try {
  mkdirSync(join(workdir, 'home', '.config', 'mirai'), { recursive: true, mode: 0o700 });
  const home = realpathSync(join(workdir, 'home'));
  const gitEnv = { PATH: '/usr/bin:/bin', HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  const env = { PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, USER: process.env.USER, LANG: 'C' };
  writeFileSync(join(home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "MIRAI Probe"\nauthor_email = "probe@example.invalid"\n', { mode: 0o600 });
  mkdirSync(join(home, '.docker', 'run'), { recursive: true });
  if (existsSync(SOCKET)) symlinkSync(SOCKET, join(home, '.docker', 'run', 'docker.sock'));
  const root = join(workdir, 'app');
  execFileSync('/usr/bin/git', ['clone', '--quiet', '--no-local', '--branch', 'main', APP, root], { env: gitEnv });
  const git = (...a) => execFileSync('/usr/bin/git', ['-c', 'user.email=p@example.invalid', '-c', 'user.name=p', ...a], { cwd: root, env: gitEnv }).toString();
  git('remote', 'remove', 'origin');
  init({ cwd: root, env, refresh: true });
  const key = createKeyPair(env);
  writePublicKeyFile(root, key.keyId, key.publicPem);
  rmSync(join(root, '.mirai', 'custom'), { recursive: true, force: true });
  mkdirSync(join(root, '.mirai', 'context'), { recursive: true });
  writeFileSync(join(root, '.mirai', 'context', 'feature-map.md'), readFileSync(new URL('../../registry/examples/context/feature-map.md', import.meta.url), 'utf8'));
  git('add', '-A');
  git('commit', '-qm', 'probe: this MIRAI and the example feature map');
  openStore({ cwd: root, env });

  const prove = () => proveLogin({ cwd: root, env, root, config: projectInputs(root).config, run: (o) => runTest({ ...o, docker: { socket: SOCKET } }), say: (l) => console.log(`      ${l}`) });
  const compose = join(root, 'docker-compose.yml');
  const original = readFileSync(compose, 'utf8');
  const commit = (text, msg) => {
    writeFileSync(compose, text);
    git('commit', '-qam', msg);
  };

  const p1 = await prove();
  check('p1: the seeded test user logs in, in a fresh test copy (real browser)', p1.ok && !p1.skipped, JSON.stringify(p1));

  const wrong = original.replace(/^(\s+E2E_PASSWORD:).*$/m, '$1 not-the-password');
  commit(wrong, 'probe: a wrong password in the playwright service');
  const p2 = await prove();
  check('p2: a login the app rejects is refused, with what to look at', !p2.ok && /refused the login|still asks for the password/.test(p2.why), JSON.stringify(p2));

  commit(original.replace(/^\s+E2E_PASSWORD:.*\n/m, ''), 'probe: no password variable');
  const p3 = await prove();
  check('p3: no password variable is said before anything starts, with what to add', !p3.ok && /has no variable with the test user's password/.test(p3.why), JSON.stringify(p3));
} finally {
  if (keep) console.log(`kept: ${workdir}`);
  else {
    execFileSync('/bin/chmod', ['-R', 'u+rwX', workdir]);
    rmSync(workdir, { recursive: true, force: true });
  }
}
console.log(ok ? 'login51f: ok' : 'login51f: FAILED');
process.exit(ok ? 0 : 1);
