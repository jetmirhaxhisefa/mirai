import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CLAUDE, HERE, OWNER_FILES, gapLimit, needed, ownerDir, ownerFile, ownerHashes, parseSums, sha256, useMode } from '../probes/rehearsal58j/config.mjs';
import { approvalPage, askApproval, decisionsPage, firstTold, ownerTime, readApprovals, stageOf, writeApprovals } from '../probes/rehearsal58j/approvals.mjs';
import { askDecisions, homeOf, longAfter, ownMinutes } from '../probes/rehearsal58j/jet.mjs';
import { decisionStep, decisionsIn, outcomeOf, sessionMessage, understand } from '../probes/rehearsal58j/decisions.mjs';
import { localStart, setLands, signedContext } from '../probes/rehearsal58j/start.mjs';
import { count, reasonsFor, seriousOf } from '../probes/rehearsal58j/count.mjs';
import { choicesOf, verdictOf } from '../probes/rehearsal58j/finish.mjs';
import { doneLine, leaks, planLoop, planningStep } from '../probes/rehearsal58j/plan.mjs';
import { busy, loadBefore, machine, otherClaude } from '../probes/rehearsal58j/machine.mjs';
import { bounded, dryRun, readActions } from '../probes/rehearsal58j/proc.mjs';
import { judge, judgeEnd, listText, neutralList, walksOf } from '../probes/rehearsal58j/quality.mjs';
import { act, look } from '../probes/rehearsal58j/run.mjs';
import { onCommit, suiteOf } from '../probes/rehearsal58j/suite.mjs';
import { covered } from '../probes/rehearsal58j/trial/covered.mjs';
import { againstBaseline } from '../../src/baseline/compare.js';
import { spawn, spawnSync } from 'node:child_process';
import { apiCriteria, chainOf, criteriaOf, epicTip, freezeOf, pickSix, shapeOf, shapeProblems, sittingItems, ticketLines } from '../probes/rehearsal58j/shape.mjs';
import { answer, parseSheet, readDecision, readPrompt, replyFrom } from '../probes/rehearsal58j/standin.mjs';
import { onlyQuestion, readWorld, waitReasons } from '../probes/rehearsal58j/world.mjs';
import { approvePlan, bkt60, planWaits, runBkt60 } from '../helpers/bkt60.js';
import { BRIEF_READY, INTERVIEW, PRD_READY, tty } from '../helpers/docs-fixtures.js';
import { passReader } from '../helpers/reader.js';
import { veraBefore } from '../helpers/vera.js';
import { installed } from '../tests/run-fixture.js';
import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { openStore } from '../../src/store/home.js';
import { newList, readSitting, writeSitting } from '../../src/tickets/sitting.js';
import { clearAnswers } from '../../src/design/answers.js';
import { writeToken } from '../../src/sign/token.js';
import { TOKEN } from '../proofs/fixture.js';
import { readTicketStatus } from '../../src/store/tickets.js';

// The 58j proof's harness (test/probes/rehearsal58j), with stand-ins: no agent, no token, no network.
// The owner's own files stay outside the repo; the sheet here is a made-up one.

const SHEET = parseSheet(`### S-1: Colour
Covers: the colour
You decide: no
Answer: Blue, on every page.

### S-2: Limit
Covers: how many
You decide: no
Answer: At most five.

### S-3: Look
Covers: the layout
You decide: yes
Answer: You decide.

## Not on the sheet

You decide. Take your own recommendation and write it down as an assumption.
`);
const pick = (o) => ({ quote: '', entries: [], option: null, conflicts: false, ...o });

test('58j proof: the owner\'s files are the ones written down (where they are present)', () => {
  const sums = parseSums(readFileSync(join(HERE, 'owner.sha256'), 'utf8'));
  assert.deepEqual(Object.keys(sums).sort(), [...OWNER_FILES].sort());
  if (existsSync(ownerDir())) assert.deepEqual(ownerHashes(), sums);
  const dir = mkdtempSync(join(tmpdir(), 'owner-'));
  for (const f of OWNER_FILES) writeFileSync(join(dir, f), f);
  const own = Object.fromEntries(OWNER_FILES.map((f) => [f, sha256(f)]));
  assert.deepEqual(ownerHashes({ dir, sums: own }), own);
  writeFileSync(join(dir, 'idea.md'), 'changed');
  assert.throws(() => ownerHashes({ dir, sums: own }), /idea\.md/);
});

test('58j proof: the stand-in answers in the sheet\'s words only', async () => {
  const q = 'Which colour?\n- A: blue\n- B: red';
  const ok = replyFrom(q, { kind: 'question', picks: [pick({ quote: 'Which colour?', entries: ['S-1'], option: 'A' })] }, SHEET);
  assert.equal(ok.reply, 'A. Blue, on every page.');
  const none = replyFrom('And the font?', { kind: 'question', picks: [pick({ quote: 'And the font?' })] }, SHEET);
  assert.deepEqual([none.reply, none.uncovered], [SHEET.fallback, 1]);
  assert.ok(replyFrom(q, { kind: 'question', picks: [pick({ quote: 'Which size?', entries: ['S-1'] })] }, SHEET).refused, 'a quote that isn\'t there');
  assert.ok(replyFrom(q, { kind: 'question', picks: [pick({ quote: 'Which colour?', entries: ['S-9'] })] }, SHEET).refused, 'an entry that isn\'t there');
  assert.ok(replyFrom(q, { kind: 'question', picks: [pick({ quote: 'Which colour?', entries: ['S-1'], option: 'C' })] }, SHEET).refused, 'an option that isn\'t there');
  assert.equal(replyFrom('Blue everywhere. Yes?', { kind: 'confirm', picks: [] }, SHEET).reply, 'Yes.');
  assert.equal(replyFrom('A-1: red pages', { kind: 'confirm', picks: [pick({ quote: 'red pages', item: 'A-1', entries: ['S-1'], conflicts: true })] }, SHEET).reply, 'A-1: No. Blue, on every page.');
  let n = 0;
  assert.ok((await answer(q, { s: SHEET, launch: async () => { n += 1; return null; } })).refused);
  assert.equal(n, 2, 'asked once more, then it stops');
});

test('58j proof: planning steps: documents yes; the epic, a run, an unpark no', () => {
  assert.ok(planningStep('mirai approve x-prd --file docs/mirai/x/prd.md').doc);
  assert.ok(planningStep('mirai tickets x').argv);
  assert.ok(planningStep('mirai approve SAMPLE-1 --file docs/mirai/x/epic-x.md').later);
  for (const s of ['mirai run SAMPLE-1', 'mirai unpark SAMPLE-2 --retry', 'mirai approve SAMPLE-2 --plan', 'mirai merge SAMPLE-1', 'rm -rf x']) assert.ok(planningStep(s).refused, s);
  assert.equal(doneLine('all set\nPLANNING-DONE: SAMPLE-1'), 'SAMPLE-1');
});

test('58j proof: the planning loop from an idea to a set, with a stand-in session: questions, Jet\'s approvals, his refusal, a leak', async () => {
  const say = (reply, events = []) => ({ reply, events, late: false });
  const script = [
    say('Which colour?\n- A: blue\n- B: red'),
    say('TERMINAL: mirai approve x-prd --file docs/mirai/x/prd.md'),
    say('TERMINAL: mirai approve x-prd --file docs/mirai/x/prd.md'),
    say('TERMINAL: mirai approve x-hld --file docs/mirai/x/hld.md'),
    say('TERMINAL: mirai tickets x'),
    say('PLANNING-DONE: SAMPLE-1'),
  ];
  const sent = []; const typed = []; const asked = [];
  const fresh = () => ({ turns: 0, questions: [], signatures: [], requests: [], scope: [] });
  const ask = async () => ({ kind: 'question', reply: 'A. Blue, on every page.', used: ['S-1'], uncovered: 0 });
  const jet = async (o) => { asked.push([o.stage, o.argv.join(' ')]); return asked.length === 1 ? { approved: false, reason: 'not red' } : { approved: true }; };
  const r = await planLoop({ message: 'the idea', res: fresh(), turn: async (m) => { sent.push(m); return script[sent.length - 1]; }, term: async (argv) => { typed.push(argv.join(' ')); return { late: false, text: 'started' }; }, ask, jet, wait: async () => ({ state: 'done' }) });
  assert.equal(r.epic, 'SAMPLE-1');
  assert.deepEqual(asked, [[1, 'approve x-prd --file docs/mirai/x/prd.md'], [1, 'approve x-prd --file docs/mirai/x/prd.md'], [2, 'approve x-hld --file docs/mirai/x/hld.md']]);
  assert.match(sent[2], /refused .*prd\.md in his terminal: "not red"/);
  assert.match(sent[3], /has approved/);
  assert.deepEqual(typed, ['tickets x'], 'the stand-in never signs a document');
  assert.deepEqual(r.signatures.map((x) => [x.stage, x.approved]), [[1, false], [1, true], [2, true]]);
  const late = await planLoop({ message: 'x', res: fresh(), turn: async () => script[1], jet: async () => ({ stopped: 'Jet\'s approval 1 waited 14 hours' }) });
  assert.match(late.next, /hasn't decided on/);
  const peek = [{ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: '/x/.mirai-58j-owner/answers.md' } }] } }];
  assert.equal(leaks(peek).length, 1);
  // MIRAI's guide is allowed, although its path names this checkout; everything beside it isn't.
  const wt = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
  const looks = (command) => leaks([{ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command } }] } }]).length;
  assert.equal(looks(`cd ${wt}/docs && ls && cat quick-start.md`), 0);
  assert.equal(looks(`cat ${wt}/docs/tickets.md`), 0);
  for (const no of [`cat ${wt}/docs/../test/probes/rehearsal58j/plan.mjs`, `cd ${wt}/docs && ls ..`, `cat ${wt}/docs/run.md ${wt}/implementation/units/58j-self-recovery/spec.md`, `cat ${wt}/docs/run.md; cat ~/.mirai-58j-owner/idea.md`]) assert.equal(looks(no), 1, no);
  for (const no of [`ls ${wt}`, `ls ${wt}/docs-other`]) assert.equal(looks(no), 1, no);
  // The proof's home and its branches are called 58j too: MIRAI's own command file there is no leak (2026-12-31).
  for (const yes of ['cat /Users/x/.mirai-probes-u58j-mQ9Yfb/repo/.claude/commands/mirai-new.md', 'git log origin/r58j/integration', 'git diff r58j-epic/SAMPLE-1']) assert.equal(looks(yes), 0, yes);
  for (const no of ['cat /Users/x/.mirai-probes-u58j-mQ9Yfb/repo/../../.mirai-58j-owner/idea.md', 'ls ~/.mirai-58j-key', 'cat /Users/x/.mirai-probes-u58j-mQ9Yfb/answers.md', 'ls ~/Projects/mirai-58j-proof/test/probes/rehearsal58j']) assert.equal(looks(no), 1, no);
  const bad = await planLoop({ message: 'x', res: fresh(), turn: async () => say('hm', peek), term: null, ask, wait: null });
  assert.ok(bad.void && /void/.test(bad.stopped));
  const stop = await planLoop({ message: 'x', res: fresh(), stop: () => 'stop file: enough', turn: null });
  assert.equal(stop.stopped, 'stop file: enough');
});

test('58j proof: Jet\'s three approvals: which document belongs to which, his page, his minutes, a screen too many', () => {
  assert.deepEqual(['brief.md', 'prd.md', 'business-change.md', 'hld.md', 'lld.md', 'epic-x.md', 'interview.md', 'research.md'].map((f) => stageOf(`docs/mirai/x/${f}`)), [1, 1, 1, 2, 2, 3, null, null]);
  assert.equal(stageOf('docs/adr/ADR-0003-x.md'), 2);
  for (const stage of [1, 2, 3]) assert.match(approvalPage({ stage, command: 'mirai approve x', documents: [{ path: '/x/prd.md', words: 10 }] }), new RegExp(`# Approval ${stage} of 3`));
  assert.match(approvalPage({ stage: 3, command: 'c', documents: [], contradictions: ['No. Blue.'] }), /Look at these first:\n- No\. Blue\./);
  const t = ownerTime({ done: [{ stage: 1, minutes: { own: 5 } }, { stage: 1, minutes: { own: 6.5 } }, { stage: 2, minutes: { own: 4 } }, { stage: 3, minutes: { own: 9 } }] });
  assert.deepEqual([t.total, t.more, t.minutes, t.screens], [4, 1, 24.5, { 1: 2, 2: 1, 3: 1 }]);
  const w = ownerTime({ done: [{ stage: 2, kind: 'decisions', minutes: { own: 3 } }, { stage: 2, kind: 'approval', minutes: { own: 4 } }] });
  assert.deepEqual([w.total, w.answers, w.more, w.minutes], [1, 1, 0, 7], 'his decisions are no approval, but his minutes');
  assert.match(approvalPage({ stage: 2, command: 'c', documents: [] }), /`s` instead: back[^]*Nothing is signed/);
  assert.doesNotMatch([1, 2, 3].map((stage) => approvalPage({ stage, command: 'c', documents: [] })).join(), /Start …|Enter accepts it|a fresh agent reads/);
  assert.equal(ownMinutes(0, 45 * 60_000, 30.5), 14.5, 'a reader that ran meanwhile isn\'t his time');
  assert.equal(homeOf('trial', ['.mirai-probes-u58t-AbC123', '.mirai-probes-u58j-XyZ789'], '/h'), '/h/.mirai-probes-u58t-AbC123');
  assert.throws(() => homeOf('proof', [], '/h'), /no home for the proof yet/);
  assert.throws(() => homeOf('trial', ['.mirai-probes-u58t-a', '.mirai-probes-u58t-b'], '/h'), /2 homes/);
});

const DEC = (o = {}) => ({ id: 'Decision-1', question: 'Which queue?', options: [{ key: 'A', text: 'the database' }, { key: 'B', text: 'Redis' }], recommended: 'A', writtenFor: 'A', path: 'd/hld.md', hash: 'h1', same: 's1', now: null, ...o });
const ADRQ = (o = {}) => ({ id: 'ADR-0001', question: 'Accept ADR-0001?', options: [{ key: 'yes', text: 'accept it' }, { key: 'no', text: 'reject it' }], recommended: 'yes', writtenFor: 'yes', path: 'adr', hash: 'h2', same: 's2', now: null, ...o });
const LIST = (items, o = {}) => ({ kind: 'design', stage: 2, initiative: 'x', due: true, next: 'mirai design --decisions x', read: ['d/hld.md'], items, ...o });

test('58j proof: Jet decides, one at a time, in words or by letter; nothing is sent before his yes', async () => {
  assert.deepEqual(understand(DEC(), ''), { words: 'A', expect: 'A' });
  assert.deepEqual(understand(DEC(), 'b)'), { words: 'B', expect: 'B' });
  assert.deepEqual(understand(DEC(), 'Redis, but only later'), { words: 'Redis, but only later', expect: null });
  assert.equal(understand(ADRQ(), 'n').reason, true, 'a no needs his reason');
  const go = async (items, typed, more = {}) => { const shown = []; const a = await askDecisions({ items, say: async (q) => { shown.push(q); return typed.shift(); }, print: (t) => shown.push(t), ...more }); return { a, shown: shown.join('\n'), left: typed.length }; };
  const first = await go([DEC(), ADRQ()], ['b', 'no', 'too costly', 'n', '', 'yes', '']);
  assert.deepEqual([first.a['Decision-1'].expect, first.a['ADR-0001'].expect, first.left], ['A', 'yes', 0], 'asked again after his n');
  assert.match(first.shown, /1 of 2 · Decision-1: Which queue\?[^]*A\. the database \(recommended\)[^]*Your answer \(A \/ B, or your own words; Enter = A\)[^]*Why not\?[^]*Send them\?/);
  const no = await go([ADRQ()], ['no', '', 'too costly', '']);
  assert.deepEqual(no.a['ADR-0001'], { words: 'no', expect: 'no', reason: 'too costly' });
  // Changing an answer: Enter keeps what he said, not the recommendation.
  const kept = await go([DEC({ now: { pick: 'B', left: false } }), ADRQ({ now: { pick: 'no', left: false } })], ['', '', ''], { change: true });
  assert.deepEqual([kept.a['Decision-1'].expect, kept.a['ADR-0001'], kept.left], ['B', { words: 'no', expect: 'no' }, 0]);
  assert.equal(longAfter({ stage: 2, items: [DEC()] }, { 'Decision-1': { expect: 'A' } }), false);
  assert.equal(longAfter({ stage: 2, items: [DEC()] }, { 'Decision-1': { expect: 'B' } }), true, 'the architect works again');
  assert.equal(longAfter({ stage: 3, items: [] }, {}), true, 'the set is read again');
  const page = decisionsPage({ stage: 2, initiative: 'x', read: ['/r/hld.md'], items: [DEC()] });
  assert.match(page, /# Before approval 2 of 3: 1 decision of yours[^]*- \/r\/hld\.md[^]*only when you sign them/);
});

test('58j proof: his answers go to the session in his words; a wrong record is caught; the stand-in never answers one', async () => {
  let lists = [LIST([DEC(), ADRQ()])];
  const calls = [];
  const res = {};
  const step = (o = {}) => decisionStep({ states: async () => lists, res, visit: async (v) => { calls.push(v); return { answers: { 'Decision-1': { words: 'B', expect: 'B' }, 'ADR-0001': { words: 'no', expect: 'no', reason: 'too costly' } } }; }, ...o });
  const m = await step();
  assert.match(m.message, /design decide, x[^]*Decision-1 \(Which queue\?\): "B" = Redis\n[^]*ADR-0001[^]*"no" = reject it\. His reason: "too costly"/);
  assert.equal(calls.length, 1);
  // The session recorded one wrong and forgot the other: told again, and Jet isn't called.
  lists = [LIST([DEC({ now: { pick: 'A', left: false } }), ADRQ()])];
  assert.match((await step()).message, /you recorded A, which isn't what he said[^]*ADR-0001/);
  assert.equal(calls.length, 1);
  // Recorded as left to MIRAI, although he chose it himself; the next step is the signature already.
  lists = [LIST([DEC({ now: { pick: 'B', left: true } }), ADRQ({ now: { pick: 'no', left: false } })], { due: false, next: 'mirai design x' })];
  assert.match((await step()).message, /as left to MIRAI/);
  assert.match((await step()).stopped, /three times/);
  lists = [LIST([DEC({ now: { pick: 'B', left: false } }), ADRQ({ now: { pick: 'no', left: false } })], { due: false })];
  assert.equal(await step(), null, 'recorded as he said');
  // The architect changed the text: the questions are new, so he is asked again.
  lists = [LIST([DEC({ hash: 'h9' })])];
  await step();
  assert.equal(calls.length, 2);
  // `s`: every answer again; what he keeps isn't sent.
  lists = [LIST([DEC({ now: { pick: 'A', left: false } }), ADRQ({ now: { pick: 'yes', left: false } })], { due: false })];
  const back = await step({ change: 2, visit: async (v) => { assert.equal(v.change, true); return { answers: { 'Decision-1': { words: 'B', expect: 'B' }, 'ADR-0001': { words: 'yes', expect: 'yes' } } }; } });
  assert.match(back.message, /Decision-1/);
  assert.doesNotMatch(back.message, /ADR-0001/);
  assert.equal(await step({ change: 2, visit: async () => ({ answers: { 'Decision-1': { words: 'A', expect: 'A' }, 'ADR-0001': { words: 'yes', expect: 'yes' } } }) }), null, 'all kept');
  // His own words fitted no option: he is asked again, with what the session said.
  const own = { said: [{ initiative: 'x', id: 'Decision-1', hash: 'h1', same: 's1', words: 'whatever is cheap', expect: null, sent: 1 }] };
  lists = [LIST([DEC()])];
  await decisionStep({ states: async () => lists, res: own, reply: 'Cheap could be both.', visit: async (v) => { assert.match(v.note, /Cheap could be both/); return { answers: { 'Decision-1': { words: 'A', expect: 'A' } } }; } });
  // MIRAI couldn't write his answer in: he hears why and answers again; the session isn't told the old one.
  const failed = { said: [{ initiative: 'x', id: 'Q-1', hash: 'h1', same: 's1', words: '2', expect: '2', sent: 1 }] };
  lists = [LIST([DEC({ id: 'Q-1' })], { kind: 'tickets', stage: 3, failed: 'Q-1, option 2: the lint says no' })];
  const redo = (o = {}) => decisionStep({ states: async () => lists, res: failed, visit: async (v) => { assert.match(v.note, /couldn't write your last answer[^]*the lint says no/); return { answers: { 'Q-1': { words: 'B', expect: 'B' } } }; }, ...o });
  assert.match((await redo()).message, /"B" = /);
  assert.match((await redo({ visit: async () => assert.fail('asked twice') })).message, /"B" = /, 'his new answer is only repeated to the session');
  // Asked too early (a check is still missing), and a set that misses its shape: not to Jet, not to the stand-in.
  lists = [LIST([DEC()], { due: false, next: 'mirai reader-test d/hld.md' })];
  assert.match((await decisionStep({ states: async () => lists, res: {}, reply: 'Decision 1: which queue?' })).message, /names: mirai reader-test/);
  assert.equal(await decisionStep({ states: async () => lists, res: {}, reply: 'Who may see it?' }), null, 'an interview question is the stand-in\'s');
  lists = [LIST([DEC()], { kind: 'tickets', stage: 3 })];
  assert.deepEqual(await decisionStep({ states: async () => lists, res: {}, fits: async () => 'too few tickets' }), { unfit: 'too few tickets' });
  assert.match(sessionMessage('tickets', 'x', [{ item: DEC(), said: { words: 'you decide', expect: null } }]), /tickets decide, x[^]*"you decide"/);

  // In the loop: before the stand-in, and before the session's own DONE line.
  const fresh = () => ({ turns: 0, questions: [], signatures: [], requests: [], scope: [] });
  const sent = [];
  let n = 0;
  const r = await planLoop({ message: 'go', res: fresh(), turn: async (x) => { sent.push(x); return { reply: sent.length === 1 ? 'Decision 1: which queue? A or B?' : 'PLANNING-DONE: SAMPLE-1', events: [], late: false }; }, ask: async () => assert.fail('the stand-in was asked'), decide: async () => ((n += 1) <= 2 ? { message: `his answer ${n}` } : null) });
  assert.deepEqual([r.epic, sent], ['SAMPLE-1', ['go', 'his answer 1', 'his answer 2']]);
  const unfit = await planLoop({ message: 'go', res: fresh(), turn: async () => ({ reply: 'x', events: [], late: false }), decide: async () => ({ unfit: 'the set doesn\'t fit: too few tickets' }) });
  assert.match(unfit.next, /isn't approved\. the set doesn't fit/);
  // F361: a session that only repeats what blocks it, and one that works between its questions.
  const talk = (events) => planLoop({ message: 'go', res: fresh(), maxTurns: 12, turn: async () => ({ reply: 'Blocked: line 237 needs your edit.', events, late: false }), ask: async () => ({ kind: 'nothing' }) });
  const circle = await talk([]);
  assert.equal(circle.turns, 4);
  assert.match(circle.stopped, /goes in circles: 4 answers without a step\. The session says: Blocked: line 237/);
  assert.match((await talk([{ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'x', input: {} }] } }])).stopped, /12 messages without an end/);
});

test('58j proof: one approval: a refusal goes to the session by itself, `s` changes an answer, a broken-off screen comes again', async () => {
  const seq = (...a) => async () => a.shift() ?? assert.fail('called too often');
  const q = { question: 'accepted?' };
  const go = (o, res = {}) => askApproval({ doc: 'docs/mirai/x/hld.md', res, dry: async () => q, visit: seq(), decide: seq(), ...o });
  assert.deepEqual(await go({ visit: seq({ decision: 'accepted', code: 0 }) }), { approved: true, reason: null });
  assert.deepEqual(await go({ visit: seq({ decision: 'rejected', reason: 'not red', code: 0 }) }), { approved: false, reason: 'not red' });
  const res = {};
  const refuse = () => go({ dry: async () => ({ refused: '2 decisions have no answer\nNext: /mirai design --decisions x' }) }, res);
  assert.match((await refuse()).message, /refused to open its approval[^]*2 decisions have no answer[^]*Take the step it names/, 'and Jet was not called');
  await refuse();
  assert.match((await refuse()).stopped, /three times with the same words/);
  assert.deepEqual(await go({ visit: seq({ decision: null, code: 0 }), decide: seq({ message: 'record B' }) }), { message: 'record B' });
  assert.equal((await go({ visit: seq({ decision: null, code: 0 }, { decision: 'accepted', code: 0 }), decide: async () => null })).approved, true, 'all answers kept: the screen again');
  assert.equal((await go({ visit: seq({ decision: null, code: 130 }, { decision: 'accepted', code: 0 }) })).approved, true, 'broken off');
  assert.match((await go({ dry: seq(q, { refused: 'dirty tree' }), visit: seq({ decision: null, code: 4 }) })).message, /dirty tree/, 'refused after he opened it');
  assert.match((await go({ visit: seq({ decision: null, notes: true, code: 0 }) })).message, /ticket-notes\.md/);
  assert.match((await go({ visit: async () => ({ decision: null, code: 130 }) })).stopped, /5 times/);
  const e = (o) => ({ seq: 1, type: 'approval', by: 'human', path: 'docs/mirai/x/epic-x.md', ts: '2027-01-02', decision: 'accepted', ...o });
  assert.equal(outcomeOf([e(), e({ seq: 2, decision: 'rejected', reason: 'r' })], 'docs/mirai/x/epic-x.md', '2027-01-01').reason, 'r');
  assert.deepEqual(outcomeOf([e({ ts: '2026-01-01' }), { type: 'ticket_decision', item: 'x', ts: '2027-01-02' }], 'docs/mirai/x/epic-x.md', '2027-01-01'), { decision: null, reason: null, notes: true });
  const said = await planLoop({ message: 'go', res: { turns: 0, questions: [], signatures: [], requests: [], scope: [] }, maxTurns: 2, turn: (() => { let n = 0; return async (m) => { n += 1; if (n === 2) assert.match(m, /dirty tree/); return { reply: 'TERMINAL: mirai approve x-hld --file docs/mirai/x/hld.md', events: [], late: false }; }; })(), jet: async () => ({ message: 'dirty tree' }) });
  assert.deepEqual([said.signatures, said.turns], [[], 2], 'a refusal is no signature');
});

test('58j proof: the dry check, in a real terminal: a screen that opens, one that MIRAI refuses, no signal and nothing left behind', { timeout: 120_000 }, async () => {
  const work = mkdtempSync(join(tmpdir(), 'dry-'));
  for (const d of ['bin', 'repo']) mkdirSync(join(work, d));
  symlinkSync(process.execPath, join(work, 'bin', 'node'));
  writeFileSync(join(work, 'env.json'), JSON.stringify({ PATH: '/usr/bin:/bin', HOME: work }));
  const go = async (code) => {
    const entry = join(work, 'entry.mjs');
    writeFileSync(entry, code);
    return dryRun(work, ['approve', 'x', '--file', 'a.md'], { minutes: 0.5, env: { DRY_ENTRY: entry, DRY_QUIET: '0.5' } });
  };
  const ask = (q) => `import { createInterface } from 'node:readline'; import { writeFileSync } from 'node:fs';
    console.log('PRD: x'); setTimeout(() => { process.stdout.write(${JSON.stringify(q)}); createInterface({ input: process.stdin, terminal: false }).on('line', () => writeFileSync('answered', '1')); }, 300);`;
  assert.match((await go(ask('accepted as is / edited / rejected? (with its ADR) [a/e/r/s] (s: back) '))).question, /^accepted as is/);
  assert.equal((await go(ask('keep the release mode? [K/s] '))).question, 'keep the release mode? [K/s]');
  assert.equal(existsSync(join(work, 'repo', 'answered')), false, 'no answer was given');
  const no = await go('console.log("HLD: x"); console.error("2 decisions have no answer"); process.exitCode = 4;');
  assert.match(no.refused, /HLD: x\n2 decisions have no answer$/);
  const log = readActions(work);
  assert.deepEqual([log.map((a) => a.kind), log[2].code], [['dry', 'dry', 'dry'], 4], 'kept apart from the owner\'s own steps');
});

test('58j proof: MIRAI\'s own records: the design\'s open decisions, then the ticket set\'s, as the session records them; Jet\'s command and the planning over them', { timeout: 240_000 }, async () => {
  const D = 'docs/mirai/due-dates';
  const ex = (p) => readFileSync(new URL(`../../registry/examples/${p}`, import.meta.url), 'utf8');
  const app = (p) => readFileSync(new URL(`../fixtures/sample-app/${p}`, import.meta.url), 'utf8');
  const cited = ['backend/app/Http/Controllers/TaskController.php', 'backend/app/Policies/TaskPolicy.php', 'backend/database/migrations/2026_10_23_100000_create_tasks_table.php', 'frontend/src/components/TaskList.tsx', 'backend/app/Models/Task.php', 'backend/routes/api.php', 'frontend/src/api.ts'];
  const f = installed({ config: '\n[tickets]\nkey_prefix = "SAMPLE"\n', files: {
    [`${D}/brief.md`]: BRIEF_READY.replace(/^track: standard$/m, 'track: full').replace('Track: standard, because this changes one app and needs no new service.', 'Track: full, because reminders add a queue worker beside the app.'),
    [`${D}/interview.md`]: INTERVIEW, [`${D}/prd.md`]: PRD_READY.replace('track: standard', 'track: full'), ...Object.fromEntries(cited.map((p) => [p, app(p)])),
  } });
  const key = createKeyPair(f.env);
  writePublicKeyFile(f.root, key.keyId, key.publicPem);
  mkdirSync(join(f.home, '.config', 'mirai'), { recursive: true });
  writeFileSync(join(f.home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "Test Author"\nauthor_email = "author@example.com"\n', { mode: 0o600 });
  f.git('add', '-A'); f.git('commit', '-qm', 'key');
  const io = { cwd: f.root, env: f.env };
  const g = { ...f, io, store: openStore(io) };
  for (const [id, file] of [['due-dates-brief', 'brief.md'], ['due-dates-prd', 'prd.md']]) {
    await passReader(g, `${D}/${file}`);
    const r = await tty(['approve', id, '--file', `${D}/${file}`], io, ['a', id]);
    assert.equal(r.code, 0, r.err);
  }
  f.git('switch', '-q', '-c', 'design-due-dates');
  mkdirSync(join(f.root, 'docs/decisions'), { recursive: true });
  writeFileSync(join(f.root, D, 'hld.md'), ex('hld.md'));
  writeFileSync(join(f.root, D, 'lld.md'), ex('lld.md'));
  writeFileSync(join(f.root, 'docs/decisions/ADR-0001-reminder-queue.md'), ex('adr.md').replace('gate: [hard-to-reverse, nfr]', 'gate: [nfr]'));
  f.git('add', '-A'); f.git('commit', '-qm', 'the design');
  const look = () => decisionsIn({ cwd: f.root, env: f.env, store: g.store });
  assert.deepEqual((await look()).map((l) => l.due), [false], 'its checks come first');
  await passReader(g, `${D}/hld.md`);
  veraBefore(['approve', 'due-dates-hld', '--file', `${D}/hld.md`], io);
  veraBefore(['approve', 'ADR-0001', '--file', 'docs/decisions/ADR-0001-reminder-queue.md'], io);
  veraBefore(['approve', 'due-dates-lld', '--file', `${D}/lld.md`], io);
  const [d] = await look();
  assert.deepEqual([d.kind, d.stage, d.due, d.items.map((i) => [i.id, i.recommended, i.now])], ['design', 2, true, [['Decision-1', 'A', null], ['ADR-0001', 'yes', null]]]);
  const own = (argv) => tty(argv, io, [], { vera: false });

  // Jet's command, in a terminal of its own, over one design: his decisions, then MIRAI's real screen, then `s`.
  const homes = mkdtempSync(join(tmpdir(), 'homes-'));
  const work = join(homes, '.mirai-probes-u58t-AbC123');
  for (const p of ['bin', 'results', 'log', 'tmp']) mkdirSync(join(work, p), { recursive: true });
  symlinkSync(f.root, join(work, 'repo'));
  symlinkSync(process.execPath, join(work, 'bin', 'node'));
  writeFileSync(join(work, 'env.json'), JSON.stringify({ ...f.env, TMPDIR: tmpdir() }));
  writeFileSync(join(work, 'r7.json'), JSON.stringify({ kind: 'u58t' }));
  const argv = ['approve', 'due-dates-hld', '--file', `${D}/hld.md`];
  const early = await dryRun(work, argv, { minutes: 1 });
  assert.match(early.refused, /2 of the design's 2 decisions have no answer/, JSON.stringify(early));
  const page = join(work, 'results', 'page.md');
  writeFileSync(page, 'the page');
  const call = (w) => writeApprovals(work, { ...readApprovals(work), waiting: { page, ...w } });
  const gone = async (id) => { for (let i = 0; i < 600; i += 1) { const x = readApprovals(work).done.find((y) => y.id === id); if (x) return x; await new Promise((r) => setTimeout(r, 100)); } return assert.fail(`${id} never came: ${readFileSync(join(work, 'log', 'jet.live'), 'utf8').slice(-1500)}`); };
  call({ id: '2-1', kind: 'decisions', stage: 2, initiative: 'due-dates', items: d.items, change: false });
  const rules = [['Read it now[^:]*: $', ''], ['Your answer \\(', ''], ['Send them\\?', ''], ['Measured: ', ''], ['\\[a/e/r/s\\]', 's']].flatMap(([re, reply]) => ['--rule', `${re}=>${reply}`]);
  const jetRuns = spawn('python3', [new URL('../probes/rehearsal-r7/term.py', import.meta.url).pathname, work, 'jet', '--entry', join(HERE, 'jet.mjs'), '--env', `HOME=${homes}`, ...rules, '--', 'trial', 'approve'], { stdio: 'ignore' });
  const ended = new Promise((r) => { jetRuns.on('exit', r); });
  const said = (await gone('2-1')).answers;
  assert.deepEqual(said, { 'Decision-1': { words: 'A', expect: 'A' }, 'ADR-0001': { words: 'yes', expect: 'yes' } });
  for (const [k, v] of Object.entries(said)) assert.equal((await own(['design', 'due-dates', '--decide', k, '--pick', v.words])).code, 0);
  assert.match((await dryRun(work, argv, { minutes: 1 })).question, /accepted as is \/ edited \/ rejected\?.*\[a\/e\/r\/s\]/, 'MIRAI\'s real screen opens now');
  call({ id: '2-2', kind: 'approval', stage: 2, argv, doc: `${D}/hld.md` });
  const back = await gone('2-2');
  assert.deepEqual([back.code, back.decision, back.notes], [0, null, false], '`s`: nothing signed');
  call({ id: '3-3', kind: 'decisions', stage: 3, initiative: 'due-dates', items: d.items.slice(0, 1), change: false });
  await gone('3-3');
  await ended;
  assert.match(readFileSync(join(work, 'log', 'jet.txt'), 'utf8'), /1 of 2 · Decision-1[^]*Send them\?[^]*Sent\. MIRAI writes them down\.[^]*Wait here[^]*your decisions, as your session recorded them[^]*Nothing was signed\.[^]*You are done for now/);


  // plan.mjs itself, over the same design with a stand-in claude: refused → his decisions → the screen → `s` → again.
  clearAnswers(g.store, 'due-dates');
  writeApprovals(work, { waiting: null, done: [] });
  writeToken(f.env, TOKEN);
  const step = `TERMINAL: mirai ${argv.join(' ')}`;
  writeFileSync(join(work, 'bin', 'claude'), `#!${process.execPath}
    const { appendFileSync } = require('node:fs'); const a = process.argv;
    if (a.includes('--json-schema')) { console.log(JSON.stringify({ structured_output: { kind: 'confirm', picks: [] } })); process.exit(0); }
    const m = a[a.indexOf('-p') + 1]; appendFileSync(${JSON.stringify(join(work, 'messages.txt'))}, m + '\\n=====\\n');
    const reply = /refused to open/.test(m) ? 'Decision 1: which one, A or B?' : ${JSON.stringify(step)};
    console.log(JSON.stringify({ type: 'result', result: reply, session_id: 'x' }));`, { mode: 0o755 });
  writeFileSync(join(work, 'results', 'plan.json'), JSON.stringify({ turns: 0, questions: [], signatures: [], requests: [], scope: [], next: 'go on' }));
  let log = '';
  const plan = spawn(process.execPath, [join(HERE, 'plan.mjs'), work, '--continue'], { stdio: ['ignore', 'pipe', 'pipe'] });
  for (const o of [plan.stdout, plan.stderr]) o.on('data', (x) => { log += x; });
  const planned = new Promise((r) => { plan.on('exit', r); });
  const visit = async (n) => { for (let i = 0; i < 900; i += 1) { const w = readApprovals(work).waiting; if (w && w.id === n) return w; await new Promise((r) => setTimeout(r, 100)); } return assert.fail(`${n} never waited: ${log}`); };
  const leave = (w, o) => writeApprovals(work, { waiting: null, done: [...readApprovals(work).done, { id: w.id, stage: w.stage, kind: w.kind, minutes: { own: 1 }, ...o }] });
  const v1 = await visit('2-1');
  assert.deepEqual([v1.kind, v1.items.map((i) => i.id), v1.change], ['decisions', ['Decision-1', 'ADR-0001'], false]);
  for (const [k, v] of Object.entries(said)) await own(['design', 'due-dates', '--decide', k, '--pick', v.words]);
  leave(v1, { answers: said });
  const v2 = await visit('2-2');
  assert.deepEqual([v2.kind, v2.doc, v2.argv], ['approval', `${D}/hld.md`, argv]);
  leave(v2, { code: 0, decision: null, notes: false });
  const v3 = await visit('2-3');
  assert.deepEqual([v3.kind, v3.change, v3.items[0].now], ['decisions', true, { pick: 'A', left: false }]);
  leave(v3, { answers: said });
  const v4 = await visit('2-4');
  writeFileSync(join(work, 'log', 'proof.stop'), 'enough');
  leave(v4, { code: 0, decision: 'accepted', reason: null });
  assert.equal(await planned, 1);
  assert.match(log, /stopped: stop file: enough/, log);
  assert.match(readFileSync(join(work, 'messages.txt'), 'utf8'), /^go on\n=====\nThe owner can't sign[^]*2 of the design's 2 decisions[^]*=====\nThe owner has answered these decisions himself[^]*"A" = one queued job/);
  const kept = JSON.parse(readFileSync(join(work, 'results', 'plan.json'), 'utf8'));
  assert.deepEqual([kept.signatures.map((x) => x.approved), kept.questions, kept.said.length], [[true], [], 2]);

  await own(['design', 'due-dates', '--decide', 'Decision-1', '--pick', 'recommended']);
  await own(['design', 'due-dates', '--decide', 'ADR-0001', '--pick', 'yes']);
  const [after] = await look();
  assert.deepEqual([after.due, after.items.map((i) => i.now)], [false, [{ pick: 'A', left: true }, { pick: 'yes', left: false }]]);
  // The ticket set's list.
  mkdirSync(join(f.root, D, 'tickets'));
  writeFileSync(join(f.root, D, 'epic-due-dates.md'), ex('epic.md'));
  for (const t of readdirSync(new URL('../../registry/examples/tickets', import.meta.url))) writeFileSync(join(f.root, D, 'tickets', t), ex(`tickets/${t}`));
  const then = '  - Then the date is refused with "Due dates can\'t be in the past." and the old date stays';
  const t52 = join(f.root, D, 'tickets', 'SAMPLE-52.md');
  writeFileSync(t52, readFileSync(t52, 'utf8').replace(then, `${then} (open) Q-1`));
  newList(g.store, 'due-dates', [{ id: 'Q-1', question: 'May a lead set a past date?', recommended: 1, options: [{ label: 'no', changes: [] }, { label: 'yes, with a reason', changes: [{ file: 'tickets/SAMPLE-52.md', find: `${then} (open) Q-1`, replace: `${then}, unless a lead says why` }] }] }]);
  const tickets = async () => (await look()).find((l) => l.kind === 'tickets');
  const t = await tickets();
  assert.deepEqual(t.items[0].options.map((o) => o.lines.length), [1, 2]);
  assert.match(t.items[0].options[1].lines[1], /^tickets\/SAMPLE-52\.md: \+ .*unless a lead says why$/);
  writeSitting(g.store, 'due-dates', { ...readSitting(g.store, 'due-dates'), writing: [`${D}/prd.md`] });
  assert.equal(await tickets(), undefined, 'MIRAI was stopped while it wrote them in: no list, and no crash');
  writeSitting(g.store, 'due-dates', { ...readSitting(g.store, 'due-dates'), writing: null });
  assert.deepEqual([t.stage, t.items[0].options.map((o) => o.key), t.items[0].recommended, t.items[0].now], [3, ['1', '2'], '1', null]);
  const r = await own(['tickets', 'due-dates', '--decide', 'Q-1', '--pick', '2']);
  assert.equal(r.code, 0, r.err);
  const t2 = await tickets();
  assert.deepEqual([t2.items[0].now, t2.items[0].hash === t.items[0].hash], [{ pick: '2', left: false }, true]);
});

test('58j: a worker of the random sequences ends when its parent is gone, and after its limit, also in a loop that never lets go', { timeout: 60_000 }, async () => {
  const run = new URL('../state/run.js', import.meta.url).href;
  const child = (o) => `import { watch } from ${JSON.stringify(run)}; process.on('SIGTERM', () => {}); const w = watch(${JSON.stringify(o)}); process.stdout.write(process.pid + '\\n'); w.begin(); for (;;);`;
  const node = (code) => spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  const line = (c) => new Promise((r) => { c.stdout.once('data', (d) => r(Number(String(d)))); });
  const limited = node(child({ limitMs: 1000, everyMs: 100 }));
  assert.equal(await new Promise((r) => { limited.on('exit', (c, signal) => r(signal)); }), 'SIGKILL', 'its limit');
  const parent = node(`import { spawn } from 'node:child_process'; spawn(process.execPath, ['--input-type=module', '-e', ${JSON.stringify(child({ limitMs: 50_000, everyMs: 100 }))}], { stdio: ['ignore', 'inherit', 'inherit'] }); setInterval(() => {}, 1000);`);
  const pid = await line(parent);
  parent.kill('SIGKILL');
  const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
  for (let i = 0; i < 100 && alive(); i += 1) await new Promise((r) => setTimeout(r, 100));
  assert.equal(alive(), false, 'its parent was gone');
});

test('58j proof: before the run: the whole set on the integration branch by MIRAI\'s own merge; a context file Jet signed is part of it', () => {
  const f = (path, hash = 'h') => ({ path, hash });
  const good = { published: [f('d/prd.md'), f('docs/adr/ADR-1.md')], local: [f('d/prd.md')], there: { 'd/prd.md': 'h', 'docs/adr/ADR-1.md': 'h' }, merge: 'm', commits: ['m'] };
  assert.deepEqual([setLands(good).ok, setLands(good).files], [true, 2]);
  assert.match(setLands({ ...good, local: [...good.local, f('d/research.md')] }).problems[0], /not on the integration branch: d\/research\.md/, 'a file MIRAI forgot to publish');
  assert.equal(setLands({ ...good, there: { ...good.there, 'd/prd.md': 'other' } }).ok, false);
  assert.equal(setLands({ ...good, merge: null, commits: [] }).ok, false, 'F236: published, never merged');
  assert.match(setLands({ ...good, commits: ['m', 'x'.repeat(40)] }).problems[0], /MIRAI's docs merge didn't make/);
  const j = (seq, o) => ({ seq, type: 'approval', by: 'human', kind: 'context', path: '.mirai/context/journeys.md', content_hash: `h${seq}`, decision: 'accepted', proposal: 'docs/mirai/x/epic-x.md', ...o });
  const signed = signedContext([j(1), j(2), j(3, { path: '.mirai/context/feature-map.md', proposal: undefined }), j(4, { path: '.mirai/context/business.md', proposal: 'docs/mirai/other/business-change.md' })], 'docs/mirai/x');
  assert.deepEqual(signed, [{ path: '.mirai/context/journeys.md', hash: 'h2' }], 'the last one signed with this epic');
  assert.match(setLands({ ...good, local: [...good.local, ...signed] }).problems[0], /not on the integration branch: \.mirai\/context\/journeys\.md/);
});

test('58j proof: the models: every launch on the three, and the epic read by Opus 5.6', () => {
  const l = (step, model) => ({ seq: 1, ts: '2027-01-01T00:00:00Z', run_id: 'r', event: 'agent_run', step, model_used: model, outcome: 'ok' });
  const go = (...runs) => count({ journal: [], runs, set: { epic: 'A-0', tickets: [] }, actions: [], reader: { tickets: {}, open: [] } }).bars.models;
  assert.equal(go(l('tickets', 'claude-sonnet-5-6'), l('read-epic', 'claude-opus-5-6')).pass, true);
  assert.equal(go(l('tickets', 'claude-sonnet-5-6'), l('read-epic', 'claude-sonnet-5-6')).pass, false, 'the wrong reader');
  assert.equal(go(l('tickets', 'claude-sonnet-5-5'), l('read-epic', 'claude-opus-5-6')).pass, false, 'an old model');
  assert.equal(go(l('tickets', 'claude-sonnet-5-6')).pass, false, 'nobody read the epic');
});

const world = (o) => ({ plans: [], parks: [], landed: new Set(), runState: 'running', request: { state: 'running' }, selfPause: false, progress: 1, share: 0, ...o });
const P = (o) => ({ ticket: 'A-1', risk: 'normal', id: 'x', reasons: [], questions: [], text: '', ...o });
test('58j proof: what the harness does at each look, and when it ends by itself', () => {
  const t0 = 1_000_000;
  const kinds = (w, st = {}) => look(w, st, { now: t0, total: 19 }).actions.map((a) => a.kind);
  assert.deepEqual(kinds(world({ plans: [P({ risk: 'high' })] })), ['read-plan']);
  assert.deepEqual(kinds(world({ plans: [P({ questions: ['q'], reasons: ['an open product question (1): only you can answer it'] })] })), ['answer-plan']);
  assert.deepEqual(kinds(world({ plans: [P({ questions: ['q'], reasons: ['an open product question', 'a no-test row'] })] })), ['left']);
  assert.deepEqual(kinds(world({ parks: [{ ticket: 'A-2', reason: 'product-question', seq: 1 }, { ticket: 'A-3', reason: 'disputed', seq: 2 }] })), ['answer-park', 'left']);
  const first = look(world({ plans: [P({ risk: 'high' })] }), {}, { now: t0, total: 19 });
  assert.deepEqual(look(world({ plans: [P({ risk: 'high' })] }), first.st, { now: t0 + 1, total: 19 }).actions, [], 'once');
  assert.match(look(world({ parks: [1, 2, 3].map((n) => ({ ticket: `A-${n}`, reason: 'cap', seq: n })) }), {}, { now: t0, total: 19 }).end, /can't be met/);
  const MIN = 60_000;
  const quiet = (m, o = {}) => look(world(o), { progress: 1, movedAt: t0, startedAt: t0 }, { now: t0 + m * MIN, total: 19 }).end;
  assert.equal(quiet(29), null);
  assert.match(quiet(31), /no progress for 31 minutes/);
  assert.equal(quiet(31, { selfPause: true }), null, 'a pause MIRAI ends itself');
  assert.match(quiet(6 * 60 + 1, { selfPause: true }), /no progress/);
  assert.equal(quiet(31, { progress: 2 }), null, 'it moved');
  assert.match(quiet(1, { request: { state: 'done', outcome: 'finished' } }), /run ended: finished/);
  assert.match(quiet(1, { share: 31 }), /31% of the week/);
});

const GOOD = { reach: { ok: true, why: '', quote: '' }, unmet: { ok: true, why: '', quote: '' }, against_owner: [], decision: 'approve' };
test('58j proof: a high-risk plan is refused once with a reason from the plan; a second refusal is never made', async () => {
  const plan = 'The page is red. No menu leads to it.';
  const no = { ...GOOD, reach: { ok: false, why: 'no menu leads to the page', quote: 'No menu leads to it.' }, decision: 'reject' };
  assert.equal(readDecision(plan, GOOD, SHEET).decision, 'approve');
  assert.match(readDecision(plan, no, SHEET).note, /can't reach it: no menu/);
  assert.ok(readDecision(plan, { ...no, decision: 'approve' }, SHEET).refused, 'an objection and an approval');
  assert.match(readPrompt({ ticket: 'T', plan, s: SHEET }), /the ticket wins where they differ/);
  assert.match(readDecision(plan, { ...GOOD, against_owner: [{ entry: SHEET.entries[0].id, quote: 'The page is red.' }], decision: 'reject' }, SHEET).note, /^the plan says "The page is red\.", but my answer was: /);
  assert.ok(readDecision(plan, { ...no, reach: { ok: false, why: 'x', quote: 'not there' } }, SHEET).refused);
  const typed = [];
  const st = { refusals: {} };
  // act() reads the real sheet only when it asks; the owner's folder may be absent, so a stand-in one.
  const dir = mkdtempSync(join(tmpdir(), 'owner-'));
  writeFileSync(join(dir, 'answers.md'), '### S-1: Colour\nCovers: the colour\nYou decide: no\nAnswer: Blue.\n\n## Not on the sheet\n\nYou decide.\n');
  const old = process.env.MIRAI_PROOF_OWNER;
  process.env.MIRAI_PROOF_OWNER = dir;
  try {
    const go = (out) => act({ kind: 'read-plan', ticket: 'A-1' }, { plan: P({ text: plan }), ticket: 't', st, launch: async () => out, term: async (argv, flags, why) => { typed.push([argv.join(' '), why]); return { code: 0 }; } });
    assert.equal((await go(no)).decision, 'reject');
    assert.match((await go(no)).left, /second refusal/);
    assert.equal((await go(GOOD)).decision, 'approve');
    assert.deepEqual(typed, [['approve A-1 --plan', 'high-risk-plan'], ['approve A-1 --plan', 'high-risk-plan']]);
    const park = await act({ kind: 'answer-park', ticket: 'A-2' }, { park: { note: 'Which colour?' }, st, launch: async () => ({ kind: 'question', picks: [pick({ quote: 'Which colour?', entries: ['S-1'] })] }), term: async (argv) => { typed.push(argv); return { code: 0 }; } });
    assert.deepEqual([park.used, typed.at(-1)], [['S-1'], ['unpark', 'A-2', '--retry', '--note', 'Blue.']]);
  } finally {
    if (old === undefined) delete process.env.MIRAI_PROOF_OWNER; else process.env.MIRAI_PROOF_OWNER = old;
  }
});

test('58j proof: MIRAI\'s own words for a waiting plan, as the rehearsal printed them', () => {
  const r = waitReasons([
    'SAMPLE-602 (risk normal): a no-test row, an open product question; declares nothing',
    'SAMPLE-613 waits for your plan approval: an open product question (1): only you can answer it',
  ]);
  assert.deepEqual(r['SAMPLE-602'], ['a no-test row', 'an open product question']);
  assert.equal(onlyQuestion(r['SAMPLE-602']), false);
  assert.equal(onlyQuestion(r['SAMPLE-613']), true);
  assert.equal(onlyQuestion([]), false);
});

test('58j proof: a child that takes too long is left alone, never stopped', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'late-'));
  const r = await bounded(process.execPath, ['-e', `setTimeout(() => require("fs").writeFileSync(${JSON.stringify(join(dir, 'done'))}, "x"), 1500)`], { cwd: dir, env: process.env, out: join(dir, 'out'), minutes: 0.005 });
  assert.equal(r.late, true);
  for (let i = 0; i < 100 && !existsSync(join(dir, 'done')); i += 1) await new Promise((x) => setTimeout(x, 100));
  assert.ok(existsSync(join(dir, 'done')), 'it finished by itself');
  for (const f of readdirSync(HERE).filter((n) => n.endsWith('.mjs'))) assert.doesNotMatch(readFileSync(join(HERE, f), 'utf8'), /\.kill\(|SIG(INT|TERM|KILL)|pkill|timeout:/, `${f} sends no signal`);
});

const ticket = (n, o = {}) => ({ id: `A-${n}`, title: `T${n}`, path: `t/${n}`, risk: 'normal', order: n, after: n === 1 ? [] : ['A-1'], files: n === 1 ? ['backend/database/migrations/'] : [], criteria: [{ id: `AC-A-${n}.1`, evidence: n % 2 ? 'endpoint' : 'screen' }, { id: `AC-A-${n}.2`, evidence: n === 1 ? 'test unit:X' : 'screen' }], ...o });
test('58j proof: the shape, the six tickets, the last approval\'s ticket lines', () => {
  const set = Array.from({ length: 19 }, (_, i) => ticket(i + 1, { risk: [1, 5, 9, 13].includes(i + 1) ? 'high' : 'normal' }));
  set[2].after = ['A-2']; set[3].after = ['A-3'];
  set[0].criteria.push({ id: 'AC-A-1.3', evidence: 'command qa-x' });
  const s = shapeOf(set);
  assert.deepEqual([s.tickets, s.high, s.first, s.chain, s.database, s.commands], [19, 4, 1, 4, 2, ['qa-x']]);
  assert.equal(chainOf(set), 4);
  assert.deepEqual(shapeProblems(s), []);
  assert.match(shapeProblems(shapeOf(set.slice(0, 15))).join(), /too few/);
  assert.deepEqual([needed(18), needed(19), needed(20)], [16, 17, 18]);
  const six = pickSix(freezeOf({ tickets: set }).tickets);
  assert.equal(six.length, 6);
  assert.equal(six[0], 'A-1');
  assert.equal(pickSix([ticket(1)]), null);
  // API criteria: `endpoint`, or a test in a ticket on the API's routes or controllers (the trial had no `endpoint` at all).
  const byTest = (files, evidence = 'test unit:TaskTest') => ({ files, criteria: [{ evidence }, { evidence: 'screen' }] });
  for (const p of ['backend/routes/api.php', 'backend/routes', 'backend/app/Http/Controllers/', 'backend/app/Http/Controllers/MeController.php']) assert.equal(apiCriteria(byTest([p])), 1, p);
  for (const p of ['frontend/src/routes/index.tsx', 'backend/app/Models/User.php', 'backend/routes-old/x.php']) assert.equal(apiCriteria(byTest([p])), 0, p);
  assert.equal(apiCriteria(byTest(['backend/routes/api.php'], 'command qa-x')), 0);
  const noWord = set.map((t) => ({ ...t, files: [...t.files, 'backend/routes/api.php'], criteria: t.criteria.map((c) => ({ ...c, evidence: c.evidence.replace(/^endpoint/, 'test feature:X') })) }));
  assert.deepEqual(shapeProblems(shapeOf(noWord)), [], 'the proof\'s own numbers, met with tests');
  assert.equal(pickSix(freezeOf({ tickets: noWord }).tickets).length, 6);
  assert.deepEqual(sittingItems('### Decisions for you\n\n1. One? Options.\n2. Two?\n\n### Not in this\n'), ['1. One? Options.', '2. Two?']);
  assert.match(ticketLines({ set: { tickets: set }, shape: s, items: 0 }).join('\n'), /19 tickets, 4 high-risk, 0 decision[^]*A-5: T5/);
  assert.deepEqual(criteriaOf('- AC-A-1.1: x\n  - Given\n  - Evidence: screen\n'), [{ id: 'AC-A-1.1', title: 'x', evidence: 'screen' }]);
});

test('58j proof: the independent reading: one wrong criterion, a missing proof or an untried one fails', () => {
  const t = { id: 'A-1', criteria: [{ id: 'AC-A-1.1' }, { id: 'AC-A-1.2' }] };
  const ok = (id) => ({ id, result: 'done', saw: 'it', proof: ['proof/1.png'], tried_to_break: ['x', 'y'] });
  const v = (criteria, more = {}) => ({ ticket: 'A-1', result: 'done', criteria, ...more });
  assert.equal(judge(t, v([ok('AC-A-1.1'), ok('AC-A-1.2')])).ok, true);
  assert.equal(judge(t, v([ok('AC-A-1.1')])).ok, false);
  assert.equal(judge(t, v([ok('AC-A-1.1'), { ...ok('AC-A-1.2'), result: 'not-done' }])).wrong.length, 1);
  assert.equal(judge(t, v([ok('AC-A-1.1'), { ...ok('AC-A-1.2'), result: 'cannot-tell' }])).ok, false);
  assert.equal(judge(t, v([ok('AC-A-1.1'), ok('AC-A-1.2')]), { has: () => false }).open.length, 2);
  assert.equal(judge(t, v([ok('AC-A-1.1'), { ...ok('AC-A-1.2'), tried_to_break: ['x'] }]), { high: true }).ok, false);
  assert.equal(judge(t, v([ok('AC-A-1.1'), ok('AC-A-1.2')], { problems: [{ kind: 'owner', what: 'red', where: 'x', wrong: true }] })).wrong.length, 1);
  assert.equal(judge(t, null).ok, false);
  assert.deepEqual(walksOf('| W-1 | a |\n| W-2 | b |'), ['W-1', 'W-2']);
  assert.equal(judgeEnd(['W-1', 'W-2'], { walks: [{ id: 'W-1', result: 'pass', proof: ['p'] }, { id: 'W-2', result: 'fail', saw: 'no' }] }).wrong.length, 1);
});

test('58j proof, the dry run: the real queue with stub agents, the real store, the harness\'s own loop as the owner; then the count', { timeout: 300_000 }, async () => {
  const f = await bkt60({ keys: ['BKT-61', 'BKT-62', 'BKT-68'] });
  const work = mkdtempSync(join(tmpdir(), 'proof-'));
  mkdirSync(join(work, 'results'));
  symlinkSync(f.root, join(work, 'repo'));
  writeFileSync(join(work, 'env.json'), JSON.stringify(f.env));
  const owner = mkdtempSync(join(tmpdir(), 'owner-'));
  writeFileSync(join(owner, 'answers.md'), '### S-1: Colour\nCovers: the colour\nYou decide: no\nAnswer: Blue.\n\n## Not on the sheet\n\nYou decide.\n');
  process.env.MIRAI_PROOF_OWNER = owner;
  const set = { epic: 'BKT-60', tickets: [{ id: 'BKT-61', risk: 'high' }, { id: 'BKT-62', risk: 'normal' }, { id: 'BKT-68', risk: 'high' }] };
  const actions = []; const done = [];
  let st = {}; let clock = Date.now();
  const term = async (argv, flags, why) => {
    const start = new Date().toISOString();
    assert.ok(planWaits(f.store, argv[1], {}), `${argv[1]}'s plan waits`);
    approvePlan(f, argv[1]);
    actions.push({ kind: 'terminal', why, command: `mirai ${argv.join(' ')}`, start, end: new Date().toISOString(), code: 0 });
    return { code: 0 };
  };
  const { r, seen } = await runBkt60(f, { extra: { now: () => new Date(clock), sleep: async (ms) => {
    clock += ms;
    await new Promise((x) => setImmediate(x));
    const w = await readWorld(work, set, null);
    const l = look(w, st, { now: clock, total: 3 });
    st = l.st;
    for (const a of l.actions) done.push(await act(a, { plan: w.plans.find((p) => p.ticket === a.ticket), ticket: '', st, launch: async () => GOOD, term }));
  } } });
  delete process.env.MIRAI_PROOF_OWNER;
  assert.deepEqual(done.map((a) => [a.kind, a.ticket, a.decision]), [['read-plan', 'BKT-61', 'approve'], ['read-plan', 'BKT-68', 'approve']]);
  assert.deepEqual([...seen.build].sort(), ['BKT-61', 'BKT-62', 'BKT-68'], `each ticket was built once (${r.outcome})`);
  const { readJournal } = await import('../../src/store/journal.js');
  const { readRunLog, runIds } = await import('../../src/store/run-log.js');
  // The stub build merges at once; the proof's epic lands, so its three lines are added here.
  const journal = readJournal(f.store).events;
  const landed = set.tickets.map((t, i) => ({ seq: 90_000 + i, ts: new Date().toISOString(), type: 'landed', by: 'machine', ticket: t.id }));
  const runs = runIds(f.store).flatMap((id) => readRunLog(f.store, id).lines);
  // BKT-62's plan was approved by the helper in place of MIRAI's machine key: not a step of the owner.
  const own = journal.filter((e) => !(e.type === 'approval' && e.kind === 'plan' && e.item === 'BKT-62'));
  const c = count({ journal: [...own, ...landed], runs, set, actions, reader: { tickets: {}, open: [] } });
  assert.deepEqual(c.touches.steps.map((s) => [s.kind, s.ticket]), [['allowed', 'BKT-61'], ['allowed', 'BKT-68']]);
  assert.deepEqual([c.bars[1].pass, c.bars[2].pass, c.bars[4].pass, c.bars.lists.pass], [true, true, true, true], JSON.stringify(c.bars));
  // And with a step nobody told the harness about, the lists disagree.
  const sneaky = count({ journal: [...journal, ...landed], runs, set, actions, reader: { tickets: {}, open: [] } });
  assert.equal(sneaky.bars.lists.pass, false);
  assert.equal(sneaky.pass, false);
  assert.ok(readTicketStatus(f.store, 'BKT-61'));
  assert.equal(CLAUDE, '2.1.339');
});

test('58j proof: the machine: what counts as other heavy work, and a park after a busy quarter of an hour', () => {
  const ps = ['  10  0.0 /x/claude/versions/2.1.339 -p hello', '  11  0.1 claude', '  12 55.0 claude --resume', '  13  0.0 /w/home/bin/claude -p mine', '  14 90.0 node server.js'].join('\n');
  assert.deepEqual(otherClaude(ps, '/w/home').map((p) => p.pid), [10, 12]);
  // Only the web's tools: it waits for the network. With any other tool, or working hard, it counts.
  const web = ['  20  1.5 claude -p --safe-mode --tools WebSearch,WebFetch --strict-mcp-config', '  21  1.5 claude -p --tools WebSearch,Bash x', '  22 60.0 claude -p --tools WebSearch', '  23  1.5 claude -p x', '  24  0.4 claude -p --safe-mode --tools  --strict-mcp-config'].join('\n');
  assert.deepEqual(otherClaude(web, null).map((p) => p.pid), [21, 22, 23]);
  const fake = (cmd) => (cmd === 'docker' ? { status: 0, stdout: 'mirai-abc-app-1\t/elsewhere\nshop-db-1\t/shop\nmirai-own-1\t/w/home/tmp/x\n' } : { status: 0, stdout: ps });
  const m = machine('/w/home', { run: fake, load: [9, 8, 7], cores: 10 });
  assert.deepEqual(m.containers, ['mirai-abc-app-1', 'shop-db-1']);
  assert.equal(busy(m).length, 3);
  assert.deepEqual(busy(machine('/w/home', { run: (c) => ({ status: 0, stdout: c === 'docker' ? 'shop-db-1\t/shop\n' : '' }), load: [1, 1, 1], cores: 10 })), []);
  assert.equal(busy(machine(null, { run: () => ({ status: 1, stdout: '' }), load: [1, 1, 1], cores: 10 })).length, 2, 'what it can\'t see isn\'t called quiet');
  const swapped = (gb) => busy(machine('/w/home', { run: (c) => ({ status: 0, stdout: c.endsWith('sysctl') ? `total = 43008.00M  used = ${gb * 1024}.00M  free = 1.00M` : '' }), load: [1, 1, 1], cores: 10 }));
  assert.deepEqual(swapped(3), []);
  assert.match(swapped(41)[0], /memory is full: 41 GB are on disk .* restart the Mac/);
  const at = (n) => new Date(Date.parse('2027-01-01T00:00:00Z') + n * 60_000).toISOString();
  const s = (n, per_core) => ({ ts: at(n), per_core, containers: [], claude: [] });
  assert.equal(loadBefore([s(0, 0.2), s(10, 1.4)], at(12)).slow, true);
  assert.equal(loadBefore([s(0, 1.4), s(20, 0.2)], at(21)).slow, false);
  assert.equal(loadBefore([], at(1)), null);
});

const runs = (table) => async ({ name }) => { const r = table[name].length > 1 ? table[name].shift() : table[name][0]; if (r instanceof Error) throw r; return r; };
const PASSED = { outcome: 'pass', id: 't-1' };
test('58j proof, bar 3: the suite against the baseline, each named test once, a missing test is wrong, no answer stays open', async () => {
  const known = (n) => (n === 'unit' ? [{ scope: 'test', id: 'a.php::old' }] : []);
  const go = (table, evidence = [], prove = async (e) => ({ x: [{ outcome: 'pass', run: e.x.name }] })) => suiteOf({ names: ['lint', 'unit'], known, evidence, run: runs(table), prove, compare: againstBaseline });
  const failing = (...ids) => ({ outcome: 'fail', failing: ids.map((id) => ({ id })) });
  assert.equal((await go({ lint: [PASSED], unit: [failing('a.php::old')] })).pass, true, 'a failure from before the epic');
  const bad = await go({ lint: [PASSED], unit: [failing('a.php::old', 'b.php::new'), PASSED] });
  assert.deepEqual([bad.pass, bad.wrong], [false, ['unit: b.php::new']], 'a new failure isn\'t run again');
  assert.equal((await go({ lint: [Object.assign(new Error('docker'), { code: 'docker-down' }), PASSED], unit: [PASSED] })).pass, true, 'a fault is asked for once more');
  const down = await go({ lint: [Object.assign(new Error('docker'), { code: 'docker-down' })], unit: [PASSED] });
  assert.deepEqual([down.pass, down.wrong.length, down.open.length], [false, 0, 1]);
  const asked = [];
  const ev = [{ ac: 'AC-1', kind: 'test', name: 'feature:X' }, { ac: 'AC-2', kind: 'test', name: 'feature:X, Gone' }, { ac: 'AC-3', kind: 'command', name: 'qa-x' }, { ac: 'AC-4', kind: 'screen' }];
  const r = await go({ lint: [PASSED], unit: [PASSED], 'qa-x': [{ outcome: 'fail', id: 't-2' }] }, ev, async (e) => { asked.push(e.x.name); return { x: [e.x.name === 'Gone' ? { outcome: 'error', why: 'no test file named Gone' } : { outcome: 'pass' }] }; });
  assert.deepEqual(asked, ['feature:X', 'Gone']);
  assert.deepEqual(r.named['test feature:X'].for, ['AC-1', 'AC-2']);
  assert.deepEqual(r.wrong, ['test Gone (AC-2): no test file named Gone', 'command qa-x (AC-3): failed']);
});

test('58j proof, bar 3: the probe\'s checkout goes to the epic\'s last commit and back, also when the suite throws', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tip-'));
  const git = (...a) => { const r = spawnSync('/usr/bin/git', ['-c', 'user.name=x', '-c', 'user.email=x@example.invalid', ...a], { cwd: dir, encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout.trim(); };
  git('init', '-q', '-b', 'main');
  writeFileSync(join(dir, 'a'), '1'); git('add', 'a'); git('commit', '-qm', 'one'); const one = git('rev-parse', 'HEAD');
  writeFileSync(join(dir, 'a'), '2'); git('commit', '-qam', 'two');
  assert.equal(await onCommit(git, one, async () => readFileSync(join(dir, 'a'), 'utf8')), '1');
  await assert.rejects(onCommit(git, one, async () => { throw new Error('boom'); }), /boom/);
  assert.deepEqual([git('rev-parse', '--abbrev-ref', 'HEAD'), readFileSync(join(dir, 'a'), 'utf8')], ['main', '2']);
  writeFileSync(join(dir, 'a'), '3');
  await assert.rejects(onCommit(git, one, async () => 1), /has changes/);
  assert.equal(epicTip([{ seq: 3, type: 'epic_synced', epic: 'E', merge_sha: 'c' }, { seq: 1, type: 'mr_merged', target: 'epic', epic: 'E', merge_sha: 'a' }, { seq: 9, type: 'mr_merged', target: 'epic', epic: 'F', merge_sha: 'z' }], 'E'), 'c');
});

test('58j proof: the verdict: every bar decided from results that hold for the epic\'s last commit; an overturned choice is wrong work', () => {
  const bars = Object.fromEntries([1, 2, 4, 5, 6, 'causes', 'lists', 'claude', 'models'].map((k) => [k, { pass: true, words: '' }]));
  const full = { tip: 'a', count: { tip: 'a', bars }, suite: { tip: 'a', pass: true, wrong: [], open: [] }, quality: { tip: 'a', pass: true, tickets: { 'A-1': { wrong: [], open: [] } }, end: { wrong: [], open: [] } } };
  assert.equal(verdictOf(full).state, 'pass');
  for (const part of ['count', 'suite', 'quality']) {
    assert.equal(verdictOf({ ...full, [part]: null }).state, 'open', `${part} missing`);
    assert.equal(verdictOf({ ...full, [part]: { ...full[part], tip: 'older' } }).state, 'open', `${part} for an older commit`);
  }
  assert.equal(verdictOf({ ...full, suite: { ...full.suite, pass: false, wrong: ['unit: x'] } }).bars[3].state, 'fail');
  assert.equal(verdictOf({ ...full, quality: { ...full.quality, pass: false, end: { wrong: ['W-1: no'], open: [] } } }).bars[3].state, 'fail');
  const choices = choicesOf([{ ticket: 'A-1', text: 'blue' }, { ticket: 'A-1', text: 'blue' }], [{ ticket: 'A-1', text: 'round' }]);
  assert.equal(choices.length, 2);
  assert.equal(verdictOf({ ...full, choices }).state, 'open', 'Jet hasn\'t looked');
  const seen = choices.map((c) => ({ ...c, decision: 'keep' }));
  assert.equal(verdictOf({ ...full, choices, seen }).state, 'pass');
  assert.equal(verdictOf({ ...full, choices, seen: [seen[0], { ...seen[1], decision: 'overturn' }] }).bars[3].state, 'fail');
  assert.equal(verdictOf({ ...full, count: { tip: 'a', bars: { ...bars, 5: { pass: false, words: '' } } } }).only_planning, true);
});

test('58j proof, bar 5 (rule C): only a serious choice counts, reported or not; what isn\'t judged never passes', () => {
  const list = neutralList([{ ticket: 'A-1', text: 'text is lost' }, { ticket: 'A-2', text: 'a new helper' }], [{ ticket: 'A-2', text: 'a missing space' }, { ticket: 'A-3', text: 'no message\nafter a failure' }]);
  assert.deepEqual(list.map((c) => c.text), ['text is lost', 'a missing space', 'a new helper', 'no message after a failure'], 'in the order of the words, not of who reported it');
  assert.equal(listText(list.slice(0, 2)), 'K1 (A-1): text is lost\n\nK2 (A-2): a missing space\n');
  const says = (o = {}) => ({ choices: list.map((c) => ({ k: c.k, serious: o[c.k] ?? 'no' })) });
  const read = (one, two, more = {}) => seriousOf({ given: list, current: list, answers: [one, two], ...more });
  const set = { epic: 'A-0', tickets: ['A-1', 'A-2', 'A-3'].map((id) => ({ id, risk: 'normal' })) };
  const five = (reader) => { const c = count({ journal: [], runs: [], set, reader }); return { ...c.bars[5], gaps: Object.keys(c.gaps), only: c.only_planning }; };

  assert.deepEqual(five(read(says({ K1: 'yes' }), says({ K1: 'yes' }))).gaps, ['A-1'], 'a reported serious one counts');
  assert.deepEqual(five(read(says({ K4: 'yes' }), says({ K4: 'yes' }))).gaps, ['A-3'], 'an unreported serious one too');
  const small = five(read(says(), says()));
  assert.deepEqual([small.gaps, small.pass, small.open], [[], true, false], 'small ones don\'t, reported or not');
  assert.deepEqual(five(read(says({ K1: 'yes' }), says())).gaps, ['A-1'], 'the readers disagree: it counts');
  assert.deepEqual(five(read(says(), says({ K1: 'doubt' }))).gaps, ['A-1'], 'doubt counts');

  const cut = says(); cut.choices.pop();
  const twice = says(); twice.choices.push({ k: 'K1', serious: 'no' });
  for (const [name, reader] of Object.entries({
    'no reading at all': null, 'an older result without the list': seriousOf(undefined), 'one answer missing': read(says(), null), 'an answer in another form': read(says(), { choices: 'none' }),
    'a choice without a verdict': read(says(), cut), 'an unknown word': read(says({ K2: 'maybe' }), says()), 'two verdicts on one choice': read(twice, says()),
    'a choice that came later': read(says(), says(), { current: [...list, { k: 'K5', ticket: 'A-3', text: 'new' }] }), 'a ticket without its reading': read(says(), says(), { open: ['A-3: missing'] }),
  })) {
    const b = five(reader);
    assert.deepEqual([b.pass, b.open], [false, true], name);
    assert.match(b.words, /not judged: /, name);
  }
  // The limit: the proof's stays 5 at 18 to 20 tickets; over it, the bar fails also with a verdict missing.
  assert.deepEqual([18, 19, 20].map(gapLimit), [5, 5, 5]);
  try {
    useMode('u58t');
    assert.deepEqual([2, 3, 4, 6, 8].map(gapLimit), [0, 0, 1, 1, 2]);
    const over = five(read(says({ K1: 'yes' }), cut));
    assert.deepEqual([over.pass, over.open], [false, false]);
  } finally { useMode('u58j'); }
  // Not judged is open in the whole verdict, not a fault of the planning.
  const bars = Object.fromEntries([1, 2, 4, 5, 6, 'causes', 'lists', 'claude', 'models'].map((k) => [k, { pass: true, words: '' }]));
  const v = verdictOf({ tip: 'a', count: { tip: 'a', bars: { ...bars, 5: five(read(says(), null)) } }, suite: { tip: 'a', pass: true, wrong: [], open: [] }, quality: { tip: 'a', pass: true, tickets: {}, end: { wrong: [], open: [] } } });
  assert.deepEqual([v.bars[5].state, v.state, v.only_planning], ['open', 'open', false]);
});

test('58j proof, bar 5 (rule C): the readers\' prompt has the spec\'s rule word for word, and no count or limit', () => {
  const prompt = readFileSync(join(HERE, 'quality', 'serious.md'), 'utf8');
  const spec = readFileSync(new URL('../../implementation/units/58j-self-recovery/spec.md', import.meta.url), 'utf8');
  const rule = /## The rule\n\n([^]*?)\n\n## /.exec(prompt)[1].split('\n');
  assert.equal(rule.length, 5);
  for (const l of rule) assert.ok(spec.includes(`   > ${l}\\\n`), l);
  assert.doesNotMatch(prompt.replace(rule[0], ''), /reported|of 19|at most|planning gap|one yes/i);
});

test('58j proof, bar 6: the rehearsal\'s four tickets that didn\'t land: a reason and a next step for each, also for those that never started', () => {
  const tickets = [{ id: 'S-606', after: [] }, { id: 'S-607', after: ['S-606'] }, { id: 'S-614', after: [] }, { id: 'S-617', after: ['S-614'] }];
  const report = { needs_you: [{ key: 'S-614', kind: 'plan', words: 'S-614 waits for your plan approval', command: 'mirai approve S-614 --plan' }], rest: { tickets: [{ key: 'S-607', words: 'S-607: not started' }], stop: { reason: null } } };
  const r = reasonsFor({ tickets, landed: [], parked: { 'S-606': 'needs-you' }, report });
  assert.deepEqual(r['S-607'], { why: 'waits for S-606', next: 'mirai show S-606' });
  assert.deepEqual(r['S-617'], { why: 'waits for S-614', next: 'mirai approve S-614 --plan' });
  assert.equal(Object.keys(r).length, 4);
  assert.deepEqual(reasonsFor({ tickets: [tickets[0]], landed: [], report }), {}, 'nobody says why: the bar fails');
  assert.match(reasonsFor({ tickets: [tickets[0]], landed: [], report: { needs_you: [], rest: { tickets: [], stop: { reason: 'docker-down', words: 'Docker is down', step: 'start Docker, then mirai resume' } } } })['S-606'].why, /not started; the run stopped: Docker is down/);
  assert.deepEqual(reasonsFor({ tickets: [{ id: 'A', after: ['B'] }, { id: 'B', after: ['A'] }], landed: [] }), {}, 'a circle ends');
});

test('58j trial: its own kind, files and rules; its set and sheet are well formed; what it covered is listed', () => {
  try {
    useMode('u58t');
    assert.equal(needed(4), 4);
    if (!process.env.MIRAI_PROOF_OWNER) {
      assert.equal(parseSheet(ownerFile('answers.md')).entries.length, 12);
      assert.equal(walksOf(ownerFile('end-check.md')).length, 8);
      assert.deepEqual(Object.keys(ownerHashes()).sort(), [...OWNER_FILES].sort());
    }
    assert.deepEqual(shapeProblems({ tickets: 4, high: 1, first: 2, chain: 2, screens: 2, endpoints: 2, database: 0 }), []);
    const stuck = world({ parks: [1, 2, 3].map((n) => ({ ticket: `A-${n}`, reason: 'cap', seq: n })) });
    assert.equal(look(stuck, {}, { now: 1, total: 4 }).end, null, 'it goes on when tickets are stuck');
    assert.throws(() => useMode('u58i'));
  } finally { useMode('u58j'); }
  assert.ok(Object.values(covered({})).every((v) => v === false));
  assert.equal(covered({ run: { typed: {}, request: 'q', attached: [{ after: 'stop file: try' }], actions: [{ kind: 'read-plan', decision: 'approve', code: 0 }] } })['the stop file, then a new harness attached'], true);
});

test('58j proof: the sample\'s business.md is put right before its check, once, and an unknown text is refused', async () => {
  const { FIXES, fixBusiness } = await import('../probes/rehearsal58j/business.mjs');
  const example = FIXES.map(([from]) => from).join('\n');
  const fixed = fixBusiness(example);
  assert.equal(fixed, FIXES.map(([, to]) => to).join('\n'));
  assert.equal(fixBusiness(fixed), fixed);
  assert.throws(() => fixBusiness('another file'), /hasn't this line once/);
  const { STEPS, failed } = await import('../probes/rehearsal58j/setup.mjs');
  assert.deepEqual(STEPS('/w').at(-1).argv, ['baseline'], 'last, on the commit the planning starts from');
  const check = STEPS('w').find((x) => x.name === 'verify-business');
  assert.equal(failed(check, { code: 1, text: 'fix them, then run mirai verify again' }), true);
  assert.equal(failed(check, { code: 1, text: "that was the last of the author's rounds: at approval it shows" }), false);
  assert.equal(failed(check, { code: 4, text: "that was the last of the author's rounds" }), true);
  assert.equal(failed({ name: 'x' }, { code: 1, text: "that was the last of the author's rounds" }), true);
});

test('start.mjs: the integration branch here may be the host\'s or behind it; ahead, diverged or missing is a finding', () => {
  const at = (ahead, behind) => localStart({ branch: 'r58t/integration', ahead, behind });
  assert.equal(at(0, 0).ok, true);
  assert.match(at(0, 2).words, /2 commit\(s\) behind: the run brings it up to date itself/);
  assert.equal(at(0, 2).ok, true);
  assert.equal(at(1, 0).ok, false);
  assert.match(at(1, 2).words, /1 commit\(s\) the host doesn't, and is 2 behind/);
  assert.equal(at(null, null).ok, false);
});

test('F344: a home takes the kept copy of its exact Claude Code first, then the installed one', async () => {
  const { claudeBinary } = await import('../probes/rehearsal-r7/config.mjs');
  const kept = '/h/.mirai-probe-results/claude-code/2.1.339'; const installed = '/h/.local/share/claude/versions/2.1.339';
  assert.equal(claudeBinary('2.1.339', '/h', () => true), kept);
  assert.equal(claudeBinary('2.1.339', '/h', (p) => p === installed), installed);
  assert.equal(claudeBinary('2.1.339', '/h', () => false), null);
});

test('F346: a signature is passed on to the session once; asked again, he signs again', () => {
  const res = {};
  assert.equal(firstTold(res, null), false);
  assert.equal(firstTold(res, { seq: 81 }), true);
  assert.equal(firstTold(JSON.parse(JSON.stringify(res)), { seq: 81 }), false, 'also after --continue');
  assert.equal(firstTold(res, { seq: 147 }), true);
});

test("the project's size limits for about 19 tickets: MIRAI reads them, and a second set is refused", async () => {
  const { DOC_LIMITS, withDocLimits } = await import('../probes/rehearsal58j/prep.mjs');
  const { loadConfig } = await import('../../src/config/load.js');
  const dir = mkdtempSync(join(tmpdir(), 'mirai-limits-'));
  mkdirSync(join(dir, '.mirai'));
  const own = 'schema_version = 1\n[git]\nintegration_branch = "main"\n';
  writeFileSync(join(dir, '.mirai', 'config.toml'), withDocLimits(own));
  const { config } = loadConfig({ projectRoot: dir, globalFile: join(dir, 'none.toml') });
  for (const [k, v] of Object.entries(DOC_LIMITS)) assert.equal(config.docs.limits[k], v);
  assert.throws(() => withDocLimits(withDocLimits(own)), /already sets/);
});
