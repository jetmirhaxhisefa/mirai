import { existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';

import { clearBranch, lookupBranch } from '../store/branches.js';
import { commitOf, deleteBranchRef, moveBranchRef, switchBranch, symbolicBranch } from '../store/git.js';

// A ticket's branch set aside (unit 53's restart, 53-33; unit 55's re-plan after your rejection,
// 55-53, F139): renamed locally to `<branch>-<word>-<n>` (kept, never pushed), its registry entries
// for the ticket cleared, so the next build makes a clean branch from the ticket's parent (the
// latest base). Returns the kept name, or null when the branch doesn't exist here.
export function setAsideBranch({ store, ticket, branch, word = 'restart' }) {
  const root = store.checkout;
  const genv = store.gitEnv;
  const oldHead = commitOf(root, `refs/heads/${branch}`, genv);
  if (!oldHead) return null;
  let n = 1;
  while (commitOf(root, `refs/heads/${branch}-${word}-${n}`, genv)) n++;
  const kept = `${branch}-${word}-${n}`;
  moveBranchRef(root, kept, oldHead, null, genv);
  if (symbolicBranch(root, 'HEAD', genv) === branch) switchBranch(root, kept, null, genv);
  deleteBranchRef(root, branch, oldHead, genv);
  for (const e of lookupBranch(store, branch).filter((x) => x.ticket === ticket)) clearBranch(store, { branch, creation_sha: e.creation_sha });
  return kept;
}

// Unit 55 (55-53): the rows confirmed red on the set-aside branch stay with it (renamed beside it),
// so the clean branch's red check doesn't read them as already confirmed.
export function setAsideConfirmedRed(store, ticket, kept) {
  const file = join(store.dir, 'tickets', ticket, 'red-confirmed.json');
  if (!existsSync(file)) return;
  renameSync(file, join(store.dir, 'tickets', ticket, `red-confirmed.${kept.split('/').join('_')}.json`));
}
