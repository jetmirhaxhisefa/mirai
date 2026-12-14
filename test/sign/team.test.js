import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createPublicKey } from 'node:crypto';

import { keyIdOf, strictKeys } from '../../src/sign/keys.js';
import { signObject, verifySigned } from '../../src/sign/sign.js';
import { signHandover, signOwnerCommits, verifyHandoverRecord, verifyOwnerCommitsRecord } from '../../src/store/handover-record.js';
import { makeAcceptRecord, verifyAcceptRecord } from '../../src/epic/accept.js';
import { makeCiRecord, makeReattestRecord, makeUpdateRecord, verifyCiRecord, verifyReattestRecord, verifyUpdateRecord } from '../../src/ci/records.js';

// Unit 54 (54-30, Jet): any listed, non-revoked human key counts, locally and in CI; never "the key
// of this Mac". Each human decision MIRAI verifies, with two listed keys A and B, an unlisted C,
// B revoked, and a machine key.

const key = (kind = 'human') => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return { privateKey, publicKey, keyId: keyIdOf(publicKey), kind };
};
const A = key();
const B = key();
const C = key();
const M = key('machine');
const repoId = 'app-0123456789ab';
const keysWith = ({ bRevokedAt = null, bReason = 'retired' } = {}) => new Map([
  [A.keyId, { publicKey: A.publicKey, kind: 'human', revokedAt: null, revokedReason: null }],
  [B.keyId, { publicKey: B.publicKey, kind: 'human', revokedAt: bRevokedAt, revokedReason: bRevokedAt === null ? null : bReason }],
  [M.keyId, { publicKey: createPublicKey(M.privateKey), kind: 'machine', revokedAt: null, revokedReason: null }],
]);
const buf = (o) => Buffer.from(JSON.stringify(o));
const SHA = 'a'.repeat(40);
const SHA2 = 'b'.repeat(40);
const SHA3 = 'c'.repeat(40);

const DECISIONS = {
  'a journal decision (plan approval, approvals, unpark, grants)': {
    make: (s) => signObject({ schema_version: 2, seq: 1, type: 'approval', by: 'human', item: 'BKT-1', kind: 'plan' }, s, { context: `mirai/journal/2:${repoId}` }),
    verify: (o, keys) => verifySigned(o, keys, { context: `mirai/journal/2:${repoId}`, decision: true }),
  },
  handover: { make: (s) => signHandover({ ticket: 'BKT-1', branch: 'feature/BKT-1-x', atSha: SHA, signer: s, repoId }), verify: (o, keys) => verifyHandoverRecord(buf(o), { keys, repoId }) },
  'owner-commits': { make: (s) => signOwnerCommits({ ticket: 'BKT-1', branch: 'feature/BKT-1-x', atSha: SHA, handoverSha: SHA2, headSha: SHA3, commits: [SHA3], mode: 'kai', signer: s, repoId }), verify: (o, keys) => verifyOwnerCommitsRecord(buf(o), { keys, repoId }) },
  accept: { make: (s) => makeAcceptRecord({ epic: 'BKT-50', n: 1, mergeSha: SHA, epicTip: SHA2, integrationTip: SHA3, integrationBranch: 'main', branch: 'epic/BKT-50', repoId, signer: s }), verify: (o, keys) => verifyAcceptRecord(buf(o), { epic: 'BKT-50', keys, repoId }) },
  update: { make: (s) => makeUpdateRecord({ version: '0.4.8', lockDigest: 'd'.repeat(64), repoId, signer: s }), verify: (o, keys) => verifyUpdateRecord(buf(o), { keys, repoId }) },
  'CI config': { make: (s) => makeCiRecord({ lockDigest: 'd'.repeat(64), files: { '.github/workflows/mirai-verify.yml': 'e'.repeat(64) }, repoId, signer: s }), verify: (o, keys) => verifyCiRecord(buf(o), { keys, repoId }) },
  're-attest': { make: (s) => makeReattestRecord({ epic: 'BKT-50', n: 1, lands: [{ merge_sha: SHA, ticket: 'BKT-1', head: SHA2, code_hash: 'sha256:x', proof: 'p' }], repoId, signer: s }), verify: (o, keys) => verifyReattestRecord(buf(o), { epic: 'BKT-50', keys, repoId }) },
};

for (const [name, d] of Object.entries(DECISIONS)) {
  test(`54-30: ${name}: signed by A passes, by B passes, by C (unlisted) refused, by B after its revocation refused, by the machine key refused`, () => {
    assert.equal(d.verify(d.make(A), keysWith()).ok, true, 'A');
    assert.equal(d.verify(d.make(B), keysWith()).ok, true, 'B');
    const c = d.verify(d.make(C), keysWith());
    assert.equal(c.ok, false);
    assert.match(c.reason, /not on the integration branch/);
    assert.equal(d.verify(d.make(B), keysWith({ bRevokedAt: Date.now() - 60_000 })).ok, false, 'B revoked before it signed');
    assert.equal(d.verify(d.make(M), keysWith()).ok, false, 'a machine key never signs a decision');
  });
}

test('54-31: retired + earlier ts passes; retired + later ts refused; lost + earlier ts refused in an open MR (strictKeys); merged work is judged with the plain keys', () => {
  const signed = DECISIONS.handover.make(B);
  const later = Date.now() + 60_000;
  const earlier = Date.now() - 60_000;
  assert.equal(DECISIONS.handover.verify(signed, keysWith({ bRevokedAt: later, bReason: 'retired' })).ok, true);
  assert.equal(DECISIONS.handover.verify(signed, keysWith({ bRevokedAt: earlier, bReason: 'retired' })).ok, false);
  assert.equal(DECISIONS.handover.verify(signed, strictKeys(keysWith({ bRevokedAt: later, bReason: 'lost' }))).ok, false, 'lost: whatever its ts, in an open MR');
  assert.equal(DECISIONS.handover.verify(signed, keysWith({ bRevokedAt: later, bReason: 'lost' })).ok, true, 'merged work keeps the ts rule (never judged again)');
});
