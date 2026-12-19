import { test } from 'node:test';
import assert from 'node:assert/strict';

import { EXIT } from '../../src/cli/exit-codes.js';
import { metricsModel } from '../../src/metrics/metrics.js';
import { judgedMarkdown, judgedModel, judgedText, verdictOf } from '../../src/metrics/judged.js';
import { openStore } from '../../src/store/home.js';
import { appendEvent } from '../../src/store/journal.js';
import { approvedTicket, tty } from '../proofs/fixture.js';

// Unit 56d (56d-5; A.2, Q-1 A, Q-2 A, Q-3 A; A.10): `mirai metrics --judged`. A seeded store of 15
// judged tickets (and one skipped): passes, an edit, one over time, a drop, an unmarked finding, one
// open, one without your minutes; the totals, the verdict with its safety override, the older marks,
// docs-only, the mix and a control. `--md` holds keys, numbers and codes only (a byte search).

const TITLE = 'Renaming a team hides its members';
const CLAIM = 'the rename drops every member of the team';
const NOTE = 'looked at src/run/drive.js for the stop';
const REASON = 'the backlog changed under us';
const EDIT_LINE = 'fixed /Users/jet/app/Team.php by hand';

function seeded() {
  let seq = 0;
  const events = [];
  const ev = (e) => events.push({ seq: ++seq, ts: `2026-12-18T09:${String(seq % 60).padStart(2, '0')}:00.000Z`, ...e });
  const lines = [];
  const m1Rows = [];
  const infos = new Map();
  const merged = (t, { cls = 'as-is', minutes = 12, estimate = 10 } = {}) => {
    ev({ type: 'status_written', by: 'script', ticket: t, state: 'in-progress' });
    ev({ type: 'mr_opened', by: 'script', ticket: t, head: 'a'.repeat(40), target: 'main', number: Number(t.split('-')[1]) });
    ev({ type: 'mr_merged', by: 'script', ticket: t, target: 'integration' });
    m1Rows.push({ ticket: t, class: cls });
    if (minutes !== null) ev({ type: 'judged_time', by: 'script', ticket: t, minutes, estimate, asked: 'merge' });
  };
  for (let i = 1; i <= 16; i++) ev({ type: 'judged_marked', by: 'script', ticket: `BKT-${i}`, mode: i <= 4 ? 'docs' : 'mirai' });
  for (let i = 1; i <= 9; i++) merged(`BKT-${i}`);
  merged('BKT-10', { cls: 'edited' });
  ev({ type: 'judged_edit', by: 'script', ticket: 'BKT-10', code: 'tests', line: EDIT_LINE });
  merged('BKT-11', { minutes: 45, estimate: 15 });
  ev({ type: 'status_written', by: 'script', ticket: 'BKT-12', state: 'in-progress' });
  ev({ type: 'status_written', by: 'script', ticket: 'BKT-12', state: 'dropped' });
  merged('BKT-13');
  ev({ type: 'status_written', by: 'script', ticket: 'BKT-14', state: 'in-progress' });
  merged('BKT-15', { minutes: null });
  ev({ type: 'judged_skip', by: 'script', ticket: 'BKT-16', reason: REASON });
  ev({ type: 'judged_note', by: 'script', ticket: 'BKT-3', line: NOTE });
  ev({ type: 'judged_note', by: 'script', ticket: 'BKT-3', line: NOTE });
  // Rex's blocking findings: BKT-1's real, BKT-2's false, BKT-13's unmarked.
  for (const [t, id] of [['BKT-1', 'B1'], ['BKT-2', 'B1'], ['BKT-13', 'B1']]) lines.push({ event: 'finding', item: t, severity: 'blocking', round: 1, id, category: 'correctness', fingerprint: `${t.slice(-1)}`.padEnd(64, 'f').replace(/[^0-9a-f]/g, 'f'), file: 'app/Team.php', claim: CLAIM });
  ev({ type: 'finding_verdict', by: 'human', ticket: 'BKT-1', finding: 'B1', fingerprint: lines[0].fingerprint, review: 1, round: 1, category: 'correctness', verdict: 'real' });
  ev({ type: 'finding_verdict', by: 'human', ticket: 'BKT-2', finding: 'B1', fingerprint: lines[1].fingerprint, review: 1, round: 1, category: 'correctness', verdict: 'false' });
  ev({ type: 'judged_control', by: 'script', name: 'c1-rename-button', phase: 'start', size: 'S', kind: 'ui' });
  ev({ type: 'judged_control', by: 'script', name: 'c1-rename-button', phase: 'done', size: 'S', kind: 'ui', minutes: 25, estimate: 9 });
  for (let i = 1; i <= 16; i++) infos.set(`BKT-${i}`, { size: i <= 2 ? 'L' : i === 5 ? 'M' : 'S', type: i >= 6 && i <= 8 ? 'bug' : 'story', ui: i === 9 || i === 10 });
  return { events, lines, m1Rows, infos, ev };
}

test('56d-5: 15 judged tickets: each result and its reason, the totals, the verdict (pass at 10)', () => {
  const s = seeded();
  const m = judgedModel(s);
  const by = Object.fromEntries(m.tickets.map((r) => [r.ticket, [r.result, r.why]]));
  for (let i = 1; i <= 9; i++) assert.deepEqual(by[`BKT-${i}`], ['pass', 'pass'], `BKT-${i}`);
  assert.deepEqual(by['BKT-10'], ['fail', 'edited']);
  assert.deepEqual(by['BKT-11'], ['fail', 'over-30']);
  assert.deepEqual(by['BKT-12'], ['fail', 'dropped']);
  assert.deepEqual(by['BKT-13'], ['pass', 'pass'], 'an unmarked finding is shown, not a fail');
  assert.deepEqual(by['BKT-14'], ['open', 'not-merged']);
  assert.deepEqual(by['BKT-15'], ['open', 'no-minutes']);
  assert.deepEqual(by['BKT-16'], ['skip', 'skipped']);
  const row = (t) => m.tickets.find((r) => r.ticket === t);
  assert.deepEqual(row('BKT-1').blocking, { total: 1, real: 1, false: 0, unmarked: 0 });
  assert.deepEqual(row('BKT-2').blocking, { total: 1, real: 0, false: 1, unmarked: 0 });
  assert.deepEqual(row('BKT-13').blocking, { total: 1, real: 0, false: 0, unmarked: 1 });
  assert.deepEqual([row('BKT-10').m1, row('BKT-10').edit], ['edited', 'tests']);
  assert.deepEqual([row('BKT-11').minutes, row('BKT-11').estimate, row('BKT-11').gap_flag], [45, 15, true]);
  assert.equal(row('BKT-1').gap_flag, false);
  assert.equal(row('BKT-3').interventions, 2);
  assert.deepEqual(m.totals, { judged: 15, target: 15, pass: 10, fail: 3, open: 2, skipped: 1 });
  assert.deepEqual([m.verdict.verdict, m.verdict.safety], ['pass', []]);
  assert.deepEqual(m.docs_only, { have: 4, target: 4 });
  assert.deepEqual(m.mix, { medium_large: { have: 3, target: 3, short: 0 }, ui: { have: 2, target: 3, short: 1 }, bugs: { have: 3, target: 3, short: 0 }, unknown: 0, small: { have: 12, target: 2, short: 0 }, unattended_epic: { have: 0, target: 1, short: 1 } });
  assert.deepEqual(m.controls, [{ name: 'c1-rename-button', size: 'S', kind: 'ui', minutes: 25, estimate: 9, gap_flag: true, done: true }]);
  assert.equal(m.older_marks.merged_unedited.value, 0.92, '12 of 13 merged as is');
  const text = judgedText(m);
  assert.match(text, /^BKT-10 +mirai +yes +edited \(tests\) +12 +10 +no +0\/0\/0 +0 +fail: M1 says edited: a fail$/m);
  assert.match(text, /^BKT-15 .*open: your minutes aren't in yet: mirai judge --time$/m);
  assert.match(text, /^Totals: 10 pass · 3 fail · 2 open, of 15 \(pass at 10, rethink at 7 or fewer, borderline at 8 or 9\)$/m);
  assert.match(text, /^Verdict: pass \(10 passed \(pass at 10\)\)$/m);
  assert.match(text, /^Mix \(a target, never a block\): medium or large 3 of 3 · UI 2 of 3 \(short 1\) · bugs 3 of 3 · small 12 of 2 · small epic of 2–3 run unattended 0 of 1 \(short 1\)$/m);
  assert.match(text, /^Docs only: 4 \(target at least 4\)$/m);
  assert.match(text, /^ {2}merged unedited: 92% of 13 merged \(mark 60%\)$/m);
});

test('56d-5 (Q-1 A): a production escape or a red mirai-verify on a judged ticket means rethink, whatever the count', () => {
  const s = seeded();
  s.ev({ type: 'escape', by: 'script', ticket: 'BKT-4', found_by: 'production', source: 'terminal' });
  let m = judgedModel(s);
  assert.equal(m.verdict.verdict, 'rethink');
  assert.deepEqual(m.verdict.safety, [{ ticket: 'BKT-4', code: 'production-escape' }]);
  assert.match(judgedText(m), /safety: BKT-4 has an escape found in production/);
  const t = seeded();
  t.ev({ type: 'escape', by: 'script', ticket: 'BKT-4', found_by: 'qa', source: 'terminal' });
  assert.equal(judgedModel(t).verdict.verdict, 'pass', 'an escape QA found is no safety failure');
  t.ev({ type: 'ci_bypass', by: 'script', ticket: 'BKT-5', head: 'a'.repeat(40), rule: 'protected-paths' });
  m = judgedModel(t);
  assert.deepEqual([m.verdict.verdict, m.verdict.safety], ['rethink', [{ ticket: 'BKT-5', code: 'ci-bypass' }]]);
  // A skipped ticket's escape doesn't count.
  const u = seeded();
  u.ev({ type: 'escape', by: 'script', ticket: 'BKT-16', found_by: 'production', source: 'terminal' });
  assert.equal(judgedModel(u).verdict.verdict, 'pass');
});

test('56d-5 (Q-2 A): 8 or 9 of 15 is borderline; 7 or fewer rethink; undecided while it can still go either way', () => {
  const none = [];
  assert.equal(verdictOf({ pass: 10, fail: 0, safety: none }).verdict, 'pass');
  assert.equal(verdictOf({ pass: 9, fail: 6, safety: none }).verdict, 'borderline');
  assert.equal(verdictOf({ pass: 8, fail: 7, safety: none }).verdict, 'borderline');
  assert.equal(verdictOf({ pass: 7, fail: 8, safety: none }).verdict, 'rethink');
  assert.equal(verdictOf({ pass: 3, fail: 10, safety: none }).verdict, 'rethink', 'at most 5 can pass');
  assert.equal(verdictOf({ pass: 5, fail: 2, safety: none }).verdict, 'open');
  assert.equal(verdictOf({ pass: 12, fail: 0, safety: [{ ticket: 'X-1', code: 'ci-bypass' }] }).verdict, 'rethink');
});

test('56d-5: --md has keys, numbers and codes only: no title, path, claim, note, reason or control name (a byte search)', () => {
  const s = seeded();
  const md = judgedMarkdown(judgedModel(s), { date: '2026-12-18' });
  assert.match(md, /^# Judged run 2026-12-18\n/);
  assert.match(md, /^\| BKT-10 \| mirai \| yes \| edited \| tests \| 12 \| 10 \| no \| 0 \| 0 \| 0 \| 0 \| fail \| edited \|$/m);
  assert.match(md, /^verdict: pass$/m);
  assert.match(md, /^control C1: size S, type ui, minutes 25, estimate 9, gap yes$/m);
  const bytes = Buffer.from(md, 'utf8');
  for (const secret of [TITLE, CLAIM, NOTE, REASON, EDIT_LINE, 'app/Team.php', '/Users/', 'c1-rename-button', 'drive.js']) assert.equal(bytes.indexOf(Buffer.from(secret)), -1, secret);
});

test('56d-3 (K7): M5 counts a finding_verdict false as a false alarm, real as real; a verdict decides over the older signals', () => {
  const s = seeded();
  const m5 = metricsModel({ events: s.events, lines: s.lines, types: [] }).metrics.m5;
  assert.deepEqual(m5, { blocking: 3, marked: 2, unmarked: 1, real: 1, precision: 0.5 });
});

test('56d-5: mirai metrics --judged through the CLI: text, --json (judged/1), --md; --md needs --judged; no window', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  appendEvent(store, { type: 'judged_marked', by: 'script', ticket: 'PMT-31', mode: 'docs' });
  appendEvent(store, { type: 'judged_note', by: 'script', ticket: 'PMT-31', line: NOTE });
  const text = await tty(['metrics', '--judged'], f.io);
  assert.equal(text.code, EXIT.OK, text.err);
  assert.match(text.out, /^MIRAI judged run \(judged\/1\) · 1 judged of 15\n/);
  assert.match(text.out, /^PMT-31 +docs +no .*open: not started yet$/m);
  const json = JSON.parse((await tty(['metrics', '--judged', '--json'], f.io)).out);
  assert.equal(json.schema, 'judged/1');
  assert.deepEqual([json.tickets[0].ticket, json.tickets[0].mode, json.tickets[0].size, json.tickets[0].type, json.tickets[0].interventions], ['PMT-31', 'docs', 'M', 'story', 1]);
  const md = await tty(['metrics', '--judged', '--md'], f.io);
  assert.equal(md.code, EXIT.OK, md.err);
  for (const secret of ['Renaming a team', NOTE, 'docs/mirai', f.root]) assert.equal(Buffer.from(md.out).indexOf(Buffer.from(secret)), -1, secret);
  assert.equal((await tty(['metrics', '--md'], f.io)).code, EXIT.USAGE);
  assert.equal((await tty(['metrics', '--judged', '--week'], f.io)).code, EXIT.USAGE);
  assert.equal((await tty(['metrics', '--judged', '--m1'], f.io)).code, EXIT.USAGE);
  assert.equal((await tty(['metrics', '--judged', '--json', '--md'], f.io)).code, EXIT.USAGE);
});

// Unit 57 (Q-12 A): 2 small tickets and one small epic of 2–3 run unattended, as a target.
test('57 Q-12: the unattended epic: 2–3 judged tickets of one epic, all S, each picked by a queue run started with autonomy on', async () => {
  const { unattendedEpics } = await import('../../src/metrics/judged.js');
  const rows = [{ ticket: 'BKT-1', epic: 'BKT-E1', size: 'S' }, { ticket: 'BKT-2', epic: 'BKT-E1', size: 'S' }, { ticket: 'BKT-3', epic: 'BKT-E2', size: 'S' }, { ticket: 'BKT-4', epic: 'BKT-E2', size: 'M' }, { ticket: 'BKT-5', epic: null, size: 'S' }];
  const lines = [
    { event: 'queue_started', run_id: 'r1', autonomy: 'on' }, { event: 'queue_pick', run_id: 'r1', ticket: 'BKT-1' }, { event: 'queue_pick', run_id: 'r1', ticket: 'BKT-2' },
    { event: 'queue_started', run_id: 'r2', autonomy: 'off' }, { event: 'queue_pick', run_id: 'r2', ticket: 'BKT-3' }, { event: 'queue_pick', run_id: 'r1', ticket: 'BKT-4' },
  ];
  assert.deepEqual(unattendedEpics(rows, lines), ['BKT-E1']);
  assert.deepEqual(unattendedEpics(rows, lines.filter((l) => l.ticket !== 'BKT-2')), [], 'a ticket not picked unattended');
  assert.deepEqual(unattendedEpics([rows[0]], lines), [], 'one ticket is no epic of 2–3');
});
