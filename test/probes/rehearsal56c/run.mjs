// run.mjs <work> R1|R2: one real scenario of 56c's rehearsal (spec A.5), after prep, seed, publish,
// Jet's gh login and his token copy. Writes <work>/results/<scenario>.json (checks.mjs) and prints it.
//
// - R1 (F171): the stand-ins (SAMPLE-62's red half writes R7's wrong test), `autonomous on`, then
//   the developer session asks `/mirai run SAMPLE-61` and ends; the worker runs the epic unattended.
//   This waits for that run to end, then checks.
// - R2 (F174, F164): `mirai run SAMPLE-64` in a pty until its PR opens (the plan gate and QA gate
//   answered `a`), then `mirai send-back SAMPLE-64` (one finding); the stand-in fix round hands over
//   with nothing to commit, and the send-back's run goes on: review, QA, the proofs, the PR update.
//
// Stops at the first step that fails, with its log, and never answers anything but the listed prompts.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { probeHomes } from '../rehearsal-r7/token.mjs';
import { readEnv, WT } from '../rehearsal-r7/lib.mjs';
import { installStandins } from './standins.mjs';
import { checkScenario } from './checks.mjs';

const SEND_BACK = [
  ['--rule', 'finding 1: ?$=>The log-out button should be checked once more against AC-SAMPLE-64.1 (56c rehearsal R2)'],
  ['--rule', 'finding [2-9]: ?$=>'],
  ['--rule', 'file \\(optional, Enter to skip\\): ?$=>'],
  ['--rule', 'line \\(optional\\): ?$=>'],
  ['--rule', 'tick the ones that become findings[^\\n]*: ?$=>'],
  ['--rule', 'note \\(one line, required: why it goes back\\): ?$=>56c R2: a send-back whose fix round changes nothing'],
  ['--rule', 'type (\\S+) to confirm: ?$=>\\1'],
];
const APPROVE = [['--rule', '\\[a/e/r(/t)?\\] ?$=>a'], ['--rule', 'approved / rejected\\? \\[a/r\\] ?$=>a'], ['--rule', 'reason \\(optional, one line\\): ?$=>'], ['--rule', 'type (\\S+) to confirm: ?$=>\\1']];

function term(work, label, argv, rules = []) {
  // MIRAI's main through mi.mjs here: every launch through the mixed claude (stand-ins.mjs).
  const r = spawnSync('python3', [join(WT, 'test', 'probes', 'rehearsal-r7', 'term.py'), work, label, '--entry', join(WT, 'test', 'probes', 'rehearsal56c', 'mi.mjs'), ...rules.flat(), '--', ...argv], { encoding: 'utf8', env: { ...process.env, TAILN: '40' }, maxBuffer: 64 * 1024 * 1024 });
  const m = /\[exit (-?\d+), \d+s, answers \d+\]\s*$/.exec(String(r.stdout ?? ''));
  return { code: m ? Number(m[1]) : -1, text: String(r.stdout ?? '') };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [work] = probeHomes(process.argv.slice(2, 3));
  const scenario = process.argv[3];
  if (!['R1', 'R2'].includes(scenario)) throw new Error('usage: run.mjs <work> R1|R2');
  const env = readEnv(work);
  const { tokenPath } = await import(`${WT}/src/sign/token.js`);
  if (!existsSync(tokenPath(env))) throw new Error(`no token copy in ${work}: Jet runs token.mjs first`);
  if (!existsSync(join(env.HOME, '.config', 'gh', 'hosts.yml'))) throw new Error(`gh isn't logged in for ${work}: Jet runs ghlogin.mjs first`);
  const { openStore } = await import(`${WT}/src/store/home.js`);
  const { testedClaude } = await import(`${WT}/src/redteam/tested.js`);
  const kept = await testedClaude({ env, store: openStore({ cwd: join(work, 'repo'), env }) });
  if (!kept) throw new Error('no red-team-tested Claude Code kept in this home (prep keeps one)');
  console.log(installStandins(work, scenario, kept.path).map((x) => `stand-in: ${x}`).join('\n'));
  mkdirSync(join(work, 'results'), { recursive: true });
  if (scenario === 'R1') {
    // The epic, unattended (the autonomous preset: no plan or QA gate waits), as many runs as it
    // takes: each `mirai run SAMPLE-61` goes on from where the last one stopped. No answers but the
    // typed confirmations; a stop that needs you ends R1 (reported, never answered).
    const on = term(work, 'autonomous-on', ['autonomous', 'on'], [['--rule', 'type (\\S+) to confirm: ?$=>\\1']]);
    if (on.code !== 0) throw new Error(`mirai autonomous on: ${on.text.slice(-600)}`);
    for (let i = 1; i <= 10; i++) {
      const r = term(work, `run-SAMPLE-61-${i}`, ['run', 'SAMPLE-61'], [['--rule', 'type (\\S+) to confirm: ?$=>\\1']]);
      console.log(`run ${i}: exit ${r.code}\n${r.text.split('\n').slice(-6).join('\n')}`);
      // A plan or QA that waits for you anyway (the always-wait list): approved in the pty, as you would.
      const gate = /mirai approve (SAMPLE-6[23]) --(plan|qa)/.exec(r.text);
      if (gate) {
        const a = term(work, `approve-${gate[1]}-${gate[2]}-${i}`, ['approve', gate[1], `--${gate[2]}`], APPROVE);
        console.log(`approve ${gate[1]} --${gate[2]}: exit ${a.code}`);
        if (a.code !== 0) break;
        continue;
      }
      // A run cut off (this harness stopped once mid-step) is taken over by your resume.
      if (/mirai resume/.test(r.text) && r.code !== 0) {
        const z = term(work, `resume-${i}`, ['resume'], [['--rule', 'type (\\S+) to confirm: ?$=>\\1']]);
        console.log(`resume: exit ${z.code}\n${z.text.split('\n').slice(-4).join('\n')}`);
        continue;
      }
      if (r.code !== 5) break;
    }
  } else {
    let opened = false;
    for (let i = 1; i <= 6 && !opened; i++) {
      const r = term(work, `run-SAMPLE-64-${i}`, ['run', 'SAMPLE-64'], [['--rule', 'type (\\S+) to confirm: ?$=>\\1']]);
      if (/opened|updated|\/pull\/\d+/.test(r.text) && r.code === 0) opened = true;
      else if (/approve SAMPLE-64 --plan/.test(r.text)) {
        if (term(work, `approve-plan-${i}`, ['approve', 'SAMPLE-64', '--plan'], APPROVE).code !== 0) throw new Error('the plan approval failed');
      } else if (/approve SAMPLE-64 --qa/.test(r.text)) {
        if (term(work, `approve-qa-${i}`, ['approve', 'SAMPLE-64', '--qa'], APPROVE).code !== 0) throw new Error('the QA approval failed');
      } else if (['1', 'replan'].includes(process.env.R56C_UNPARK) && /mirai unpark SAMPLE-64/.test(r.text)) {
        // A park after a MIRAI fix, once: unpark --retry (F177, found in R2's first try), or
        // --replan for a fresh SAMPLE-64 (F178: the E2E step must run again from a new plan).
        const how = process.env.R56C_UNPARK === 'replan' ? '--replan' : '--retry';
        process.env.R56C_UNPARK = '0';
        const u = term(work, `unpark-${i}`, ['unpark', 'SAMPLE-64', how], [...APPROVE, ['--rule', 'note \\(one line, required: why it can go on.*\\): ?$=>56c R2: MIRAI changed its E2E step; start over from a new plan']]);
        console.log(`unpark SAMPLE-64 ${how}: exit ${u.code}`);
        if (u.code !== 0) throw new Error(`mirai unpark SAMPLE-64 ${how}: ${u.text.slice(-800)}`);
      } else throw new Error(`mirai run SAMPLE-64 stopped (exit ${r.code}): ${r.text.slice(-1200)}`);
    }
    if (!opened) throw new Error('the PR didn\'t open in 6 runs');
    const sb = term(work, 'send-back-SAMPLE-64', ['send-back', 'SAMPLE-64'], SEND_BACK);
    console.log(`send-back: exit ${sb.code}`);
    for (let i = 1; i <= 4; i++) {
      const r = term(work, `run-after-send-back-${i}`, ['run', 'SAMPLE-64'], [['--rule', 'type (\\S+) to confirm: ?$=>\\1']]);
      if (r.code === 0 && /updated|unchanged|opened|\/pull\/\d+/.test(r.text)) break;
      if (/approve SAMPLE-64 --qa/.test(r.text)) term(work, `approve-qa-after-${i}`, ['approve', 'SAMPLE-64', '--qa'], APPROVE);
      else if (r.code !== 0) throw new Error(`mirai run SAMPLE-64 after the send-back stopped (exit ${r.code}): ${r.text.slice(-1200)}`);
    }
  }
  const res = await checkScenario(work, scenario);
  writeFileSync(join(work, 'results', `${scenario}.json`), `${JSON.stringify(res, null, 2)}\n`);
  console.log(JSON.stringify(res, null, 2));
  process.exitCode = res.pass ? 0 : 1;
}
