import { test } from 'node:test';
import assert from 'node:assert/strict';

import { costReviewMarkdown, costReviewModel, proposals, wasteCandidates } from '../../src/metrics/cost-review.js';
import { checkSet, EMPTY_SET } from '../../src/metrics/cost-set.js';

// Unit 57 (57-12..57-14, 57-24): the cost review from a metrics/1 model, pure (no store).

const L = (step, o = {}) => ({ launch_id: `${step}-${o.n ?? 1}`, step, round: o.round ?? 1, tier: 'standard', model_used: 'm', outcome: 'done', turns: o.turns ?? 10, tokens_in: 10, tokens_out: o.out ?? 1000, tokens_cached: 10000, weighted_tokens: o.w ?? 2010, minutes: o.minutes ?? 2, limit_share: o.share ?? 0.1, run_tests: o.run_tests ?? 1, cycles: 'cycles' in o ? o.cycles : [] });
const T = (ticket, o = {}) => ({ ticket, judged: o.judged ?? 'mirai', size_declared: o.size ?? 'S', ticket_type: o.type ?? 'feature', e2e: o.e2e ?? false, tdd: o.tdd ?? 'on', rounds: o.rounds ?? { used: 1, replans: 0 }, parks: o.parks ?? [], recoveries: o.recoveries ?? { red_test_wrong: 0, escalations: [], qa_screen_reruns: 0 }, launches: o.launches ?? [L('plan'), L('build'), L('review')] });
const model = (tickets) => ({ schema: 'metrics/1', tickets });

test('57-12: the eight sections, in order; keys, numbers and codes only', () => {
  const md = costReviewMarkdown(costReviewModel({ model: model([T('BKT-1'), T('BKT-2', { size: 'M' })]), set: EMPTY_SET, judged: new Map([['BKT-1', { result: 'pass', why: 'merged' }]]), date: '2026-12-19' }));
  const heads = [...md.matchAll(/^## (\d)\. /gm)].map((m) => m[1]);
  assert.deepEqual(heads, ['1', '2', '3', '4', '5', '6', '7', '8']);
  assert.match(md, /^# Cost review, 2026-12-19$/m);
  assert.match(md, /\| BKT-1 \| yes \| S \| feature \| no \| thudos \| - \| - \| - \| pass: merged \|/);
  assert.match(md, /Weighted tokens = input \+ output \+ 0\.1 × cached input/);
});

test('57-11: an excluded ticket is listed with its reason and is in no number', () => {
  const set = checkSet({ schema_version: 1, marks: [{ key: 'BKT-59', counted: 'no', excluded_because: { code: 'mirai-fault', findings: ['F99', 'F110'] } }] });
  const big = T('BKT-59', { launches: [L('build', { turns: 999, w: 9_999_999 })] });
  const m = costReviewModel({ model: model([T('BKT-1'), big]), set, date: '2026-12-19' });
  assert.equal(m.set.find((t) => t.ticket === 'BKT-59').counted, false);
  assert.ok(!m.per_ticket.some((t) => t.ticket === 'BKT-59'));
  assert.ok(m.table.every((r) => r.turns.max < 999));
  assert.ok(!m.waste.some((w) => w.tickets.includes('BKT-59')));
  const md = costReviewMarkdown(m);
  assert.match(md, /\| BKT-59 \| no \|.*\| mirai-fault \(F99, F110\) \|/);
  assert.doesNotMatch(md, /9999999|999 /);
});

test('57-12: the export has no judged results: the column says so', () => {
  const md = costReviewMarkdown(costReviewModel({ model: model([T('BKT-1')]), set: EMPTY_SET, judged: null, date: '2026-12-19', from: 'x.json' }));
  assert.match(md, /not in an export/);
  assert.match(md, /from the metrics\/1 export/);
});

test('57-12: with nothing judged, every ticket with a launch, said so; a skipped ticket is out', () => {
  const m = costReviewModel({ model: model([T('BKT-1', { judged: 'skipped' }), T('BKT-2', { judged: 'skipped', launches: [] })]), set: EMPTY_SET, date: '2026-12-19' });
  assert.equal(m.window, 'launched');
  assert.deepEqual(m.set.map((t) => t.ticket), ['BKT-1']);
  const j = costReviewModel({ model: model([T('BKT-1', { judged: 'skipped' }), T('BKT-2')]), set: EMPTY_SET, date: '2026-12-19' });
  assert.deepEqual(j.set.map((t) => t.ticket), ['BKT-2']);
});

test('57-12 (Q-5 A): the check list puts red-test-wrong re-plans apart from the others, repeat parks, climbs and QA re-runs', () => {
  const t = T('BKT-4', { rounds: { used: 3, replans: 3 }, parks: [{ reason: 'repeat', count: 1 }, { reason: 'qa-blocked', count: 1 }], recoveries: { red_test_wrong: 1, escalations: [{ code: 'build-blocked', level: 'fresh' }, { code: 'build-blocked', level: 'fresh' }], qa_screen_reruns: 1 } });
  const items = costReviewModel({ model: model([t]), set: EMPTY_SET, date: 'd' }).check.map((c) => `${c.item} × ${c.count}`);
  assert.deepEqual(items, ['re-plan red-test-wrong × 1', 're-plan other × 2', 'park repeat × 1', 'park qa-blocked × 1', 'stop_escalated build-blocked fresh × 2', 'qa re-run qa-no-screen-evidence × 1']);
});

test('57-12: per step and size, Thudos and the sample app apart, median and max', () => {
  const set = checkSet({ schema_version: 1, marks: [{ key: 'SAMPLE-1', counted: 'yes', source: 'sample-app' }] });
  const m = costReviewModel({ model: model([T('BKT-1', { launches: [L('build', { turns: 10 })] }), T('BKT-2', { launches: [L('build', { turns: 30 })] }), T('SAMPLE-1', { launches: [L('build', { turns: 4 })] })]), set, date: 'd' });
  const thudos = m.table.find((r) => r.source === 'thudos' && r.step === 'build');
  assert.deepEqual(thudos.turns, { median: 20, max: 30 });
  assert.equal(thudos.launches, 2);
  assert.deepEqual(m.table.find((r) => r.source === 'sample-app').turns, { median: 4, max: 4 });
});

test('57-13: the waste rules (a)–(d), ranked by weighted tokens; the top 3 shown and every other below', () => {
  const t = T('BKT-1', { launches: [L('plan', { w: 100, turns: 5 }), L('build', { w: 800, turns: 5 }), L('build', { n: 2, w: 700, turns: 5 }), L('e2e', { w: 300, turns: 40, cycles: [{ file: 'frontend/e2e/x.spec.ts', cycles: 9, calls: [3, 3, 3, 3, 3, 3, 3, 3, 3] }] }), L('e2e', { n: 2, w: 10, turns: 5 }), L('e2e', { n: 3, w: 10, turns: 5 })] });
  const w = wasteCandidates([{ key: 'BKT-1', row: t }]);
  const rules = w.map((x) => `${x.rule} ${x.step}`);
  assert.ok(rules.includes('a build'));
  assert.ok(rules.includes('c build'));
  assert.ok(rules.includes('b e2e'));
  assert.ok(rules.includes('d e2e'));
  assert.equal(w[0].rule, 'a');
  for (let i = 1; i < w.length; i++) assert.ok(w[i - 1].tokens >= w[i].tokens);
  const md = costReviewMarkdown(costReviewModel({ model: model([t]), set: EMPTY_SET, date: 'd' }));
  assert.match(md, /^1\. \(a\) share of a small ticket: build, size S: 1500 weighted tokens \(BKT-1\)/m);
  assert.match(md, /Every other candidate:/);
});

test('57-13: two cycles on a file are not a loop; three are', () => {
  const mk = (n) => [{ key: 'BKT-1', row: T('BKT-1', { size: 'M', launches: [L('e2e', { cycles: [{ file: 'a.ts', cycles: n, calls: [] }] })] }) }];
  assert.ok(!wasteCandidates(mk(2)).some((w) => w.rule === 'd'));
  assert.ok(wasteCandidates(mk(3)).some((w) => w.rule === 'd'));
});

test('57-14: a proposal needs 3 counted launches; ceil(1.25 × max); never below the sample-app median; a P54 proposal', () => {
  const ls = (turns, n = 3) => Array.from({ length: n }, (_, i) => ({ ...L('build', { turns: turns[i] ?? turns[0], minutes: 4, w: 1000 }), size: 'S' }));
  const [few] = proposals(ls([10], 2), []);
  assert.equal(few.proposal, null);
  assert.match(few.why, /not enough data/);
  const [p] = proposals(ls([10, 20, 21]), []);
  assert.deepEqual(p.proposal, { turns: 27, minutes: 5, tokens: 1250 });
  assert.match(p.why, /P54 proposal/);
  const sample = [{ ...L('build', { turns: 60, minutes: 1, w: 10 }), size: 'S' }];
  assert.equal(proposals(ls([10, 20, 21]), sample)[0].proposal.turns, 60);
});

test('57-24: the e2e loops line names the cycles, the file and the calls per cycle', () => {
  const t = T('BKT-1', { e2e: true, launches: [L('e2e', { turns: 80, cycles: [{ file: 'frontend/e2e/x.spec.ts', cycles: 9, calls: [2, 3, 4, 2, 3, 4, 2, 3, 4] }] }), L('e2e', { n: 2, cycles: null })] });
  const md = costReviewMarkdown(costReviewModel({ model: model([t]), set: EMPTY_SET, date: 'd' }));
  assert.match(md, /BKT-1 e2e-1: 80 turns; 9 run-edit cycles on frontend\/e2e\/x\.spec\.ts \(calls per cycle: 2, 3, 4/);
  assert.match(md, /BKT-1 e2e-2: 10 turns; no tool calls recorded/);
});
