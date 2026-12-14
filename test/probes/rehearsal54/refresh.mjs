// refresh.mjs <work> [message]: this build's MIRAI into the red-team probe repo (`init --refresh`),
// committed on main and pushed to the probe's bare host, as 53's rehearsal did before its full run.
// Only the probe home is written.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const [work, message = 'red team (54): MIRAI refreshed to this build'] = process.argv.slice(2);
if (!/\/\.mirai-probes-u54-[A-Za-z0-9]+$/.test(work)) throw new Error(`${work} isn't a unit 54 probe home`);
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const root = join(work, 'repo');
const gitEnv = { PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' };
const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: gitEnv }).toString().trim();
const { init } = await import(`${WT}/src/install/init.js`);
const r = init({ cwd: root, env, refresh: true });
git('add', '-A');
if (git('status', '--porcelain')) {
  git('commit', '-qm', message);
  git('push', '-q', join(work, 'host.git'), 'main');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
}
console.log(`MIRAI ${r.version} at ${git('rev-parse', '--short', 'HEAD')}`);
