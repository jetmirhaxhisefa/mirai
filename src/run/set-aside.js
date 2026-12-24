import { existsSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { clearBranch, lookupBranch } from '../store/branches.js';
import { commitOf, deleteBranchRef, moveBranchRef, switchBranch, symbolicBranch, workTreeChanges } from '../store/git.js';

// The words a set-aside branch is kept under (`<branch>-<word>-<n>`), one list (F311): a restart
// (53-33) and a re-plan (55-53, 56c-2), and 58i's retry of a blocked build, the wake of an
// after-missing park and your plan rejection during a build (F286, F295). ownSetAside
// (src/epic/branch.js) reads it to know this laptop's own kept branches; an unknown word is refused.
export const SET_ASIDE_WORDS = Object.freeze(['restart', 'replan', 'retry', 'woke', 'rejected']);

// A ticket's branch set aside (unit 53's restart, 53-33; unit 55's re-plan after your rejection,
// 55-53, F139): renamed locally to `<branch>-<word>-<n>` (kept, never pushed), its registry entries
// for the ticket cleared, so the next build makes a clean branch from the ticket's parent (the
// latest base). Returns the kept name, or null when the branch doesn't exist here.
export function setAsideBranch({ store, ticket, branch, word = 'restart' }) {
  if (!SET_ASIDE_WORDS.includes(word)) throw new TypeError(`not a set-aside word: ${word}`);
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

// Unit 58i (F286): a ticket's old build set aside, one helper for every "build it again from the
// plan": the ladder's clean rebuild and re-plan, the wake of an `after-missing` park, and a retry
// of a blocked build (the session's or `mirai unpark --retry`). Its branch is set aside as above
// (kept, never pushed), its confirmed red rows go beside it, its record is renamed beside it, and
// its agent session is forgotten, so the next build starts a clean branch from the latest base and
// nothing reads the old stop again (F286: the wake's rebase made the old blocked record look new,
// and the woken ticket parked again with no launch). `onlyBlocked`: only a build that ended
// blocked. Returns { kept, record } (`record`: the name the record was moved to, null with none),
// or null when nothing could be set aside (a work tree with changes: MIRAI switches only a clean
// tree; or, with `onlyBlocked`, a build that didn't end blocked).
// A build that ended blocked: its outcome, or its developer's hand-over (a record a rebase before
// F286 marked handed-over keeps the hand-over's `blocked`).
export const endedBlocked = (last) => last?.outcome === 'blocked' || last?.handover?.status === 'blocked';

export function setAsideBuild(store, ticket, { word, onlyBlocked = false }) {
  if (!SET_ASIDE_WORDS.includes(word)) throw new TypeError(`not a set-aside word: ${word}`);
  const dir = join(store.dir, 'tickets', ticket);
  const path = join(dir, 'build.json');
  let last = null;
  try {
    last = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    last = null;
  }
  if (onlyBlocked && !endedBlocked(last)) return null;
  const branch = typeof last?.branch === 'string' && commitOf(store.checkout, `refs/heads/${last.branch}`, store.gitEnv) ? last.branch : null;
  if (branch && workTreeChanges(store.checkout, store.gitEnv).length) return null;
  const kept = branch ? setAsideBranch({ store, ticket, branch, word }) : null;
  if (kept) setAsideConfirmedRed(store, ticket, kept);
  let record = null;
  if (last) {
    // With no branch kept: `build.set-aside.json` for the clean rebuild (its name since 53-33), else
    // `build.set-aside-<word>.json`.
    const stem = `build.${(kept ?? (word === 'restart' ? 'set-aside' : `set-aside-${word}`)).split('/').join('_')}`;
    let n = 0;
    while (existsSync(join(dir, `${stem}${n ? `-${n}` : ''}.json`))) n += 1;
    record = `${stem}${n ? `-${n}` : ''}.json`;
    renameSync(path, join(dir, record));
  }
  rmSync(join(dir, 'session'), { recursive: true, force: true });
  try {
    if (!workTreeChanges(store.checkout, store.gitEnv).length && symbolicBranch(store.checkout, 'HEAD', store.gitEnv) !== store.branch) switchBranch(store.checkout, store.branch, null, store.gitEnv);
  } catch {
    // the next step's own switch says it
  }
  return { kept, record };
}
