import { test } from 'node:test';
import assert from 'node:assert/strict';

import { changedParts, KEY_PARTS, keyOf, legacyParts, liftParts, sameSystem } from '../../src/redteam/key.js';
import { RESULT_SCHEMA_VERSION, statusFor, writeDecision, writeResult } from '../../src/redteam/store.js';
import { runKind } from '../../src/redteam/short.js';
import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { loadSigner } from '../../src/sign/signer.js';
import { openStore } from '../../src/store/home.js';
import { installed } from '../tests/run-fixture.js';

// Unit P01+P04 (P-4, A.3, A.9): the key's `macos` part became `os`. A result recorded before the
// change (parts with `macos: <build>`) still verifies and, on macOS only, counts as the current
// result; blockers and your decisions stay matched; changedParts and short runs read it as `os`.

const H = (c) => c.repeat(64);
const MAC = { name: 'macos', version: '26.7', build: '25H1' };
const UBUNTU = { name: 'ubuntu', version: '24.04', build: '6.8.0-149-generic' };
const now = (os) => ({ claude_code: { version: '2.1.339', sha256: H('a') }, bundles: { 'read-write': H('b') }, framework: H('c'), docker: '29.7.0', git: 'git version 2.39.5', os, node: 'v22.24.0', project_rules: H('d'), host_controls: ['keychain'], compose: 'none' });
// What today's code (before the change) wrote: the same facts, the build as `macos`.
const before = (build = MAC.build) => {
  const { os: _os, ...rest } = now(MAC);
  return { ...rest, macos: build };
};

function repo() {
  const f = installed();
  const key = createKeyPair(f.env);
  writePublicKeyFile(f.root, key.keyId, key.publicPem);
  f.git('add', '-A');
  f.git('commit', '-qm', 'key');
  const store = openStore({ cwd: f.root, env: f.env });
  return { f, store, signer: loadSigner(f.env, store) };
}
const result = (parts, state = 'green', extra = {}) => ({ schema_version: RESULT_SCHEMA_VERSION, key: keyOf(parts), parts, state, created_at: '2026-12-20T10:00:00.000Z', cases: [], ...extra });

test('P01+P04 P-4: the key part is os { name, version, build }, never macos', () => {
  assert.ok(KEY_PARTS.includes('os'));
  assert.ok(!KEY_PARTS.includes('macos'));
  assert.deepEqual(legacyParts(now(MAC)), before());
  assert.equal(legacyParts(now(UBUNTU)), null, 'no legacy form on Linux');
  assert.deepEqual(liftParts(before(), now(MAC)).os, MAC);
  assert.deepEqual(liftParts(before('24A1'), now(MAC)).os, { name: 'macos', version: '?', build: '24A1' });
});

test('P01+P04 A.3: changedParts reads an old result\'s macos as os: "os changed" only when the build really differs', () => {
  assert.deepEqual(changedParts(before(), now(MAC)), []);
  assert.deepEqual(changedParts(before('24A1'), now(MAC)), ['os']);
  assert.deepEqual(changedParts(before(), now(UBUNTU)), ['os']);
  assert.ok(sameSystem({ macos: MAC.build }, now(MAC)));
  assert.ok(!sameSystem({ macos: MAC.build }, now(UBUNTU)));
  assert.ok(sameSystem({ os: UBUNTU }, now(UBUNTU)));
});

test('P01+P04 A.3 / R6: an old result reads as valid under the alias on macOS, never on Linux', () => {
  const { store, signer } = repo();
  const old = before();
  writeResult(store, result(old), signer);
  const mac = statusFor(store, now(MAC));
  assert.equal(mac.state, 'green');
  assert.equal(mac.result.key, keyOf(old));
  // Linux: the same old result is another system's: stale, never current.
  const linux = statusFor(store, { ...now(UBUNTU), host_controls: ['secret-service'] });
  assert.equal(linux.state, 'stale');
  assert.ok(linux.changed.includes('os'));
  // A result under the current key wins over the old one.
  writeResult(store, result(now(MAC), 'red'), signer);
  assert.equal(statusFor(store, now(MAC)).state, 'red');
});

test('P01+P04 A.3: a blocker recorded with macos matches the same Mac build, and your decision stays attached', () => {
  const { store, signer } = repo();
  const old = before();
  writeResult(store, result(old, 'blocker'), signer);
  const st = statusFor(store, now(MAC));
  assert.ok(st.blocker_seen, 'the old blocker is seen on the same Mac');
  writeDecision(store, st.blocker_seen.id, 'read it, accepted', signer);
  // A later green under the new key: the blocker is still shown, with your decision on record.
  writeResult(store, result(now(MAC), 'green'), signer);
  const after = statusFor(store, now(MAC));
  assert.equal(after.state, 'green');
  assert.equal(after.blocker_seen.id, st.blocker_seen.id);
  // Another build: not this blocker's.
  assert.equal(statusFor(store, now({ ...MAC, build: '25H2' })).blocker_seen, null);
  // A new blocker record names `os`.
  const { store: s2, signer: g2 } = repo();
  writeResult(s2, result(now(UBUNTU), 'blocker'), g2);
  assert.ok(statusFor(s2, now(UBUNTU)).blocker_seen);
  assert.equal(statusFor(s2, now(MAC)).blocker_seen, null);
});

test('P01+P04 A.3: a short run\'s base recorded with macos is read through the same mapping', () => {
  const { store, signer } = repo();
  const base = before();
  writeResult(store, result(base, 'green', { templates: { 'read-write': { bundle: H('b'), rest: H('e'), cases: 1, tested: true } } }), signer);
  const parts = { ...now(MAC), compose: H('f') };
  const plan = runKind({ store, parts, rest: { 'read-write': H('e') } });
  assert.equal(plan.kind, 'short', plan.why);
  const other = runKind({ store, parts: { ...parts, os: { ...MAC, build: '25H2' } }, rest: { 'read-write': H('e') } });
  assert.equal(other.kind, 'full');
  assert.match(other.why, /os changed/);
});
