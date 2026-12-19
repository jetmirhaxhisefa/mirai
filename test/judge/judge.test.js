import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

import { main } from '../../src/cli/main.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { judgedMarks, judgedNow, startedWhy } from '../../src/judge/marks.js';
import { judgedModel } from '../../src/metrics/judged.js';
import { openStore } from '../../src/store/home.js';
import { appendEvent, readJournal } from '../../src/store/journal.js';
import { epicDocs, epicRepo } from '../helpers/epic.js';
import { approvedTicket, tty } from '../proofs/fixture.js';

// Unit 56d (56d-1, 56d-4; A.10): `mirai judge`. A mark before the ticket's first plan launch, refused
// after it; an epic marks its tickets; a skip only before the start; a stop or a drop after the
// start is a fail, never a skip. Notes and controls. Runs on Ubuntu (no agent, no network).

const journal = (store) => readJournal(store).events;
const started = (store, ticket = 'PMT-31') => appendEvent(store, { type: 'status_written', by: 'script', ticket, state: 'in-progress' });
const piped = (f, argv) => {
  let err = '';
  let out = '';
  return main(argv, { stdin: Readable.from(['']), stdout: { write: (s) => (out += s) }, stderr: { write: (s) => (err += s) }, env: f.io.env, cwd: f.io.cwd }).then((code) => ({ code, out, err }));
};

test('56d-1: a mark before the start (mode mirai, then docs); refused after the start, and the mark stays', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  const r = await tty(['judge', 'PMT-31'], f.io);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.match(r.out, /^judged: PMT-31, mode mirai, from your terminal; the mark stays once its plan launches\n/);
  assert.match((await tty(['judge', 'PMT-31'], f.io)).out, /already judged, mode mirai: PMT-31/);
  assert.equal((await tty(['judge', 'PMT-31', '--docs'], f.io)).code, EXIT.OK);
  assert.deepEqual(journal(store).filter((e) => e.type === 'judged_marked').map((e) => [e.by, e.ticket, e.mode]), [['script', 'PMT-31', 'mirai'], ['script', 'PMT-31', 'docs']]);
  assert.equal(judgedNow(journal(store)).get('PMT-31'), 'docs');
  // Started: its plan was written (the journal moved it past ready-for-dev).
  started(store);
  assert.match(startedWhy({ events: journal(store), ticket: 'PMT-31' }), /moved to in-progress/);
  assert.equal(startedWhy({ events: [], lines: [{ event: 'agent_run', item: 'PMT-31', step: 'plan', ts: '2026-12-18T09:00:00Z' }], ticket: 'PMT-31' }), 'its plan launch ran at 2026-12-18 09:00');
  // A launch about the ticket's document (Vera's check, Tess's writing) isn't its start.
  assert.equal(startedWhy({ events: [], lines: [{ event: 'agent_run', item: 'PMT-31', step: 'check', ts: '2026-12-18T09:00:00Z' }, { event: 'agent_run', item: 'PMT-31', step: 'write' }], ticket: 'PMT-31' }), null);
  const after = await tty(['judge', 'PMT-31'], f.io);
  assert.equal(after.code, EXIT.BLOCKED);
  assert.match(after.err, /PMT-31 has started \(it moved to in-progress\): a ticket is marked judged before its first plan launch only/);
  assert.match(after.err, /it is judged already, and stays so: a stop or a drop counts as a fail/);
  assert.equal(journal(store).filter((e) => e.type === 'judged_marked').length, 2);
});

test('56d-1: an epic marks each of its tickets; one started refuses all of them', async () => {
  const f = epicRepo({ docs: epicDocs() });
  const r = await tty(['judge', 'BKT-50', '--docs'], f.io);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.match(r.out, /^judged: BKT-51, BKT-52, BKT-53 \(epic BKT-50\), mode docs/);
  assert.deepEqual([...judgedNow(journal(f.store))], [['BKT-51', 'docs'], ['BKT-52', 'docs'], ['BKT-53', 'docs']]);
  const g = epicRepo({ docs: epicDocs() });
  started(g.store, 'BKT-52');
  const refused = await tty(['judge', 'BKT-50'], g.io);
  assert.equal(refused.code, EXIT.BLOCKED);
  assert.match(refused.err, /BKT-52 has started/);
  assert.equal(journal(g.store).filter((e) => e.type === 'judged_marked').length, 0);
});

test('56d-1: a skip only before the start, with its reason; a stop or a drop after the start is a fail, never a skip', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  assert.equal((await tty(['judge', '--skip', 'PMT-31', 'not judged'], f.io)).code, EXIT.USAGE, 'not judged yet');
  await tty(['judge', 'PMT-31'], f.io);
  assert.equal((await tty(['judge', '--skip', 'PMT-31'], f.io)).code, EXIT.USAGE, 'no reason');
  const s = await tty(['judge', '--skip', 'PMT-31', 'the backlog changed\nsecond line'], f.io);
  assert.equal(s.code, EXIT.OK, s.err);
  assert.match(s.out, /^skipped: PMT-31 is no longer judged, from your terminal/);
  assert.deepEqual(journal(store).filter((e) => e.type === 'judged_skip').map((e) => [e.ticket, e.reason]), [['PMT-31', 'the backlog changed second line']]);
  assert.equal(judgedNow(journal(store)).has('PMT-31'), false);
  assert.equal(judgedMarks(journal(store)).get('PMT-31').skipped.reason, 'the backlog changed second line');
  // Marked again, then started: the skip is refused, and the report counts the stop as a fail.
  await tty(['judge', 'PMT-31'], f.io);
  started(store);
  const refused = await tty(['judge', '--skip', 'PMT-31', 'too hard'], f.io);
  assert.equal(refused.code, EXIT.BLOCKED);
  assert.match(refused.err, /a judged ticket can't be skipped after it starts; a stop or a drop counts as a fail/);
  appendEvent(store, { type: 'status_written', by: 'script', ticket: 'PMT-31', state: 'blocked', park_reason: 'repeat' });
  let row = judgedModel({ events: journal(store) }).tickets[0];
  assert.deepEqual([row.result, row.why], ['open', 'parked'], 'parked: not merged, a fail if it never merges');
  appendEvent(store, { type: 'status_written', by: 'script', ticket: 'PMT-31', state: 'dropped' });
  row = judgedModel({ events: journal(store) }).tickets[0];
  assert.deepEqual([row.result, row.why], ['fail', 'dropped']);
});

test('56d-4: a note on a judged ticket (one line, kept in the journal); refused on one not judged', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  assert.equal((await tty(['judge', '--note', 'PMT-31', 'read src/run'], f.io)).code, EXIT.USAGE);
  await tty(['judge', 'PMT-31'], f.io);
  const r = await tty(['judge', '--note', 'PMT-31', 'looked at src/run/drive.js\tto find the stop'], f.io);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.match(r.out, /^noted: an intervention on PMT-31, from your terminal \(seq \d+\)\n/);
  assert.deepEqual(journal(store).filter((e) => e.type === 'judged_note').map((e) => [e.by, e.ticket, e.line]), [['script', 'PMT-31', 'looked at src/run/drive.js to find the stop']]);
  assert.equal(judgedModel({ events: journal(store) }).tickets[0].interventions, 1);
  for (const bad of [['judge', '--note', 'PMT-31'], ['judge', '--note', 'PMT-31', ' '], ['judge', '--skip', '--note', 'PMT-31', 'x'], ['judge', 'PMT-31', '--docs', '--note', 'x'], ['judge', 'PMT-31', 'extra'], ['judge']]) assert.equal((await tty(bad, f.io)).code, EXIT.USAGE, bad.join(' '));
});

test('56d-4: a control: --start (size, type), --done asks your minutes with MIRAI\'s estimate; done only in your terminal', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  let t = Date.parse('2026-12-18T09:00:00Z');
  const now = () => new Date(t);
  const r = await tty(['judge', '--control', 'c1-button', '--start', '--size', 'S', '--type', 'ui'], f.io);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.match(r.out, /control c1-button started, from your terminal \(seq \d+\); when it is done, in your terminal: mirai judge --control c1-button --done/);
  assert.equal((await tty(['judge', '--control', 'c1-button', '--start'], f.io)).code, EXIT.USAGE, 'started already');
  const start = journal(store).find((e) => e.type === 'judged_control');
  t = Date.parse(start.ts) + 40 * 60_000;
  // Done, piped: refused, naming the terminal command.
  const p = await piped(f, ['judge', '--control', 'c1-button', '--done']);
  assert.equal(p.code, EXIT.NEEDS_HUMAN);
  assert.match(p.err, /in your terminal: mirai judge --control c1-button --done/);
  // Your commits and session messages at +3, +6, +30, +33 min: the 24-minute gap is cut → 3+3+3+7 = 16.
  const s0 = Date.parse(start.ts);
  const controlTouches = (from, to) => [3, 6, 30, 33].map((m) => s0 + m * 60_000).filter((x) => x >= from && x <= to);
  const d = await tty(['judge', '--control', 'c1-button', '--done'], f.io, ['', '12'], { now, controlTouches });
  assert.equal(d.code, EXIT.OK, d.err);
  assert.match(d.out, /control c1-button: your hands-on minutes\? MIRAI's estimate: 16: your minutes can't be skipped/);
  assert.match(d.out, /recorded: control c1-button, your 12 min \(MIRAI's estimate 16\)\n/);
  const lines = journal(store).filter((e) => e.type === 'judged_control');
  assert.deepEqual(lines.map((e) => [e.name, e.phase, e.size, e.kind, e.minutes, e.estimate]), [['c1-button', 'start', 'S', 'ui', undefined, undefined], ['c1-button', 'done', 'S', 'ui', 12, 16]]);
  const time = journal(store).find((e) => e.type === 'judged_time');
  assert.deepEqual([time.control, time.ticket, time.minutes, time.estimate, time.asked], ['c1-button', undefined, 12, 16, 'control']);
  assert.deepEqual(judgedModel({ events: journal(store) }).controls, [{ name: 'c1-button', size: 'S', kind: 'ui', minutes: 12, estimate: 16, gap_flag: false, done: true }]);
  for (const bad of [['judge', '--control', 'Bad Name', '--start'], ['judge', '--control', 'c2', '--start', '--done'], ['judge', '--control', 'c2'], ['judge', '--control', 'c2', '--start', '--size', 'XL'], ['judge', '--control', 'c2', '--start', 'PMT-31'], ['judge', 'PMT-31', '--start']]) assert.equal((await tty(bad, f.io)).code, EXIT.USAGE, bad.join(' '));
  assert.equal((await tty(['judge', '--control', 'c9', '--done'], f.io)).code, EXIT.USAGE, 'never started');
});

test('57-58 (F194): a control\'s estimate is at least 1 minute when a session or commit was found; with none it says "none found", no estimate, no gap flag', async () => {
  const { controlEstimate } = await import('../../src/judge/control.js');
  const s0 = Date.parse('2026-12-19T09:00:00Z');
  // An 8-second session: 1, never 0.
  assert.equal(controlEstimate({ store: null, from: s0, to: s0 + 8_000, touches: () => [s0 + 2_000, s0 + 6_000] }), 1);
  assert.equal(controlEstimate({ store: null, from: s0, to: s0 + 3 * 60 * 60_000, touches: () => [] }), null);
  const f = await approvedTicket();
  const store = openStore(f.io);
  let t = Date.parse('2026-12-19T09:00:00Z');
  const now = () => new Date(t);
  assert.equal((await tty(['judge', '--control', 'c2-none', '--start'], f.io)).code, EXIT.OK);
  t = Date.parse(journal(store).find((e) => e.type === 'judged_control').ts) + 30 * 60_000;
  const d = await tty(['judge', '--control', 'c2-none', '--done'], f.io, ['6'], { now, controlTouches: () => [] });
  assert.equal(d.code, EXIT.OK, d.err);
  assert.match(d.out, /MIRAI's estimate: none found: /);
  assert.match(d.out, /recorded: control c2-none, your 6 min \(MIRAI's estimate none found\)\n/);
  const done = journal(store).filter((e) => e.type === 'judged_control').at(-1);
  assert.equal(done.estimate, undefined);
  assert.deepEqual(judgedModel({ events: journal(store) }).controls.at(-1), { name: 'c2-none', size: null, kind: null, minutes: 6, estimate: null, gap_flag: null, done: true });
  // An 8-second session through the command: 1.
  assert.equal((await tty(['judge', '--control', 'c3-short', '--start'], f.io)).code, EXIT.OK);
  const s3 = Date.parse(journal(store).filter((e) => e.type === 'judged_control').at(-1).ts);
  t = s3 + 8_000;
  const e = await tty(['judge', '--control', 'c3-short', '--done'], f.io, ['6'], { now, controlTouches: () => [s3 + 4_000] });
  assert.match(e.out, /MIRAI's estimate: 1: /);
});

test('56d-1: piped, outside a terminal and a session, a mark is refused like any command that needs you', async () => {
  const f = await approvedTicket();
  const p = await piped(f, ['judge', 'PMT-31']);
  assert.equal(p.code, EXIT.NEEDS_HUMAN);
  assert.match(p.err, /needs you, in a real terminal/);
  assert.deepEqual(journal(openStore(f.io)).filter((e) => e.type === 'judged_marked'), []);
});
