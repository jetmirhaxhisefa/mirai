import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { exitOf } from '../../src/run/exits.js';
import { advance, END_PHASES, explained, GATE_PHASES, OWNERS, PHASES, phaseLine, phaseOf, readPhase, shadowStep, STEP_PHASES, TRANSITIONS, WAIT_PHASES } from '../../src/run/phases.js';
import { driveHash } from './phase-hash.js';
import { ROOT } from './run-codes.js';

// Unit 56d (56d-10): the phase machine in shadow. Reachability, the waits' exits, and the replay of
// the run tests' moves and of 56c's R1/R2 (0 unexplained disagreements).

// Every phase a phase may go to: the table's moves, and your acts at the gates and waits.
const HUMAN_MOVES = Object.freeze({ parked: ['plan', 'build', 'review', 'qa', 'e2e', 'fix'], 'needs-you': ['plan', 'build', 'fix', 'review', 'qa', 'e2e', 'proofs', 'ship', 'land', 'rebase', 'parked'], opened: ['merged'], landed: ['merged'] });
const targets = (p) => [...new Set([...Object.values(TRANSITIONS[p] ?? {}).flat(), ...(HUMAN_MOVES[p] ?? [])])];

test('56d-10: every phase is reachable from plan', () => {
  const seen = new Set(['plan']);
  const queue = ['plan'];
  while (queue.length) for (const t of targets(queue.shift())) if (!seen.has(t)) { seen.add(t); queue.push(t); }
  for (const p of PHASES) assert.ok(seen.has(p), `${p} isn't reachable from plan`);
  for (const p of Object.keys(TRANSITIONS)) for (const t of Object.values(TRANSITIONS[p]).flat()) assert.ok(PHASES.includes(t), `${p} → ${t}: not a phase`);
});

test('56d-10: every non-end phase reaches an end or a wait you own, by the table\'s moves alone', () => {
  const yours = new Set([...END_PHASES, ...WAIT_PHASES, ...GATE_PHASES]);
  for (const start of [...STEP_PHASES, ...GATE_PHASES]) {
    const seen = new Set([start]);
    const queue = [start];
    let reached = false;
    while (queue.length && !reached) {
      for (const t of Object.values(TRANSITIONS[queue.shift()] ?? {}).flat()) {
        if (yours.has(t) && t !== start) reached = true;
        if (!seen.has(t)) { seen.add(t); queue.push(t); }
      }
    }
    assert.ok(reached, `${start} never reaches an end or a wait`);
  }
  for (const p of PHASES) assert.ok(OWNERS[p], `${p} has an owner`);
});

test('56d-10: every wait has a map exit', () => {
  assert.ok(exitOf({ kind: 'parked', park_reason: 'repeat' }));
  assert.ok(exitOf({ kind: 'needs-you', code: 'build-blocked' }));
  for (const g of GATE_PHASES) assert.ok(exitOf({ kind: g }), g);
});

test('56d-10: advance refuses a move the table doesn\'t have; phaseOf reads nextStep\'s answers', () => {
  assert.deepEqual(advance('build', 'handed-over'), ['review', 'e2e']);
  assert.equal(advance('opened', 'pass'), null, 'an end has no moves');
  assert.equal(advance('nonsense', 'x'), null);
  assert.equal(phaseOf({ step: 'qa' }), 'qa');
  assert.equal(phaseOf({ stop: { kind: 'gate-plan' } }), 'gate-plan');
  assert.equal(phaseOf({ stop: { kind: 'parked' } }), 'parked');
  assert.equal(phaseOf({ stop: { kind: 'refused' } }), 'needs-you');
  assert.equal(phaseOf({ done: { landed: true } }), 'landed');
  assert.equal(phaseOf({ done: {} }), 'opened');
  assert.equal(phaseOf({ merged: {} }), 'merged');
});

// F295 (58i rehearsal, SAMPLE-605 live, 08:41:22: phase_disagree expected review|needs-you|parked,
// derived plan): your plan rejection acted on goes to the re-plan, from every step that acts on it.
test('F295: plan-withdrawn goes to the plan from build, recheck, fix and review', () => {
  for (const step of ['build', 'recheck', 'fix', 'review']) assert.deepEqual(advance(step, 'plan-withdrawn'), ['plan'], step);
});

test('56d-10: the compare seeds a ticket with no phase, logs a disagreement once there is one, and never throws', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mirai-phases-'));
  try {
    const store = { dir };
    const lines = [];
    const log = (l) => lines.push(l);
    const a = shadowStep({ store, runId: 'r-1', ticket: 'S-1', step: 'build', outcome: 'handed-over', derive: () => ({ step: 'review' }), log });
    assert.equal(a.disagree, null);
    assert.equal(readPhase(store, 'S-1').seeded, true, 'seeded from nextStep, not compared');
    const b = shadowStep({ store, runId: 'r-1', ticket: 'S-1', step: 'review', outcome: 'pass', derive: () => ({ step: 'qa' }), log });
    assert.equal(b.disagree, null);
    const c = shadowStep({ store, runId: 'r-1', ticket: 'S-1', step: 'qa', outcome: 'pass', derive: () => ({ step: 'plan' }), log });
    assert.equal(c.disagree.derived, 'plan');
    assert.deepEqual(lines.map((l) => [l.event, l.expected, l.derived, l.step, l.outcome]), [['phase_disagree', 'proofs|gate-qa|ship', 'plan', 'qa', 'pass']]);
    assert.equal(readPhase(store, 'S-1').phase, 'plan', 'nextStep\'s answer is kept');
    assert.match(phaseLine(store, 'S-1'), /^phase \(shadow\): plan; 1 unexplained disagreement/);
    const d = shadowStep({ store, runId: 'r-1', ticket: 'S-1', step: 'build', outcome: 'usage-limit', derive: () => { throw new Error('not asked'); }, log });
    assert.equal(d.disagree, null, 'a usage limit is not compared');
    assert.deepEqual(shadowStep({ store: null, runId: 'r', ticket: 'S-1', step: 'build', outcome: 'x', derive: () => ({}), log }).disagree, null, 'a broken store: no throw');
    assert.match(phaseLine(store, 'S-2'), /none stored yet/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// 56c's R1 and R2 (implementation/units/56c-dead-ends/test-results.md): their probe home was deleted
// once the results were recorded, so the moves are taken from the steps the results record.
const R1_R2 = Object.freeze([
  // R1, SAMPLE-62: the plan gate; the wrong red test's re-plan; auto-approved; built; Rex's changes, a fix; QA; proofs; landed.
  ['plan', 'waiting', 'gate-plan'], ['build', 'replan', 'plan'], ['plan', 'auto-approved', 'build'], ['build', 'handed-over', 'review'], ['review', 'changes', 'fix'], ['fix', 'handed-over', 'review'],
  ['review', 'pass', 'qa'], ['qa', 'pass', 'proofs'], ['proofs', 'recorded', 'ship'], ['ship', 'opened', 'land'], ['land', 'landed', 'landed'],
  // R1, SAMPLE-63.
  ['plan', 'waiting', 'gate-plan'], ['build', 'handed-over', 'review'], ['review', 'pass', 'qa'], ['qa', 'pass', 'proofs'], ['proofs', 'recorded', 'ship'], ['ship', 'opened', 'land'], ['land', 'landed', 'landed'],
  // R2, SAMPLE-64: Ivy's E2E step parked (F177); then written; QA parked (F178); --replan; the build stopped (F179);
  // the trace failed into the fix loop; proofs, the PR; the send-back's empty fix round; review, QA, proofs, the update.
  ['plan', 'auto-approved', 'build'], ['build', 'handed-over', 'e2e'], ['e2e', 'parked', 'parked'], ['e2e', 'written', 'review'], ['review', 'pass', 'qa'], ['qa', 'parked', 'parked'],
  ['plan', 'auto-approved', 'build'], ['build', 'needs-you', 'needs-you'], ['review', 'pass', 'qa'], ['qa', 'pass', 'proofs'], ['proofs', 'trace-failed', 'fix'], ['fix', 'handed-over', 'review'],
  ['proofs', 'recorded', 'ship'], ['ship', 'opened', 'opened'], ['fix', 'handed-over', 'review'], ['ship', 'updated', 'opened'],
]);

const unexplained = (moves) => moves.filter(([from, outcome, derived]) => {
  const allowed = advance(from, outcome);
  if (allowed && allowed.includes(derived)) return false;
  return !explained({ expectedFrom: from, outcome, derived });
});

test('56d-10: the replay of 56c\'s R1 and R2 gives 0 unexplained disagreements', () => {
  assert.deepEqual(unexplained(R1_R2), []);
});

test('56d-10: the replay of the run tests\' moves gives 0 unexplained disagreements, and is of drive.js as it is', () => {
  const file = join(ROOT, 'test', 'run', 'fixtures', 'phase-replay.json');
  assert.ok(existsSync(file), 'the replay fixture: node scripts/phase-replay.mjs');
  const r = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(r.drive_hash, driveHash(), 'nextStep or afterStep changed since the replay: run node scripts/phase-replay.mjs again');
  assert.ok(r.compares > 0 && r.moves.length > 5, `${r.compares} compares`);
  assert.deepEqual(unexplained(r.moves.map((m) => [m.from, m.outcome, m.derived])), []);
});
