import { signObject, verifySigned } from '../sign/sign.js';
import { blobAt, changedNames, commitOf, isAncestor, lsTree, mergeBase, revList } from './git.js';

// A ticket branch's record (unit 22; D-15, design/01 §11, R3-M10, AR3-4):
// `.mirai/records/<ticket>/branch.json`, the branch's first commit, signed with your key, so CI and
// the pre-push hook can see the branch is MIRAI's even without the store. It names the ticket, the
// branch and the commit it started from. A path per ticket (D-15): two branches never add the same
// file, and agents are denied `.mirai/records/` (D-17). A record counts only where it sits: added
// by the first commit after its base, whose parent is that base, so an old record can't be
// replayed onto another branch of the same name.

// Unit 53 (53-27): a fix round's record sits in its own folder, `.mirai/records/<ticket>/fix-<n>/`,
// since the latest epic tip already holds the ticket's first record.
export const recordPath = (ticket, round = null) => `.mirai/records/${ticket}/${round ? `${round}/` : ''}branch.json`;
export const BRANCH_RECORD_SCHEMA = 'mirai-branch-record/1';
// Unit 53 (53-11): schema 2 adds the parent the branch starts from (`{ kind: 'epic', branch, sha }`,
// the epic tip) and, for a fix round, `round: 'fix-<n>'`; `base_sha` stays the integration commit of
// the trust root. A schema-1 record reads as parent = its base.
export const BRANCH_RECORD_SCHEMA_2 = 'mirai-branch-record/2';
export const branchRecordContext = (repoId, schema = BRANCH_RECORD_SCHEMA) => `mirai/branch-record/${schema === BRANCH_RECORD_SCHEMA_2 ? 2 : 1}:${repoId}`;
const ROUND = /^fix-[1-9][0-9]{0,3}$/;

// Unit 54 (54-62): `createdAt` (an ISO time) is the record's own `created_at`, kept from the
// ticket's first record when the rebase signs it again (QA_CUTOFF reads it); the signature's `ts`
// is always `now`, the real time of signing, so a key retired before the rebase can't pass with
// the ticket's first date.
export function signBranchRecord({ ticket, branch, baseSha, signer, repoId, parent = null, round = null, now = () => new Date(), createdAt = null }) {
  const created = createdAt ?? now().toISOString();
  if (!parent && !round) {
    const record = { schema: BRANCH_RECORD_SCHEMA, ticket, branch, base_sha: baseSha, created_at: created };
    return signObject(record, signer, { context: branchRecordContext(repoId), now });
  }
  if (round !== null && !ROUND.test(round)) throw new TypeError('a round is fix-<n>');
  const record = { schema: BRANCH_RECORD_SCHEMA_2, ticket, branch, base_sha: baseSha, ...(parent ? { parent: { kind: parent.kind, branch: parent.branch, sha: parent.sha } } : {}), ...(round ? { round } : {}), created_at: created };
  return signObject(record, signer, { context: branchRecordContext(repoId, BRANCH_RECORD_SCHEMA_2), now });
}

// Where a record's branch starts: its parent's commit, else its base.
export const startOf = (record) => record?.parent?.sha ?? record?.base_sha ?? null;

export const branchRecordText = (record) => `${JSON.stringify(record, null, 2)}\n`;

// Whether `bytes` is a valid record for `branch`, signed by a key on the integration branch:
// { ok, keyId?, record?, reason? }.
export function verifyBranchRecord(bytes, { branch, keys, repoId }) {
  let record;
  try {
    record = JSON.parse(Buffer.isBuffer(bytes) ? bytes.toString('utf8') : String(bytes));
  } catch {
    return { ok: false, reason: 'the record isn\'t JSON' };
  }
  if (record?.schema !== BRANCH_RECORD_SCHEMA && record?.schema !== BRANCH_RECORD_SCHEMA_2) return { ok: false, reason: 'not a branch record' };
  const v = verifySigned(record, keys, { context: branchRecordContext(repoId, record.schema) });
  if (!v.ok) return v;
  if (record.schema === BRANCH_RECORD_SCHEMA_2) {
    const p = record.parent;
    if (p !== undefined && (p?.kind !== 'epic' || typeof p.branch !== 'string' || !/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(p.sha ?? ''))) return { ok: false, reason: 'the record\'s parent isn\'t an epic branch commit' };
    if (record.round !== undefined && !ROUND.test(record.round)) return { ok: false, reason: 'the record\'s round isn\'t fix-<n>' };
  }
  if (record.branch !== branch) return { ok: false, reason: `the record is for ${String(record.branch).slice(0, 80)}, not ${branch}` };
  return { ok: true, keyId: v.keyId, record };
}

// The branch's record, checked where it sits: { ok, keyId?, record?, creationSha?, reason? }. The
// record at the tip naming this branch, signed; its base an ancestor; the first commit after the
// base adds exactly that record, with the base as its parent.
export function verifyBranchAt({ root, env, branch, keys, repoId }) {
  const ref = `refs/heads/${branch}`;
  const entries = (lsTree(root, ref, '.mirai/records', env, { recursive: true }) ?? []).filter((e) => e.type === 'blob' && e.mode !== '120000' && /^\.mirai\/records\/[^/]+\/(fix-[1-9][0-9]{0,3}\/)?branch\.json$/.test(e.path));
  let found = null;
  for (const e of entries) {
    const bytes = blobAt(root, ref, e.path, env, { maxBytes: 64 * 1024 });
    const v = bytes ? verifyBranchRecord(bytes, { branch, keys, repoId }) : { ok: false };
    if (v.ok && e.path === recordPath(v.record.ticket, v.record.round ?? null)) {
      found = { ...v, path: e.path };
      break;
    }
  }
  if (!found) return { ok: false, reason: entries.length ? 'no record there verifies for this branch' : 'it has no record' };
  // Unit 53: a branch on an epic branch starts at its parent (the epic tip it was made from).
  const base = startOf(found.record);
  if (typeof base !== 'string' || !commitOf(root, base, env) || !isAncestor(root, base, ref, env)) return { ok: false, reason: `the record's ${found.record.parent ? 'parent' : 'base'} isn't in the branch's history` };
  const first = (revList(root, `${base}..${ref}`, env, { reverse: true, max: 1, firstParent: true }) ?? [])[0];
  if (!first || commitOf(root, `${first}^1`, env) !== base) return { ok: false, reason: 'the branch doesn\'t start at the record\'s base' };
  const added = changedNames(root, base, first, env) ?? [];
  if (added.length !== 1 || added[0] !== found.path) return { ok: false, reason: 'the record isn\'t the branch\'s first commit' };
  // The record at the tip is the one the first commit added, never another signed one swapped in.
  const blob = (rev) => (lsTree(root, rev, found.path, env) ?? []).find((e) => e.path === found.path)?.sha ?? null;
  if (blob(first) === null || blob(first) !== blob(ref)) return { ok: false, reason: 'the record at the tip isn\'t the one the branch started with' };
  return { ...found, creationSha: first };
}

// Unit 53 (53-6): an epic branch's record, `.mirai/records/<EPIC>/epic-branch.json`, the branch's
// first commit, signed as a ticket's branch record is (your key from your terminal, the machine key
// unattended). It names the epic, the branch, the integration commit it started from, and the flow
// the epic file asked for then (fixed from now on: a changed field is a lint error).
export const epicRecordPath = (epic) => `.mirai/records/${epic}/epic-branch.json`;
export const EPIC_RECORD_SCHEMA = 'mirai-epic-branch-record/1';
export const epicRecordContext = (repoId) => `mirai/epic-branch-record/1:${repoId}`;

export function signEpicRecord({ epic, branch, baseSha, flow, signer, repoId, now = () => new Date() }) {
  return signObject({ schema: EPIC_RECORD_SCHEMA, epic, branch, base_sha: baseSha, flow, created_at: now().toISOString() }, signer, { context: epicRecordContext(repoId), now });
}

export function verifyEpicRecord(bytes, { branch, keys, repoId }) {
  let record;
  try {
    record = JSON.parse(Buffer.isBuffer(bytes) ? bytes.toString('utf8') : String(bytes));
  } catch {
    return { ok: false, reason: 'the epic record isn\'t JSON' };
  }
  if (record?.schema !== EPIC_RECORD_SCHEMA) return { ok: false, reason: 'not an epic branch record' };
  const v = verifySigned(record, keys, { context: epicRecordContext(repoId) });
  if (!v.ok) return v;
  if (record.branch !== branch) return { ok: false, reason: `the record is for ${String(record.branch).slice(0, 80)}, not ${branch}` };
  if (!['epic', 'direct'].includes(record.flow)) return { ok: false, reason: 'the record names no flow' };
  return { ok: true, keyId: v.keyId, record };
}

// The epic branch's record where it sits (as verifyBranchAt): the record at `ref` for `epic`,
// signed; its base an ancestor; the first first-parent commit after the base adds exactly it, with
// the base as its parent; the record at the tip is that one. { ok, record?, creationSha?, reason? }.
export function verifyEpicAt({ root, env, branch, epic, keys, repoId, ref = `refs/heads/${branch}` }) {
  const path = epicRecordPath(epic);
  const bytes = blobAt(root, ref, path, env, { maxBytes: 64 * 1024 });
  if (!bytes) return { ok: false, reason: 'it has no epic record' };
  const v = verifyEpicRecord(bytes, { branch, keys, repoId });
  if (!v.ok) return v;
  if (v.record.epic !== epic) return { ok: false, reason: `the record is for ${String(v.record.epic).slice(0, 60)}` };
  const base = v.record.base_sha;
  if (typeof base !== 'string' || !commitOf(root, base, env) || !isAncestor(root, base, ref, env)) return { ok: false, reason: 'the record\'s base isn\'t in the branch\'s history' };
  const first = (revList(root, `${base}..${ref}`, env, { reverse: true, max: 1, firstParent: true }) ?? [])[0];
  if (!first || commitOf(root, `${first}^1`, env) !== base) return { ok: false, reason: 'the branch doesn\'t start at the record\'s base' };
  const added = changedNames(root, base, first, env) ?? [];
  if (added.length !== 1 || added[0] !== path) return { ok: false, reason: 'the record isn\'t the branch\'s first commit' };
  const blob = (rev) => (lsTree(root, rev, path, env) ?? []).find((e) => e.path === path)?.sha ?? null;
  if (blob(first) === null || blob(first) !== blob(ref)) return { ok: false, reason: 'the record at the tip isn\'t the one the branch started with' };
  return { ...v, path, creationSha: first };
}

// Unit 53 (53-12): where a ticket's own changes start at commit `head`: its verified record's
// parent (the epic tip it was made from, or rebased onto), else the merge-base with the integration
// branch, as before 53. A fix round's record (`fix-<n>/branch.json`, the highest one) wins over
// the first, and its round names the proofs' folder. { base, round, parent }.
export function ticketStart({ root, env, ticket, head, keys, repoId, integration }) {
  const entries = (lsTree(root, head, `.mirai/records/${ticket}`, env, { recursive: true }) ?? [])
    .filter((e) => e.type === 'blob' && e.mode !== '120000' && /^\.mirai\/records\/[^/]+\/(fix-[1-9][0-9]{0,3}\/)?branch\.json$/.test(e.path))
    .map((e) => ({ ...e, n: Number(/fix-([0-9]+)\//.exec(e.path)?.[1] ?? 0) }))
    .sort((a, b) => b.n - a.n);
  for (const e of entries) {
    const bytes = blobAt(root, head, e.path, env, { maxBytes: 64 * 1024 });
    let named = null;
    try {
      named = JSON.parse(bytes.toString('utf8'))?.branch;
    } catch {
      named = null;
    }
    if (typeof named !== 'string') continue;
    const v = verifyBranchRecord(bytes, { branch: named, keys, repoId });
    if (!v.ok || v.record.ticket !== ticket || e.path !== recordPath(ticket, v.record.round ?? null)) continue;
    const p = v.record.parent ?? null;
    if (p && commitOf(root, p.sha, env) && isAncestor(root, p.sha, head, env)) return { base: p.sha, round: v.record.round ?? null, parent: p };
    break;
  }
  return { base: mergeBase(root, integration, head, env), round: null, parent: null };
}

// Unit 53 (53-41, found in rehearsal R2a): whether `sha` is MIRAI's own start of `branch`, as the
// early push left it on the host: one commit on its record's base that adds only the branch's
// record, which verifies for this branch. Ship takes such a host head as its own push (a lease),
// after a restart or a rebase made the branch again.
export function isStartCommit({ root, env, sha, branch, keys, repoId }) {
  const parent = commitOf(root, `${sha}^1`, env);
  if (!parent || commitOf(root, `${sha}^2`, env)) return false;
  const added = changedNames(root, parent, sha, env) ?? [];
  if (added.length !== 1 || !/^\.mirai\/records\/[^/]+\/(fix-[1-9][0-9]{0,3}\/)?branch\.json$/.test(added[0])) return false;
  const bytes = blobAt(root, sha, added[0], env, { maxBytes: 64 * 1024 });
  const v = bytes ? verifyBranchRecord(bytes, { branch, keys, repoId }) : { ok: false };
  return Boolean(v.ok && added[0] === recordPath(v.record.ticket, v.record.round ?? null) && startOf(v.record) === parent);
}
