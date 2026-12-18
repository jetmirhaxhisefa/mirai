import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { runPlan } from '../../src/agent/plan.js';
import { mintLaunchToken } from '../../src/agent/requests.js';
import { stoppedRunView } from '../../src/run/drive.js';
import { openStore } from '../../src/store/home.js';
import { newRunId, startRun, writeRunState } from '../../src/store/run.js';
import { approvedTicket, claudeWith, PLAN_TEXT, tty, watch } from '../proofs/fixture.js';
import { needsTest } from '../helpers/needs.js';

const launchTest = needsTest('macos', 'an agent launch: its scratch folder is macOS\'s /private/tmp (src/launch/strict.js; P01)');

// Unit 53 (F133): `mirai status` says what `mirai run` does with a stopped run, read only.

const stoppedRun = (store, ticket) => {
  const runId = newRunId(new Date());
  startRun(store, { runId, preset: 'supervised' });
  writeRunState(store, 'stopped', { ticket });
  return runId;
};
const runState = (store) => readFileSync(join(store.dir, 'state.json'));

test('53-4: a stopped run of a ticket with no status: the next run gives it up; status writes nothing', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  stoppedRun(store, 'PMT-99');
  const before = runState(store);
  const view = stoppedRunView(store, f.io);
  assert.equal(view.view, 'gives-up');
  const r = await tty(['status'], f.io);
  assert.match(r.out, /a stopped run of PMT-99 \(no such ticket\): the next mirai run gives it up/);
  assert.doesNotMatch(r.out, /blocks every other run/);
  assert.match(r.out, /Next ticket: PMT-31 \(ready\): mirai run PMT-31/, 'F132: a ready ticket says ready only');
  assert.deepEqual(runState(store), before, 'the run state file is unchanged');
});

test('53-4, 56c-11: a stopped run of a known ticket, not at a gate, still waits and names mirai run', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  stoppedRun(store, 'PMT-31');
  const r = await tty(['status'], f.io);
  assert.match(r.out, /Next ticket: PMT-31 \(its run stopped for you and still waits\): mirai run PMT-31/);
});

launchTest('53-4: a run waiting at the plan gate blocks nothing', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  const p = await runPlan({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchTokens: [mintLaunchToken(), mintLaunchToken()], launchOptions: watch(claudeWith([{ plan: PLAN_TEXT }])) });
  assert.equal(p.outcome, 'waiting');
  stoppedRun(store, 'PMT-31');
  const before = runState(store);
  const r = await tty(['status'], f.io);
  assert.match(r.out, /PMT-31 waits for your plan approval; it blocks nothing/);
  assert.deepEqual(runState(store), before);
});
