import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { MIRAI_PLANS } from '../status/machines.js';
import { readJournal } from './journal.js';
import { readTicketStatus } from './tickets.js';

// Unit 58j (S3): a result belongs to an attempt. A ticket's status holds the number of its attempt
// (absent: 1), the build record the number it was made in, and one reader (`readBuild`) gives nothing
// for another attempt's record: a retry from scratch, a new plan, a rejection, a restart and a wake
// raise the number in the same write as the ticket's move, so an old result can't be read as the
// current one, whatever happens next (F274, F284, F286, F302, F306). src/run/set-aside.js starts one.

export const buildRecordPath = (store, ticket) => join(store.dir, 'tickets', ticket, 'build.json');

export const attemptOf = (store, ticket) => readTicketStatus(store, ticket)?.status?.attempt ?? 1;

// Unit 58j (T4): how many new plans MIRAI made for a ticket by itself, from the journal: the one count
// (it was four rules of one each: the loop guard's, the wrong red test's, the ladder's, the status
// file's `replans`). Yours, from a rejection, an unpark or a restart, are never counted or refused.
export const MAX_NEW_PLANS = 2;
export const newPlansOf = (store, ticket, events = readJournal(store).events) => events.filter((e) => e.type === 'attempt_started' && e.ticket === ticket && MIRAI_PLANS.includes(e.cause)).length;

// The line that started the ticket's attempt now, when your session asked for it (`mirai retry --replan`), or null.
export function sessionAttempt(events, ticket) {
  const last = events.filter((e) => e.type === 'attempt_started' && e.ticket === ticket).at(-1);
  return last?.cause === 'session-replan' ? last : null;
}
// Whether a line of yours on the ticket came after `seq`.
export const yoursAfter = (events, ticket, seq) => events.some((e) => e.by === 'human' && e.seq > seq && [e.ticket, e.item].some((k) => k?.toLowerCase?.() === ticket.toLowerCase()));

// The build record as it is on the disk, whatever its attempt, or null.
export function buildOnDisk(store, ticket) {
  try {
    const last = JSON.parse(readFileSync(buildRecordPath(store, ticket), 'utf8'));
    return last && typeof last === 'object' && !Array.isArray(last) ? { attempt: 1, ...last } : null;
  } catch {
    return null;
  }
}

// The build record of the ticket's attempt now, or null: every reader's one door.
export function readBuild(store, ticket) {
  const last = buildOnDisk(store, ticket);
  return last && last.attempt === attemptOf(store, ticket) ? last : null;
}
