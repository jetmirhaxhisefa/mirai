import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { qaPath } from '../../src/agent/qa-records.js';
import { checkProofs, proofNames, proofsMessage } from '../../src/proofs/check.js';
import { QA_CUTOFF, requiredProofs } from '../../src/proofs/records.js';
import { branchKeys } from '../../src/sign/keys.js';
import { protectionRules } from '../../src/trust/protected.js';
import { snapshot, trustedConfig, trustedRegistry } from '../../src/trust/snapshot.js';
import { passed, qaPass } from './fixture.js';
import { needsTest } from '../helpers/needs.js';

// These run an agent launch (or MIRAI's launch path): its scratch folder is macOS's /private/tmp.
const launchTest = needsTest('macos', 'an agent launch: its scratch folder is macOS\'s /private/tmp (src/launch/strict.js; P01)');

// Unit 51, T7: the QA proof. Minted from a QA pass of the reviewed code; required for a branch whose
// signed branch record is on or after QA_CUTOFF (given explicitly here: the one in force is set in
// unit 51's approval commit).

const PAST = '2000-01-01T00:00:00.000Z';
const FUTURE = '9999-01-01T00:00:00.000Z'; // "before the cut-off", whatever the clock's date
const check = (f, qaCutoff = QA_CUTOFF) => {
  const trust = snapshot(f.io);
  const config = trustedConfig(trust);
  return checkProofs({ root: f.store.checkout, env: f.store.gitEnv, ticket: 'PMT-31', commit: 'HEAD', integration: trust.baseSha, codePaths: config.gate.code_paths, keys: branchKeys(f.store.checkout, f.store.branch, f.store.gitEnv), repoId: f.store.repoId, rules: protectionRules(trustedRegistry(trust), config).rules, docsRoot: config.docs.root, qaCutoff });
};

test('51 T7: the cut-off: review and gate before it; review, gate and qa on or after it; no readable creation time counts as now', () => {
  assert.deepEqual(requiredProofs('2026-11-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z'), ['review', 'gate']);
  assert.deepEqual(requiredProofs('2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z'), ['review', 'gate', 'qa']);
  assert.deepEqual(requiredProofs(null, '2026-12-01T00:00:00.000Z', () => new Date('2027-01-01T00:00:00Z')), ['review', 'gate', 'qa']);
  assert.deepEqual(requiredProofs('garbage', '2026-12-01T00:00:00.000Z', () => new Date('2026-01-01T00:00:00Z')), ['review', 'gate']);
  // The cut-off in force (set in 51's approval commit: the end of 2026-12-01 UTC); no test depends on
  // the clock's date, which passed it on 2026-12-02 (CI failed that day on the old `QA_CUTOFF > now`).
  assert.equal(QA_CUTOFF, '2026-12-02T00:00:00.000Z');
});

launchTest('51 T7: a QA pass of the reviewed code mints a qa proof beside review and gate; checkProofs needs it after the cut-off and passes with it', async () => {
  const f = await passed();
  qaPass(f.store);
  const r = await f.record();
  assert.equal(r.outcome, 'recorded', r.why);
  assert.equal(r.written.length, 3);
  const qaFile = r.written.find((p) => /\/qa-r1-[0-9a-f]{12}\.json$/.test(p));
  assert.ok(qaFile, r.written.join(', '));
  const proof = JSON.parse(readFileSync(join(f.root, qaFile), 'utf8'));
  assert.equal(proof.kind, 'qa');
  assert.equal(proof.qa.n, 1);
  assert.equal(proof.qa.outcome, 'pass');
  assert.match(proof.qa.record_sha256, /^sha256:[0-9a-f]{64}$/);
  assert.deepEqual(proof.criteria, { pass: ['AC-PMT-31.1'], fail: [], inconclusive: [] });
  assert.ok(Array.isArray(proof.launches));
  assert.equal(proof.code_hash, JSON.parse(readFileSync(join(f.root, r.written[0]), 'utf8')).code_hash);
  const c = check(f, PAST);
  assert.equal(c.outcome, 'pass');
  assert.deepEqual(c.required, ['review', 'gate', 'qa']);
  assert.equal(proofNames(c), 'review, gate and qa');
  assert.equal(check(f).outcome, 'pass');
});

launchTest('51 T7: no qa proof (no QA pass, a FAIL, a pass of other code): mirai gate record mints none and refuses past the cut-off; checkProofs names the missing qa proof and its command', async () => {
  const f = await passed();
  // A FAIL is no pass; a pass of other code isn't either.
  qaPass(f.store);
  const rec = JSON.parse(readFileSync(qaPath(f.store, 'PMT-31', 1), 'utf8'));
  writeFileSync(qaPath(f.store, 'PMT-31', 1), JSON.stringify({ ...rec, outcome: 'fail' }));
  await assert.rejects(f.record({ qaCutoff: PAST }), (e) => e.code === 'no-qa' && /mirai run PMT-31/.test(e.hint));
  writeFileSync(qaPath(f.store, 'PMT-31', 1), JSON.stringify({ ...rec, commit: 'f'.repeat(40) }));
  await assert.rejects(f.record({ qaCutoff: PAST }), (e) => e.code === 'no-qa');
  // Before the cut-off: review and gate only, and the branch passes on them.
  const r = await f.record({ qaCutoff: FUTURE });
  assert.equal(r.outcome, 'recorded', r.why);
  assert.equal(r.written.length, 2);
  assert.equal(check(f, FUTURE).outcome, 'pass');
  assert.equal(proofNames(check(f, FUTURE)), 'review and gate');
  const c = check(f, PAST);
  assert.equal(c.outcome, 'no-proof');
  assert.deepEqual(c.missing, ['qa']);
  const m = proofsMessage(c, 'PMT-31');
  assert.match(m.detail, /^no qa proof for code [0-9a-f]{12}: QA never passed this code$/);
  assert.equal(m.hint, 'QA checks the reviewed code, then the proofs are minted: mirai run PMT-31');
  assert.deepEqual(proofsMessage({ outcome: 'no-proof', missing: ['review', 'gate'], hash: c.hash }, 'PMT-31').hint, 'mint them after the review: mirai gate record PMT-31');
});

launchTest('51 T7: with the qa gate human, a QA pass mints a qa proof only after your approval', async () => {
  const f = await passed({ config: `\n[gates]\nqa = "human"\n${(await import('./fixture.js')).CONFIG}` });
  qaPass(f.store);
  await assert.rejects(f.record({ qaCutoff: PAST }), (e) => e.code === 'no-qa' && /approval/.test(e.message));
  const r = await f.record({ qaCutoff: FUTURE });
  assert.equal(r.written.length, 2, 'no qa proof without your approval');
});

test('51 T7: every caller uses the same message: pre-push, ship, merge, the packet, gate check, run', () => {
  // Unit 54: the push check's ticket rules moved to src/ci/scope.js (judgeMiraiRange), shared with CI.
  assert.match(readFileSync(new URL('../../src/hooks/pre-push.js', import.meta.url), 'utf8'), /judgeMiraiRange/);
  for (const src of ['ci/scope.js', 'ship/ship.js', 'review/merge.js', 'cli/commands/gate.js']) {
    assert.match(readFileSync(new URL(`../../src/${src}`, import.meta.url), 'utf8'), /proofsMessage/, src);
  }
  assert.match(readFileSync(new URL('../../src/review/packet.js', import.meta.url), 'utf8'), /missing\?\.includes\('qa'\)/);
  // mirai run: a branch without the qa proof is never shipped: the proofs step mints it (or QA runs first).
  assert.match(readFileSync(new URL('../../src/run/drive.js', import.meta.url), 'utf8'), /checkProofs\(/);
});
