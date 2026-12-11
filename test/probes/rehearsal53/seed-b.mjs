// seed-b.mjs <work> (R10): laptop B's developer key (committed on main next to A's, pushed; A's main
// follows), and SAMPLE-95/96 moved to ready-for-dev in B's own store with it (a stand-in for B's
// `mirai approve`). Run with B's env, after `mirai init --join` in B's repo (B's store).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const work = process.argv[2];
const env = JSON.parse(readFileSync(join(work, 'b', 'env.json'), 'utf8'));
const envA = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
process.env.TMPDIR = env.TMPDIR;
const root = join(work, 'b', 'repo');
const gitEnv = (home) => ({ PATH: '/usr/bin:/bin', HOME: home, GIT_CONFIG_NOSYSTEM: '1' });
const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: gitEnv(env.HOME) }).toString().trim();
const { createKeyPair, writePublicKeyFile } = await import(`${WT}/src/sign/keys.js`);
const { existsSync } = await import('node:fs');
const made = existsSync(join(env.HOME, '.config', 'mirai', 'keys')) || git('log', '--format=%s', '-1') === 'laptop B\'s developer key';
const k = made ? { keyId: '(made before)' } : createKeyPair(env);
if (!made) {
  writePublicKeyFile(root, k.keyId, k.publicPem);
  git('add', '-A');
  git('commit', '-qm', 'laptop B\'s developer key');
}
git('push', '-q', join(work, 'host.git'), 'HEAD:main');
git('update-ref', 'refs/remotes/origin/main', 'HEAD');
const gitA = (...a) => execFileSync('/usr/bin/git', a, { cwd: join(work, 'repo'), env: gitEnv(envA.HOME) }).toString().trim();
gitA('fetch', '-q', join(work, 'host.git'), 'main:refs/remotes/origin/main');
if (gitA('symbolic-ref', '--short', 'HEAD') === 'main') gitA('merge', '-q', '--ff-only', 'refs/remotes/origin/main');
else gitA('update-ref', 'refs/heads/main', 'refs/remotes/origin/main');
const { openStore } = await import(`${WT}/src/store/home.js`);
const { loadSigner } = await import(`${WT}/src/sign/signer.js`);
const { signHumanMove, readTicketStatus } = await import(`${WT}/src/store/tickets.js`);
const store = openStore({ cwd: root, env });
const signer = loadSigner(env, store);
for (const id of ['SAMPLE-95', 'SAMPLE-96']) {
  const cur = readTicketStatus(store, id)?.status ?? null;
  if (cur?.state !== 'ready-for-dev') signHumanMove(store, signer, { ticket: id, state: 'ready-for-dev' }, { expectSeq: cur?.seq ?? null });
}
console.log(`laptop B: key ${k.keyId} on main ${git('rev-parse', '--short', 'HEAD')}; SAMPLE-95, -96 ready-for-dev in B's store`);
