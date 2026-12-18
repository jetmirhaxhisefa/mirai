import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import { atomicWrite, checkPrivateDir, ensurePrivateDir } from '../store/files.js';
import { commitOf, resetTo, uncommittedPatch, workTreeChanges } from '../store/git.js';
import { withSeq } from '../store/journal.js';

// Unit 52 (52-14): a launch that ended with an environment fault after the agent worked leaves its
// edits uncommitted, and the step's retry would refuse a dirty tree. MIRAI keeps them as a patch in
// the store (`tickets/<T>/cut-short/<launch-id>.patch`, with the new files it held), then puts the
// tracked and new files back as HEAD has them, as `mirai discard` does for "uncommitted work only":
// never a commit, never an ignored file. Nothing is thrown away, so no typed key is needed.

export const cutShortRef = (ticket, launchId) => `tickets/${ticket}/cut-short/${launchId}.patch`;

// Returns null when the tree was clean, else { patch (store ref), files, untracked, empty }.
// Unit 56c (56c-6, F172): `cause` 'blocked' for a step that ended blocked (its work kept the same way).
export function saveCutShort({ store, ticket, launchId, runId = null, cause = 'env-fault' }) {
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
      withSeq(store, ({ take, runLine }) => runLine(runId, take(), { item: ticket, event: 'cut_short', ticket, launch_id: launchId, patch: ref, files, refunded: out.empty, cause }));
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
