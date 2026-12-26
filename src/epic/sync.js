import { push } from '../store/push.js';
import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { identity } from '../agent/commit.js';
import { loadRecordSigner } from '../sign/signer.js';
import { checkedOutElsewhere, commitOf, commitTreeOf, docsCommit, fetchBranch, isAncestor, mergeTreeOf, moveBranchRef, switchBranch, symbolicBranch, resetTo, workTreeChanges, fetchHostIntegration } from '../store/git.js';
import { appendEvent, readJournal } from '../store/journal.js';
import { branchKeys } from '../sign/keys.js';
import { epicChain, provenWith } from './chain.js';
import { trustedConfig } from '../trust/snapshot.js';
import { acceptCommit, acceptDir, acceptPath, makeAcceptRecord, nextAcceptN, verifyAcceptRecord } from './accept.js';

// Unit 53 (53-23, 53-24; Jet asked me to decide): the integration branch moved, so the epic branch
// takes its new commits: MIRAI merges them in before each ticket of the epic starts, and when
// `review-mr <EPIC>` opens. A clean merge needs no agent: a merge commit by MIRAI's committer with
// the trailers `Mirai-Epic: <EPIC>` and `Mirai-Sync: <integration sha>`, a machine-signed
// `epic_synced` line, and a push with the lease set to the epic tip MIRAI read (a fast-forward:
// never forced, 53-41). The next ticket's checks run on the synced tree.
// A conflict blocks the epic (`sync-conflict`): its next tickets wait, other epics go on. Your way
// out: resolve it on the epic branch yourself, push, then `mirai epic sync <EPIC> --accept`
// (your typed key: your signed approval of that merge commit). No clock or night window is read.

const refuse = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, ...(hint ? { hint } : {}) });

// Whether the epic is blocked: its last `epic_blocked` line has no later `epic_unblocked`.
export function epicBlocked(events, epic) {
  let blocked = null;
  for (const e of events) {
    if (e.type === 'epic_blocked' && e.epic === epic) blocked = e;
    if (e.type === 'epic_unblocked' && e.epic === epic) blocked = null;
  }
  return blocked;
}

// The fetch above moved origin/<integration>; the local branch follows when it is strictly behind
// (F82's rule: a fast-forward only, never with changes in the work tree when it's checked out), so
// the trust root's "main here and origin/main differ" never comes from MIRAI's own fetch.
export function followIntegration(root, integration, genv) {
  const remote = commitOf(root, `refs/remotes/origin/${integration}`, genv);
  const local = commitOf(root, `refs/heads/${integration}`, genv);
  if (!remote || !local || local === remote || !isAncestor(root, local, remote, genv) || checkedOutElsewhere(root, integration, genv)) return false;
  if (symbolicBranch(root, 'HEAD', genv) === integration) {
    if (workTreeChanges(root, genv).length) return false;
    switchBranch(root, integration, remote, genv);
  } else moveBranchRef(root, integration, remote, local, genv);
  return true;
}

// Returns { outcome: 'current' | 'synced' | 'blocked' | 'foreign', mergeSha?, files?, foreign? }.
export function syncEpic({ store, env, trust, config, epic, branch, host, proven = null }) {
  const root = store.checkout;
  const genv = store.gitEnv;
  const integration = trust.branch;
  for (const b of [integration, branch]) fetchBranch(root, host.pushUrl, b, genv, { helper: host.helper ?? null, ca: host.ca ?? null });
  const intTip = commitOf(root, `refs/remotes/origin/${integration}`, genv);
  const tip = commitOf(root, `refs/remotes/origin/${branch}`, genv);
  followIntegration(root, integration, genv);
  if (!intTip || !tip) throw refuse(`the host has no ${!intTip ? integration : branch}`, 'epic-branch');
  if (epicBlocked(readJournal(store).events, epic)) return { outcome: 'blocked', already: true };
  if (isAncestor(root, intTip, tip, genv)) return { outcome: 'current' };
  // Never a merge on top of a commit MIRAI can't account for (the chain's refusal stands first).
  const keys = branchKeys(root, store.branch, genv);
  fetchHostIntegration(root, host, integration, genv);
  const chain = epicChain({ store, epic, branch, keys, ref: tip, integration: trust.baseSha, proven: proven ?? provenWith({ store, trust, config, keys }) });
  if (!chain.ok) return { outcome: 'foreign', foreign: chain.foreign };
  const merged = mergeTreeOf(root, tip, intTip, genv);
  if (!merged) throw refuse(`git can't merge ${integration} into ${branch} here (git 2.38 or later is needed)`, 'git-old', 'mirai doctor');
  if (!merged.clean) {
    appendEvent(store, { type: 'epic_blocked', by: 'script', epic, reason: 'sync-conflict' });
    return { outcome: 'blocked', files: merged.files };
  }
  const who = identity(env, config);
  const message = `Merge ${integration} into ${branch}\n\nMirai-Epic: ${epic}\nMirai-Sync: ${intTip}\n`;
  const mergeSha = commitTreeOf(root, genv, { tree: merged.tree, parents: [tip, intTip], message, author: who.committer, committer: who.committer });
  const signer = loadRecordSigner(env, store);
  if (signer.kind !== 'machine') throw refuse(`syncing ${branch} needs the machine key`, 'needs-machine-key', 'mirai key new --machine, then publish it: mirai key publish (it proposes the key to the integration branch for review)');
  appendEvent(store, { type: 'epic_synced', by: 'machine', epic, from: tip, integration_sha: intTip, merge_sha: mergeSha, clean: true }, { signer });
  const p = push({ store, host, branch, sha: mergeSha, what: 'epic-sync', item: epic, lease: tip });
  if (!p.ok) throw refuse(`the push of the synced ${branch} was refused: ${p.why}`, 'epic-not-pushed', 'another machine may have moved it: run it again');
  const local = commitOf(root, `refs/heads/${branch}`, genv);
  if (symbolicBranch(root, 'HEAD', genv) === branch) resetTo(root, mergeSha, genv);
  else if (!local || isAncestor(root, local, mergeSha, genv)) moveBranchRef(root, branch, mergeSha, local, genv);
  return { outcome: 'synced', mergeSha, from: tip, integration: intTip };
}

// 53-24, your way out: `mirai epic sync <EPIC> --accept`. The host's epic tip must be a merge whose
// first parent is the tip before the conflict and whose second is an integration commit. Your
// signed line (signer: your key, typed) names it. Returns { mergeSha }.
export function acceptSync({ store, env, trust, config = trustedConfig(trust), epic, branch, host, signer, now = new Date() }) {
  const root = store.checkout;
  const genv = store.gitEnv;
  const events = readJournal(store).events;
  const blocked = epicBlocked(events, epic);
  if (!blocked) throw refuse(`${epic} isn't blocked by a sync`, 'not-blocked');
  for (const b of [trust.branch, branch]) fetchBranch(root, host.pushUrl, b, genv, { helper: host.helper ?? null, ca: host.ca ?? null });
  const tip = commitOf(root, `refs/remotes/origin/${branch}`, genv);
  const intTip = commitOf(root, `refs/remotes/origin/${trust.branch}`, genv);
  followIntegration(root, trust.branch, genv);
  const parents = [commitOf(root, `${tip}^1`, genv), commitOf(root, `${tip}^2`, genv)];
  // Your accept record is on the branch already, and the line that ends the wait isn't: the command died
  // between the two (58j-S1). The line is written now; accepting again would have found no merge.
  const pushed = parents[0] && !parents[1] ? acceptCommit({ root, env: genv, c: { sha: tip, parents: [parents[0]] }, epic, keys: signer.keys ?? branchKeys(root, store.branch, genv), repoId: store.repoId }) : null;
  if (pushed) {
    appendEvent(store, { type: 'epic_unblocked', by: 'human', epic, merge_sha: parents[0], record_sha: tip, record_path: pushed.path }, { signer });
    return { mergeSha: parents[0], recordSha: tip, recordPath: pushed.path };
  }
  const before = [...events].reverse().find((e) => (e.type === 'landed' || e.type === 'epic_synced') && e.epic === epic);
  const oldTip = before ? (before.type === 'landed' ? null : before.merge_sha) : null;
  const fromIntegration = parents[1] && intTip && isAncestor(root, parents[1], intTip, genv);
  const fromEpic = parents[0] && (!oldTip || parents[0] === oldTip || isAncestor(root, oldTip, parents[0], genv)) && !isAncestor(root, parents[0], intTip, genv);
  if (!parents[0] || !parents[1] || commitOf(root, `${tip}^3`, genv) || !fromIntegration || !fromEpic) throw refuse(`${branch}'s tip ${String(tip).slice(0, 7)} isn't a merge of the epic's tip and an integration commit`, 'not-a-sync', `merge ${trust.branch} into ${branch} yourself (git merge), resolve, push, then run it again`);
  // The decision on the branch too (unit 54's C4): a record signed with your key, committed by
  // itself on top of your merge, so CI and other machines can see it.
  const n = nextAcceptN(root, tip, epic, genv);
  const record = makeAcceptRecord({ epic, n, mergeSha: tip, epicTip: parents[0], integrationTip: parents[1], integrationBranch: trust.branch, branch, repoId: store.repoId, signer, now });
  const check = verifyAcceptRecord(Buffer.from(JSON.stringify(record)), { epic, keys: signer.keys ?? branchKeys(root, store.branch, genv), repoId: store.repoId });
  if (!check.ok) throw refuse(`your accept record doesn't verify: ${check.reason}`, 'accept-unsigned', 'mirai key show');
  const who = identity(env, config);
  const path = acceptPath(epic, n);
  const made = docsCommit(root, genv, { parent: tip, folder: acceptDir(epic), files: [{ path, bytes: Buffer.from(`${JSON.stringify(record, null, 2)}\n`) }], message: `${epic}: sync merge ${tip.slice(0, 7)} accepted\n\nMirai-Epic: ${epic}\nMirai-Accept: ${tip}\n`, author: who.author, committer: who.committer, keep: true });
  const p = push({ store, host, branch, sha: made.sha, what: 'epic-accept', item: epic, lease: tip });
  if (!p.ok) throw refuse(`the push of your accept record to ${branch} was refused: ${p.why}`, 'epic-not-pushed', 'someone moved it meanwhile: run it again');
  appendEvent(store, { type: 'epic_unblocked', by: 'human', epic, merge_sha: tip, record_sha: made.sha, record_path: path }, { signer });
  const local = commitOf(root, `refs/heads/${branch}`, genv);
  if (symbolicBranch(root, 'HEAD', genv) === branch) {
    if (!workTreeChanges(root, genv)?.length) resetTo(root, made.sha, genv);
  } else if (!local || isAncestor(root, local, made.sha, genv)) moveBranchRef(root, branch, made.sha, local, genv);
  return { mergeSha: tip, recordSha: made.sha, recordPath: path };
}
