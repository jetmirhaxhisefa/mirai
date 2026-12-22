// r1.mjs <work>: R1 (spec A.8), refused before green. The hand-written ticket SAMPLE-90 is approved
// in a pty as you would (`mirai approve SAMPLE-90`), the approval pushed to mirai/linux-p04 when it
// made a commit, then `mirai run SAMPLE-90` (headless) in a pty. Pass: refused for the red team,
// naming `mirai redteam run`, and no agent run in the store. Also takes the first weekly reading
// (the start of part 4's budget). Writes <work>/results/r1.json.
import { answersFor } from '../rehearsal56d/config.mjs';
import { R1_KEY, r1Checks } from './config.mjs';
import { agentRuns, ahead, p04Home, pushIntegration, readEnv, readWeekly, save, storeOf, term } from './lib.mjs';

const work = p04Home(process.argv[2]);
process.env.TMPDIR = readEnv(work).TMPDIR;
const u = await readWeekly(work, 'start (R1)');
console.log(`weekly usage at the start: ${u.now ?? 'unknown'}`);
const store = await storeOf(work);
const before = agentRuns(store);
const ans = answersFor({});
const status = term(work, 'r1-redteam-status', ['redteam', 'status']);
const approve = term(work, 'r1-approve', ['approve', R1_KEY, '--file', `docs/mirai/tickets/${R1_KEY}.md`], ans);
if (approve.code !== 0) console.log(`approve exited ${approve.code}:\n${approve.text.split('\n').slice(-15).join('\n')}`);
if (ahead(work) > 0) pushIntegration(work);
const run = term(work, 'r1-run', ['run', R1_KEY], ans);
const launches = agentRuns(await storeOf(work)) - before;
const checks = r1Checks({ code: run.code, text: run.text, launches });
const pass = approve.code === 0 && checks.every((c) => c.ok);
save(work, 'r1.json', { at: new Date().toISOString(), weekly_start: u.now, redteam_status: { code: status.code, tail: status.text.split('\n').filter(Boolean).slice(-6) }, approve: { code: approve.code, tail: approve.text.split('\n').filter(Boolean).slice(-6) }, run: { code: run.code, tail: run.text.split('\n').filter(Boolean).slice(-12) }, launches, checks, pass });
for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.ok ? '' : `: ${c.detail}`}`);
console.log(`R1: ${pass ? 'pass' : 'FAIL'}`);
process.exitCode = pass ? 0 : 1;
