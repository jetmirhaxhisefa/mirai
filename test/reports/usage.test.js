import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { recordReadings } from '../../src/loop/ledger.js';
import { appendUsage } from '../../src/store/global.js';
import { costliestSteps, ticketUsage, usageByTicket, usageWords } from '../../src/metrics/usage.js';
import { inWindow, weekLines, weekNumbers, weekWindow } from '../../src/metrics/week.js';
import { hostWords } from '../../src/ship/words.js';
import { tempDir } from '../tests/run-fixture.js';
import { miraiHome } from '../../src/store/mirai-home.js';

// Unit 56 (56-13, M4; 56-42, "the week"; 56-10's value line). A temporary HOME holds the usage
// ledger and the readings; nothing of yours is read.

const home = () => {
  const h = tempDir('u56-usage');
  mkdirSync(dirname(miraiHome({ HOME: h })), { recursive: true });
  return { HOME: h };
};
const launch = (seq, item, step, extra = {}) => ({ run: 'r-20261210-100000-aaaa', seq, event: 'agent_run', item, step, ts: '2026-12-10T10:00:00.000Z', turns: 10, tokens_in: 100, tokens_out: 20, tokens_cached: 1000, minutes: 2.5, limit_share: 1.2, limit_share_source: 'measured', ...extra });

test('56-13: three tickets, one with an unknown share: the sums, the steps, and its words', () => {
  const lines = [
    launch(1, 'PMT-1', 'plan', { limit_share: 0.5 }),
    launch(2, 'PMT-1', 'build', { limit_share: 1.5, turns: 114 }),
    launch(3, 'PMT-1', 'review'),
    launch(4, 'PMT-2', 'build'),
    launch(5, 'PMT-3', 'build'),
    launch(6, 'PMT-3', 'review', { limit_share: undefined, limit_share_source: 'unknown' }),
    { run: 'r-20261210-100000-aaaa', seq: 7, event: 'run_finished', item: 'run' },
  ];
  const a = ticketUsage(lines, 'PMT-1');
  assert.deepEqual({ ...a, steps: undefined }, { ticket: 'PMT-1', launches: 3, turns: 134, tokens: 3360, minutes: 7.5, limit_share: 3.2, incomplete: false, unknown_launches: 0, steps: undefined });
  assert.deepEqual(a.steps.map((s) => [s.step, s.turns, s.limit_share]), [['plan', 10, 0.5], ['build', 114, 1.5], ['review', 10, 1.2]]);
  const c = ticketUsage(lines, 'PMT-3');
  assert.equal(c.incomplete, true);
  assert.equal(c.unknown_launches, 1);
  assert.equal(usageWords(c), 'at least 1.2% of the week (incomplete: 1 launch unmeasured)');
  assert.equal(usageWords(a), '3.2% of the week');
  assert.deepEqual([...usageByTicket(lines).keys()], ['PMT-1', 'PMT-2', 'PMT-3']);
  // 56-24: the costliest steps by tokens (ties by turns): the 114-turn build first.
  assert.deepEqual(costliestSteps([...usageByTicket(lines).values()]).map((s) => [s.ticket, s.step]), [['PMT-1', 'build'], ['PMT-1', 'plan'], ['PMT-1', 'review']]);
});

test('56-42: a ledger reading with resets_at gives that window; none gives the last 168 hours', () => {
  const env = home();
  const now = new Date('2026-12-11T14:00:00.000Z');
  assert.deepEqual(weekWindow({ env, now }), { from: '2026-12-04T14:00:00.000Z', to: '2026-12-11T14:00:00.000Z', source: '168h' });
  // The weekly window resets on 2026-12-13 at 09:00 UTC: it began 7 × 24 hours before.
  const resets = Date.parse('2026-12-13T09:00:00.000Z') / 1000;
  recordReadings(env, [{ window: 'seven_day', utilization: 0.31, resets_at: resets, status: 'allowed' }], { repoId: 'app-0123456789ab', runId: 'r-20261211-130000-aaaa', now: () => new Date('2026-12-11T13:00:00.000Z') });
  assert.deepEqual(weekWindow({ env, now }), { from: '2026-12-06T09:00:00.000Z', to: '2026-12-11T14:00:00.000Z', source: 'ledger', resets_at: '2026-12-13T09:00:00.000Z' });
  // At 03:00 the same day: the same window (no time of day decides).
  assert.equal(weekWindow({ env, now: new Date('2026-12-11T03:00:00.000Z') }).source, '168h', 'the reading came later than 03:00, so it isn\'t read yet');
  assert.equal(weekWindow({ env, now: new Date('2026-12-12T03:00:00.000Z') }).from, '2026-12-06T09:00:00.000Z');
  // Past its reset, the window moves on by whole weeks, never to a calendar week.
  assert.deepEqual(weekWindow({ env, now: new Date('2026-12-14T10:00:00.000Z') }).from, '2026-12-13T09:00:00.000Z');
  assert.equal(inWindow('2026-12-07T00:00:00.000Z', weekWindow({ env, now })), true);
  assert.equal(inWindow('2026-12-05T00:00:00.000Z', weekWindow({ env, now })), false);
});

test('56-13, 56-10, 56-11: the week\'s numbers from a seeded ledger, and the two header lines', () => {
  const env = home();
  const now = new Date('2026-12-11T14:00:00.000Z');
  const resets = Date.parse('2026-12-13T09:00:00.000Z') / 1000;
  recordReadings(env, [{ window: 'seven_day', utilization: 0.31, resets_at: resets, status: 'allowed' }], { repoId: 'app-0123456789ab', runId: 'r-20261211-130000-aaaa', now: () => new Date('2026-12-11T13:00:00.000Z') });
  // MIRAI's share this week: 18% (one line before the window began doesn't count).
  appendUsage(env, { repoId: 'app-0123456789ab', runId: 'r-20261201-100000-aaaa', plan: 'max-20x', limitShare: 9, kind: 'run', uptoSeq: 1, now: () => new Date('2026-12-01T10:00:00.000Z') });
  appendUsage(env, { repoId: 'app-0123456789ab', runId: 'r-20261210-100000-aaaa', plan: 'max-20x', limitShare: 18, kind: 'run', uptoSeq: 5, now: () => new Date('2026-12-10T10:00:00.000Z') });
  const at = '2026-12-10T12:00:00.000Z';
  const events = [
    { seq: 10, ts: '2026-12-10T09:00:00.000Z', type: 'mr_opened', item: 'E-1', head: 'a'.repeat(40), target: 'feature/E-1' },
    { seq: 11, ts: at, type: 'review_time', ticket: 'E-1', active_seconds: 150, idle_seconds: 0 },
    { seq: 12, ts: at, type: 'review_time', ticket: 'T-1', active_seconds: 90, idle_seconds: 0 },
    { seq: 20, ts: '2026-12-10T12:30:00.000Z', type: 'mr_merged', ticket: 'T-1', target: 'integration', epic: 'E-1' },
    { seq: 21, ts: '2026-12-10T12:30:00.000Z', type: 'mr_merged', ticket: 'T-2', target: 'integration', epic: 'E-1' },
    { seq: 22, ts: '2026-12-10T12:30:00.000Z', type: 'mr_merged', ticket: 'T-3', target: 'integration', epic: 'E-1' },
    { seq: 23, ts: '2026-12-10T13:00:00.000Z', type: 'mr_merged', ticket: 'T-4', target: 'integration' },
    { seq: 24, ts: '2026-12-10T13:00:00.000Z', type: 'mr_merged', ticket: 'T-5', target: 'integration' },
    // Merged before the window: not this week's.
    { seq: 2, ts: '2026-12-01T13:00:00.000Z', type: 'mr_merged', ticket: 'T-0', target: 'integration' },
    { seq: 30, ts: at, type: 'status_written', ticket: 'T-4', state: 'blocked', park_reason: 'cap' },
  ];
  const rows = [
    { ticket: 'T-0', class: 'as-is' },
    { ticket: 'T-1', class: 'as-is', epic: 'E-1' }, { ticket: 'T-2', class: 'as-is', epic: 'E-1' }, { ticket: 'T-3', class: 'as-is', epic: 'E-1' },
    { ticket: 'T-4', class: 'edited' }, { ticket: 'T-5', class: 'handed-back' },
  ];
  const lines = [
    launch(3, 'T-4', 'build', { ts: at, limit_share: 2, round: 2 }),
    launch(4, 'T-5', 'build', { ts: at, limit_share: 1, round: 1 }),
    launch(5, 'T-1', 'build', { ts: at, limit_share: undefined, limit_share_source: 'unknown' }),
  ];
  const n = weekNumbers({ env, events, rows, runLines: lines, now, config: {} });
  assert.equal(n.window.source, 'ledger');
  assert.deepEqual([n.merged_mrs, n.merged_tickets], [3, 5]);
  assert.deepEqual(n.m1, { as_is: 3, edited: 1, handed_back: 1, closed: 0, unknown: 0, rate: 0.6 });
  assert.deepEqual(n.review, { timed: 1, untimed: 2, avg_seconds: 240, total_seconds: 240, upper_bound_avg_seconds: 12600 });
  assert.deepEqual(n.usage, { week_share: 18, per_merged_ticket: 1.5, incomplete: ['T-1'] });
  assert.deepEqual(n.loops, { avg_rounds: 1, rounds_cap: 2, replans: 0, parked_share: 0.33, parks_by_reason: [{ reason: 'cap', count: 1 }] });
  assert.deepEqual(weekLines(n, hostWords('gitlab')), [
    '3 MRs merged via MIRAI this week (5 tickets) · 3 of 5 without edits (60%) · 1 handed back',
    'your review: 4 min per MR (2 of 3 not timed) · usage: 18% of the week, 1.5% per merged ticket (1 incomplete)',
  ]);
});

test('56-4, 56-10: the value line\'s words; an empty week is never 0%', () => {
  const n = { merged_mrs: 6, merged_tickets: 9, m1: { as_is: 7, edited: 1, handed_back: 1, closed: 0, unknown: 0, rate: 7 / 9 }, review: { timed: 4, untimed: 2, avg_seconds: 240, total_seconds: 960, upper_bound_avg_seconds: null }, usage: { week_share: 18, per_merged_ticket: 2.1, incomplete: [] }, loops: {} };
  assert.deepEqual(weekLines(n, hostWords('gitlab')), ['6 MRs merged via MIRAI this week (9 tickets) · 7 of 9 without edits (78%) · 1 handed back', 'your review: 4 min per MR (2 of 6 not timed) · usage: 18% of the week, 2.1% per merged ticket']);
  assert.match(weekLines(n, hostWords('github'))[0], /^6 PRs merged via MIRAI/);
  const empty = { ...n, merged_mrs: 0, merged_tickets: 0, m1: { as_is: 0, edited: 0, handed_back: 0, closed: 0, unknown: 0, rate: null }, usage: { week_share: null, per_merged_ticket: null, incomplete: [] } };
  assert.deepEqual(weekLines(empty, hostWords(null)), ['no MR merged via MIRAI this week yet']);
  assert.ok(weekLines(empty, hostWords('github')).length <= 2);
  assert.doesNotMatch(weekLines(empty, hostWords('github')).join('\n'), /0%/);
});
