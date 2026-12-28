import { EXIT } from '../exit-codes.js';
import { snapshot, trustedConfig } from '../../trust/snapshot.js';
import { gateBlockFor } from '../../run/gate-block.js';
import { readTextOrNull } from '../../run/read-text.js';
import { progressPrinter } from '../progress.js';
import { viaOf } from '../tty.js';
import { checkTicketArg } from '../human-move.js';
import { plain } from '../../status/text.js';
import { driveTicket } from '../../run/drive.js';
import { catchUp } from '../../run/checkout.js';
import { exitLine } from '../../run/exits.js';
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
import { MiraiError } from '../errors.js';
import { driveQueue } from '../../run/queue.js';
import { planQueue, queueStartCheck, sourceOf } from '../../run/unattended.js';
import { readQueueWorld, resolveNames, UNAPPROVED_WORDS } from '../../run/queue-pick.js';
import { queueEndWords } from '../../run/queue-words.js';
import { sittingBlock } from '../../run/sitting.js';
import { epicPreflight, epicPreflightText } from '../../run/epic-preflight.js';
import { parkWay } from '../../run/session-retry.js';
import { parkDecision, parkDecisionText } from '../../run/park-decision.js';
import { reportModel } from '../../reports/model.js';
import { renderText } from '../../reports/views/text.js';
import { runPlanText } from '../../run/run-plan.js';
import { queueNotifier } from '../../run/queue-notify.js';
import { epicHost } from '../../epic/branch.js';
import { mergeMethodProblem } from '../../ship/verify-check.js';
import { planForApproval } from './approve.js';
import { autonomyOf } from '../../run/autonomy.js';

// Unit 58i (58i-8, F241 A): the run's mode from its form and flags. An epic: autonomous when your
// licence allows it (--supervised overrides); tickets and --all: supervised unless --autonomous,
// which needs the licence (`refused` says what is missing). The licence is autonomyOf: the
// project's autonomous_allowed and your signed opt-in (mirai autonomous on).
export function runMode({ store, env, epic, autonomous, supervised, licence = null }) {
  let a = licence;
  if (!a) {
    try {
      a = autonomyOf({ store, env });
    } catch (err) {
      a = { on: false, why: `the licence can't be read (${err.message})` };
    }
  }
  if (supervised) return { preset: 'supervised', licence: a };
  if (autonomous) return a.on ? { preset: 'autonomous', licence: a } : { preset: 'supervised', licence: a, refused: a.why };
  return { preset: epic && a.on ? 'autonomous' : 'supervised', licence: a };
}

// Whether a name is an epic (not a ticket MIRAI knows).
function isEpicName({ store, cwd, env, name }) {
  try {
    return resolveNames({ store, names: [name], world: readQueueWorld({ store, cwd, env }) })[0].kind === 'epic';
  } catch {
    return false;
  }
}

// mirai run <ticket> (unit 28; design/01 §14). One ticket from wherever it is to its merge request,
// stopping only where you're needed: the plan gate, a park, a step that needs you, a usage limit it
// can't wait out. Running it again does the next steps from there. From your session (/mirai run),
// it stops before the proofs, which your key signs in your terminal only (decision 2).

// What a stop's kind means as an exit code: finished 0; a gate or a stop for you 5; a park 4.
export const STOP_EXIT = Object.freeze({ 'gate-plan': EXIT.NEEDS_HUMAN, 'gate-proofs': EXIT.NEEDS_HUMAN, 'needs-you': EXIT.NEEDS_HUMAN, limit: EXIT.NEEDS_HUMAN, baseline: EXIT.NEEDS_HUMAN, breaker: EXIT.NEEDS_HUMAN, fault: EXIT.NEEDS_HUMAN, 'max-hours': EXIT.NEEDS_HUMAN, 'redteam-stale': EXIT.NEEDS_HUMAN, power: EXIT.NEEDS_HUMAN, parked: EXIT.BLOCKED, refused: EXIT.BLOCKED, interrupted: EXIT.INTERRUPTED });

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
    // Unit 56d (56d-7): the exact command that clears the stop (the recovery map's row).
    const exit = r.stop ? exitLine(r.stop, ticket) : null;
    if (exit) out.push(`  ${plain(exit)}`);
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

// 55-42 (R1/R2, 2026-12-13): the scope's tickets that still wait for you and that this run didn't
// stop at (they waited before it started): each with the stop the next run would meet.
const WAITING = new Set(['gate-plan', 'gate-qa', 'needs-you', 'parked']);
function waitingBefore({ store, io, plan, r }) {
  try {
    const touched = new Set([...(r.waits ?? []).map((w) => w.ticket), ...Object.keys(r.tickets ?? {})]);
    const world = readQueueWorld({ store, cwd: io.cwd, env: io.env });
    const out = [];
    for (const t of plan.scope) {
      if (touched.has(t.ticket) || ['draft', 'done', 'dropped'].includes(t.state)) continue;
      const stop = world.stepOf(t.ticket)?.stop;
      if (!stop || !WAITING.has(stop.kind)) continue;
      out.push({ ticket: t.ticket, kind: stop.kind, why: stop.kind === 'gate-plan' ? null : stop.why ?? null });
    }
    return out;
  } catch {
    return [];
  }
}

export function finishRun(io, r, ticket, { store, via, supervised = true }) {
  const words = projectWords({ cwd: io.cwd, env: io.env, store });
  // Unit 52 (52-31): the plan's QA needs against the integration branch's QA commands.
  const qaCommands = r.stop?.kind === 'gate-plan' ? qaCommandsOf(io) : null;
  // 55-18: a plan that already waited before this run (no plan step ran) still opens its block with
  // the always-wait reasons under your autonomous preset, as the plan step's stop does.
  if (r.stop?.kind === 'gate-plan' && !r.stop.autonomousWhy) {
    try {
      const { gate } = planForApproval(store, ticket, io, { quiet: true });
      if (gate.autonomous && gate.why.length) r.stop.autonomousWhy = gate.why;
    } catch {
      // no plan to read: the block goes without the line
    }
  }
  const block = gateBlockFor(r.stop, ticket, { store, readText: readTextOrNull, lintProblems: () => planLintCount({ cwd: io.cwd, env: io.env, store, ticket }), qaCommands });
  if (r.stop?.kind === 'parked') {
    try {
      const way = parkWay(store, ticket);
      if (way && r.stop.code !== 'after-missing') Object.assign(r.stop, { next: `look at it: mirai show ${ticket}; then ${way.text}`, retry: way.missing ? null : way.session });
    } catch {
      // the stop's own words stay
    }
  }
  const next = runNext({ cwd: io.cwd, env: io.env, ticket, result: r });
  const named = commandIn(r.stop?.next);
  const quiet = Boolean(block) || (named !== null && next.includes(named)) || r.stop?.code === 'usage-reserve';
  io.stdout.write(runSummary(r, ticket, words, { quiet }));
  io.stdout.write(block);
  // Unit 58i (58i-14, Jet's A): a supervised run's park is a decision: causes, proposals, options.
  let decision = null;
  if (supervised && r.stop?.kind === 'parked') {
    try {
      decision = parkDecision(store, ticket);
    } catch {
      decision = null;
    }
    if (decision) io.stdout.write(`\n${parkDecisionText(decision)}`);
  }
  // Unit 56 (56-8, Q-2 (check 2) A): a one-ticket run keeps its gate block, plus one line.
  io.stdout.write('the run\'s report: mirai report\n');
  io.stdout.write(next);
  if (via === 'session' && io.env?.MIRAI_SESSION_REQUEST) {
    try {
      const planText = r.stop?.kind === 'gate-plan' ? readTextOrNull(`${store.dir}/tickets/${ticket}/plan.md`) : null;
      const redTeamMinutes = String(r.stop?.code ?? '').startsWith('redteam-') ? lastRedTeamMinutes(store) : null;
      const end = runEndReport(r, ticket, { store, planText, next, redTeamMinutes, qaCommands });
      writeEnd(store, io.env.MIRAI_SESSION_REQUEST, decision ? withDecision(end, decision) : end);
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
      // Unit 58i (58i-10): the run status's sitting block, as it waits.
      else if (e.type === 'sitting') io.stderr.write(`[run] ${String(e.line).split('\n').map((l) => plain(l)).join('\n      ')}\n`);
    } catch {
      // a display only
    }
  };
}

// Unit 58j: the integration branch brought up to date before anything reads it (mirai run, mirai resume).
export function sayCaughtUp(io, store, fetch = false) {
  const notes = catchUp({ store, cwd: io.cwd, env: io.env, fetch, ...(io.hostOf ? { hostOf: io.hostOf } : {}) });
  for (const n of notes) io.stdout.write(`note: ${n}\n`);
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

// Unit 55 (55-1, 55-2, 55-41): a queue run of the named items or of every ready ticket, unattended.
export async function runQueueCommand(io, { names, all, via, store, resume = null, queue = null, preset = null }) {
  sayCaughtUp(io, store, true);
  const plan = planQueue({ store, cwd: io.cwd, env: io.env, names: queue?.names ?? names, all: queue?.all ?? all });
  for (const n of [...(plan.unapproved.length ? [UNAPPROVED_WORDS(plan.unapproved)] : [])]) io.stdout.write(`note: ${n}\n`);
  // Unit 58i (58i-16): every ticket not built yet, checked first; what needs you, in one list.
  if (!resume) io.stdout.write(preflightWords(io, { names: queue?.names ?? names, all: queue?.all ?? all }));
  return await withSignals(async (abort, hard) => {
    const progress = progressPrinter(io, io.progressTiming ?? {});
    try {
      const launchOptions = { who: agentNamer(), signal: abort.signal, hardSignal: hard.signal, onProgress: progress.onProgress, onCheck: progress.onCheck, ...(io.claude ? { claude: io.claude } : {}), ...(io.redTeamStatus ? { status: io.redTeamStatus } : {}), ...(io.hostOf ? { hostOf: io.hostOf } : {}) };
      const notify = io.notify ?? queueNotifier({ store, env: io.env });
      const r = await driveQueue({
        cwd: io.cwd, env: io.env, next: sourceOf({ store, cwd: io.cwd, env: io.env, plan }).next, queue: queue ?? (all ? { all: true } : { names }), via, launchOptions, onEvent: eventPrinter(io), notify, resume, idleWait: true, ...(preset ? { preset } : {}),
        check: resume ? null : queueStartCheck({ plan, ...(io.doctorNight ? { night: io.doctorNight } : {}) }),
        ...(io.runSteps ? { steps: io.runSteps } : {}), ...(io.caffeinate ? { caffeinate: io.caffeinate } : {}), ...(io.sleep ? { sleep: io.sleep } : {}), ...(io.now ? { now: io.now } : {}), ...(io.preflight !== undefined ? { preflight: io.preflight } : {}), ...(io.recheck ? { recheck: io.recheck } : {}), ...(io.power ? { power: io.power } : {}), ...(io.wake ? { wake: io.wake } : {}), ...(io.usage !== undefined ? { usage: io.usage } : {}),
      });
      progress.stop();
      // Unit 56 (56-8, K7): a queue run ends with the report's text view (needs you, ready to merge,
      // the rest, one Next line), from the model its end saved (or built now when that failed).
      let model = r.report?.model ?? null;
      let link = r.report?.link ?? null;
      if (!model) {
        try {
          model = await reportModel({ cwd: io.cwd, env: io.env, runId: r.runId, extra: { notes: r.notes, waits: r.waits }, ...(io.hostOf ? { hostOf: io.hostOf } : {}), ...(io.redTeamStatus ? { redTeam: io.redTeamStatus } : {}), ...(io.reportTeam !== undefined ? { team: io.reportTeam } : {}) });
          link = null;
        } catch {
          model = null;
        }
      }
      // Unit 58i (58i-10): two or more waiting plans: one sitting block, one command.
      try {
        const block = sittingBlock(store, (r.waits ?? []).filter((w) => w.kind === 'gate-plan'));
        if (block) r.sitting = block;
      } catch {
        // a display only
      }
      if (model) io.stdout.write(`\n${renderText(model, { short: Boolean(io.stdout.isTTY) })}`);
      if (r.sitting) io.stdout.write(`\n${r.sitting.line}\n`);
      // Unit 58i (58i-14): a supervised queue's parks, each as a decision (at most 3 here).
      const decisions = [];
      if (preset === 'supervised') {
        for (const w of (r.waits ?? []).filter((x) => x.kind === 'parked').slice(0, 3)) {
          try {
            const d = parkDecision(store, w.ticket);
            if (d) decisions.push(d);
          } catch {
            // a display only
          }
        }
        for (const d of decisions) io.stdout.write(`\n${parkDecisionText(d)}`);
      }
      // The report couldn't be built at all: 55's end words, so the run's facts are still said.
      else io.stdout.write(queueEndWords(r, { setting: r.waits?.some((w) => w.condition === 'merge-method') ? mergeSettingWords(io, store) : null, words: projectWords({ cwd: io.cwd, env: io.env, store }), epicOf: Object.fromEntries(plan.scope.map((t) => [t.ticket, t.epic])), earlier: waitingBefore({ store, io, plan, r }) }));
      if (link) io.stdout.write(`the page: ${link}\n`);
      if (via === 'session' && io.env?.MIRAI_SESSION_REQUEST) {
        try {
          writeEnd(store, io.env.MIRAI_SESSION_REQUEST, decisions.reduce((end, d) => withDecision(end, d), sessionQueueEnd(r, model, link)));
        } catch {
          // the worker makes a minimal report from the output
        }
      }
      // Unit 58j: an epic whose branch conflicts with the integration branch waits for you too.
      if (r.outcome === 'finished') return r.waits.length || r.skipped.some((x) => x.code === 'epic-blocked') ? EXIT.NEEDS_HUMAN : EXIT.OK;
      return STOP_EXIT[r.stop?.kind] ?? EXIT.FAILURE;
    } finally {
      progress.stop();
    }
  });
}

// Unit 58i (58i-16): the epic preflight's list, or '' (a display only: the run's own stops decide).
function preflightWords(io, { names, all }) {
  try {
    return epicPreflightText(epicPreflight({ cwd: io.cwd, env: io.env, names: names ?? [], all: Boolean(all) }));
  } catch {
    return '';
  }
}

// 55-47: the host's merge setting in MIRAI's words, or null.
function mergeSettingWords(io, store) {
  try {
    const trust = snapshot({ cwd: io.cwd, env: io.env });
    const h = epicHost({ store, env: io.env, config: trustedConfig(trust), ...(io.hostOf ? { hostOf: io.hostOf } : {}) });
    return h ? mergeMethodProblem(h)?.setting ?? null : null;
  } catch {
    return null;
  }
}

// Unit 58i (58i-14): the session's end with a park's decision: the options first (a keyless retry
// in the session's form), then the rest; the decision's words for the session to show.
export function withDecision(end, d) {
  const opts = d.options.map((o) => (o.key ? { say: 'in your terminal (your key)', command: o.terminal } : { say: 'in your session (no key, once for this cause)', command: o.session }));
  const you = [...opts, ...(end.you ?? []).filter((y) => !opts.some((o) => o.command === y.command))].slice(0, 6);
  return { ...end, you, decisions: [...(end.decisions ?? []), { ticket: d.ticket, reason: d.reason, causes: d.causes, options: d.options, recommended: d.recommended, text: parkDecisionText(d) }] };
}

// 56-9 (K14): a session-started queue's end report: its commands, its Next and the page's link
// come from the report model (55's waits only when no model could be built).
export function sessionQueueEnd(r, model, link) {
  const needs0 = model ? model.needs_you.filter((n) => n.command).slice(0, 5).map((n) => ({ say: 'in your terminal', command: n.command })) : r.waits.slice(0, 5).map((w) => ({ say: 'in your terminal', command: w.kind === 'gate-plan' ? `mirai approve ${w.ticket} --plan` : `mirai show ${w.ticket}` }));
  // Unit 58i (58i-10): a sitting's plans take one command, mirai inbox, in place of each approve.
  const sat = new Set((r.sitting?.plans ?? []).map((p) => p.ticket));
  const needs = sat.size ? [{ say: 'in your terminal', command: 'mirai inbox' }, ...needs0.filter((n) => ![...sat].some((t) => n.command === `mirai approve ${t} --plan`) && n.command !== 'mirai inbox')] : needs0;
  // Unit 58h (58h-4, 58h-6; F242): a refused stop says why and its rule, and its own way forward
  // comes first (the report's Next), before what waited already.
  const refused = r.stop?.kind === 'refused';
  const why = refused && r.stop.why ? `: ${plain(r.stop.why).slice(0, 300)}${r.stop.code ? ` (the rule: ${plain(r.stop.code)})` : ''}` : '';
  const first = refused && model?.next?.command && !needs.some((n) => n.command === model.next.command) ? [{ say: 'first', command: model.next.command }] : [];
  const you = [...first, ...needs].slice(0, 5);
  return { outcome: r.outcome === 'finished' ? (r.waits.length ? 'waiting' : 'done') : 'stopped', state: `run ${r.runId}: ${r.stopReason}${why}`, happened: `${Object.values(r.tickets).filter((x) => x.state === 'finished').length} finished, ${r.waits.length} waiting, ${r.skipped.length} skipped`, running: 'nothing', you, ...(r.sitting?.line ? { sitting: r.sitting.line } : {}), next: model ? `Next: ${model.next.line}` : '', ...(link ? { read: link } : {}) };
}

export default {
  name: 'run',
  summary: `Take one ticket to its ${hostWords(null).long}, or a queue of epics and tickets unattended, stopping only where you're needed`,
  usage: 'mirai run <ticket> [<ticket> …] [--all] [--plan] [--autonomous | --supervised] (a ticket, an epic, several, or every ready one)',
  positionals: { min: 0, max: 50 },
  options: {
    all: { type: 'boolean', description: 'every ready ticket of the project (epics and lone tickets), by the run\'s pick order' },
    plan: { type: 'boolean', description: 'show what the run would do (the tickets, their order and plan gates, the start\'s checks, the stop rules); start nothing' },
    // Unit 58i (58i-8, F241 A): autonomy is a way of running. An epic runs autonomous when your
    // licence allows it; a ticket, or several, supervised; --all only with --autonomous.
    autonomous: { type: 'boolean', description: 'this run approves plans the always-wait list doesn\'t hold, by the machine key (needs your licence: mirai autonomous on, and autonomous_allowed)' },
    supervised: { type: 'boolean', description: 'every plan of this run waits for you, also for an epic' },
  },
  async run(args, io) {
    const names = args.positionals;
    const all = args.values.all === true;
    if (!all && !names.length) throw Object.assign(new MiraiError('name a ticket or an epic, or --all', EXIT.USAGE), { code: 'usage', hint: 'mirai run <ticket>, mirai run <epic>, mirai run --all; mirai run --plan … shows a run first' });
    if (all && names.length) throw Object.assign(new MiraiError('--all runs every ready ticket: name none with it', EXIT.USAGE), { code: 'usage' });
    for (const n of names) checkTicketArg(n);
    const autonomous = args.values.autonomous === true;
    const supervised = args.values.supervised === true;
    if (autonomous && supervised) throw Object.assign(new MiraiError('choose one: --autonomous or --supervised', EXIT.USAGE), { code: 'usage' });
    if (all && !autonomous && args.values.plan !== true) throw Object.assign(new MiraiError('mirai run --all runs every ready ticket unattended: say so with --autonomous', EXIT.USAGE), { code: 'usage', hint: 'mirai run --all --autonomous (mirai run --plan --all shows it first)' });
    const store = openStore({ cwd: io.cwd, env: io.env });
    // 55-7: read-only, from the terminal or the session alike.
    if (args.values.plan === true) {
      const p = await runPlanText({ store, cwd: io.cwd, env: io.env, names, all, ...(io.runChecks ? { checks: io.runChecks } : {}), ...(io.hostOf ? { hostOf: io.hostOf } : {}), ...(io.usage ? { usage: io.usage } : {}) });
      io.stdout.write(p.text);
      io.stdout.write(preflightWords(io, { names, all }));
      return EXIT.OK;
    }
    sayCaughtUp(io, store);
    // 55-1 (F131): a name that is neither a ticket nor an epic refuses the run before anything else.
    if (names.length > 1) resolveNames({ store, names, world: readQueueWorld({ store, cwd: io.cwd, env: io.env }) });
    const via = viaOf(io, 'mirai run', 'run');
    // MIRAI's pre-push hook must be on before agents start (unit 26a).
    requireHooks({ store, env: io.env });
    // 55-1: one ticket alone runs as today; an epic, two or more names, or --all is a queue run.
    const epicNamed = names.some((n) => isEpicName({ store, cwd: io.cwd, env: io.env, name: n }));
    const single = !all && names.length === 1 && !epicNamed;
    // 58i-8: the run's mode. --autonomous needs your licence (said, never a silent supervised run).
    const mode = runMode({ store, env: io.env, epic: epicNamed, autonomous, supervised });
    if (mode.refused) throw Object.assign(new MiraiError(`this run can't be autonomous: ${mode.refused}`, EXIT.BLOCKED), { code: 'not-licensed', hint: 'mirai autonomous (it says what is missing); or run it without --autonomous' });
    if (!single) return await runQueueCommand(io, { names, all, via, store, preset: mode.preset });
    const [ticket] = names;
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
        const r = await driveTicket({ cwd: io.cwd, env: io.env, ticket, via, launchOptions, preset: mode.preset, onEvent: eventPrinter(io), ...(io.runSteps ? { steps: io.runSteps } : {}), ...(io.caffeinate ? { caffeinate: io.caffeinate } : {}), ...(io.sleep ? { sleep: io.sleep } : {}), ...(io.now ? { now: io.now } : {}), ...(io.preflight !== undefined ? { preflight: io.preflight } : {}), ...(io.recheck ? { recheck: io.recheck } : {}), ...(io.power ? { power: io.power } : {}), ...(io.wake ? { wake: io.wake } : {}) });
        return finishRun(io, r, ticket, { store, via, supervised: mode.preset !== 'autonomous' });
      } finally {
        progress.stop();
      }
    });
  },
};
