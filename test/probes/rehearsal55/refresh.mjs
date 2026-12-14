// refresh.mjs <work> [--home b]: after `mirai init --refresh` (run.py, typed "update"), the two
// commits on main and the push: the framework and lock first, then the update record (F145: a copy
// from before unit 55 refuses the record in the same commit; the new copy, once committed, takes it).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
const [work, ...rest] = process.argv.slice(2);
const side = rest.includes('--home') ? join(work, rest[rest.indexOf('--home') + 1]) : work;
const env = JSON.parse(readFileSync(join(side, 'env.json'), 'utf8'));
const root = join(side, 'repo');
const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: { PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' } }).toString().trim();
git('add', '-A');
git('restore', '--staged', '.mirai/records/_mirai');
git('commit', '-qm', 'MIRAI refresh');
if (existsSync(join(root, '.mirai', 'records', '_mirai'))) {
  git('add', '.mirai/records/_mirai');
  git('commit', '-qm', 'MIRAI refresh: the update record');
}
git('push', '-q', join(work, 'host.git'), 'HEAD:main');
git('update-ref', 'refs/remotes/origin/main', 'HEAD');
console.log(git('log', '--oneline', '-3'));
