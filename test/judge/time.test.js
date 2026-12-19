import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { Readable } from 'node:stream';

import { main } from '../../src/cli/main.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { mergeEpicDecided } from '../../src/cli/commands/merge.js';
import { estimateMinutes, gapFlag, readTouches, ticketEstimate, touch, touchesPath } from '../../src/judge/time.js';
import { owedTimes } from '../../src/judge/pending.js';
import { openStore } from '../../src/store/home.js';
import { appendEvent, readJournal } from '../../src/store/journal.js';
import { epicDone } from '../helpers/epic.js';
import { approvedTicket, tty } from '../proofs/fixture.js';

// Unit 56d (56d-2; A.2, A.3, A.10): your minutes and MIRAI's estimate. The estimate with idle gaps
// cut; the merge asks (an epic: per ticket) and refuses an empty answer; a merge on the host is asked
// at the next terminal command; outside a terminal the command refuses, naming the command; the gap
// flag. No network: a stand-in host. Runs on Ubuntu.

const MIN = 60_000;
const journal = (store) => readJournal(store).events;

test('56d-2: the estimate: the gaps between touches in time order, a gap over 10 minutes cut', () => {
  const t0 = Date.parse('2026-12-18T09:00:00Z');
  assert.equal(estimateMinutes([0, 2, 5, 9].map((m) => t0 + m * MIN)), 9);
  assert.equal(estimateMinutes([0, 2, 30, 31, 41, 52].map((m) => t0 + m * MIN)), 13, '28 and 11 minutes cut; 10 counts');
  assert.equal(estimateMinutes([t0 + 5 * MIN, t0, t0 + 3 * MIN]), 5, 'in time order');
  assert.equal(estimateMinutes([]), 0);
  assert.equal(estimateMinutes([t0]), 0);
});

test('56d-2: the gap flag: over max(10 min, 50% of your number)', () => {
  assert.equal(gapFlag(20, 5), true);
  assert.equal(gapFlag(20, 12), false);
  assert.equal(gapFlag(5, 14), false, 'within 10 minutes');
  assert.equal(gapFlag(5, 16), true);
  assert.equal(gapFlag(60, 31), false, 'within half of 60');
  assert.equal(gapFlag(60, 29), true);
});

test('56d-2: commands about a judged ticket are touches (times and command names only, a private file); others are not', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  let t = Date.parse('2026-12-18T09:00:00Z');
  const now = () => new Date(t);
  assert.equal((await tty(['judge', 'PMT-31'], f.io, [], { now })).code, EXIT.OK);
  assert.deepEqual(readTouches(store), [], 'not judged when it started');
  t += 2 * MIN;
  assert.equal((await tty(['judge', '--note', 'PMT-31', 'a look at the docs'], f.io, [], { now })).code, EXIT.OK);
  t += 3 * MIN;
  await tty(['status'], f.io, [], { now });
  await tty(['show', 'PMT-31'], f.io, [], { now });
  t += 4 * MIN;
  await tty(['judge', '--note', 'PMT-31', 'again'], f.io, [], { now });
  const touches = readTouches(store);
  assert.deepEqual(touches.map((x) => [x.ticket, x.command, x.at]), [['PMT-31', 'judge', 'start'], ['PMT-31', 'judge', 'end'], ['PMT-31', 'judge', 'start'], ['PMT-31', 'judge', 'end']]);
  for (const x of touches) assert.deepEqual(Object.keys(x).sort(), ['at', 'command', 'ticket', 'ts']);
  assert.equal(statSync(touchesPath(store)).mode & 0o777, 0o600);
  assert.equal(ticketEstimate(store, 'PMT-31'), 7);
  assert.doesNotMatch(readFileSync(touchesPath(store), 'utf8'), /a look at the docs/);
});

test('56d-2: an epic\'s merge asks your minutes per judged ticket with its own estimate, refusing an empty answer', async () => {
  const f = epicDone();
  for (const k of ['BKT-51', 'BKT-52']) appendEvent(f.store, { type: 'judged_marked', by: 'script', ticket: k, mode: 'mirai' });
  const t0 = Date.parse('2026-12-18T09:00:00Z');
  touch(f.store, { tickets: ['BKT-51'], command: 'approve', at: 'start', now: new Date(t0) });
  touch(f.store, { tickets: ['BKT-51'], command: 'approve', at: 'end', now: new Date(t0 + 4 * MIN) });
  touch(f.store, { tickets: ['BKT-52'], command: 'review-mr', at: 'start', now: new Date(t0) });
  touch(f.store, { tickets: ['BKT-52'], command: 'review-mr', at: 'end', now: new Date(t0 + 6 * MIN) });
  const list = ['3', 'BKT-50', '', 'abc', '12', '40'];
  const asked = [];
  const prompter = { ask: async (q) => { asked.push(q); return list.shift(); }, askHidden: async () => '', close() {} };
  let out = '';
  const io = { cwd: f.root, env: f.env, stdin: { isTTY: true }, stdout: { isTTY: true, write: (s) => (out += s) }, hostOf: () => f.host };
  assert.equal(await mergeEpicDecided('BKT-50', io, { checks: f.checks(), prompter }), EXIT.OK, out);
  assert.deepEqual(asked.slice(2), [
    'BKT-51: your hands-on minutes (plan read, approve, review, merge)? MIRAI\'s estimate: 4: ',
    'BKT-51: your hands-on minutes (plan read, approve, review, merge)? MIRAI\'s estimate: 4: ',
    'BKT-51: your hands-on minutes (plan read, approve, review, merge)? MIRAI\'s estimate: 4: ',
    'BKT-52: your hands-on minutes (plan read, approve, review, merge)? MIRAI\'s estimate: 6: ',
  ]);
  assert.match(out, /your minutes can't be skipped: type a whole number/);
  assert.match(out, /abc isn't a whole number of minutes/);
  assert.match(out, /recorded: BKT-52, your 40 min \(MIRAI's estimate 6\) · the gap is flagged/);
  const times = journal(f.store).filter((e) => e.type === 'judged_time');
  assert.deepEqual(times.map((e) => [e.by, e.ticket, e.minutes, e.estimate, e.asked]), [['script', 'BKT-51', 12, 4, 'merge'], ['script', 'BKT-52', 40, 6, 'merge']]);
  assert.ok(times[0].seq > journal(f.store).find((e) => e.type === 'epic_merged').seq, 'after the merge');
  assert.deepEqual(journal(f.store).filter((e) => e.type === 'judged_edit'), [], 'M1 as is: no reason asked');
  assert.deepEqual(owedTimes(journal(f.store)), []);
});

// PMT-31 judged, its MR #5 open; the host (a stand-in) says whether it was merged.
async function openMr() {
  const f = await approvedTicket();
  const store = openStore(f.io);
  appendEvent(store, { type: 'judged_marked', by: 'script', ticket: 'PMT-31', mode: 'mirai' });
  appendEvent(store, { type: 'mr_opened', by: 'script', ticket: 'PMT-31', head: f.git('rev-parse', 'HEAD'), target: 'main', number: 5, url: 'https://github.com/a/b/pull/5' });
  const reads = [];
  const host = (merged) => () => ({ mergedMrs: (o) => { reads.push(o); if (merged === 'fail') throw new Error('host down'); return merged ? [{ number: 5, base: 'main', mergeSha: 'b'.repeat(40) }, { number: 6, base: 'main' }] : []; } });
  return { f, store, reads, host };
}

test('56d-2: a merge on the host is asked at the next terminal command (one host read, cached); then not again', async () => {
  const { f, store, reads, host } = await openMr();
  // Not merged yet: the command runs, nothing asked; the read is cached for 5 minutes.
  let r = await tty(['status'], f.io, [], { hostOf: host(false) });
  assert.equal(r.code, EXIT.OK, r.err);
  assert.doesNotMatch(r.out, /your minutes/);
  assert.equal(reads.length, 1);
  assert.equal(reads[0].timeout, 10_000);
  r = await tty(['status'], f.io, [], { hostOf: host(true) });
  assert.equal(reads.length, 1, 'cached: the host isn\'t read again within 5 minutes');
  // Five minutes on: merged on the host. Asked first, then the command runs.
  const later = () => new Date(Date.now() + 6 * MIN);
  r = await tty(['status'], f.io, ['', '9'], { hostOf: host(true), now: later });
  assert.equal(r.code, EXIT.OK, r.err);
  assert.equal(reads.length, 2);
  assert.match(r.out, /^first, your minutes for a judged ticket merged since your last MIRAI command \(Ctrl-C: nothing runs\)\nPMT-31: your hands-on minutes \(plan read, approve, review, merge\)\? MIRAI's estimate: 0: your minutes can't be skipped/);
  assert.match(r.out, /recorded: PMT-31, your 9 min \(MIRAI's estimate 0\)\n\n/);
  assert.match(r.out, /PMT-31/, 'then the status');
  const events = journal(store);
  assert.deepEqual(events.filter((e) => e.type === 'judged_time').map((e) => [e.ticket, e.minutes, e.asked]), [['PMT-31', 9, 'next-command']]);
  const merged = events.find((e) => e.type === 'mr_merged');
  assert.deepEqual([merged.by, merged.ticket, merged.target, merged.merge_sha], ['script', 'PMT-31', 'integration', 'b'.repeat(40)]);
  r = await tty(['status'], f.io, [], { hostOf: host(true), now: later });
  assert.doesNotMatch(r.out, /your minutes/, 'asked once');
  assert.equal((await tty(['judge', '--time', 'PMT-31'], f.io, ['3'])).code, EXIT.USAGE, 'in already');
});

test('56d-2: Ctrl-C ends the command without running it; outside a terminal it refuses naming mirai judge --time; a failed host read is never a block', async () => {
  const { f, store, host } = await openMr();
  // A failed read: "not asked yet", the command runs.
  let r = await tty(['status'], f.io, [], { hostOf: host('fail') });
  assert.equal(r.code, EXIT.OK, r.err);
  appendEvent(store, { type: 'mr_merged', by: 'script', ticket: 'PMT-31', target: 'integration' });
  // The input closed at the question (Ctrl-C, Ctrl-D): nothing runs, nothing written.
  let out = '';
  let err = '';
  const closed = Readable.from([]);
  closed.isTTY = true;
  const code = await main(['status'], { stdin: closed, stdout: { isTTY: true, write: (s) => (out += s) }, stderr: { write: (s) => (err += s) }, env: f.io.env, cwd: f.io.cwd });
  assert.equal(code, EXIT.INTERRUPTED);
  assert.match(err, /the command didn't run/);
  assert.doesNotMatch(out, /tickets?:|ready-for-dev/i);
  assert.deepEqual(journal(store).filter((e) => e.type === 'judged_time'), []);
  // Piped (a script, the session's worker): refused with the command.
  const piped = async (argv) => {
    let o = '';
    let e = '';
    const c = await main(argv, { stdin: Readable.from(['']), stdout: { write: (s) => (o += s) }, stderr: { write: (s) => (e += s) }, env: f.io.env, cwd: f.io.cwd });
    return { code: c, out: o, err: e };
  };
  r = await piped(['status']);
  assert.equal(r.code, EXIT.NEEDS_HUMAN);
  assert.match(r.err, /PMT-31 was merged and your minutes aren't in yet: they are your own number, typed in your terminal/);
  assert.match(r.err, /in your terminal: mirai judge --time PMT-31/);
  // Unit 57 (57-56, F192): the hint ends with the refused command, to run again.
  assert.match(r.err, /in your terminal: mirai judge --time PMT-31; then run it again: mirai status/);
  assert.match((await piped(['show', 'PMT-31'])).err, /then run it again: mirai show PMT-31/);
  // Never asked first: judge, help, version, doctor.
  assert.equal((await piped(['version'])).code, EXIT.OK);
  assert.equal((await piped(['help'])).code, EXIT.OK);
  const t = await piped(['judge', '--time', 'PMT-31']);
  assert.equal(t.code, EXIT.NEEDS_HUMAN, 'your minutes: your terminal only');
  assert.match(t.err, /in your terminal: mirai judge --time PMT-31/);
  assert.doesNotMatch(t.err, /run it again/, 'the refused command is the minutes command itself');
  // In your terminal: mirai judge --time.
  r = await tty(['judge', '--time', 'PMT-31'], f.io, ['7']);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.match(r.out, /recorded: PMT-31, your 7 min/);
  assert.equal((await piped(['status'])).code, EXIT.OK, 'nothing owed any more');
});

test('56d-2: judge --time refuses a ticket that isn\'t merged or isn\'t judged', async () => {
  const { f } = await openMr();
  const r = await tty(['judge', '--time', 'PMT-31'], f.io, ['5'], { hostOf: () => ({ mergedMrs: () => [] }) });
  assert.equal(r.code, EXIT.USAGE);
  assert.match(r.err, /PMT-31 isn't merged yet: your minutes are asked at its merge/);
  assert.equal((await tty(['judge', '--time', 'PMT-99'], f.io, ['5'])).code, EXIT.USAGE);
});

const HANDED = { type: 'ticket_handed_over', by: 'script', ticket: 'PMT-31', branch: 'feature/PMT-31', at_sha: 'a'.repeat(40), handover_sha: 'a'.repeat(40), record_hash: `sha256:${'c'.repeat(64)}` };

test('56d-3: an edited ticket merged on the host: the next command asks the minutes, then why (as the merge would)', async () => {
  const { f, store, host } = await openMr();
  appendEvent(store, HANDED);
  const later = () => new Date(Date.now() + 6 * MIN);
  const r = await tty(['status'], f.io, ['9', 'nope', 'tests', 'the empty team case'], { hostOf: host(true), now: later });
  assert.equal(r.code, EXIT.OK, r.err);
  assert.match(r.out, /recorded: PMT-31, your 9 min/);
  assert.match(r.out, /PMT-31: M1 says handed back \(a person's code went in\); a judged ticket fails either way\. Why\?/);
  assert.match(r.out, /nope isn't one of them/);
  const events = journal(store);
  assert.deepEqual(events.filter((e) => e.type === 'judged_time').map((e) => [e.ticket, e.minutes, e.asked]), [['PMT-31', 9, 'next-command']]);
  const e = events.find((x) => x.type === 'judged_edit');
  assert.deepEqual([e.ticket, e.code, e.line], ['PMT-31', 'tests', 'the empty team case']);
  const again = await tty(['status'], f.io, [], { hostOf: host(true), now: later });
  assert.doesNotMatch(again.out, /Why\?|your minutes/, 'asked once');
});

test('56d-3: the minutes in but why still owed (M1 couldn\'t tell then): judge --time asks only why; then it is in already', async () => {
  const { f, store } = await openMr();
  appendEvent(store, HANDED);
  appendEvent(store, { type: 'mr_merged', by: 'script', ticket: 'PMT-31', target: 'integration' });
  appendEvent(store, { type: 'judged_time', by: 'script', item: 'PMT-31', ticket: 'PMT-31', minutes: 9, estimate: 4, asked: 'next-command' });
  let r = await tty(['judge', '--time', 'PMT-31'], f.io, ['style', 'one comment line']);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.doesNotMatch(r.out, /hands-on minutes/);
  assert.match(r.out, /recorded: PMT-31's edit, reason style/);
  assert.deepEqual(journal(store).filter((x) => x.type === 'judged_edit').map((x) => [x.code, x.line]), [['style', 'one comment line']]);
  r = await tty(['judge', '--time', 'PMT-31'], f.io, []);
  assert.equal(r.code, EXIT.USAGE);
  assert.match(r.err, /PMT-31's minutes are in already/);
});
