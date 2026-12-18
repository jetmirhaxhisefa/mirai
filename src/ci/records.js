import { signObject, verifySigned } from '../sign/sign.js';
import { KEY_ID } from '../sign/keys.js';

// Unit 54: the signed records MIRAI's own MRs carry, so CI can tell them from anyone's change:
// - an update record (54-13): `.mirai/records/_mirai/update-<version>-<lock digest, 12 hex>.json`,
//   written by `mirai init --refresh`, your key (a decision), naming the new lock's digest and version;
// - a CI-config record (54-54): `.mirai/records/_mirai/ci-<lock digest, 12 hex>.json`, written by
//   `mirai ci setup`, your key (a decision), naming the new lock's digest and each CI file's hash;
// - a key claim (54-29): `.mirai/keys/<id>.claim.json`, signed by the new key itself (its holder
//   publishes it), naming its label;
// - a re-attest record (54-50, Q-5 A): `.mirai/records/<EPIC>/reattest-<n>.json`, your key (a
//   decision), listing the lands whose proofs a key revoked as `lost` signed and the fresh gate
//   proofs that re-checked them.
// Every decision verifies with `decision: true`, which refuses a machine key (C5).

const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
const HEX64 = /^[0-9a-f]{64}$/;
const VERSION = /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/;
export const MIRAI_RECORDS = '.mirai/records/_mirai';
export const UPDATE_FILE = /^\.mirai\/records\/_mirai\/update-([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?)-([0-9a-f]{12})\.json$/;
export const CI_FILE = /^\.mirai\/records\/_mirai\/ci-([0-9a-f]{12})\.json$/;
export const CLAIM_FILE = /^\.mirai\/keys\/(k-[0-9a-f]{16})\.claim\.json$/;
export const REATTEST_FILE = (epic) => new RegExp(`^\\.mirai\\/records\\/${epic.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\/reattest-([1-9][0-9]{0,5})\\.json$`);

export const updatePath = (version, digest) => `${MIRAI_RECORDS}/update-${version}-${digest.slice(0, 12)}.json`;
export const ciRecordPath = (digest) => `${MIRAI_RECORDS}/ci-${digest.slice(0, 12)}.json`;
export const claimPath = (keyId) => `.mirai/keys/${keyId}.claim.json`;
export const reattestPath = (epic, n) => `.mirai/records/${epic}/reattest-${n}.json`;
export const reattestDir = (epic, n) => `.mirai/records/${epic}/reattest-${n}`;

const ctx = (name, repoId) => `mirai/${name}/1:${repoId}`;
const parse = (bytes) => {
  try {
    return JSON.parse(Buffer.from(bytes).toString('utf8'));
  } catch {
    return null;
  }
};
const text = (o) => `${JSON.stringify(o, null, 2)}\n`;
export const recordText = text;

// 54-13.
export function makeUpdateRecord({ version, lockDigest, previous = null, repoId, signer, now = new Date() }) {
  return signObject({ schema: 'mirai-update/1', version, lock_sha256: lockDigest, previous_version: previous, updated_at: now.toISOString() }, signer, { context: ctx('mirai-update', repoId), now: () => now });
}
export function verifyUpdateRecord(bytes, { keys, repoId }) {
  const r = parse(bytes);
  if (r?.schema !== 'mirai-update/1' || !VERSION.test(r.version ?? '') || !HEX64.test(r.lock_sha256 ?? '')) return { ok: false, reason: 'the update record is malformed' };
  const v = verifySigned(r, keys, { context: ctx('mirai-update', repoId), decision: true });
  return v.ok ? { ok: true, record: r, keyId: v.keyId } : { ok: false, reason: v.reason };
}

// 54-54. `files`: { path: sha256 } of the CI files as committed.
export function makeCiRecord({ lockDigest, files, tests = false, repoId, signer, now = new Date() }) {
  return signObject({ schema: 'mirai-ci-config/1', lock_sha256: lockDigest, files, tests: Boolean(tests), set_up_at: now.toISOString() }, signer, { context: ctx('ci-config', repoId), now: () => now });
}
export function verifyCiRecord(bytes, { keys, repoId }) {
  const r = parse(bytes);
  if (r?.schema !== 'mirai-ci-config/1' || !HEX64.test(r.lock_sha256 ?? '') || !r.files || typeof r.files !== 'object' || !Object.values(r.files).every((h) => HEX64.test(h ?? ''))) return { ok: false, reason: 'the CI record is malformed' };
  const v = verifySigned(r, keys, { context: ctx('ci-config', repoId), decision: true });
  return v.ok ? { ok: true, record: r, keyId: v.keyId } : { ok: false, reason: v.reason };
}

// 54-29: signed with the private key of the key it names (the claim's own key is passed in `keys`).
// Jet 2026-12-14 (F163, A): a key's label shown as a person. A machine key's claim carries
// `<label>-machine` by default (mirai key publish); shown as a person it is `<label>`. Only that
// default suffix on a machine claim is dropped; any other label stays as it is.
export function personLabel(claim) {
  const label = String(claim?.label ?? '');
  return claim?.kind === 'machine' && /^.+-machine$/.test(label) ? label.slice(0, -'-machine'.length) : label;
}

export function makeClaim({ keyId, label, kind = 'human', repoId, signer, now = new Date() }) {
  return signObject({ schema: 'mirai-key-claim/1', key_id: keyId, kind, label, repo_id: repoId, created_at: now.toISOString() }, signer, { context: ctx('key-claim', repoId), now: () => now });
}
export function verifyClaim(bytes, { keyId, publicKey, kind, repoId }) {
  const r = parse(bytes);
  if (r?.schema !== 'mirai-key-claim/1' || r.key_id !== keyId || !KEY_ID.test(r.key_id ?? '') || typeof r.label !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._ -]{0,63}$/.test(r.label) || r.repo_id !== repoId) return { ok: false, reason: 'the key claim is malformed or names another key or repo' };
  if ((r.kind ?? 'human') !== kind) return { ok: false, reason: `the claim says ${r.kind}, the file is a ${kind} key` };
  const v = verifySigned(r, new Map([[keyId, { publicKey, kind: 'human', revokedAt: null }]]), { context: ctx('key-claim', repoId) });
  return v.ok ? { ok: true, record: r } : { ok: false, reason: `the claim isn't signed by the key it names (${v.reason})` };
}

// 54-50 (Q-5 A). `lands`: [{ merge_sha, ticket, head, code_hash, proof }] (`proof`: the fresh gate
// proof's path under reattest-<n>/).
export function makeReattestRecord({ epic, n, lands, repoId, signer, now = new Date() }) {
  return signObject({ schema: 'mirai-epic-reattest/1', epic, n, lands, reattested_at: now.toISOString() }, signer, { context: ctx('epic-reattest', repoId), now: () => now });
}
export function verifyReattestRecord(bytes, { epic, keys, repoId }) {
  const r = parse(bytes);
  if (r?.schema !== 'mirai-epic-reattest/1' || r.epic !== epic || !Array.isArray(r.lands) || !r.lands.every((l) => SHA.test(l?.merge_sha ?? '') && SHA.test(l?.head ?? '') && typeof l.ticket === 'string' && typeof l.code_hash === 'string' && typeof l.proof === 'string')) return { ok: false, reason: 'the re-attest record is malformed' };
  const v = verifySigned(r, keys, { context: ctx('epic-reattest', repoId), decision: true });
  return v.ok ? { ok: true, record: r, keyId: v.keyId } : { ok: false, reason: v.reason };
}
