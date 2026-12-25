import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { fixFrom } from '../../src/agent/fix.js';
import { workOn } from '../../src/agent/work.js';
import { planPath, readPlan } from '../../src/agent/plan.js';
import { startAttempt } from '../../src/run/set-aside.js';
import { branchKeys } from '../../src/sign/keys.js';
import { readTicketStatus, writeTicketStatus } from '../../src/store/tickets.js';
import { snapshot } from '../../src/trust/snapshot.js';
import { approvePlan, bkt60, planFor } from '../helpers/bkt60.js';

// Unit 58j (S3): one check that a launch and a result are still for what they were planned for
// (seeds 91, 1105, 2218: QA launched again for a ticket dropped while its first launch ran).

const T = 'BKT-61';

async function working() {
  const f = await bkt60({ keys: [T] });
  const set = (state, more = {}) => writeTicketStatus(f.store, { ticket: T, state, ...more }, { expectSeq: readTicketStatus(f.store, T).status.seq });
  set('in-progress');
  writeFileSync(planPath(f.store, T), planFor(T), { mode: 0o600 });
  approvePlan(f, T);
  const trust = snapshot(f.io);
  const keys = branchKeys(f.store.checkout, f.store.branch, f.store.gitEnv);
  const work = () => workOn({ store: f.store, ticket: T, keys, trust, state: readTicketStatus(f.store, T).status.state, plan: readPlan(f.store, T) });
  const state = () => readTicketStatus(f.store, T).status.state;
  return { ...f, set, trust, work, state, base: { base: trust.baseSha } };
}
const refusal = (fn) => {
  try {
    fn();
    return null;
  } catch (err) {
    return err.code;
  }
};

test('58j-S3: a launch goes only while its base, ticket, attempt, plan and commit are the ones it was planned for', async () => {
  const f = await working();
  const work = f.work();
  assert.equal(refusal(() => work.still(f.base)), null);
  assert.equal(refusal(() => work.still({ base: 'f'.repeat(40) })), 'base-moved');
  assert.equal(refusal(() => f.work().at('f'.repeat(40)).still(f.base)), 'build-moved');
  const plan = readPlan(f.store, T);
  writeFileSync(planPath(f.store, T), `${plan}\nanother\n`);
  assert.equal(refusal(() => work.still(f.base)), 'taken-back', 'another plan');
  writeFileSync(planPath(f.store, T), plan);
  assert.equal(refusal(() => work.still(f.base)), null);
  f.set('blocked', { park_reason: 'needs-you' });
  assert.equal(refusal(() => work.still(f.base)), 'taken-back', 'parked');
});

test('58j-S3: a result moves only the ticket the step began on: not a dropped one, not the next attempt', async () => {
  const f = await working();
  const work = f.work();
  startAttempt(f.store, { cause: 'rejected', status: { ticket: T, state: 'ready-for-dev' }, options: { expectSeq: readTicketStatus(f.store, T).status.seq, move: { reason: 'plan-rejected' } } });
  f.set('in-progress');
  assert.equal(work.handOn('in-review'), false, 'the same state again, another attempt');
  assert.equal(f.state(), 'in-progress');
  const next = f.work();
  assert.equal(next.handOn('in-review'), true);
  assert.equal(f.state(), 'in-review');
  assert.equal(next.handOn('in-review'), false, 'once');
});

test('58j-S3: a status, a plan or an approval that is missing or unreadable refuses, never passes', async () => {
  const f = await working();
  const work = f.work();
  const dir = join(f.store.dir, 'tickets', T);
  const spoiled = (name, text) => {
    const old = readFileSync(join(dir, name));
    if (text === null) rmSync(join(dir, name));
    else writeFileSync(join(dir, name), text, { mode: 0o600 });
    const launches = refusal(() => work.still(f.base)) === null;
    let moves = false;
    try {
      moves = name === 'status.json' && work.handOn('in-review');
    } catch {
      moves = false;
    }
    writeFileSync(join(dir, name), old, { mode: 0o600 });
    return { launches, moves };
  };
  for (const name of ['status.json', 'plan.md', 'plan-approval.json']) {
    for (const text of [null, '{ cut']) assert.deepEqual(spoiled(name, text), { launches: false, moves: false }, `${name}: ${text ?? 'missing'}`);
  }
  assert.equal(refusal(() => work.still(f.base)), null, 'all back');
  assert.throws(() => workOn({ store: f.store, ticket: T, state: undefined, plan: null }), { code: 'taken-back' });
  assert.throws(() => workOn({ store: f.store, ticket: T, state: 'in-progress' }), { code: 'taken-back' });
});

// Seed 7011, F318: one record, two starts for the next fix round.
test('58j-S3: a cut-short fix round starts where the branch is: at the finding, or at that round\'s own failed checks', () => {
  const at = (commit) => ({ commit, findings: [] });
  const from = (o) => fixFrom({ dir: '/none', checkout: '/none' }, T, { outcome: 'discarded', review_from: at('a'), fix_from: at('b'), ...o })?.commit ?? null;
  assert.equal(from({ head: 'a' }), 'a');
  assert.equal(from({ head: 'b' }), 'b');
  for (const outcome of ['usage-limit', 'again', 'killed']) assert.equal(from({ outcome, head: 'b' }), 'b', outcome);
  assert.equal(from({ outcome: 'checks-failed', head: 'b' }), 'b');
});

test('58j-S3: the launch of every step goes through it', () => {
  const dir = new URL('../../src/agent/', import.meta.url);
  const launches = readdirSync(dir).filter((n) => /await launch\(\{/.test(readFileSync(new URL(n, dir), 'utf8')));
  assert.deepEqual(launches.sort(), ['build.js', 'e2e.js', 'fix.js', 'plan.js', 'qa.js', 'review.js']);
  for (const n of launches) assert.match(readFileSync(new URL(n, dir), 'utf8'), /await launch\(\{[^]{0,600}still: work\.still/, n);
});
