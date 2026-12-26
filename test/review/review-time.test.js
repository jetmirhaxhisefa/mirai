import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PassThrough } from 'node:stream';

import reviewMrCmd from '../../src/cli/commands/review-mr.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { createPrompter } from '../../src/cli/tty.js';
import { reviewPath } from '../../src/agent/review.js';
import { findingFingerprint } from '../../src/findings/findings.js';
import { installHooks } from '../../src/hooks/install.js';
import { COMMANDS } from '../../src/mcp/tools/commands.js';
import { packetData, packetText } from '../../src/review/packet.js';
import { IDLE_MINUTES, mrReviewTime, mrTimeline, reviewClock, reviewTimeOf, reviewTimeText, sessionTime } from '../../src/review/review-time.js';
import { sentBacksOf } from '../../src/sendback/record.js';
import { branchKeys } from '../../src/sign/keys.js';
import { appendEvent, readJournal } from '../../src/store/journal.js';
import { needsTest } from '../helpers/needs.js';
import { installed } from '../tests/run-fixture.js';
import { shipped, term } from './host-stand-in.js';

// Unit 48 (T3, T4): review-mr's block of Rex's unnecessary-code and test-scope findings, your marks
// (a, d, s) and the offer to send back the ones you agreed with; your review time per session. No
// network, no model: unit 29d's stand-in gh, and a stand-in drive after the send-back's signed move.

const launchTest = needsTest('macos', 'an agent launch: its scratch folder is macOS\'s /private/tmp (src/launch/strict.js; P01)');
const MIN = 60_000;

// ---- T4: the timer, from key times ----

test('48 T4: a session from scripted key times: a gap over the idle limit is left out whole; the decision ends it', () => {
  assert.equal(IDLE_MINUTES, 5);
  // Opened at 0; keys at 1, 2 and 9 min (a 7-minute gap: idle); the decision at 10.
  assert.deepEqual(sessionTime({ start: 0, keys: [1 * MIN, 2 * MIN, 9 * MIN], end: 10 * MIN }), { active_seconds: 180, idle_seconds: 420, keys: 3 });
  // Exactly the limit still counts; a custom limit.
  assert.deepEqual(sessionTime({ start: 0, keys: [5 * MIN], end: 5 * MIN }), { active_seconds: 300, idle_seconds: 0, keys: 1 });
  assert.deepEqual(sessionTime({ start: 0, keys: [3 * MIN], end: 3 * MIN, idleMinutes: 2 }), { active_seconds: 0, idle_seconds: 180, keys: 1 });
  // The clock: now() read at the start (or given), at each key and at the stop; stop() once.
  const times = [0, 30_000, 8 * MIN, 9 * MIN];
  const clock = reviewClock({ now: () => new Date(times.shift()) });
  clock.key();
  clock.key();
  const t = clock.stop();
  assert.deepEqual(t, { active_seconds: 90, idle_seconds: 450, keys: 2 });
  clock.key();
  assert.deepEqual(clock.stop(), t, 'stopped once');
  assert.equal(reviewTimeText(750), '12 min 30 s');
  assert.equal(reviewTimeText(45), '45 s');
});

test('48 T4: a ticket\'s review time: its sessions summed until the merge; so far while open; none is incomplete, never 0', () => {
  const head = 'a'.repeat(40);
  const line = (seq, o) => ({ seq, type: 'review_time', ticket: 'T-1', head, idle_seconds: 0, keys: 1, idle_minutes: 5, ended: 'later', ...o });
  const events = [line(3, { active_seconds: 100 }), line(5, { active_seconds: 50, idle_seconds: 600 })];
  assert.deepEqual(reviewTimeOf(events, 'T-1'), { seconds: 150, idle_seconds: 600, sessions: 2, merged: false });
  const merged = [...events, { seq: 6, type: 'mr_merged', ticket: 'T-1', target: 'integration' }, line(7, { active_seconds: 999 })];
  assert.deepEqual(reviewTimeOf(merged, 'T-1'), { seconds: 150, idle_seconds: 600, sessions: 2, merged: true });
  assert.equal(reviewTimeOf(events, 'T-2'), null, 'no session: incomplete');
});

test('48 T4/T5: the journal events: review_time is MIRAI\'s with every field; finding_mark is yours, signed, its kind its category\'s', async () => {
  const f = installed();
  const { openStore } = await import('../../src/store/home.js');
  const store = openStore({ cwd: f.root, env: f.env });
  const rt = { type: 'review_time', by: 'script', ticket: 'T-1', mr: 4, head: 'b'.repeat(40), active_seconds: 120, idle_seconds: 0, keys: 3, idle_minutes: 5, ended: 'merge' };
  appendEvent(store, rt);
  for (const k of ['head', 'active_seconds', 'idle_seconds', 'keys', 'idle_minutes', 'ended']) {
    const { [k]: _gone, ...rest } = rt;
    assert.throws(() => appendEvent(store, rest), new RegExp(`${k} is required`), k);
  }
  assert.throws(() => appendEvent(store, { ...rt, by: 'human' }), /written only by MIRAI itself/);
  assert.throws(() => appendEvent(store, { ...rt, ended: 'merged' }), /ended must be one of/);
  const mark = { type: 'finding_mark', by: 'script', ticket: 'T-1', finding: 'U1', fingerprint: 'c'.repeat(64), category: 'unnecessary', kind: 'unused', mark: 'agree', review: 1, round: 1, sent_back: true };
  assert.throws(() => appendEvent(store, { ...mark, by: 'human' }), /signing key/, 'yours: signed');
  assert.throws(() => appendEvent(store, { ...mark, kind: 'level-too-high' }), /one of its category's/);
  assert.throws(() => appendEvent(store, { ...mark, mark: 'disagree' }), /only a finding you agreed with is sent back/);
  assert.throws(() => appendEvent(store, { ...mark, category: 'correctness' }), /category must be one of/);
  const { sent_back: _s, ...noSent } = mark;
  assert.throws(() => appendEvent(store, noSent), /sent_back is required/);
  assert.equal(readJournal(store).events.filter((e) => e.type === 'review_time').length, 1);
});

// ---- The one-key reader (Scope 5) ----

test('48: one key in a real terminal: raw, no Enter, every key seen, the line reader set aside and given back with what was typed past it', async () => {
  const stdin = new PassThrough();
  stdin.isTTY = true;
  const modes = [];
  stdin.setRawMode = (m) => modes.push(m);
  let out = '';
  const p = createPrompter({ stdin, stdout: { isTTY: true, write: (s) => (out += s) } });
  setTimeout(() => stdin.write('first\n'), 5);
  assert.equal(await p.ask('q1? '), 'first');
  setTimeout(() => stdin.write('x'), 5);
  setTimeout(() => stdin.write('dA'), 15);
  const seen = [];
  assert.equal(await p.key('k? ', ['a', 'd', 's'], { onKey: (k) => seen.push(k) }), 'd');
  assert.deepEqual(seen, ['x', 'd'], 'an ignored key is still a key pressed');
  setTimeout(() => stdin.write('fter\n'), 5);
  assert.equal(await p.ask('q2? '), 'After', 'what was typed past the key goes to the next line');
  assert.deepEqual(modes, [true, false]);
  assert.equal(out, 'q1? k? d\nq2? ');
  // Ctrl-C stops.
  setTimeout(() => stdin.write('\u0003'), 5);
  await assert.rejects(p.key('k? ', ['a']), (e) => e.exitCode === EXIT.INTERRUPTED);
  p.close();
});

// ---- T3: the block, the marks, the offer (and T4 through review-mr) ----

// The shipped ticket's review with Rex's unnecessary and test-scope findings added (follow-ups).
function seed(f) {
  const path = reviewPath(f.store, 'PMT-31', 1);
  const rec = JSON.parse(readFileSync(path, 'utf8'));
  const add = [
    { id: 'U1', severity: 'should-fix', category: 'unnecessary', kind: 'unused', file: 'app/Team.php', line: 2, symbol: 'helper', claim: 'helper() is never called.' },
    { id: 'U2', severity: 'nit', category: 'unnecessary', kind: 'outside-plan', file: 'app/Other.php', line: 7, claim: 'A change the plan doesn\'t name.' },
    { id: 'T1', severity: 'should-fix', category: 'test-scope', kind: 'level-too-high', claim: 'An e2e test for one function\'s logic.' },
  ].map((x) => ({ ...x, fingerprint: findingFingerprint(x), downgraded: false }));
  rec.findings = [...(rec.findings ?? []), ...add];
  rec.followups = [...(rec.followups ?? []), 'U1', 'U2', 'T1'];
  writeFileSync(path, `${JSON.stringify(rec, null, 2)}\n`);
  return add;
}
// A clock for io.now: each call the next time (minutes after the first).
const clockOf = (minutes) => {
  const list = [...minutes];
  const t0 = Date.UTC(2026, 10, 29, 9, 0, 0);
  return () => new Date(t0 + (list.length > 1 ? list.shift() : list[0]) * MIN);
};
const journal = (f) => readJournal(f.store, { keys: branchKeys(f.store.checkout, f.store.branch, f.store.gitEnv) }).events;

launchTest('48 T3: the block: unnecessary code and test scope each their own, one finding per line with kind, file and line; --json gives them structured; from your session it only shows', async () => {
  const f = await shipped();
  seed(f);
  const d = packetData({ cwd: f.root, env: f.env, ticket: 'PMT-31', hostOf: f.hostOf });
  assert.deepEqual(d.review.followups.filter((x) => x.kind).map((x) => [x.id, x.category, x.kind, x.file, x.line]), [['U1', 'unnecessary', 'unused', 'app/Team.php', 2], ['U2', 'unnecessary', 'outside-plan', 'app/Other.php', 7], ['T1', 'test-scope', 'level-too-high', null, null]]);
  assert.ok(d.review.followups.every((x) => /^[0-9a-f]{64}$/.test(x.fingerprint)));
  const text = packetText(d);
  assert.match(text, /^Review 1 .* 0 follow-ups, 3 on unnecessary code or test scope$/m);
  assert.match(text, /^Unnecessary code \(the reviewer's, never blocking: yours to judge\)\n {2}U1 unused {2}app\/Team\.php:2 {2}helper\(\) is never called\.\n {2}U2 outside-plan {2}app\/Other\.php:7 {2}A change the plan doesn't name\.$/m);
  assert.match(text, /^Test scope \(the reviewer's, never blocking: yours to judge\)\n {2}T1 level-too-high {2}no file {2}An e2e test for one function's logic\.$/m);
  // --json: the follow-ups as findings.
  let out = '';
  assert.equal(await reviewMrCmd.run({ positionals: ['PMT-31'], values: { json: true } }, { cwd: f.root, env: f.env, stdin: { isTTY: false }, stdout: { isTTY: false, write: (s) => (out += s) }, hostOf: f.hostOf }), EXIT.OK);
  const j = JSON.parse(out);
  assert.deepEqual(Object.keys(j.review.followups[0]).sort(), ['category', 'claim', 'file', 'fingerprint', 'id', 'kind', 'line']);
  // From your session: the block shows, no mark is asked, nothing is timed or written.
  const before = journal(f).length;
  out = '';
  assert.equal(await reviewMrCmd.run({ positionals: ['PMT-31'], values: {} }, { cwd: f.root, env: f.env, stdin: { isTTY: false }, stdout: { isTTY: false, write: (s) => (out += s) }, hostOf: f.hostOf }), EXIT.OK);
  assert.match(out, /Unnecessary code/);
  assert.doesNotMatch(out, /\[a\]gree/);
  assert.equal(journal(f).length, before);
});

launchTest('48 T3/T4: a, d, s; yes to the offer: 46\'s send back with the agreed one as a signed reviewer finding (its id and kind); your marks signed, sent_back on the agreed one; the session timed', async () => {
  const f = await shipped();
  seed(f);
  installHooks({ store: f.store, env: f.env, node: process.execPath, launcher: fileURLToPath(new URL('../../bin/launch.js', import.meta.url)) });
  const drives = [];
  const drive = async (o) => {
    drives.push(o);
    return { outcome: 'finished', steps: [], mr: null, notes: [] };
  };
  // Opened at 0; a at 1, d at 2, s at 9 (a 7-minute gap: idle), y at 10.
  const now = clockOf([0, 1, 2, 9, 10, 10]);
  const r = await term(reviewMrCmd, f, ['PMT-31'], ['a', 'd', 's', 'y', '', 'not needed', 'PMT-31'], {}, { now, drive, preflight: null });
  assert.equal(r.code, EXIT.OK, `${r.err?.message}\n${r.out}`);
  assert.match(r.out, /\[a\]gree {2}\[d\]isagree {2}\[s\]kip {2}\(\[q\]uit\)/);
  assert.match(r.out, /send back with the 1 you agreed with\? \[y\/N\]/);
  assert.match(r.out, /with the reviewer's 1 finding you agreed with/);
  assert.match(r.out, /U1 \(the reviewer's unnecessary, unused; you agreed\) app\/Team\.php:2: helper\(\) is never called\./);
  assert.equal(drives.length, 1, 'then the run (a stand-in here)');
  // The send-back: the agreed finding as a reviewer finding, its id and kind kept.
  const [s] = sentBacksOf(f.store, 'PMT-31');
  assert.deepEqual(s.record.findings.map((x) => [x.id, x.source, x.category, x.kind, x.file, x.line]), [['U1', 'reviewer', 'unnecessary', 'unused', 'app/Team.php', 2]]);
  const events = journal(f);
  const sent = events.find((e) => e.type === 'ticket_sent_back');
  assert.deepEqual([sent.by, sent.findings, sent.reviewer], ['human', ['U1'], ['U1']]);
  // Your marks: signed, the agreed one sent back; the skipped one not marked.
  const marks = events.filter((e) => e.type === 'finding_mark');
  assert.deepEqual(marks.map((e) => [e.by, Boolean(e.signature), e.finding, e.category, e.kind, e.mark, e.review, e.round, e.sent_back]), [
    ['human', true, 'U1', 'unnecessary', 'unused', 'agree', 1, 1, true],
    ['human', true, 'U2', 'unnecessary', 'outside-plan', 'disagree', 1, 1, false],
  ]);
  assert.ok(marks.every((e) => e.seq > sent.seq), 'signed after the send-back\'s move');
  assert.equal(marks[0].fingerprint, findingFingerprint({ file: 'app/Team.php', symbol: 'helper' }));
  // The session: 3 minutes active (0→1→2, 9→10), the 7-minute gap left out, 4 keys, ended in a send-back.
  const t = events.filter((e) => e.type === 'review_time');
  assert.equal(t.length, 1);
  assert.deepEqual([t[0].by, t[0].ticket, t[0].mr, t[0].active_seconds, t[0].idle_seconds, t[0].keys, t[0].idle_minutes, t[0].ended], ['script', 'PMT-31', 1, 180, 420, 4, 5, 'send-back']);
  assert.equal(t[0].head, f.gh.read().prs[0].headRefOid);
  assert.ok(t[0].seq < sent.seq, 'the session ends at your decision');
});

launchTest('48 T3/T4: no to the offer: your marks signed, nothing sent back, the usual decision; a second session doesn\'t ask again; the sessions add up until the merge', async () => {
  const f = await shipped();
  seed(f);
  // Session 1: d on U1, a on U2, s on T1; N; later; the marks' own confirmation (K-1: later signs nothing else).
  const r1 = await term(reviewMrCmd, f, ['PMT-31'], ['d', 'a', 's', 'n', 'l', 'PMT-31'], {}, { now: clockOf([0, 1, 2, 3, 4, 6, 6]) });
  assert.equal(r1.code, EXIT.OK, `${r1.err?.message}\n${r1.out}`);
  assert.match(r1.out, /your 2 marks on the reviewer's findings, signed with your key/);
  assert.match(r1.out, /Decide: \[m\]erge {2}\[s\]end back {2}\[l\]ater {2}\[q\]uit[^]*your 2 marks/);
  assert.match(r1.out, /left as it is/);
  let events = journal(f);
  assert.equal(events.some((e) => e.type === 'ticket_sent_back'), false);
  assert.deepEqual(events.filter((e) => e.type === 'finding_mark').map((e) => [e.finding, e.mark, e.sent_back]), [['U1', 'disagree', false], ['U2', 'agree', false]]);
  const s1 = events.filter((e) => e.type === 'review_time');
  assert.deepEqual(s1.map((e) => [e.active_seconds, e.idle_seconds, e.keys, e.ended]), [[360, 0, 5, 'later']]);
  assert.deepEqual(reviewTimeOf(events, 'PMT-31'), { seconds: 360, idle_seconds: 0, sessions: 1, merged: false }, 'so far');

  // Session 2: the marks show and aren't asked again; the skipped one is (skipped again); merge.
  const r2 = await term(reviewMrCmd, f, ['PMT-31'], ['s', 'm', 'PMT-31'], {}, { now: clockOf([0, 1, 2, 2]) });
  assert.equal(r2.code, EXIT.OK, `${r2.err?.message}\n${r2.out}\n${r1.out}`);
  assert.match(r2.out, /U1 unused {2}app\/Team\.php:2 {2}helper\(\) is never called\. {2}\[you: disagree\]/);
  assert.match(r2.out, /\(\[q\]uit\)\n {2}T1 level-too-high {2}no file {2}An e2e test for one function's logic\. {2}\n/, 'only the unmarked one is asked');
  events = journal(f);
  const s2 = events.filter((e) => e.type === 'review_time');
  assert.deepEqual(s2.map((e) => e.ended), ['later', 'merge']);
  const merged = events.find((e) => e.type === 'mr_merged');
  assert.ok(s2[1].seq < merged.seq);
  assert.deepEqual(reviewTimeOf(events, 'PMT-31'), { seconds: 480, idle_seconds: 0, sessions: 2, merged: true });
  // T6: the run's report shows it, until the merge.
  const { runReportData } = await import('../../src/reports/run-report.js');
  const { renderRunReport } = await import('../../src/reports/render.js');
  const data = await runReportData({ cwd: f.root, env: f.env, redTeam: async () => ({ state: 'green' }) });
  assert.deepEqual(data.tickets.find((k) => k.ticket === 'PMT-31').review_time, { state: 'final', seconds: 480, sessions: 2 });
  assert.match(renderRunReport(data, { format: 'text' }), /Your review time: 8 min over 2 sessions, until the merge/);
});

test('48 T7: review-mr from your session stays on the session list (read-only); the marks need your terminal', () => {
  assert.deepEqual(COMMANDS['review-mr'].argv({ ticket: 'PMT-31', json: true }), ['review-mr', 'PMT-31', '--json']);
  assert.deepEqual(COMMANDS['review-mr'].flags, ['diff', 'json']);
});

// ---- Jet's answers K-1, K-2, K-3 (T3) ----

launchTest('48 K-1: marks, N, then merge: the marks are signed with the merge\'s own confirmation, no extra prompt', async () => {
  const f = await shipped();
  seed(f);
  const r = await term(reviewMrCmd, f, ['PMT-31'], ['a', 'd', 's', 'n', 'm', 'PMT-31']);
  assert.equal(r.code, EXIT.OK, `${r.err?.message}\n${r.out}`);
  assert.equal((r.out.match(/type PMT-31 to confirm/g) ?? []).length, 1, 'one confirmation: the merge\'s');
  assert.doesNotMatch(r.out, /your 2 marks/);
  const events = journal(f);
  const marks = events.filter((e) => e.type === 'finding_mark');
  assert.deepEqual(marks.map((e) => [e.by, Boolean(e.signature), e.finding, e.mark, e.sent_back]), [['human', true, 'U1', 'agree', false], ['human', true, 'U2', 'disagree', false]]);
  const approval = events.find((e) => e.type === 'approval' && e.kind === 'merge');
  const merged = events.find((e) => e.type === 'mr_merged');
  assert.ok(marks.every((e) => e.seq < approval.seq && e.seq < merged.seq), 'signed at the merge\'s confirmation, before it merges');
  assert.equal(events.find((e) => e.type === 'review_time').ended, 'merge');
});

launchTest('48 K-2: a yes send-back abandoned before its signature asks once to sign the marks alone (sent_back false); refused too, they\'re lost and said so', async () => {
  const f = await shipped();
  seed(f);
  installHooks({ store: f.store, env: f.env, node: process.execPath, launcher: fileURLToPath(new URL('../../bin/launch.js', import.meta.url)) });
  // y; no finding of yours; a note; the send-back's confirmation typed wrong until it gives up (58j: five times); then the marks' own.
  const wrong = (key) => Array(5).fill(key);
  const r = await term(reviewMrCmd, f, ['PMT-31'], ['a', 'd', 's', 'y', '', 'not needed', ...wrong('PMT-99'), 'PMT-31'], {}, { preflight: null });
  assert.notEqual(r.code, EXIT.OK);
  assert.match(r.out, /note: no send-back was made\n[^]*your 2 marks on the reviewer's findings, signed with your key/);
  let events = journal(f);
  assert.equal(events.some((e) => e.type === 'ticket_sent_back'), false);
  assert.deepEqual(events.filter((e) => e.type === 'finding_mark').map((e) => [e.finding, e.mark, e.sent_back]), [['U1', 'agree', false], ['U2', 'disagree', false]]);
  // Refused too: lost, and said.
  const g = await shipped();
  seed(g);
  installHooks({ store: g.store, env: g.env, node: process.execPath, launcher: fileURLToPath(new URL('../../bin/launch.js', import.meta.url)) });
  const r2 = await term(reviewMrCmd, g, ['PMT-31'], ['a', 's', 's', 'y', '', 'not needed', ...wrong('PMT-99'), ...wrong('PMT-98')], {}, { preflight: null });
  assert.notEqual(r2.code, EXIT.OK);
  assert.match(r2.out, /note: your marks weren't kept/);
  events = journal(g);
  assert.equal(events.some((e) => e.type === 'finding_mark'), false);
  assert.equal(events.find((e) => e.type === 'review_time').ended, 'send-back');
});

launchTest('48 K-3: in a real terminal the decision is one key, without Enter; another key is ignored', async () => {
  const f = await shipped();
  const stdin = new PassThrough();
  stdin.isTTY = true;
  const modes = [];
  stdin.setRawMode = (m) => modes.push(m);
  let out = '';
  const io = { cwd: f.root, env: f.env, stdin, stdout: { isTTY: true, write: (s) => (out += s) }, hostOf: f.hostOf };
  const running = reviewMrCmd.run({ positionals: ['PMT-31'], values: {} }, io);
  setTimeout(() => stdin.write('xl'), 0);
  assert.equal(await running, EXIT.OK);
  assert.match(out, /Decide: \[m\]erge {2}\[s\]end back {2}\[l\]ater {2}\[q\]uit l\nleft as it is/);
  assert.deepEqual(modes, [true, false]);
  const t = journal(f).find((e) => e.type === 'review_time');
  assert.deepEqual([t.keys, t.ended], [2, 'later']);
});

// Unit 56 (56-11, C5): an epic MR's review time is its own sessions plus its tickets', until the
// epic merged; an MR with no timed session is incomplete (null), never 0; the timeline is an upper
// bound, labelled so.
test('56-11: an epic MR with 2 epic sessions and 3 ticket sessions → their sum; untimed → null; the upper bound from the timeline', () => {
  let seq = 0;
  const at = (min) => new Date(Date.parse('2026-12-13T09:00:00Z') + min * 60_000).toISOString();
  const ev = (min, e) => ({ seq: ++seq, ts: at(min), ...e });
  const rt = (min, ticket, active) => ev(min, { type: 'review_time', by: 'script', ticket, head: 'a'.repeat(40), active_seconds: active, idle_seconds: 5, keys: 3, idle_minutes: 5, ended: 'later' });
  const events = [
    ev(0, { type: 'mr_opened', by: 'script', item: 'SAMPLE-E1', head: 'b'.repeat(40), target: 'main', number: 40 }),
    ev(1, { type: 'landed', by: 'machine', ticket: 'SAMPLE-91', epic: 'SAMPLE-E1', head: 'c'.repeat(40) }),
    ev(1, { type: 'mr_merged', by: 'script', ticket: 'SAMPLE-91', target: 'epic', epic: 'SAMPLE-E1' }),
    ev(2, { type: 'mr_merged', by: 'script', ticket: 'SAMPLE-92', target: 'epic', epic: 'SAMPLE-E1' }),
    rt(3, 'SAMPLE-91', 60), rt(4, 'SAMPLE-91', 30), rt(5, 'SAMPLE-92', 45),
    ev(6, { type: 'ticket_reviewed', by: 'human', ticket: 'SAMPLE-91', head: 'c'.repeat(40), answered_after_s: 400 }),
    ev(7, { type: 'ticket_reviewed', by: 'human', ticket: 'SAMPLE-92', head: 'd'.repeat(40), answered_after_s: 120 }),
    rt(8, 'SAMPLE-E1', 90), rt(9, 'SAMPLE-E1', 15),
    rt(9, 'OTHER-1', 999),
    ev(60, { type: 'mr_merged', by: 'script', ticket: 'SAMPLE-91', target: 'integration', epic: 'SAMPLE-E1' }),
    ev(60, { type: 'mr_merged', by: 'script', ticket: 'SAMPLE-92', target: 'integration', epic: 'SAMPLE-E1' }),
    ev(60, { type: 'epic_merged', by: 'script', epic: 'SAMPLE-E1' }),
    rt(61, 'SAMPLE-E1', 500),
  ];
  const sum = 60 + 30 + 45 + 90 + 15;
  assert.deepEqual(mrReviewTime(events, { epic: 'SAMPLE-E1' }), { seconds: sum, idle_seconds: 25, sessions: 5, merged: true });
  assert.deepEqual(mrReviewTime(events, { epic: 'SAMPLE-E1', tickets: ['SAMPLE-91', 'SAMPLE-92'] }), { seconds: sum, idle_seconds: 25, sessions: 5, merged: true });
  // Before the epic merged: the time so far.
  assert.deepEqual(mrReviewTime(events.slice(0, 11), { epic: 'SAMPLE-E1' }).merged, false);
  // Untimed: incomplete, never 0.
  assert.equal(mrReviewTime(events.filter((e) => e.type !== 'review_time'), { epic: 'SAMPLE-E1' }), null);
  assert.equal(mrReviewTime(events, { ticket: 'SAMPLE-93' }), null);
  // A ticket MR is reviewTimeOf.
  assert.deepEqual(mrReviewTime(events, { ticket: 'OTHER-1' }), reviewTimeOf(events, 'OTHER-1'));
  // The timeline: opened → merged (60 min) and the longest answered_after_s of its tickets.
  assert.deepEqual(mrTimeline(events, 'SAMPLE-E1'), { label: 'upper bound', key: 'SAMPLE-E1', epic: true, opened_to_merged_s: 3600, answered_after_s: 400, merged: true });
  assert.equal(mrTimeline(events.slice(0, 11), 'SAMPLE-E1').opened_to_merged_s, null, 'not merged yet');
});
