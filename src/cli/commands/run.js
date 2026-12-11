import { EXIT } from '../exit-codes.js';
import { snapshot, trustedConfig } from '../../trust/snapshot.js';
import { gateBlockFor } from '../../run/gate-block.js';
import { readTextOrNull } from '../../run/read-text.js';
import { progressPrinter } from '../progress.js';
import { viaOf } from '../tty.js';
import { checkTicketArg } from '../human-move.js';
import { plain } from '../../status/text.js';
import { driveTicket } from '../../run/drive.js';
import { requireHooks } from '../../hooks/install.js';
import { openStore } from '../../store/home.js';
import { agentNamer } from '../../agent/names.js';
import { hostWords, projectWords } from '../../ship/words.js';
import { commandIn, planLintCount, runNext } from '../next.js';
import { runEndReport, runStateWords } from '../../run/end-report.js';
import { writeEnd } from '../../agent/requests.js';
import { listResults, readResult } from '../../redteam/store.js';
import { isInvestigationKey, runInvestigation } from '../../investigate/run.js';
import { mintLaunchToken } from '../../agent/requests.js';

// mirai run <ticket> (unit 28; design/01 §14). One ticket from wherever it is to its merge request,
// stopping only where you're needed: the plan gate, a park, a step that needs you, a usage limit it
// can't wait out. Running it again does the next steps from there. From your session (/mirai run),
// it stops before the proofs, which your key signs in your terminal only (decision 2).

// What a stop's kind means as an exit code: finished 0; a gate or a stop for you 5; a park 4.
export const STOP_EXIT = Object.freeze({ 'gate-plan': EXIT.NEEDS_HUMAN, 'gate-proofs': EXIT.NEEDS_HUMAN, 'needs-you': EXIT.NEEDS_HUMAN, limit: EXIT.NEEDS_HUMAN, baseline: EXIT.NEEDS_HUMAN, breaker: EXIT.NEEDS_HUMAN, fault: EXIT.NEEDS_HUMAN, power: EXIT.NEEDS_HUMAN, parked: EXIT.BLOCKED, refused: EXIT.BLOCKED, interrupted: EXIT.INTERRUPTED });

// The run's text, shared with `mirai resume`.
// Unit 51o (F128): a stop says its state once, in words; `quiet`: its "what to do" is said by the
// gate block or the Next line already, so it isn't said here again.
export function runSummary(r, ticket, words = hostWords(null), { quiet = false } = {}) {
  const out = [];
  for (const n of r.notes ?? []) out.push(`note: ${plain(n)}`);
  out.push('');
  for (const s of r.steps) out.push(`  ${s.step}: ${s.outcome}${s.why ? `: ${plain(s.why).slice(0, 300)}` : ''}`);
  if (r.outcome === 'finished' && r.merged) {
    out.push('', `${ticket}: done, merged${r.merged.mergeSha ? ` as ${plain(String(r.merged.mergeSha).slice(0, 7))}` : ''}${r.mr ? ` (${plain(r.mr)})` : ''}; nothing to run`);
  } else if (r.outcome === 'finished' && r.landed) {
    // Unit 53 (found in rehearsal R1): an epic ticket MIRAI landed: nothing of it waits for your merge.
    const epic = r.landed.epic ? plain(r.landed.epic) : null;
    out.push('', `${ticket}: landed in ${r.landed.branch ? plain(r.landed.branch) : 'its epic branch'}${r.landed.mergeSha ? ` as ${plain(String(r.landed.mergeSha).slice(0, 7))}` : ''}${r.mr ? ` (${words.short} ${plain(r.mr)})` : ''}`);
    out.push(`  what to do: nothing for now; see it with mirai review-mr ${ticket}${epic ? `, and the epic's ${words.long} is yours to merge: mirai review-mr ${epic}` : ''}`);
  } else if (r.outcome === 'finished') {
    out.push('', `${ticket}: built${r.mr ? `, ${words.short} ${plain(r.mr)}` : ''}`);
    out.push(`  what to do: review and merge the ${words.long} on the host; your merge is the gate (mirai show ${ticket})`);
  } else {
    const { state } = runStateWords(r, ticket);
    out.push('', `${ticket}: ${state.split(`${ticket}'s `).join('the ')}`);
    const why = plain(r.stop?.why ?? '');
    if (why && !state.includes(why) && !['gate-plan', 'gate-qa', 'interrupted'].includes(r.stop?.kind)) out.push(`  why: ${why}`);
    if (r.here) out.push(`  you're on ${plain(r.here)}`);
    if (!quiet) out.push(`  what to do: ${plain(r.stop?.next ?? `mirai show ${ticket}`)}`);
  }
  return `${out.join('\n')}\n`;
}

// Unit 51o (F128): the end of mirai run and mirai resume: the steps and one state line, the gate
// block once, one Next line; and under a verified session request, the end record the session
// renders (requests/<id>.end.json).
// The names of the integration branch's QA commands (qa_command levels), or null.
function qaCommandsOf(io) {
  try {
    return (trustedConfig(snapshot({ cwd: io.cwd, env: io.env })).testing?.levels ?? []).filter((l) => l.qa_command === true).map((l) => l.name);
  } catch {
    return null;
  }
}

export function finishRun(io, r, ticket, { store, via }) {
  const words = projectWords({ cwd: io.cwd, env: io.env, store });
  // Unit 52 (52-31): the plan's QA needs against the integration branch's QA commands.
  const qaCommands = r.stop?.kind === 'gate-plan' ? qaCommandsOf(io) : null;
  const block = gateBlockFor(r.stop, ticket, { store, readText: readTextOrNull, lintProblems: () => planLintCount({ cwd: io.cwd, env: io.env, store, ticket }), qaCommands });
  const next = runNext({ cwd: io.cwd, env: io.env, ticket, result: r });
  const named = commandIn(r.stop?.next);
  const quiet = Boolean(block) || (named !== null && next.includes(named)) || r.stop?.code === 'usage-reserve';
  io.stdout.write(runSummary(r, ticket, words, { quiet }));
  io.stdout.write(block);
  io.stdout.write(next);
  if (via === 'session' && io.env?.MIRAI_SESSION_REQUEST) {
    try {
      const planText = r.stop?.kind === 'gate-plan' ? readTextOrNull(`${store.dir}/tickets/${ticket}/plan.md`) : null;
      const redTeamMinutes = String(r.stop?.code ?? '').startsWith('redteam-') ? lastRedTeamMinutes(store) : null;
      writeEnd(store, io.env.MIRAI_SESSION_REQUEST, runEndReport(r, ticket, { store, planText, next, redTeamMinutes, qaCommands }));
    } catch {
      // the worker makes a minimal report from the output
    }
  }
  return exitOf(r);
}

// Your last full red-team run's minutes, or null (the session's step names how long it takes).
function lastRedTeamMinutes(store) {
  for (const k of listResults(store).slice(0, 5)) {
    try {
      const res = readResult(store, k);
      if (res?.duration_ms) return Math.round(res.duration_ms / 60000);
    } catch {
      // a result that doesn't verify says nothing about time
    }
  }
  return null;
}

export function exitOf(r) {
  if (r.outcome === 'finished') return EXIT.OK;
  return r.stop?.exit ?? STOP_EXIT[r.stop?.kind] ?? EXIT.FAILURE;
}

// The run's events as lines on stderr, beside the steps' own progress.
export function eventPrinter(io) {
  return (e) => {
    try {
      if (e.type === 'step') io.stderr.write(`[run] ${e.step}…\n`);
      else if (e.type === 'step-done') io.stderr.write(`[run] ${e.step}: ${e.outcome}${e.why ? `: ${plain(e.why).slice(0, 200)}` : ''}\n`);
      else if (e.type === 'paused' || e.type === 'resumed') io.stderr.write(`[run] ${plain(e.line)}\n`);
    } catch {
      // a display only
    }
  };
}

// Ctrl-C once stops the step's agent and the run; twice, hard.
export function withSignals(fn) {
  const abort = new AbortController();
  const hard = new AbortController();
  const onInt = () => (abort.signal.aborted ? hard.abort() : abort.abort());
  const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  for (const sig of SIGNALS) process.on(sig, onInt);
  return fn(abort, hard).finally(() => {
    for (const sig of SIGNALS) process.removeListener(sig, onInt);
  });
}

export default {
  name: 'run',
  summary: `Take one ticket to its ${hostWords(null).long}, stopping only where you're needed`,
  usage: 'mirai run <ticket>',
  positionals: { min: 1, max: 1 },
  options: {},
  async run(args, io) {
    const [ticket] = args.positionals;
    checkTicketArg(ticket);
    const via = viaOf(io, 'mirai run', 'run');
    // MIRAI's pre-push hook must be on before agents start (unit 26a).
    const store = openStore({ cwd: io.cwd, env: io.env });
    requireHooks({ store, env: io.env });
    // Unit 42b: an investigation runs as mirai investigate (its finding, no plan, build or MR).
    if (isInvestigationKey({ store, cwd: io.cwd, env: io.env, key: ticket })) {
      return await withSignals(async (abort, hard) => {
        const progress = progressPrinter(io, io.progressTiming ?? {});
        try {
          const launchOptions = { who: agentNamer(), signal: abort.signal, hardSignal: hard.signal, onProgress: progress.onProgress, onCheck: progress.onCheck, ...(io.claude ? { claude: io.claude } : {}), ...(io.redTeamStatus ? { status: io.redTeamStatus } : {}) };
          const r = await runInvestigation({ cwd: io.cwd, env: io.env, key: ticket, nextToken: () => mintLaunchToken(), launchOptions, ...(io.investigateLaunch ? { launch: io.investigateLaunch } : {}) });
          progress.stop();
          io.stdout.write(`\n${ticket}: investigation ${r.state}${r.why ? `: ${plain(r.why)}` : ''}\n  next: ${r.state === 'done' ? `read the finding, then choose what it leads to: mirai investigate ${ticket} --decide` : `look at why, then run it again: mirai investigate ${ticket}`}\n`);
          return r.state === 'done' ? EXIT.OK : EXIT.FAILURE;
        } finally {
          progress.stop();
        }
      });
    }
    return await withSignals(async (abort, hard) => {
      const progress = progressPrinter(io, io.progressTiming ?? {});
      try {
        const launchOptions = { who: agentNamer(), signal: abort.signal, hardSignal: hard.signal, onProgress: progress.onProgress, onCheck: progress.onCheck, ...(io.claude ? { claude: io.claude } : {}), ...(io.redTeamStatus ? { status: io.redTeamStatus } : {}), ...(io.hostOf ? { hostOf: io.hostOf } : {}) };
        const r = await driveTicket({ cwd: io.cwd, env: io.env, ticket, via, launchOptions, onEvent: eventPrinter(io), ...(io.runSteps ? { steps: io.runSteps } : {}), ...(io.caffeinate ? { caffeinate: io.caffeinate } : {}), ...(io.sleep ? { sleep: io.sleep } : {}), ...(io.now ? { now: io.now } : {}), ...(io.preflight !== undefined ? { preflight: io.preflight } : {}), ...(io.recheck ? { recheck: io.recheck } : {}), ...(io.power ? { power: io.power } : {}), ...(io.wake ? { wake: io.wake } : {}) });
        return finishRun(io, r, ticket, { store, via });
      } finally {
        progress.stop();
      }
    });
  },
};
