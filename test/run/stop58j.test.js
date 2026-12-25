import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { EXIT } from '../../src/cli/exit-codes.js';
import { main } from '../../src/cli/main.js';
import { checkCommand, COMMANDS } from '../../src/mcp/tools/commands.js';
import { askWaitingRun, listenForAsks } from '../../src/run/step-aside.js';
import { acquireRunLock } from '../../src/store/global.js';
import { readRunLog } from '../../src/store/run-log.js';
import { readRunState, requestStepAside, requestStop, resumeRun, startRun, takeStop, writeRunState } from '../../src/store/run.js';
import { newPlansOf } from '../../src/store/attempt.js';
import { readTicketStatus } from '../../src/store/tickets.js';
import { parkTicket } from '../../src/loop/park.js';
import { approveAll, bkt60, runBkt60 } from '../helpers/bkt60.js';

// Unit 58j (T5, F280): a run can be stopped with a command, from the terminal and the session; and a
// paused run steps aside for a new one, as a waiting one does.

const KEYS = ['BKT-61', 'BKT-62'];
async function stop(f, { now = false, kill } = {}) {
  let out = '';
  const io = { ...f.io, stdin: { isTTY: false }, stdout: { isTTY: false, write: (s) => (out += s) }, stderr: { write: (s) => (out += s) }, ...(kill ? { kill } : {}) };
  const code = await main(['stop', ...(now ? ['--now'] : [])], io);
  return { code, out };
}
const linesOf = (f, r, event) => readRunLog(f.store, r.runId).lines.filter((l) => l.event === event);

test('58j-T5: mirai stop while a step works: the step ends, the next one does not start, and the run can be resumed', { timeout: 120_000 }, async () => {
  const f = await bkt60({ keys: KEYS });
  let asked = null;
  const { r, seen } = await runBkt60(f, { you: approveAll, onBuild: () => { asked ??= stop(f); } });
  const { code, out } = await asked;
  assert.equal(code, EXIT.OK, out);
  assert.match(out, new RegExp(`asked: run ${r.runId} stops after the step it is at`));
  assert.deepEqual(seen.build, ['BKT-61'], 'the build that was going ended; nothing after it');
  assert.equal(r.stop.kind, 'interrupted');
  assert.match(r.stop.next, /mirai resume/);
  assert.equal(readRunState(f.store).state, 'stopped');
  assert.equal(linesOf(f, r, 'run_stop_asked')[0].now, false);
  assert.equal(existsSync(join(f.store.dir, 'run-stop.json')), false, 'taken once: the resumed run goes on');
});

for (const [name, opts, when] of [
  ['waits for you', { forced: {}, keys: ['BKT-61'], state: 'waiting' }, /stops within 30 seconds/],
  ['is paused', { forced: { 'BKT-61': 'host-transient' }, keys: KEYS, state: 'paused' }, /stops within 30 seconds/],
]) {
  test(`58j-T5: mirai stop while the run ${name}: it ends at its next look`, { timeout: 120_000 }, async () => {
    const f = await bkt60({ keys: opts.keys });
    let asked = null;
    const { r } = await runBkt60(f, { forced: opts.forced, extra: { causes: { network: async () => false } }, you: ({ state }) => { if (state === opts.state) asked ??= stop(f); } });
    assert.match((await asked).out, when);
    assert.equal(r.stop.kind, 'interrupted', JSON.stringify(r.stop));
  });
}

test('58j-T5: a paused run steps aside for a new run, its queue kept', { timeout: 120_000 }, async () => {
  const f = await bkt60({ keys: KEYS });
  const { r } = await runBkt60(f, { forced: { 'BKT-61': 'host-transient' }, extra: { causes: { network: async () => false } }, you: ({ state }) => { if (state === 'paused') requestStepAside(f.store, 'r-20261224-210000-abcd'); } });
  assert.equal(r.stopReason, 'waiting');
  assert.match(r.stop.why, /set aside by run r-20261224-210000-abcd; the queue is kept/);
  assert.equal(r.stop.next, 'mirai run BKT-60');
  assert.deepEqual(linesOf(f, r, 'run_set_aside').map((l) => l.set_aside_by), ['r-20261224-210000-abcd']);
});

test('58j-T5: --now also signals the run\'s process; with no run going, stop says so and changes nothing', { timeout: 120_000 }, async () => {
  const f = await bkt60({ keys: KEYS });
  const none = await stop(f, { now: true, kill: () => assert.fail('nothing to signal') });
  assert.equal(none.code, EXIT.BLOCKED);
  assert.match(none.out, /no run is going here/);
  const sent = [];
  let asked = null;
  const { r } = await runBkt60(f, { you: approveAll, onBuild: () => { asked ??= stop(f, { now: true, kill: (...a) => sent.push(a) }); } });
  assert.match((await asked).out, /stops now, with the agent that is working/);
  assert.deepEqual(sent, [[process.pid, 'SIGINT']]);
  assert.equal(linesOf(f, r, 'run_stop_asked')[0].now, true);
});

// 58j-S1 (seed 5530): the run died before it read your stop; your resume came later and ended at once.
test('58j-T5: a stop asked for before the run died never ends your later resume', { timeout: 120_000 }, async () => {
  const f = await bkt60({ keys: KEYS });
  const { r } = await runBkt60(f, { you: approveAll, onBuild: () => { stop(f); } });
  assert.equal(r.stop.kind, 'interrupted');
  requestStop(f.store, r.runId);
  assert.equal(readRunState(f.store).run_id, r.runId);
  const on = await runBkt60(f, { you: approveAll, extra: { resume: { runId: r.runId, move: (store) => resumeRun(store, { runId: r.runId, via: 'terminal', signer: f.signer }) }, idleWait: false } });
  assert.notEqual(on.r.stop?.kind, 'interrupted');
  assert.ok(on.seen.build.length > 0, 'it went on');
});

// 58j-T4 (seed 10532): the park was written, the run died before the new plan that answers it.
test('58j-T4: a park the crash cut off from its new plan gets it at the resume; a park that is yours stays', { timeout: 240_000 }, async () => {
  for (const reason of ['no-progress', 'scope']) {
    const f = await bkt60({ keys: KEYS });
    const { r } = await runBkt60(f, { you: approveAll, onBuild: () => { stop(f); } });
    const t = KEYS.find((k) => readTicketStatus(f.store, k).status.state === 'in-progress');
    parkTicket(f.store, t, { reason, why: 'x' });
    const on = await runBkt60(f, { you: approveAll, extra: { resume: { runId: r.runId, move: (store) => resumeRun(store, { runId: r.runId, via: 'terminal', signer: f.signer }) }, idleWait: false } });
    assert.equal(newPlansOf(f.store, t), reason === 'scope' ? 0 : 1);
    assert.equal(on.r.notes.some((n) => n.includes('right after its park')), reason !== 'scope');
  }
});

// 58j-S1 (seed 20241): 45 seconds spent asking a dead run to step aside.
test('58j-T5: a new run asks a waiting run to step aside, never one that died while it waited', async () => {
  const f = await bkt60({ keys: ['BKT-61'] });
  startRun(f.store, { runId: 'r-20261224-100000-aaaa', preset: 'supervised' });
  writeRunState(f.store, 'waiting', {});
  let naps = 0;
  const ask = (alive) => askWaitingRun(f.store, 'r-20261224-110000-bbbb', f.env, { sleep: async () => { naps += 1; }, holder: () => ({ repo_id: f.store.repoId, run_id: 'r-20261224-100000-aaaa', pid: 1, alive: naps < 3 && alive }) });
  assert.equal(await ask(false), false);
  assert.equal(naps, 0);
  assert.equal(await ask(true), false);
  assert.equal(naps, 3, 'it died while it was asked');
});

test('58j-T5: an old request for another run is dropped; a working run never steps aside; a launch\'s own signal is left alone', async () => {
  const f = await bkt60({ keys: ['BKT-61'] });
  requestStop(f.store, 'r-20261224-100000-aaaa');
  assert.equal(takeStop(f.store, 'r-20261224-110000-bbbb'), false);
  assert.equal(existsSync(join(f.store.dir, 'run-stop.json')), false);
  const launch = new AbortController();
  const asks = listenForAsks({ store: f.store, runId: 'r-20261224-110000-bbbb', signal: launch.signal, sleep: async () => {} });
  requestStepAside(f.store, 'r-20261224-120000-cccc');
  assert.equal(asks.stopAsked(), false, 'no run state here: not idle');
  requestStop(f.store, 'r-20261224-110000-bbbb');
  await asks.sleep(1);
  assert.deepEqual([asks.signal.aborted, launch.signal.aborted], [true, false]);
});

test('58j: mirai stop while a start records its baseline: the start ends, and no run is named', async () => {
  const f = await bkt60({ keys: ['BKT-61'] });
  const lock = acquireRunLock(f.store, 'r-20261225-010203-abcd', f.env, { starting: true });
  const killed = [];
  try {
    const { code, out } = await stop(f, { kill: (...a) => killed.push(a) });
    assert.equal(code, EXIT.OK, out);
    assert.match(out, /the start that is recording its baseline ends now; nothing was started/);
  } finally {
    lock.release();
  }
  assert.deepEqual(killed, [[process.pid, 'SIGINT']]);
});

test('58j-T5: /mirai stop runs from the session, with no key', () => {
  assert.deepEqual(checkCommand({ command: 'stop', now: true }).args, { command: 'stop', now: true });
  assert.deepEqual(COMMANDS.stop.argv({ now: true }), ['stop', '--now']);
  assert.equal(COMMANDS.stop.quick, true);
});
