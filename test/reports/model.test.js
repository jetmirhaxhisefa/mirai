import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildModel, REPORT_SCHEMA, SKIP_WORDS, timeWords } from '../../src/reports/model.js';
import { renderHtml } from '../../src/reports/views/html.js';
import { renderText } from '../../src/reports/views/text.js';
import { facts, WEEK } from '../helpers/report-facts.js';

// Unit 56 (56-1..56-4, 56-14, 56-22, 56-24, 56-43): the model, built from facts (the store's part is
// in model-store.test.js).

const NOW = new Date('2026-12-13T14:05:00Z');
const model = (over = {}) => buildModel(facts(over), { now: NOW });

test('56-1: the schema, the sections and their items', () => {
  const m = model();
  assert.equal(m.schema, REPORT_SCHEMA);
  assert.equal(m.marks, null);
  assert.equal(m.partial, false);
  assert.equal(m.as_of, NOW.toISOString());
  for (const k of ['header', 'needs_you', 'ready', 'rest', 'team', 'next', 'run', 'words', 'counts']) assert.ok(k in m, k);
  for (const i of [...m.needs_you, ...m.ready, ...m.rest.tickets]) {
    assert.match(i.id, /^(needs|ready|rest):/);
    assert.ok(i.kind && i.key && i.words && i.links, i.id);
  }
  assert.deepEqual(m.needs_you.map((i) => i.id), ['needs:plan:SAMPLE-94', 'needs:land:SAMPLE-96', 'needs:park:SAMPLE-93']);
  assert.deepEqual(m.ready.map((i) => i.id), ['ready:epic:SAMPLE-E1', 'ready:mr:SAMPLE-95']);
  assert.deepEqual(m.rest.tickets.map((i) => i.id), ['rest:SAMPLE-91', 'rest:SAMPLE-92', 'rest:SAMPLE-95', 'rest:SAMPLE-97']);
});

test('56-2: a plan before a land before a park; an earlier wait marked; Ready carries verify, auto approvals, unread', () => {
  const m = model();
  const plan = m.needs_you[0];
  assert.equal(plan.words, 'SAMPLE-94 waits for your plan approval (high risk)');
  assert.equal(plan.earlier, true);
  assert.match(renderText(m), /SAMPLE-94 waits for your plan approval \(high risk\) \(from before this run\)\n {4}the plan: file:\/\/\/store\/tickets\/SAMPLE-94\/plan\.md\n {4}mirai approve SAMPLE-94 --plan/);
  assert.equal(m.needs_you[1].words, 'SAMPLE-96 waits for you: CI failed');
  assert.equal(m.needs_you[2].words, 'SAMPLE-93 is parked (disputed)');
  const e = m.ready[0];
  assert.equal(e.words, 'SAMPLE-E1: 3 of 3 landed · 2 not reviewed by you');
  assert.equal(e.verify, 'green');
  assert.deepEqual(e.plan_auto, ['SAMPLE-92']);
  assert.deepEqual(e.unread, { count: 2, files: ['src/a.ts', 'src/b.ts'], by: 'the reviewer' });
  assert.equal(e.command, 'mirai review-mr SAMPLE-E1');
});

test('56-2, Q-1 (check 2) A: landed-not-reviewed tickets fold into their epic: one Needs you line while the epic is incomplete', () => {
  const m = model({ waits: [], mrs: [], epics: [{ ...facts().epics[0], complete: false, landed: 2, notReviewed: ['SAMPLE-91', 'SAMPLE-92'] }], inbox: [{ kind: 'landed', item: 'SAMPLE-91', argv: ['review-mr', 'SAMPLE-91'] }, { kind: 'landed', item: 'SAMPLE-92', argv: ['review-mr', 'SAMPLE-92'] }] });
  assert.deepEqual(m.needs_you.map((i) => [i.id, i.words, i.command]), [['needs:landed:SAMPLE-E1', "SAMPLE-E1: 2 landed tickets you haven't reviewed", 'mirai review-mr SAMPLE-91']]);
  assert.equal(m.ready.length, 0);
  const done = model({ waits: [], mrs: [], inbox: [{ kind: 'landed', item: 'SAMPLE-91', argv: ['review-mr', 'SAMPLE-91'] }] });
  assert.equal(done.needs_you.length, 0);
  assert.equal(done.next.line, 'mirai review-mr SAMPLE-E1');
});

test('56-2 (K8): each of the five skip codes → its words; the why\'s branch name and SHA absent', () => {
  for (const [code, words] of Object.entries(SKIP_WORDS)) {
    const m = model({ tickets: [{ ticket: 'SAMPLE-97', title: null, skip: code, why: 'feature/SAMPLE-97-x at 268650e', steps: [] }] });
    const t = renderText(m);
    assert.match(t, new RegExp(`SAMPLE-97: skipped: ${words.replace(/[()]/g, '\\$&')}`));
    assert.ok(!t.includes('feature/SAMPLE-97') && !t.includes('268650e'));
  }
  assert.equal(Object.keys(SKIP_WORDS).length, 5);
});

test('56-3: exactly one Next, by its order', () => {
  const none = { waits: [], epics: [], mrs: [], inbox: [] };
  assert.equal(model().next.line, 'mirai approve SAMPLE-94 --plan');
  assert.equal(model({ ...none, run: { ...facts().run, reason: 'redteam-stale' } }).next.line, 'mirai redteam run --kept');
  for (const r of ['breaker', 'usage-reserve', 'usage-week-max', 'interrupted']) assert.equal(model({ ...none, run: { ...facts().run, reason: r } }).next.line, 'mirai resume', r);
  assert.equal(model({ ...none, run: { ...facts().run, reason: 'fault', fault_code: 'docker-down' } }).next.line, 'start Docker, then mirai resume');
  assert.equal(model({ waits: [], inbox: [] }).next.line, 'mirai review-mr SAMPLE-E1');
  assert.equal(model({ ...none, ready_tickets: 2 }).next.line, 'mirai run --plan --all');
  assert.equal(model(none).next.line, 'nothing waits for you');
  assert.equal(model({ waits: [{ ticket: 'SAMPLE-90', kind: 'gate-qa', thisRun: true, age: 1 }] }).next.line, 'mirai approve SAMPLE-90 --qa');
  assert.equal(model({ waits: [{ ticket: 'SAMPLE-90', kind: 'needs-you', condition: 'merge-method', step: 'land', thisRun: true, age: 1 }], epics: [], mrs: [] }).next.line, 'mirai run SAMPLE-90');
  assert.equal(model({ waits: [{ ticket: 'SAMPLE-90', kind: 'parked', thisRun: true, age: 1 }], epics: [], mrs: [] }).next.line, 'mirai show SAMPLE-90');
  for (const m of [model(), model(none)]) {
    assert.equal((renderText(m).match(/Next:/g) ?? []).length, 1);
    assert.equal((renderHtml(m).match(/Next:/g) ?? []).length, 1);
  }
  // A stale red team stopped this run: the inbox's red-team line is said by the stop.
  const red = model({ ...none, inbox: [{ kind: 'redteam', item: 'red team', argv: ['redteam', 'status'], state: 'stale' }], run: { ...facts().run, reason: 'redteam-stale' } });
  assert.equal(red.needs_you.length, 0);
  assert.equal(red.next.line, 'mirai redteam run --kept');
});

test('56-4: the header is at most three lines; an empty week says so, never 0%', () => {
  const m = model();
  assert.ok(m.header.lines.length <= 3);
  assert.equal(m.header.lines[0], '2 PRs merged via MIRAI this week (4 tickets) · 3 of 4 without edits (75%)');
  assert.match(m.header.lines.at(-1), /^run r-20261213-140000-abcd: ended: nothing ready; 2 landed, 1 PR open, 2 wait for you, 1 skipped \(as of \d\d:\d\d, 13 Dec\)$/);
  const empty = model({ week: { ...WEEK, merged_mrs: 0, merged_tickets: 0, m1: { as_is: 0, edited: 0, handed_back: 0, closed: 0, unknown: 0, rate: null } } });
  assert.equal(empty.header.lines[0], 'no PR merged via MIRAI this week yet');
  assert.ok(!empty.header.lines.join('\n').includes('0%'));
  assert.ok(empty.header.lines.length <= 3);
});

test('56-14, 56-22, 56-24: loops in the week, template gaps by template and section, the three costliest steps', () => {
  const m = model();
  assert.deepEqual(m.header.week.loops, WEEK.loops);
  assert.deepEqual(m.rest.template_gaps, [{ template: 'prd', section: 'Scope', count: 2 }]);
  assert.deepEqual(m.rest.costliest.map((s) => [s.key, s.step, s.turns]), [['SAMPLE-91', 'e2e', 114], ['SAMPLE-95', 'review', 30], ['SAMPLE-91', 'build', 20]]);
  assert.match(renderText(m), /costliest steps: SAMPLE-91 e2e \(114 turns/);
});

test('56-43: times shown in local words; the model keeps ISO', () => {
  const m = model();
  assert.match(m.as_of, /^\d{4}-\d\d-\d\dT/);
  assert.match(timeWords('2026-12-11T14:02:00'), /^14:02, 11 Dec$/);
});

test('C3: a running run gives a partial model, said so in both views', () => {
  const m = model({ run: { ...facts().run, partial: true, state: 'running', reason: null } });
  assert.equal(m.partial, true);
  assert.match(renderText(m), /the run is still going/);
  assert.match(renderHtml(m), /the run is still going/);
});

test('C10: an escalated launch is shown as escalated, not as a family warning', () => {
  const m = model({ judgement: [{ ticket: 'SAMPLE-91', step: 'review-high-risk', tier: 'deep', model: 'claude-opus-5', flag: null, escalated_from: 'standard' }] });
  assert.match(renderText(m), /escalated from standard/);
  assert.doesNotMatch(renderText(m), /outside the tier/);
});

test('56-44 (R3): the week\'s window ends at as_of: a model built 12 hours on differs by as_of only', () => {
  const at = (iso, to) => JSON.stringify({ ...buildModel(facts({ week: { ...WEEK, window: { ...WEEK.window, to } } }), { now: new Date(iso) }), as_of: null });
  const strip = (s) => s.replace(/\(as of [^)]+\)/g, '');
  assert.equal(strip(at('2026-12-14T10:00:00Z', '2026-12-14T10:00:00.000Z')), strip(at('2026-12-14T22:00:00Z', '2026-12-14T22:00:00.000Z')));
  assert.equal(JSON.parse(at('2026-12-14T10:00:00Z', '2026-12-14T10:00:00.000Z')).header.week.window.to, undefined);
});

test('56-1 (R1): the judgement model is one line per step, ticket, model and tier (a high-risk review\'s five lenses are five launches)', () => {
  const j = { ticket: 'SAMPLE-93', step: 'review-high-risk', tier: 'deep', model: 'claude-opus-5-5', flag: null };
  const m = buildModel(facts({ judgement: [j, j, j, j, j, { ...j, ticket: 'SAMPLE-94' }] }), { now: new Date('2026-12-14T10:00:00Z') });
  assert.deepEqual(m.rest.judgement.map((x) => x.ticket), ['SAMPLE-93', 'SAMPLE-94']);
  assert.equal((renderText(m).match(/judgement model: review-high-risk \(SAMPLE-93\)/g) ?? []).length, 1);
});

test('56-31 (R2): the team lines count in words: 1 PR, 2 tickets, 1 epic', () => {
  const team = { state: 'ok', epics_touching: [], reviews: [], totals: { mrs_merged: 1, tickets_landed: 2, tickets_merged: 3, epics_merged: 1 }, per_person: [{ owner: 'anna', mrs_merged: 1, tickets_landed: 1 }] };
  const t = renderText(buildModel(facts({ team }), { now: new Date('2026-12-14T10:00:00Z') }));
  assert.match(t, /team this week: 1 PR merged via MIRAI, 2 tickets landed, 3 merged, 1 epic merged/);
  assert.match(t, /anna: 1 PR merged, 1 ticket landed/);
});

test('56-31 (R4): a review request names the number as the host writes it: PR #4, MR !4', () => {
  const team = { state: 'ok', epics_touching: [], reviews: [{ number: 4, title: 'SAMPLE-E9: Task list' }], totals: null, per_person: null };
  const now = { now: new Date('2026-12-14T10:00:00Z') };
  assert.match(renderText(buildModel(facts({ team, short: 'PR', long: 'pull request' }), now)), /PR #4 waits for your review: SAMPLE-E9: Task list/);
  assert.match(renderText(buildModel(facts({ team, short: 'MR', long: 'merge request' }), now)), /MR !4 waits for your review/);
  assert.match(renderHtml(buildModel(facts({ team, short: 'PR', long: 'pull request' }), now)), /PR #4 waits for your review/);
});
