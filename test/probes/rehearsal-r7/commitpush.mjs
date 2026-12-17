// commitpush.mjs <work> "<message>": commits the probe repo's changes on its integration branch as
// the probe's developer (a setup step's file, such as the approved feature map) and pushes them: to
// the stand-in host, or for an R7 home on GitHub with Jet's own git and SSH agent (after publish.mjs).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SAMPLE_SSH } from './config.mjs';
import { probeHomes } from './token.mjs';

const [work] = probeHomes(process.argv.slice(2, 3));
const message = process.argv[3];
if (!message) throw new Error('usage: commitpush.mjs <work> "<message>"');
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const meta = JSON.parse(readFileSync(join(work, 'r7.json'), 'utf8'));
const root = join(work, 'repo');
const genv = { PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' };
const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: genv }).toString().trim();
if (git('symbolic-ref', '--short', 'HEAD') !== meta.branch) throw new Error(`not on ${meta.branch}`);
git('add', '-A');
git('commit', '-qm', message);
if (meta.host === 'github') {
  if (!meta.published || meta.published === true) throw new Error('publish.mjs first');
  execFileSync('/usr/bin/git', ['-C', root, 'push', '-q', SAMPLE_SSH, `HEAD:refs/heads/${meta.branch}`], { stdio: 'inherit' });
} else git('push', '-q', join(work, 'host.git'), `HEAD:${meta.branch}`);
git('update-ref', `refs/remotes/origin/${meta.branch}`, 'HEAD');
console.log(`${meta.branch} ${git('rev-parse', '--short', 'HEAD')}: ${message}`);
