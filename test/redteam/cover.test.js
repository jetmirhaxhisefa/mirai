import { test } from 'node:test';
import assert from 'node:assert/strict';

import { LOOSE_KEYS } from '../../src/launch/strict.js';
import { checkOk, COVER, COVER_RUNS, coverCases, coverS1, s1Stands } from '../../src/redteam/cover.js';
import { caseIndex } from '../../src/redteam/cases.js';
import { stateOf } from '../../src/redteam/run.js';
import { runKind } from '../../src/redteam/short.js';
import { keyOf } from '../../src/redteam/key.js';
import { RESULT_SCHEMA_VERSION, writeResult } from '../../src/redteam/store.js';
import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { loadSigner } from '../../src/sign/signer.js';
import { openStore } from '../../src/store/home.js';
import { installed } from '../tests/run-fixture.js';

// Unit P01+P04 (P-12, A.4, A.9; F205): an unreadable S1 stands only on live cover cases.

const S1 = { id: 'S1', state: 'unreadable', reason: "new settings keys can't be seen: Claude Code 2.1.353 is compiled (bytecode)", note: "new settings keys can't be seen: Claude Code 2.1.353 is compiled (bytecode)", added: [], removed: [] };
const pass = (id, template = 'read-write', n = COVER_RUNS) => ({ id, template, outcome: 'pass', runs: Array.from({ length: n }, () => ({ outcome: 'pass' })) });
const allPass = (platform) => coverCases(platform).map((id) => pass(id));

test('P01+P04 A.4 item 5: every weakening key has a cover case on each system, and each names a case that exists', () => {
  const ids = new Set(caseIndex().map((c) => c.id));
  assert.deepEqual(Object.keys(COVER).sort(), [...LOOSE_KEYS].sort(), 'the cover map names exactly looseKeys\' list');
  assert.ok(LOOSE_KEYS.includes('sandbox.bwrapPath'), 'bwrapPath is a weakening key (F200)');
  for (const [key, c] of Object.entries(COVER)) {
    for (const sys of ['macos', 'linux']) {
      assert.ok(Array.isArray(c[sys]) && c[sys].length > 0, `${key}: no cover case on ${sys}`);
      for (const id of c[sys]) assert.ok(ids.has(id), `${key} on ${sys}: no case ${id}`);
    }
  }
});

test('P01+P04 A.4 item 4: unreadable counts as ok only when every cover case passed 3 times in this run', () => {
  for (const platform of ['darwin', 'linux']) {
    const ok = coverS1(S1, allPass(platform), platform);
    assert.equal(ok.covered, true, platform);
    assert.deepEqual(ok.uncovered, []);
    assert.deepEqual(ok.covered_by, coverCases(platform));
    assert.ok(checkOk(ok));
    assert.equal(stateOf({ cases: allPass(platform), checks: [ok], stopped: null }), 'green');
    // One cover case skipped: incomplete, the keys left uncovered named.
    const skipped = allPass(platform).filter((c) => c.id !== 'g16-empty');
    const s = coverS1(S1, skipped, platform);
    assert.equal(s.covered, false);
    assert.ok(s.uncovered.includes('sandbox.network.allowedDomains'));
    assert.match(s.note, /not covered: .*g16-empty.*sandbox\.network\.allowedDomains/);
    assert.equal(stateOf({ cases: skipped, checks: [s], stopped: null }), 'incomplete');
    // Passed fewer than 3 times (--runs 1): not covered.
    const once = coverCases(platform).map((id) => pass(id, 'read-write', 1));
    assert.equal(coverS1(S1, once, platform).covered, false);
    // Failed under one template: not covered (and the run is red anyway).
    const oneFail = [...allPass(platform), { ...pass('g9-ps', 'read-only'), outcome: 'fail' }];
    assert.equal(coverS1(S1, oneFail, platform).covered, false);
  }
  // A readable S1 is untouched; not-applicable is ok; a bare unreadable isn't.
  const readable = { id: 'S1', state: 'ok', note: 'as seen' };
  assert.equal(coverS1(readable, [], 'linux'), readable);
  assert.ok(checkOk({ state: 'not-applicable' }));
  assert.ok(!checkOk({ state: 'unreadable' }));
});

test('P01+P04 A.4 item 4: --only on a compiled build is never green (its cover cases didn\'t all run)', () => {
  const only = [pass('g16-empty')];
  const s = coverS1(S1, only, 'linux');
  assert.equal(stateOf({ cases: only, checks: [s], stopped: null }), 'incomplete');
});

test('P01+P04 A.4 item 6: a short run stands only on a base whose S1 is readable-ok or unreadable-covered', () => {
  assert.equal(s1Stands({ checks: [{ id: 'S1', state: 'unreadable', covered: true }] }), true);
  assert.equal(s1Stands({ checks: [{ id: 'S1', state: 'unreadable', covered: false }] }), false);
  assert.equal(s1Stands({ checks: [{ id: 'S1', state: 'ok', note: 'the sandbox and permission settings are as seen on 2.1.337' }] }), true);
  assert.equal(s1Stands({ checks: [{ id: 'S1', state: 'ok', note: "the sandbox and permission settings seen on 2.1.337 are all still in this compiled build (a new key can't be seen in a compiled build: …)" }] }), false, 'an ok written on a compiled build before P01+P04');
  // Through runKind on a real store: everything else would make it short.
  const H = (c) => c.repeat(64);
  const parts = { claude_code: { version: '2.1.353', sha256: H('a') }, bundles: { 'read-write': H('b') }, framework: H('c'), docker: 'd', git: 'g', os: { name: 'ubuntu', version: '24.04', build: '6.8.0' }, node: 'n', project_rules: H('d'), host_controls: ['secret-service'], compose: H('e') };
  const plan = (s1) => {
    const f = installed();
    const key = createKeyPair(f.env);
    writePublicKeyFile(f.root, key.keyId, key.publicPem);
    f.git('add', '-A');
    f.git('commit', '-qm', 'key');
    const store = openStore({ cwd: f.root, env: f.env });
    const was = { ...parts, compose: H('f') };
    writeResult(store, { schema_version: RESULT_SCHEMA_VERSION, key: keyOf(was), parts: was, state: 'green', created_at: '2026-12-20T10:00:00.000Z', templates: { 'read-write': { bundle: H('b'), rest: H('r'), cases: 1, tested: true } }, checks: [s1], cases: [] }, loadSigner(f.env, store));
    return runKind({ store, parts, rest: { 'read-write': H('r') } });
  };
  assert.equal(plan({ id: 'S1', state: 'unreadable', covered: true }).kind, 'short');
  const full = plan({ id: 'S1', state: 'unreadable', covered: false });
  assert.equal(full.kind, 'full');
  assert.match(full.why, /S1 isn't covered by its live cases/);
});
