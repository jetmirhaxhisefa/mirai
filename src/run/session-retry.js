import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { normalRoundsOf, retryTarget, startsOver } from '../cli/commands/unpark.js';
import { openItems } from '../unpark/interview.js';
import { upholdDisputes } from '../agent/review.js';
import { checkHint, writeHint } from '../agent/session-hint.js';
import { grantRounds, readLoop } from '../loop/guard.js';
import { latestQa } from '../agent/qa-records.js';
import { plain } from '../status/text.js';
import { branchKeys } from '../sign/keys.js';
import { MAX_NEW_PLANS, newPlansOf } from '../store/attempt.js';
import { symbolicBranch, workTreeChanges } from '../store/git.js';
import { readJournal, withSeq } from '../store/journal.js';
import { readRunState } from '../store/run.js';
import { readTicketStatus, writeTicketStatusIn } from '../store/tickets.js';
import { unparkCommand } from './drive.js';
import { noRoomInPlan } from './new-plan.js';
import { lastSignature, miraiBuild, readOwnCheck } from './own-check.js';
import { branchesOf, clearOldWork, keepPlan, replanTicket, startAttemptIn } from './set-aside.js';

// Unit 58i (58i-14, Jet's A 2026-12-22, after BKT-61's QA park): `retry` from your session, with no
// key. It does what `mirai unpark <T> --retry` does with no interview (the same place to go back to, the
// same fresh rounds for a loop-guard park, the disputed findings stand), and writes a `session_retried`
// line (no signature: the park, its cause, the MIRAI that ran, the move, the run). One retry per cause (the
// park's step and detailed code) and per MIRAI build, at most MAX_SESSION_RETRIES per ticket between two
// signed moves of yours. --accept, --drop, your own --replan and every approval keep the key.
//
// `retry --replan "<why>"`: another plan, where the same work again can't pass but other work can. It is one
// of MIRAI's two new plans per ticket and one of these three moves, so it can't loop. The old plan and work
// are kept (replanTicket), and the new plan meets every gate any plan meets.
export const MAX_SESSION_RETRIES = 3;

// Parks whose retry is more than a retry: they need your key (the package change you accept, the
// proofs you sign).
const KEYED_PARKS = Object.freeze({ 'deps-review': 'mirai unpark <T> --accept-deps', 'sign-proofs': 'mirai unpark <T> --retry' });
// The parks another plan can answer: the work, or the plan, is what didn't pass. Not here: what is yours
// (KEYED_PARKS, YOURS_FIRST, hard-to-undo), a safety stop (scope), and a fault or a stop the plan
// didn't make (environment, refused, unknown, needs-you).
const yes = () => null;
const REPLAN_PARKS = Object.freeze({
  'bad-verdict': yes, repeat: yes, cap: yes, 'no-progress': yes, 'bad-plan': yes, 'rebase-conflict': yes,
  'qa-blocked': (store, ticket) => {
    const open = openAcs(store, ticket);
    return open.length && open.every((a) => a.cause === 'unclear-ac') ? 'its criterion is unclear, and only you can change the ticket' : null;
  },
  disputed: (store, ticket) => (noRoomInPlan(store, ticket) ? null : 'it is yours to settle, unless every finding rests on a criterion, an ADR or a convention and the developer only says the plan has no room for it'),
});
// Parks a retry alone can't help: something of yours comes first (an answer, a ticket or an ADR, a review).
const YOURS_FIRST = Object.freeze(['product-question', 'adr-conflict', 'high-risk-review', 'after-missing']);

const fail = (message, code, hint, exitCode = EXIT.NEEDS_HUMAN) => Object.assign(new MiraiError(message, exitCode), { code, hint });

const retryCommand = (ticket) => `mirai retry ${ticket}`;
const replanCommand = (ticket) => `mirai retry ${ticket} --replan "<why>"`;
export const keyedRetry = (ticket) => `mirai unpark ${ticket} --retry`;
const movesUsed = (events, ticket) => events.filter((e) => e.type === 'session_retried' && e.ticket === ticket && e.seq > lastSignature(events, ticket));
const causeOf = (status) => status.cause ?? status.park_reason ?? 'no-reason';

// Why this park has no session retry left ({ code, why, command }), or null while it has one. A line of a
// MIRAI from before this rule names no cause: it was another build's, so it only counts to the most.
export function noSessionRetry(store, ticket, status, events = readJournal(store).events) {
  const keyed = Object.hasOwn(KEYED_PARKS, status.park_reason ?? '') ? KEYED_PARKS[status.park_reason].replace('<T>', ticket) : null;
  if (keyed) return { code: 'needs-key', why: `a ${status.park_reason} park needs your key`, command: keyed };
  const framework = miraiBuild(store);
  const used = movesUsed(events, ticket);
  if (used.length >= MAX_SESSION_RETRIES) return { code: 'session-retry-used', why: `its ${MAX_SESSION_RETRIES} retries with no key are used: the next one needs your key`, command: keyedRetry(ticket) };
  if (!used.some((e) => e.cause === causeOf(status) && (e.framework ?? null) === framework)) return null;
  // "Likely" can be wrong (an agent's same slip twice), so such a park has its one retry too.
  if (status.own_check && readOwnCheck(store, ticket)?.framework === framework) return { code: 'own-check', why: 'MIRAI\'s own check refused it the same way again: a retry can\'t help until MIRAI changes; one more needs your key', command: keyedRetry(ticket) };
  return { code: 'session-retry-used', why: 'the second retry of this park needs your key', command: keyedRetry(ticket) };
}

// Why your session can't have this park planned again ({ code, why, command }), or null when it can.
export function noSessionReplan(store, ticket, status, events = readJournal(store).events) {
  const reason = status.park_reason ?? '';
  const no = (code, why, command = unparkCommand(ticket, reason)) => ({ code, why, command });
  const cant = Object.hasOwn(REPLAN_PARKS, reason) ? REPLAN_PARKS[reason](store, ticket) : 'another plan doesn\'t answer it';
  if (cant) return no('replan-not-here', `a ${reason || 'no-reason'} park: ${cant}`);
  const keyed = `mirai unpark ${ticket} --replan`;
  if (movesUsed(events, ticket).length >= MAX_SESSION_RETRIES) return no('session-retry-used', `its ${MAX_SESSION_RETRIES} retries with no key are used: the next one needs your key`, keyed);
  if (newPlansOf(store, ticket, events) >= MAX_NEW_PLANS) return no('replan-limit', `its ${MAX_NEW_PLANS} new plans with no key are used: the next one needs your key`, keyed);
  // What an agent left in the tree is yours to look at, as for MIRAI's own new plan.
  if (branchesOf(store, ticket).includes(symbolicBranch(store.checkout, 'HEAD', store.gitEnv)) && workTreeChanges(store.checkout, store.gitEnv).length) return no('dirty-tree', 'its branch has uncommitted changes: look at them, commit or stash them, then ask again');
  return null;
}

// The criteria the last QA couldn't check.
function openAcs(store, ticket) {
  try {
    return (latestQa(store, ticket)?.record?.verdict?.acs ?? []).filter((a) => a?.result === 'inconclusive');
  } catch {
    return [];
  }
}

// What has to exist before a retry can help, or null: the commands and tests QA named, the E2E level.
function missingOf(store, ticket, status) {
  if (status.park_reason !== 'qa-blocked') return null;
  if (/:no-e2e-level$/.test(status.cause ?? '')) return 'add the E2E level (mirai setup verify-app --e2e-paths)';
  if (/:e2e-flag$/.test(status.cause ?? '')) return 'set e2e: true on the ticket and approve it';
  const list = openAcs(store, ticket).filter((a) => a.cause === 'needs-command').map((a) => `${a.ac}: ${plain(String(a.proposal ?? a.note ?? 'a command or test').replace(/\s+/g, ' ')).slice(0, 200)}`);
  return list.length ? `settle what QA couldn't run (${list.slice(0, 3).join('; ')}${list.length > 3 ? `; and ${list.length - 3} more` : ''})` : null;
}

// A park's way out, as every place that names it says it: { no (noSessionRetry), noPlan (noSessionReplan),
// missing, session (the command your session does with no key, or null), text }. The retry comes first; the new
// plan once the same stop came back after it, or at once when the developer says the plan has no room.
export function parkWay(store, ticket, status = readTicketStatus(store, ticket)?.status ?? null) {
  if (status?.state !== 'blocked') return null;
  const { events } = readJournal(store);
  const no = noSessionRetry(store, ticket, status, events);
  const noPlan = noSessionReplan(store, ticket, status, events);
  const own = no?.code === 'own-check';
  const needs = missingOf(store, ticket, status);
  const missing = own ? null : needs;
  // A name the ticket gives and MIRAI's own check can't find: another plan has the same name.
  const plan = !noPlan && !(own && needs) && (no || status.park_reason === 'disputed');
  const session = YOURS_FIRST.includes(status.park_reason) ? null : plan ? replanCommand(ticket) : no ? null : retryCommand(ticket);
  const text = missing ? `first ${missing}; then ${session ? `/${session} (no key)` : no.command}`
    : session ? `/${session} (no key), or ${unparkCommand(ticket, status.park_reason)}`
      : own ? `nothing in the ticket: ${no.why} (${no.command})` : unparkCommand(ticket, status.park_reason);
  return { no, noPlan, missing, session, text };
}

// The move's journal line, which every count above reads, for the write the move itself is in: a crash never
// leaves one without the other. Returns { run, write(ctx, moveSeq) → its seq }.
function retriedLine(store, ticket, parked) {
  const framework = miraiBuild(store);
  let runId = null;
  try {
    const rs = readRunState(store);
    if (rs && ['running', 'waiting', 'paused'].includes(rs.state)) runId = rs.run_id ?? null;
  } catch {
    runId = null;
  }
  const run = runId ? { run_id: runId } : {};
  const write = (ctx, moveSeq) => {
    const seq = ctx.take();
    ctx.event(seq, { type: 'session_retried', by: 'script', ticket, park_seq: parked.seq, move_seq: moveSeq, park_reason: parked.park_reason ?? null, cause: causeOf(parked), ...(framework ? { framework } : {}), ...run });
    return seq;
  };
  return { run, write };
}

// The retry, or with `replan` (the reason) the new plan: { ticket, to, park_seq, seq, rounds, plan }. Throws when
// the ticket isn't parked, the park needs your key, or it has no such move left.
export function sessionRetry(store, ticket, { env = process.env, replan = null } = {}) {
  if (replan !== null) checkHint(replan);
  const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
  const current = readTicketStatus(store, ticket)?.status ?? null;
  if (!current || current.state !== 'blocked') throw fail(`${ticket} is ${current?.state ?? 'unknown'}, not parked: there is nothing to retry`, 'not-parked', `mirai show ${ticket}`, EXIT.BLOCKED);
  const parkReason = current.park_reason ?? null;
  const { events } = readJournal(store, { keys });
  const no = (replan === null ? noSessionRetry : noSessionReplan)(store, ticket, current, events);
  const way = no && replan === null ? parkWay(store, ticket, current).session : null;
  if (no) throw fail(`${no.why}: ${no.command}`, no.code, way ? `with no key, another plan: ${way}` : `in your terminal: ${no.command}`);
  const line = retriedLine(store, ticket, current);
  let seq = null;
  if (replan !== null) {
    const also = (ctx, started) => {
      seq = line.write(ctx, started.seq);
      writeHint(store, ticket, started.attempt, replan);
    };
    // The journal and the planner's notes get MIRAI's words and the park's, never the reason.
    const { kept_as: kept = null } = replanTicket(store, ticket, { cause: 'session-replan', note: `a new plan asked from the session, no key, after: ${current.note ?? parkReason}`, seq: current.seq, also });
    return { ticket, to: 'ready-for-dev', park_seq: current.seq, rounds: null, plan: { n: newPlansOf(store, ticket), of: MAX_NEW_PLANS, kept_as: kept }, seq, ...line.run };
  }
  const to = retryTarget(store, ticket, { items: openItems(store, ticket, { parkReason }), answered: [] });
  const note = 'session retry: no key, once for this cause';
  // Unit 58j (S3): the same new attempt as the keyed retry's, in the same cases.
  const status = { ticket, state: to, note };
  const options = { expectSeq: current.seq, move: { choice: 'session-retry', note } };
  const anew = startsOver(store, ticket, to, parkReason);
  if (anew && to === 'ready-for-dev') keepPlan(store, ticket, { decision: 'retried', by: 'you', note });
  withSeq(store, (ctx) => ctx.batch(() => {
    seq = line.write(ctx, anew ? startAttemptIn(ctx, store, { cause: 'retry', status, options }).seq : writeTicketStatusIn(ctx, store, status, options));
  }));
  // The same as the keyed retry: a loop-guard park gets the ticket's normal rounds; disputes stand.
  let rounds = null;
  if (readLoop(store, ticket).parked) {
    rounds = normalRoundsOf({ cwd: store.checkout, env }, store, ticket);
    grantRounds(store, ticket, { rounds, note, proof: seq });
  }
  if (parkReason === 'disputed') upholdDisputes(store, ticket);
  if (anew) clearOldWork(store, ticket);
  return { ticket, to, park_seq: current.seq, seq, rounds, ...line.run };
}
