import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { readTicketStatus } from './tickets.js';

// Unit 58j (S3): a result belongs to an attempt. A ticket's status holds the number of its attempt
// (absent: 1), the build record the number it was made in, and one reader (`readBuild`) gives nothing
// for another attempt's record: a retry from scratch, a new plan, a rejection, a restart and a wake
// raise the number in the same write as the ticket's move, so an old result can't be read as the
// current one, whatever happens next (F274, F284, F286, F302, F306). src/run/set-aside.js starts one.

export const buildRecordPath = (store, ticket) => join(store.dir, 'tickets', ticket, 'build.json');

export const attemptOf = (store, ticket) => readTicketStatus(store, ticket)?.status?.attempt ?? 1;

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
