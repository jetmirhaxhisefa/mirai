// badplan.mjs <work> <ticket>: the F117 check's stand-in for BKT-59's round-2 plan: the stored plan at
// the gate gets a red Test list row in a test-only plan (refused by plan-red-lock since 51k). The
// probe's store only. Then: run.py <work> f117-a --answer '\[r/N\]=>a' -- approve <ticket> --plan
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const [work, ticket] = process.argv.slice(2);
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const { openStore } = await import(`${WT}/src/store/home.js`);
const { planPath } = await import(`${WT}/src/agent/plan.js`);
const path = planPath(openStore({ cwd: join(work, 'repo'), env }), ticket);
const text = readFileSync(path, 'utf8');
const bad = text.replace(/\| after: test-only \|/, '| red |');
if (bad === text) throw new Error(`${ticket}'s plan has no "after: test-only" row to turn red`);
writeFileSync(path, bad);
console.log(`${ticket}'s stored plan now has a red row in a test-only plan`);
