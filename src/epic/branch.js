import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { commitFormat, identity, subjectFor } from '../agent/commit.js';
import { epicRecordPath, signEpicRecord, verifyEpicAt } from '../store/branch-record.js';
import { lookupBranch, registerBranch } from '../store/branches.js';
import { commitOf, docsCommit, fetchBranch, isAncestor, moveBranchRef, pushBranch, symbolicBranch } from '../store/git.js';
import { appendEvent } from '../store/journal.js';
import { epicChain } from './chain.js';

// Unit 53 (53-6, 53-7; Jet's decision 2): the epic's branch. Made when the epic's first ticket
// starts (MIRAI 53's first ticket of it: tickets merged into the integration branch before 53 stay
// done, and the branch starts from the integration commit that holds them), from the trust root's
// integration commit, with a signed epic branch record as its first commit; registered in the store
// (kind epic) and pushed at once, so ticket MRs can target it. The commit is made on a private index
// (as the docs MR's), so your work tree and current branch are never touched. An existing epic
// branch is used only when it is registered, its record verifies, and its chain checks (53-25).
// The host's copy wins when it is ahead (MIRAI's lands move it there): the local branch is
// fast-forwarded to it; one that went another way is refused.

const refuse = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, ...(hint ? { hint } : {}) });

// Returns { branch, tip, created, notes }. `host`: the host (pushUrl, helper, ca), or null (no
// push: refused for a new branch). `signer()`: as prepareBranch's.
export function ensureEpicBranch({ store, env, trust, config, keys, signer, epic, branch, flow = 'epic', host = null, unattended = false, now = () => new Date() }) {
  const root = store.checkout;
  const genv = store.gitEnv;
  const notes = [];
  if (host) {
    try {
      fetchBranch(root, host.pushUrl, branch, genv, { helper: host.helper ?? null, ca: host.ca ?? null });
    } catch {
      // not on the host yet (a new epic), or out of reach: the local refs decide below
    }
  }
  let local = commitOf(root, `refs/heads/${branch}`, genv);
  const remote = commitOf(root, `refs/remotes/origin/${branch}`, genv);
  if (local || remote) {
    if (remote && local !== remote) {
      if (!local || isAncestor(root, local, remote, genv)) {
        if (symbolicBranch(root, 'HEAD', genv) === branch) throw refuse(`the checkout is on ${branch}, which MIRAI must bring up to date`, 'on-epic-branch', `switch to ${trust.branch} first: mirai run switches by itself when the tree is clean`);
        moveBranchRef(root, branch, remote, local, genv);
        local = remote;
      } else if (!isAncestor(root, remote, local, genv)) throw refuse(`your ${branch} and the host's have both moved on`, 'epic-diverged', `look at both (git log ${branch} origin/${branch}); MIRAI never overwrites the host's epic branch`);
    }
    const registered = lookupBranch(store, branch).filter((e) => e.kind === 'epic' && e.ticket === epic && isAncestor(root, e.creation_sha, local, genv));
    const v = verifyEpicAt({ root, env: genv, branch, epic, keys, repoId: store.repoId });
    if (!v.ok) throw refuse(`${branch} isn't ${epic}'s MIRAI epic branch: ${v.reason}`, 'epic-branch-not-mirai', `look at it; rename or delete it yourself: git branch -m ${branch} <other>`);
    if (!registered.length) registerBranch(store, { branch, creation_sha: v.creationSha, ticket: epic, base_sha: v.record.base_sha, kind: 'epic', flow: v.record.flow });
    else if (registered.at(-1).creation_sha !== v.creationSha) throw refuse(`${branch}'s record isn't the one registered for it`, 'epic-branch-not-mirai');
    const chain = epicChain({ store, epic, branch, keys, ref: local, integration: trust.baseSha });
    if (!chain.ok) throw refuse(`${branch} has a commit MIRAI can't account for (${chain.foreign[0].sha.slice(0, 12)}: ${chain.foreign[0].why})`, 'epic-branch-not-mirai', `look at it on the host; take it out (revert it) on ${branch}, or accept a sync you made: mirai epic sync ${epic} --accept`);
    // Made here, never pushed (a push that failed): pushed now.
    if (host && local && (!remote || (remote !== local && isAncestor(root, remote, local, genv)))) {
      const p = pushBranch(root, host.pushUrl, branch, local, genv, { helper: host.helper ?? null, ca: host.ca ?? null });
      if (!p.ok) throw refuse(`the push of ${branch} was refused: ${p.why}`, 'epic-not-pushed', 'look at the branch on the host, then run it again');
    }
    return { branch, tip: local, created: false, flow: v.record.flow, notes };
  }
  if (!host) throw refuse(`${epic}'s epic branch ${branch} is made and pushed at its first ticket's start, and the host isn't set up here`, 'epic-not-pushed', 'check the remote and the host login (mirai doctor), then run it again');
  const key = signer();
  if (unattended && key.kind !== 'machine') throw refuse(`making ${branch} needs a key MIRAI may sign with unattended: the machine key isn't set up`, 'needs-terminal', 'mirai key new --machine, then commit its .machine.pub by itself and push it');
  const who = identity(env, config);
  const record = signEpicRecord({ epic, branch, baseSha: trust.baseSha, flow, signer: key, repoId: store.repoId, now });
  const path = epicRecordPath(epic);
  const trailer = 'Mirai-Epic';
  const message = `${subjectFor({ ticket: epic, what: 'epic branch record', format: commitFormat({ config, store }) })}\n\n${trailer}: ${epic}\n`;
  const { sha } = docsCommit(root, genv, { parent: trust.baseSha, folder: `.mirai/records/${epic}`, files: [{ path, bytes: Buffer.from(`${JSON.stringify(record, null, 2)}\n`) }], message, ...who, keep: true });
  moveBranchRef(root, branch, sha, null, genv);
  registerBranch(store, { branch, creation_sha: sha, ticket: epic, base_sha: trust.baseSha, kind: 'epic', flow });
  appendEvent(store, { type: 'epic_branch_made', by: 'script', epic, branch, base_sha: trust.baseSha, flow });
  const p = pushBranch(root, host.pushUrl, branch, sha, genv, { helper: host.helper ?? null, ca: host.ca ?? null });
  if (!p.ok) throw refuse(`the push of ${branch} was refused: ${p.why}`, 'epic-not-pushed', 'look at the branch on the host, then run it again');
  notes.push(`made ${branch} from ${trust.branch} (${trust.baseSha.slice(0, 7)}) and pushed it`);
  return { branch, tip: sha, created: true, flow, notes };
}
