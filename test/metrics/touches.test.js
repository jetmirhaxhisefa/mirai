import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { EXIT } from '../../src/cli/exit-codes.js';
import { approvalsBefore, ATTEMPT_CAUSES, PLAN_CHECK, touchesModel, touchesText } from '../../src/metrics/touches.js';
import { bkt60, approvePlan, planFor } from '../helpers/bkt60.js';
import { planPath } from '../../src/agent/plan.js';
import { appendEvent, withSeq } from '../../src/store/journal.js';
import { tty } from '../proofs/fixture.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// Unit 58j (58j-M1): `mirai metrics --touches <EPIC>`. First on the 58i rehearsal's real lines, where
// the numbers are known (r58i-log.json: only the fields the counter reads), then rule by rule.

const LOG = JSON.parse(readFileSync(new URL('./r58i-log.json', import.meta.url), 'utf8'));
const HIGH = new Set(['SAMPLE-601', 'SAMPLE-608', 'SAMPLE-610', 'SAMPLE-615']);
const E60 = [...Array.from({ length: 19 }, (_, i) => `SAMPLE-${601 + i}`), 'SAMPLE-621', 'SAMPLE-622'].map((id) => ({ id, risk: HIGH.has(id) ? 'high' : 'normal' }));
const until = (ts) => ({ events: LOG.journal.filter((e) => e.ts <= ts), lines: LOG.runs.filter((e) => e.ts <= ts) });
const model = (ts) => touchesModel({ epic: 'SAMPLE-E60', tickets: E60, ...until(ts) });

test('58j-M1: the 58i rehearsal at 16:49 UTC: 17 landed, 44 parks, 38 rulings, 23 plans signed and 15 refused', () => {
  const m = model('2026-12-24T16:49:59.999Z');
  assert.equal(m.landed.length, 17);
  assert.deepEqual(m.signed, { plans_approved: 23, plans_rejected: 15, rulings: 38, parks: 44 });
  assert.equal(m.steps.filter((s) => s.what.startsWith('a park settled')).length, 38, 'each ruling is one manual step');
  assert.equal(m.runs, 23);
  assert.deepEqual(m.not_landed.map((t) => t.ticket), ['SAMPLE-606', 'SAMPLE-607', 'SAMPLE-614', 'SAMPLE-617']);
});

test('58j-M1: the 58i rehearsal at 16:43 UTC (report 1\'s reading): 277 launches, 235 for the 17 landed, 13.8 each; 696 active minutes, 872 waiting, 30 paused', () => {
  const m = model('2026-12-24T16:43:59.999Z');
  assert.deepEqual([m.launches.all, m.launches.landed, m.launches.per_landed], [277, 235, 13.8]);
  assert.deepEqual([m.launches.by_ticket['SAMPLE-611'], m.launches.by_ticket['SAMPLE-608'], m.launches.by_ticket['SAMPLE-621']], [22, 21, 6]);
  assert.deepEqual([m.minutes.active, Math.round(m.minutes.waiting), Math.round(m.minutes.paused)], [696, 872, 30]);
  assert.deepEqual(m.claude_code, ['2.1.339']);
});

test('58j-M1: 15 of the 17 needed somebody; the other two are 603 and 621 (621 was approved during the run, which the proof forbids)', () => {
  const m = model('2026-12-24T16:49:59.999Z');
  const needed = new Set(m.steps.filter((s) => s.kind === 'manual' && s.what !== 'an approval of kind ticket').map((s) => s.ticket));
  assert.deepEqual(m.landed.filter((t) => !needed.has(t)).sort(), ['SAMPLE-603', 'SAMPLE-621']);
  assert.deepEqual(m.clean, ['SAMPLE-603']);
});

test('58j-M1: the questions as of 09:02 UTC are on the nine tickets the 58j spec listed', () => {
  assert.deepEqual([...new Set(model('2026-12-24T09:02:00.000Z').questions.map((q) => q.ticket))].sort(), [602, 604, 605, 606, 608, 609, 610, 613, 615].map((n) => `SAMPLE-${n}`));
});

// ---- the rules, one by one, on made-up lines ----
const T = [{ id: 'A-1', risk: 'high' }, { id: 'A-2', risk: 'normal' }, { id: 'A-3', risk: 'normal' }];
const at = (n) => new Date(Date.parse('2027-01-01T00:00:00Z') + n * 60_000).toISOString();
function run(events, { lines = [], ...more } = {}) {
  let seq = 100;
  const E = events.map((e, i) => ({ seq: (seq += 10), ts: at(i + 10), by: 'human', ...e }));
  return touchesModel({ epic: 'A-9', tickets: T, events: E, lines: [{ seq: 1, ts: at(0), run_id: 'r1', event: 'queue_started', names: ['A-9'] }, ...lines], ...more });
}
const kinds = (m) => m.steps.map((s) => [s.kind, s.ticket]);
const plan = (item, decision) => ({ type: 'approval', kind: 'plan', item, decision });

test('58j-M1: a high-risk plan: signed is allowed, refused once is allowed, refused twice is a manual step', () => {
  assert.deepEqual(kinds(run([plan('A-1', 'accepted')])), [['allowed', 'A-1']]);
  assert.deepEqual(kinds(run([plan('A-1', 'rejected'), plan('A-1', 'accepted')])), [['allowed', 'A-1'], ['allowed', 'A-1']]);
  assert.deepEqual(kinds(run([plan('A-1', 'rejected'), plan('A-1', 'rejected')])), [['allowed', 'A-1'], ['manual', 'A-1']]);
});

test('58j-M1: a normal-risk plan is a manual step, unless its one reason was a question', () => {
  assert.deepEqual(kinds(run([plan('A-2', 'accepted')])), [['manual', 'A-2']]);
  assert.deepEqual(kinds(run([plan('A-2', 'accepted')], { questionOnly: new Set(['A-2:110']) })), [['allowed', 'A-2']]);
});

test('58j-M1: rulings, retries, restarts, drops, QA approvals and unknown signed lines are manual; what was signed before the run isn\'t counted', () => {
  const m = run([
    { type: 'park_ruling', ticket: 'A-2', choice: 'retry', park_reason: 'disputed', move_seq: 119 }, { type: 'session_retried', by: 'script', ticket: 'A-2', park_reason: 'cap' },
    { type: 'ticket_restarted', ticket: 'A-3' }, { type: 'status_written', ticket: 'A-3', state: 'dropped' }, { type: 'approval', kind: 'qa', item: 'A-3', decision: 'accepted' }, { type: 'something_new', ticket: 'A-3' },
  ]);
  assert.equal(m.manual.tickets, 6);
  assert.equal(run([{ type: 'approval', kind: 'epic', item: 'A-9', ts: at(-5) }]).steps.length, 0);
  assert.deepEqual(kinds(run([{ type: 'park_ruling', ticket: 'A-2', choice: 'retry', park_reason: 'product-question' }])), [['allowed', 'A-2']], 'the answer to a question');
  assert.deepEqual(kinds(run([{ type: 'approval', kind: 'epic-merge', item: 'A-9', decision: 'accepted' }, { type: 'ticket_reviewed', ticket: 'A-1' }])), [['allowed', null], ['allowed', 'A-1']], 'the end');
});

test('58j-M1: the run: a second start, a resume, a stop, a moved integration branch, a foreign commit and a command that started nothing are manual; MIRAI resuming itself isn\'t', () => {
  const l = (n, x) => ({ seq: 200 + n, ts: at(100 + n), run_id: 'r1', ...x });
  assert.equal(run([], { lines: [l(1, { event: 'run_resumed', who: 'mirai' })] }).manual.run, 0);
  for (const x of [{ event: 'queue_started', names: ['A-9'] }, { event: 'run_resumed', who: 'you' }, { event: 'run_state', from: 'stopped', to: 'running' }, { event: 'run_stop_asked' }]) assert.equal(run([], { lines: [l(1, x)] }).manual.run, 1, JSON.stringify(x));
  assert.equal(run([{ type: 'epic_synced', by: 'machine', epic: 'A-9' }]).manual.run, 1);
  assert.equal(run([], { foreign: [{ sha: 'a'.repeat(40), why: 'not MIRAI\'s' }] }).manual.run, 1);
  const first = { id: 'q-1', at: at(-1), command: 'run' };
  assert.equal(run([], { requests: [first] }).manual.run, 0, 'the one command');
  assert.equal(run([], { requests: [first, { id: 'q-2', at: at(30), command: 'run' }] }).manual.run, 1);
  assert.equal(run([], { requests: [first, { id: 'q-2', at: at(30), command: 'status' }] }).manual.run, 0, 'looking is free');
  assert.equal(run([], { requests: [first, { id: 'q-2', at: at(100), command: 'run' }], lines: [l(1, { event: 'queue_started', names: ['A-9'] })] }).manual.run, 1, 'a command and the run it started are one step');
});

test('58j-M1: a question without a choice reached you; with one the agent decided. Gaps: a question, a failed plan check, MIRAI\'s new plan; not your own rejection', () => {
  const m = run([
    { type: 'decision_question', by: 'script', item: 'A-2', decision_type: 'scope' }, { type: 'decision_question', by: 'script', item: 'A-3', decision_type: 'scope', choice: 'the narrower one' },
    { type: 'attempt_started', by: 'script', ticket: 'A-3', attempt: 2, cause: 'qa-unreachable' }, plan('A-1', 'rejected'), { type: 'attempt_started', by: 'script', ticket: 'A-1', attempt: 2, cause: 'rejected' },
    checked('no', { faults: 1 }),
  ]);
  assert.deepEqual([m.questions.length, m.decided], [1, 1]);
  assert.deepEqual(m.gaps, { 'A-2': ['question', 'plan check: 1 fault'], 'A-3': ['new plan: qa-unreachable'] });
});

const checked = (result, more = {}) => ({ type: 'plan_check', by: 'script', item: 'A-2', ticket: 'A-2', result, round: 1, cause: 'plan', faults: result === 'pass' ? 0 : undefined, commit: 'c'.repeat(40), plan_sha256: 'd'.repeat(64), ...more });
const started = (cause, ticket = 'A-2') => ({ type: 'attempt_started', by: 'script', ticket, attempt: 2, ...(cause === undefined ? {} : { cause }), kept_as: 'b-attempt-1' });
const STEP_OF = { rejected: plan('A-2', 'rejected'), retry: { type: 'park_ruling', ticket: 'A-2', choice: 'retry', park_reason: 'disputed' }, restart: { type: 'ticket_restarted', ticket: 'A-2' } };
// The state track's list (58j-S3), written out here, so a cause added or dropped on one side shows.
const LIST = { rejected: 'person', retry: 'person', restart: 'person', wake: 'wake', 'same-problem': 'replan', 'red-test-wrong': 'replan', 'missing-in-plan': 'replan', 'qa-unreachable': 'replan', 'old-test-changes': 'replan', 'blocked-by-plan': 'replan', 'rounds-used': 'replan', 'no-rebase': 'replan', 'epic-moved': 'moved', 'session-replan': 'replan' };
test('58j-M1: your three approvals before the run: one screen is one, a refusal and a second document are more', () => {
  const at2 = (s) => new Date(Date.parse('2026-12-31T00:00:00Z') + s * 1000).toISOString();
  const doc = (seq, s, kind, file, decision = 'accepted') => ({ seq, ts: at2(s), type: 'approval', by: 'human', kind, item: kind === 'epic' ? 'A-9' : `x-${kind}`, path: kind === 'adr' ? 'docs/adr/ADR-1.md' : `docs/mirai/x/${file}`, decision });
  const three = [doc(1, 0, 'brief', 'brief.md'), doc(2, 1, 'prd', 'prd.md'), doc(3, 100, 'hld', 'hld.md'), doc(4, 101, 'adr'), doc(5, 101, 'lld', 'lld.md'), doc(6, 200, 'epic', 'epic-x.md'), { ...doc(7, 200, 'ticket', 'tickets/A-1.md'), item: 'A-1' }];
  assert.deepEqual([approvalsBefore({ events: three, epic: 'A-9', start: null }).by_approval, approvalsBefore({ events: three, epic: 'A-9', start: null }).more], [{ 1: 1, 2: 1, 3: 1 }, 0]);
  const five = [doc(1, 0, 'brief', 'brief.md'), doc(2, 60, 'prd', 'prd.md'), doc(3, 100, 'hld', 'hld.md', 'rejected'), doc(4, 150, 'hld', 'hld.md'), doc(6, 200, 'epic', 'epic-x.md'), { ...doc(8, 10, 'prd', 'prd.md'), path: 'docs/mirai/other/prd.md' }];
  const m = run([]);
  assert.equal(m.before.more, 0);
  assert.deepEqual([approvalsBefore({ events: five, epic: 'A-9', start: null }).by_approval, approvalsBefore({ events: five, epic: 'A-9', start: null }).more], [{ 1: 2, 2: 2, 3: 1 }, 2]);
  assert.match(touchesText(run([])), /your approvals before the run: 0/);
});

test('58j-M1: the counter knows exactly the state track\'s 14 causes', () => assert.deepEqual({ ...ATTEMPT_CAUSES }, LIST));
for (const [cause, by] of Object.entries(LIST)) {
  test(`58j-M1: a new attempt, cause ${cause}: ${{ person: 'a person\'s step, counted once, no gap; without that step unknown', wake: 'a gap once per ticket, no manual step', moved: 'no gap, no manual step, on its own line', replan: 'MIRAI\'s new plan, a gap, no manual step' }[by]}`, () => {
    if (by === 'person') {
      const m = run([STEP_OF[cause], started(cause)]);
      assert.deepEqual([m.manual.tickets, m.gaps, m.attempts[0].by], [1, {}, 'person']);
      const alone = run([started(cause)]);
      assert.equal(alone.attempts[0].by, 'unknown');
      assert.match(alone.gaps['A-2'][0], /nobody's step is in the journal/);
      const second = run([STEP_OF[cause], started(cause), started(cause)]);
      assert.deepEqual(second.attempts.map((a) => a.by), ['person', 'unknown'], 'one step explains one attempt');
      return;
    }
    const m = run([started(cause)]);
    assert.deepEqual([m.manual.tickets, m.attempts[0].by, m.gaps], [0, by, by === 'replan' ? { 'A-2': [`new plan: ${cause}`] } : by === 'wake' ? { 'A-2': ['its after was incomplete'] } : {}]);
    const twice = run([started(cause), started(cause)]);
    assert.equal(twice.attempts.length, 2);
    if (by === 'wake') assert.equal(twice.gaps['A-2'].length, 1);
    if (by === 'moved') assert.match(touchesText(twice), /because the epic moved \(no planning gap\): 2 \(A-2, A-2\)/);
  });
}
test('58j-M1: an unknown cause, or none, shows as unknown and is a gap, never zero', () => {
  for (const cause of ['brand-new', 'constructor', undefined]) {
    const m = run([started(cause)]);
    assert.equal(m.attempts[0].by, 'unknown', String(cause));
    assert.match(m.gaps['A-2'][0], /^unknown: /);
    assert.match(touchesText(m), /new attempts: 1 \(UNKNOWN /);
  }
  assert.match(touchesText(run([])), /new attempts: 0\n/);
});
test('58j-M1: plan_check: the planning track\'s final lists', () => assert.deepEqual({ ...PLAN_CHECK }, { results: ['pass', 'no', 'needs', 'unusable'], causes: ['plan', 'epic-moved'] }));
for (const [what, line, gaps] of [
  ['pass: no gap', checked('pass'), {}],
  ['pass after the epic moved: no gap', checked('pass', { cause: 'epic-moved' }), {}],
  ['no: a gap with the number of faults', checked('no', { faults: 2 }), { 'A-2': ['plan check: 2 faults'] }],
  ['no after the epic moved: no gap, the plan was right when it was written', checked('no', { faults: 1, cause: 'epic-moved' }), {}],
  ['needs: the ticket\'s after was incomplete', checked('needs', { needs: 'A-3' }), { 'A-2': ['its after was incomplete'] }],
  ['unusable: shown, no gap', checked('unusable', { round: 2 }), {}],
]) test(`58j-M1: plan_check ${what}`, () => {
  const m = run([line]);
  assert.deepEqual([m.gaps, m.plan_checks.length, m.plan_checks[0].known, m.manual.tickets], [gaps, 1, true, 0]);
});
test('58j-M1: plan_check: a needs and the wake after it are one gap', () => {
  assert.deepEqual(run([checked('needs', { needs: 'A-3' }), started('wake')]).gaps, { 'A-2': ['its after was incomplete'] });
  const text = touchesText(run([checked('no', { faults: 1 }), checked('pass', { round: 2 })]));
  assert.match(text, /plan checks: 2 \(no 1, pass 1\)\n/);
});
test('58j-M1: a plan_check with a value outside the lists shows as unknown and is a gap, never a pass', () => {
  for (const bad of [checked('maybe'), checked('pass', { cause: 'other' }), checked('no'), checked('no', { faults: 0 }), checked('no', { faults: 1.5 }), checked('pass', { faults: 1 }), checked('pass', { faults: undefined }), checked('unusable', { faults: -1 }), checked('needs'), checked(undefined)]) {
    const m = run([bad]);
    assert.equal(m.plan_checks[0].known, false, JSON.stringify(bad));
    assert.match(m.gaps['A-2'][0], /^unknown: a plan check/);
    assert.match(touchesText(m), /plan checks: 1 \(UNKNOWN 1\)/);
  }
});
test('58j-M1: a retry without a key, typed in the session, is a person\'s too', () => assert.equal(run([{ type: 'session_retried', by: 'script', ticket: 'A-2', park_reason: 'cap' }, started('retry')]).attempts[0].by, 'person'));

test('58j-M1: `mirai metrics --touches BKT-60` from a real store; read-only; the epic\'s key is checked', async () => {
  const f = await bkt60({ keys: ['BKT-61', 'BKT-62'] });
  const before = await tty(['metrics', '--touches', 'BKT-60'], f.io);
  assert.equal(before.code, EXIT.OK, before.err);
  assert.match(before.out, /no run of this epic yet/);
  withSeq(f.store, ({ take, runLine }) => runLine('r-20261224-100000-abcd', take(), { item: 'run', event: 'queue_started', names: ['BKT-60'], preset: 'autonomous', autonomy: 'on' }));
  for (const t of ['BKT-61', 'BKT-62']) {
    mkdirSync(dirname(planPath(f.store, t)), { recursive: true });
    writeFileSync(planPath(f.store, t), planFor(t));
    approvePlan(f, t);
  }
  appendEvent(f.store, { type: 'decision_question', by: 'script', item: 'BKT-62', initiative: 'roles', version: 1, question_id: 'Q-1', decision_type: 'scope', source: 'mirai' });
  const r = await tty(['metrics', '--touches', 'bkt-60', '--json'], f.io);
  assert.equal(r.code, EXIT.OK, r.err);
  const m = JSON.parse(r.out);
  assert.deepEqual(m.tickets, [{ id: 'BKT-61', risk: 'high' }, { id: 'BKT-62', risk: 'normal' }]);
  assert.deepEqual(m.steps.map((s) => [s.kind, s.ticket, s.what]), [['allowed', 'BKT-61', 'a high-risk plan signed'], ['manual', 'BKT-62', 'a normal-risk plan signed']]);
  assert.equal(m.questions.length, 1);
  assert.match(touchesText(m), /not landed: BKT-62/);
  assert.equal((await tty(['metrics', '--touches', 'NOPE-1'], f.io)).code, EXIT.USAGE);
  assert.equal((await tty(['metrics', '--touches', 'BKT-60', '--week'], f.io)).code, EXIT.USAGE);
});
