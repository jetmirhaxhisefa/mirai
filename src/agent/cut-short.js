import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import { atomicWrite, checkPrivateDir, ensurePrivateDir } from '../store/files.js';
import { commitOf, pathsPatch, resetTo, restorePaths, uncommittedPatch, workTreeChanges } from '../store/git.js';
import { readRunLog } from '../store/run-log.js';
import { changedPaths } from './scope.js';
import { withSeq } from '../store/journal.js';

// Unit 52 (52-14): a launch that ended with an environment fault after the agent worked leaves its
// edits uncommitted, and the step's retry would refuse a dirty tree. MIRAI keeps them as a patch in
// the store (`tickets/<T>/cut-short/<launch-id>.patch`, with the new files it held), then puts the
// tracked and new files back as HEAD has them, as `mirai discard` does for "uncommitted work only":
// never a commit, never an ignored file. Nothing is thrown away, so no typed key is needed.

export const cutShortRef = (ticket, launchId) => `tickets/${ticket}/cut-short/${launchId}.patch`;

// Returns null when the tree was clean, else { patch (store ref), files, untracked, empty }.
// Unit 56c (56c-6, F172): `cause` 'blocked' for a step that ended blocked (its work kept the same way).
export function saveCutShort({ store, ticket, launchId, runId = null, cause = 'env-fault', refunded = false }) {
  if (!workTreeChanges(store.checkout, store.gitEnv).length) return null;
  const { patch, untracked } = uncommittedPatch(store.checkout, store.gitEnv);
  const files = (String(patch).match(/^diff --git /gm) ?? []).length;
  const dir = join(store.dir, 'tickets', ticket, 'cut-short');
  ensurePrivateDir(join(store.dir, 'tickets', ticket));
  ensurePrivateDir(dir);
  const ref = cutShortRef(ticket, launchId);
  atomicWrite(join(store.dir, ref), patch);
  atomicWrite(join(dir, `${launchId}.json`), `${JSON.stringify({ launch_id: launchId, head: commitOf(store.checkout, 'HEAD', store.gitEnv), untracked, files, cause }, null, 2)}\n`);
  resetTo(store.checkout, commitOf(store.checkout, 'HEAD', store.gitEnv), store.gitEnv);
  const out = { patch: ref, files, untracked, empty: patch.length === 0, cause };
  if (runId) {
    try {
      withSeq(store, ({ take, runLine }) => runLine(runId, take(), { item: ticket, event: 'cut_short', ticket, launch_id: launchId, patch: ref, files, refunded: refunded || out.empty, cause }));
    } catch {
      // the patch is kept; the line is a record only
    }
  }
  return out;
}

// The cut-short patches a ticket has, newest last (mirai show names them).
export function cutShortPatches(store, ticket) {
  const dir = join(store.dir, 'tickets', ticket, 'cut-short');
  try {
    if (!checkPrivateDir(dir)) return [];
    return readdirSync(dir).filter((n) => n.endsWith('.patch')).sort().map((n) => `tickets/${ticket}/cut-short/${n}`);
  } catch {
    return [];
  }
}

// Unit 58i (F298, the queue's net; coordinator 2026-12-24). The run works in your own checkout for
// hours, so "clean before this ticket, changed after" isn't enough to call a change MIRAI's. Only a
// file a launch of this ticket wrote, as its `agent_tools` run-log line records (Edit, Write,
// MultiEdit, NotebookEdit targets, since the ticket's last queue_pick), is MIRAI's: those are kept as
// the ticket's cut-short patch (cause `left-by-step`) and put back as HEAD has them. Every other
// change (a Bash write nothing names, an edit of yours) is never touched: the run's next step stops
// on dirty-tree, as before. Nothing at all when the tree wasn't clean before the ticket's steps.
// Returns null (nothing changed), or { patch, files, others, abs } (patch null when nothing was MIRAI's).
export const WRITE_TOOLS = Object.freeze(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
export function stepWrites(store, runId, ticket) {
  const lines = readRunLog(store, runId).lines;
  let from = -1;
  lines.forEach((l, i) => {
    if (l.event === 'queue_pick' && l.ticket === ticket) from = i;
  });
  const out = new Set();
  for (const l of lines.slice(from + 1)) {
    if (l.event !== 'agent_tools' || l.item !== ticket) continue;
    for (const c of l.calls ?? []) if (WRITE_TOOLS.includes(c.tool) && typeof c.target === 'string' && c.target && !c.target.startsWith('/')) out.add(c.target.replace(/^\.\//, ''));
  }
  return out;
}
export function keepStepLeftovers({ store, ticket, runId, before, now = () => new Date() }) {
  if (!Array.isArray(before) || before.length) return null;
  const dirty = changedPaths(workTreeChanges(store.checkout, store.gitEnv));
  if (!dirty.length) return null;
  const wrote = stepWrites(store, runId, ticket);
  const files = dirty.filter((p) => wrote.has(p));
  const others = dirty.filter((p) => !wrote.has(p));
  if (!files.length) return { patch: null, files: [], others };
  const launchId = `left-${now().toISOString().replace(/[-:.TZ]/g, '').slice(0, 17)}`;
  const { patch, untracked } = pathsPatch(store.checkout, store.gitEnv, files);
  const dir = join(store.dir, 'tickets', ticket, 'cut-short');
  ensurePrivateDir(join(store.dir, 'tickets', ticket));
  ensurePrivateDir(dir);
  const ref = cutShortRef(ticket, launchId);
  atomicWrite(join(store.dir, ref), patch);
  atomicWrite(join(dir, `${launchId}.json`), `${JSON.stringify({ launch_id: launchId, head: commitOf(store.checkout, 'HEAD', store.gitEnv), untracked, files: files.length, paths: files, cause: 'left-by-step' }, null, 2)}\n`);
  restorePaths(store.checkout, store.gitEnv, files);
  try {
    withSeq(store, ({ take, runLine }) => runLine(runId, take(), { item: ticket, event: 'cut_short', ticket, launch_id: launchId, patch: ref, files: files.length, refunded: false, cause: 'left-by-step' }));
  } catch {
    // the patch is kept; the line is a record only
  }
  return { patch: ref, abs: join(store.dir, ref), files, others };
}
