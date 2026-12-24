import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { normalRoundsOf, retryTarget, startsOver } from '../cli/commands/unpark.js';
import { openItems } from '../unpark/interview.js';
import { upholdDisputes } from '../agent/review.js';
import { grantRounds, readLoop } from '../loop/guard.js';
import { branchKeys } from '../sign/keys.js';
import { appendEvent, readJournal, withSeq } from '../store/journal.js';
import { readRunState } from '../store/run.js';
import { readTicketStatus, writeTicketStatus } from '../store/tickets.js';
import { clearOldWork, keepPlan, startAttemptIn } from './set-aside.js';

// Unit 58i (58i-14, Jet's A 2026-12-22, after BKT-61's QA park): `retry` from your session, with no
// key, once per park. It does what `mirai unpark <T> --retry` does with no interview (the same
// place to go back to, the same fresh rounds for a loop-guard park, the disputed findings stand),
// and writes a `session_retried` line (no signature: the park, the move, the run). "Once per park":
// a park of the same reason after a session retry, with no signed move of yours on the ticket in
// between, needs your key. --accept, --drop, --replan and every approval keep the key.

// Parks whose retry is more than a retry: they need your key (the package change you accept, the
// proofs you sign).
const KEYED_PARKS = Object.freeze({ 'deps-review': 'mirai unpark <T> --accept-deps', 'sign-proofs': 'mirai unpark <T> --retry' });

const fail = (message, code, hint, exitCode = EXIT.NEEDS_HUMAN) => Object.assign(new MiraiError(message, exitCode), { code, hint });

// The session retry this park already had, or null: the last `session_retried` line for the ticket
// with the same park reason, after your last signed move on it.
export function sessionRetryUsed(store, ticket, parkReason, events = null) {
  const lines = events ?? readJournal(store).events;
  let lastSigned = 0;
  let used = null;
  for (const e of lines) {
    if (e.ticket !== ticket) continue;
    if (e.by === 'human' && e.signature && (e.type === 'status_written' || e.type === 'ticket_restarted')) lastSigned = e.seq;
    if (e.type === 'session_retried' && e.park_reason === parkReason) used = e;
  }
  return used && used.seq > lastSigned ? used : null;
}

export const keyedRetry = (ticket) => `mirai unpark ${ticket} --retry`;

// The retry: { ticket, to, park_seq, seq, rounds }. Throws when the ticket isn't parked, the park
// needs your key, or this park already had its session retry.
export function sessionRetry(store, ticket, { env = process.env } = {}) {
  const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
  const current = readTicketStatus(store, ticket)?.status ?? null;
  if (!current || current.state !== 'blocked') throw fail(`${ticket} is ${current?.state ?? 'unknown'}, not parked: there is nothing to retry`, 'not-parked', `mirai show ${ticket}`, EXIT.BLOCKED);
  const parkReason = current.park_reason ?? null;
  if (Object.hasOwn(KEYED_PARKS, parkReason ?? '')) throw fail(`a ${parkReason} park needs your key: ${KEYED_PARKS[parkReason].replace('<T>', ticket)}`, 'needs-key', KEYED_PARKS[parkReason].replace('<T>', ticket));
  const { events } = readJournal(store, { keys });
  if (sessionRetryUsed(store, ticket, parkReason, events)) throw fail(`the second retry of this park needs your key: ${keyedRetry(ticket)}`, 'session-retry-used', `in your terminal: ${keyedRetry(ticket)}`);
  const to = retryTarget(store, ticket, { items: openItems(store, ticket, { parkReason }), answered: [] });
  const note = 'session retry: no key, once for this park';
  // Unit 58j (S3): the same new attempt as the keyed retry's, in the same cases.
  const status = { ticket, state: to, note };
  const options = { expectSeq: current.seq, move: { choice: 'session-retry', note } };
  const anew = startsOver(store, ticket, to, parkReason);
  if (anew && to === 'ready-for-dev') keepPlan(store, ticket, { decision: 'retried', by: 'you', note });
  const moveSeq = anew ? withSeq(store, (ctx) => startAttemptIn(ctx, store, { cause: 'retry', status, options })).seq : writeTicketStatus(store, status, options);
  let runId = null;
  try {
    const rs = readRunState(store);
    if (rs && ['running', 'waiting', 'paused'].includes(rs.state)) runId = rs.run_id ?? null;
  } catch {
    runId = null;
  }
  const seq = appendEvent(store, { type: 'session_retried', by: 'script', ticket, park_seq: current.seq, move_seq: moveSeq, park_reason: parkReason, ...(runId ? { run_id: runId } : {}) });
  // The same as the keyed retry: a loop-guard park gets the ticket's normal rounds; disputes stand.
  let rounds = null;
  if (readLoop(store, ticket).parked) {
    rounds = normalRoundsOf({ cwd: store.checkout, env }, store, ticket);
    grantRounds(store, ticket, { rounds, note, proof: seq });
  }
  if (parkReason === 'disputed') upholdDisputes(store, ticket);
  if (anew) clearOldWork(store, ticket);
  return { ticket, to, park_seq: current.seq, seq, rounds, ...(runId ? { run_id: runId } : {}) };
}
