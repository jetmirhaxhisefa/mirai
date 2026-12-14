import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { testsAfter } from '../agent/build.js';
import { loadRecordSigner } from '../sign/signer.js';
import { branchKeys } from '../sign/keys.js';
import { commitOf, isAncestor, moveBranchRef, switchBranch, symbolicBranch, workTreeChanges } from '../store/git.js';
import { openStore } from '../store/home.js';
import { appendEvent } from '../store/journal.js';
import { runTest } from '../tests/run.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';

// Unit 53 (53-23): with no next ticket after a sync, `review-mr <EPIC>` runs the project's checks
// once on the epic tip (every level, judged against the integration branch's baseline as a gate is),
// before you can merge. The checkout goes to the epic branch for the run and back after; refused
// with changes in the work tree. The verdict is a machine-signed `epic_checked` line naming the tip.

const fail = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, ...(hint ? { hint } : {}) });

export const tipChecked = (events, epic, tip) => events.some((e) => e.type === 'epic_checked' && e.epic === epic && e.tip === tip && e.verdict === 'pass' && e.by === 'machine');

// Returns { verdict: 'pass' | 'fail' | 'unknown', why }.
export async function checkEpicTip({ cwd, env, epic, branch, tip, run = runTest, onCheck = null, signal = null }) {
  const store = openStore({ cwd, env });
  const root = store.checkout;
  const genv = store.gitEnv;
  const trust = snapshot({ cwd, env });
  const config = trustedConfig(trust);
  const keys = branchKeys(root, store.branch, genv);
  const signer = loadRecordSigner(env, store);
  if (signer.kind !== 'machine') throw fail(`checking ${branch} needs the machine key`, 'needs-machine-key', 'mirai key new --machine, then publish it: mirai key publish (it proposes the key to the integration branch for review)');
  if (workTreeChanges(root, genv).length) throw fail(`the checks on ${branch} need a clean work tree`, 'dirty-tree', 'commit or stash your changes, then run it again');
  const here = symbolicBranch(root, 'HEAD', genv);
  const local = commitOf(root, `refs/heads/${branch}`, genv);
  if (local && local !== tip) {
    if (!isAncestor(root, local, tip, genv)) throw fail(`your ${branch} has commits the host's doesn't`, 'epic-diverged');
    if (here === branch) throw fail(`the checkout is on ${branch}: switch to ${trust.branch} first`, 'on-epic-branch');
    moveBranchRef(root, branch, tip, local, genv);
  }
  let tests;
  try {
    switchBranch(root, branch, local ? null : tip, genv);
    tests = await testsAfter({ cwd, env, store, trust, config, keys, base: trust.baseSha, run, signal, onCheck });
  } finally {
    if (here && here !== branch) switchBranch(root, here, null, genv);
  }
  const verdict = ['pass', 'fail'].includes(tests.verdict) ? tests.verdict : 'unknown';
  appendEvent(store, { type: 'epic_checked', by: 'machine', epic, tip, verdict }, { signer });
  const why = verdict === 'pass' ? null : tests.why ?? tests.runs.filter((x) => x.verdict !== 'pass').map((x) => `${x.name}: ${x.why}`).join('; ');
  return { verdict, why, tests };
}
