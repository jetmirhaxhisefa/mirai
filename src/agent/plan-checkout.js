import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { branchRefs, commitOf, deleteBranchRef, switchBranch, symbolicBranch, workTreeChanges } from '../store/git.js';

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
  switchBranch(root, `${PREFIX}${name}`, sha, genv);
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
// HEAD is on stays (they may be yours). Returns how many went.
export function dropPlanBranches(store) {
  const root = store.checkout;
  const genv = store.gitEnv;
  const mine = branchRefs(root, genv).filter((r) => r.startsWith(`refs/heads/${PREFIX}`)).map((r) => r.slice('refs/heads/'.length));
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
