import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { isAncestor } from '../store/git.js';

// The E2E records (unit 51), read-only: <store>/e2e/<ticket>/r<n>.json, one per run of Ivy's E2E step.
// Kept apart from the step (src/agent/e2e.js) because mirai trace, mirai show and the inbox read them,
// and import no step of the pipeline.
// A record: { schema, ticket, e2e: n, rerun, why, at, base (Kai's handed commit), commit (the commit
// MIRAI made of her files, or null), branch, result, files, tests: [{ file, name, run }], journeys,
// findings (to Kai), replies (to Rex's findings), journey_proposals, launches, ... }.

const fail = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, ...(hint ? { hint } : {}) });

export const e2eRef = (ticket, n) => `e2e/${ticket}/r${n}.json`;
export const e2ePath = (store, ticket, n) => join(store.dir, e2eRef(ticket, n));

// The ticket's E2E runs in order: [{ n, record }]. One MIRAI can't read is refused, never skipped.
export function e2eRecords(store, ticket) {
  let names;
  try {
    names = readdirSync(join(store.dir, 'e2e', ticket));
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  const out = [];
  for (const name of names) {
    const m = /^r([1-9][0-9]{0,3})\.json$/.exec(name);
    if (!m) continue;
    try {
      out.push({ n: Number(m[1]), record: JSON.parse(readFileSync(join(store.dir, 'e2e', ticket, name), 'utf8')) });
    } catch {
      throw fail(`${ticket}'s E2E record ${name} can't be read`, 'e2e-unreadable', 'look at it in the store; MIRAI never decides without the runs before it');
    }
  }
  return out.sort((a, b) => a.n - b.n);
}
export const latestE2e = (store, ticket) => e2eRecords(store, ticket).at(-1) ?? null;

// The latest `written` E2E run whose commit is `head` or an ancestor of it (mirai trace's e2e line,
// mirai show): { n, commit, files, tests, journeys } or null.
export function e2eWrittenAt(store, ticket, head) {
  let list = [];
  try {
    list = e2eRecords(store, ticket);
  } catch {
    return null;
  }
  for (const x of list.slice().reverse()) {
    if (x.record.result !== 'written' || typeof x.record.commit !== 'string') continue;
    if (!head || x.record.commit === head || isAncestor(store.checkout, x.record.commit, head, store.gitEnv)) {
      return { n: x.n, commit: x.record.commit, files: x.record.files ?? [], tests: x.record.tests ?? [], journeys: x.record.journeys ?? [] };
    }
  }
  return null;
}
