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
  const r = spawnSync('python3', [join(WT, 'test', 'probes', 'rehearsal-r7', 'term.py'), work, label, ...rules.flat(), '--', ...argv], { encoding: 'utf8', env: { ...process.env, TAILN: '40' }, maxBuffer: 64 * 1024 * 1024 });
  const m = /\[exit (-?\d+), \d+s, answers \d+\]\s*$/.exec(String(r.stdout ?? ''));
  return { code: m ? Number(m[1]) : -1, text: String(r.stdout ?? '') };
}

async function waitRunEnd(work, { minutes = 240 } = {}) {
  const env = readEnv(work);
  const { openStore } = await import(`${WT}/src/store/home.js`);
  const { readRunState } = await import(`${WT}/src/store/run.js`);
  const store = openStore({ cwd: join(work, 'repo'), env });
  const until = Date.now() + minutes * 60_000;
  // The worker's run may take a minute to start after the session ends.
  let seen = null;
  while (Date.now() < until) {
    const s = readRunState(store);
    if (s && ['running', 'paused'].includes(s.state)) seen = s.run_id;
    else if (seen && s?.run_id === seen) return s;
    await new Promise((done) => setTimeout(done, 30_000));
  }
  throw new Error(`the run didn't end within ${minutes} minutes`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [work] = probeHomes(process.argv.slice(2, 3));
  const scenario = process.argv[3];
  if (!['R1', 'R2'].includes(scenario)) throw new Error('usage: run.mjs <work> R1|R2');
  const env = readEnv(work);
  const { tokenPath } = await import(`${WT}/src/sign/token.js`);
  if (!existsSync(tokenPath(env))) throw new Error(`no token copy in ${work}: Jet runs token.mjs first`);
  if (!existsSync(join(env.HOME, '.config', 'gh', 'hosts.yml'))) throw new Error(`gh isn't logged in for ${work}: Jet runs ghlogin.mjs first`);
  console.log(installStandins(work, scenario).map((x) => `stand-in: ${x}`).join('\n'));
  mkdirSync(join(work, 'results'), { recursive: true });
  if (scenario === 'R1') {
    const on = term(work, 'autonomous-on', ['autonomous', 'on'], [['--rule', 'type (\\S+) to confirm: ?$=>\\1']]);
    if (on.code !== 0) throw new Error(`mirai autonomous on: ${on.text.slice(-600)}`);
    const { sessionTurn } = await import('../rehearsal-r7/session.mjs');
    const t = await sessionTurn(work, 'Start the approved epic SAMPLE-61 now: `/mirai run SAMPLE-61` (the unattended queue). Then end your turn: the run goes on without you.');
    console.log(`session: exit ${t.code}, ${t.seconds}s`);
    const end = await waitRunEnd(work);
    console.log(`run ${end.run_id} ended ${end.state}`);
  } else {
    let opened = false;
    for (let i = 1; i <= 6 && !opened; i++) {
      const r = term(work, `run-SAMPLE-64-${i}`, ['run', 'SAMPLE-64'], [['--rule', 'type (\\S+) to confirm: ?$=>\\1']]);
      if (/opened|updated|\/pull\/\d+/.test(r.text) && r.code === 0) opened = true;
      else if (/approve SAMPLE-64 --plan/.test(r.text)) {
        if (term(work, `approve-plan-${i}`, ['approve', 'SAMPLE-64', '--plan'], APPROVE).code !== 0) throw new Error('the plan approval failed');
      } else if (/approve SAMPLE-64 --qa/.test(r.text)) {
        if (term(work, `approve-qa-${i}`, ['approve', 'SAMPLE-64', '--qa'], APPROVE).code !== 0) throw new Error('the QA approval failed');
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
