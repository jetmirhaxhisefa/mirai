import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { join } from 'node:path';

import { REGISTRY_DIR } from '../../src/cli/commands/lint.js';
import { main } from '../../src/cli/main.js';
import { afterCommand } from '../../src/cli/next.js';
import { commitPaths } from '../../src/cli/commands/approve-adr.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { mintLaunchToken } from '../../src/agent/requests.js';
import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { loadSigner } from '../../src/sign/signer.js';
import { writeToken } from '../../src/sign/token.js';
import { openStore } from '../../src/store/home.js';
import { appendEvent, readJournal } from '../../src/store/journal.js';
import { approvalGaps } from '../../src/store/connectors/state.js';
import { designSetProblems, designSubject, hardAdrsOpen, notesPending, runDesign } from '../../src/design/run.js';
import { readAnswers } from '../../src/design/answers.js';
import { decisionItems, decisionsForYou, designNotesNotSigned, notesText } from '../../src/design/sitting.js';
import { changedIds, ticketImpact } from '../../src/design/impact.js';
import { changeLines } from '../../src/design/state.js';
import { interviewAsBound } from '../../src/design/hard.js';
import { readerInRun, runReaderTest } from '../../src/write/reader.js';
import { designChangePending, tessSubject } from '../../src/tess/run.js';
import { handoffText } from '../../src/verify/gate.js';
import { parseDocument } from '../../src/lint/lint.js';
import { skipResearch } from '../../src/design/research.js';
import { designStateLines } from '../../src/design/state.js';
import { createDesignCommand } from '../../src/cli/commands/design.js';
import { installHooks } from '../../src/hooks/install.js';
import { FAKE_CLAUDE, FAKE_TOKEN, fakeReader, passReader, quotesFrom } from '../helpers/reader.js';
import { runsOf, signsOnly } from '../helpers/signs-only.js';
import { passVera, veraBefore } from '../helpers/vera.js';
import { BRIEF_READY, INTERVIEW, PRD_READY, tty } from '../helpers/docs-fixtures.js';
import { installed } from '../tests/run-fixture.js';

// Unit 65: the design workflow. No model runs: stand-in launchers write the registry's examples.

const read = (rel) => readFileSync(join(REGISTRY_DIR, rel), 'utf8');
const D = 'docs/mirai/due-dates';
const HLD = read('examples/hld.md');
const LLD = read('examples/lld.md');
const ADR_HARD = read('examples/adr.md');
const ADR = ADR_HARD.replace('gate: [hard-to-reverse, nfr]', 'gate: [nfr]');
const ADR_PATH = 'docs/decisions/ADR-0001-reminder-queue.md';
const SAMPLE = join(REGISTRY_DIR, '..', 'test', 'fixtures', 'sample-app');
const CITED = ['backend/app/Http/Controllers/TaskController.php', 'backend/app/Policies/TaskPolicy.php', 'backend/database/migrations/2026_10_23_100000_create_tasks_table.php', 'frontend/src/components/TaskList.tsx', 'backend/app/Models/Task.php', 'backend/routes/api.php', 'frontend/src/api.ts'];
const PREFIX = '\n[tickets]\nkey_prefix = "SAMPLE"\n';
const put = (f, rel, text) => {
  mkdirSync(join(f.root, rel, '..'), { recursive: true });
  writeFileSync(join(f.root, rel), text);
};
const swap = (text, from, to) => {
  assert.ok(text.includes(from), `no ${JSON.stringify(from)}`);
  return text.split(from).join(to);
};

// The repo with the brief, interview and PRD on `track`, your key; approved unless `approve` is false.
async function fixture({ track = 'full', approve = true, config = PREFIX } = {}) {
  const brief = BRIEF_READY.replace(/^track: standard$/m, `track: ${track}`).replace('Track: standard, because this changes one app and needs no new service.', track === 'full' ? 'Track: full, because reminders add a queue worker beside the app.' : `Track: ${track}, because this changes one app and needs no new service.`);
  const files = { [`${D}/brief.md`]: brief, [`${D}/interview.md`]: INTERVIEW, [`${D}/prd.md`]: PRD_READY.replace('track: standard', `track: ${track}`) };
  for (const p of CITED) files[p] = readFileSync(join(SAMPLE, p), 'utf8');
  const f = installed({ config, files });
  const key = createKeyPair(f.env);
  writePublicKeyFile(f.root, key.keyId, key.publicPem);
  mkdirSync(join(f.home, '.config', 'mirai'), { recursive: true });
  writeFileSync(join(f.home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "Test Author"\nauthor_email = "author@example.com"\n', { mode: 0o600 });
  f.git('add', '-A');
  f.git('commit', '-qm', 'key');
  writeToken(f.env, FAKE_TOKEN);
  const io = { cwd: f.root, env: f.env };
  const g = { ...f, io, store: openStore(io) };
  if (approve) await approveUpstream(g, track);
  return g;
}
async function approveUpstream(f, track, answers = ['a', 'due-dates-prd', 'n']) {
  if (track === 'full') {
    await passReader(f, `${D}/brief.md`);
    const b = await tty(['approve', 'due-dates-brief', '--file', `${D}/brief.md`], f.io, ['a', 'due-dates-brief']);
    assert.equal(b.code, 0, b.err);
  }
  await passReader(f, `${D}/prd.md`);
  return tty(['approve', 'due-dates-prd', '--file', `${D}/prd.md`], f.io, answers);
}
async function run(f, argv, answers, extra = {}) {
  veraBefore(argv, f.io);
  let out = '';
  let err = '';
  const stdin = Readable.from([`${answers.join('\n')}\n`]);
  stdin.isTTY = true;
  const code = await main(argv, { stdin, stdout: { isTTY: true, write: (s) => (out += s) }, stderr: { write: (s) => (err += s) }, env: f.env, cwd: f.root, ...extra });
  return { code, out, err };
}

const result = (o = {}) => ({ outcome: 'written', summary: 'Wrote the design.', template_gaps: [], adrs: [], ...o });
function fakes(steps) {
  const calls = [];
  const launch = async (o) => {
    calls.push(o);
    const structured = steps[Math.min(calls.length - 1, steps.length - 1)](o);
    return { outcome: 'ok', why: null, launchId: `2026112720000${calls.length}-0123abcd`, structured, line: { model: 'claude-opus-5-5', tier: 'deep' } };
  };
  const vera = async () => ({ outcome: 'ok', why: null, launchId: '20261127210001-0123abcd', structured: { findings: [] }, line: { model: 'claude-sonnet-5-5', tier: 'standard' } });
  return { launch, vera, calls };
}
async function arlo(f, steps, o = {}) {
  const k = fakes(steps);
  const r = await runDesign({ cwd: f.root, env: f.env, initiative: 'due-dates', nextToken: () => mintLaunchToken(), launch: k.launch, verifyLaunch: k.vera, readerLaunch: fakeReader().launch, readerClaude: FAKE_CLAUDE, ...o });
  return { r, calls: k.calls };
}
const writeSet = (adr = ADR, hld = HLD) => (o) => {
  const step = JSON.parse(o.inputs['index.json']).arlo.document;
  if (step === 'hld') {
    put(o.f, `${D}/hld.md`, hld);
    put(o.f, ADR_PATH, adr);
  } else put(o.f, `${D}/lld.md`, LLD);
  return result();
};
const bound = (f, fn) => (o) => fn({ ...o, f });

// ---- T1 ------------------------------------------------------------------------------------------

test('65 T1: the PRD\'s approval only signs: the next step is the design questions on full, the technical note on standard, in your session; a spare y starts nothing', async () => {
  const full = await fixture({ approve: false });
  const r = await approveUpstream(full, 'full', ['a', 'due-dates-prd', 'y', 'y']);
  assert.equal(r.code, EXIT.OK, r.err);
  signsOnly(r, { store: full.store, command: 'design --explore due-dates' });
  // The questions skipped: the design itself.
  skipResearch({ cwd: full.root, env: full.env, initiative: 'due-dates' });
  const settled = await tty(['approve', 'due-dates-prd', '--file', `${D}/prd.md`], full.io, ['a', 'due-dates-prd', 'y']);
  signsOnly(settled, { store: full.store, command: 'design due-dates', runs: 1 });
  const std = await fixture({ track: 'standard', approve: false });
  await passReader(std, `${D}/prd.md`);
  const note = await tty(['approve', 'due-dates-prd', '--file', `${D}/prd.md`], std.io, ['a', 'due-dates-prd', 'y']);
  signsOnly(note, { store: std.store, command: 'design due-dates' });
  assert.doesNotMatch(note.out, /tickets: still needed/);
  // After his pause: the same command continues his run, and Enter starts nothing.
  appendEvent(std.store, { type: 'design_run', by: 'script', item: 'due-dates', run_id: 'r-20261225-100000-0001', state: 'paused', document: 'tech-note', question_id: 'Q-8' });
  const before = await tty(['show', 'due-dates'], std.io, []);
  assert.match(before.out, /^Now: your answer to Q-8 goes into the PRD first, and you approve it again\.\nNext: in your session: \/mirai write due-dates /m);
  const paused = await tty(['approve', 'due-dates-prd', '--file', `${D}/prd.md`], std.io, ['a', 'due-dates-prd', '']);
  assert.match(paused.out, /^Now: the design that paused on Q-8 goes on with the next command\.$/m);
  signsOnly(paused, { store: std.store, command: 'design due-dates', runs: 1 });
});

// ---- T2 ------------------------------------------------------------------------------------------

test('65 T2: the early pause: a hard-to-reverse ADR waits for your pick, asked in interview.md, before the LLD; answered, his run continues; no pause without one', async () => {
  const f = await fixture();
  f.git('switch', '-q', '-c', 'design-due-dates');
  const first = await arlo(f, [bound(f, writeSet(ADR_HARD))]);
  assert.equal(first.r.state, 'paused', first.r.why);
  assert.equal(first.calls.length, 1, 'no LLD before your pick');
  const i = readFileSync(join(f.root, D, 'interview.md'), 'utf8');
  assert.match(i, /^state: paused$/m);
  assert.match(i, /### Q-8: Send due-date reminders from a queue worker \(ADR-0001, hard to reverse\)/);
  assert.match(i, /- B: A queue worker, one job per email/);
  assert.match(i, /Guess: B, because it is the option the architect's ADR chose/);
  const line = readJournal(f.store).events.filter((e) => e.type === 'design_run').at(-1);
  assert.deepEqual([line.state, line.hard, line.question_id], ['paused', true, 'Q-8']);
  // You answer and confirm: the PRD doesn't need to take it (the answer settles the ADR).
  writeFileSync(join(f.root, D, 'interview.md'), i.replace('state: paused', 'state: confirmed').replace(/(### Q-8:[^]*?Answer:)\n/, '$1 B.\n'));
  f.git('commit', '-qam', 'answered Q-8');
  // The brief's approval binds the interview without MIRAI's own design question (P2's finding).
  assert.equal(interviewAsBound(readFileSync(join(f.root, D, 'interview.md')), readJournal(f.store).events, 'due-dates').toString('utf8'), INTERVIEW);
  assert.deepEqual(hardAdrsOpen(designSubject({ cwd: f.root, env: f.env, initiative: 'due-dates' })), []);
  const second = await arlo(f, [bound(f, (o) => { assert.equal(JSON.parse(o.inputs['index.json']).arlo.step, 'continue'); return result(); }), bound(f, writeSet())]);
  assert.equal(second.r.state, 'done', second.r.why);
  assert.deepEqual(second.r.written, ['hld', 'lld']);
});

// ---- T3 ------------------------------------------------------------------------------------------

test('65 T3: the set check: an ADR no D-n links, a component no requirement uses, an LLD FR the HLD doesn\'t trace: each found', async () => {
  const f = await fixture();
  f.git('switch', '-q', '-c', 'design-due-dates');
  put(f, `${D}/hld.md`, HLD);
  put(f, ADR_PATH, ADR);
  put(f, `${D}/lld.md`, LLD);
  f.git('add', '-A');
  f.git('commit', '-qm', 'the set');
  const s = designSubject({ cwd: f.root, env: f.env, initiative: 'due-dates' });
  assert.deepEqual(designSetProblems(s), []);
  put(f, 'docs/decisions/ADR-0002-orphan.md', ADR.replace('id: ADR-0001', 'id: ADR-0002').replace('# Send due-date reminders from a queue worker', '# An orphan decision'));
  put(f, `${D}/lld.md`, swap(LLD, 'overdue list (FR-2)', 'overdue list (FR-2, FR-77)'));
  const hldDoc = parseDocument(HLD, 'hld.md');
  const component = hldDoc.scan.lines.find((l) => /^\| The reminder worker \|/.test(l.text));
  assert.ok(component);
  put(f, `${D}/hld.md`, HLD.replace(/^(\| (?:FR|NFR)-[0-9]+ \|) The reminder worker \|/gm, '$1 The task API |'));
  const reasons = designSetProblems(s).map((p) => p.reason).join('\n');
  assert.match(reasons, /ADR-0002 \(docs\/decisions\/ADR-0002-orphan\.md\) is proposed for this initiative, but no D-n line in Decisions links it/);
  assert.match(reasons, /the component "The reminder worker" carries no requirement in the trace table: an orphan/);
  assert.match(reasons, /the LLD's Scope cites FR-77, which the HLD's trace table gives no component/);
  // The judgement part is Vera's: the set checklist reaches her HLD and LLD checks (verify.test's pins).
  assert.match(read('templates/design-set-checklist.md'), /\[vera\] Construct two units of work that each obey every decision/);
});

// ---- T4 ------------------------------------------------------------------------------------------

async function setReady() {
  const f = await fixture();
  f.git('switch', '-q', '-c', 'design-due-dates');
  put(f, `${D}/hld.md`, HLD);
  put(f, ADR_PATH, ADR);
  put(f, `${D}/lld.md`, LLD);
  f.git('add', '-A');
  f.git('commit', '-qm', 'the design set');
  await passReader(f, `${D}/hld.md`);
  veraBefore(['approve', 'ADR-0001', '--file', ADR_PATH], f.io);
  veraBefore(['approve', 'due-dates-lld', '--file', `${D}/lld.md`], f.io);
  return f;
}

// Your answers as the session records them (58j).
const answer = (f, question, pick, ...more) => tty(['design', 'due-dates', '--decide', question, '--pick', pick, ...more], f.io, [], { vera: false });
async function decideAll(f, letter = 'A') {
  for (const [q, p] of [['Decision-1', letter], ['ADR-0001', 'yes']]) assert.equal((await answer(f, q, p)).code, EXIT.OK);
}
const drafts = (f) => readAnswers(f.store, 'due-dates').answers;

test('65 T4, 58j: every answer given in the session → one signature for the HLD, its ADR and the LLD, your answers logged, the ADR committed, the tickets next, nothing started', async () => {
  const f = await setReady();
  await decideAll(f);
  assert.equal(decisionsForYou(parseDocument(HLD, 'hld.md')).length, 1);
  const r = await run(f, ['approve', 'due-dates-hld', '--file', `${D}/hld.md`], ['a', 'due-dates-hld', 'y']);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.match(r.out, /^LLD: {4}due-dates-lld, signed with the set$/m);
  assert.match(r.out, /your decisions, as your session recorded them[^\n]*\n  Decision 1: How do reminder emails get sent \(ADR-0001\)\?\n    -> A: [^\n]+\n  ADR-0001: Accept ADR-0001, [^\n]+\n    -> yes: accept it with the design\n/);
  assert.doesNotMatch(r.out, /your answer \[|! /);
  assert.match(r.out, /committed on your branch: [0-9a-f]{12} \(docs\/decisions\/ADR-0001-reminder-queue\.md, docs\/decisions\/README\.md\)/);
  assert.equal(f.git('status', '--porcelain', 'docs/decisions'), '');
  assert.deepEqual(drafts(f), {}, 'signed, so no longer drafts');
  assert.match(r.out, /approved: the LLD due-dates-lld, with the set/);
  const ev = readJournal(f.store).events;
  const approvals = ev.filter((e) => e.type === 'approval' && ['hld', 'adr', 'lld'].includes(e.kind));
  assert.deepEqual(approvals.map((e) => e.kind), ['hld', 'adr', 'lld']);
  assert.equal(new Set(approvals.map((e) => e.seq)).size, 3);
  assert.deepEqual(ev.filter((e) => e.type === 'design_decision').map((e) => [e.ref, e.decision, e.answer ?? null]), [['Decision 1', 'answer', 'A'], ['ADR-0001', 'accept', null]]);
  assert.match(readFileSync(join(f.root, ADR_PATH), 'utf8'), /^status: accepted$/m);
  signsOnly(r, { store: f.store, command: 'tickets due-dates' });
  assert.equal(tessSubject({ cwd: f.root, env: f.env, initiative: 'due-dates' }).initiative, 'due-dates', 'the next step starts, with nothing to commit by hand');
  // One more ADR still proposed: it is the next step, as `mirai tickets` would refuse without it.
  put(f, 'docs/decisions/ADR-0002-more.md', ADR.replace('id: ADR-0001', 'id: ADR-0002'));
  assert.match((await tty(['show', 'due-dates'], f.io, [])).out, /^Now: Vera hasn't checked ADR-0002 as it is now; your approval needs her result\.\nNext: in your session: \/mirai verify docs\/decisions\/ADR-0002-more\.md /m);
  passVera(f, 'docs/decisions/ADR-0002-more.md');
  const show = await tty(['show', 'due-dates'], f.io, []);
  assert.match(show.out, /^Now: the tickets wait for the ADR: read it .*\nNext: in your terminal: mirai approve ADR-0002 --file docs\/decisions\/ADR-0002-more\.md /m);
});

test('58j: an ADR approved alone asks nothing after its signature, says what the tickets still need, and names the document that is next', async () => {
  const f = await setReady();
  const r = await run(f, ['approve', 'ADR-0001', '--file', ADR_PATH], ['a', 'ADR-0001', 'y', 'y']);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.match(r.out, /^tickets: still needed before Tess \(mirai-ticket-planner\) cuts the set: the HLD due-dates-hld isn't approved/m);
  assert.doesNotMatch(r.out.slice(r.out.indexOf('accepted: the ADR')), /\[y\/n\]/i);
  assert.match(r.out, /\nNow: 1 decision on the design is yours[^\n]*\nNext: in your Claude session: \/mirai design --decisions due-dates\n\(or in a terminal: mirai design --decisions due-dates\)\n$/);
  assert.equal(runsOf(f.store), 0);
});

// An answer as it was signed before 58j, with its line in design-notes.md.
function signedNotes(f, decisions) {
  const signer = loadSigner(f.env, f.store);
  for (const d of decisions) appendEvent(f.store, { type: 'design_decision', by: 'human', item: 'due-dates', hld: 'due-dates-hld', round: 1, ...d }, { signer });
  put(f, `${D}/design-notes.md`, notesText({ initiative: 'due-dates', hld: 'due-dates-hld', round: 1, notes: decisions, date: '2026-12-20' }));
  f.git('add', '-A');
  f.git('commit', '-qm', 'notes');
}

test('65 T4: answers signed before 58j that ask for another design still go to his next run first; the docs merge checks each line', async () => {
  const f = await setReady();
  signedNotes(f, [{ ref: 'Decision 1', decision: 'answer', answer: 'B', written_for: 'A' }, { ref: 'ADR-0001', decision: 'reject', reason: 'a nightly run is enough for a team this small' }]);
  assert.match((await tty(['show', 'due-dates'], f.io, [], { vera: false })).out, /^Next: in your session: \/mirai design due-dates /m, 'not the questions already answered');
  assert.match((await approveHld(f)).err, /a change the architect hasn't made yet/);
  const ev = readJournal(f.store).events;
  const notes = readFileSync(join(f.root, D, 'design-notes.md'), 'utf8');
  assert.deepEqual(designNotesNotSigned(notes, ev), []);
  assert.equal(designNotesNotSigned(`${notes}- Decision 9 (answer, 2026-11-27): C, where the HLD is written for A.\n`, ev).length, 1);
  assert.deepEqual(approvalGaps({ store: f.store, docs: [{ rel: `${D}/design-notes.md`, bytes: Buffer.from(notes) }], events: ev }).filter((g) => /note/.test(g.gap)), []);
  const s = designSubject({ cwd: f.root, env: f.env, initiative: 'due-dates' });
  assert.equal(notesPending(s), true);
  const next = await arlo(f, [bound(f, (o) => {
    const idx = JSON.parse(o.inputs['index.json']).arlo;
    assert.equal(idx.step, 'notes');
    assert.ok(o.inputs['design-notes.md']);
    return result();
  })]);
  assert.equal(next.calls.length, 1);
  assert.equal(notesPending(s), false);
});

test('58j: the design\'s decisions in the session: a brief, checked answers, unsigned until the approval, void when the document changes', async () => {
  const f = await setReady();
  const signed = readJournal(f.store).events.length;
  const none = await approveHld(f);
  assert.equal(none.code, EXIT.BLOCKED);
  assert.match(none.err, /2 of the design's 2 decisions have no answer of yours for the text as it is now \(Decision-1, ADR-0001\); nothing was written/);
  assert.match(none.err + none.out, /Next: in your session: \/mirai design --decisions due-dates /);
  const b = await tty(['design', '--decisions', 'due-dates'], f.io, [], { vera: false });
  assert.match(b.out, /One question at a time[^]*`design decide`[^]*### Decision-1: How do reminder[^]*- A: [^]*Recommendation: A[^]*### ADR-0001: Accept ADR-0001/);
  for (const [q, p, why] of [['Decision-1', 'D', /isn't an option of Decision-1; nothing was recorded/], ['Decision-7', 'A', /isn't a decision of this design; nothing was recorded/], ['ADR-0001', 'no', /needs the owner's reason/]]) {
    const r = await answer(f, q, p);
    assert.equal(r.code, EXIT.USAGE);
    assert.match(r.err, why);
  }
  assert.deepEqual(drafts(f), {});
  // Left to MIRAI: marked on the screen; `s` signs nothing and keeps the answers.
  await answer(f, 'Decision-1', 'recommended');
  await answer(f, 'ADR-0001', 'yes');
  const back = await approveHld(f, ['s']);
  assert.equal(back.code, EXIT.OK, back.err);
  assert.match(back.out, /-> A: [^\n]+\n    ! left to MIRAI: you did not choose this one yourself\n/);
  assert.match(back.out, /nothing was signed; your answers are kept\. In your Claude session: \/mirai design --decisions due-dates/);
  assert.equal(readJournal(f.store).events.length, signed, 'no line in the journal, and no document taken as decided');
  assert.equal(Object.keys(drafts(f)).length, 2);
  // The HLD changed: its answer is void, the ADR's stands.
  edit(f, `${D}/hld.md`, 'Reminders for tasks with no assignee', 'Reminder emails for tasks with no assignee');
  passVera(f, `${D}/hld.md`);
  await passReader(f, `${D}/hld.md`);
  assert.match((await approveHld(f)).err, /1 of the design's 2 decisions has no answer of yours for the text as it is now \(Decision-1\)/);
});

test('58j: an answer that asks for another design: the approval stops, the architect\'s next run takes it, the questions come again, and one signature covers both rounds and the docs merge', async () => {
  const f = await setReady();
  await answer(f, 'Decision-1', 'B', '--reason', 'one job is simpler');
  const last = await answer(f, 'ADR-0001', 'yes');
  assert.match(last.out, /Now: your answers ask for another design[^]*Next: in your session: \/mirai design due-dates /);
  const no = await approveHld(f);
  assert.equal(no.code, EXIT.BLOCKED);
  assert.match(no.err, /your answer to Decision-1 asks for another design than this one; nothing was written/);
  const { r, calls } = await arlo(f, [bound(f, (o) => {
    assert.equal(JSON.parse(o.inputs['index.json']).arlo.step, 'notes');
    assert.match(o.inputs['design-notes.md'], /^- Decision 1 \(answer, [0-9-]+\): B, where the HLD is written for A\. Reason: one job is simpler$/m);
    put(f, `${D}/hld.md`, swap(HLD, 'Written for: A', 'Written for: B'));
    return result();
  })]);
  assert.equal(r.state, 'done', r.why);
  assert.equal(calls.length, 1);
  assert.equal(notesPending(designSubject({ cwd: f.root, env: f.env, initiative: 'due-dates' })), false);
  assert.match((await approveHld(f)).err, /no answer of yours/, 'the new text is asked again');
  await decideAll(f, 'B');
  const ok = await approveHld(f);
  assert.equal(ok.code, EXIT.OK, ok.err);
  assert.match(ok.out, /! NOT the recommendation, which was: A: /);
  assert.match(ok.out, /round 1, answered before[^\n]*:\n  Decision 1: How do[^\n]*\n    -> B: [^\n]*\(your reason: one job is simpler\)\n    ! NOT the recommendation[^\n]*\n  ADR-0001: Accept[^\n]*\n    -> yes: /, 'every line signed for round 1 is shown, in words');
  const { events } = readJournal(f.store);
  assert.deepEqual(events.filter((e) => e.type === 'design_decision' && e.ref === 'Decision 1').map((e) => [e.round, e.answer, e.written_for, Boolean(e.sig ?? e.signature ?? e.by === 'human')]), [[1, 'B', 'A', true], [2, 'B', 'B', true]]);
  assert.deepEqual(designNotesNotSigned(readFileSync(join(f.root, D, 'design-notes.md'), 'utf8'), events), []);
  assert.equal(notesPending(designSubject({ cwd: f.root, env: f.env, initiative: 'due-dates' })), false, 'signing the first round doesn\'t ask for it again');
});

test('58j: an answer left to MIRAI that changed the design is shown so at the signature, also when the HLD got another id', async () => {
  const f = await setReady();
  const reset = async (hld) => {
    put(f, `${D}/hld.md`, hld);
    f.git('commit', '-qam', 'the HLD');
    passVera(f, `${D}/hld.md`);
    await passReader(f, `${D}/hld.md`);
  };
  await reset(swap(HLD, 'Written for: A', 'Written for: B'));
  await answer(f, 'Decision-1', 'recommended');
  await answer(f, 'ADR-0001', 'yes');
  const { r } = await arlo(f, [bound(f, () => {
    put(f, `${D}/hld.md`, swap(HLD, 'id: due-dates-hld', 'id: due-dates-hld2'));
    return result();
  }), bound(f, () => {
    put(f, `${D}/lld.md`, swap(LLD, 'due-dates-hld', 'due-dates-hld2'));
    return result();
  })]);
  assert.equal(r.state, 'done', r.why);
  await decideAll(f);
  const ok = await tty(['approve', 'due-dates-hld2', '--file', `${D}/hld.md`], f.io, ['a', 'due-dates-hld2'], { vera: false });
  assert.equal(ok.code, EXIT.OK, ok.err);
  assert.match(ok.out, /round 1, answered before[^\n]*\n  Decision 1: [^\n]*\n    -> A: [^\n]*\n    ! left to MIRAI: you did not choose this one yourself\n/);
  assert.doesNotMatch(ok.out, /you asked for/);
  const { events } = readJournal(f.store);
  assert.deepEqual(events.filter((e) => e.type === 'design_decision').map((e) => [e.round, e.hld, e.ref]), [[1, 'due-dates-hld', 'Decision 1'], [1, 'due-dates-hld', 'ADR-0001'], [2, 'due-dates-hld2', 'Decision 1'], [2, 'due-dates-hld2', 'ADR-0001']]);
  assert.equal(notesPending(designSubject({ cwd: f.root, env: f.env, initiative: 'due-dates' })), false, 'signed: his next run doesn\'t take the old notes again');
  assert.deepEqual(designNotesNotSigned(readFileSync(join(f.root, D, 'design-notes.md'), 'utf8'), events), []);
});

test('58j: every numbered decision the lint lets through is asked: wrapped lines, option E, two with the same number, an ADR id with no letter', async () => {
  const line = HLD.split('\n').find((l) => /^1\. .*Written for/.test(l));
  const more = `${line}\n1. Delete old tasks after a year?\n   A: keep them (recommended);\n   B: delete them; C: ask; D: hide them;\n   E: move them away. Written for: E.`;
  assert.deepEqual(decisionsForYou(parseDocument(HLD.replace(line, more), 'hld.md')).map((d) => [d.n, d.question.slice(0, 6), Object.keys(d.options).join(''), d.recommended, d.writtenFor]), [[1, 'How do', 'AB', 'A', 'A'], [2, 'Delete', 'ABCDE', 'A', 'E']]);
  assert.deepEqual(decisionsForYou(parseDocument(HLD.replace(line, line.replace(/^1/, '100')), 'hld.md')).map((d) => d.n), [1], 'a number the journal can hold');
  const bare = (t) => t.replaceAll('ADR-0001-', '0001-').replaceAll('ADR-0001', '0001').replace('id: 0001', 'id: "0001"');
  const f = await fixture({ config: `${PREFIX}\n[adr]\nnumbering = "0001"\n` });
  f.git('switch', '-q', '-c', 'design-due-dates');
  put(f, `${D}/hld.md`, bare(HLD.replace(line, more)));
  put(f, 'docs/decisions/0001-reminder-queue.md', bare(ADR));
  put(f, `${D}/lld.md`, bare(LLD));
  f.git('add', '-A');
  f.git('commit', '-qm', 'the design set');
  await passReader(f, `${D}/hld.md`);
  for (const d of [`${D}/hld.md`, `${D}/lld.md`, 'docs/decisions/0001-reminder-queue.md']) passVera(f, d);
  await answer(f, 'Decision-1', 'A');
  assert.match((await approveHld(f)).err, /2 of the design's 3 decisions have no answer of yours for the text as it is now \(Decision-2, 0001\)/);
  await answer(f, 'Decision-2', 'E');
  assert.equal((await answer(f, '0001', 'yes')).code, EXIT.OK);
  const ok = await approveHld(f);
  assert.equal(ok.code, EXIT.OK, ok.err);
  assert.match(ok.out, /  Decision 2: Delete old tasks after a year\?\n    -> E: move them away\n    ! NOT the recommendation, which was: A: keep them\n/);
  assert.deepEqual(readJournal(f.store).events.filter((e) => e.type === 'design_decision').map((e) => e.ref), ['Decision 1', 'Decision 2', '0001']);
});

test('58j: MIRAI commits what your answer wrote only on a branch of yours: not on none, not on the integration branch', async () => {
  const f = await fixture({ approve: false });
  const commit = (config = {}) => {
    let out = '';
    put(f, 'a.md', `${Math.random()}\n`);
    commitPaths({ io: { ...f.io, stdout: { write: (s) => (out += s) } }, store: f.store, config, base: f.store.checkout, paths: ['a.md'], id: 'x', what: 'y' });
    return out;
  };
  f.git('switch', '-q', '-c', 'mine');
  assert.match(commit(), /^committed on your branch: /);
  assert.match(commit({ git: { integration_branch: 'mine' } }), /^written: a\.md; MIRAI didn't commit here/);
  f.git('switch', '-q', '--detach');
  assert.match(commit(), /^written: a\.md; MIRAI didn't commit here, so commit it: git add a\.md /);
});

// ---- Vera's decisions: his and yours --------------------------------------------------------------

// The stand-in follows findings.md to the letter: his small choices he writes in; yours he puts under "Decisions
// for you", or, when told to, as (open), which no lint lets through.
const obeys = (f, seen) => bound(f, (o) => {
  const t = o.inputs['findings.md'];
  seen.push(t);
  const [, id] = /"id": "(V-\d+)"/.exec(t);
  const named = (start) => t.split('\n').some((l) => l.startsWith(start) && l.includes(id));
  let hld = readFileSync(join(f.root, D, 'hld.md'), 'utf8');
  if (named('Small choices, yours:')) hld = swap(hld, 'with a message beside it;', 'with a message under it;');
  else if (named('The owner\'s decisions:')) hld = swap(hld, 'Written for: A.\n', 'Written for: A.\n2. May a lost date be gone for good? A: yes, it is typed again (recommended). B: no, the app keeps it. Written for: A.\n');
  else hld = swap(hld, 'with a message beside it;', 'with a message (open);');
  put(f, `${D}/hld.md`, hld);
  return result();
});
const finds = (o) => {
  let left = true;
  return async (l) => {
    const text = l.inputs['document.md'];
    const at = text.split('\n').findIndex((x) => x.startsWith('| Switch reminders off |'));
    const now = left && at >= 0;
    if (now) left = false;
    return { outcome: 'ok', why: null, launchId: '20261127210001-0123abcd', structured: { findings: now ? [{ id: 'V-1', grade: 'must-fix', layer: 'checklist', kind: 'decision', kind_reason: 'No source says it.', where: { file: 'document.md', line: at + 1, quote: 'with a message beside it' }, what: 'Nobody said where the message shows.', fix: 'Say where.', ...o }] : [] }, line: { model: 'claude-sonnet-5-5', tier: 'standard' } };
  };
};

test('a small choice Vera finds is the architect\'s: no question, nothing (open), and the set can be approved; an owner\'s decision still reaches the owner', async () => {
  for (const [type, questions] of [['other', 1], ['number', 1], ['data-loss', 2], ['trade-off', 2]]) {
    const f = await fixture();
    f.git('switch', '-q', '-c', 'design-due-dates');
    const seen = [];
    const { r } = await arlo(f, [bound(f, writeSet()), obeys(f, seen), bound(f, writeSet())], { verifyLaunch: finds({ decision_type: type }) });
    assert.equal(r.state, 'done', `${type}: ${r.why}`);
    assert.equal(seen.length, 1, type);
    const hld = readFileSync(join(f.root, D, 'hld.md'), 'utf8');
    assert.doesNotMatch(hld, /\(open\)/, type);
    assert.match(readFileSync(join(f.root, D, 'interview.md'), 'utf8'), /^state: confirmed$/m);
    assert.equal(decisionItems(parseDocument(hld, 'hld.md')).length, questions, type);
    if (type !== 'other') continue;
    await decideAll(f);
    const ok = await tty(['approve', 'due-dates-hld', '--file', `${D}/hld.md`], f.io, ['a', 'due-dates-hld', 'n'], { vera: false });
    assert.equal(ok.code, EXIT.OK, ok.err);
  }
  // What he is told of a small choice, and a number that comes from the PRD: the owner's.
  const number = (o) => handoffText({ round: 1, findings: [{ id: 'V-1', grade: 'must-fix', layer: 'checklist', kind: 'decision', decision_type: 'number', where: { file: 'a.md', line: 2, quote: 'within 2 seconds' }, what: 'x', fix: 'y', ...o }] }, { file: 'a.md', routed: true, text: `# A\n${o.line}` });
  assert.match(number({ line: '- D-4: the page asks again within 2 seconds' }), /^Small choices, yours: V-1\. .*end its D-n line with "\(Arlo's call\)"; never change a PRD number\.$/m);
  for (const o of [{ line: '- 500 tasks: the page shows within 2 seconds (NFR-1).' }, { line: '| FR-2 | within 2 seconds |' }, { line: '- the page shows within 2 seconds', against: { file: 'prd.md', line: 9, quote: 'within 1 second' } }]) {
    assert.match(number(o), /^The owner's decisions: V-1\./m, o.line);
    assert.doesNotMatch(number(o), /Small choices/);
  }
  // Any other caller's hand-off (Tess, mirai verify --handoff) says what it said.
  const entry = { round: 1, findings: [{ id: 'V-1', grade: 'must-fix', layer: 'checklist', kind: 'decision', decision_type: 'other', where: { file: 'a.md', line: 1, quote: 'x' }, what: 'x', fix: 'y' }] };
  assert.match(handoffText(entry, { file: 'a.md' }), /isn't yours to answer: write it as \(open\)/);
});

// ---- T5 ------------------------------------------------------------------------------------------

test('65 T5: a change after approval: a superseding ADR, the HLD and LLD amended with a changelog line, the delta review, the impact (an unbuilt ticket re-cut by Tess, a built one flagged)', async () => {
  // The impact, alone.
  const ids = changedIds({ before: { hld: '- D-1: a\n- D-2: b\n', lld: '| C-1 | x |\n| S-1 | y |\n' }, after: { hld: '- D-1: a\n- D-2: changed\n', lld: '| C-1 | x |\n| S-1 | z |\n' }, superseded: ['ADR-0001'] });
  assert.deepEqual(ids, { decisions: ['D-2'], items: ['S-1'], adrs: ['ADR-0001'] });
  const impact = ticketImpact({ tickets: [{ id: 'SAMPLE-51', value: { uses: ['S-1'] } }, { id: 'SAMPLE-52', value: { governed_by: ['ADR-0001'] } }, { id: 'SAMPLE-53', value: { uses: ['C-1'] } }], ids, merged: new Set(['SAMPLE-52']) });
  assert.deepEqual(impact, { unbuilt: [{ id: 'SAMPLE-51', cites: ['S-1'] }], built: [{ id: 'SAMPLE-52', cites: ['ADR-0001'] }] });
  // The run: the set approved, then a change.
  const f = await setReady();
  await decideAll(f);
  const ok = await run(f, ['approve', 'due-dates-hld', '--file', `${D}/hld.md`], ['a', 'due-dates-hld', 'n']);
  assert.equal(ok.code, EXIT.OK, ok.err);
  const t = (key, extra) => read('examples/tickets/SAMPLE-51.md').replaceAll('SAMPLE-51', key).replace(/^governed_by: \[\]\n/m, '').replace(/^type: story$/m, `type: story\n${extra}`);
  put(f, `${D}/tickets/SAMPLE-51.md`, t('SAMPLE-51', 'uses: [S-1]'));
  put(f, `${D}/tickets/SAMPLE-52.md`, t('SAMPLE-52', 'governed_by: [ADR-0001]'));
  f.git('add', '-A');
  f.git('commit', '-qm', 'tickets');
  appendEvent(f.store, { type: 'mr_merged', by: 'script', ticket: 'SAMPLE-52', target: 'integration' });
  const newAdr = ADR.replace('id: ADR-0001', 'id: ADR-0002\nsupersedes: ADR-0001').replace('# Send due-date reminders from a queue worker', '# Send due-date reminders from one nightly command');
  const { r, calls } = await arlo(f, [bound(f, (o) => {
    assert.equal(JSON.parse(o.inputs['index.json']).arlo.step, 'change');
    assert.match(o.inputs['change.md'], /one nightly command/);
    put(o.f, 'docs/decisions/ADR-0002-nightly-command.md', newAdr);
    put(o.f, `${D}/hld.md`, swap(HLD, '(../../decisions/ADR-0001-reminder-queue.md)', '(../../decisions/ADR-0002-nightly-command.md)').replace('lld: required', 'changelog: ["2026-11-27: reminders from one nightly command (ADR-0002)"]\nlld: required'));
    put(o.f, `${D}/lld.md`, LLD.replace('| S-1 | `tasks.due_date` | date |', '| S-1 | `tasks.due_date` | date (not null for new tasks) |'));
    return result({ adrs: ['docs/decisions/ADR-0002-nightly-command.md'] });
  })], { change: 'Send the reminders from one nightly command instead of a queue worker.' });
  assert.equal(r.state, 'done', r.why);
  assert.equal(calls.length, 1);
  assert.deepEqual(r.impact.ids.adrs, ['ADR-0001']);
  assert.ok(r.impact.ids.items.includes('S-1'));
  assert.deepEqual(r.impact.unbuilt.map((x) => x.id), ['SAMPLE-51']);
  assert.deepEqual(r.impact.built.map((x) => x.id), ['SAMPLE-52']);
  const ev = readJournal(f.store).events;
  assert.match(changeLines(ev, 'due-dates').join('\n'), /built already, for you to decide: SAMPLE-52/);
  // Tess waits for the changed set's sitting; then her next run takes the change as her notes.
  assert.throws(() => tessSubject({ cwd: f.root, env: f.env, initiative: 'due-dates' }), (e) => e.code === 'input-not-approved' && /the HLD due-dates-hld isn't approved as it is now/.test(e.message));
  assert.deepEqual(designChangePending({ initiative: 'due-dates', store: f.store })?.unbuilt, ['SAMPLE-51']);
});

// ---- 58j: the run leaves nothing for the approval to ask for ----------------------------------------

// `mirai approve` exactly as you run it: nothing seeded before it, unlike `run` and `tty`.
const approveHld = (f, answers = ['a', 'due-dates-hld']) => tty(['approve', 'due-dates-hld', '--file', `${D}/hld.md`], f.io, answers, { vera: false });
const gap = (summary) => ({ ...quotesFrom(summary), left_out: { answer: 'not stated', quote: '' } });
const edit = (f, rel, from, to) => {
  put(f, rel, swap(readFileSync(join(f.root, rel), 'utf8'), from, to));
  f.git('commit', '-qam', 'edited by hand');
};
async function onBranch() {
  const f = await fixture();
  f.git('switch', '-q', '-c', 'design-due-dates');
  return f;
}

test('58j: mirai design on full, then the approval it names, with no command between them', async () => {
  const f = await onBranch();
  installHooks({ store: f.store, env: f.env, node: process.execPath, launcher: join(REGISTRY_DIR, '..', 'bin', 'launch.js') });
  const k = fakes([bound(f, writeSet())]);
  let out = '';
  const io = { ...f.io, stdin: { isTTY: true }, stdout: { isTTY: true, write: (s) => (out += s) }, stderr: { write: (s) => (out += s) } };
  const cmd = createDesignCommand({ launch: k.launch, verifyLaunch: k.vera, readerLaunch: fakeReader().launch, readerClaude: FAKE_CLAUDE });
  assert.equal(await cmd.run({ positionals: ['due-dates'], values: { 'no-explore': true } }, io), EXIT.OK, out);
  assert.match(out, /^reader test, the HLD: pass, round 1$/m);
  assert.match(out, /done: the HLD and the LLD are ready for your approval \(run [^;]+; rounds: lint 0, Vera[^,]* 3, reader test 1; 2 launches/);
  assert.doesNotMatch(out, /^next: /m, 'one source for the next step');
  assert.match(afterCommand({ argv: ['design', 'due-dates', '--no-explore'], io }), /\nNext: in your session: \/mirai design --decisions due-dates /);
  const show = await tty(['show', 'due-dates'], f.io, []);
  assert.match(show.out, /\nNow: 2 decisions on the design are yours, one at a time in your session, before you sign\.\nNext: in your session: \/mirai design --decisions due-dates /);
  assert.equal((await answer(f, 'Decision-1', 'A')).code, EXIT.OK);
  assert.match((await answer(f, 'ADR-0001', 'yes')).out, /every decision has an answer\n[^]*\nNext: in your terminal: mirai approve due-dates-hld --file docs\/mirai\/due-dates\/hld\.md /);
  const a = await approveHld(f);
  assert.equal(a.code, EXIT.OK, a.err);
  assert.match(a.out, /^reader test: pass \(round 1/m);
  assert.match(a.out, /approved: the LLD due-dates-lld, with the set/);
});

test('58j: a failed reader test goes back to him as reader.json; after the last round it is yours, named on his line and shown at the approval', async () => {
  const f = await onBranch();
  let n = 0;
  const fix = (o) => {
    assert.deepEqual(JSON.parse(o.inputs['reader.json']).missing, ['What\'s left out']);
    assert.match(o.inputs['index.json'], /make the summary say it/);
    n += 1;
    put(f, `${D}/hld.md`, swap(HLD, 'Reminders for tasks with no assignee', `Reminders (change ${n}) for tasks with no assignee`));
    return result();
  };
  const { r, calls } = await arlo(f, [bound(f, writeSet()), fix, fix, bound(f, writeSet())], { readerLaunch: fakeReader(gap).launch });
  assert.equal(r.state, 'done', r.why);
  assert.deepEqual(calls.map((c) => JSON.parse(c.inputs['index.json']).arlo).map((x) => [x.document, x.step]), [['hld', 'write'], ['hld', 'fix'], ['hld', 'fix'], ['lld', 'write']]);
  assert.deepEqual([r.rounds.reader, r.open], [3, { reader: true }]);
  await decideAll(f);
  assert.match(designStateLines(readJournal(f.store).events, 'due-dates')[0], /done, with a reader test not passed on the HLD open after the last round: ready for your approval, which shows each one/);
  const a = await approveHld(f);
  assert.equal(a.code, EXIT.OK, a.err);
  assert.match(a.out, /^reader test failed \(round 3 of 3, .*: What's left out$/m);
});

test('58j: a summary the LLD\'s work changed is checked and tested again before the run ends; the approval goes through', async () => {
  const f = await onBranch();
  const reader = fakeReader();
  const { r } = await arlo(f, [bound(f, writeSet()), bound(f, (o) => {
    put(f, `${D}/hld.md`, swap(HLD, 'Reminders for tasks with no assignee', 'Reminder emails for tasks with no assignee'));
    return writeSet()(o);
  })], { readerLaunch: reader.launch });
  assert.equal(r.state, 'done', r.why);
  assert.equal(reader.calls.length, 2);
  assert.match(reader.calls[1].summary, /Reminder emails for tasks with no assignee/);
  await decideAll(f);
  assert.equal((await approveHld(f)).code, EXIT.OK);
});

test('58j: [docs] reader_test = false: an author\'s run does no reader test', async () => {
  const f = await onBranch();
  const s = designSubject({ cwd: f.root, env: f.env, initiative: 'due-dates' });
  const reader = fakeReader();
  const ctx = { reader: reader.launch, rounds: { reader: 0 }, onStep: () => assert.fail('no step') };
  assert.equal(await readerInRun(ctx, { config: { docs: { reader_test: false } }, def: s.registry.documentTypes.hld, value: { type: 'hld' }, file: 'x', step: {} }), null);
  assert.equal(reader.calls.length, 0);
});

test('58j: the next step names the check the approval would refuse without: Vera first, then the reader test, on each document it signs', async () => {
  const f = await onBranch();
  const next = async () => /\nNow: (.*)\.\nNext: (?:in your session: \/|in your terminal: )(mirai [^·(\n]*[^·(\n ])/.exec((await tty(['show', 'due-dates'], f.io, [])).out)?.slice(1);
  put(f, `${D}/hld.md`, HLD);
  put(f, ADR_PATH, ADR);
  f.git('add', '-A');
  f.git('commit', '-qm', 'the HLD by hand');
  assert.deepEqual(await next(), ['the LLD isn\'t written yet, and it is approved with the HLD', 'mirai design due-dates']);
  put(f, `${D}/lld.md`, LLD);
  f.git('add', '-A');
  f.git('commit', '-qm', 'the LLD by hand');
  assert.deepEqual(await next(), ['Vera hasn\'t checked the HLD as it is now; your approval needs her result', `mirai verify ${D}/hld.md`]);
  // The inbox names it too, and its walk-through opens nothing of it in the terminal.
  const box = await tty(['inbox'], f.io, ['', '', '', '', '', 'q']);
  assert.match(box.out, /hld due-dates-hld: [^\n]*; first: Vera hasn't checked the HLD as it is now; your approval needs her result\n +mirai verify docs\/mirai\/due-dates\/hld\.md\n/);
  assert.match(box.out, /in your Claude session: \/mirai verify docs\/mirai\/due-dates\/hld\.md\n/);
  assert.equal(runsOf(f.store), 0);
  passVera(f, `${D}/hld.md`);
  assert.equal((await next())[1], `mirai verify ${ADR_PATH}`);
  passVera(f, ADR_PATH);
  assert.equal((await next())[1], `mirai verify ${D}/lld.md`);
  passVera(f, `${D}/lld.md`);
  assert.deepEqual(await next(), ['the HLD has no reader test of its summary as it is now; your approval needs its result', `mirai reader-test ${D}/hld.md`]);
  assert.match((await approveHld(f)).err, /no reader-test result/, 'as the approval says');
  await passReader(f, `${D}/hld.md`);
  assert.equal((await next())[1], 'mirai design --decisions due-dates');
  await decideAll(f);
  assert.equal((await next())[1], `mirai approve due-dates-hld --file ${D}/hld.md`);
  // A summary edited by hand after its test, then a finding open on it.
  edit(f, `${D}/hld.md`, 'Reminders for tasks with no assignee', 'Reminder emails for tasks with no assignee');
  assert.equal((await next())[1], `mirai verify ${D}/hld.md`);
  passVera(f, `${D}/hld.md`, { round: 1, findings: [{ id: 'V-1', grade: 'must-fix', kind: 'writing', layer: 'checklist', where: { file: 'document.md', path: `${D}/hld.md`, line: 1, quote: 'x' }, what: 'x', fix: 'y' }] });
  assert.deepEqual(await next(), ['Vera\'s findings on the HLD are fixed first; the next command does it', 'mirai design due-dates']);
});

test('58j: a reader that doesn\'t start, or answers in no JSON, is started once more by itself, and uses no round; twice is said', async () => {
  const f = await setReady();
  edit(f, `${D}/hld.md`, 'Reminders for tasks with no assignee', 'Reminder emails for tasks with no assignee');
  passVera(f, `${D}/hld.md`);
  const read = (launch) => runReaderTest({ cwd: f.root, env: f.env, file: `${D}/hld.md`, launch, claude: FAKE_CLAUDE });
  const never = fakeReader(() => 'sorry');
  await assert.rejects(read(never.launch), (e) => e.code === 'reader-unreadable');
  assert.equal(never.calls.length, 2);
  const good = fakeReader();
  let n = 0;
  const r = await read(async (...a) => ((n += 1) === 1 ? { exit: 1, stdout: '', stderr: '', timedOut: false } : good.launch(...a)));
  assert.deepEqual([n, r.entry.result, r.entry.round], [2, 'pass', 2]);
});

// ---- T6 ------------------------------------------------------------------------------------------

test('65 T6: the docs name the workflow (34b\'s check runs in test/docs)', () => {
  const docs = readFileSync(join(REGISTRY_DIR, '..', 'docs', 'design.md'), 'utf8');
  for (const s of ['## The workflow', 'hard to reverse', 'design-notes.md', '--change', 'changelog', 'the impact']) assert.ok(docs.includes(s), s);
  assert.ok(existsSync(join(REGISTRY_DIR, 'document-types', 'design-notes.toml')));
});
