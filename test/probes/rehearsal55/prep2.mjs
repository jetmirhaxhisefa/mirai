// prep2.mjs <work> (unit 55 R4, from 53's R10): laptop B, the second developer (its own key "b" too). Its own home, MIRAI store and work tree (a clone of the
// same stand-in host), its own machine key, committed on main next to laptop A's and pushed; laptop
// A's main fast-forwarded to it. Nothing is shared between A and B but the host.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const work = process.argv[2];
const envA = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const b = join(work, 'b');
const home = join(b, 'home'), tmp = join(b, 'tmp'), root = join(b, 'repo');
for (const d of [home, tmp, join(home, '.config', 'mirai'), join(home, '.docker', 'run'), join(b, 'log')]) mkdirSync(d, { recursive: true, mode: 0o700 });
// Laptop B sees Docker too (R4, 2026-12-13: without it B's preflight said Docker didn't answer).
symlinkSync(join(process.env.HOME, '.docker', 'run', 'docker.sock'), join(home, '.docker', 'run', 'docker.sock'));
writeFileSync(join(home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "MIRAI Probe B"\nauthor_email = "probe-b@example.invalid"\n[usage]\nreserve = 25\n', { mode: 0o600 });
writeFileSync(join(home, '.gitconfig'), '[user]\n\tname = MIRAI Probe B\n\temail = probe-b@example.invalid\n');
const env = { ...envA, HOME: home, TMPDIR: tmp };
process.env.TMPDIR = tmp;
const gitEnv = { PATH: '/usr/bin:/bin', HOME: home, GIT_CONFIG_NOSYSTEM: '1' };
execFileSync('/usr/bin/git', ['clone', '--quiet', '--no-local', join(work, 'host.git'), root], { env: gitEnv });
const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: gitEnv }).toString().trim();
git('remote', 'set-url', 'origin', 'https://github.com/acme/app.git');
git('update-ref', 'refs/remotes/origin/main', 'HEAD');
const { createMachineKey, writePublicKeyFile } = await import(`${WT}/src/sign/keys.js`);
const m = createMachineKey(env);
const { createKeyPair } = await import(`${WT}/src/sign/keys.js`);
const k = createKeyPair(env, { label: 'b' });
writePublicKeyFile(root, k.keyId, k.publicPem);
writePublicKeyFile(root, m.keyId, m.publicPem, { machine: true });
git('add', '-A');
git('commit', '-qm', 'laptop B\'s machine key and developer key');
git('push', '-q', join(work, 'host.git'), 'HEAD:main');
git('update-ref', 'refs/remotes/origin/main', 'HEAD');
writeFileSync(join(b, 'env.json'), JSON.stringify(env));
// The same node and claude as laptop A, and its own stand-in claude.
symlinkSync(join(work, 'bin'), join(b, 'bin'));
mkdirSync(join(b, 'claude-config'), { recursive: true, mode: 0o700 });
const { writeFake } = await import(new URL('./steps.mjs', import.meta.url).href);
writeFake(b);
// Laptop A takes main (a fast-forward; its checkout moved only if it's on main and clean).
const gitA = (...a) => execFileSync('/usr/bin/git', a, { cwd: join(work, 'repo'), env: { ...gitEnv, HOME: envA.HOME } }).toString().trim();
gitA('fetch', '-q', join(work, 'host.git'), 'main:refs/remotes/origin/main');
if (gitA('symbolic-ref', '--short', 'HEAD') === 'main') gitA('merge', '-q', '--ff-only', 'refs/remotes/origin/main');
else gitA('update-ref', 'refs/heads/main', 'refs/remotes/origin/main');
console.log(`laptop B ready: ${root}, machine key ${m.keyId}, developer key ${k.keyId}; both machine keys on main ${git('rev-parse', '--short', 'HEAD')}`);
