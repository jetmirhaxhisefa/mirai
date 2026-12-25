import { decisionLines } from '../agent/decisions.js';
import { plain } from '../status/text.js';
import { testsReplaced as testsReplaced0 } from '../agent/replace-tests.js';
import { wordsOfHost } from '../ship/words.js';
import { personLabel } from '../ci/records.js';
import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { hostFor } from '../ship/host.js';
import { contentHash } from '../sign/sign.js';
import { branchKeys, integrationRef } from '../sign/keys.js';
import { blobAt, commitOf, fetchBranch, fetchHostIntegration, isAncestor, switchBranch, symbolicBranch, workTreeChanges } from '../store/git.js';
import { openStore } from '../store/home.js';
import { appendEvent, readJournal } from '../store/journal.js';
import { autoApprovalOf } from '../run/autonomy.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';
import { epicHost } from './branch.js';
import { epicChain, provenWith } from './chain.js';
import { registeredEpics } from './flow.js';
import { epicMrFacts, epicRows } from './mr.js';
import { syncEpic } from './sync.js';
import { tipChecked } from './tipcheck.js';
import { ciGate } from '../ci/gate.js';
import { mergeSettingsProblem } from '../review/merge.js';

// Unit 53 (53-30; Jet's decision 2, Q-1 A, Q-2 A): `mirai review-mr <EPIC>` and `mirai merge <EPIC>`.
// Only you merge an epic: the merge below is called from your typed decision only (a guard test
// lists its callers). Refused, before anything changes: a chain with a foreign commit (53-25); a
// ticket neither integrated nor dropped (Q-1 A); a sync pending (the packet makes it first,
// 53-23); the host can't merge it; CI failed or pending. The tickets you haven't reviewed are
// listed, and the merge asks you to type their count (Q-2 A).

const fail = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, ...(hint ? { hint } : {}) });

export const isEpicKey = (store, key) => registeredEpics(store).get(key)?.flow === 'epic';

// The packet's facts and the refusals. `sync`: make a pending sync first (review-mr does).
// `gate`: unit 54's mirai-verify gate (a stand-in in tests whose epic fixtures carry no proofs).
export function epicMergeChecks({ cwd, env, epic, hostOf = hostFor, sync = false, gate = ciGate }) {
  const store = openStore({ cwd, env });
  const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
  const reg = registeredEpics(store).get(epic);
  if (!reg || reg.flow !== 'epic') throw fail(`${epic} has no epic branch MIRAI made`, 'not-epic');
  const trust = snapshot({ cwd, env });
  const config = trustedConfig(trust);
  const host = epicHost({ store, env, config, hostOf });
  if (!host) throw fail('the host can\'t be reached from here', 'no-host');
  const branch = reg.branch;
  let synced = null;
  if (sync) synced = syncEpic({ store, env, trust, config, epic, branch, host });
  for (const b of [trust.branch, branch]) fetchBranch(store.checkout, host.pushUrl, b, store.gitEnv, { helper: host.helper ?? null, ca: host.ca ?? null });
  const tip = commitOf(store.checkout, `refs/remotes/origin/${branch}`, store.gitEnv);
  const intTip = commitOf(store.checkout, `refs/remotes/origin/${trust.branch}`, store.gitEnv);
  const events = readJournal(store, { keys }).events;
  const rows = epicRows({ store, trust, config, keys, epic, events });
  fetchHostIntegration(store.checkout, host, trust.branch, store.gitEnv);
  const chain = epicChain({ store, epic, branch, keys, ref: tip, integration: trust.baseSha, events, proven: provenWith({ store, trust, config, keys }) });
  const mr = epicMrFacts(events, epic);
  const live = mr?.number ? host.mrState(mr.number) : null;
  const ciNotes = [];
  const problems = [];
  if (!chain.ok) problems.push({ code: 'epic-chain', why: `${branch} has a commit MIRAI can't account for (${chain.foreign[0].sha.slice(0, 12)}: ${chain.foreign[0].why})` });
  const open = rows.filter((r) => !['integrated', 'done', 'dropped'].includes(r.state));
  if (open.length) problems.push({ code: 'epic-not-finished', why: `${open.map((r) => `${r.key} is ${r.state}`).join(', ')}: an epic merges once every ticket is landed or dropped` });
  if (!intTip || !isAncestor(store.checkout, intTip, tip, store.gitEnv)) problems.push({ code: 'sync-pending', why: synced?.outcome === 'blocked' ? `${trust.branch} doesn't merge cleanly into ${branch}` : `${trust.branch} has commits ${branch} doesn't` });
  const w = wordsOfHost(host);
  if (!live) problems.push({ code: 'no-mr', why: `${epic} has no ${w.long} MIRAI opened` });
  else {
    if (live.state !== 'open') problems.push({ code: 'mr-closed', why: `the epic ${w.long} is ${live.state}` });
    if (live.head !== tip) problems.push({ code: 'mr-head-moved', why: `the epic ${w.long}'s head ${String(live.head).slice(0, 7)} isn't ${branch}'s tip ${String(tip).slice(0, 7)}` });
    if (live.mergeable !== true) problems.push({ code: 'mr-not-mergeable', why: `the host can't merge it${live.why ? `: ${live.why}` : ''}` });
    // Unit 54 (54-3, 54-27, 54-53): merge commits only; mirai-verify here and on the host.
    const mm = mergeSettingsProblem(host);
    if (mm) problems.push({ code: 'merge-method', why: mm.why });
    if (live.state === 'open' && live.head === tip) {
      const g = gate({ store, host, integration: trust.branch, live, item: epic, mr: mr.number, head: tip, headBranch: branch, fallbackBase: trust.baseSha });
      if (!g.decision.ok) problems.push({ code: g.decision.problem.code, why: g.decision.problem.why });
      ciNotes.push(...g.decision.notes);
    }
    if (live.ci?.state === 'failed' || live.ci?.state === 'pending') problems.push({ code: `ci-${live.ci.state}`, why: `CI is ${live.ci.state} on ${String(tip).slice(0, 7)}` });
    // A tip no ticket's checks ran on (a sync after the last land): CI's pass, or MIRAI's checks on
    // that tip (53-23: review-mr runs them once, src/epic/tipcheck.js).
    const lastLand = [...events].reverse().find((e) => e.type === 'mr_merged' && e.target === 'epic' && e.epic === epic);
    if (lastLand && lastLand.merge_sha !== tip && !testsPassedOnHost(live.ci) && !tipChecked(events, epic, tip)) problems.push({ code: 'tip-unchecked', why: `${branch}'s tip is a sync no ticket's checks ran on: the checks run on it first (review-mr does it)` });
  }
  const unreviewed = rows.filter((r) => (r.state === 'integrated' || r.state === 'done') && !r.reviewed).map((r) => r.key);
  // Unit 56 (56-48, K16): the merge block's two lines for an epic, as the ticket path has them (55-21,
  // 55-28): the tickets whose plan was approved automatically, each with its developer's label, and
  // the files Rex didn't read, by ticket.
  const autoApprovals = epicAutoApprovals({ store, events, rows });
  const unread = rows.flatMap((r) => (r.unread ?? []).map((p) => `${r.key}: ${p}`));
  // Unit 56c (56c-5): each landed ticket's replaced red tests.
  const testsReplaced = rows.filter((r) => r.state === 'integrated' || r.state === 'done').flatMap((r) => testsReplaced0(events, r.key).map((t) => ({ ticket: r.key, files: t.files, reason: t.reason })));
  // Unit 58i (58i-7): the choices the agents made, by ticket, for you to see before the merge.
  const decisions = decisionLines(store, rows.map((r) => r.key));
  return { store, trust, config, host, keys, epic, branch, tip, rows, chain, mr, live, problems, unreviewed, synced, events, ciNotes, autoApprovals, unread, testsReplaced, decisions };
}

// Unit 56 (56-48): [{ ticket, label }] for the rows with an automatic plan approval. The label is the
// opt-in key's claim label (unit 54's `.mirai/keys/<id>.claim.json` on the integration branch), else
// the key id itself (mine: the ticket path names the key too); never a throw.
export function epicAutoApprovals({ store, events, rows, labelOf = null }) {
  const label = labelOf ?? claimLabeller(store);
  return rows.filter((r) => r.planAuto).map((r) => {
    const a = autoApprovalOf(events, r.key);
    const keyId = a?.onBehalfOf ?? null;
    return { ticket: r.key, label: keyId ? (label(keyId) ?? keyId) : null };
  });
}

function claimLabeller(store) {
  let ref = null;
  try {
    ref = integrationRef(store.checkout, store.branch, store.gitEnv);
  } catch {
    ref = null;
  }
  return (keyId) => {
    if (!ref || !/^k-[0-9a-f]{16}$/.test(String(keyId))) return null;
    try {
      const c = JSON.parse(blobAt(store.checkout, ref, `.mirai/keys/${keyId}.claim.json`, store.gitEnv, { maxBytes: 16 * 1024 }).toString('utf8'));
      return c?.key_id === keyId && typeof c.label === 'string' && /^[A-Za-z0-9][A-Za-z0-9._ -]{0,63}$/.test(c.label) ? personLabel(c) : null;
    } catch {
      return null;
    }
  };
}

// Unit 54 (54-63): whether the host's checks on the tip count as the tip's checks. `mirai-verify`
// runs no tests, so it never counts (once it is an epic MR's only check, a green host would
// otherwise skip the tip's tests for good); the other checks (the test job of 54-35, the project's
// own CI) count when every one of them passed. A host error (54-51) is not a pass.
export const VERIFY_CHECK = 'mirai-verify';
export function testsPassedOnHost(ci) {
  const others = (ci?.checks ?? []).filter((c) => c.name !== VERIFY_CHECK);
  if (others.length) return others.every((c) => c.state === 'passed');
  // A host that gives a state without its checks (older stand-ins): only a pass with no
  // mirai-verify named in it.
  return ci?.state === 'passed' && !(ci?.checks ?? []).length;
}

// The packet, as text.
export function epicPacketText(c) {
  const lines = [`${c.epic}: the epic ${wordsOfHost(c.host).long} ${c.mr?.url ?? '(none yet)'} from ${c.branch} into ${c.trust.branch}`, ''];
  if (c.synced?.outcome === 'synced') lines.push(`MIRAI merged ${c.trust.branch}'s new commits into ${c.branch} first (${c.synced.mergeSha.slice(0, 7)})`, '');
  lines.push(`epic chain: ${c.chain.ok ? `every commit accounted for (${c.chain.checked})` : `FOREIGN: ${c.chain.foreign.map((x) => `${x.sha.slice(0, 12)} (${x.why})`).join('; ')}`}`);
  for (const r of c.rows) lines.push(`  ${r.key}  ${r.state}${r.head ? `  landed ${r.head.slice(0, 7)} by MIRAI${r.keyId ? ` (machine key ${r.keyId})` : ''}` : ''}  proofs: ${r.proofs ?? '-'}  ${r.reviewed ? 'reviewed by you' : 'not reviewed by you'}${r.fixRounds ? `  fix rounds: ${r.fixRounds}` : ''}`);
  lines.push('', c.unreviewed.length ? `not reviewed by you: ${c.unreviewed.join(', ')}` : 'you reviewed every landed ticket');
  // Unit 58i (58i-7): the agents' decisions (reversible engineering choices), one line each.
  if (c.decisions?.length) lines.push('', `decisions the agents made (${c.decisions.length}):`, ...c.decisions.slice(0, 60).map((d) => `  ${plain(d)}`));
  if (c.live) lines.push(`host: ${c.live.state}, ${c.live.mergeable === true ? 'mergeable' : `not mergeable${c.live.why ? ` (${c.live.why})` : ''}`}, CI ${c.live.ci?.state ?? 'none'}`);
  if (c.live) lines.push(`mirai-verify on the host: ${c.live.verify?.state === 'none' || !c.live.verify ? 'not set up (your local result decides)' : c.live.verify.state}`);
  for (const n of c.ciNotes ?? []) lines.push(`note: ${n}`);
  for (const p of c.problems) lines.push(`refused: ${p.why}`);
  return `${lines.join('\n')}\n`;
}

// The merge. Called only from your typed decision (src/cli/commands/merge.js). `signer`: your key;
// `typedCount`: the number of unreviewed tickets you typed (Q-2 A).
export function mergeEpic({ checks: c, signer, typedCount = null, answeredAfterS = 0 }) {
  if (c.problems.length) throw fail(c.problems[0].why, c.problems[0].code);
  if (c.unreviewed.length && Number(typedCount) !== c.unreviewed.length) throw fail(`${c.unreviewed.length} ticket(s) you haven't reviewed (${c.unreviewed.join(', ')}): type that number to merge them`, 'unreviewed-count');
  const heads = c.rows.filter((r) => r.head).map((r) => ({ ticket: r.key, head: r.head }));
  const decided = contentHash(Buffer.from(JSON.stringify({ epic: c.epic, tip: c.tip, heads })));
  appendEvent(c.store, { type: 'approval', by: 'human', item: c.epic, kind: 'epic-merge', path: `mr/${c.mr.number}`, content_hash: decided, decision: 'accepted', answered_after_s: Math.max(0, Math.round(answeredAfterS)) }, { signer });
  const { mergeSha } = c.host.mergeMr(c.mr.number, { head: c.tip, base: c.trust.branch });
  for (const h of heads) appendEvent(c.store, { type: 'mr_merged', by: 'script', ticket: h.ticket, target: 'integration', epic: c.epic, head: h.head, merge_sha: mergeSha });
  appendEvent(c.store, { type: 'epic_merged', by: 'script', epic: c.epic });
  const notes = [];
  try {
    c.host.deleteBranch(c.branch);
  } catch (err) {
    notes.push(`${c.branch} wasn't deleted on the host (${String(err.message).slice(0, 160)})`);
  }
  const root = c.store.checkout;
  const genv = c.store.gitEnv;
  try {
    if (workTreeChanges(root, genv).length) notes.push(`your work tree has changes, so your checkout is left as it is: pull ${c.trust.branch} yourself`);
    else {
      fetchBranch(root, c.host.pushUrl, c.trust.branch, genv, { helper: c.host.helper ?? null, ca: c.host.ca ?? null });
      const tip = commitOf(root, `refs/remotes/origin/${c.trust.branch}`, genv);
      if (symbolicBranch(root, 'HEAD', genv) !== c.trust.branch) switchBranch(root, c.trust.branch, null, genv);
      const local = commitOf(root, `refs/heads/${c.trust.branch}`, genv);
      if (tip && local && isAncestor(root, local, tip, genv)) switchBranch(root, c.trust.branch, tip, genv);
    }
  } catch (err) {
    notes.push(`your checkout wasn't updated (${String(err.message).slice(0, 160)})`);
  }
  return { epic: c.epic, mergeSha, tickets: heads.map((h) => h.ticket), notes };
}
