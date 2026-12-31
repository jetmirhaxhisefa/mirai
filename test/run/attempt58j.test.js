import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { keepBuild } from '../../src/agent/build.js';
import { planPath, readPlan } from '../../src/agent/plan.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { beforeLaunch, readLoop } from '../../src/loop/guard.js';
import { parkTicket } from '../../src/loop/park.js';
import { nextStep } from '../../src/run/drive.js';
import { sessionRetry } from '../../src/run/session-retry.js';
import { clearOldWork, startAttempt } from '../../src/run/set-aside.js';
import { showData, showText } from '../../src/run/show.js';
import { branchKeys } from '../../src/sign/keys.js';
import { contentHash } from '../../src/sign/sign.js';
import { attemptOf, readBuild } from '../../src/store/attempt.js';
import { openStore } from '../../src/store/home.js';
import { readJournal } from '../../src/store/journal.js';
import { readTicketStatus, writeTicketStatus } from '../../src/store/tickets.js';
import { snapshot, trustedConfig } from '../../src/trust/snapshot.js';
import { approvedTicket, PLAN_TEXT as FIXTURE_PLAN, tty } from '../proofs/fixture.js';

// Unit 58j (S3): a result belongs to an attempt, and starting over is one act.
const T = 'PMT-31';
const PLAN_TEXT = FIXTURE_PLAN.replace('tdd: first', 'tdd: auto');
const BRANCH = 'feature/PMT-31-x';
const status = (store) => readTicketStatus(store, T).status;
const started = (store) => readJournal(store).events.filter((e) => e.type === 'attempt_started').map(({ attempt, cause, kept_as: kept }) => [attempt, cause, kept ?? null]);

// PMT-31 in progress with its plan approved by you, its branch, and a build that ended `outcome`.
async function built({ outcome = 'blocked', approved = true, ...record } = {}) {
  const f = await approvedTicket();
  const store = openStore(f.io);
  writeTicketStatus(store, { ticket: T, state: 'in-progress' }, { expectSeq: status(store).seq });
  writeFileSync(planPath(store, T), PLAN_TEXT);
  if (approved) {
    const r = await tty(['approve', T, '--plan'], f.io, ['a', T]);
    assert.equal(r.code, EXIT.OK, r.err + r.out.slice(-600));
  }
  f.git('branch', BRANCH);
  const keep = (o = {}) => keepBuild(store, T, { branch: BRANCH, head: f.git('rev-parse', 'HEAD'), commit: f.git('rev-parse', 'HEAD'), outcome, why: 'w', at: new Date().toISOString(), plan_sha256: contentHash(Buffer.from(PLAN_TEXT)), ...record, ...o });
  keep();
  const next = () => {
    const trust = snapshot(f.io);
    return nextStep({ store, ticket: T, trust, config: trustedConfig(trust), keys: branchKeys(store.checkout, store.branch, store.gitEnv) });
  };
  return { f, store, keep, next };
}

for (const outcome of ['blocked', 'agent-failed']) test(`58j-S3: a retry of a build that ended ${outcome} builds again on a clean branch; its old record counts no more`, async () => {
  const { f, store, next } = await built({ outcome });
  parkTicket(store, T, { reason: 'needs-you', why: `build-${outcome}: build of ${T}: ${outcome}` });
  assert.equal(sessionRetry(store, T, { env: f.env }).to, 'in-progress');
  assert.equal(attemptOf(store, T), 2);
  assert.deepEqual(next(), { step: 'build' });
  assert.deepEqual(started(store), [[2, 'retry', `${BRANCH}-attempt-1`]]);
  assert.ok(f.git('rev-parse', '--verify', '-q', `refs/heads/${BRANCH}-attempt-1`), 'the old branch is kept');
  assert.equal(f.git('branch', '--list', BRANCH), '');
  assert.ok(existsSync(join(store.dir, 'tickets', T, 'build.attempt-1.json')));
  assert.match(showText(showData({ cwd: f.root, env: f.env, ticket: T })), /attempt 2: you retried it with nothing to go on from; the work before it is kept here as feature\/PMT-31-x-attempt-1/);
});

test('58j-S3: failing tests, a step cut short and a dispute go on in the same attempt', async () => {
  for (const [outcome, reason] of [['checks-failed', 'cap'], ['usage-limit', 'needs-you'], ['handed-over', 'disputed']]) {
    const { f, store } = await built({ outcome });
    parkTicket(store, T, { reason, resume: 'build', why: 'w' });
    sessionRetry(store, T, { env: f.env });
    assert.equal(attemptOf(store, T), 1, outcome);
  }
});

test('58j-S3: after a crash right behind the move, the old result is already an old attempt\'s, and the next step clears it', async () => {
  const { f, store, next } = await built();
  // What startAttempt writes in its one step, without what follows.
  writeTicketStatus(store, { ticket: T, state: 'in-progress', attempt: 2 }, { expectSeq: status(store).seq });
  assert.equal(readBuild(store, T), null);
  assert.deepEqual(next(), { step: 'build' });
  assert.equal(clearOldWork(store, T), true);
  assert.equal(clearOldWork(store, T), true, 'again: nothing left to do');
  assert.ok(f.git('rev-parse', '--verify', '-q', `refs/heads/${BRANCH}-attempt-1`));
});

test('58j-S3: a result that comes back after your rejection is of the old attempt', async () => {
  const { f, store, keep } = await built({ outcome: 'usage-limit' });
  const launched = readBuild(store, T);
  assert.equal((await tty(['approve', T, '--plan'], f.io, ['r', 'use the other table', T])).code, EXIT.OK);
  assert.deepEqual([status(store).state, attemptOf(store, T)], ['ready-for-dev', 2]);
  assert.deepEqual(started(store).map(([n, cause]) => [n, cause]), [[2, 'rejected']]);
  // The launch that was running hands over now.
  keep({ ...launched, outcome: 'handed-over' });
  assert.equal(readBuild(store, T), null);
});

test('58j: after a reject and a new plan both plans are there, the first with your decision and note', async () => {
  const { f, store } = await built();
  assert.equal((await tty(['approve', T, '--plan'], f.io, ['r', 'use the other table', T])).code, EXIT.OK);
  const second = PLAN_TEXT.replace('**Problem:**', '**Problem (round 2):**');
  writeFileSync(planPath(store, T), second);
  const dir = join(store.dir, 'tickets', T);
  assert.equal(readFileSync(join(dir, 'plan-r1.md'), 'utf8'), PLAN_TEXT);
  const { decision, by, note } = JSON.parse(readFileSync(join(dir, 'plan-r1.json'), 'utf8'));
  assert.deepEqual([decision, by, note], ['rejected', 'you', 'use the other table']);
  assert.equal(readPlan(store, T), second);
});

test('58j-S3 (F306): a new attempt starts its fix rounds again; its launches stay counted', async () => {
  const { store } = await built();
  for (let i = 0; i < 2; i++) assert.equal(beforeLaunch(store, T, { round: true }).go, true);
  assert.equal(beforeLaunch(store, T, { round: true }).go, false, 'the rounds are used');
  startAttempt(store, { cause: 'same-problem', status: { ticket: T, state: 'in-progress' } });
  const loop = readLoop(store, T);
  assert.deepEqual([loop.rounds_used, loop.granted, loop.parked, loop.launches], [0, 0, null, 2]);
  assert.equal(beforeLaunch(store, T, { round: true }).go, true);
});

test('58j-S3: a green hand-over found with the ticket still in progress is applied once', async () => {
  const { next } = await built({ outcome: 'handed-over', handover: { status: 'done' } });
  assert.deepEqual(next(), { step: 'hand-over' });
  const red = await built({ outcome: 'handed-over', handover: { status: 'done' }, rebased: { conflict: true } });
  assert.notEqual(red.next().step, 'hand-over', 'never a branch with a conflict to resolve');
});
