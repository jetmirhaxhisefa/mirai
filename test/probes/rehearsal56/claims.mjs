// claims.mjs <work> <label> [--home b]: the developer's key claim (unit 54's `<id>.claim.json`, signed
// by the key), committed on main and pushed, as a merged `mirai key publish` leaves it. R4: the keys
// went on main before claims; publish then says "nothing to publish".
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname;
const { claimPath, makeClaim, recordText } = await import(join(WT, 'src/ci/records.js'));
const { loadSigningKey, publicPemOf, loadMachineKey } = await import(join(WT, 'src/sign/keys.js'));
const { openStore } = await import(join(WT, 'src/store/home.js'));
const [work, label, ...rest] = process.argv.slice(2);
const side = rest.includes('--home') ? join(work, rest[rest.indexOf('--home') + 1]) : work;
const env = { ...JSON.parse(readFileSync(join(side, 'env.json'), 'utf8')) };
const root = join(side, 'repo');
const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: { PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' } }).toString().trim();
git('switch', '-q', 'main');
git('fetch', '-q', join(work, 'host.git'), 'main:refs/remotes/origin/main');
git('merge', '-q', '--ff-only', 'refs/remotes/origin/main');
const store = openStore({ cwd: root, env });
const mine = publicPemOf(env);
const signer = loadSigningKey(env);
writeFileSync(join(root, claimPath(mine.keyId)), recordText(makeClaim({ keyId: mine.keyId, label, kind: 'human', repoId: store.repoId, signer, now: new Date() })));
// The machine key's too, as publish writes it ("<label>-machine"): MIRAI's lands are signed with it.
const m = loadMachineKey(env);
if (m) writeFileSync(join(root, claimPath(m.keyId)), recordText(makeClaim({ keyId: m.keyId, label: `${label}-machine`, kind: 'machine', repoId: store.repoId, signer: m, now: new Date() })));
git('add', '.mirai/keys');
git('commit', '-qm', `${label}'s key claim`);
git('push', '-q', join(work, 'host.git'), 'HEAD:main');
git('update-ref', 'refs/remotes/origin/main', 'HEAD');
console.log(`claimed ${mine.keyId} as ${label}`);
