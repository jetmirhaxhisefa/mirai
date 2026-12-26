import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { atomicWrite } from '../store/files.js';
import { branchRefs, commitOf, deleteBranchRef, holdsOwnCommits, switchBranch, switchDetached, symbolicBranch, workTreeChanges } from '../store/git.js';

// Unit 58j (58j-P3): the checkout at one exact commit for a read-only launch, on a private branch
// (mirai/plan-<name>) that goes again right after it.

const PREFIX = 'mirai/plan-';
const refuse = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, hint });

// { check, back }. `check()`, before and after a launch: HEAD is still that commit and the tree has
// no change, else `base-moved`. `back()`: the checkout as it was.
export function checkoutAt({ store, sha, name }) {
  const root = store.checkout;
  const genv = store.gitEnv;
  const here = symbolicBranch(root, 'HEAD', genv);
  const changes = workTreeChanges(root, genv);
  if (changes.length) throw refuse(`the work tree has ${changes.length} uncommitted change(s), which switching to the epic's code would carry over`, 'dirty-tree', 'commit or stash them first');
  // One a crash left with commits of yours on it is never reset.
  let branch = `${PREFIX}${name}`;
  while (commitOf(root, `refs/heads/${branch}`, genv) && holdsOwnCommits(root, branch, genv)) branch += '-2';
  switchBranch(root, branch, sha, genv);
  return {
    check() {
      if (commitOf(root, 'HEAD', genv) !== sha || workTreeChanges(root, genv).length) throw refuse(`the checkout isn't at the epic's commit ${sha.slice(0, 12)} any more, so what this step read isn't what it was given`, 'base-moved', 'look at git status, then run it again');
    },
    back() {
      switchBranch(root, here ?? store.branch, null, genv);
      dropPlanBranches(store);
    },
  };
}

// Every such branch removed, whichever ticket's: one a crash left behind too. Called with the run
// lock held, so none is in use: after a plan, at the start of the next, and when a crashed run is
// taken over. HEAD goes back to the integration branch first; with changes in the tree, the branch
// HEAD is on stays (they may be yours). So does one with commits no other branch has. Returns how many went.
export function dropPlanBranches(store) {
  const root = store.checkout;
  const genv = store.gitEnv;
  const mine = branchRefs(root, genv).filter((r) => r.startsWith(`refs/heads/${PREFIX}`)).map((r) => r.slice('refs/heads/'.length)).filter((b) => !holdsOwnCommits(root, b, genv));
  if (!mine.length) return 0;
  let head = symbolicBranch(root, 'HEAD', genv);
  if (mine.includes(head) && !workTreeChanges(root, genv).length) {
    switchBranch(root, store.branch, null, genv);
    head = store.branch;
  }
  const gone = mine.filter((b) => b !== head);
  for (const b of gone) deleteBranchRef(root, b, commitOf(root, `refs/heads/${b}`, genv), genv);
  return gone.length;
}

// The branch you are on (null: none), for a command that commits there: never one of these. After a start that
// was killed, the refusal names the branch you were on.
export function yourBranch(store) {
  const current = symbolicBranch(store.checkout, 'HEAD', store.gitEnv);
  const was = current === null && existsSync(wasPath(store)) ? JSON.parse(readFileSync(wasPath(store), 'utf8')).branch : null;
  if (was) throw refuse('your checkout is on no branch (a detached HEAD): a start was stopped while it recorded its baseline', 'no-branch', `go back to your branch: git switch ${was}${holdsOwnCommits(store.checkout, null, store.gitEnv) ? '; you have commits here, so keep them first: git switch -c <name>' : ''}`);
  if (current?.startsWith(PREFIX)) throw refuse(`you're on ${current}, a private branch a stopped MIRAI run left: nothing of yours belongs there`, 'no-branch', 'go back to your own branch: git switch <name>; with commits of yours on it: git switch -c <name>');
  return current;
}

// Unit 58j: the integration branch's commit for a baseline, on no branch, so there is none to commit on by
// mistake. Where you were is kept in the store: a start that was killed is put back by the next one.
const wasPath = (store) => join(store.dir, 'baseline-from.json');
export function detachedAt({ store, sha }) {
  const [root, genv] = [store.checkout, store.gitEnv];
  const changes = workTreeChanges(root, genv).length;
  if (changes) throw refuse(`the work tree has ${changes} uncommitted change(s), and the baseline tests exactly a commit`, 'dirty-tree', 'commit or stash them, then run it again');
  atomicWrite(wasPath(store), `${JSON.stringify({ branch: symbolicBranch(root, 'HEAD', genv), head: commitOf(root, 'HEAD', genv), at: sha })}\n`);
  switchDetached(root, sha, genv);
  return () => backToYours(store);
}
export function backToYours(store) {
  const [root, genv] = [store.checkout, store.gitEnv];
  if (!existsSync(wasPath(store))) return;
  const was = JSON.parse(readFileSync(wasPath(store), 'utf8'));
  // Only when nothing happened there since.
  if (symbolicBranch(root, 'HEAD', genv) === null && commitOf(root, 'HEAD', genv) === was.at) {
    try {
      if (was.branch === null) switchDetached(root, was.head, genv);
      else if (commitOf(root, `refs/heads/${was.branch}`, genv)) switchBranch(root, was.branch, null, genv);
    } catch (err) {
      throw refuse(`${err.message}; you were there before a start was stopped`, 'dirty-tree', err.hint ?? `stash what changed, then: git switch ${was.branch ?? was.head.slice(0, 12)}`);
    }
  }
  rmSync(wasPath(store), { force: true });
}
