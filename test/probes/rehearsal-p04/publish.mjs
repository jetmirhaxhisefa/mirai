// publish.mjs <work>: pushes the probe repo's integration branch, mirai/linux-p04, to GitHub's
// sample app over HTTPS through the probe's gh login (ghtoken.mjs). Refuses if the branch is on
// GitHub already (a fresh run, or Jet deletes it first: never a force push). main is never pushed.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { INTEGRATION, SAMPLE_REPO } from './config.mjs';
import { gh, ghLoggedIn, git, p04Home, pushIntegration, readEnv } from './lib.mjs';

const work = p04Home(process.argv[2]);
const env = readEnv(work);
if (!ghLoggedIn(env)) throw new Error(`gh isn't logged in for ${work}: Jet runs ghtoken.mjs first, in his own miraiprobe terminal`);
const there = gh(env, ['api', `repos/${SAMPLE_REPO}/git/matching-refs/heads/${INTEGRATION}`, '--jq', '.[].ref']);
if (there.code !== 0) throw new Error(`gh api failed: ${there.err.trim().slice(0, 300)}`);
if (there.out.split('\n').includes(`refs/heads/${INTEGRATION}`)) throw new Error(`${INTEGRATION} is on GitHub already: nothing pushed. Jet deletes it on GitHub first (https://github.com/${SAMPLE_REPO}/branches), or keeps it and says so`);
pushIntegration(work);
git(work, ['symbolic-ref', 'refs/remotes/origin/HEAD', `refs/remotes/origin/${INTEGRATION}`]);
const meta = JSON.parse(readFileSync(join(work, 'p04.json'), 'utf8'));
writeFileSync(join(work, 'p04.json'), `${JSON.stringify({ ...meta, published: new Date().toISOString() }, null, 2)}\n`);
console.log(`pushed ${INTEGRATION} to https://github.com/${SAMPLE_REPO} at ${git(work, ['rev-parse', '--short', 'HEAD'])}`);
