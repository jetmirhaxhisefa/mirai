import { test } from 'node:test';
import assert from 'node:assert/strict';

import { queueEndWords } from '../../src/run/queue-words.js';

// Unit 55 (55-42): the end words of a queue run: needs you (a line and its command each), ready,
// the rest, the stop reason and the effective preset, one Next: line.

const RUN = {
  runId: 'r-20261212-101500-abcd', outcome: 'finished', stopReason: 'nothing-ready', preset: 'autonomous', autoApproved: 2, notes: [],
  tickets: { 'SAMPLE-91': { state: 'finished', landed: true }, 'SAMPLE-95': { state: 'finished', mr: 'https://github.com/o/r/pull/9' }, 'SAMPLE-92': { state: 'stopped' }, 'SAMPLE-93': { state: 'stopped' }, 'SAMPLE-94': { state: 'stopped' } },
  waits: [
    { ticket: 'SAMPLE-92', kind: 'gate-plan', why: 'plan of SAMPLE-92: waiting: a high-risk ticket' },
    { ticket: 'SAMPLE-93', kind: 'parked', why: 'SAMPLE-93 is parked (disputed)' },
    { ticket: 'SAMPLE-94', kind: 'needs-you', condition: 'merge-method', why: 'abc123 host said no' },
  ],
  skipped: [{ ticket: 'SAMPLE-97', code: 'ticket-busy', why: 'SAMPLE-97 is in progress on another machine (feature/SAMPLE-97-x): skipped' }],
};

test('55-42: each part, in order, with this run\'s facts', () => {
  const t = queueEndWords(RUN, { setting: 'Settings > General > Pull Requests: allow merge commits' });
  const at = (s) => t.indexOf(s);
  assert.match(t, /run r-20261212-101500-abcd: ended: nothing ready; preset autonomous \(yours; the project allows it\); 2 plans approved automatically/);
  assert.match(t, /needs you:\n  SAMPLE-92 waits for your plan approval: a high-risk ticket\n    mirai approve SAMPLE-92 --plan/);
  assert.match(t, /SAMPLE-93 is parked: SAMPLE-93 is parked \(disputed\)\n    mirai show SAMPLE-93/);
  assert.match(t, /SAMPLE-94 waits for you: the host doesn't allow merge commits\n    mirai run SAMPLE-94/);
  assert.doesNotMatch(t, /abc123/, 'a land\'s why stays out');
  assert.match(t, /the host's setting: Settings > General/);
  assert.match(t, /landed in their epic branch: SAMPLE-91/);
  assert.match(t, /merge request open: SAMPLE-95 \(https:\/\/github.com\/o\/r\/pull\/9\)/);
  assert.match(t, /the rest:\n  SAMPLE-97 skipped: SAMPLE-97 is in progress on another machine/);
  assert.ok(at('needs you:') < at('ready:') && at('ready:') < at('the rest:') && at('the rest:') < at('Next:'));
  assert.match(t, /\nNext: mirai approve SAMPLE-92 --plan\n$/);
  assert.equal((t.match(/^Next:/gm) ?? []).length, 1);
});

test('55-42: a stop (red team stale) says why and its command; a supervised run says so', () => {
  const t = queueEndWords({ runId: 'r-20261212-101500-abcd', outcome: 'stopped', stopReason: 'redteam-stale', preset: 'supervised', tickets: {}, waits: [], skipped: [], stop: { kind: 'redteam-stale', why: 'the red team is stale (changed: claude_code)', next: 'mirai redteam run --kept in your terminal, then mirai resume' } });
  assert.match(t, /stopped: the red team is stale; preset supervised/);
  assert.match(t, /stopped: the red team is stale \(changed: claude_code\)\n  mirai redteam run --kept in your terminal, then mirai resume/);
  assert.match(t, /Next: mirai redteam run --kept in your terminal/);
});

test('55-42: landed tickets name their epic\'s review-mr command, in the host\'s words, and Next names it', async () => {
  const { queueEndWords: words } = await import('../../src/run/queue-words.js');
  const { hostWords } = await import('../../src/ship/words.js');
  const r = { runId: 'r-1', outcome: 'finished', stopReason: 'nothing-ready', preset: 'autonomous', autoApproved: 3, tickets: { 'SAMPLE-91': { state: 'finished', landed: true }, 'SAMPLE-92': { state: 'finished', landed: true } }, waits: [], skipped: [] };
  const t = words(r, { words: hostWords('github'), epicOf: { 'SAMPLE-91': 'SAMPLE-E1', 'SAMPLE-92': 'SAMPLE-E1' } });
  assert.match(t, /landed in their epic branch: SAMPLE-91, SAMPLE-92 \(the epic's pull request is yours: mirai review-mr SAMPLE-E1\)/);
  assert.match(t, /3 plans approved automatically/);
  assert.match(t, /Next: mirai review-mr SAMPLE-E1\n$/);
});

test('55-42 (R1/R2): tickets that waited before this run are named under needs you, and Next names the first', () => {
  const r = { runId: 'r-2', outcome: 'finished', stopReason: 'nothing-ready', preset: 'autonomous', tickets: {}, waits: [], skipped: [] };
  const t = queueEndWords(r, { earlier: [{ ticket: 'SAMPLE-94', kind: 'gate-plan', why: null }, { ticket: 'SAMPLE-91', kind: 'needs-you', why: 'build of SAMPLE-91: needs-you: unit: fewer tests ran' }] });
  assert.match(t, /needs you:\n  SAMPLE-94 waits for your plan approval \(from before this run\)\n    mirai approve SAMPLE-94 --plan\n  SAMPLE-91 waits for you: build of SAMPLE-91: needs-you: unit: fewer tests ran \(from before this run\)\n    mirai show SAMPLE-91/);
  assert.match(t, /\nNext: mirai approve SAMPLE-94 --plan\n$/);
  // A ticket this run stopped at is named once, with this run's words.
  const once = queueEndWords({ ...r, waits: [{ ticket: 'SAMPLE-94', kind: 'gate-plan', why: 'plan of SAMPLE-94: waiting: a high-risk ticket' }] }, { earlier: [{ ticket: 'SAMPLE-94', kind: 'gate-plan' }] });
  assert.equal((once.match(/SAMPLE-94 waits/g) ?? []).length, 1);
});
