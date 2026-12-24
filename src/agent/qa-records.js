import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { readBuild } from '../store/attempt.js';
import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { isAncestor } from '../store/git.js';

// The QA records (unit 50), read-only: <store>/qa/<ticket>/r<n>.json, one per QA run, and the latest
// report qa-<ticket>.md beside them. Kept apart from the QA step (src/agent/qa.js) because mirai trace,
// which MIRAI's MCP server reaches, reads them and imports no step of the pipeline.

const fail = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, ...(hint ? { hint } : {}) });

export const qaRef = (ticket, n) => `qa/${ticket}/r${n}.json`;
export const qaPath = (store, ticket, n) => join(store.dir, qaRef(ticket, n));
export const qaReportRef = (ticket) => `qa/${ticket}/qa-${ticket}.md`;
export const qaReportPath = (store, ticket) => join(store.dir, qaReportRef(ticket));
// The ticket's QA runs in order: [{ n, record }]. One MIRAI can't read is refused, never skipped.
export function qaRecords(store, ticket) {
  let names;
  try {
    names = readdirSync(join(store.dir, 'qa', ticket));
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  const out = [];
  for (const name of names) {
    const m = /^r([1-9][0-9]{0,3})\.json$/.exec(name);
    if (!m) continue;
    try {
      out.push({ n: Number(m[1]), record: JSON.parse(readFileSync(join(store.dir, 'qa', ticket, name), 'utf8')) });
    } catch {
      throw fail(`${ticket}'s QA record ${name} can't be read`, 'qa-unreadable', 'look at it in the store; MIRAI never decides without the runs before it');
    }
  }
  return out.sort((a, b) => a.n - b.n);
}
export const latestQa = (store, ticket) => qaRecords(store, ticket).at(-1) ?? null;

// Unit 56c (56c-8, F174): the commit a build record hands over: its `commit`, or, for a record from
// before 56c whose hand-over had nothing to commit, the head it checked. Null unless handed over.
// Every reader of the handed commit goes through it (a test greps src/ for any other).
export const handedCommit = (last) => (last?.outcome === 'handed-over' ? last.commit ?? last.head ?? null : null);
// Unit 58j (S3): whether a result found at `commit` is about the work handed over now: that commit, or
// one MIRAI has since rebased cleanly onto what landed (the findings on it still stand).
export const isHanded = (last, commit) => {
  const now = handedCommit(last);
  return now !== null && (commit === now || (last.rebased?.to === now && (last.moved_from ?? []).includes(commit)));
};

// The QA pass that covers the code at `head` (unit 50, Scope 8: mirai trace reads it): the latest QA
// run, a pass, of the last green step's code, with `head` that code or a records-only commit after it.
// { n, commit, passed: [AC ids] } or null.
export function qaPassOf(store, ticket, head) {
  let q = null;
  let last = null;
  try {
    q = latestQa(store, ticket);
    last = readBuild(store, ticket);
  } catch {
    return null;
  }
  if (!q || q.record.outcome !== 'pass' || !head) return null;
  const handed = handedCommit(last);
  if (handed !== q.record.commit) return null;
  if (head !== q.record.commit && !isAncestor(store.checkout, q.record.commit, head, store.gitEnv)) return null;
  return { n: q.n, commit: q.record.commit, passed: (q.record.verdict?.acs ?? []).filter((a) => a.result === 'pass').map((a) => a.ac) };
}
