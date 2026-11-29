import { createHash } from 'node:crypto';

import { parseJsonStrict } from '../findings/schema.js';
import { signObject, verifySigned } from '../sign/sign.js';
import { TICKET_ID } from '../status/ticket-file.js';
import { blobAt, changedNames, commitOf, isAncestor, lsTree, rangeCommits, revList } from './git.js';

// The handover records (unit 46, Scope 5 and 6; D-50): two signed files on a ticket's branch,
// next to its branch.json, that CI and the pre-push hook can check without the store.
// - `.mirai/records/<ticket>/handover.json` (`mirai handover`): MIRAI gave the branch to you at
//   `at_sha`. Its commit is MIRAI's (the trailer), its parent is `at_sha`, and it adds this file
//   only. Beyond it, MIRAI's rules stop (only the secret scan): your commits need no trailer.
// - `.mirai/records/<ticket>/owner-commits.json` (`mirai handback`): you took it back. It names
//   your commits since the handover commit (`handover_sha..head_sha`), each by id; its own commit
//   is MIRAI's again, its parent is `head_sha`, and it adds this file only. From there MIRAI's rules
//   apply again: every commit after it needs the trailer, your signed range doesn't.
// Both are your decisions, so only your key counts (a machine key's signature is refused), and
// both count only where they sit: a record copied onto another branch, moved to another commit, or
// edited after its commit doesn't verify (the same rule as branch.json's, unit 22).

export const HANDOVER_SCHEMA = 'mirai-handover/1';
export const OWNER_COMMITS_SCHEMA = 'mirai-owner-commits/1';
export const handoverContext = (repoId) => `mirai/handover/1:${repoId}`;
export const ownerCommitsContext = (repoId) => `mirai/owner-commits/1:${repoId}`;
export const handoverPath = (ticket) => `.mirai/records/${ticket}/handover.json`;
export const ownerCommitsPath = (ticket) => `.mirai/records/${ticket}/owner-commits.json`;
export const HANDBACK_MODES = Object.freeze(['kai', 'rex-only']);
export const MAX_OWNER_COMMITS = 500;
const MAX_BYTES = 256 * 1024;
const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
// A path in the repo, as the journal's `files` take it: relative, no `..`, one line.
export const REPO_PATH = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\u0000-\u001f\u007f\\]{1,512}$/;
export const MAX_ACCEPTED_PROTECTED = 100;

export const recordText = (record) => `${JSON.stringify(record, null, 2)}\n`;
export const recordHash = (bytes) => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;

export function signHandover({ ticket, branch, atSha, signer, repoId, now = () => new Date() }) {
  const record = { schema: HANDOVER_SCHEMA, ticket, branch, at_sha: atSha, handed_at: now().toISOString() };
  return signObject(record, signer, { context: handoverContext(repoId), now });
}

// `commits`: your commits, oldest first. `acceptedProtected`: the protected paths your commits
// change that you let through by name (`--accept-protected`, K-1); in the record only when there
// are some, so a record without them reads as before.
export function signOwnerCommits({ ticket, branch, atSha, handoverSha, headSha, commits, mode, signer, repoId, acceptedProtected = [], now = () => new Date() }) {
  const record = { schema: OWNER_COMMITS_SCHEMA, ticket, branch, mode, at_sha: atSha, handover_sha: handoverSha, head_sha: headSha, commits: [...commits], ...(acceptedProtected.length ? { accepted_protected: [...acceptedProtected] } : {}), taken_back_at: now().toISOString() };
  return signObject(record, signer, { context: ownerCommitsContext(repoId), now });
}

function parse(bytes) {
  if (bytes.length > MAX_BYTES) return { problem: 'larger than a record can be' };
  try {
    return { value: parseJsonStrict(Buffer.isBuffer(bytes) ? bytes.toString('utf8') : String(bytes), { maxBytes: MAX_BYTES }) };
  } catch {
    return { problem: 'the record isn\'t JSON MIRAI reads' };
  }
}

// The record's own fields and your signature: { ok, record?, keyId?, reason? }.
export function verifyHandoverRecord(bytes, { keys, repoId }) {
  const p = parse(bytes);
  if (p.problem) return { ok: false, reason: p.problem };
  const r = p.value;
  if (r?.schema !== HANDOVER_SCHEMA) return { ok: false, reason: 'not a handover record' };
  if (typeof r.ticket !== 'string' || !TICKET_ID.test(r.ticket) || typeof r.branch !== 'string' || typeof r.at_sha !== 'string' || !SHA.test(r.at_sha)) return { ok: false, reason: 'the handover record misses its ticket, branch or at_sha' };
  const v = verifySigned(r, keys, { context: handoverContext(repoId), decision: true });
  return v.ok ? { ok: true, record: r, keyId: v.keyId } : { ok: false, reason: v.reason };
}

export function verifyOwnerCommitsRecord(bytes, { keys, repoId }) {
  const p = parse(bytes);
  if (p.problem) return { ok: false, reason: p.problem };
  const r = p.value;
  if (r?.schema !== OWNER_COMMITS_SCHEMA) return { ok: false, reason: 'not an owner-commits record' };
  if (typeof r.ticket !== 'string' || !TICKET_ID.test(r.ticket) || typeof r.branch !== 'string' || !HANDBACK_MODES.includes(r.mode)) return { ok: false, reason: 'the owner-commits record misses its ticket, branch or mode' };
  if (![r.at_sha, r.handover_sha, r.head_sha].every((x) => typeof x === 'string' && SHA.test(x))) return { ok: false, reason: 'the owner-commits record misses a commit id' };
  if (!Array.isArray(r.commits) || r.commits.length > MAX_OWNER_COMMITS || !r.commits.every((x) => typeof x === 'string' && SHA.test(x)) || new Set(r.commits).size !== r.commits.length) return { ok: false, reason: 'the owner-commits record\'s commit list isn\'t a list of commit ids' };
  if (r.accepted_protected !== undefined && !acceptedList(r.accepted_protected)) return { ok: false, reason: 'the owner-commits record\'s accepted protected paths aren\'t a list of paths' };
  const v = verifySigned(r, keys, { context: ownerCommitsContext(repoId), decision: true });
  return v.ok ? { ok: true, record: r, keyId: v.keyId } : { ok: false, reason: v.reason };
}

const acceptedList = (v) => Array.isArray(v) && v.length > 0 && v.length <= MAX_ACCEPTED_PROTECTED && v.every((x) => typeof x === 'string' && REPO_PATH.test(x)) && new Set(v).size === v.length;

// The commit that added `path` right after `parent` on `head`'s first-parent line, checked: its
// parent is `parent`, it changes `path` only, and the file at `head` is the one it added.
function addedRightAfter({ root, env, parent, head, path }) {
  if (!commitOf(root, parent, env) || !isAncestor(root, parent, head, env)) return { reason: 'its commit isn\'t in the branch\'s history' };
  const first = (revList(root, `${parent}..${head}`, env, { reverse: true, max: 1, firstParent: true }) ?? [])[0];
  if (!first || commitOf(root, `${first}^1`, env) !== parent) return { reason: 'it isn\'t committed right after the commit it names' };
  const added = changedNames(root, parent, first, env) ?? [];
  if (added.length !== 1 || added[0] !== path) return { reason: 'its commit changes more than the record' };
  const blob = (rev) => (lsTree(root, rev, path, env) ?? []).find((e) => e.path === path && e.type === 'blob' && e.mode === '100644')?.sha ?? null;
  if (blob(first) === null || blob(first) !== blob(head)) return { reason: 'the record at the tip isn\'t the one its commit added' };
  return { sha: first };
}

// The ticket's handover record at `head`, checked where it sits: null when there's none;
// { ok: false, reason } when it doesn't verify; else { ok: true, record, keyId, sha (the handover
// commit), hash }. `branch`: the branch being checked (CI and the hook know it), when given.
export function handoverAt({ root, env, ticket, head, keys, repoId, branch = null }) {
  const path = handoverPath(ticket);
  const entry = (lsTree(root, head, path, env) ?? []).find((e) => e.path === path);
  if (!entry) return null;
  const bytes = entry.type === 'blob' && entry.mode === '100644' ? blobAt(root, head, path, env, { maxBytes: MAX_BYTES }) : null;
  if (!bytes) return { ok: false, reason: 'the handover record isn\'t a plain file MIRAI can read' };
  const v = verifyHandoverRecord(bytes, { keys, repoId });
  if (!v.ok) return v;
  if (v.record.ticket !== ticket) return { ok: false, reason: `the handover record is for ${v.record.ticket}, not ${ticket}` };
  if (branch !== null && v.record.branch !== branch) return { ok: false, reason: `the handover record is for ${String(v.record.branch).slice(0, 80)}, not ${branch}` };
  const at = addedRightAfter({ root, env, parent: v.record.at_sha, head, path });
  if (!at.sha) return { ok: false, reason: `the handover record was moved: ${at.reason}` };
  return { ok: true, record: v.record, keyId: v.keyId, sha: at.sha, hash: recordHash(bytes) };
}

// Your commits since the handover commit (`from..to`), oldest first, or { problem }: no merge
// commit (MIRAI's branches take none), at most MAX_OWNER_COMMITS.
export function ownerRange({ root, env, from, to }) {
  if (from === to) return { commits: [] };
  if (!isAncestor(root, from, to, env)) return { problem: 'the branch no longer holds the handover commit (was it rebased?)' };
  const list = rangeCommits(root, `${from}..${to}`, env, { max: MAX_OWNER_COMMITS + 1 });
  if (list === null) return { problem: 'its commits can\'t be read' };
  if (list.length > MAX_OWNER_COMMITS) return { problem: `more than ${MAX_OWNER_COMMITS} commits` };
  const merge = list.find((c) => c.parents.length > 1);
  if (merge) return { problem: `a merge commit (${merge.sha.slice(0, 12)}): MIRAI's branches take none, rebase your commits onto the handover commit` };
  return { commits: list.reverse() };
}

// The owner-commits record at `head`, given the handover's (`handoverAt`'s ok result): null when
// there's none; { ok: false, reason }; else { ok: true, record, keyId, sha (its commit), commits
// (a Set of your commit ids), hash }.
export function ownerCommitsAt({ root, env, ticket, head, keys, repoId, handover, branch = null }) {
  const path = ownerCommitsPath(ticket);
  const entry = (lsTree(root, head, path, env) ?? []).find((e) => e.path === path);
  if (!entry) return null;
  if (!handover?.ok) return { ok: false, reason: 'an owner-commits record without a valid handover record' };
  const bytes = entry.type === 'blob' && entry.mode === '100644' ? blobAt(root, head, path, env, { maxBytes: MAX_BYTES }) : null;
  if (!bytes) return { ok: false, reason: 'the owner-commits record isn\'t a plain file MIRAI can read' };
  const v = verifyOwnerCommitsRecord(bytes, { keys, repoId });
  if (!v.ok) return v;
  const r = v.record;
  if (r.ticket !== ticket) return { ok: false, reason: `the owner-commits record is for ${r.ticket}, not ${ticket}` };
  if (r.branch !== handover.record.branch || (branch !== null && r.branch !== branch)) return { ok: false, reason: 'the owner-commits record is for another branch' };
  if (r.at_sha !== handover.record.at_sha || r.handover_sha !== handover.sha) return { ok: false, reason: 'the owner-commits record names another handover' };
  const at = addedRightAfter({ root, env, parent: r.head_sha, head, path });
  if (!at.sha) return { ok: false, reason: `the owner-commits record was moved: ${at.reason}` };
  const range = ownerRange({ root, env, from: r.handover_sha, to: r.head_sha });
  if (range.problem) return { ok: false, reason: `your range: ${range.problem}` };
  const ids = range.commits.map((c) => c.sha);
  if (ids.length !== r.commits.length || ids.some((x, i) => x !== r.commits[i])) return { ok: false, reason: 'the commits between the handover and the record aren\'t the ones it lists' };
  return { ok: true, record: r, keyId: v.keyId, sha: at.sha, commits: new Set(ids), hash: recordHash(bytes) };
}

// Both at once, for the gate and the hook: { handover: null | result, owner: null | result }.
export function handoverState(o) {
  const handover = handoverAt(o);
  const owner = handover === null || handover.ok ? ownerCommitsAt({ ...o, handover }) : null;
  return { handover, owner };
}
