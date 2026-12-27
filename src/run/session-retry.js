import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { normalRoundsOf, retryTarget, startsOver } from '../cli/commands/unpark.js';
import { openItems } from '../unpark/interview.js';
import { upholdDisputes } from '../agent/review.js';
import { grantRounds, readLoop } from '../loop/guard.js';
import { latestQa } from '../agent/qa-records.js';
import { plain } from '../status/text.js';
import { branchKeys } from '../sign/keys.js';
import { appendEvent, readJournal, withSeq } from '../store/journal.js';
import { readRunState } from '../store/run.js';
import { readTicketStatus, writeTicketStatus } from '../store/tickets.js';
import { unparkCommand } from './drive.js';
import { lastSignature, miraiBuild, readOwnCheck } from './own-check.js';
import { clearOldWork, keepPlan, startAttemptIn } from './set-aside.js';

// Unit 58i (58i-14, Jet's A 2026-12-22, after BKT-61's QA park): `retry` from your session, with no
// key. It does what `mirai unpark <T> --retry` does with no interview (the same place to go back to, the
// same fresh rounds for a loop-guard park, the disputed findings stand), and writes a `session_retried`
// line (no signature: the park, its cause, the MIRAI that ran, the move, the run). One retry per cause (the
// park's step and detailed code) and per MIRAI build, at most MAX_SESSION_RETRIES per ticket between two
// signed moves of yours. --accept, --drop, --replan and every approval keep the key.
export const MAX_SESSION_RETRIES = 3;

// Parks whose retry is more than a retry: they need your key (the package change you accept, the
// proofs you sign).
const KEYED_PARKS = Object.freeze({ 'deps-review': 'mirai unpark <T> --accept-deps', 'sign-proofs': 'mirai unpark <T> --retry' });
// Parks a retry alone can't help: something of yours comes first (an answer, a ticket or an ADR, a review).
const YOURS_FIRST = Object.freeze(['product-question', 'adr-conflict', 'high-risk-review', 'after-missing']);

const fail = (message, code, hint, exitCode = EXIT.NEEDS_HUMAN) => Object.assign(new MiraiError(message, exitCode), { code, hint });

export const keyedRetry = (ticket) => `mirai unpark ${ticket} --retry`;
const causeOf = (status) => status.cause ?? status.park_reason ?? 'no-reason';

// Why this park has no session retry left ({ code, why, command }), or null while it has one. A line of a
// MIRAI from before this rule names no cause: it was another build's, so it only counts to the most.
export function noSessionRetry(store, ticket, status, events = readJournal(store).events) {
  const keyed = Object.hasOwn(KEYED_PARKS, status.park_reason ?? '') ? KEYED_PARKS[status.park_reason].replace('<T>', ticket) : null;
  if (keyed) return { code: 'needs-key', why: `a ${status.park_reason} park needs your key`, command: keyed };
  const signed = lastSignature(events, ticket);
  const framework = miraiBuild(store);
  const used = events.filter((e) => e.type === 'session_retried' && e.ticket === ticket && e.seq > signed);
  if (used.length >= MAX_SESSION_RETRIES) return { code: 'session-retry-used', why: `its ${MAX_SESSION_RETRIES} retries with no key are used: the next one needs your key`, command: keyedRetry(ticket) };
  if (!used.some((e) => e.cause === causeOf(status) && (e.framework ?? null) === framework)) return null;
  // "Likely" can be wrong (an agent's same slip twice), so such a park has its one retry too.
  if (status.own_check && readOwnCheck(store, ticket)?.framework === framework) return { code: 'own-check', why: 'MIRAI\'s own check refused it the same way again: a retry can\'t help until MIRAI changes; one more needs your key', command: keyedRetry(ticket) };
  return { code: 'session-retry-used', why: 'the second retry of this park needs your key', command: keyedRetry(ticket) };
}

// What has to exist before a retry can help, or null: the commands and tests QA named, the E2E level.
function missingOf(store, ticket, status) {
  if (status.park_reason !== 'qa-blocked') return null;
  if (/:no-e2e-level$/.test(status.cause ?? '')) return 'add the E2E level (mirai setup verify-app --e2e-paths)';
  if (/:e2e-flag$/.test(status.cause ?? '')) return 'set e2e: true on the ticket and approve it';
  let acs = [];
  try {
    acs = latestQa(store, ticket)?.record?.verdict?.acs ?? [];
  } catch {
    acs = [];
  }
  const list = acs.filter((a) => a?.result === 'inconclusive' && a.cause === 'needs-command').map((a) => `${a.ac}: ${plain(String(a.proposal ?? a.note ?? 'a command or test').replace(/\s+/g, ' ')).slice(0, 200)}`);
  return list.length ? `settle what QA couldn't run (${list.slice(0, 3).join('; ')}${list.length > 3 ? `; and ${list.length - 3} more` : ''})` : null;
}

// A park's way out, as every place that names it says it: { no (noSessionRetry), missing, retry (whether a
// session retry is the first thing to do), text }.
export function parkWay(store, ticket, status = readTicketStatus(store, ticket)?.status ?? null) {
  if (status?.state !== 'blocked') return null;
  const no = noSessionRetry(store, ticket, status);
  const missing = no?.code === 'own-check' ? null : missingOf(store, ticket, status);
  const yours = YOURS_FIRST.includes(status.park_reason);
  const session = `/mirai retry ${ticket} (no key)`;
  const text = missing ? `first ${missing}; then ${no ? no.command : session}`
    : no?.code === 'own-check' ? `nothing in the ticket: ${no.why} (${no.command})`
      : no || yours ? unparkCommand(ticket, status.park_reason) : `${session}, or ${unparkCommand(ticket, status.park_reason)}`;
  return { no, missing, retry: !no && !missing && !yours, text };
}

// The retry: { ticket, to, park_seq, seq, rounds }. Throws when the ticket isn't parked, the park
// needs your key, or it has no session retry left.
export function sessionRetry(store, ticket, { env = process.env } = {}) {
  const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
  const current = readTicketStatus(store, ticket)?.status ?? null;
  if (!current || current.state !== 'blocked') throw fail(`${ticket} is ${current?.state ?? 'unknown'}, not parked: there is nothing to retry`, 'not-parked', `mirai show ${ticket}`, EXIT.BLOCKED);
  const parkReason = current.park_reason ?? null;
  const { events } = readJournal(store, { keys });
  const no = noSessionRetry(store, ticket, current, events);
  if (no) throw fail(`${no.why}: ${no.command}`, no.code, `in your terminal: ${no.command}`);
  const to = retryTarget(store, ticket, { items: openItems(store, ticket, { parkReason }), answered: [] });
  const note = 'session retry: no key, once for this cause';
  // Unit 58j (S3): the same new attempt as the keyed retry's, in the same cases.
  const status = { ticket, state: to, note };
  const options = { expectSeq: current.seq, move: { choice: 'session-retry', note } };
  const anew = startsOver(store, ticket, to, parkReason);
  if (anew && to === 'ready-for-dev') keepPlan(store, ticket, { decision: 'retried', by: 'you', note });
  const moveSeq = anew ? withSeq(store, (ctx) => startAttemptIn(ctx, store, { cause: 'retry', status, options })).seq : writeTicketStatus(store, status, options);
  const framework = miraiBuild(store);
  let runId = null;
  try {
    const rs = readRunState(store);
    if (rs && ['running', 'waiting', 'paused'].includes(rs.state)) runId = rs.run_id ?? null;
  } catch {
    runId = null;
  }
  const seq = appendEvent(store, { type: 'session_retried', by: 'script', ticket, park_seq: current.seq, move_seq: moveSeq, park_reason: parkReason, cause: causeOf(current), ...(framework ? { framework } : {}), ...(runId ? { run_id: runId } : {}) });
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
