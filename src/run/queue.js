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
import { newRunId, readRunState, recordProgress, startRun, writeRunState } from '../store/run.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';
import { envFault } from './faults.js';
import { prepareCheckout } from './checkout.js';
import { epicFetch, machineKeyMissing } from '../epic/flow.js';
import { machineReady } from '../sign/signer.js';
import { checkStart, faultContext, knownTicket, logLine, onFault, STEPS, stayAwake, ticketSteps, unknownTicketError } from './drive.js';
import { envRecheck } from './recheck.js';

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

export async function driveQueue({ cwd, env, tickets, via = 'terminal', launchOptions = {}, steps = STEPS, onEvent = () => {}, now = () => new Date(), sleep, caffeinate = stayAwake, configOverride = null, preflight = doctorPreflight, recheck = envRecheck, power = readPower, wake = readWake, random = Math.random }) {
  const store = openStore({ cwd, env });
  const notes = [];
  const say = (e) => {
    try {
      onEvent(e);
    } catch {
      // a display only
    }
  };
  if (!Array.isArray(tickets) || !tickets.length) throw fail('no tickets to run', 'no-tickets', 'name at least one ticket');
  // Every key first (F131): a mistyped one refuses the whole run before anything starts.
  for (const t of tickets) if (!knownTicket(store, t)) throw unknownTicketError(store, t);
  const power0 = power();
  const low0 = batteryStop(power0);
  if (low0) throw fail(`the run didn't start: ${low0.why}`, 'power', 'plug in, then run it again');
  const warn = batteryWarning(power0);
  if (warn) notes.push(warn);
  const vnote = versionNote(env, VERSION);
  if (vnote) notes.push(vnote);
  const runId = newRunId(now());
  const { release } = acquireRunLock(store, runId, env);
  const config0 = configOverride ?? trustedConfig(snapshot({ cwd, env }));
  startRun(store, { runId, preset: config0.preset ?? 'supervised', now });
  const awake = caffeinate();
  if (awake.note) notes.push(awake.note);
  const fx = faultContext({ store, runId, config: config0, say, now, sleep, signal: launchOptions.signal ?? null, recheck, power, wake, random, cwd, env });
  const results = Object.fromEntries(tickets.map((t) => [t, { state: 'untouched' }]));
  const done = [];
  let stop = null;
  let finished = 0;
  let parked = 0;
  try {
    logLine(store, runId, { item: 'run', event: 'power', source: power0.source, ...(Number.isInteger(power0.percent) ? { percent: power0.percent } : {}) });
    for (const ticket of tickets) {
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
              pre = { kind: 'refused', why: err.message, next: err.hint ?? 'mirai doctor', code: err.code ?? 'preflight' };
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
        stop = { kind: 'refused', why: err.message, next: err.hint ?? null, code: err.code, ticket };
        break;
      }
      results[ticket] = { state: 'running' };
      recordProgress(store, { ticket });
      const steps1 = [];
      const t = await ticketSteps({ cwd, env, store, runId, ticket, via, launchOptions, steps, say, now, sleep, configOverride, done: steps1, notes, fx });
      done.push(...steps1.map((s) => ({ ...s, ticket })));
      if (t.endState === 'finished') {
        finished += 1;
        results[ticket] = { state: 'finished', ...(t.mr ? { mr: t.mr } : {}) };
      } else {
        results[ticket] = { state: 'stopped', stop: t.stopped };
        if (t.stopped?.kind === 'parked') parked += 1;
      }
      // Back on the integration branch for the next ticket, when the tree is clean.
      try {
        const trust = snapshot({ cwd, env });
        if (!workTreeChanges(store.checkout, store.gitEnv).length && symbolicBranch(store.checkout, 'HEAD', store.gitEnv) !== trust.branch) switchBranch(store.checkout, trust.branch, null, store.gitEnv);
      } catch (err) {
        notes.push(`couldn't switch back to the integration branch: ${err.message}`);
      }
      if (t.endState !== 'finished' && !GOES_ON.includes(t.stopped?.kind)) {
        stop = { ...t.stopped, ticket };
        break;
      }
    }
  } finally {
    try {
      const s = readRunState(store);
      const endState = stop ? 'stopped' : 'finished';
      if (s?.run_id === runId && ['running', 'paused'].includes(s.state)) writeRunState(store, endState, { ticket: stop?.ticket ?? tickets.at(-1) });
      let share = 0;
      try {
        share = readRunLog(store, runId).lines.filter((l) => l.event === 'agent_run' && typeof l.limit_share === 'number').reduce((t, l) => t + l.limit_share, 0);
      } catch {
        share = 0;
      }
      withSeq(store, ({ take, runLine }) => runLine(runId, take(), { item: 'run', event: 'run_finished', tickets_done: finished, tickets_parked: parked, limit_share: Math.min(100, Math.round(share * 100) / 100), ...(stop?.fault_code ? { fault_code: stop.fault_code } : {}), untouched: tickets.filter((t) => results[t].state === 'untouched') }));
    } finally {
      awake.stop();
      release();
    }
  }
  const untouched = tickets.filter((t) => results[t].state === 'untouched');
  if (stop && untouched.length) notes.push(`not started, as they were: ${untouched.join(', ')}`);
  return { runId, outcome: stop ? 'stopped' : 'finished', stop, tickets: results, untouched, steps: done, notes };
}

// A stop's breaker count back to 0 (mirai resume of a queue, for row 55).
export const resetBreaker = (store, runId) => recordFault(store, runId, { fault: false, reset: true });
