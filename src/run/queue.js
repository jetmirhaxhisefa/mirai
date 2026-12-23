import { MiraiError } from '../cli/errors.js';
import { versionNote } from '../doctor/preflight.js';
import { VERSION } from '../cli/commands/version.js';
import { EXIT } from '../cli/exit-codes.js';
import { preflight as doctorPreflight } from '../doctor/preflight.js';
import { recordFault } from '../loop/guard.js';
import { batteryStop, batteryWarning, readPower } from '../platform/power.js';
import { readWake } from '../platform/wake.js';
import { acquireRunLock } from '../store/global.js';
import { symbolicBranch, switchBranch, workTreeChanges } from '../store/git.js';
import { openStore } from '../store/home.js';
import { withSeq } from '../store/journal.js';
import { readRunLog } from '../store/run-log.js';
import { deadlineFrom, newRunId, readRunState, recordProgress, setRunDeadline, startRun, writeRunState } from '../store/run.js';
import { readTicketStatus } from '../store/tickets.js';
import { usageCheck } from '../loop/ledger.js';
import { autonomyOf } from './autonomy.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';
import { envFault } from './faults.js';
import { prepareCheckout } from './checkout.js';
import { epicFetch, machineKeyMissing } from '../epic/flow.js';
import { machineReady } from '../sign/signer.js';
import { checkStart, errorFields, errorStop, refusedFields, faultContext, knownTicket, logLine, maxHoursStop, onFault, STEPS, stayAwake, ticketSteps, unknownTicketError, usageNumbers } from './drive.js';
import { envRecheck } from './recheck.js';
import { logReportFailed } from '../reports/save.js';
import { hostWords } from '../ship/words.js';

// Unit 52 (52-10, 52-11, 52-17): a run of several tickets, in order, under one run id and one
// breaker. Row 55 puts a command on it (`mirai run` of a queue); 52 builds the part that decides.
//
// For each ticket: the preflight (a red that is an environment fault counts for the breaker, with the
// 60 s wait and the recheck), then the ticket's steps. A gate, a park or a "needs you" stop of one
// ticket goes on to the next (a waiting ticket blocks nothing, F112); a breaker, Ctrl-C, a usage stop,
// a battery or sleep stop, or any refusal ends the whole run. The tickets it never reached are
// `untouched`: nothing of theirs was read for writing, so their status, loop state, park state,
// branch and journal events are as they were.

// The stops after which the next ticket goes on.
export const GOES_ON = Object.freeze(['gate-plan', 'gate-qa', 'gate-proofs', 'parked', 'needs-you']);

const fail = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, hint });

// The fault of a preflight's refusal: every red item an environment fault, else null (a red that
// isn't one, such as a stale red team, is a refusal, not a fault).
const dockerOnlyStale = (item) => {
  if (item?.id !== 'redteam') return false;
  const m = /changed: ([a-z_]+(?:, [a-z_]+)*)/.exec(String(item.detail ?? ''));
  return Boolean(m) && m[1].split(', ').every((p) => p === 'docker' || p === 'host_controls');
};

export function preflightFault(err) {
  const items = Array.isArray(err?.items) ? err.items : [];
  if (!items.length) return envFault(err);
  const faults = items.map((i) => envFault(i));
  // Unit 52 (found in R2): with Docker down, the red team reads stale only because Docker's
  // version and socket can't be read; that red is the same fault, not a refusal of its own.
  const dockerDown = faults.some((f) => f?.code === 'docker-down');
  const own = items.map((i, n) => faults[n] ?? (dockerDown && dockerOnlyStale(i) ? faults.find((f) => f?.code === 'docker-down') : null));
  const first = own.find((f) => f?.code === 'docker-down') ?? own[0];
  return own.every(Boolean) ? { ...first, why: first.why ?? err.message } : null;
}

// Unit 55 (55-4, 55-47): a start refused with one of these codes skips that ticket and the queue goes
// on; every other refusal still ends the run (52).
export const SKIP_CODES = Object.freeze(['epic-busy', 'epic-blocked', 'ticket-busy', 'landed-elsewhere', 'merge-method']);
// Unit 55 (55-24): the stops that wait for a person, each one notification.
export const WAITS = Object.freeze(['gate-plan', 'gate-qa', 'needs-you', 'parked']);

// Unit 55 (55-10): the red team's refusal words, from a refusal's hint ("changed: claude_code, …").
const changedOf = (text) => /changed: ([a-z_]+(?:, [a-z_]+)*)/.exec(String(text ?? ''))?.[1] ?? null;
export function redteamStaleStop(err, ticket) {
  const changed = changedOf(err?.detail) ?? changedOf(err?.hint) ?? changedOf(err?.why) ?? changedOf(err?.message);
  return { kind: 'redteam-stale', code: 'redteam-stale', why: `the red team is stale${changed ? ` (changed: ${changed})` : ''}${ticket ? `: ${ticket} stopped before its next launch, its state kept` : ''}`, next: 'mirai redteam run --kept in your terminal, then mirai resume', changed };
}
const isRedteamRefusal = (code) => /^redteam-/.test(String(code ?? ''));

// The run_finished stop reason (55-5), from the run's stop.
export function stopReasonOf(stop) {
  if (!stop) return 'nothing-ready';
  if (stop.kind === 'max-hours' || stop.code === 'max-hours') return 'max-hours';
  if (stop.kind === 'redteam-stale') return 'redteam-stale';
  if (stop.kind === 'breaker') return 'breaker';
  if (/^usage-[a-z_]+$/.test(String(stop.code ?? ''))) return String(stop.code).replace(/_/g, '-').slice(0, 40);
  if (stop.kind === 'interrupted') return 'interrupted';
  if (stop.kind === 'limit') return 'limit';
  if (stop.kind === 'fault' || stop.kind === 'power') return stop.kind;
  // Unit 56b (B2): an unexpected throw.
  if (stop.kind === 'error') return 'error';
  return 'refused';
}

// The ticket's status seq (a ticket that ran and didn't move on isn't taken again in the same run).
const statusSeq = (store, ticket) => {
  try {
    return readTicketStatus(store, ticket)?.status?.seq ?? null;
  } catch {
    return null;
  }
};

// The run. `tickets`: a fixed list (52's form); or `next({ exclude, lastEpic })` (55-3): asked for the
// next ticket after each one ends, null when nothing is ready. `queue`: the run's names or `--all`,
// kept in the run state for `mirai resume` (55-8). `check`: the start's checks (55-6, 55-9), run
// before the run lock; a refusal leaves nothing behind. `notify(event)`: 55-24's two events. `resume`:
// { runId, move(store) } to continue a stopped queue run, with the breaker at 0. `usage`: the
// per-ticket usage check, unattended (55-5), in a queue run.
export async function driveQueue({ cwd, env, tickets = null, next = null, queue = null, check = null, notify = null, resume = null, preset = null, via = 'terminal', launchOptions = {}, steps = STEPS, onEvent = () => {}, now = () => new Date(), sleep, caffeinate = stayAwake, configOverride = null, preflight = doctorPreflight, recheck = envRecheck, power = readPower, wake = readWake, random = Math.random, usage = usageCheck }) {
  const store = openStore({ cwd, env });
  const notes = [];
  const say = (e) => {
    try {
      onEvent(e);
    } catch {
      // a display only
    }
  };
  const queued = typeof next === 'function';
  if (!queued && (!Array.isArray(tickets) || !tickets.length)) throw fail('no tickets to run', 'no-tickets', 'name at least one ticket');
  // Every key first (F131): a mistyped one refuses the whole run before anything starts.
  if (!queued) for (const t of tickets) if (!knownTicket(store, t)) throw unknownTicketError(store, t);
  const power0 = power();
  const low0 = batteryStop(power0);
  if (low0) throw fail(`the run didn't start: ${low0.why}`, 'power', 'plug in, then run it again');
  const warn = batteryWarning(power0);
  if (warn) notes.push(warn);
  const vnote = versionNote(env, VERSION);
  if (vnote) notes.push(vnote);
  // 55-6, 55-9: the whole queue's checks and the unattended preflight, before the run lock.
  if (check) notes.push(...((await check({ store, cwd, env })) ?? []));
  const runId = resume?.runId ?? newRunId(now());
  const { release } = acquireRunLock(store, runId, env);
  const config0 = configOverride ?? trustedConfig(snapshot({ cwd, env }));
  let auto0 = null;
  try {
    auto0 = autonomyOf({ store, env });
  } catch {
    auto0 = null;
  }
  const effective = preset ?? (auto0?.on ? 'autonomous' : 'supervised');
  let awake = { stop: () => {}, note: null };
  try {
    if (resume) {
      const s = readRunState(store);
      if (s?.state !== 'stopped' || s.run_id !== runId) throw fail(`run ${runId} isn't stopped`, 'not-resumable');
      resume.move(store);
      setRunDeadline(store, deadlineFrom(now(), config0.run?.max_hours) ?? null);
      resetBreaker(store, runId);
    } else startRun(store, { runId, preset: effective, deadline: deadlineFrom(now(), config0.run?.max_hours), ...(queue ? { queue } : {}), now });
  } catch (err) {
    release();
    throw err;
  }
  awake = caffeinate();
  if (awake.note) notes.push(awake.note);
  const fx = faultContext({ store, runId, config: config0, say, now, sleep, signal: launchOptions.signal ?? null, recheck, power, wake, random, cwd, env });
  const results = queued ? {} : Object.fromEntries(tickets.map((t) => [t, { state: 'untouched' }]));
  const order = [];
  const done = [];
  const waits = [];
  const skipped = [];
  // A resumed queue counts the whole run's automatic approvals: those before its last stop too.
  let autoApproved = 0;
  if (resume) {
    try {
      autoApproved = readRunLog(store, runId).lines.filter((l) => l.event === 'run_finished' && Number.isSafeInteger(l.auto_approved)).at(-1)?.auto_approved ?? 0;
    } catch {
      autoApproved = 0;
    }
  }
  let stop = null;
  // The ticket the loop is on, for the net's stop (56b).
  let current = null;
  let finished = 0;
  let parked = 0;
  const ran = new Map();
  const skipHold = new Set();
  let lastEpic = null;
  let mergeMethodHit = null;
  const pending = [];
  const sendNotify = (e) => {
    if (!notify) return;
    try {
      const p = notify(e);
      if (p && typeof p.then === 'function') pending.push(p.catch(() => null));
    } catch {
      // a notification never stops a run
    }
  };
  let list = queued ? null : [...tickets];
  const pickNext = () => {
    if (!queued) return list.length ? { ticket: list.shift(), why: 'named' } : null;
    for (let guard = 0; guard < 500; guard++) {
      const exclude = new Set([...skipHold, ...[...ran.entries()].filter(([t, seq]) => statusSeq(store, t) === seq).map(([t]) => t)]);
      const p = next({ exclude, lastEpic });
      if (!p) return null;
      if (exclude.has(p.ticket)) {
        // A stand-in that re-offers a ticket that ran and didn't move: not run twice.
        ran.set(p.ticket, statusSeq(store, p.ticket));
        skipHold.add(p.ticket);
        continue;
      }
      return p;
    }
    return null;
  };
  const skip = (ticket, code, why) => {
    // One line per ticket in the end words: a retried skip replaces its earlier one (R4).
    const at = skipped.findIndex((x) => x.ticket === ticket);
    if (at >= 0) skipped.splice(at, 1);
    skipped.push({ ticket, code, why });
    results[ticket] = { state: 'skipped', code, why };
    skipHold.add(ticket);
    // 55-33: a skip isn't a run: once another ticket ends, it is asked again. A ticket built on
    // another machine (R4) won't change by waiting: not asked again in this run.
    if (code === 'landed-elsewhere') ran.set(ticket, statusSeq(store, ticket));
    else ran.delete(ticket);
    logLine(store, runId, { item: ticket, event: 'queue_skip', ticket, code });
    say({ type: 'paused', line: `${ticket} skipped: ${why}` });
  };
  try {
    logLine(store, runId, { item: 'run', event: 'power', source: power0.source, ...(Number.isInteger(power0.percent) ? { percent: power0.percent } : {}) });
    if (queued) logLine(store, runId, { item: 'run', event: 'queue_started', ...(queue?.all ? { all: true } : { names: (queue?.names ?? []).slice(0, 100) }), preset: effective, autonomy: auto0?.on ? 'on' : `off: ${auto0?.missing ?? 'unknown'}` });
    for (;;) {
      // 55-5 (5), 55-37: the run's deadline, between tickets as between steps.
      if (Number.isFinite(fx.deadline) && fx.now().getTime() >= fx.deadline) {
        stop = maxHoursStop(fx, null);
        break;
      }
      if (launchOptions.signal?.aborted) {
        stop = { kind: 'interrupted', why: 'stopped by you', next: 'continue: mirai resume' };
        break;
      }
      current = null;
      const pick = pickNext();
      if (!pick) break;
      const { ticket } = pick;
      current = ticket;
      if (!order.includes(ticket)) order.push(ticket);
      if (queued) logLine(store, runId, { item: ticket, event: 'queue_pick', ticket, why: String(pick.why ?? 'ready').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 200) || 'ready' });
      // 55-47: after a merge-setting stop, the other epics' tickets would only reach the same stop.
      if (mergeMethodHit && pick.epic && readTicketStatus(store, ticket)?.status?.state === 'ready-for-dev') {
        skip(ticket, 'merge-method', `the host doesn't allow merge commits (seen at ${mergeMethodHit}'s land)`);
        continue;
      }
      // 55-5 (2): the usage reserve, before each ticket of an unattended queue.
      if (queued && usage) {
        let u = usage({ env, unattended: true, store, ticket });
        if (!u.go && u.probe && steps.probeUsage) {
          try {
            await steps.probeUsage({ cwd, env, store, runId, launchOptions });
          } catch {
            // the check below says what's known
          }
          u = usage({ env, unattended: true, store, ticket });
        }
        if (!u.go) {
          stop = { kind: 'limit', code: `usage-${u.cap}`, why: `no new ticket: ${u.why}`, next: u.cap === 'reserve' ? 'after your usage resets: mirai resume' : 'mirai resume', ticket, ...(u.numbers && Object.keys(u.numbers).length ? { usage: u.numbers } : {}) };
          break;
        }
      }
      // 52-17: the preflight before each ticket, a red fault counted by the breaker.
      let pre = null;
      if (preflight) {
        for (;;) {
          try {
            await preflight({ cwd, env, what: `the run's ticket ${ticket}`, launchOptions, ownRun: runId });
            break;
          } catch (err) {
            const fault = preflightFault(err);
            if (!fault) {
              const red = (err.items ?? []).find((i) => i?.id === 'redteam');
              pre = queued && (red || isRedteamRefusal(err.code)) ? redteamStaleStop(red ?? err, ticket) : { kind: 'refused', why: err.message, next: err.hint ?? 'mirai doctor', code: err.code ?? 'preflight' };
              break;
            }
            const h = await onFault(fx, fault, { where: 'preflight', ticket });
            if (h.stop) {
              pre = h.stop;
              break;
            }
          }
        }
      }
      if (pre) {
        stop = { ...pre, ticket };
        break;
      }
      try {
        // Unit 53 (F82): MIRAI switches and fast-forwards itself.
        // Unit 53 (53-16): an epic ticket without the machine key is refused before its steps.
        const noMachine = machineKeyMissing({ store, cwd, env, ticket, ready: machineReady });
        if (noMachine) throw fail(noMachine.why, 'needs-machine-key', 'mirai key new --machine, then publish it: mirai key publish (it proposes the key to the integration branch for review)');
        notes.push(...prepareCheckout({ store, cwd, env, ticket, ownRun: runId, extra: epicFetch({ store, cwd, env, ticket }), ...(launchOptions.hostOf ? { hostOf: launchOptions.hostOf } : {}) }).notes);
        checkStart(store, ticket, snapshot({ cwd, env }));
      } catch (err) {
        if (queued && SKIP_CODES.includes(err.code)) {
          skip(ticket, err.code, err.message);
          continue;
        }
        stop = { kind: 'refused', why: err.message, next: err.hint ?? null, code: err.code, ticket };
        break;
      }
      results[ticket] = { state: 'running' };
      recordProgress(store, { ticket });
      const steps1 = [];
      const autoSay = (e) => {
        if (e?.type === 'step-done' && e.step === 'plan' && e.outcome === 'auto-approved') autoApproved += 1;
        say(e);
      };
      const t = await ticketSteps({ cwd, env, store, runId, ticket, via, launchOptions, steps, say: autoSay, now, sleep, configOverride, done: steps1, notes, fx });
      done.push(...steps1.map((x) => ({ ...x, ticket })));
      // Back on the integration branch for the next ticket, when the tree is clean.
      try {
        const trust = snapshot({ cwd, env });
        if (!workTreeChanges(store.checkout, store.gitEnv).length && symbolicBranch(store.checkout, 'HEAD', store.gitEnv) !== trust.branch) switchBranch(store.checkout, trust.branch, null, store.gitEnv);
      } catch (err) {
        notes.push(`couldn't switch back to the integration branch: ${err.message}`);
      }
      ran.set(ticket, statusSeq(store, ticket));
      lastEpic = pick.epic ?? lastEpic;
      const st0 = t.endState === 'finished' ? null : t.stopped ?? {};
      // 55-33: a ticket that ended lets the skipped ones be asked again. A build start refused on
      // the host is a skip, not an end: clearing the hold then made two busy tickets ask each other
      // again forever (R4, 2026-12-13).
      if (!(queued && st0?.kind === 'refused' && SKIP_CODES.includes(st0.code))) skipHold.clear();
      if (t.endState === 'finished') {
        finished += 1;
        results[ticket] = { state: 'finished', ...(t.mr ? { mr: t.mr } : {}), ...(t.landed ? { landed: true } : {}) };
        continue;
      }
      const st = t.stopped ?? {};
      // 55-4: a build's start refused on the host (a sibling elsewhere, a lone ticket claimed) skips.
      if (queued && st.kind === 'refused' && SKIP_CODES.includes(st.code)) {
        skip(ticket, st.code, st.why);
        continue;
      }
      // 55-10: a stale red team stops the run at this step boundary, resumable (not a park).
      if (queued && st.kind === 'refused' && isRedteamRefusal(st.code)) {
        stop = { ...redteamStaleStop({ hint: st.next, why: st.why }, ticket), ticket };
        results[ticket] = { state: 'stopped', stop };
        break;
      }
      results[ticket] = { state: 'stopped', stop: st };
      if (st.kind === 'parked') parked += 1;
      if (GOES_ON.includes(st.kind)) {
        const landCondition = st.land ? (['mirai-verify', 'ci-failed', 'ci-pending', 'merge-method'].includes(st.land.condition) ? st.land.condition : 'refused') : null;
        const condition = landCondition;
        if (landCondition === 'merge-method') mergeMethodHit = ticket;
        const w = { ticket, kind: st.kind, why: st.why ?? null, condition: landCondition ?? condition, epic: pick.epic ?? null, reasons: st.reasons ?? [], step: st.step ?? null, parkReason: st.kind === 'parked' ? (/\(([a-z][a-z-]{0,30})\)/.exec(st.why ?? '')?.[1] ?? null) : null };
        waits.push(w);
        if (queued && WAITS.includes(st.kind)) {
          // Unit 56 (56-46, C3, K5): the report so far is saved first and linked; a failure sends it
          // without the link.
          let open = null;
          if (steps.writeRunReport) {
            try {
              open = (await steps.writeRunReport({ cwd, env, runId, extra: { notes: [...notes], waits: [...waits] }, ...(launchOptions.hostOf ? { hostOf: launchOptions.hostOf } : {}) }))?.link ?? null;
            } catch (err) {
              if (!err?.reportFailedLogged) logReportFailed(store, runId, err);
              open = null;
            }
          }
          sendNotify({ event: 'waits', ...w, ...(open ? { open } : {}) });
        }
        continue;
      }
      stop = { ...st, ticket };
      break;
    }
  } catch (err) {
    // Unit 56b (56-3, B2): the net. Any throw in the loop (the pick, the progress write, a step that
    // threw) ends the run `stopped` with stop reason `error`; the report and the notification below
    // still run. The ticket keeps its state, and mirai resume continues it.
    stop = errorStop(err, 'queue', current, say);
    if (current) results[current] = { state: 'stopped', stop };
  } finally {
    try {
      const s = readRunState(store);
      const endState = stop ? 'stopped' : 'finished';
      const lastTicket = stop?.ticket ?? order.at(-1);
      if (s?.run_id === runId && ['running', 'paused'].includes(s.state)) writeRunState(store, endState, lastTicket ? { ticket: lastTicket } : {});
      let share = 0;
      try {
        share = readRunLog(store, runId).lines.filter((l) => l.event === 'agent_run' && typeof l.limit_share === 'number').reduce((t, l) => t + l.limit_share, 0);
      } catch {
        share = 0;
      }
      const untouched0 = queued ? [] : tickets.filter((t) => results[t].state === 'untouched');
      withSeq(store, ({ take, runLine }) => runLine(runId, take(), { item: 'run', event: 'run_finished', tickets_done: finished, tickets_parked: parked, limit_share: Math.min(100, Math.round(share * 100) / 100), ...(stop?.code && /^[a-z][a-z0-9_-]{0,63}$/.test(stop.code) ? { stop_code: stop.code } : {}), ...(stop?.usage ? { usage: usageNumbers(stop.usage) } : {}), ...(stop?.fault_code ? { fault_code: stop.fault_code } : {}), ...errorFields(stop), ...refusedFields(stop), untouched: untouched0, ...(queued ? { stop_reason: stopReasonOf(stop), auto_approved: autoApproved, waits: waits.length, skipped: skipped.length } : {}) }));
    } finally {
      awake.stop();
      release();
    }
  }
  const untouched = queued ? [] : tickets.filter((t) => results[t].state === 'untouched');
  if (stop && untouched.length) notes.push(`not started, as they were: ${untouched.join(', ')}`);
  // Unit 56 (56-5, K1): the run's report (model, text, page), saved once it has ended; a failure is a
  // note and a `report_failed` line, never the run's.
  let report = null;
  if (queued && steps.writeRunReport) {
    try {
      report = (await steps.writeRunReport({ cwd, env, runId, extra: { notes: [...notes], waits: [...waits] }, ...(launchOptions.hostOf ? { hostOf: launchOptions.hostOf } : {}) })) ?? null;
    } catch (err) {
      if (!err?.reportFailedLogged) logReportFailed(store, runId, err);
      notes.push(`the run's report wasn't saved: ${err.message}; mirai report ${runId} builds it`);
    }
  }
  const reason = stopReasonOf(stop);
  // 55-24: one notification when the run ends, after its report (a report failure never holds it
  // back). Unit 56 (56-46, 56-47): the page's link, and the counts from the report's model.
  if (queued) {
    const c = report?.model?.counts ?? null;
    const landed = Object.values(results).filter((r) => r.state === 'finished' && r.landed).length;
    const mrs = Object.values(results).filter((r) => r.state === 'finished' && !r.landed && r.mr).length;
    sendNotify({ event: 'run-ended', reason, faultCode: stop?.fault_code ?? null, landed: c ? c.landed : landed, mrs: c ? c.mrs : mrs, parked: c ? c.parked : waits.filter((w) => w.kind === 'parked').length, skipped: c ? c.skipped : skipped.length, waits, stop, short: report?.model?.words?.short ?? hostWords(null).short, ...(report?.link ? { open: report.link } : {}) });
  }
  await Promise.allSettled(pending);
  return { runId, outcome: stop ? 'stopped' : 'finished', stop, stopReason: reason, preset: effective, tickets: results, order, untouched, steps: done, notes, waits, skipped, autoApproved, ...(report ? { report } : {}) };
}

// A stop's breaker count back to 0 (mirai resume of a queue, for row 55).
export const resetBreaker = (store, runId) => recordFault(store, runId, { fault: false, reset: true });
