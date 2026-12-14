// commit.mjs <work> "<message>" [--home b]: commits the probe repo's changes on main as the probe's
// developer and pushes them to the stand-in host (what you'd do after `mirai init --refresh`).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const [work, message, ...rest] = process.argv.slice(2);
const side = rest.includes('--home') ? join(work, rest[rest.indexOf('--home') + 1]) : work;
const env = JSON.parse(readFileSync(join(side, 'env.json'), 'utf8'));
const root = join(side, 'repo');
const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: { PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' } }).toString().trim();
if (git('symbolic-ref', '--short', 'HEAD') !== 'main') throw new Error('not on main');
git('add', '-A');
git('commit', '-qm', message);
git('push', '-q', join(work, 'host.git'), 'HEAD:main');
git('update-ref', 'refs/remotes/origin/main', 'HEAD');
console.log(`main ${git('rev-parse', '--short', 'HEAD')}: ${message}`);
