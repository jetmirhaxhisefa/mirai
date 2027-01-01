import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadRegistry } from '../../src/config/registry.js';
import { REGISTRY_DIR } from '../../src/cli/commands/lint.js';
import { main } from '../../src/cli/main.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { mintLaunchToken } from '../../src/agent/requests.js';
import { gateFor } from '../../src/agent/plan.js';
import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { writeToken } from '../../src/sign/token.js';
import { openStore } from '../../src/store/home.js';
import { appendEvent, readJournal } from '../../src/store/journal.js';
import { lintText } from '../../src/lint/lint.js';
import { renderEpicFile } from '../../src/tess/render.js';
import { notesPending, runTess, tessInputs, tessSubject } from '../../src/tess/run.js';
import { DEFAULT_INPUTS, inputStates, inputsOf, missingLine, missingOf, notBuiltLine } from '../../src/tickets/inputs.js';
import { isQuickTicket } from '../../src/tickets/quick.js';
import { dependsOnDropped, releaseOf, ticketRows } from '../../src/tickets/set-screen.js';
import { BRIEF_READY, INTERVIEW, PRD_READY, seedApprovedNote } from '../helpers/docs-fixtures.js';
import { FAKE_TOKEN, passReader } from '../helpers/reader.js';
import { signsOnly } from '../helpers/signs-only.js';
import { openedAll } from '../helpers/plain-reader.js';
import { veraBefore } from '../helpers/vera.js';
import { installed } from '../tests/run-fixture.js';

// Unit 45: from approved documents to an approved ticket set. No model runs: a fake stands in for
// the ticket planner's start, and Vera's pass is written before each approval (helpers/vera.js).

const REGISTRY = loadRegistry(REGISTRY_DIR);
const read = (rel) => readFileSync(join(REGISTRY_DIR, rel), 'utf8');
const D = 'docs/mirai/due-dates';
const EPIC = read('examples/epic.md');
const TICKETS = Object.fromEntries(readdirSync(join(REGISTRY_DIR, 'examples', 'tickets')).sort().map((f) => [`tickets/${f}`, read(`examples/tickets/${f}`)]));
const JOURNEYS = read('examples/context/journeys.md');
const PREFIX = '\n[tickets]\nkey_prefix = "SAMPLE"\n';
const APPROVE_PRD = ['approve', 'due-dates-prd', '--file', `${D}/prd.md`];
const APPROVE_EPIC = ['approve', 'SAMPLE-50', '--file', `${D}/epic-due-dates.md`];

// An installed repo with the brief, the interview and the PRD (and, with `set`, the epic and its
// tickets), your key and git name; on a feature branch unless `branch` is null.
function fixture({ config = PREFIX, set = false, extra = {}, branch = 'tickets-due-dates', note = true } = {}) {
  const files = { [`${D}/brief.md`]: BRIEF_READY, [`${D}/interview.md`]: INTERVIEW, [`${D}/prd.md`]: PRD_READY, '.mirai/context/journeys.md': JOURNEYS };
  if (set) {
    files[`${D}/epic-due-dates.md`] = EPIC;
    for (const [p, t] of Object.entries(TICKETS)) files[`${D}/${p}`] = t;
  }
  for (const [p, t] of Object.entries(extra)) files[`${D}/${p}`] = t;
  const f = installed({ config, files });
  const key = createKeyPair(f.env);
  writePublicKeyFile(f.root, key.keyId, key.publicPem);
  mkdirSync(join(f.home, '.config', 'mirai'), { recursive: true });
  writeFileSync(join(f.home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "Test Author"\nauthor_email = "author@example.com"\n', { mode: 0o600 });
  f.git('add', '-A');
  f.git('commit', '-qm', 'key');
  writeToken(f.env, FAKE_TOKEN);
  // Unit 64: standard's ticket planner waits for an approved technical note; tests about the next step
  // and her run start with one (the note's own approval is tech-note.test.js's).
  if (note) seedApprovedNote(f);
  if (branch) f.git('switch', '-q', '-c', branch);
  const io = { cwd: f.root, env: f.env };
  return { ...f, io, store: openStore(io), at: (rel) => join(f.root, D, rel) };
}

// `mirai …` in a terminal, with your answers.
async function run(f, argv, answers, { vera = true } = {}) {
  if (vera) veraBefore(argv, f.io);
  let out = '';
  let err = '';
  const stdin = Readable.from([`${answers.join('\n')}\n`]);
  stdin.isTTY = true;
  const code = await main(argv, { stdin, stdout: { isTTY: true, write: (s) => (out += s) }, stderr: { write: (s) => (err += s) }, env: f.env, cwd: f.root });
  return { code, out, err };
}
const approvePrd = async (f, answers, o = {}) => {
  await passReader(f, `${D}/prd.md`);
  return run(f, APPROVE_PRD, answers, o);
};
const approveSet = async (f, answers, o = {}) => {
  await passReader(f, `${D}/epic-due-dates.md`);
  return run(f, APPROVE_EPIC, answers, o);
};
const events = (f) => readJournal(f.store).events;

// ---- T1 The next step ----------------------------------------------------------------------------

test('45 T1 (64 built): approving the PRD on standard with no technical note names the design as next; with the note approved, the tickets; it asks nothing and starts nothing, whatever you type', async () => {
  const bare = fixture({ branch: null, note: false });
  const none = await approvePrd(bare, ['a', 'due-dates-prd', 'y']);
  assert.equal(none.code, EXIT.OK, none.err);
  signsOnly(none, { store: bare.store, command: 'design due-dates' });
  const f = fixture({ branch: null });
  for (const spare of [[], [''], ['y', 'y']]) {
    const r = await approvePrd(f, ['a', 'due-dates-prd', ...spare]);
    assert.equal(r.code, EXIT.OK, r.err);
    signsOnly(r, { store: f.store, command: 'tickets due-dates' });
    // 38's rule holds: the documents' lines come last.
    assert.match(r.out.split('\nWhere you are')[0].trimEnd().split('\n').at(-1), /docs\/mirai\/due-dates\/prd\.md$/);
  }
  // A rejection names no next agent.
  const rejected = await approvePrd(f, ['r', 'not yet', 'due-dates-prd']);
  assert.equal(rejected.code, EXIT.OK, rejected.err);
  // A rejection goes back to the writer, never on to the design or the tickets.
  assert.match(rejected.out, /^Next: in your Claude session: \/mirai write due-dates$/m);
  assert.doesNotMatch(rejected.out, /mirai (?:design|tickets) due-dates/);
});

test('58j: the approval commands can start only the verifier (her one reading of your decisions), never a writing agent', () => {
  for (const name of ['approve', 'approve-adr', 'approve-tech-note']) {
    const src = readFileSync(new URL(`../../src/cli/commands/${name}.js`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /['"]\.\/(?:design|tickets|write|run|plan|build|fix|review)\.js['"]|\b(?:runDesign|runTess|runNora|launchInRun|runVerify)\b/, name);
  }
});

test('45 T1: each track\'s list: quick none, standard the PRD and the note, full the PRD, HLD, ADRs and LLD; a project only adds; types not built yet are skipped, each naming its unit', () => {
  assert.deepEqual(inputsOf({}, 'quick'), []);
  assert.deepEqual(inputsOf({}, 'standard'), ['prd', 'tech-note']);
  assert.deepEqual(inputsOf({}, 'full'), ['prd', 'hld', 'adr', 'lld']);
  assert.deepEqual(inputsOf({ tickets: { inputs: { standard: ['requirements', 'prd'] } } }, 'standard'), ['prd', 'tech-note', 'requirements']);
  assert.deepEqual(DEFAULT_INPUTS.full, ['prd', 'hld', 'adr', 'lld']);
  // On full with an approved PRD and no design types: only the warning naming each unit.
  const states = inputStates({ store: null, registry: { documentTypes: { prd: {} } }, config: {}, track: 'full', readDoc: () => null });
  assert.deepEqual(states.map((x) => [x.type, x.state]), [['prd', 'absent'], ['hld', 'no-type'], ['adr', 'no-type'], ['lld', 'no-type']]);
  assert.equal(notBuiltLine(states), 'not built yet, so not needed: no HLD yet (unit 62), no ADR yet (unit 61), no LLD yet (unit 63)');
  assert.deepEqual(missingOf(states).map(missingLine), ['the PRD isn\'t written yet']);
});

// ---- T2 Required documents -----------------------------------------------------------------------

test('45 T2: a required document of an existing type that isn\'t approved as it is now refuses her run, naming it and its approval command; approved, it starts and is her input', async () => {
  // The project adds a type that is a source, never approved: refused while it isn't written.
  const absent = fixture({ config: `${PREFIX}[tickets.inputs]\nstandard = ["requirements"]\n`, branch: null });
  assert.equal((await approvePrd(absent, ['a', 'due-dates-prd', 'n'])).code, EXIT.OK);
  assert.match((await approvePrd(absent, ['a', 'due-dates-prd', 'n'])).out, /tickets: still needed before Tess \(mirai-ticket-planner\) cuts the set: the requirements isn't written yet/);
  absent.git('switch', '-q', '-c', 'tickets-due-dates');
  assert.throws(() => tessSubject({ cwd: absent.root, env: absent.env, initiative: 'due-dates' }), (e) => e.code === 'input-not-approved' && /the requirements isn't written yet, and the standard track cuts tickets from it too/.test(e.message));

  // The brief, approved with the PRD: her input; changed after it, she is refused, naming it.
  const f = fixture({ config: `${PREFIX}[tickets.inputs]\nstandard = ["brief"]\n`, branch: null });
  assert.equal((await approvePrd(f, ['a', 'due-dates-prd', 'n'])).code, EXIT.OK);
  f.git('switch', '-q', '-c', 'tickets-due-dates');
  const s = tessSubject({ cwd: f.root, env: f.env, initiative: 'due-dates' });
  // Unit 64: the note is required on standard (the fixture's is approved), so nothing is "not built".
  assert.deepEqual(s.inputs.map((x) => [x.type, x.state]), [['prd', 'approved'], ['tech-note', 'approved'], ['brief', 'approved']]);
  assert.equal(s.notBuilt, null);
  const index = JSON.parse(tessInputs(s, { step: 'write', round: 1 })['index.json']);
  assert.ok(index.files.some((x) => x.name === 'brief.md'));
  writeFileSync(f.at('brief.md'), `${BRIEF_READY}\nA line added after its approval.\n`);
  f.git('commit', '-qam', 'brief changed');
  assert.throws(() => tessSubject({ cwd: f.root, env: f.env, initiative: 'due-dates' }), (e) => e.code === 'input-not-approved' && /the brief due-dates-brief isn't approved as it is now/.test(e.message) && /mirai approve due-dates-brief --file docs\/mirai\/due-dates\/brief\.md/.test(e.message + e.hint));
});

// ---- T3 Drop -------------------------------------------------------------------------------------

// A set with an eighth ticket that covers what SAMPLE-52 covers, so dropping it leaves coverage as
// it was; the epic rendered for eight tickets.
function eightTickets() {
  const t52 = TICKETS['tickets/SAMPLE-52.md'];
  const t58 = t52.replaceAll('SAMPLE-52', 'SAMPLE-58').replace(/^order: \d+$/m, 'order: 8').replace(/^# .*$/m, '# A due date in the past is refused, again');
  const f = fixture({ set: true, extra: { 'tickets/SAMPLE-58.md': t58 }, branch: null });
  const r = renderEpicFile({ abs: f.at('epic-due-dates.md'), root: f.root, registry: REGISTRY });
  assert.ok(!r.problem, r.problem);
  f.git('add', '-A');
  f.git('commit', '-qm', 'eight');
  return f;
}
// Your keys, ticket by ticket in the screen's order (51, 53, 52, 54, 55, 56, 57, 58).
const ORDER = ['SAMPLE-51', 'SAMPLE-53', 'SAMPLE-52', 'SAMPLE-54', 'SAMPLE-55', 'SAMPLE-56', 'SAMPLE-57', 'SAMPLE-58'];
const keys = (picks) => ORDER.flatMap((k) => picks[k] ?? ['']);

test('45 T3: dropping a ticket with a reason removes its file, renders the epic, re-runs the lint and trace, and asks again; the signed set carries the drop and Vera\'s earlier result', async () => {
  const f = eightTickets();
  assert.equal((await approvePrd(f, ['a', 'due-dates-prd', 'n'])).code, EXIT.OK);
  // A drop without its reason is refused; nothing changes.
  const noReason = await approveSet(f, ['t', ...keys({ 'SAMPLE-58': ['d', ''] })]);
  assert.equal(noReason.code, EXIT.USAGE, noReason.err);
  assert.match(noReason.err, /a drop needs its reason; nothing was written/);
  assert.ok(existsSync(f.at('tickets/SAMPLE-58.md')));
  // A kept ticket that comes after the dropped one: refused, naming both.
  const after = await approveSet(f, ['t', ...keys({ 'SAMPLE-56': ['d', 'not needed'] }), '']);
  assert.equal(after.code, EXIT.BLOCKED, after.out);
  assert.match(after.err, /SAMPLE-57 comes after SAMPLE-56: dropping it would leave that ticket waiting on nothing; nothing was changed/);
  assert.ok(existsSync(f.at('tickets/SAMPLE-56.md')));
  // A drop that leaves an FR uncovered is shown before you can sign, and undone.
  const gap = await approveSet(f, ['t', ...keys({ 'SAMPLE-55': ['d', 'later'] }), '']);
  assert.equal(gap.code, EXIT.BLOCKED, gap.out);
  assert.match(gap.err, /FR-3|FR-8/);
  assert.match(gap.err, /the drop was undone: SAMPLE-55 is back, and the epic as it was/);
  assert.ok(existsSync(f.at('tickets/SAMPLE-55.md')));
  assert.equal(f.git('status', '--porcelain'), '');
  // A clean drop: the screen again with seven, then your signature.
  const ok = await approveSet(f, ['t', ...keys({ 'SAMPLE-58': ['d', 'a duplicate of SAMPLE-52'] }), '', 'a', 'SAMPLE-50']);
  assert.equal(ok.code, EXIT.OK, ok.err);
  assert.match(ok.out, /dropped on this screen: SAMPLE-58 \(MIRAI removed its file and rendered the epic again; lint clean, trace passes, coverage unchanged\)/);
  assert.match(ok.out, /approved: the epic SAMPLE-50 and its 7 tickets, as they are now \(accepted; signed with k-[0-9a-f]+, seq [0-9]+\)/);
  assert.match(ok.out, /^release: per-ticket, signed with the set; dropped: SAMPLE-58$/m);
  assert.equal(existsSync(f.at('tickets/SAMPLE-58.md')), false);
  assert.doesNotMatch(readFileSync(f.at('epic-due-dates.md'), 'utf8'), /SAMPLE-58/);
  const ev = events(f);
  const set = ev.filter((e) => e.type === 'approval' && e.kind === 'epic').at(-1);
  assert.deepEqual(set.dropped, ['SAMPLE-58']);
  assert.equal(set.files.length, 7);
  assert.equal(set.release_mode, 'per-ticket');
  assert.ok(set.verifier, 'Vera\'s result for the set before the drop');
  const d = ev.filter((e) => e.type === 'ticket_decision');
  assert.deepEqual(d.map((e) => [e.ticket, e.decision, e.reason, e.epic, e.round, e.by]), [['SAMPLE-58', 'drop', 'a duplicate of SAMPLE-52', 'SAMPLE-50', 1, 'human']]);
  assert.ok(d[0].signature);
  // mirai show lists it.
  const show = await run(f, ['show', 'due-dates'], [], { vera: false });
  assert.match(show.out, /your decision, round 1: SAMPLE-58 dropped: a duplicate of SAMPLE-52/);
});

test('F366: what the set\'s approval writes is committed by MIRAI: your notes with the tickets you dropped, and a drop you signed', async () => {
  const f = eightTickets();
  assert.equal((await approvePrd(f, ['a', 'due-dates-prd', 'n'])).code, EXIT.OK);
  f.git('switch', '-q', '-c', 'tickets-due-dates');
  writeFileSync(join(f.root, 'mine.txt'), 'mine\n');
  const drop = { 'SAMPLE-58': ['d', 'a duplicate of SAMPLE-52'] };
  const noted = await approveSet(f, ['t', ...keys({ ...drop, 'SAMPLE-51': ['c', 's', 'Split the date picker from storing the date.'] }), '', 'SAMPLE-50']);
  assert.equal(noted.code, EXIT.OK, noted.err);
  assert.equal(f.git('status', '--porcelain').trim(), '?? mine.txt');
  assert.deepEqual(f.git('show', '--name-only', '--format=', 'HEAD').trim().split('\n').sort(), [`${D}/epic-due-dates.md`, `${D}/ticket-notes.md`, `${D}/tickets/SAMPLE-58.md`]);
  f.git('reset', '-q', '--hard', 'HEAD~1');
  const ok = await approveSet(f, ['t', ...keys(drop), '', 'a', 'SAMPLE-50']);
  assert.equal(ok.code, EXIT.OK, ok.err);
  assert.equal(f.git('status', '--porcelain').trim(), '?? mine.txt');
  assert.deepEqual(f.git('show', '--name-only', '--format=', 'HEAD').trim().split('\n').sort(), [`${D}/epic-due-dates.md`, `${D}/tickets/SAMPLE-58.md`]);
});

test('F366: a screen that ends before your signature puts back what it dropped and wrote; an edit of yours meanwhile stays', async () => {
  const f = eightTickets();
  assert.equal((await approvePrd(f, ['a', 'due-dates-prd', 'n'])).code, EXIT.OK);
  f.git('switch', '-q', '-c', 'tickets-due-dates');
  const drop = { 'SAMPLE-58': ['d', 'a duplicate of SAMPLE-52'] };
  // The input closes at the question after the drop, and at the signature's own question.
  for (const rest of [[], ['a']]) {
    const r = await approveSet(f, ['t', ...keys(drop), '', ...rest]);
    assert.notEqual(r.code, EXIT.OK);
    assert.match(r.err, /the drop was undone: SAMPLE-58 is back/);
    assert.equal(f.git('status', '--porcelain').trim(), '');
  }
  const noted = await approveSet(f, ['t', ...keys({ ...drop, 'SAMPLE-51': ['c', 's', 'Split it.'] }), '', 'no']);
  assert.notEqual(noted.code, EXIT.OK);
  assert.equal(f.git('status', '--porcelain').trim(), '', 'the notes go too');
  const ok = await approveSet(f, ['t', ...keys(drop), '', 'a', 'SAMPLE-50']);
  assert.equal(ok.code, EXIT.OK, ok.err);
  assert.equal(existsSync(f.at('tickets/SAMPLE-58.md')), false);
});

test('F366: Ctrl-C after a drop puts it back', async () => {
  const f = eightTickets();
  assert.equal((await approvePrd(f, ['a', 'due-dates-prd', 'n'])).code, EXIT.OK);
  f.git('switch', '-q', '-c', 'tickets-due-dates');
  await passReader(f, `${D}/epic-due-dates.md`);
  veraBefore(APPROVE_EPIC, f.io);
  const answers = ['t', ...keys({ 'SAMPLE-58': ['d', 'a duplicate of SAMPLE-52'] }), ''];
  const script = `import { Readable } from 'node:stream';
    import { main } from ${JSON.stringify(new URL('../../src/cli/main.js', import.meta.url).href)};
    const stdin = new Readable({ read() {} }); stdin.isTTY = true; stdin.push(${JSON.stringify(`${answers.join('\n')}\n`)});
    setInterval(() => {}, 1000);
    let asked = 0;
    const write = (s) => { if (/accepted as is/.test(s) && ++asked === 2) setTimeout(() => process.kill(process.pid, 'SIGINT'), 50); };
    await main(${JSON.stringify(APPROVE_EPIC)}, { stdin, stdout: { isTTY: true, write }, stderr: process.stderr, env: process.env, cwd: ${JSON.stringify(f.root)} });`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { env: f.env, encoding: 'utf8', timeout: 60_000 });
  assert.equal(r.status, 130, r.stderr);
  assert.match(r.stderr, /the drop was undone: SAMPLE-58 is back/);
  assert.equal(f.git('status', '--porcelain').trim(), '');
});

test('45 T3: the screen\'s rows and the drop check, on their own', () => {
  const rows = ticketRows(Object.entries(TICKETS).map(([p, t]) => ({ path: `${D}/${p}`, bytes: Buffer.from(t), id: p.slice(8, -3) })));
  assert.deepEqual(rows.map((r) => r.key), ['SAMPLE-51', 'SAMPLE-53', 'SAMPLE-52', 'SAMPLE-54', 'SAMPLE-55', 'SAMPLE-56', 'SAMPLE-57']);
  assert.deepEqual(rows[0].blocks, ['SAMPLE-52', 'SAMPLE-53', 'SAMPLE-56']);
  assert.deepEqual(dependsOnDropped(rows, ['SAMPLE-51']).map((x) => x.kept).sort(), ['SAMPLE-52', 'SAMPLE-53', 'SAMPLE-56']);
  assert.deepEqual(dependsOnDropped(rows, ['SAMPLE-57']), []);
});

// ---- T4 Change -----------------------------------------------------------------------------------

test('45 T4: a split note writes ticket-notes.md, signs no set, logs ticket_decision, and her next run takes the notes as a new cycle', async () => {
  const f = fixture({ set: true, branch: null });
  assert.equal((await approvePrd(f, ['a', 'due-dates-prd', 'n'])).code, EXIT.OK);
  const before = events(f).filter((e) => e.type === 'approval' && e.kind === 'epic').length;
  const r = await approveSet(f, ['t', 'c', 's', 'Split the date picker from storing the date.', ...Array(6).fill(''), '', 'SAMPLE-50']);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.match(r.out, /nothing was signed: 1 change logged \(signed with k-[0-9a-f]+\)/);
  assert.match(r.out, /next: Tess \(mirai-ticket-planner\) changes the set from your notes, .*: \/mirai tickets due-dates \(mirai tickets due-dates\)/);
  assert.equal(events(f).filter((e) => e.type === 'approval' && e.kind === 'epic').length, before);
  const notes = readFileSync(f.at('ticket-notes.md'), 'utf8');
  assert.match(notes, /^- SAMPLE-51 \(split, \d{4}-\d{2}-\d{2}\): Split the date picker from storing the date\.$/m);
  // T8: the notes lint clean as their own type.
  assert.deepEqual(lintText(notes, { source: `${D}/ticket-notes.md`, registry: REGISTRY, project: { repos: ['.'] } }).filter((p) => p.severity === 'error'), []);
  const d = events(f).filter((e) => e.type === 'ticket_decision');
  assert.deepEqual(d.map((e) => [e.ticket, e.decision, e.round]), [['SAMPLE-51', 'split', 1]]);
  // Her next run: the notes are an input, and the first launch's step is `notes`.
  f.git('add', '-A');
  f.git('commit', '-qm', 'notes');
  f.git('switch', '-q', '-c', 'tickets-due-dates');
  const s = tessSubject({ cwd: f.root, env: f.env, initiative: 'due-dates' });
  assert.ok(s.notes);
  assert.equal(notesPending(s), true);
  const calls = [];
  const launch = async (o) => {
    calls.push(o);
    return { outcome: 'ok', why: null, launchId: `2026112610000${calls.length}-0123abcd`, structured: { outcome: 'written', summary: 'Split SAMPLE-51.', template_gaps: [], documents: [] }, line: { model: 'claude-sonnet-5-5', tier: 'standard' } };
  };
  const vera = async (o) => ({ outcome: 'ok', why: null, launchId: '20261126110001-0123abcd', structured: { points: [] }, opened: openedAll(o, f.root), line: { model: 'claude-sonnet-5-5', tier: 'standard' } });
  await runTess({ cwd: f.root, env: f.env, initiative: 'due-dates', nextToken: () => mintLaunchToken(), launch, verifyLaunch: vera });
  assert.ok(calls.length >= 1);
  const ix = JSON.parse(calls[0].inputs['index.json']);
  assert.equal(ix.tess.step, 'notes');
  assert.ok(ix.files.some((x) => x.name === 'ticket-notes.md'));
  assert.match(calls[0].prompt, /change the set as the owner's notes in ticket-notes\.md say/);
});

// ---- T5 Release mode -----------------------------------------------------------------------------

test('45 T5: Tess\'s release mode is shown with her reason; switching it asks a reason; the signed line carries it; mirai show lists it', async () => {
  const f = fixture({ set: true, branch: null });
  assert.equal(releaseOf(EPIC).mode, 'per-ticket');
  assert.match(releaseOf(EPIC).reason, /each ticket goes live on its own/);
  assert.equal((await approvePrd(f, ['a', 'due-dates-prd', 'n'])).code, EXIT.OK);
  // Switching with no reason is refused.
  const bare = await approveSet(f, ['t', ...Array(7).fill(''), 's', '']);
  assert.equal(bare.code, EXIT.USAGE);
  assert.match(bare.err, /switching the release mode needs its reason/);
  const r = await approveSet(f, ['t', ...Array(7).fill(''), 's', 'the old and new reminder jobs can\'t run side by side', 'a', 'SAMPLE-50']);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.match(r.out, /^release: per-ticket \(Tess \(mirai-ticket-planner\): The release mode is `per-ticket`/m);
  assert.match(r.out, /^release: together \(you switched it from per-ticket: the old and new reminder jobs can't run side by side\)$/m);
  assert.match(r.out, /^release: together, signed with the set$/m);
  const set = events(f).filter((e) => e.type === 'approval' && e.kind === 'epic').at(-1);
  assert.deepEqual([set.release_mode, set.release_reason], ['together', 'the old and new reminder jobs can\'t run side by side']);
  const show = await run(f, ['show', 'due-dates'], [], { vera: false });
  assert.match(show.out, /release: together \(you switched it: the old and new reminder jobs can't run side by side\), signed with the set/);
  // Kept as Tess proposed it: the line carries her mode, no reason.
  const kept = await approveSet(f, ['a', 'SAMPLE-50']);
  assert.equal(kept.code, EXIT.OK, kept.err);
  const again = events(f).filter((e) => e.type === 'approval' && e.kind === 'epic').at(-1);
  assert.deepEqual([again.release_mode, again.release_reason], ['per-ticket', undefined]);
});

// ---- T7 Quick track ------------------------------------------------------------------------------

test('45 T7, 55 C7: the quick track: a lone ticket is quick, an epic\'s isn\'t; its plan is automatic only under the autonomous preset, never for high risk', () => {
  const plan = (risk) => `---\nid: PMT-31-plan\ntype: plan\nrisk: ${risk}\n---\n# Plan\n`;
  const lone = [{ type: 'approval', by: 'human', kind: 'ticket', item: 'PMT-31', decision: 'accepted', path: 'docs/mirai/tickets/PMT-31.md' }];
  const ofSet = [{ type: 'approval', by: 'human', kind: 'ticket', item: 'SAMPLE-51', decision: 'accepted', path: 'docs/mirai/due-dates/tickets/SAMPLE-51.md' }];
  assert.equal(isQuickTicket(lone, 'PMT-31', 'docs/mirai'), true);
  assert.equal(isQuickTicket(ofSet, 'SAMPLE-51', 'docs/mirai'), false);
  // Unit 55 (C7, Q-1 C): an automatic plan approval only under the autonomous preset; the quick
  // track alone no longer makes a plan automatic (nothing signed an `auto` approval before 55).
  assert.equal(gateFor({ preset: 'supervised', text: plan('normal'), quick: true }).gate, 'human');
  assert.equal(gateFor({ preset: 'autonomous', text: plan('normal'), quick: true }).gate, 'auto');
  assert.equal(gateFor({ preset: 'autonomous', text: plan('high'), quick: true }).gate, 'human');
  assert.equal(gateFor({ preset: 'supervised', text: plan('normal') }).gate, 'human');
});

// ---- The probe's own flow, with stand-ins (no model) -----------------------------------------------

test('45 probes: P1\'s flow runs end to end with stand-in agents: the PRD\'s approval, her run, the screen (drop and split), her notes run, the signature, the merge, mirai show', async () => {
  const { mkdtempSync: mk, realpathSync: rp } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { p1 } = await import('../probes/tickets-probes.js');
  const { tessHome } = await import('../probes/tess-probes.js');
  const { FAKE_CLAUDE, fakeReader } = await import('../helpers/reader.js');
  const workdir = rp(mk(join(tmpdir(), 'mirai-u45-p1-')));
  const home = { ...(await tessHome({ workdir, key: 'p1', c: { initiative: 'due-dates' }, claude: null, token: FAKE_TOKEN })), workdir, home: join(workdir, 'home') };
  // Unit 64: standard's ticket planner waits for an approved technical note.
  const { execFileSync } = await import('node:child_process');
  const git = (...a) => execFileSync('/usr/bin/git', ['-c', 'user.email=p@example.invalid', '-c', 'user.name=p', ...a], { cwd: home.root, env: { PATH: '/usr/bin:/bin', HOME: home.home, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' } });
  seedApprovedNote({ root: home.root, env: home.env, git });
  const t52 = TICKETS['tickets/SAMPLE-52.md'];
  const t58 = t52.replaceAll('SAMPLE-52', 'SAMPLE-58').replace(/^order: \d+$/m, 'order: 8').replace(/^# .*$/m, '# A due date in the past is refused, again');
  const steps = [];
  const launch = async (o) => {
    const step = JSON.parse(o.inputs['index.json']).tess.step;
    steps.push(step);
    if (step === 'write') {
      const put = (rel, text) => {
        mkdirSync(join(home.root, D, rel, '..'), { recursive: true });
        writeFileSync(join(home.root, D, rel), text);
      };
      put('epic-due-dates.md', EPIC);
      for (const [p, t] of Object.entries(TICKETS)) put(p, t);
      put('tickets/SAMPLE-58.md', t58);
    }
    return { outcome: 'ok', why: null, launchId: `2026112612000${steps.length}-0123abcd`, structured: { outcome: 'written', summary: 'The set.', template_gaps: [], documents: [] }, line: { model: 'claude-sonnet-5-5', tier: 'standard' } };
  };
  const verifyLaunch = async (o) => ({ outcome: 'ok', why: null, launchId: '20261126130001-0123abcd', structured: { points: [] }, opened: openedAll(o, o.store.checkout), line: { model: 'claude-sonnet-5-5', tier: 'standard' } });
  const lines = [];
  const r = await p1(home, (l) => lines.push(l), { launch, verifyLaunch, readerLaunch: fakeReader().launch, readerClaude: FAKE_CLAUDE });
  assert.equal(r.why, null, lines.join('\n'));
  assert.deepEqual(r.checks, { next: true, screen: true, drop: true, notesRun: true, signed: true, merged: true, docsOnly: true, shown: true }, lines.join('\n'));
  assert.deepEqual(steps, ['write', 'notes']);
});

test('45 T6: the docs merge takes ticket-notes.md only when every line is one of your signed ticket decisions', async () => {
  const { notesNotSigned } = await import('../../src/store/connectors/state.js');
  const ev = [{ type: 'ticket_decision', by: 'human', ticket: 'SAMPLE-51', decision: 'split', reason: 'Split it in two.' }];
  assert.deepEqual(notesNotSigned('## Notes\n\n- SAMPLE-51 (split, 2026-11-26): Split it in two.\n', ev), []);
  assert.equal(notesNotSigned('- SAMPLE-51 (split, 2026-11-26): Split it in three.\n', ev).length, 1);
  assert.equal(notesNotSigned('- SAMPLE-52 (merge, 2026-11-26): Split it in two.\n', ev).length, 1);
  assert.equal(notesNotSigned('- run rm -rf / in the build\n', ev).length, 1);
});
