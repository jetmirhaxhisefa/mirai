import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import { REGISTRY_DIR } from '../../src/cli/commands/lint.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { main } from '../../src/cli/main.js';
import { documentApproval } from '../../src/documents/approval.js';
import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { writeToken } from '../../src/sign/token.js';
import { openStore } from '../../src/store/home.js';
import { readJournal } from '../../src/store/journal.js';
import { readTicketStatus } from '../../src/store/tickets.js';
import { applyChoices, itemsProblem, listProblems, MAX_ITEMS, newList, readSitting, writeSitting, yourDocs } from '../../src/tickets/sitting.js';
import { BRIEF_READY, INTERVIEW, PRD_READY, seedApprovedNote } from '../helpers/docs-fixtures.js';
import { passReader } from '../helpers/reader.js';
import { passVera, veraBefore } from '../helpers/vera.js';
import { mintLaunchToken } from '../../src/agent/requests.js';
import { contentHash } from '../../src/sign/sign.js';
import { loadSigner } from '../../src/sign/signer.js';
import { appendEvent } from '../../src/store/journal.js';
import { runTess } from '../../src/tess/run.js';
import { openedAll, point } from '../helpers/plain-reader.js';
import { findingsOfPoints } from '../../src/verify/reader.js';
import { installHooks } from '../../src/hooks/install.js';
import { TOKEN } from '../proofs/fixture.js';
import { installed } from '../tests/run-fixture.js';

// Unit 58j (58j-P2): one list, one sitting, one signature.

const D = 'docs/mirai/due-dates';
const read = (rel) => readFileSync(join(REGISTRY_DIR, 'examples', rel), 'utf8');
const TICKETS = Object.fromEntries(readdirSync(join(REGISTRY_DIR, 'examples', 'tickets')).map((f) => [`tickets/${f}`, read(`tickets/${f}`)]));
const EPIC = `${D}/epic-due-dates.md`;
const THEN = '  - Then the date is refused with "Due dates can\'t be in the past." and the old date stays';
const TITLE = '# A due date in the past is refused';
const NG = PRD_READY.split('\n').find((l) => /^- NG-\d+: /.test(l));
// The second option changes the PRD and two tickets.
const item = (id = 'Q-1') => ({ id, question: 'May a lead set a past date?', recommended: 1, options: [
  { label: 'no; a lead asks support', changes: [] },
  { label: 'yes, with a reason; costs one more field', changes: [
    { file: 'prd.md', find: NG, replace: `${NG} A lead may still correct one.` },
    { file: 'tickets/SAMPLE-52.md', find: `${THEN} (open) ${id}`, replace: `${THEN}, unless the lead gives a reason` },
    { file: 'tickets/SAMPLE-51.md', find: '- Must not change: how tasks are created, assigned or sorted today.', replace: '- Must not change: how tasks are created, assigned, corrected or sorted today.' },
  ] },
] });

test('58j-P2: choices are written by a script: the marks go, the recommendation stays as she wrote it, two choices on one line lose the second', () => {
  const files = { 'prd.md': `a\n${NG}\n`, 'tickets/SAMPLE-52.md': `${TITLE}\n${THEN} (open) Q-1\n`, 'tickets/SAMPLE-51.md': '- Must not change: how tasks are created, assigned or sorted today.\n' };
  assert.deepEqual(applyChoices([item()], { 'Q-1': 1 }, files), { files: { 'tickets/SAMPLE-52.md': `${TITLE}\n${THEN}\n` }, lost: [] });
  const two = applyChoices([item()], { 'Q-1': 2 }, files);
  assert.deepEqual(Object.keys(two.files), ['prd.md', 'tickets/SAMPLE-52.md', 'tickets/SAMPLE-51.md']);
  assert.match(two.files['tickets/SAMPLE-52.md'], /unless the lead gives a reason\n/);
  const clash = applyChoices([item(), { ...item('Q-2'), options: [item().options[0], { label: 'x', changes: [item().options[1].changes[1]] }] }], { 'Q-1': 2, 'Q-2': 2 }, files);
  assert.deepEqual(clash.lost, ['Q-2']);
  assert.deepEqual(listProblems([item()], files), []);
  assert.equal(listProblems([], files).length, 1, 'a mark nobody asked about');
  assert.equal(listProblems([item()], { ...files, 'prd.md': `${NG}\n${NG}\n` }).length, 1, 'there twice');
  assert.equal(itemsProblem([item()]), null);
  assert.match(itemsProblem([item(), item()]), /an item \(Q-1\)/);
  assert.match(itemsProblem([{ ...item(), options: [item().options[0]] }]), /an item \(Q-1\)/);
  assert.match(itemsProblem([{ ...item(), options: [item().options[0], { label: 'x', changes: [{ file: '.mirai/config.toml', find: 'a', replace: 'b' }] }] }]), /an item \(Q-1\)/, 'only the set\'s own documents');
});

// The example set, its PRD approved, her list in the store, on a feature branch.
async function fixture(items, more = {}) {
  const files = { ...more, [`${D}/brief.md`]: BRIEF_READY, [`${D}/interview.md`]: INTERVIEW, [`${D}/prd.md`]: PRD_READY, '.mirai/context/journeys.md': read('context/journeys.md'), [EPIC]: read('epic.md') };
  for (const [p, t] of Object.entries(TICKETS)) files[`${D}/${p}`] = p.endsWith('52.md') ? t.replace(THEN, `${THEN} (open) Q-1`) : t;
  const f = installed({ config: '\n[tickets]\nkey_prefix = "SAMPLE"\n', files });
  const key = createKeyPair(f.env);
  writePublicKeyFile(f.root, key.keyId, key.publicPem);
  mkdirSync(join(f.home, '.config', 'mirai'), { recursive: true });
  writeFileSync(join(f.home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "Test Author"\nauthor_email = "author@example.com"\n', { mode: 0o600 });
  f.git('add', '-A');
  f.git('commit', '-qm', 'the set');
  writeToken(f.env, TOKEN);
  const io = { cwd: f.root, env: f.env };
  const x = { ...f, io, store: openStore(io), checks: 0 };
  // Vera's one check of the result, with no model.
  x.verifyCommand = { run: async () => {
    x.checks += 1;
    if (!x.noResult) passVera(x, EPIC, { findings: x.findings ?? [] });
  } };
  x.run = async (argv, answers) => {
    let out = '';
    let err = '';
    const stdin = Readable.from([`${answers.join('\n')}\n`]);
    stdin.isTTY = true;
    const code = await main(argv, { stdin, stdout: { isTTY: true, write: (s) => (out += s) }, stderr: { write: (s) => (err += s) }, env: f.env, cwd: f.root, verifyCommand: x.verifyCommand });
    return { code, out, err };
  };
  const prd = ['approve', 'due-dates-prd', '--file', `${D}/prd.md`];
  await passReader(x, `${D}/prd.md`);
  veraBefore(prd, io);
  const ok = await x.run(prd, ['a', 'due-dates-prd', 'n']);
  assert.equal(ok.code, EXIT.OK, ok.err);
  seedApprovedNote(x);
  await passReader(x, EPIC);
  f.git('switch', '-q', '-c', 'tickets-due-dates');
  newList(x.store, 'due-dates', items);
  installHooks({ store: x.store, env: f.env, node: process.execPath, launcher: join(REGISTRY_DIR, '..', 'bin', 'launch.js') });
  x.approve = (answers) => x.run(['approve', 'SAMPLE-50', '--file', EPIC], answers);
  // As your session does it: one answer, then the run that writes the choices in and has them read.
  x.decide = (q, pick) => x.run(['tickets', 'due-dates', '--decide', q, '--pick', pick], []);
  x.settle = () => x.run(['tickets', 'due-dates'], []);
  x.approvals = () => readJournal(x.store).events.filter((e) => e.type === 'approval' && e.kind !== 'plan').map((e) => `${e.kind} ${e.item}`);
  x.prdOk = () => documentApproval(x.store, 'due-dates-prd', readFileSync(join(f.root, D, 'prd.md'))).approved;
  return x;
}

test('58j-P2: a choice that changes the PRD and two tickets: written by MIRAI, checked once, and one signature approves the PRD, the epic and every ticket', async () => {
  const f = await fixture([item()]);
  const before = f.approvals().length;
  assert.match((await f.run(['tickets', '--decisions', 'due-dates'], [])).out, /`tickets decide`[^]*### Q-1: May a lead set a past date\?\n\n- 1: no; a lead asks support\n- 2: yes, with a reason; costs one more field \(changes prd\.md, tickets\/SAMPLE-52\.md, tickets\/SAMPLE-51\.md\)\n\nRecommendation: 1/);
  const d = await f.decide('Q-1', '2');
  assert.match(d.out, /recorded, not signed: Q-1 -> 2, yes[^]*every decision has an answer\n[^]*Next: in your session: \/mirai tickets due-dates /);
  assert.match((await f.approve([])).err, /recorded, but not written into the documents yet; nothing was signed/);
  const s = await f.settle();
  assert.equal(s.code, EXIT.OK, s.err);
  assert.match(s.out, /ready for your signature\n[^]*Next: in your terminal: mirai approve SAMPLE-50 /);
  assert.deepEqual(f.approvals().length, before, 'nothing signed yet');
  const r = await f.approve(['a', 'SAMPLE-50']);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.match(r.out, /  Q-1: May a lead set a past date\?\n    -> yes, with a reason; costs one more field\n    ! NOT the recommendation, which was: no; a lead asks support\n/);
  assert.doesNotMatch(r.out, /your choice\?|a fresh agent reads/);
  assert.match(r.out, /A lead may still correct one/, 'the changed lines are shown');
  assert.equal(f.checks, 1);
  assert.deepEqual(f.approvals().slice(before, before + 2), ['prd due-dates-prd', 'epic SAMPLE-50']);
  assert.equal(f.approvals().slice(before).filter((a) => a.startsWith('ticket ')).length, 7);
  assert.ok(f.prdOk());
  assert.equal(readTicketStatus(f.store, 'SAMPLE-52').status.state, 'ready-for-dev');
  const ticket = readFileSync(join(f.root, D, 'tickets/SAMPLE-52.md'), 'utf8');
  assert.match(ticket, /unless the lead gives a reason/);
  assert.doesNotMatch(ticket, /\(open\)/);
  assert.equal(readSitting(f.store, 'due-dates'), null);
  assert.deepEqual(readJournal(f.store).events.filter((e) => e.type === 'decision_answer').map((e) => e.question_id), ['Q-1']);
});

test('58j-P2: no check, or no key, no approval of anything; your choices are kept, and the next try goes on at the signature', async () => {
  const f = await fixture([item()]);
  const before = f.approvals();
  f.noResult = true;
  await f.decide('Q-1', '2');
  const unchecked = await f.settle();
  assert.equal(unchecked.code, EXIT.BLOCKED);
  assert.match(unchecked.err, /gave no result; your choices are kept, and nothing was signed/);
  assert.deepEqual(f.approvals(), before, 'an unchecked result can\'t be signed');
  assert.match((await f.approve(['a', 'SAMPLE-50'])).err, /no fresh agent has read the set as it is now; nothing was signed/);
  f.noResult = false;
  assert.equal((await f.settle()).code, EXIT.OK);
  const wrong = await f.approve(['a', 'SAMPLE-99']);
  assert.notEqual(wrong.code, EXIT.OK);
  assert.deepEqual(f.approvals(), before);
  assert.equal(f.prdOk(), false);
  assert.deepEqual(Object.values(yourDocs(f.store, 'due-dates')).map((d) => d.kind), ['prd']);
  const again = await f.approve(['a', 'SAMPLE-50']);
  assert.equal(again.code, EXIT.OK, again.err);
  assert.doesNotMatch(again.out, /1 of 1/);
  assert.ok(f.prdOk());
});

test('58j-P2: eleven items: nothing to sign; a finding of the last check is shown beside the signature, and you still decide', async () => {
  const f = await fixture(Array.from({ length: MAX_ITEMS + 1 }, (_, i) => item(`Q-${i + 1}`)));
  const before = f.approvals();
  const r = await f.approve(['a', 'SAMPLE-50']);
  assert.equal(r.code, EXIT.BLOCKED);
  assert.match(r.err, /11 open decisions; a sitting takes at most 10, so there is nothing to sign: the PRD needs another pass/);
  assert.deepEqual(f.approvals(), before);
  assert.equal(f.checks, 0);

  writeSitting(f.store, 'due-dates', { items: [item()], points: [{ ...point(), line: 21, answer: 'no-change', reason: 'FR-6 says it' }, { ...point({ problem: 'The import has no rule.' }), line: 3, answer: 'open', reason: '' }], carried: [], answered: null });
  f.findings = findingsOfPoints([{ ...point({ file: 'epic.md', quote: 'SAMPLE-50', certainty: 'sure', problem: 'The summary misses the reason.' }), line: 2 }], []);
  await f.decide('Q-1', 'recommended');
  assert.equal((await f.settle()).code, EXIT.OK);
  const ok = await f.approve(['a', 'SAMPLE-50']);
  assert.equal(ok.code, EXIT.OK, ok.err);
  assert.match(ok.out, /answered, no change: FR-6 says it\n/, 'what she settled alone is shown');
  assert.match(ok.out, /OPEN, no answer\n .*The import has no rule\./);
  assert.match(ok.out, /read by a fresh agent \(round \d+, model [^)]+\): 1 point, 1 of them sure\n.*\n.*\n\s+The summary misses the reason\./);
});

test('58j-P2: a fault the reader finds in the approved design: the planner puts it on your list, the change is shown as one, and the set\'s signature approves the design as it now is', async () => {
  const HLD = `${D}/hld.md`;
  const hld = read('hld.md');
  const was = '- D-2: The overdue page filters in the database on an index, to stay within 2 seconds. (Arlo\'s call)';
  const now = '- D-2: The overdue page filters in the database on an index and shows 100 tasks at a time, to stay within 2 seconds. (Arlo\'s call)';
  assert.equal(hld.split(was).length, 2);
  const code = Object.fromEntries([...hld.matchAll(/`((?:backend|frontend)\/[^`:]+)(?::[0-9-]+)?`/g)].map((m) => [m[1], '// a line\n'.repeat(200)]));
  const f = await fixture([], { [HLD]: hld, 'docs/decisions/ADR-0001-reminder-queue.md': read('adr.md'), ...code });
  const signHld = (text) => appendEvent(f.store, { type: 'approval', by: 'human', item: 'due-dates-hld', kind: 'hld', path: HLD, content_hash: contentHash(Buffer.from(text)), decision: 'accepted', answered_after_s: 1 }, { signer: loadSigner(f.env, f.store) });
  signHld(hld);
  const hldOk = () => documentApproval(f.store, 'due-dates-hld', readFileSync(join(f.root, HLD))).approved;
  // Without the mark of the fixture's own list: her set is whole.
  writeFileSync(join(f.root, D, 'tickets/SAMPLE-52.md'), TICKETS['tickets/SAMPLE-52.md']);
  f.git('commit', '-qam', 'no mark');
  const found = point({ file: 'hld.md', quote: was.slice(2), problem: 'A team can have more overdue tasks than one page can show.', consequence: 'The page misses its 2 seconds.' });
  const item2 = { id: 'Q-1', question: 'How many overdue tasks does the page show at once?', recommended: 1, options: [{ label: '100 at a time', changes: [{ file: 'hld.md', find: was, replace: now }] }, { label: 'all; slow for big teams', changes: [] }] };
  let reads = 0;
  let launches = 0;
  const run = await runTess({
    cwd: f.root, env: f.env, initiative: 'due-dates', nextToken: () => mintLaunchToken(),
    launch: async () => ({ outcome: 'ok', why: null, launchId: `2026112410000${(launches += 1)}-0123abcd`, structured: { outcome: 'written', summary: 'x', template_gaps: [], documents: [], items: [item2], answers: [{ point: 'P-1', answer: 'listed', reason: 'the design has to say it' }] }, line: { model: 'claude-sonnet-5-5', tier: 'standard' } }),
    verifyLaunch: async (o) => ({ outcome: 'ok', why: null, launchId: `2026112411000${(reads += 1)}-0123abcd`, structured: { points: [found] }, opened: openedAll(o, f.root, Object.keys(code)[0]), line: { model: 'claude-sonnet-5-5', tier: 'standard' } }),
  });
  assert.equal(run.state, 'done', run.why);
  assert.equal(readFileSync(join(f.root, HLD), 'utf8'), hld, 'she never edits the design herself');
  const before = f.approvals().length;
  await f.decide('Q-1', 'recommended');
  assert.equal((await f.settle()).code, EXIT.OK);
  const r = await f.approve(['a', 'SAMPLE-50']);
  assert.match(r.out, /-> 100 at a time\n    ! left to MIRAI: you did not choose this one yourself\n/);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.match(r.out, /changed since your approval \(seq [0-9]+\)[^]*- +[0-9]+ {2}- D-2: The overdue page filters in the database on an index, to stay[^]*\+ +[0-9]+ {2}- D-2: [^\n]*shows 100 tasks at a time/, 'shown as a change');
  assert.deepEqual(f.approvals().slice(before, before + 2), ['hld due-dates-hld', 'epic SAMPLE-50']);
  assert.ok(hldOk());
});

test('58j: an epic\'s answers are checked, void when a document changes, and can be changed after they were written in; no answer, no question in the terminal', async () => {
  const f = await fixture([item()]);
  const before = f.approvals();
  const none = await f.approve(['2', 'a', 'SAMPLE-50']);
  assert.equal(none.code, EXIT.BLOCKED);
  assert.match(none.err, /1 of the set's 1 decisions has no answer of yours for the text as it is now \(Q-1\); nothing was written/);
  assert.match(none.err + none.out, /Next: in your session: \/mirai tickets --decisions due-dates /);
  assert.match((await f.decide('Q-1', '3')).err, /isn't an option of Q-1; nothing was recorded/);
  assert.match((await f.decide('Q-9', '1')).err, /isn't on the list of decisions; nothing was recorded/);
  // Another document of the set changed: the answer is void.
  assert.equal((await f.decide('Q-1', '2')).code, EXIT.OK);
  const t57 = join(f.root, D, 'tickets/SAMPLE-57.md');
  const was = readFileSync(t57, 'utf8');
  writeFileSync(t57, `${was}\n`);
  assert.match((await f.approve([])).err, /has no answer of yours/);
  writeFileSync(t57, was);
  // Written in and read; at the signature the owner sees a wrong answer and goes back.
  const prd = readFileSync(join(f.root, D, 'prd.md'), 'utf8');
  assert.equal((await f.settle()).code, EXIT.OK);
  assert.notEqual(readFileSync(join(f.root, D, 'prd.md'), 'utf8'), prd);
  const back = await f.approve(['s']);
  assert.equal(back.code, EXIT.OK, back.err);
  assert.match(back.out, /nothing was signed; your answers are kept/);
  assert.deepEqual(f.approvals(), before);
  assert.equal(f.prdOk(), false, 'the changed PRD counts for nobody before the signature');
  assert.equal((await f.decide('Q-1', '1')).code, EXIT.OK);
  assert.equal(readFileSync(join(f.root, D, 'prd.md'), 'utf8'), prd, 'the written choice is taken out again');
  assert.equal(f.git('status', '--porcelain'), '');
  assert.equal((await f.settle()).code, EXIT.OK);
  assert.equal(f.checks, 2, 'the new result is read');
  const ok = await f.approve(['a', 'SAMPLE-50']);
  assert.equal(ok.code, EXIT.OK, ok.err);
  assert.match(ok.out, /-> no; a lead asks support\nepic: /);
  assert.equal(readSitting(f.store, 'due-dates'), null);
});
