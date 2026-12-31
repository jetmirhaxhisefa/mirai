import { readBuild } from '../store/attempt.js';
import { MiraiError } from '../cli/errors.js';
import { versionNote } from '../doctor/preflight.js';
import { VERSION } from '../cli/commands/version.js';
import { EXIT } from '../cli/exit-codes.js';
import { preflight as doctorPreflight } from '../doctor/preflight.js';
import { recordFault } from '../loop/guard.js';
import { batteryStop, batteryWarning, readPower } from '../platform/power.js';
import { readWake } from '../platform/wake.js';
import { acquireRunLock } from '../store/global.js';
import { commitOf, symbolicBranch, switchBranch, workTreeChanges } from '../store/git.js';
import { openStore } from '../store/home.js';
import { readJournal, withSeq } from '../store/journal.js';
import { readRunLog } from '../store/run-log.js';
import { deadlineFrom, newRunId, readRunState, recordProgress, setRunDeadline, startRun, writeRunState, takeStop } from '../store/run.js';
import { readTicketStatus, ticketsInStore } from '../store/tickets.js';
import { withdrawRejected } from '../agent/build.js';
import { plansCutOff } from './new-plan.js';
import { usageCheck } from '../loop/ledger.js';
import { attemptWords } from './set-aside.js';
import { autonomyOf } from './autonomy.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';
import { envFault } from './faults.js';
import { prepareCheckout } from './checkout.js';
import { epicFetch, machineKeyMissing } from '../epic/flow.js';
import { machineReady } from '../sign/signer.js';
import { withPersonalRun } from '../config/personal-models.js';
import { checkStart, errorFields, errorStop, refusedFields, faultContext, knownTicket, logLine, maxHoursStop, onFault, startBaseline, STEPS, stayAwake, ticketSteps, unknownTicketError, usageNumbers } from './drive.js';
import { envRecheck } from './recheck.js';
import { logReportFailed } from '../reports/save.js';
import { hostWords } from '../ship/words.js';
import { parkTicket } from '../loop/park.js';
import { docsRootOf, ticketFiles } from '../tickets/overview.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeHeartbeat } from '../store/run.js';
import { CAUSES, routeOf, stopRecord, wholeRun } from './scope.js';
import { defaultCauses } from './causes.js';
import { sittingBlock } from './sitting.js';
import { askWaitingRun } from './step-aside.js';
import { nextStep } from './drive.js';
import { branchKeys } from '../sign/keys.js';
import { queueScope, readQueueWorld, resolveNames } from './queue-pick.js';
import { anyNeeds, HELD, judgeNeeds, markCycle, needsNow, recordNeeds, wakeTicket } from './needs.js';
import { keepStepLeftovers } from '../agent/cut-short.js';
import { epicFlowFn } from '../epic/flow.js';

const shellQuote = (p) => `'${String(p).replace(/'/g, "'\\''")}'`;

// Unit 52 (52-10, 52-11, 52-17): a run of several tickets, in order, under one run id and one
// breaker. Row 55 puts a command on it (`mirai run` of a queue); 52 builds the part that decides.
//
// For each ticket: the preflight (a red that is an environment fault counts for the breaker, with the
// 60 s wait and the recheck), then the ticket's steps.
//
// A fixed list (52's form): a gate, a park or a "needs you" stop of one ticket goes on to the next (a
// waiting ticket blocks nothing, F112); a breaker, Ctrl-C, a usage stop, a battery or sleep stop, or
// any refusal ends the whole run. The tickets it never reached are `untouched`: nothing of theirs was
// read for writing, so their status, loop state, park state, branch and journal events are as they
// were.
//
// Unit 58i (58i-2..58i-5, 58i-9): a queue run (`next`) settles every stop by its scope
// (src/run/scope.js). A machine problem pauses the run (no ticket parks) and MIRAI resumes it when
// the cause clears, or says the command when it can't see the fix. A ticket's own problem waits at
// its gate or parks that ticket; its `after:` chain waits and the rest go on. An unknown stop or an
// unexpected error parks its ticket and the run tries one ticket outside its chain: the same again
// pauses the run for you. A broken config, store, trust, key or disk stops the run at once
// (`wholeRun`). With nothing ready and only waits left the run waits (`idleWait`), and goes on after
// your approval or unpark. `max-hours` and Ctrl-C end the run: they are your limits.

// The stops after which the next ticket goes on (the fixed list's rule; a queue run's is the table).
export const GOES_ON = Object.freeze(['gate-plan', 'gate-qa', 'gate-proofs', 'parked', 'needs-you']);
// Unit 58i (58i-3, 58i-9): a paused run checks its cause every 2 minutes (usage and Claude's login
// every 30, the existing probe's pace); a waiting run looks for your approval or unpark every 30 s.
export const PAUSE_POLL_MS = 120_000;
export const PROBE_POLL_MS = 30 * 60_000;
export const WAIT_POLL_MS = 30_000;
export const IDLE_HOURS_DEFAULT = 24;
// Unit 58j: a ticket stopped by a passing host fault is taken again this often, then it is yours.
export const HOST_TRIES = 2;

const fail = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, hint });

// F307: a start refused after the run that waited stepped aside for it. Nothing runs now: the
// refusal and a notification say so, with the one command to start again (its queue was kept).
function setAsideRefusal(err, earlier, queue, notify) {
  const what = queue?.all ? '--all' : (queue?.names ?? []).join(' ');
  const again = `mirai run ${what}`.trim();
  const words = `the run ${earlier} that waited was set aside for this start, so nothing runs now; fix the above, then start again: ${again} (in your session: /mirai run ${what})`;
  err.message = `${err.message}; ${words}`;
  err.hint = again;
  err.setAside = earlier;
  try {
    notify?.({ event: 'start-refused', line: `MIRAI: the run didn't start, and ${words}` });
  } catch {
    // a notification only
  }
  return err;
}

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
// Your gates that you answer without a status move (F288): a plan or QA approval (its kind), and
// proofs you sign (mirai gate record commits them on the ticket's branch: a new head, no move).
const GATE_APPROVAL = Object.freeze({ 'gate-plan': 'plan', 'gate-qa': 'qa', 'gate-proofs': null });
// F288: the answer to a wait `w` ({ ticket, kind, seq, head }) recorded after it began, as a key
// (ticket:gate:what was answered), or null. Plan and QA: your approval in the journal with a seq after
// the wait's; proofs: the branch's head moved from the wait's (`headNow`).
export function answeredSince(w, { events = [], headNow = null } = {}) {
  if (w.kind === 'gate-proofs') return typeof w.head === 'string' && typeof headNow === 'string' && headNow !== w.head ? `${w.ticket}:${w.kind}:${headNow}` : null;
  const kind = GATE_APPROVAL[w.kind];
  if (!kind || !Number.isInteger(w.seq)) return null;
  const a = events.find((e) => e.type === 'approval' && e.kind === kind && e.decision !== 'rejected' && String(e.item ?? '').toLowerCase() === String(w.ticket).toLowerCase() && Number.isInteger(e.seq) && e.seq > w.seq);
  return a ? `${w.ticket}:${w.kind}:${a.content_hash ?? a.seq}` : null;
}
// The ticket's branch head (its build record's branch), or null.
const branchHead = (store, ticket) => {
  try {
    const last = readBuild(store, ticket);
    return typeof last?.branch === 'string' ? commitOf(store.checkout, `refs/heads/${last.branch}`, store.gitEnv) : null;
  } catch {
    return null;
  }
};
// The journal's seq now (the store's counter), or null.
const seqNow = (store) => {
  try {
    const n = Number(readFileSync(join(store.dir, 'seq'), 'utf8').trim());
    return Number.isInteger(n) ? n : null;
  } catch {
    return null;
  }
};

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
  // Unit 58i: a pause that ran out (run.idle_hours, or the same unknown stop twice), and a waiting
  // run that ended with its queue kept.
  if (stop.kind === 'paused-out') return 'paused-out';
  if (stop.kind === 'waiting') return 'waiting';
  return 'refused';
}

// Unit 58i (58i-9): the store's sequence number; any write of yours (an approval, an unpark) moves it.
// Unit 58i (58i-16): with the integration branch's tip while a ticket waits `needs-setup` (`tip`), so
// a commit there (the QA command added) wakes the run too. Only then: a git call per 30 s poll adds up.
const seqMark = (store, tip0 = false) => {
  let seq = null;
  try {
    seq = readFileSync(join(store.dir, 'seq'), 'utf8').trim();
  } catch {
    seq = null;
  }
  let tip = null;
  if (tip0) {
    try {
      tip = commitOf(store.checkout, store.branch, store.gitEnv);
    } catch {
      tip = null;
    }
  }
  return `${seq}:${tip}`;
};

// Unit 58i (58i-11): how many tickets wait on `ticket` through their `after:` chains.
export function dependantsOf(store, ticket) {
  let files;
  try {
    files = ticketFiles(store.checkout, docsRootOf(store.checkout));
  } catch {
    return [];
  }
  const after = new Map();
  for (const f of files.values()) {
    const id = f.value?.id;
    if (typeof id === 'string' && Array.isArray(f.value?.after)) after.set(id, f.value.after.map(String));
  }
  const out = new Set();
  let grew = true;
  while (grew) {
    grew = false;
    for (const [id, deps] of after) if (!out.has(id) && deps.some((d) => d === ticket || out.has(d))) out.add(id), grew = true;
  }
  return [...out];
}

// One line of MIRAI's own words for the run log's `cause` field.
const causeWords = (route) => String(route.resumes === 'auto' ? CAUSES[route.cause] ?? route.words : route.words).replace(/[^a-zA-Z0-9 ',.()/:-]/g, ' ').slice(0, 200) || 'a machine problem';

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
export async function driveQueue({ cwd, env, tickets = null, next = null, queue = null, check = null, notify = null, resume = null, preset = null, via = 'terminal', launchOptions = {}, steps = STEPS, onEvent = () => {}, now = () => new Date(), sleep, caffeinate = stayAwake, configOverride = null, preflight = doctorPreflight, recheck = envRecheck, power = readPower, wake = readWake, random = Math.random, usage = usageCheck, idleWait = false, causes = null, flowOf = null }) {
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
  const runId = resume?.runId ?? newRunId(now());
  // Unit 58i (58i-9): a run waiting in this repo is asked to step aside. F307: after the checks
  // that need no lock (doctor's night checks) and before the smoke launch, which takes the run
  // lock (a waiting run's lock refused the start); with no such hook, before the run lock.
  let setAside = null;
  const askOnce = async () => {
    if (resume || setAside !== null) return;
    setAside = await askWaitingRun(store, runId, env, sleep ? { sleep } : {});
  };
  // Unit 58j: then the baseline, under the run lock (it needs the checkout), before the smoke launch.
  const beforeSmoke = async () => {
    await askOnce();
    const lock = acquireRunLock(store, runId, env, { starting: true });
    const up = caffeinate();
    try {
      return await startBaseline({ cwd, env, store, steps, say, signal: launchOptions.signal ?? null });
    } finally {
      up.stop();
      lock.release();
    }
  };
  // 55-6, 55-9: the whole queue's checks and the unattended preflight, before the run lock.
  if (check) {
    try {
      notes.push(...((await check({ store, cwd, env, beforeSmoke })) ?? []));
    } catch (err) {
      if (setAside) throw setAsideRefusal(err, setAside, queue, notify);
      throw err;
    }
  }
  await askOnce();
  const { release } = acquireRunLock(store, runId, env);
  // F277: your personal file's run settings on top of main's.
  const config0 = withPersonalRun(configOverride ?? trustedConfig(snapshot({ cwd, env })), store);
  let auto0 = null;
  try {
    auto0 = autonomyOf({ store, env });
  } catch {
    auto0 = null;
  }
  // Unit 58i (58i-8): the run's mode; autonomous only with the licence (no preset: an epic's default).
  const effective = (preset ?? 'autonomous') === 'autonomous' && auto0?.on ? 'autonomous' : 'supervised';
  let awake = { stop: () => {}, note: null };
  try {
    if (resume) {
      const s = readRunState(store);
      if (s?.state !== 'stopped' || s.run_id !== runId) throw fail(`run ${runId} isn't stopped`, 'not-resumable');
      resume.move(store);
      // A stop you asked for before the run died is older than this resume of yours (58j-S1, seed 5530).
      takeStop(store, runId);
      setRunDeadline(store, deadlineFrom(now(), config0.run?.max_hours) ?? null);
      resetBreaker(store, runId);
    } else startRun(store, { runId, preset: effective, deadline: deadlineFrom(now(), config0.run?.max_hours), ...(queue ? { queue } : {}), now });
  } catch (err) {
    release();
    throw err;
  }
  awake = caffeinate();
  if (awake.note) notes.push(awake.note);
  const fx = { ...faultContext({ store, runId, config: config0, say, now, sleep, signal: launchOptions.signal ?? null, recheck, power, wake, random, cwd, env }), queued };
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
  const startedAt = seqNow(store);
  // Unit 58j (S3): a rejection of yours whose move a crash cut is carried out now, picked or not: its
  // ticket would else sit at the gate of the very plan you sent back.
  try {
    const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
    for (const t of ticketsInStore(store)) if (readTicketStatus(store, t)?.status?.state === 'in-progress') withdrawRejected(store, t, keys);
  } catch {
    // the ticket's own step says it
  }
  if (resume) notes.push(...plansCutOff({ store, runId, now }));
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
  // Unit 58i: the unknown stop's probe ({ parked, code }), the tickets this run parked, a pick the
  // wait found, and the tickets a skip holds for the whole run (built elsewhere).
  let probe = null;
  const parkedHere = new Set();
  // Unit 58i (58i-16): tickets waiting `needs-setup` (a QA command to add).
  const setupWaits = new Set();
  let woke = null;
  const sticky = new Set();
  // Unit 58j (S1's first find): how often a pause's cause cleared and the same ticket stopped on it
  // again with nothing else changed (ticket:step:code:status seq): a hiccup at the ship is none at the land.
  const cameBack = new Map();
  // F288: the re-asks made in this run (ticket:gate:approved text), each once.
  const reasked = new Set();
  const idleMs = Math.round((Number(config0.run?.idle_hours) > 0 ? Number(config0.run.idle_hours) : IDLE_HOURS_DEFAULT) * 3_600_000);
  const keysNow = () => branchKeys(store.checkout, store.branch, store.gitEnv);
  const parkOf = (ticket) => {
    try {
      const st = readTicketStatus(store, ticket)?.status;
      return st?.state === 'blocked' ? st.park_reason ?? 'no-reason' : null;
    } catch {
      return null;
    }
  };
  // F353: what still waits at the end: each ticket's last wait and the tickets this run parked, but no
  // ticket that finished after it.
  const openWaits = () => [...new Map([...[...parkedHere].filter(parkOf).map((t) => ({ ticket: t, kind: 'parked', why: null, reasons: [], parkReason: parkOf(t) })), ...waits].map((w) => [w.ticket, w])).values()].filter((w) => results[w.ticket]?.state !== 'finished');
  // What a ticket waits for now: its stop's kind, or null when it no longer waits.
  const waitsNow = (ticket) => {
    try {
      const st = readTicketStatus(store, ticket)?.status;
      if (st?.state === 'blocked') return 'parked';
      const trust = snapshot({ cwd, env });
      const n = nextStep({ store, ticket, trust, config: configOverride ?? trustedConfig(trust), keys: keysNow() });
      return n.stop ? n.stop.kind : null;
    } catch {
      return null;
    }
  };
  const pendingWaits = () => {
    const seen = new Map();
    for (const w of waits) seen.set(w.ticket, w);
    for (const t of parkedHere) if (!seen.has(t)) seen.set(t, { ticket: t, kind: 'parked', reasons: [] });
    return [...seen.values()].map((w) => ({ ...w, now: waitsNow(w.ticket) })).filter((w) => w.now);
  };
  // A fresh heartbeat while the run pauses or waits (every 4 min: run.js's stale mark is 5).
  let lastBeat = -Infinity;
  const beat = (progress) => {
    const t = fx.now().getTime();
    if (t - lastBeat < 240_000) return;
    lastBeat = t;
    try {
      writeHeartbeat(store, { runId, progress: progress.slice(0, 300) });
    } catch {
      // a status detail
    }
  };
  const pickNext = () => {
    if (!queued) return list.length ? { ticket: list.shift(), why: 'named' } : null;
    wakeNeeds();
    // F288: a gate of yours answered while the run was on another ticket (an approval keeps the
    // status seq, so `ran` alone held the ticket, and the wait waited for a change that had come):
    // asked again, only on your approval recorded after the wait began, and once per ticket, gate
    // and approved text for the whole run. A ticket that stops at that gate again waits as any wait.
    const open = waits.filter((w) => Object.hasOwn(GATE_APPROVAL, w.kind) && ran.has(w.ticket) && !sticky.has(w.ticket));
    if (open.length) {
      let events = [];
      try {
        events = readJournal(store).events;
      } catch {
        events = [];
      }
      for (const w of open) {
        const key = answeredSince(w, { events, headNow: w.kind === 'gate-proofs' ? branchHead(store, w.ticket) : null });
        if (!key || reasked.has(key) || waitsNow(w.ticket) !== null) continue;
        reasked.add(key);
        ran.delete(w.ticket);
      }
    }
    for (let guard = 0; guard < 500; guard++) {
      // Unit 58i: a ticket this run parked isn't offered again while it is still parked (a park moves
      // its status seq, so `ran` alone let a stand-in source offer it forever: the 56b-4 loop).
      const stillParked = [...parkedHere].filter((t) => {
        try {
          return readTicketStatus(store, t)?.status?.state === 'blocked';
        } catch {
          return true;
        }
      });
      const exclude = new Set([...skipHold, ...stillParked, ...[...ran.entries()].filter(([t, seq]) => statusSeq(store, t) === seq).map(([t]) => t)]);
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
    if (code === 'landed-elsewhere') {
      ran.set(ticket, statusSeq(store, ticket));
      sticky.add(ticket);
    } else ran.delete(ticket);
    logLine(store, runId, { item: ticket, event: 'queue_skip', ticket, code });
    say({ type: 'paused', line: `${ticket} skipped: ${why}` });
  };
  const checks = causes ?? defaultCauses({ fx, env, power, usage: usage ? () => usage({ env, unattended: true, store }) : null, probe: steps.probeUsage ? () => steps.probeUsage({ cwd, env, store, runId, launchOptions }) : null });
  const sinceMin = (t0) => Math.max(0, Math.round((fx.now().getTime() - t0) / 60_000));
  // Unit 58i (58i-3): the run-wide pause. Returns { resumed: true }, or { stop } to end the run.
  const pauseRun = async (st, route, ticket) => {
    const manual = route.resumes !== 'auto';
    try {
      writeRunState(store, 'paused', ticket ? { ticket } : {});
    } catch {
      // a run state that can't move still pauses: the lines below say it
    }
    logLine(store, runId, { item: ticket ?? 'run', event: 'run_paused', code: route.code, scope: 'run', resumes: manual ? 'manual' : 'auto', cause: causeWords(route) });
    sendNotify({ event: 'paused', reason: route.code, ...(manual ? { manual: true } : { cause: route.cause }), ticket: ticket ?? null });
    if (manual) {
      say({ type: 'paused', line: `run paused: ${route.words}; ${route.command ?? 'mirai resume'}` });
      return { stop: { ...st, ticket, next: st.next ?? route.command } };
    }
    const t0 = fx.now().getTime();
    say({ type: 'paused', line: `run paused: ${route.words}; MIRAI checks every ${route.cause === 'usage' || route.cause === 'claude-login' ? '30 min' : '2 min'} and goes on when ${CAUSES[route.cause] ?? 'it clears'}. Ctrl-C stops; mirai resume continues later` });
    const every = route.cause === 'usage' || route.cause === 'claude-login' ? PROBE_POLL_MS : PAUSE_POLL_MS;
    for (;;) {
      const until = fx.now().getTime() + every;
      while (fx.now().getTime() < until) {
        if (fx.signal.aborted) break;
        beat(`paused: ${route.words}`);
        await fx.sleep(Math.min(WAIT_POLL_MS, Math.max(0, until - fx.now().getTime())));
      }
      if (fx.signal.aborted) return { stop: { kind: 'interrupted', why: 'stopped by you while the run was paused', next: 'continue: mirai resume', ticket } };
      if (Number.isFinite(fx.deadline) && fx.now().getTime() >= fx.deadline) return { stop: { ...maxHoursStop(fx, ticket), ticket } };
      let ok = false;
      try {
        ok = Boolean(await (checks[route.cause] ?? (async () => false))());
      } catch {
        ok = false;
      }
      if (ok) {
        try {
          writeRunState(store, 'running', ticket ? { ticket } : {});
        } catch {
          // as above
        }
        logLine(store, runId, { item: ticket ?? 'run', event: 'run_resumed', who: 'mirai', minutes: sinceMin(t0) });
        resetBreaker(store, runId);
        say({ type: 'resumed', line: `${CAUSES[route.cause] ?? 'the cause cleared'}: the run goes on${ticket ? ` with ${ticket}` : ''}` });
        return { resumed: true };
      }
      if (fx.now().getTime() - t0 >= idleMs) {
        return { stop: { kind: 'paused-out', code: route.code, ...(st.fault_code ? { fault_code: st.fault_code } : {}), ...(st.usage ? { usage: st.usage } : {}), why: `the run was paused ${Math.round(idleMs / 3_600_000)} h (run.idle_hours): ${route.words}`, next: `when ${CAUSES[route.cause] ?? 'the cause clears'}: mirai resume`, ticket } };
      }
    }
  };
  // Unit 58i (58i-4, 58i-5): parks `ticket` for this run; false when its state can't park.
  const parkHere = (ticket, reason, code, why, known, extra = {}, step = null) => {
    try {
      parkTicket(store, ticket, { step, reason, cause: code, why: `${code}: ${String(why ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 260)}` });
    } catch {
      return false;
    }
    parkedHere.add(ticket);
    parked += 1;
    logLine(store, runId, { item: ticket, event: 'queue_park', ticket, reason, code, scope: known ? 'ticket' : 'unknown', known: known ? 'known' : 'unknown', ...extra });
    const deps = dependantsOf(store, ticket);
    say({ type: 'paused', line: `${ticket} parked (${reason}: ${code}); ${deps.length ? `${deps.length} ticket${deps.length === 1 ? '' : 's'} after it wait, ` : ''}the run goes on with the others` });
    sendNotify({ event: 'parked', ticket, reason: code, waiting: deps.length });
    return true;
  };
  // A ticket's wait (a gate, a park, a "needs you"): noted and notified, and the next ticket goes on.
  const noteWait = async (ticket, st, pick) => {
    const landCondition = st.land ? (['mirai-verify', 'ci-failed', 'ci-pending', 'merge-method'].includes(st.land.condition) ? st.land.condition : 'refused') : null;
    if (landCondition === 'merge-method') mergeMethodHit = ticket;
    const w = { ticket, kind: st.kind, why: st.why ?? null, condition: landCondition, epic: pick?.epic ?? null, reasons: st.reasons ?? [], step: st.step ?? null, seq: seqNow(store), ...(st.kind === 'gate-proofs' ? { head: branchHead(store, ticket) } : {}), parkReason: st.kind === 'parked' ? (/\(([a-z][a-z-]{0,30})\)/.exec(st.why ?? '')?.[1] ?? null) : null };
    waits.push(w);
    if (st.code === 'needs-setup') setupWaits.add(ticket);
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
      // Unit 58i (58i-10): the second plan's notification says how many plans wait.
      const plans = st.kind === 'gate-plan' ? new Set(waits.filter((x) => x.kind === 'gate-plan' && (x.ticket === ticket || waitsNow(x.ticket) === 'gate-plan')).map((x) => x.ticket)).size : 0;
      sendNotify({ event: 'waits', ...w, ...(plans >= 2 ? { plans } : {}), ...(open ? { open } : {}) });
    }
  };
  // Unit 58i (58i-19, F282): a ticket parked `after-missing` whose ticket can't land by itself (parked,
  // dropped, set aside, a cycle) is said once per run, never waited on silently.
  const heldSaid = new Set();
  const sayHeld = (ticket, needs, why) => {
    const k = `${ticket}:${needs}:${why}`;
    if (heldSaid.has(k)) return;
    heldSaid.add(k);
    logLine(store, runId, { item: ticket, event: 'queue_needs_held', ticket, needs, why: String(why).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 200) });
    say({ type: 'paused', line: `${ticket} waits for ${needs}, but ${why}: it won't land by itself; settle ${needs} first (mirai show ${needs}), or mirai unpark ${ticket} --retry` });
    sendNotify({ event: 'waits', ticket, kind: 'parked', why: `waits for ${needs}: ${why}`, parkReason: 'after-missing' });
  };
  // Each pick: an `after-missing` ticket whose ticket landed wakes (once per ticket and dependency).
  const wakeNeeds = () => {
    if (!anyNeeds(store)) return;
    let list = [];
    try {
      list = needsNow({ store, world: readQueueWorld({ store, cwd, env }) });
    } catch {
      return;
    }
    for (const n of list) {
      if (n.action === 'held') sayHeld(n.ticket, n.needs, n.held);
      if (n.action !== 'wake') continue;
      try {
        if (wakeTicket(store, n) === null) continue;
      } catch {
        continue;
      }
      logLine(store, runId, { item: n.ticket, event: 'queue_woke', ticket: n.ticket, woke_by: 'dependency', needs: n.needs });
      say({ type: 'resumed', line: `${n.ticket} wakes: ${n.needs} landed; it takes in the epic branch and builds again` });
    }
  };
  // 58i-19 (1): in an epic, a step that stopped for you parks its ticket, so it no longer holds the
  // epic; (2)-(4) a stop that names the ticket it needs parks `after-missing` (or for you, with why).
  // Null when the ticket can't park here (the wait stays).
  // `flowOf`: a stand-in for the epics' flows (tests); else the project's.
  const flowOfEpic = (() => {
    let fn = flowOf;
    return (epic) => {
      try {
        fn = fn ?? epicFlowFn({ store, cwd, env });
        return fn(epic);
      } catch {
        return null;
      }
    };
  })();
  const parkForEpic = (ticket, st) => {
    const from = readTicketStatus(store, ticket)?.status?.state ?? null;
    if (!['in-progress', 'in-review', 'ready-for-dev'].includes(from)) return null;
    let j = null;
    if (typeof st.needs_ticket === 'string') {
      try {
        j = judgeNeeds({ store, world: readQueueWorld({ store, cwd, env }), ticket, needs: st.needs_ticket });
      } catch {
        j = null;
      }
    }
    if (j?.kind === 'after-missing') {
      try {
        recordNeeds(store, ticket, { needs: j.needs, at: fx.now().toISOString() });
      } catch {
        return null;
      }
      if (!parkHere(ticket, 'after-missing', 'after-missing', `needs ${j.needs}, which isn't in its after: and hasn't landed (${j.state}); it builds again by itself once ${j.needs} lands`, true, { needs: j.needs })) return null;
      if (Object.hasOwn(HELD, j.state)) sayHeld(ticket, j.needs, `${j.needs} is ${HELD[j.state]}`);
      return { go: true };
    }
    if (j?.cycle) {
      const other = j.cycle.find((t) => t !== ticket);
      if (!parkHere(ticket, 'needs-you', 'needs-cycle', j.why, true)) return null;
      const os = readTicketStatus(store, other)?.status ?? null;
      if (['in-progress', 'in-review', 'ready-for-dev'].includes(os?.state)) parkHere(other, 'needs-you', 'needs-cycle', j.why, true);
      else if (os?.state === 'blocked' && os.park_reason === 'after-missing') {
        try {
          markCycle(store, other, j.cycle);
        } catch {
          // its wake checks the dependency again
        }
        sayHeld(other, ticket, `a cycle with ${ticket}`);
      }
      return { go: true };
    }
    const code = j?.code ?? (/^[a-z][a-z0-9_-]{0,63}$/.test(st.code ?? '') ? st.code : 'needs-you');
    return parkHere(ticket, 'needs-you', code, j?.why ?? st.why ?? 'a step of it stopped for you', true) ? { go: true } : null;
  };
  // Unit 58i: settles a queue run's stop by its scope. Returns { go: true } (the next ticket),
  // { again: true } (a pause cleared: pick again), or { stop } (the run ends).
  const settle = async (ticket, st, pick) => {
    // A broken config, store, trust, key or disk stops the run, saved and notified; it is never a ticket's
    // park. Any other unexpected error is: the unknown route below (56b-3/56b-4 stopped the run for it, F351).
    const route = routeOf(st);
    if ((st.whole_run && route.route !== 'pause') || (st.kind === 'error' && fx.signal.aborted)) return { stop: { ...st, ticket } };
    // 58i-19 (1): no stop leaves an epic ticket in progress and waiting; a QA command to add
    // (needs-setup) keeps its own wait, and so do a ship or rebase stop and a merge setting (every
    // ticket's). Unit 58j: a land that needs you (its CI is red) parks: it held the whole epic.
    // `blocked`: main and the epic conflict just now; the stopped ticket would hold it after your merge too
    // (58j-S1, seed 27219).
    if (queued && st.kind === 'needs-you' && st.code !== 'needs-setup' && st.land?.condition !== 'merge-method' && !['ship', 'rebase'].includes(st.step) && pick?.epic && ['epic', 'blocked'].includes(flowOfEpic(pick.epic))) {
      const parked1 = parkForEpic(ticket, st);
      if (parked1) return parked1;
    }
    // The unknown stop's probe: the ticket tried after it ended. Skips, pauses and your limits say
    // nothing about it.
    if (probe && ticket !== probe.parked && !['skip', 'pause', 'end'].includes(route.route)) {
      const same = route.route === 'unknown' && route.code === probe.code && st.error_at === probe.at;
      logLine(store, runId, { item: ticket, event: 'unknown_probe', parked: probe.parked, tried: ticket, result: same ? 'same' : 'other' });
      const was = probe;
      probe = null;
      if (same) {
        const stop = { kind: 'paused-out', code: route.code, scope: 'unknown', why: `the same unknown stop (${route.code}) came back at ${ticket} after ${was.parked}: likely a MIRAI or machine problem, so the run pauses for you`, next: `look at it (mirai show ${was.parked}, mirai show ${ticket}), then mirai resume`, ticket };
        logLine(store, runId, { item: ticket, event: 'run_paused', code: route.code, scope: 'unknown', resumes: 'manual', cause: 'the same unknown stop came back' });
        sendNotify({ event: 'paused', reason: 'unknown', manual: true, ticket });
        return { stop };
      }
    }
    switch (route.route) {
      case 'skip':
        skip(ticket, st.code ?? route.code, `${st.why ?? route.words}${route.code === 'epic-blocked' && st.next ? `; yours: ${st.next}` : ''}`);
        return { go: true };
      case 'pause': {
        // MIRAI sees the network, not the host's own trouble: a host that fails the same ticket again
        // right after the network answered parks it for you, so the others go on.
        const key = `${ticket}:${st.step ?? ''}:${route.code}:${statusSeq(store, ticket)}`;
        // F372: a night can have more than two outages, so a stop counts only when the network answers
        // right now: then it isn't the internet, and the run must not wait for ever.
        const counts = route.cause === 'network' && await checks.network();
        if (counts && route.code === 'offline') {
          st = { ...st, why: `the network answers, but Claude Code still starts or ends as if it didn't: ${st.fault_why ?? st.why}` };
        }
        if (counts && (cameBack.get(key) ?? 0) >= HOST_TRIES && parkHere(ticket, 'refused', route.code, st.why ?? route.words, true)) return { go: true };
        const p = await pauseRun(st, route, ticket);
        if (p.stop) return { stop: p.stop };
        if (counts) cameBack.set(key, (cameBack.get(key) ?? 0) + 1);
        return { again: true };
      }
      case 'end':
        return { stop: { ...st, ticket } };
      case 'park':
        // F372: a git or host call cut in the middle says nothing of the internet in its own words: the
        // network is asked before the ticket parks for it.
        if (route.rule === 'family: git-host' && !(await checks.network())) {
          const p = await pauseRun(st, routeOf({ kind: 'refused', code: 'offline' }), ticket);
          return p.stop ? { stop: p.stop } : { again: true };
        }
        if (parkHere(ticket, route.park ?? 'refused', route.code, st.why ?? route.words, true)) return { go: true };
        await noteWait(ticket, { ...st, kind: 'needs-you' }, pick);
        return { go: true };
      case 'unknown':
        if (parkHere(ticket, 'unknown', route.code, st.kind === 'error' ? `${route.words} in MIRAI (${st.step ?? st.error_where})${st.crash ? `; its text is in the store: ${st.crash}` : ''}` : st.why ?? route.words, false, {}, st.step ?? st.error_where)) {
          probe = { parked: ticket, code: route.code, at: st.error_at };
          return { go: true };
        }
        // An error whose ticket can't be parked: you dropped it meanwhile, or it ended (the others go on);
        // else the store takes no writes.
        if (st.kind === 'error') {
          const now1 = readTicketStatus(store, ticket)?.status?.state;
          if (['ready-for-dev', 'in-progress', 'in-review'].includes(now1)) return { stop: { ...st, ticket } };
          probe = { parked: ticket, code: route.code, at: st.error_at };
          skip(ticket, 'not-runnable', `${route.words} in MIRAI once it was ${now1}`);
          return { go: true };
        }
        await noteWait(ticket, { ...st, kind: 'needs-you' }, pick);
        return { go: true };
      default:
        await noteWait(ticket, st, pick);
        return { go: true };
    }
  };
  // Unit 58i (58i-9, 58i-10): nothing ready and only waits left: the run waits for your approval or
  // unpark. Returns { pick } when a ticket woke it, else { stop }; null when nothing waits.
  const waitForYou = async () => {
    const pending = pendingWaits();
    if (!pending.length) return null;
    const plans = pending.filter((w) => w.now === 'gate-plan');
    try {
      writeRunState(store, 'waiting');
    } catch {
      return null;
    }
    logLine(store, runId, { item: 'run', event: 'queue_waiting', waits: pending.length, plans: plans.length });
    const block = plans.length >= 2 ? sittingBlock(store, plans) : null;
    if (block) say({ type: 'sitting', plans: block.plans, line: block.line });
    say({ type: 'paused', line: `waiting for you: ${pending.map((w) => `${w.ticket} (${w.now})`).slice(0, 6).join(', ')}${pending.length > 6 ? ', …' : ''}; the run goes on after your approval or unpark (mirai inbox)` });
    let mark = seqMark(store, setupWaits.size > 0);
    const t0 = fx.now().getTime();
    const end = (stop) => {
      try {
        writeRunState(store, 'stopped');
      } catch {
        // the end below writes it
      }
      return { stop };
    };
    for (;;) {
      beat('waiting for your approval or unpark');
      await fx.sleep(WAIT_POLL_MS);
      if (fx.signal.aborted) return end({ kind: 'interrupted', why: 'stopped by you while the run waited', next: 'continue: mirai resume' });
      if (Number.isFinite(fx.deadline) && fx.now().getTime() >= fx.deadline) return end(maxHoursStop(fx, null));
      if (fx.now().getTime() - t0 >= idleMs) return end({ kind: 'waiting', code: 'waiting', why: `nothing was ready for ${Math.round(idleMs / 3_600_000)} h (run.idle_hours); the queue is kept`, next: 'mirai inbox, then mirai resume' });
      const m = seqMark(store, setupWaits.size > 0);
      if (m === mark) continue;
      mark = m;
      // Something of yours changed: the tickets that ran ask again (a gate answered keeps its seq).
      for (const t of [...ran.keys()]) if (!sticky.has(t)) ran.delete(t);
      skipHold.clear();
      const p = pickNext();
      if (!p) continue;
      try {
        writeRunState(store, 'running');
      } catch {
        // as above
      }
      logLine(store, runId, { item: p.ticket, event: 'queue_woke', ticket: p.ticket, woke_by: parkedHere.has(p.ticket) ? 'unpark' : setupWaits.has(p.ticket) ? 'setup' : 'approval' });
      say({ type: 'resumed', line: `${p.ticket} is ready again: the run goes on` });
      return { pick: p };
    }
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
      if (fx.asks.stopAsked()) {
        stop = { kind: 'interrupted', why: 'stopped by you', next: 'continue: mirai resume' };
        break;
      }
      current = null;
      let pick = woke ?? pickNext();
      woke = null;
      if (!pick && queued && idleWait) {
        const w = await waitForYou();
        if (w?.stop) {
          stop = w.stop;
          break;
        }
        pick = w?.pick ?? null;
      }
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
          const st = { kind: 'limit', code: `usage-${u.cap}`, why: `no new ticket: ${u.why}`, next: u.cap === 'reserve' ? 'after your usage resets: mirai resume' : 'mirai resume', ticket, ...(u.numbers && Object.keys(u.numbers).length ? { usage: u.numbers } : {}) };
          // Unit 58i (58i-3): a usage stop pauses the run until the usage allows the next ticket.
          const s1 = await settle(ticket, st, pick);
          if (s1.stop) {
            stop = s1.stop;
            break;
          }
          continue;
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
              pre = queued && (red || isRedteamRefusal(err.code)) ? redteamStaleStop(red ?? err, ticket) : { kind: 'refused', why: err.message, next: err.hint ?? 'mirai doctor', code: err.code ?? 'preflight', ...(queued ? { preflight: true } : {}) };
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
        if (queued) {
          // Unit 58i: the preflight is the machine's: a red that isn't a known code pauses the run for
          // you (mirai doctor), it never parks the ticket.
          const s1 = pre.preflight && routeOf(pre).route !== 'pause' ? { stop: (await pauseRun(pre, { code: /^[a-z][a-z0-9_-]{0,63}$/.test(pre.code) ? pre.code : 'preflight', route: 'pause', resumes: 'manual', command: 'mirai doctor, then mirai resume', words: 'a preflight check is red' }, ticket)).stop } : await settle(ticket, pre, pick);
          if (s1.stop) {
            stop = s1.stop;
            break;
          }
          continue;
        }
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
        if (queued) {
          const s1 = await settle(ticket, { kind: 'refused', why: err.message, next: err.hint ?? null, code: err.code ?? null, ...(wholeRun(err) ? { whole_run: true } : {}) }, pick);
          if (s1.stop) {
            stop = s1.stop;
            break;
          }
          // Unit 58j: not started, and perhaps not parked either (the store takes no writes): asked again only
          // once its status moves, never at once and for ever (seed 1215).
          if (!s1.again) ran.set(ticket, statusSeq(store, ticket));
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
      // F298 (58i rehearsal): the tree before this ticket's steps, for the net after them.
      let treeBefore = null;
      try {
        treeBefore = workTreeChanges(store.checkout, store.gitEnv);
      } catch {
        treeBefore = null;
      }
      let t;
      try {
        t = await ticketSteps({ cwd, env, store, runId, ticket, via, launchOptions, steps, say: autoSay, now, sleep, configOverride, done: steps1, notes, fx });
      } catch (err) {
        t = { stopped: errorStop(err, 'step', ticket, say, store), endState: 'stopped' };
      }
      done.push(...steps1.map((x) => ({ ...x, ticket })));
      // F298: files this ticket's own launches wrote and left uncommitted (the tree clean before its
      // steps) are kept as its cut-short patch and put back, so one ticket never stops the epic on
      // dirty-tree. Anything else is never touched: the next step stops on it, yours.
      if (queued) {
        try {
          const kept = keepStepLeftovers({ store, ticket, runId, before: treeBefore, now });
          if (kept?.patch) notes.push(`${ticket}: its step left ${kept.files.length} uncommitted file(s) (${kept.files.slice(0, 5).join(', ')}${kept.files.length > 5 ? ', …' : ''}); kept, the tree put back for the next ticket. To get them back: git apply ${shellQuote(kept.abs)}`);
          if (kept?.others?.length) notes.push(`${ticket}: ${kept.others.length} uncommitted change(s) no launch of it wrote (${kept.others.slice(0, 5).join(', ')}): left as they are; the run stops on them (dirty-tree)`);
        } catch (err) {
          notes.push(`${ticket}: its step's uncommitted changes couldn't be kept (${String(err.message).slice(0, 160)}); the tree is as it left it`);
        }
      }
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
        // Unit 58i (58i-5): a ticket that ended well answers the unknown stop's probe: another outcome.
        if (queued && probe && ticket !== probe.parked) {
          logLine(store, runId, { item: ticket, event: 'unknown_probe', parked: probe.parked, tried: ticket, result: 'other' });
          probe = null;
        }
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
      if (queued) {
        const s1 = await settle(ticket, st, pick);
        if (s1.stop) {
          stop = s1.stop;
          results[ticket] = { state: 'stopped', stop };
          break;
        }
        // The pause's cause cleared: the ticket is taken again. Left in `ran`, nothing picked it any
        // more: the run waited, or ended as "nothing ready" with the whole epic behind it (58j).
        if (s1.again) ran.delete(ticket);
        continue;
      }
      if (GOES_ON.includes(st.kind)) {
        const landCondition = st.land ? (['mirai-verify', 'ci-failed', 'ci-pending', 'merge-method'].includes(st.land.condition) ? st.land.condition : 'refused') : null;
        const condition = landCondition;
        if (landCondition === 'merge-method') mergeMethodHit = ticket;
        const w = { ticket, kind: st.kind, why: st.why ?? null, condition: landCondition ?? condition, epic: pick.epic ?? null, reasons: st.reasons ?? [], step: st.step ?? null, seq: seqNow(store), ...(st.kind === 'gate-proofs' ? { head: branchHead(store, ticket) } : {}), parkReason: st.kind === 'parked' ? (/\(([a-z][a-z-]{0,30})\)/.exec(st.why ?? '')?.[1] ?? null) : null };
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
    // Unit 56b (56-3, B2): the net. Any throw in the loop outside a ticket's steps (the pick, the
    // progress write) ends the run `stopped` with stop reason `error`; the report and the notification
    // below still run. The ticket keeps its state, and mirai resume continues it.
    stop = errorStop(err, 'queue', current, say, store);
    if (current) results[current] = { state: 'stopped', stop };
  } finally {
    stop = fx.asks.settled(stop, { queue: queue ?? { names: tickets }, ticket: stop?.ticket ?? null });
    try {
      const s = readRunState(store);
      const endState = stop ? 'stopped' : 'finished';
      const lastTicket = stop?.ticket ?? order.at(-1);
      if (s?.run_id === runId && ['running', 'paused', 'waiting'].includes(s.state)) writeRunState(store, s.state === 'running' ? endState : 'stopped', lastTicket ? { ticket: lastTicket } : {});
      let share = 0;
      try {
        share = readRunLog(store, runId).lines.filter((l) => l.event === 'agent_run' && typeof l.limit_share === 'number').reduce((t, l) => t + l.limit_share, 0);
      } catch {
        share = 0;
      }
      const untouched0 = queued ? [] : tickets.filter((t) => results[t].state === 'untouched');
      withSeq(store, ({ take, runLine }) => runLine(runId, take(), { item: 'run', event: 'run_finished', tickets_done: finished, tickets_parked: parked, limit_share: Math.min(100, Math.round(share * 100) / 100), ...(stop?.code && /^[a-z][a-z0-9_-]{0,63}$/.test(stop.code) ? { stop_code: stop.code } : {}), ...(stop?.usage ? { usage: usageNumbers(stop.usage) } : {}), ...(stop?.fault_code ? { fault_code: stop.fault_code } : {}), ...errorFields(stop), ...(queued ? {} : refusedFields(stop)), untouched: untouched0, ...(queued ? { stop_reason: stopReasonOf(stop), auto_approved: autoApproved, waits: openWaits().length, skipped: skipped.length, ...endFields(stop, { waits: openWaits(), skipped: stop ? skipped : [...skipped, ...neverStarted({ store, cwd, env, names: queue?.names ?? null, but: [...waits, ...skipped].map((x) => x.ticket) })] }) } : {}) }));
    } finally {
      awake.stop();
      release();
    }
  }
  // Unit 58j (S3, F309): each ticket that started over in this run, why, and where its old work is.
  try {
    for (const e of readJournal(store).events) if (e.type === 'attempt_started' && e.seq > (startedAt ?? Infinity)) notes.push(`${e.ticket}, ${attemptWords(e)}`);
  } catch {
    // a note only
  }
  const untouched = queued ? [] : tickets.filter((t) => results[t].state === 'untouched');
  if (stop && untouched.length) notes.push(`not started, as they were: ${untouched.join(', ')}`);
  // Unit 56 (56-5, K1): the run's report (model, text, page), saved once it has ended; a failure is a
  // note and a `report_failed` line, never the run's.
  let report = null;
  if (queued && steps.writeRunReport) {
    try {
      report = (await steps.writeRunReport({ cwd, env, runId, extra: { notes: [...notes], waits: openWaits() }, ...(launchOptions.hostOf ? { hostOf: launchOptions.hostOf } : {}) })) ?? null;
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
    sendNotify({ event: 'run-ended', reason, faultCode: stop?.fault_code ?? null, landed: c ? c.landed : landed, mrs: c ? c.mrs : mrs, parked: c ? c.parked : openWaits().filter((w) => w.kind === 'parked').length, skipped: c ? c.skipped : skipped.length, waits: openWaits(), stop, short: report?.model?.words?.short ?? hostWords(null).short, ...(report?.link ? { open: report.link } : {}) });
  }
  await Promise.allSettled(pending);
  return { runId, outcome: stop ? 'stopped' : 'finished', stop, stopReason: reason, preset: effective, tickets: results, order, untouched, steps: done, notes, waits: openWaits(), skipped, autoApproved, ...(report ? { report } : {}) };
}

// How a queue run ended, for its run_finished line and its report: why, the scope and the rule of the
// scope table that ended it, and the way forward (58h-4, 58i-1). Unit 58j (F313): every end says all
// of it, one that found nothing ready too.
// F353: a ticket that waited and finished later in the same run is not left over.
const oneLine = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
// F313: the queue's tickets no pick ever reached: what each one waits for ([{ ticket, code }]).
function neverStarted({ store, cwd, env, names, but }) {
  try {
    const world = readQueueWorld({ store, cwd, env });
    const landed = (t) => ['integrated', 'done'].includes(world.states.get(t));
    return queueScope({ store, world, items: names ? resolveNames({ store, names, world }) : null })
      .filter((t) => ['draft', 'ready-for-dev'].includes(t.state) && !but.includes(t.ticket))
      .map((t) => ({ ticket: t.ticket, code: t.state === 'draft' ? 'not approved' : t.after.some((a) => !landed(a)) ? `after ${t.after.filter((a) => !landed(a)).join(', ')}` : 'not started' }));
  } catch {
    return [];
  }
}

export function endFields(stop, { waits = [], skipped = [] } = {}) {
  if (!stop) {
    const left = [...waits.map((w) => `${w.ticket} (${w.kind === 'parked' ? 'parked' : w.kind})`), ...skipped.map((x) => `${x.ticket} (${x.code})`)];
    const why = left.length ? `nothing more is ready; not finished: ${left.slice(0, 8).join(', ')}${left.length > 8 ? ` and ${left.length - 8} more` : ''}` : 'nothing more is ready: every ticket of the queue ended';
    return { stop_why: oneLine(why, 500), stop_scope: 'end', stop_rule: 'end: nothing-ready', stop_next: waits.length ? 'mirai inbox' : 'mirai status' };
  }
  const why = oneLine(stop.why, 500);
  let rec = null;
  try {
    rec = stopRecord({ stop, ticket: stop.ticket ?? null });
  } catch {
    return why ? { stop_why: why } : {};
  }
  const r = routeOf(stop);
  const scope = stop.scope ?? r.scope;
  const rule = /^[a-z]{1,10}(: [a-z0-9_ ()-]{1,80})?$/.test(r.rule) ? r.rule : null;
  const next = oneLine(stop.next ?? rec.next, 300);
  return { ...(why ? { stop_why: why } : {}), stop_scope: ['run', 'ticket', 'end', 'unknown'].includes(scope) ? scope : 'unknown', ...(rule ? { stop_rule: rule } : {}), ...(next ? { stop_next: next } : {}) };
}

// A stop's breaker count back to 0 (mirai resume of a queue, for row 55).
export const resetBreaker = (store, runId) => recordFault(store, runId, { fault: false, reset: true });
