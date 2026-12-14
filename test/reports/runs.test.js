import { test } from 'node:test';
import assert from 'node:assert/strict';

import { assignToRuns, runOfLine, runsFrom } from '../../src/metrics/runs.js';

// Unit 56 (56-15, row 56 from 19c): journal lines carry no run id; a line written between a session
// run's session_started and session_ended for the same item belongs to that run. The store's one
// counter (seq, shared by the journal and the run logs) is the order: no clock is read.

const rl = (run, seq, event, item = 'run', extra = {}) => ({ run, seq, event, item, ts: `2026-12-10T10:00:${String(seq).padStart(2, '0')}.000Z`, ...extra });

test('56-15: two session runs and a queue run, journal lines interleaved: each line to its run', () => {
  const lines = [
    // A queue run over PMT-1 and PMT-2, from seq 1 to 30.
    rl('r-20261210-100000-aaaa', 1, 'run_started'),
    rl('r-20261210-100000-aaaa', 3, 'agent_run', 'PMT-1'),
    rl('r-20261210-100000-aaaa', 12, 'agent_run', 'PMT-2'),
    rl('r-20261210-100000-aaaa', 30, 'run_finished'),
    // Your session on the PRD of "checkout", seq 5 to 9.
    rl('r-20261210-100005-bbbb', 5, 'session_started', 'checkout', { skill: 'prd' }),
    rl('r-20261210-100005-bbbb', 9, 'session_ended', 'checkout'),
    // A session on PMT-2 while the queue runs, seq 14 to 20.
    rl('r-20261210-100014-cccc', 14, 'session_started', 'PMT-2', { skill: 'review' }),
    rl('r-20261210-100014-cccc', 20, 'session_ended', 'PMT-2'),
    // A session with no item, still open, from seq 40.
    rl('r-20261210-100040-dddd', 40, 'session_started', 'run', { skill: 'tickets' }),
  ];
  const runs = runsFrom(lines);
  assert.deepEqual(runs.map((r) => [r.run_id, r.kind, r.item, r.from_seq, r.to_seq]), [
    ['r-20261210-100000-aaaa', 'run', null, 1, 30],
    ['r-20261210-100005-bbbb', 'session', 'checkout', 5, 9],
    ['r-20261210-100014-cccc', 'session', 'PMT-2', 14, 20],
    ['r-20261210-100040-dddd', 'session', null, 40, null],
  ]);
  const events = [
    { seq: 2, type: 'status_written', ticket: 'PMT-1' }, // the queue run (it touches PMT-1)
    { seq: 6, type: 'decision_question', item: 'checkout' }, // the PRD session
    { seq: 7, type: 'pushed', ticket: 'PMT-1' }, // inside the PRD session's window, but PMT-1 is the queue's
    { seq: 10, type: 'decision_answer', item: 'checkout' }, // after the PRD session ended: no run
    { seq: 15, type: 'feedback', ticket: 'PMT-2' }, // the PMT-2 session, though the queue is open too
    { seq: 21, type: 'pushed', ticket: 'PMT-2' }, // the session ended: the queue run
    { seq: 25, type: 'note', item: 'PMT-9' }, // inside the queue's window, an item it never touched: no run
    { seq: 41, type: 'template_gap', item: 'checkout' }, // the open session with no item
    { seq: 42, type: 'note' }, // no item at all: the open session with no item
  ];
  const map = assignToRuns(events, runs);
  assert.deepEqual([...map], [
    [2, 'r-20261210-100000-aaaa'],
    [6, 'r-20261210-100005-bbbb'],
    [7, 'r-20261210-100000-aaaa'],
    [10, null],
    [15, 'r-20261210-100014-cccc'],
    [21, 'r-20261210-100000-aaaa'],
    [25, null],
    [41, 'r-20261210-100040-dddd'],
    [42, 'r-20261210-100040-dddd'],
  ]);
  assert.equal(runOfLine({ type: 'note' }, runs), null, 'a line without a seq belongs to no run');
});

test('56-15: the same lines shifted by twelve hours go to the same runs (no clock decides)', () => {
  const shift = (l) => ({ ...l, ts: new Date(Date.parse(l.ts) + 12 * 3600_000).toISOString() });
  const lines = [rl('r-20261210-030000-aaaa', 1, 'session_started', 'PMT-1', { skill: 'build' }), rl('r-20261210-030000-aaaa', 4, 'session_ended', 'PMT-1')];
  const events = [{ seq: 2, type: 'feedback', ticket: 'PMT-1', ts: '2026-12-10T03:00:02.000Z' }];
  assert.deepEqual([...assignToRuns(events, runsFrom(lines))], [...assignToRuns(events.map(shift), runsFrom(lines.map(shift)))]);
});
