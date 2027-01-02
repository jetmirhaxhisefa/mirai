import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { keepBuild } from '../../src/agent/build.js';
import { approvalPath, planPath } from '../../src/agent/plan.js';
import { disputesPath } from '../../src/agent/review.js';
import { reviewNotes } from '../../src/agent/review-notes.js';
import { qaPath } from '../../src/agent/qa-records.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { parkTicket } from '../../src/loop/park.js';
import { driveTicket, STEPS } from '../../src/run/drive.js';
import { newPlanCause } from '../../src/run/new-plan.js';
import { contentHash } from '../../src/sign/sign.js';
import { TICKET } from '../../src/status/machines.js';
import { move } from '../../src/status/move.js';
import { newPlansOf } from '../../src/store/attempt.js';
import { openStore } from '../../src/store/home.js';
import { readJournal } from '../../src/store/journal.js';
import { readTicketStatus, writeTicketStatus } from '../../src/store/tickets.js';
import { approvedTicket, PLAN_TEXT, tty } from '../proofs/fixture.js';

// Unit 58j (T4): a plan that turns out wrong is written again by MIRAI, twice at most per ticket, with
// the reason for the planner; every other stop, and the third time, is yours. Through the real run
// with stand-in steps: no agent is launched.

const T = 'PMT-31';
const MACHINE = { recheck: async () => ({ ok: true, line: 'ok' }), power: () => ({ source: 'ac', percent: 100 }), wake: () => null };
const PLAN = PLAN_TEXT.replace('tdd: first', 'tdd: auto');
function plan({ cwd, env, ticket }) {
  const store = openStore({ cwd, env });
  mkdirSync(dirname(planPath(store, ticket)), { recursive: true, mode: 0o700 });
  writeFileSync(planPath(store, ticket), PLAN, { mode: 0o600 });
  rmSync(approvalPath(store, ticket), { force: true });
  const current = readTicketStatus(store, ticket).status;
  if (current.state === 'ready-for-dev') {
    move(TICKET, 'ready-for-dev', 'in-progress', { by: 'script', item: ticket });
    writeTicketStatus(store, { ticket, state: 'in-progress' }, { expectSeq: current.seq });
  }
  return { ticket, outcome: 'waiting', path: planPath(store, ticket), gate: { why: [] } };
}
// One run in which every build ends as `end` says ({ outcome, … } or a function of the store).
async function drive(f, end) {
  let builds = 0;
  const r = await driveTicket({
    cwd: f.root, env: f.env, ticket: T, caffeinate: () => ({ stop() {}, note: null }), preflight: null, sleep: async () => {}, ...MACHINE,
    steps: {
      ...STEPS, probeUsage: async () => ({ outcome: 'ok' }), recordBaseline: async () => ({ baseline: { complete: true }, reused: true }), writeRunReport: null, runPlan: async (o) => plan(o),
      runBuild: async ({ cwd, env, ticket }) => {
        builds++;
        const store = openStore({ cwd, env });
        const e = typeof end === 'function' ? end(store) : end;
        if (e.outcome !== 'parked') keepBuild(store, ticket, { branch: `feature/${ticket}-team`, head: null, commit: null, plan_sha256: contentHash(readFileSync(planPath(store, ticket))), at: new Date().toISOString(), ...e });
        return { ticket, ...e };
      },
    },
  });
  return { r, builds };
}
const approve = async (f) => assert.equal((await tty(['approve', T, '--plan'], f.io, ['a', T])).code, EXIT.OK);
async function planned() {
  const f = await approvedTicket();
  plan({ cwd: f.root, env: f.env, ticket: T });
  await approve(f);
  return { ...f, store: openStore(f.io) };
}
const attempts = (f) => readJournal(f.store).events.filter((e) => e.type === 'attempt_started').map((e) => e.cause);
const status = (f) => readTicketStatus(f.store, T).status;

test('58j-T4: a build blocked by its plan is planned again, twice, each through its gate with the reason for the planner; the third time it is yours', async () => {
  const f = await planned();
  const blocked = { outcome: 'blocked', why: 'the plan names a service that is not in the code' };
  for (const n of [1, 2]) {
    const { r, builds } = await drive(f, blocked);
    assert.equal(builds, 1);
    assert.equal(r.stop.kind, 'gate-plan', 'the new plan waits as any plan does');
    assert.ok(r.notes.some((x) => x.includes(`MIRAI plans it again (blocked-by-plan; ${n} of 2)`)), r.notes.join('\n'));
    assert.equal(newPlansOf(f.store, T), n);
    await approve(f);
  }
  const notes = reviewNotes(readJournal(f.store).events, T).map((x) => x.text);
  assert.equal(notes.filter((x) => x.includes(blocked.why)).length, 2, 'the planner reads why, each time');
  assert.ok(existsSync(join(f.store.dir, 'tickets', T, 'plan-r1.md')), 'the plan before is kept');
  const { r } = await drive(f, blocked);
  assert.equal(r.stop.code, 'build-blocked');
  assert.deepEqual(attempts(f), ['blocked-by-plan', 'blocked-by-plan']);
});

test('58j-T4 (605): an older test that has to change is a new plan; a skipped test, a protected change or a changed baseline is not', async () => {
  const f = await planned();
  const { r } = await drive(f, { outcome: 'needs-you', cause: 'old-test', why: 'tests/a.test.js: an existing test changed' });
  assert.equal(r.stop.kind, 'gate-plan');
  assert.deepEqual(attempts(f), ['old-test-changes']);
  const g = await planned();
  const { r: r2 } = await drive(g, { outcome: 'needs-you', why: 'a new line skips or focuses a test' });
  assert.equal(r2.stop.code, 'build-needs-you');
  assert.deepEqual(attempts(g), []);
});

const parkAs = (reason, before = () => {}) => (store) => {
  before(store);
  parkTicket(store, T, { reason, why: `why: ${reason}` });
  return { outcome: 'parked', park_reason: reason, why: `why: ${reason}` };
};
const write = (file, value) => {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, JSON.stringify(value), { mode: 0o600 });
};
const dispute = (because, basis = { kind: 'ac', ref: 'AC-PMT-31.1' }) => (store) => write(disputesPath(store, T), { review: 1, disputes: [{ id: 'F1', fingerprint: 'a'.repeat(64), reason: 'no role holds the permission', ...(because ? { because } : {}), finding: { id: 'F1', basis } }], ruled: {} });
const qa = (...causes) => (store) => write(qaPath(store, T, 1), { schema: 1, n: 1, outcome: 'inconclusive', verdict: { acs: causes.map((cause, i) => ({ ac: `AC-PMT-31.${i + 1}`, result: 'inconclusive', cause })) } });

for (const [name, end, cause] of [
  ['the fix rounds are used up', parkAs('cap'), 'rounds-used'],
  ['the fix rounds don\'t get closer', parkAs('no-progress'), 'rounds-used'],
  ['the branch no longer rebases', parkAs('rebase-conflict'), 'no-rebase'],
  ['612: a true finding the plan has no room for', parkAs('disputed', dispute('not-in-plan')), 'missing-in-plan'],
  ['F382: one the judge says stands beside one the plan has no room for', parkAs('disputed', (store) => {
    const one = (id, because) => ({ id, fingerprint: 'a'.repeat(64), reason: 'x', because, finding: { id, basis: { kind: 'ac', ref: 'AC-PMT-31.1' } } });
    write(disputesPath(store, T), { review: 1, disputes: [one('F1', 'not-in-plan'), one('F2', 'finding-wrong')], ruled: {}, judgement: { F2: { ruling: 'stands', why: 'x' } } });
  }), 'missing-in-plan'],
  ['QA can\'t reach the data', parkAs('qa-blocked', qa('unreachable-data', 'unreachable-data')), 'qa-unreachable'],
]) test(`58j-T4: ${name}: a new plan (${cause}), no park left`, async () => {
  const f = await planned();
  const { r } = await drive(f, end);
  assert.equal(r.stop.kind, 'gate-plan', JSON.stringify(r.stop));
  assert.deepEqual(attempts(f), [cause]);
  assert.equal(status(f).state, 'in-progress');
});

for (const [name, end] of [
  ['the finding is wrong', parkAs('disputed', dispute('finding-wrong'))],
  ['a dispute with no reason kind (an older record)', parkAs('disputed', dispute(null))],
  ['not in the plan, but the finding rests on nothing approved', parkAs('disputed', dispute('not-in-plan', { kind: 'repro', ref: 'x' }))],
  ['a criterion is unclear beside one QA can\'t reach', parkAs('qa-blocked', qa('unreachable-data', 'unclear-ac'))],
  ['a file its role may not change', parkAs('scope')],
  ['a plan that failed its check twice', parkAs('bad-plan')],
  ['the same problem after both new plans', parkAs('repeat')],
]) test(`58j-T4: ${name}: yours`, async () => {
  const f = await planned();
  const { r } = await drive(f, end);
  assert.equal(r.stop.kind, 'parked');
  assert.deepEqual(attempts(f), []);
  assert.equal(status(f).state, 'blocked');
});

test('58j-T4: a park or a needs-ticket stop that no step of this run made is never a new plan', async () => {
  const f = await planned();
  parkTicket(f.store, T, { reason: 'cap', why: 'x' });
  assert.equal(newPlanCause(f.store, T, { kind: 'parked', code: 'cap' }), null, 'you may be deciding it');
  assert.equal(newPlanCause(f.store, T, { kind: 'needs-you', step: 'build', code: 'build-blocked', needs_ticket: 'PMT-32' }), null);
});
