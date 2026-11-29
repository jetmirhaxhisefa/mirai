import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { main } from '../../src/cli/main.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { buildRecordPath } from '../../src/agent/build.js';
import { acceptedFindings, ownerAnswers, readDisputes, reviewStart, writeDisputes } from '../../src/agent/review.js';
import { findingFingerprint } from '../../src/findings/findings.js';
import { parkLoop, readLoop } from '../../src/loop/guard.js';
import { parkTicket } from '../../src/loop/park.js';
import { unparkCommand } from '../../src/run/drive.js';
import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { openStore } from '../../src/store/home.js';
import { appendEvent, readJournal } from '../../src/store/journal.js';
import { readTicketStatus, writeTicketStatus } from '../../src/store/tickets.js';
import { proposeCause, sortItems, suggest } from '../../src/unpark/interview.js';
import { installed } from '../tests/run-fixture.js';

// Unit 46, part A: mirai unpark (T1), the park interview (T2), the dispute cause and the logged
// fields (T3). No model, no launch: the parks are written as the loop guard, the review and the
// build write them.

const T = 'SAMPLE-7';

function repo() {
  const f = installed({ files: { 'app/a.js': 'one\ntwo\nthree\n' } });
  const key = createKeyPair(f.env);
  writePublicKeyFile(f.root, key.keyId, key.publicPem);
  f.git('add', '-A');
  f.git('commit', '-qm', 'key');
  const store = openStore({ cwd: f.root, env: f.env });
  return { ...f, store, head: () => f.git('rev-parse', 'HEAD') };
}

async function tty(f, argv, answers = []) {
  let out = '';
  let err = '';
  const stdin = Readable.from([`${answers.join('\n')}\n`]);
  stdin.isTTY = true;
  const code = await main(argv, { stdin, stdout: { isTTY: true, write: (s) => (out += s) }, stderr: { write: (s) => (err += s) }, env: f.env, cwd: f.root });
  return { code, out, err };
}

// A park as the step that found it writes it: the loop guard's (cap, repeat, no-progress, budget)
// parks the counters too.
function park(f, reason, { ticket = T, loop = ['cap', 'repeat', 'no-progress', 'budget'].includes(reason) } = {}) {
  if (!readTicketStatus(f.store, ticket)) writeTicketStatus(f.store, { ticket, state: 'in-progress' });
  if (loop) parkLoop(f.store, ticket, { reason, why: 'the guard says so' });
  parkTicket(f.store, ticket, { reason, why: 'test' });
}
const state = (f, ticket = T) => readTicketStatus(f.store, ticket).status;
const events = (f, type) => readJournal(f.store).events.filter((e) => e.type === type);

const finding = (o = {}) => ({ id: 'F1', severity: 'blocking', category: 'correctness', file: 'app/a.js', line: 2, symbol: 'two', basis: { kind: 'ac', ref: `AC-${T}.1` }, claim: 'Two is wrong.', ...o });
function review(f, n, { findings, commit = f.head(), outcome = 'changes' }) {
  const dir = join(f.store.dir, 'tickets', T);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const list = findings.map((x) => ({ ...x, fingerprint: findingFingerprint(x) }));
  writeFileSync(join(dir, `review-r${n}.json`), JSON.stringify({ n, commit, outcome, decision: { next: 'fix' }, findings: list }), { mode: 0o600 });
  return list;
}
function dispute(f, findings, { commit = f.head() } = {}) {
  writeDisputes(f.store, T, { review: 1, commit, at: new Date().toISOString(), disputes: findings.map((x) => ({ id: x.id, fingerprint: findingFingerprint(x), reason: `${x.id} is fine as it is.`, finding: x })), ruled: {} });
}
const built = (f, o) => writeFileSync(buildRecordPath(f.store, T), JSON.stringify({ outcome: 'handed-over', branch: 'mirai/sample-7', ...o }));

// ---- T1: unpark, each choice ----------------------------------------------------------------

test('46 T1: without a choice unpark is refused; flags that need a choice, two choices, bad rounds', async () => {
  const f = repo();
  park(f, 'scope');
  assert.equal((await tty(f, ['unpark', T], [])).code, EXIT.USAGE, 'the choice is typed, never a default');
  assert.equal((await tty(f, ['unpark', T, '--note', 'x'])).code, EXIT.USAGE);
  assert.equal((await tty(f, ['unpark', T, '--rounds', '2'])).code, EXIT.USAGE);
  assert.equal((await tty(f, ['unpark', T, '--retry', '--drop'])).code, EXIT.USAGE);
  for (const n of ['0', '11', '1.5', 'x']) assert.equal((await tty(f, ['unpark', T, '--retry', '--rounds', n])).code, EXIT.USAGE, n);
  const noLoop = await tty(f, ['unpark', T, '--retry', '--rounds', '2'], ['n', T]);
  assert.equal(noLoop.code, EXIT.BLOCKED, 'a scope park has no rounds to grant');
  assert.match(noLoop.err, /wasn't parked by the loop guard/);
  assert.equal(state(f).state, 'blocked', 'nothing was written');
  assert.equal(events(f, 'park_ruling').length, 0);
});

test('46 T1: drop: blocked → dropped, signed, the note kept; the ruling logged', async () => {
  const f = repo();
  park(f, 'environment');
  const r = await tty(f, ['unpark', T, '--drop'], ['not worth it', T]);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.match(r.out, /dropped: SAMPLE-7/);
  assert.equal(state(f).state, 'dropped');
  const [ruling] = events(f, 'park_ruling');
  assert.equal(ruling.by, 'human');
  assert.ok(ruling.signature);
  assert.deepEqual([ruling.choice, ruling.note, ruling.park_reason, ruling.suggestion, ruling.suggestion_taken, ruling.rounds], ['drop', 'not worth it', 'environment', 'retry', false, undefined]);
});

test('46 T1: the loop guard\'s parks unpark by retry with a grant: the normal rounds, --rounds n, the proof is your move', async () => {
  for (const reason of ['cap', 'repeat', 'no-progress', 'budget']) {
    const f = repo();
    park(f, reason);
    const r = await tty(f, ['unpark', T, '--retry', '--note', 'one more go'], [T]);
    assert.equal(r.code, EXIT.OK, `${reason}: ${r.err}`);
    assert.match(r.out, /in-progress again \(retry; .*\); 2 rounds granted/);
    const loop = readLoop(f.store, T);
    const move = events(f, 'status_written').filter((e) => e.by === 'human').at(-1);
    assert.deepEqual([loop.parked, loop.granted, loop.grants[0].proof, loop.grants[0].was.reason], [null, 2, move.seq, reason]);
    const [ruling] = events(f, 'park_ruling');
    assert.deepEqual([ruling.choice, ruling.rounds, ruling.move_seq, ruling.suggested_rounds, ruling.suggestion_taken], ['retry', 2, move.seq, 2, true]);
  }
  const g = repo();
  park(g, 'cap');
  const r = await tty(g, ['unpark', T, '--retry', '--rounds', '10'], ['the last word', T]);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.equal(readLoop(g.store, T).granted, 10);
  assert.equal(events(g, 'park_ruling')[0].suggestion_taken, false, '10 isn\'t MIRAI\'s 2');
  // The next park's command names the retry (30c's rule, unit 46's grant).
  assert.match(unparkCommand(T, 'cap'), /^mirai unpark SAMPLE-7 --retry \(grants/);
});

test('46 T1: re-plan for any park, once; a second one is refused with "drop or retry"; a loop park gets rounds for the new plan', async () => {
  const f = repo();
  park(f, 'scope');
  const r = await tty(f, ['unpark', T, '--replan'], ['the plan missed the config file', T]);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.match(r.out, /ready-for-dev again \(re-plan; .*\); next: mirai plan SAMPLE-7/);
  assert.deepEqual([state(f).state, state(f).replans], ['ready-for-dev', 1]);
  // The plan step moves it on; it parks again.
  writeTicketStatus(f.store, { ticket: T, state: 'in-progress', replans: 1 }, { expectSeq: state(f).seq });
  parkTicket(f.store, T, { reason: 'scope' });
  const again = await tty(f, ['unpark', T, '--replan'], ['again', T]);
  assert.equal(again.code, EXIT.BLOCKED);
  assert.match(again.err, /had its one re-plan: drop or retry/);
  const typed = await tty(f, ['unpark', T], ['A']);
  assert.equal(typed.code, EXIT.BLOCKED, 'typed in the interview too');
  assert.match(typed.out, /A: re-plan \(used: drop or retry\)/);
  // The loop guard's re-plan count counts too.
  const g = repo();
  park(g, 'cap');
  const r2 = await tty(g, ['unpark', T, '--replan'], ['new plan', T]);
  assert.equal(r2.code, EXIT.OK, r2.err);
  assert.deepEqual([readLoop(g.store, T).parked, readLoop(g.store, T).granted], [null, 2]);
  assert.equal(events(g, 'park_ruling')[0].rounds, 2);
});

test('46 T1: the old shortcuts keep working: --retry on a scope park, --accept on a dispute', async () => {
  const f = repo();
  park(f, 'scope');
  const r = await tty(f, ['unpark', T, '--retry'], ['looked at it', T]);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.equal(state(f).state, 'in-progress');
  const g = repo();
  dispute(g, [finding()]);
  park(g, 'disputed');
  const a = await tty(g, ['unpark', T, '--accept', 'F1'], ['the cascade keeps them', T]);
  assert.equal(a.code, EXIT.OK, a.err);
  assert.equal(state(g).state, 'in-review');
  assert.equal(acceptedFindings(g.store, T)[0].as, 'false-positive');
  const [ruling] = events(g, 'park_ruling');
  assert.equal(ruling.choice, 'accept');
  assert.equal(ruling.dispute_cause, 'reviewer-wrong', 'the dispute cause from the flags: the proposal');
  assert.equal(ruling.cause_confirmed, false);
});

// ---- T2: the park interview -----------------------------------------------------------------

test('46 T2: sorting: a dispute, a scope finding and a plan question need you; a failing test and an undisputed finding are just fixed', () => {
  const items = [
    { source: 'dispute', id: 'F1', finding: finding() },
    { source: 'finding', id: 'F2', finding: finding({ id: 'F2', category: 'scope' }) },
    { source: 'finding', id: 'F3', finding: finding({ id: 'F3', basis: { kind: 'adr', ref: 'ADR-1' } }) },
    { source: 'finding', id: 'F4', finding: finding({ id: 'F4' }) },
    { source: 'failure', id: 'unit:t' },
    { source: 'plan', id: 'plan-L3', text: 'Retry (open)' },
  ];
  const { needs, fix } = sortItems(items);
  assert.deepEqual(needs.map((x) => x.id), ['F1', 'F2', 'F3', 'plan-L3']);
  assert.deepEqual(fix.map((x) => x.id), ['F4', 'unit:t']);
});

test('46 T2: the suggestion: re-plan when an answer changes scope, 1 round when all are clear, the normal rounds otherwise', () => {
  const q = [{}, {}];
  assert.deepEqual(suggest({ parkReason: 'cap', loopParked: true, questions: q, answered: [{ answer_type: 'answered', decision_type: 'scope' }, { answer_type: 'reviewer-wrong' }] }).choice, 'replan');
  assert.deepEqual(suggest({ parkReason: 'cap', loopParked: true, questions: q, answered: [{ answer_type: 'answered', decision_type: 'scope' }], replansLeft: false }).choice, 'retry');
  assert.equal(suggest({ parkReason: 'cap', loopParked: true, questions: q, answered: [{ answer_type: 'not-a-decision', decision_type: 'other' }, { answer_type: 'reviewer-wrong' }] }).rounds, 1);
  assert.equal(suggest({ parkReason: 'cap', loopParked: true, normalRounds: 3, questions: q, answered: [{ answer_type: 'left-open' }, { answer_type: 'reviewer-wrong' }] }).rounds, 3);
  assert.equal(suggest({ parkReason: 'cap', loopParked: true, questions: [], answered: [] }).rounds, 2, 'nothing asked: the normal rounds');
  assert.equal(suggest({ parkReason: 'scope', questions: [], answered: [] }).rounds, undefined, 'no rounds for a park that isn\'t the guard\'s');
});

test('46 T2: a park with nothing to ask goes straight to the choice; the interview\'s retry grants the rounds you confirm', async () => {
  const f = repo();
  park(f, 'budget');
  const r = await tty(f, ['unpark', T], ['B', '', 'budget raised', '', T]);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.doesNotMatch(r.out, /need(s)? you/);
  assert.match(r.out, /MIRAI suggests: retry, 2 rounds, because nothing needed a decision/);
  assert.equal(readLoop(f.store, T).granted, 2);
  assert.equal(events(f, 'park_ruling')[0].suggestion_taken, true);
  assert.equal(events(f, 'park_question').length, 0);
});

test('46 T2: the four answers on a dispute and what each writes; your answer reaches the developer\'s fix input, signed', async () => {
  const f = repo();
  const head = f.head();
  const list = [finding(), finding({ id: 'F2', symbol: 'three', line: 3, basis: undefined }), finding({ id: 'F3', symbol: 'one', line: 1, basis: { kind: 'rule', ref: 'R-2' } }), finding({ id: 'F4', symbol: 'x', basis: { kind: 'repro', ref: 'npm test' } })];
  review(f, 1, { findings: list });
  dispute(f, list);
  built(f, { commit: head, head });
  park(f, 'disputed');
  const answers = [
    'A', 'Two must stay, but say it in the log.', // F1: your answer
    '', // F2: the guess (B, no basis: the reviewer is wrong)
    'c', // F3: not a decision
    'D', // F4: leave it open
    '', 'n', '', 'y', 'docs/mirai/prd.md#Scope', 'n', '', 'n', '', // the cause, per finding
    'B', 'settled', '', T,
  ];
  const r = await tty(f, ['unpark', T], answers);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.match(r.out, /4 decisions need you, one at a time/);
  assert.match(r.out, /Q-2 \(other\): F2[^]*Guess: B, because it cites no AC, ADR or rule/);
  assert.equal(state(f).state, 'in-progress', 'F1 and F3 stand');
  const d = readDisputes(f.store, T);
  assert.deepEqual(d.ruled, { F1: 'stands', F2: 'accepted', F3: 'stands', F4: 'accepted' });
  assert.deepEqual(acceptedFindings(f.store, T).map((a) => [a.id, a.as]), [['F2', 'false-positive'], ['F4', 'left-open']]);
  const kept = ownerAnswers(f.store, T);
  assert.deepEqual(kept.map((a) => a.answer_type), ['answered', 'not-a-decision']);
  const answersLogged = events(f, 'park_answer');
  assert.deepEqual(answersLogged.map((e) => e.answer_type), ['answered', 'reviewer-wrong', 'not-a-decision', 'left-open']);
  assert.ok(answersLogged.every((e) => e.by === 'human' && e.signature), 'your answers are signed');
  assert.equal(kept[0].seq, answersLogged[0].seq);
  assert.equal(answersLogged[0].text, 'Two must stay, but say it in the log.');
  // The developer's next fix round: the findings that stand, your answer in F1's suggestion.
  const from = reviewStart(f.store, T, { outcome: 'handed-over', commit: head, branch: 'mirai/sample-7' });
  assert.deepEqual(from.findings.map((x) => x.id), ['F1', 'F3']);
  assert.match(from.findings[0].suggestion, /^The owner's answer, signed \(journal seq \d+\); apply it: Two must stay/);
  assert.equal(from.findings[1].suggestion, undefined);
});

test('46 T2: every review item dismissed: the retry goes back to review', async () => {
  const f = repo();
  dispute(f, [finding()]);
  park(f, 'disputed');
  const r = await tty(f, ['unpark', T], ['B', '', 'n', '', 'B', 'wrong call', '', T]);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.equal(state(f).state, 'in-review');
  assert.match(r.out, /in-review again \(accept;/);
});

// ---- T3: the dispute cause and the logged fields ----------------------------------------------

test('46 T3: a cap park with no open finding asks nothing extra; with one, every field is written', async () => {
  const f = repo();
  park(f, 'cap');
  assert.equal((await tty(f, ['unpark', T, '--retry'], ['go', T])).code, EXIT.OK);
  const [plainRuling] = events(f, 'park_ruling');
  assert.equal(plainRuling.dispute_cause, undefined);
  assert.equal(plainRuling.findings, undefined);

  const g = repo();
  const first = g.head();
  review(g, 1, { findings: [finding()], commit: first });
  writeFileSync(join(g.root, 'app/a.js'), 'one\nTWO\nthree\n');
  g.git('commit', '-qam', 'fix');
  built(g, { commit: g.head(), head: g.head() });
  park(g, 'cap');
  // F1 is undisputed and about correctness: just fixed, no question; then the cause.
  const r = await tty(g, ['unpark', T], ['', 'y', 'docs/mirai/prd.md#Scope', 'B', '', 'still broken', 'plan', T]);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.match(r.out, /just fix it[^]*F1: Two is wrong/);
  assert.match(r.out, /MIRAI's pick from the findings' history: valid-not-fixed/);
  const [ruling] = events(g, 'park_ruling');
  assert.deepEqual([ruling.dispute_cause, ruling.cause_proposed, ruling.cause_confirmed, ruling.missed_decision, ruling.rounds], ['valid-not-fixed', 'valid-not-fixed', true, 'plan', 2]);
  assert.deepEqual(ruling.findings, [{ id: 'F1', fingerprint: findingFingerprint(finding()), first_round: 1, ruling: 'not-a-decision', lines_changed: true, test_could_decide: true, document_at_fault: 'docs/mirai/prd.md#Scope' }]);
  assert.ok(ruling.signature);
});

test('46 T3: the cause can be changed; an unknown one is refused; repeat_of links a question asked again', async () => {
  const f = repo();
  dispute(f, [finding()]);
  park(f, 'disputed');
  const bad = await tty(f, ['unpark', T], ['C', 'nonsense']);
  assert.equal(bad.code, EXIT.USAGE);
  const r = await tty(f, ['unpark', T], ['C', 'spec-unclear', 'n', '', 'B', 'fix it', '', T]);
  assert.equal(r.code, EXIT.OK, r.err);
  const [ruling] = events(f, 'park_ruling');
  assert.deepEqual([ruling.dispute_cause, ruling.cause_proposed], ['spec-unclear', 'valid-not-fixed']);
  const [q1] = events(f, 'park_question');
  assert.deepEqual([q1.decision_type, q1.source, q1.finding, q1.repeat_of], ['scope', 'dispute', 'F1', undefined]);
  // The same finding disputed again, parked again: its question is a repeat of the first.
  writeTicketStatus(f.store, { ticket: T, state: 'in-review' }, { expectSeq: state(f).seq });
  dispute(f, [finding()]);
  parkTicket(f.store, T, { reason: 'disputed' });
  const again = await tty(f, ['unpark', T], ['C', '', 'n', '', 'B', 'fix it, really', '', T]);
  assert.equal(again.code, EXIT.OK, again.err);
  assert.match(again.out, /asked before, at journal seq/);
  const q2 = events(f, 'park_question').at(-1);
  assert.equal(q2.repeat_of, q1.seq);
});

test('46 T3: the script\'s cause, first match wins', () => {
  const f = (o) => ({ id: 'F1', first_round: 1, ruling: 'not-a-decision', item: { finding: { category: 'correctness' } }, ...o });
  assert.equal(proposeCause([]), null);
  assert.equal(proposeCause([f({ ruling: 'reviewer-wrong' }), f()]), 'reviewer-wrong');
  assert.equal(proposeCause([f()], [{ answer_type: 'answered', decision_type: 'scope' }]), 'spec-unclear');
  assert.equal(proposeCause([f({ item: { finding: { category: 'style' } } })]), 'scope-or-style');
  assert.equal(proposeCause([f()]), 'valid-not-fixed');
  assert.equal(proposeCause([f({ first_round: 2, lines_changed: true })]), 'fix-broke-other');
  assert.equal(proposeCause([f({ first_round: 3, lines_changed: false })]), 'new-finding-untouched-code');
  assert.equal(proposeCause([f({ first_round: 2 })]), 'other');
});

test('46 T3: the journal checks the logged fields', () => {
  const f = repo();
  const base = { type: 'park_ruling', by: 'script', ticket: T, park_seq: 3, move_seq: 4, park_reason: 'scope', choice: 'drop', suggestion: 'retry', suggestion_taken: false };
  assert.throws(() => appendEvent(f.store, { ...base, by: 'script', type: 'park_answer', question_id: 'Q-1', answer_type: 'answered', fingerprint: 'a'.repeat(64) }), /your words go with an answer/);
  assert.throws(() => appendEvent(f.store, { type: 'park_question', by: 'script', ticket: T, park_seq: 3, question_id: 'Q-1', decision_type: 'reopen', source: 'dispute', fingerprint: 'a'.repeat(64), rounds_used: 1 }), /decision_type|one of/);
  assert.ok(appendEvent(f.store, { type: 'park_question', by: 'script', ticket: T, park_seq: 3, question_id: 'Q-1', decision_type: 'scope', source: 'dispute', fingerprint: 'a'.repeat(64), rounds_used: 1 }));
  assert.throws(() => appendEvent(f.store, { ...base, by: 'human', dispute_cause: 'other', cause_proposed: 'other' }), /a dispute cause is for a disputed, cap, repeat or bad-verdict park only/);
});

test('46: the report counts parks, rulings by choice, dispute causes and questions by type and answer', async () => {
  const { renderRunReport } = await import('../../src/reports/render.js');
  const data = {
    run: { id: 'r-20261129-010203-abcd', date: '2026-11-29', preset: 'supervised', state: 'finished' },
    done: [], parked: [], paused: [], followups: [], usage: [], inbox: [], template_gaps: [], known_failures: [], branch_warnings: [], clean_due: false,
    tickets: [{
      ticket: T, title: 'A ticket', state: 'in-progress', rounds: { used: 2, of: 4, replans: 0, replans_of: 1 }, steps: [], feedback: [],
      parks: [{ reason: 'cap', count: 1 }], rulings: [{ choice: 'retry', count: 1 }], dispute_causes: [{ cause: 'valid-not-fixed', count: 1 }],
      questions: [{ decision_type: 'scope', answer_type: 'answered', count: 2 }], repeated_questions: 1,
    }],
  };
  const text = renderRunReport(data, { format: 'text' });
  assert.match(text, /parks: cap ×1/);
  assert.match(text, /Your park rulings: retry ×1; dispute causes: valid-not-fixed ×1/);
  assert.match(text, /Park questions: scope answered ×2; 1 asked again/);
});
