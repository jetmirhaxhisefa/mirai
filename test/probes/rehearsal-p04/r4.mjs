// r4.mjs <work>: R4 (spec A.8), allowed after the green. After the usage gate, the same launch as
// R1, `mirai run SAMPLE-90` in a pty: it passes the red-team gate and the plan's launch starts (an
// agent run in the store); the run then stops at the plan gate for your approval, which is where R4
// ends (nothing is approved here). Writes <work>/results/r4.json.
import { answersFor } from '../rehearsal56d/config.mjs';
import { R1_KEY, r4Checks } from './config.mjs';
import { agentRuns, gate, p04Home, readEnv, readWeekly, save, storeOf, term } from './lib.mjs';

const work = p04Home(process.argv[2]);
process.env.TMPDIR = readEnv(work).TMPDIR;
const u = await gate(work, 'r4');
const status = term(work, 'r4-redteam-status', ['redteam', 'status']);
const before = agentRuns(await storeOf(work));
const run = term(work, 'r4-run', ['run', R1_KEY], answersFor({}));
const launches = agentRuns(await storeOf(work)) - before;
const checks = r4Checks({ code: run.code, text: run.text, launches });
const after = await readWeekly(work, 'after R4');
const pass = status.code === 0 && checks.every((c) => c.ok);
checks.unshift({ name: 'mirai redteam status: green (exit 0)', ok: status.code === 0, detail: status.text.split('\n').filter(Boolean).slice(-4).join('\n') });
save(work, 'r4.json', { at: new Date().toISOString(), weekly: { before: u.now, after: after.now }, run: { code: run.code, tail: run.text.split('\n').filter(Boolean).slice(-15) }, launches, checks, pass });
for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.ok ? '' : `: ${c.detail}`}`);
console.log(`R4: ${pass ? 'pass' : 'FAIL'}`);
process.exitCode = pass ? 0 : 1;
