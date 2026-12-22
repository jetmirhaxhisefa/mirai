import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readPlan } from '../../src/agent/plan.js';
import { readRunLog } from '../../src/store/run-log.js';
import { readTicketStatus } from '../../src/store/tickets.js';
import { bkt60, dockerDown, KEYS, planWaits, runBkt60 } from '../helpers/bkt60.js';

// Unit 58i (58i-12): the shape test, no tokens, in CI. BKT-60's graph (19 tickets, 4 high risk,
// BKT-61 gating all) runs through the real queue (driveQueue, the real pick and the real store) with
// stub steps that still build each ticket's real inputs (planInputs from the integration commit).
// It covers what ended BKT-60's runs before 58i: the 61 wait, the 68 + 70 sitting, a forced pause
// with its automatic resume, a forced park while independent tickets land, and both unknown-stop
// branches. On main before 58i, the first refusal ends the whole run.

// The forced stops: a ticket-scoped refusal (BKT-72), an unknown stop whose probe finds another
// outcome (BKT-67), and the same unknown stop twice (BKT-69, then BKT-71).
const FORCED = Object.freeze({ 'BKT-72': 'inputs-too-large', 'BKT-67': 'mystery-one', 'BKT-69': 'mystery-two', 'BKT-71': 'mystery-two' });

test('58i-12: BKT-60\'s shape (19 tickets, 4 high risk, BKT-61 gating all) through the real queue with stub steps: the 61 wait, the 68+70 sitting, a pause and auto-resume, a park while independent tickets land, both unknown branches', { timeout: 300_000 }, async () => {
  const f = await bkt60();
  const store = f.store;
  // You, at the terminal, while the run waits: BKT-61's plan first; then the two plans of the sitting.
  const you = ({ state, marks, approve }) => {
    if (state !== 'waiting') return;
    if (planWaits(store, 'BKT-61', marks)) approve('BKT-61');
    else if (planWaits(store, 'BKT-68', marks) && planWaits(store, 'BKT-70', marks)) {
      approve('BKT-68');
      approve('BKT-70');
    }
  };
  // The forced pause: Docker is down at the fourth ticket's preflight, and stays down for the
  // breaker's second check; at the pause's first check it is back.
  let preflights = 0;
  let rechecks = 0;
  const { r, seen, events, notified, marks } = await runBkt60(f, {
    forced: FORCED, you,
    preflight: async () => {
      preflights += 1;
      if (preflights === 4) throw dockerDown();
    },
    recheck: async () => (++rechecks <= 1 ? { ok: false, fault: { code: 'docker-down', why: 'Docker Desktop isn\'t running' } } : { ok: true, line: 'Docker answers' }),
  });
  const lines = readRunLog(store, r.runId).lines;
  const ev = (name) => lines.filter((l) => l.event === name);
  const state = (t) => readTicketStatus(store, t)?.status ?? null;

  // The 61 wait: the run stayed alive, and went on within 30 s of your approval, with no command.
  assert.ok(marks['BKT-61'], 'BKT-61\'s plan waited while the run was waiting');
  const woke61 = ev('queue_woke').find((l) => l.ticket === 'BKT-61');
  assert.ok(woke61, JSON.stringify(ev('queue_woke')));
  assert.equal(woke61.woke_by, 'approval');
  assert.ok(ev('queue_waiting').length >= 2, 'it waited for 61, and for the sitting');

  // Landed: BKT-61 and everything that doesn't wait on a park or an unknown stop.
  const landed = KEYS.filter((t) => seen.build.includes(t));
  assert.deepEqual(landed, ['BKT-61', 'BKT-62', 'BKT-63', 'BKT-64', 'BKT-65', 'BKT-66', 'BKT-68', 'BKT-70', 'BKT-76', 'BKT-79']);

  // The forced park: BKT-72 parks with its own code; its chain waits, untouched; 76 and 79 landed.
  assert.equal(state('BKT-72').state, 'blocked');
  assert.equal(state('BKT-72').park_reason, 'refused');
  for (const t of ['BKT-73', 'BKT-74', 'BKT-75', 'BKT-77', 'BKT-78']) {
    assert.equal(state(t).state, 'ready-for-dev', `${t} waits on BKT-72`);
    assert.ok(!seen.plan.includes(t), `${t} never started`);
  }
  const park72 = ev('queue_park').find((l) => l.ticket === 'BKT-72');
  assert.deepEqual([park72.reason, park72.code, park72.scope, park72.known], ['refused', 'inputs-too-large', 'ticket', 'known']);

  // The pause and its automatic resume: nothing parked for it, the same ticket went on.
  // (The second unknown hit, below, pauses the run too: its line has scope unknown.)
  const paused = ev('run_paused').filter((l) => l.scope === 'run');
  assert.equal(paused.length, 1, JSON.stringify(paused));
  assert.deepEqual(ev('run_paused').filter((l) => l.scope === 'unknown').map((l) => [l.code, l.resumes]), [['mystery-two', 'manual']]);
  assert.deepEqual([paused[0].code, paused[0].scope, paused[0].resumes], ['docker-down', 'run', 'auto']);
  const resumed = ev('run_resumed');
  assert.equal(resumed.length, 1);
  assert.equal(resumed[0].who, 'mirai');
  assert.ok(!ev('queue_park').some((l) => l.code === 'docker-down'), 'a machine problem never parks a ticket');
  assert.ok(notified.some((e) => e.event === 'paused'), 'the pause was notified');

  // The 68 + 70 sitting: both plans in one block, one command.
  const sitting = events.find((e) => e.type === 'sitting');
  assert.ok(sitting, 'a sitting block was shown');
  assert.deepEqual(sitting.plans.map((p) => p.ticket).sort(), ['BKT-68', 'BKT-70']);
  assert.equal((sitting.line.match(/mirai inbox/g) ?? []).length, 1, sitting.line);
  assert.ok(ev('queue_waiting').some((l) => l.plans === 2));

  // Unknown, other: BKT-67 parked (unknown, its code kept); the next ticket tried ended otherwise.
  assert.equal(state('BKT-67').park_reason, 'unknown');
  const probes = ev('unknown_probe');
  assert.ok(probes.some((l) => l.parked === 'BKT-67' && l.result === 'other'), JSON.stringify(probes));
  // Unknown, same: BKT-69 parked; BKT-71 hit the same code, kept its state, and the run paused for you.
  assert.equal(state('BKT-69').park_reason, 'unknown');
  assert.ok(probes.some((l) => l.parked === 'BKT-69' && l.tried === 'BKT-71' && l.result === 'same'), JSON.stringify(probes));
  assert.equal(state('BKT-71').state, 'ready-for-dev', 'the second hit keeps its state');
  assert.equal(r.outcome, 'stopped');
  assert.equal(r.stopReason, 'paused-out');
  const fin = ev('run_finished').at(-1);
  assert.deepEqual([fin.stop_reason, fin.stop_code, fin.stop_scope], ['paused-out', 'mystery-two', 'unknown']);
  assert.ok(notified.some((e) => e.event === 'parked' && e.ticket === 'BKT-72'), 'the park was notified');
});
