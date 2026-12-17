// refresh.mjs <work>: MIRAI refreshed in a probe home to this checkout's code, as a developer does
// it: `mirai init --refresh` in a pty (it installs the hooks and signs the update record with the
// probe's key, "update" typed), then the two commits rehearsal56/refresh.mjs makes (the framework and
// lock, then the update record: F145) on the integration branch, pushed to the stand-in host, or for
// an R7 home on GitHub left for publish.mjs (before it) or commitpush-style pushing (after it).
// prep.mjs runs it once at the end; run it again only when this checkout's MIRAI has moved.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SAMPLE_SSH } from './config.mjs';
import { pty } from './lib.mjs';
import { probeHomes } from './token.mjs';

export function refreshHome(work) {
  const meta = JSON.parse(readFileSync(join(work, 'r7.json'), 'utf8'));
  const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
  const entry = meta.kind === 'before' ? new URL('../calibration57/mi.mjs', import.meta.url).pathname : null;
  const r = pty(work, 'init-refresh', ['init', '--refresh'], { answers: 'confirm', entry });
  if (r.code !== 0) throw new Error(`mirai init --refresh: ${r.text.slice(-800)}`);
  const root = join(work, 'repo');
  const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: { PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' } }).toString().trim();
  if (git('symbolic-ref', '--short', 'HEAD') !== meta.branch) throw new Error(`not on ${meta.branch}`);
  git('add', '-A');
  if (existsSync(join(root, '.mirai', 'records', '_mirai'))) git('restore', '--staged', '.mirai/records/_mirai');
  if (git('diff', '--cached', '--name-only')) git('commit', '-qm', 'MIRAI refresh');
  if (existsSync(join(root, '.mirai', 'records', '_mirai'))) {
    git('add', '.mirai/records/_mirai');
    if (git('diff', '--cached', '--name-only')) git('commit', '-qm', 'MIRAI refresh: the update record');
  }
  if (meta.host === 'standin') git('push', '-q', join(work, 'host.git'), `HEAD:${meta.branch}`);
  else if (typeof meta.published === 'string') execFileSync('/usr/bin/git', ['-C', root, 'push', '-q', SAMPLE_SSH, `HEAD:refs/heads/${meta.branch}`], { stdio: 'inherit' });
  if (meta.host === 'standin' || typeof meta.published === 'string') git('update-ref', `refs/remotes/origin/${meta.branch}`, 'HEAD');
  return git('log', '--oneline', '-3');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [work] = probeHomes(process.argv.slice(2, 3));
  console.log(refreshHome(work));
}
