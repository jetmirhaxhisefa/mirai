import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { mintLaunchToken } from '../../src/agent/requests.js';
import { loadSigner } from '../../src/sign/signer.js';
import { TICKET } from '../../src/status/machines.js';
import { move } from '../../src/status/move.js';
import { deriveTicketState } from '../../src/status/derive.js';
import { readJournal, ticketFacts } from '../../src/store/journal.js';
import { readTicketStatus } from '../../src/store/tickets.js';
import { runInvestigation } from '../../src/investigate/run.js';
import { appendTalkLog, chooseDocument, chooseNothing, chooseTicket, decisionText, findingState, NOT_REVIEWED, talkBrief } from '../../src/investigate/decide.js';
import { investigationFixture } from './fixture.js';
import { tty } from '../proofs/fixture.js';

// Unit 42b, T5 (the states) and T6 (--decide's four choices, with stand-in Vera and Tess).

const FINDING = `## Looked at

- \`app/Team.php\`: the code

## Finding

The code has two comment lines [C-1].

## Next steps

- Nothing more to look at.

## Sources

- **C-1:** \`app/Team.php\` lines 2–3 — "// one"
`;

async function waiting() {
  const f = await investigationFixture({ web: false });
  const launch = async () => ({ outcome: 'ok', launchId: '20261128101500-00000000', collected: { text: FINDING } });
  const r = await runInvestigation({ cwd: f.root, env: f.env, key: 'PMT-40', nextToken: mintLaunchToken, launch });
  assert.equal(r.state, 'done', r.why);
  const signer = loadSigner(f.env, f.store);
  const st = () => findingState({ store: f.store, cwd: f.root, env: f.env, key: 'PMT-40' });
  return { ...f, signer, st };
}
const stateOf = (f, key = 'PMT-40') => {
  const events = readJournal(f.store).events;
  return deriveTicketState(readTicketStatus(f.store, key).status, ticketFacts(events, key)).state;
};

test('42b T5: the two new moves are human-only; done is derived, never written', () => {
  assert.throws(() => move(TICKET, 'in-review', 'dropped', { by: 'script', item: 'X-1' }), /needs a human/);
  assert.equal(move(TICKET, 'in-review', 'dropped', { by: 'human', item: 'X-1' }).state, 'dropped');
  assert.throws(() => move(TICKET, 'in-review', 'done', { by: 'human', item: 'X-1' }), /derived/);
  assert.equal(deriveTicketState({ state: 'in-review', seq: 3 }, { mr: 'none', investigationDone: true }).state, 'done');
  assert.equal(deriveTicketState({ state: 'in-review', seq: 3 }, { mr: 'none' }).state, 'in-review');
  // A finding's approval, and a ticket written from one, approved: done; a rejection isn't.
  const facts = (events) => ticketFacts(events.map((e, i) => ({ seq: i + 1, ...e })), 'PMT-40');
  assert.equal(facts([{ type: 'approval', item: 'PMT-40', kind: 'finding', decision: 'accepted' }]).investigationDone, true);
  assert.equal(facts([{ type: 'approval', item: 'PMT-40', kind: 'finding', decision: 'rejected' }]).investigationDone, undefined);
  assert.equal(facts([{ type: 'investigation_choice', item: 'PMT-40', choice: 'ticket', new_ticket: 'PMT-41' }]).investigationDone, undefined);
  assert.equal(facts([{ type: 'investigation_choice', item: 'PMT-40', choice: 'ticket', new_ticket: 'PMT-41' }, { type: 'approval', item: 'PMT-41', kind: 'ticket', decision: 'accepted' }]).investigationDone, true);
});

test('42b T6: --decide shows the question, the finding and its sources; choice 3 marks it not reviewed, commits, and drops it, signed', async () => {
  const f = await waiting();
  const st = f.st();
  assert.equal(st.state, 'in-review');
  const text = decisionText(st);
  for (const x of ['Question:', 'two comment lines [C-1]', '**C-1:**', '1  make it a document', '3  do nothing', '4  talk it through']) assert.ok(text.includes(x), x);
  const r = chooseNothing(st, { env: f.env, signer: f.signer, note: 'not worth it now' });
  assert.ok(r.commit);
  const after = readFileSync(join(f.root, 'docs/mirai/tickets/PMT-40.md'), 'utf8');
  assert.ok(after.includes(NOT_REVIEWED));
  assert.ok(after.includes('two comment lines [C-1]'), 'the finding is kept');
  assert.equal(stateOf(f), 'dropped');
  const line = readJournal(f.store).events.filter((e) => e.type === 'investigation_choice').at(-1);
  assert.equal(line.choice, 'nothing');
  assert.equal(line.by, 'human');
  assert.equal(f.git('status', '--porcelain').trim(), '');
  // Nothing left to choose.
  assert.throws(() => chooseNothing(f.st(), { env: f.env, signer: f.signer }), /not waiting for your choice/);
});

test('42b T6: choice 1: the signed choice, Vera\'s rounds with a fix between them, then your approval of the finding makes it done', async () => {
  const f = await waiting();
  const verdicts = [{ result: 'open', must_fix: 1, findings: [{ grade: 'must-fix', what: 'AC-PMT-40.2 unanswered', quote: 'two comment lines', why: 'no price' }] }, { result: 'pass', must_fix: 0, findings: [] }];
  const fixes = [];
  const verify = async () => ({ outcome: 'done', entry: verdicts.shift() });
  const r = await chooseDocument(f.st(), { cwd: f.root, env: f.env, signer: f.signer, nextToken: mintLaunchToken, verify, fix: async (x) => fixes.push(x) });
  assert.deepEqual(r.vera.map((x) => x.must_fix), [1, 0]);
  assert.equal(fixes.length, 1);
  assert.equal(fixes[0].findings[0].what, 'AC-PMT-40.2 unanswered');
  assert.match(r.next, /mirai approve PMT-40 --file docs\/mirai\/tickets\/PMT-40\.md/);
  assert.equal(readJournal(f.store).events.filter((e) => e.type === 'investigation_choice').at(-1).choice, 'document');
  assert.equal(stateOf(f), 'in-review', 'not done before your approval');
  // Your approval of the finding (Vera's pass for it as it is now), signed: done.
  const a = await tty(['approve', 'PMT-40', '--file', 'docs/mirai/tickets/PMT-40.md'], f.io, ['a', 'PMT-40']);
  assert.equal(a.code, 0, a.err);
  assert.match(a.out, /approved: PMT-40's finding/);
  assert.equal(readJournal(f.store).events.filter((e) => e.type === 'approval').at(-1).kind, 'finding');
  assert.equal(stateOf(f), 'done');
});

test('58j: choice 1 with no result from Vera: the check comes before the approval, which would refuse', async () => {
  const f = await waiting();
  const r = await chooseDocument(f.st(), { cwd: f.root, env: f.env, signer: f.signer, nextToken: mintLaunchToken, verify: async () => ({ outcome: 'timeout', entry: null }), fix: async () => {} });
  assert.match(r.next, /^mirai verify docs\/mirai\/tickets\/PMT-40\.md \(Vera's check gave no result\); then read it, then approve it: mirai approve PMT-40 /);
});

test('42b T6: mirai approve refuses a finding you did not choose to make a document', async () => {
  const f = await waiting();
  const a = await tty(['approve', 'PMT-40', '--file', 'docs/mirai/tickets/PMT-40.md'], f.io, ['a', 'PMT-40']);
  assert.notEqual(a.code, 0);
  assert.match(a.err, /haven't chosen to make it a document/);
});

test('42b T6: choice 2: a type that runs as change or bug; Tess writes it from the finding; each links the other; done only after its approval', async () => {
  const f = await waiting();
  await assert.rejects(() => chooseTicket(f.st(), { cwd: f.root, env: f.env, signer: f.signer, nextToken: mintLaunchToken, type: 'Investigation', tess: async () => ({}) }), /isn't one of this project's types that run as a change or a bug/);
  let given = null;
  const tess = async (o) => {
    given = o;
    const p = join(f.root, 'docs/mirai/tickets/PMT-41.md');
    writeFileSync(p, '---\nid: PMT-41\n---\n# x\n');
    f.git('add', '-A');
    f.git('commit', '-qm', 'PMT-41');
    return { state: 'done', ticket: p };
  };
  const r = await chooseTicket(f.st(), { cwd: f.root, env: f.env, signer: f.signer, nextToken: mintLaunchToken, type: 'story', tess });
  assert.equal(given.one, true);
  assert.equal(given.finding.key, 'PMT-40');
  assert.equal(given.finding.ticketType, 'Story');
  assert.equal(r.newTicket, 'PMT-41');
  assert.match(readFileSync(join(f.root, 'docs/mirai/tickets/PMT-40.md'), 'utf8'), /Ticket written from this finding: \[PMT-41\]\(PMT-41\.md\)/);
  const lines = readJournal(f.store).events.filter((e) => e.type === 'investigation_choice');
  assert.deepEqual(lines.map((e) => [e.choice, e.ticket_type, e.new_ticket]), [['ticket', 'Story', undefined], ['ticket', 'Story', 'PMT-41']]);
  assert.equal(stateOf(f), 'in-review');
  assert.match(r.next, /mirai approve PMT-41/);
});

test('42b T6: choice 4: the brief for your session; its log in the ticket\'s Notes, committed; nothing else changes', async () => {
  const f = await waiting();
  const b = talkBrief(f.st());
  assert.match(b, /What should the finding lead to\?/);
  assert.match(b, /mirai investigate PMT-40 --talk-log/);
  appendTalkLog(f.st(), { env: f.env, log: '- 2026-11-28 F-1: a ticket, once pricing is known\n' });
  const t = readFileSync(join(f.root, 'docs/mirai/tickets/PMT-40.md'), 'utf8');
  assert.match(t.split('## Notes')[1], /Talked through \([0-9-]+\):\n\n- 2026-11-28 F-1: a ticket, once pricing is known/);
  assert.equal(stateOf(f), 'in-review');
  assert.equal(readJournal(f.store).events.filter((e) => e.type === 'investigation_choice').length, 0);
});
