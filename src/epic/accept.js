import { blobAt, changedNames, commitOf, lsTree } from '../store/git.js';
import { signObject, verifySigned } from '../sign/sign.js';

// Unit 53 (53-24, from unit 54's clash check C4): your `mirai epic sync --accept` of a merge you
// resolved by hand is also a signed record on the epic branch, so anyone reading the branch (CI,
// another machine) can see the decision, not only this machine's journal:
// `.mirai/records/<EPIC>/accept-<n>.json`, signed with your key (a decision: never the machine
// key), naming the merge commit and the epic and integration tips it joined. It is committed by
// itself on top of the merge.
export const ACCEPT_SCHEMA = 'mirai-epic-sync-accept/1';
export const acceptContext = (repoId) => `mirai/epic-sync-accept/1:${repoId}`;
export const acceptDir = (epic) => `.mirai/records/${epic}`;
export const acceptPath = (epic, n) => `${acceptDir(epic)}/accept-${n}.json`;
const ACCEPT_FILE = /^accept-([1-9][0-9]{0,5})\.json$/;
const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

// The next n: one more than the highest accept record on `ref`.
export function nextAcceptN(root, ref, epic, env) {
  const names = (lsTree(root, ref, `${acceptDir(epic)}/`, env) ?? []).map((e) => e.path.split('/').pop());
  return Math.max(0, ...names.map((n) => Number(ACCEPT_FILE.exec(n)?.[1] ?? 0))) + 1;
}

export function makeAcceptRecord({ epic, n, mergeSha, epicTip, integrationTip, integrationBranch, branch, repoId, signer, now = new Date() }) {
  const body = { schema: ACCEPT_SCHEMA, epic, n, branch, merge_sha: mergeSha, epic_tip: epicTip, integration_tip: integrationTip, integration_branch: integrationBranch, accepted_at: now.toISOString() };
  return signObject(body, signer, { context: acceptContext(repoId), now: () => now });
}

// Verifies an accept record's bytes: { ok, record } or { ok: false, reason }.
export function verifyAcceptRecord(bytes, { epic, keys, repoId }) {
  let record;
  try {
    record = JSON.parse(Buffer.from(bytes).toString('utf8'));
  } catch {
    return { ok: false, reason: 'the accept record isn\'t JSON' };
  }
  if (record?.schema !== ACCEPT_SCHEMA || record.epic !== epic || ![record.merge_sha, record.epic_tip, record.integration_tip].every((s) => SHA.test(s ?? ''))) return { ok: false, reason: 'the accept record is malformed' };
  const v = verifySigned(record, keys, { context: acceptContext(repoId), decision: true });
  return v.ok ? { ok: true, record } : { ok: false, reason: v.reason };
}

// The chain's view: if commit `c` (one parent) adds only an accept record of `epic`, and that
// record verifies and names `c`'s parent as the merge, with the merge's parents as the tips it
// joined: { record, path }. Otherwise null.
export function acceptCommit({ root, env, c, epic, keys, repoId }) {
  if (c.parents.length !== 1) return null;
  const names = changedNames(root, c.parents[0], c.sha, env);
  if (!Array.isArray(names) || names.length !== 1) return null;
  const file = names[0];
  if (!file.startsWith(`${acceptDir(epic)}/`) || !ACCEPT_FILE.test(file.slice(acceptDir(epic).length + 1))) return null;
  const bytes = blobAt(root, c.sha, file, env, { maxBytes: 64 * 1024 });
  if (!bytes) return null;
  const v = verifyAcceptRecord(bytes, { epic, keys, repoId });
  if (!v.ok) return null;
  const merge = c.parents[0];
  if (v.record.merge_sha !== merge) return null;
  if (commitOf(root, `${merge}^1`, env) !== v.record.epic_tip || commitOf(root, `${merge}^2`, env) !== v.record.integration_tip || commitOf(root, `${merge}^3`, env)) return null;
  return { record: v.record, path: file };
}
