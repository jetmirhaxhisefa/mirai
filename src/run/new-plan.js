import { latestQa } from '../agent/qa-records.js';
import { openDisputes, readDisputes } from '../agent/review.js';
import { MAX_NEW_PLANS, newPlansOf } from '../store/attempt.js';
import { workTreeChanges } from '../store/git.js';
import { readRunLog } from '../store/run-log.js';
import { readTicketStatus, ticketsInStore } from '../store/tickets.js';
import { replanTicket } from './set-aside.js';
import { readOwnCheck } from './own-check.js';

// Unit 58j (T4): a plan that turns out wrong is written again by MIRAI, at most MAX_NEW_PLANS times per
// ticket (one count, the journal's `attempt_started` lines). Each is a new attempt: the old work kept
// aside, the reason the planner's note, and the new plan through the same gates (a high-risk one
// waits for you again). After that, and for any other stop, the ticket is yours. The loop guard's
// "same problem again" and a wrong locked red test make theirs inside the step (src/agent/fix.js,
// review.js, replace-tests.js), from the same count.

// The developer agrees with every open finding and says the plan has no room for it; and each rests
// on a criterion, an ADR or a convention, so a reviewer's wish alone never makes a new plan. F382: one the
// judge says stands goes with them: the new attempt is reviewed from the start.
export function noRoomInPlan(store, ticket) {
  const all = readDisputes(store, ticket);
  const open = openDisputes(all);
  return open.length > 0 && open.every((d) => (d.because === 'not-in-plan' || all.judgement?.[d.id]?.ruling === 'stands') && ['ac', 'adr', 'rule'].includes(d.finding?.basis?.kind));
}

// The park reasons and build stops a new plan answers, each with its cause in the closed list
// (ATTEMPT_CAUSES). Not here: "the finding is wrong", every safety stop (scope, a protected path, an
// install), a plan that failed its own check twice (bad-plan), a missing QA command.
const PARKS = Object.freeze({
  cap: () => 'rounds-used',
  'no-progress': () => 'rounds-used',
  'rebase-conflict': () => 'no-rebase',
  // Every criterion QA couldn't check failed for its data, its way in or its permission.
  'qa-blocked': (store, ticket) => {
    const open = (latestQa(store, ticket)?.record?.verdict?.acs ?? []).filter((a) => a.result === 'inconclusive');
    return open.length && open.every((a) => a.cause === 'unreachable-data') ? 'qa-unreachable' : null;
  },
  disputed: (store, ticket) => (noRoomInPlan(store, ticket) ? 'missing-in-plan' : null),
});
const BUILD_STEPS = Object.freeze(['build', 'fix', 'recheck']);

// Why a stop of a step asks for a new plan, or null.
export function newPlanCause(store, ticket, stop) {
  if (!stop || typeof stop.step !== 'string' || stop.needs_ticket) return null;
  if (stop.kind === 'parked') {
    const status = readTicketStatus(store, ticket)?.status ?? null;
    // A new plan can't help where MIRAI's own check refused the same work twice.
    return status?.state === 'blocked' && !(status.own_check && !readOwnCheck(store, ticket)?.changed) && Object.hasOwn(PARKS, status.park_reason ?? '') ? PARKS[status.park_reason](store, ticket) : null;
  }
  if (stop.kind !== 'needs-you' || !BUILD_STEPS.includes(stop.step)) return null;
  if (stop.cause === 'old-test') return 'old-test-changes';
  if (stop.cause === 'plan') return 'blocked-by-plan';
  if (stop.code !== `${stop.step}-blocked`) return null;
  return stop.blocked_kind === 'old-test-changes' ? 'old-test-changes' : 'blocked-by-plan';
}

// The new plan's start, for a stop with a cause while one is left: { cause, n, of, kept_as }, or null
// (the stop is yours). A work tree with changes stays as it is, for you.
export function takeNewPlan({ store, ticket, stop, now }) {
  const cause = ticket ? newPlanCause(store, ticket, stop) : null;
  if (!cause) return null;
  const n = newPlansOf(store, ticket);
  if (n >= MAX_NEW_PLANS || workTreeChanges(store.checkout, store.gitEnv).length) return null;
  const { kept_as: kept = null } = replanTicket(store, ticket, { cause, note: stop.why ?? cause, ...(now ? { now } : {}) });
  return { cause, n: n + 1, of: MAX_NEW_PLANS, kept_as: kept };
}

// The new plan that answers a park of a run follows it at once, unless the run died between the two: its
// resume takes it then, instead of asking you (seeds 10532 and 18586). Returns the run's notes.
export function plansCutOff({ store, runId, now }) {
  const notes = [];
  try {
    const from = readRunLog(store, runId).lines[0]?.seq;
    for (const t of ticketsInStore(store)) {
      const s = readTicketStatus(store, t)?.status;
      if (s?.state !== 'blocked' || !(s.seq > from)) continue;
      const plan = takeNewPlan({ store, ticket: t, stop: { kind: 'parked', step: 'resume', why: s.note }, now });
      if (plan) notes.push(`${t}: MIRAI plans it again (${plan.cause}; ${plan.n} of ${plan.of}): the run had stopped right after its park`);
    }
  } catch {
    // it stays parked, and is yours
  }
  return notes;
}
