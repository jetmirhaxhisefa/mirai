import { test } from 'node:test';
import assert from 'node:assert/strict';

import { ciDecision, disagreement } from '../../src/ci/gate.js';

// Unit 54 (54-27, 54-51, 54-57): the decision from the host's mirai-verify and the local result.

const B = 'a'.repeat(40);
const H = 'b'.repeat(40);
const V = { version: '0.4.8', lock: 'd'.repeat(12) };
const green = { ok: true, base: B, head: H, verifier: V, findings: [] };
const red = (rule = 'no-proof', why = 'BKT-1 has no gate proof') => ({ ok: false, base: B, head: H, verifier: V, findings: [{ rule, why, hint: 'mirai gate record BKT-1' }] });
const host = (state, extra = {}) => ({ state, rule: null, reason: null, result: { base: B, head: H, verifier: '0.4.8 dddddddddddd' }, ...extra });

test('54-27: each state: green+green through; host red refused; local red refused ("red here too" when both); pending waits; none and host-error: the local result decides, with the note', () => {
  assert.equal(ciDecision({ local: green, hostVerify: host('green'), head: H }).ok, true);
  const hr = ciDecision({ local: green, hostVerify: host('red', { rule: 'secret', reason: 'a token' }), head: H });
  assert.equal(hr.problem.code, 'mirai-verify');
  assert.match(hr.problem.why, /red on the host: secret: a token/);
  assert.match(ciDecision({ local: red(), hostVerify: host('red', { rule: 'no-proof' }), head: H }).problem.why, /^mirai-verify is red here too: no-proof: /);
  assert.match(ciDecision({ local: red(), hostVerify: host('none'), head: H }).problem.why, /^mirai-verify is red here: no-proof/);
  assert.equal(ciDecision({ local: green, hostVerify: host('pending'), head: H }).problem.code, 'ci-pending');
  const none = ciDecision({ local: green, hostVerify: null, head: H });
  assert.equal(none.ok, true);
  assert.match(none.notes[0], /isn't set up on the host .*your local result decides/);
  assert.equal(none.hostState, 'none');
  const he = ciDecision({ local: green, hostVerify: host('host-error', { reason: 'cancelled' }), head: H });
  assert.equal(he.ok, true);
  assert.match(he.notes[0], /couldn't run on the host \(cancelled\): your local result decides/);
  assert.equal(he.reason, 'cancelled');
  assert.equal(ciDecision({ local: red(), hostVerify: host('host-error', { reason: 'cancelled' }), head: H }).ok, false, 'a host error never skips the local check');
});

test('54-57: host green, local red: what differs is named; "may be faked" only when base, head and verifier are equal', () => {
  const faked = ciDecision({ local: red(), hostVerify: host('green'), head: H });
  assert.equal(faked.ok, false);
  assert.match(faked.problem.why, /may be faked/);
  assert.match(disagreement({ local: red(), hostResult: { base: 'c'.repeat(40), head: H, verifier: '0.4.8 dddddddddddd' } })[0], /^CI checked base cccccccccccc, you checked aaaaaaaaaaaa: re-run the job$/);
  assert.match(disagreement({ local: red(), hostResult: { base: B, head: H, verifier: '0.4.0 eeeeeeeeeeee' } })[0], /^CI ran MIRAI 0\.4\.0 eeeeeeeeeeee, you run 0\.4\.8 dddddddddddd$/);
  assert.match(disagreement({ local: red('lost-key', 'signed by a lost key'), hostResult: { base: B, head: H, verifier: '0.4.8 dddddddddddd' } })[0], /a key was revoked since/);
  for (const d of [disagreement({ local: red(), hostResult: { base: 'c'.repeat(40), head: H, verifier: '0.4.8 dddddddddddd' } }), disagreement({ local: red('lost-key', 'x'), hostResult: host('green').result })]) assert.ok(!d.some((l) => /faked/.test(l)));
});
