// publish.mjs <work>: pushes an R7 home's integration branch (config.mjs R7_BRANCH, prep's one
// commit on the pinned sample app) to GitHub's sample app, with Jet's own git and SSH agent, after
// Jet's OK. Refuses if the branch is there already (a fresh name or Jet's call: never a force
// push). Then the probe's repo knows it as origin's. The sample app's main is never touched.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { R7_BRANCH, SAMPLE_SSH, U56C_BRANCH, U56D_BRANCH, U57_BRANCH, U58H_BRANCH, U58I_BRANCH, U58J_BRANCH, U58T_BRANCH } from './config.mjs';
import { sshPush } from './lib.mjs';
import { probeHomes } from './token.mjs';

const [work] = probeHomes(process.argv.slice(2, 3));
const meta = JSON.parse(readFileSync(join(work, 'r7.json'), 'utf8'));
// Unit 56c and 56d: their homes publish their own branch the same way.
const BRANCH = { u56c: U56C_BRANCH, u56d: U56D_BRANCH, u57: U57_BRANCH, u58h: U58H_BRANCH, u58i: U58I_BRANCH, u58j: U58J_BRANCH, u58t: U58T_BRANCH }[meta.kind] ?? R7_BRANCH;
if (meta.host !== 'github' || meta.branch !== BRANCH) throw new Error(`${work} isn't an R7, 56c or 56d home on GitHub`);
const root = join(work, 'repo');
const there = spawnSync('/usr/bin/git', ['ls-remote', '--heads', SAMPLE_SSH, BRANCH], { encoding: 'utf8' });
if (there.status !== 0) throw new Error(`git ls-remote failed: ${there.stderr}`);
if (there.stdout.trim()) throw new Error(`${BRANCH} is on GitHub already (${there.stdout.trim().slice(0, 12)}): nothing pushed; delete it on GitHub first, or ask Jet`);
sshPush(work, 'HEAD', { url: SAMPLE_SSH, branch: BRANCH });
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const genv = { PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' };
execFileSync('/usr/bin/git', ['-C', root, 'update-ref', `refs/remotes/origin/${BRANCH}`, 'HEAD'], { env: genv });
execFileSync('/usr/bin/git', ['-C', root, 'symbolic-ref', 'refs/remotes/origin/HEAD', `refs/remotes/origin/${BRANCH}`], { env: genv });
writeFileSync(join(work, 'r7.json'), `${JSON.stringify({ ...meta, published: new Date().toISOString() }, null, 2)}\n`);
console.log(`pushed ${BRANCH} to ${SAMPLE_SSH} at ${execFileSync('/usr/bin/git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { env: genv }).toString().trim()}`);
