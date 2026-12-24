import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';

import { keepBuild } from '../../src/agent/build.js';
import { planPath } from '../../src/agent/plan.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { parkTicket } from '../../src/loop/park.js';
import { sessionRetry } from '../../src/run/session-retry.js';
import { openStore } from '../../src/store/home.js';
import { readTicketStatus, writeTicketStatus } from '../../src/store/tickets.js';
import { approvedTicket, PLAN_TEXT, tty } from '../proofs/fixture.js';

// Unit 58j (S2): a park stores the step it goes on with, and a retry goes back there, whatever the
// park's note says. Before, the step was read out of the note (F292, F303, F312).
const T = 'PMT-31';
const status = (store) => readTicketStatus(store, T).status;

async function parkedIn(state, park) {
  const f = await approvedTicket();
  const store = openStore(f.io);
  if (state !== 'ready-for-dev') {
    writeTicketStatus(store, { ticket: T, state: 'in-progress' }, { expectSeq: status(store).seq });
    writeFileSync(planPath(store, T), PLAN_TEXT);
    keepBuild(store, T, { branch: 'feature/PMT-31-x', head: 'a'.repeat(40), outcome: 'handed-over', why: null, at: new Date().toISOString(), handover: { status: 'done' } });
  }
  if (state === 'in-review') writeTicketStatus(store, { ticket: T, state }, { expectSeq: status(store).seq });
  parkTicket(store, T, park);
  return { f, store };
}

// F312 (58i rehearsal): a proof run that failed on a flaky test parked the ticket for you; its retry
// went to in-progress, where the finished build was read as a stop, and it parked again at once.
for (const [name, park] of [
  ['F312: a failed proof run', { reason: 'needs-you', why: 'proofs-gate-failed: proofs of PMT-31: gate-failed: unit: 1 new failure' }],
  ['a review with no usable answer', { reason: 'needs-you', why: 'review-agent-failed: review of PMT-31: agent-failed' }],
  ['a note in other words', { reason: 'unknown', why: 'the page of the host was not what MIRAI expected' }],
]) test(`58j-S2: parked after the hand-over, retried: back to in-review (${name})`, async () => {
  const keyed = await parkedIn('in-review', park);
  assert.equal(status(keyed.store).resume, 'check');
  const r = await tty(['unpark', T, '--retry'], keyed.f.io, ['it was a one-off', T]);
  assert.equal(r.code, EXIT.OK, r.err + r.out);
  assert.equal(status(keyed.store).state, 'in-review');
  assert.equal(status(keyed.store).resume, undefined, 'the step goes with the park');
  const session = await parkedIn('in-review', park);
  assert.equal(sessionRetry(session.store, T, { env: session.f.env }).to, 'in-review');
});

test('58j-S2: a park before the plan goes back to the plan; one in the build to the build; findings to a fix round; a bad plan to a new plan', async () => {
  for (const [state, park, resume, to] of [
    ['ready-for-dev', { reason: 'refused', why: 'something else entirely' }, 'plan', 'ready-for-dev'],
    ['in-progress', { reason: 'needs-you', why: 'proofs of PMT-31: words that name another step' }, 'build', 'in-progress'],
    ['in-review', { reason: 'no-progress', resume: 'build', why: 'the open findings didn\'t drop' }, 'build', 'in-progress'],
    ['in-progress', { reason: 'bad-plan', why: 'the lint failed twice' }, 'plan', 'ready-for-dev'],
  ]) {
    const { f, store } = await parkedIn(state, park);
    assert.equal(status(store).resume, resume, park.reason);
    assert.equal(sessionRetry(store, T, { env: f.env }).to, to, park.reason);
  }
});
