import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { main } from '../../src/cli/main.js';
import { retryTarget } from '../../src/cli/commands/unpark.js';
import { openItems } from '../../src/unpark/interview.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { checkCommand, COMMANDS, GATES } from '../../src/mcp/tools/commands.js';
import { parkDecision, parkDecisionText } from '../../src/run/park-decision.js';
import { sessionRetry } from '../../src/run/session-retry.js';
import { TICKET } from '../../src/status/machines.js';
import { move } from '../../src/status/move.js';
import { openStore } from '../../src/store/home.js';
import { readJournal } from '../../src/store/journal.js';
import { readTicketStatus, writeTicketStatus } from '../../src/store/tickets.js';
import { approveAll, bkt60, runBkt60 } from '../helpers/bkt60.js';
import { approvedTicket } from '../proofs/fixture.js';

// Unit 58i (58i-14, Jet's A 2026-12-22, after BKT-61's QA park): a supervised run's ticket stop is
// shown as a decision (each cause, the agent's proposal, the options with a recommendation); the
// park stays underneath. `retry` is a session command with no key, once per park; the second needs
// your key. --accept, --drop, --replan and every approval keep the key. The run that stays alive
// picks the retry up.

const step = (store, ticket, to, extra = {}) => {
  const cur = readTicketStatus(store, ticket).status;
  move(TICKET, cur.state, to, { by: 'script', item: ticket, ...extra });
  writeTicketStatus(store, { ticket, state: to, ...extra }, { expectSeq: cur.seq });
};

// PMT-31 parked qa-blocked after its review, with Ivy's two inconclusive criteria.
async function qaParked() {
  const f = await approvedTicket();
  const store = openStore(f.io);
  step(store, 'PMT-31', 'in-progress');
  step(store, 'PMT-31', 'in-review');
  mkdirSync(join(store.dir, 'qa', 'PMT-31'), { recursive: true });
  writeFileSync(join(store.dir, 'qa', 'PMT-31', 'r1.json'), JSON.stringify({ n: 1, ticket: 'PMT-31', verdict: { acs: [
    { ac: 'AC-PMT-31.1', result: 'pass' },
    { ac: 'AC-PMT-31.2', result: 'inconclusive', cause: 'needs-command', proposal: 'add a QA command that seeds two teams', note: 'no seed command' },
    { ac: 'AC-PMT-31.3', result: 'inconclusive', cause: 'app-down', proposal: 'start the app, then QA again' },
  ] } }));
  step(store, 'PMT-31', 'blocked', { park_reason: 'qa-blocked', note: 'QA could not check 2 criteria' });
  return { f, store };
}

const quiet = (f) => {
  let out = '';
  let err = '';
  return { io: { cwd: f.root, env: f.env, stdin: { isTTY: false }, stdout: { isTTY: false, write: (s) => (out += s) }, stderr: { write: (s) => (err += s) } }, out: () => out, err: () => err };
};

test('58i-14: a supervised qa-blocked stop is a decision: each criterion\'s cause and proposal, and the options with a recommendation', async () => {
  const { store } = await qaParked();
  const d = parkDecision(store, 'PMT-31');
  assert.equal(d.reason, 'qa-blocked');
  assert.deepEqual(d.causes.map((c) => [c.item, c.cause, c.proposal]), [['AC-PMT-31.2', 'needs-command', 'add a QA command that seeds two teams'], ['AC-PMT-31.3', 'app-down', 'start the app, then QA again']]);
  assert.deepEqual(d.options.map((o) => [o.choice, o.key]), [['retry', false], ['re-plan', false], ['drop', true]]);
  assert.ok(d.options.find((o) => o.choice === 'retry').session.includes('/mirai retry PMT-31'));
  assert.ok(d.recommended);
  const text = parkDecisionText(d);
  assert.match(text, /^PMT-31 needs a decision \(parked: qa-blocked\)/);
  assert.match(text, /AC-PMT-31\.2: needs-command; proposal: add a QA command that seeds two teams/);
  assert.match(text, /AC-PMT-31\.3: app-down; proposal: start the app, then QA again/);
  assert.match(text, /retry: .*no key, once/);
  assert.match(text, /re-plan: \/mirai retry PMT-31 --replan "<why>" in your session/);
  assert.match(text, /MIRAI recommends: /);
  assert.equal(readTicketStatus(store, 'PMT-31').status.state, 'blocked', 'the park stays underneath');
});

test('58i-14: a session retry needs no key and works once; the same park again needs your key', async () => {
  const { f, store } = await qaParked();
  // Where the keyed retry would take it, from the same function.
  const want = retryTarget(store, 'PMT-31', { items: openItems(store, 'PMT-31', { parkReason: 'qa-blocked' }) });
  const run1 = quiet(f);
  assert.equal(await main(['retry', 'PMT-31'], run1.io), EXIT.OK, run1.err() + run1.out());
  assert.match(run1.out(), new RegExp(`retried: PMT-31 is ${want} again \\(session retry, no key; once for this cause\\)`));
  assert.equal(readTicketStatus(store, 'PMT-31').status.state, want, 'the same place as the keyed retry');
  const line = readJournal(store).events.filter((e) => e.type === 'session_retried' && e.ticket === 'PMT-31');
  assert.equal(line.length, 1);
  assert.equal(line[0].park_reason, 'qa-blocked');
  assert.equal(line[0].signature, undefined, 'no signature');
  assert.ok(Number.isInteger(line[0].park_seq));
  // QA parks it again for the same cause: the second retry of this park needs your key.
  if (want === 'ready-for-dev') step(store, 'PMT-31', 'in-progress');
  step(store, 'PMT-31', 'blocked', { park_reason: 'qa-blocked', note: 'QA could not check 2 criteria' });
  const run2 = quiet(f);
  assert.equal(await main(['retry', 'PMT-31'], run2.io), EXIT.NEEDS_HUMAN);
  assert.match(run2.err(), /the second retry of this park needs your key: mirai unpark PMT-31 --retry/);
  assert.equal(readTicketStatus(store, 'PMT-31').status.state, 'blocked');
  // The decision says so too: retry is keyed now.
  assert.equal(parkDecision(store, 'PMT-31').options.find((o) => o.choice === 'retry').key, true);
});

test('58i-14: --accept, --drop and the signed --replan from the session stay refused (your key); retry is a session command', () => {
  assert.ok(Object.hasOwn(COMMANDS, 'retry') && !Object.hasOwn(GATES, 'retry'));
  assert.deepEqual(COMMANDS.retry.argv({ ticket: 'PMT-31' }), ['retry', 'PMT-31']);
  assert.ok(checkCommand({ command: 'retry', ticket: 'PMT-31', accept: 'F1' }).refused, 'retry takes no --accept');
  assert.ok(Object.hasOwn(GATES, 'unpark') && !Object.hasOwn(COMMANDS, 'unpark'), 'unpark stays a gate');
  assert.match(GATES.unpark({ ticket: 'PMT-31' }), /--accept/);
});

test('58i-14: the run that stays alive goes on after a session retry, with no second command', { timeout: 300_000 }, async () => {
  const f = await bkt60();
  let retried = null;
  const forced = (ticket) => (ticket === 'BKT-72' && retried === null ? 'inputs-too-large' : null);
  const you = (ctx) => {
    approveAll(ctx);
    if (retried === null && readTicketStatus(ctx.store, 'BKT-72')?.status?.state === 'blocked') retried = sessionRetry(ctx.store, 'BKT-72');
  };
  const { r, seen } = await runBkt60(f, { forced, you });
  assert.ok(retried && retried.to === 'ready-for-dev', JSON.stringify(retried));
  assert.equal(seen.plan.filter((t) => t === 'BKT-72').length, 2, 'BKT-72 planned again in the same run');
  assert.ok(seen.build.includes('BKT-72'), 'and built');
  for (const t of ['BKT-73', 'BKT-74']) assert.ok(seen.plan.includes(t), `${t} after it ran too`);
  assert.notEqual(r.runId, undefined);
});

// F272 (58i rehearsal, 2026-12-23): Kai parked SAMPLE-620 with a product question; the decision
// recommended a session retry "because nothing needed a decision", which reruns with the question
// unanswered.
test('F272: a product-question park recommends answering it with your key (mirai unpark), never a retry because nothing needed a decision', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  step(store, 'PMT-31', 'in-progress');
  step(store, 'PMT-31', 'blocked', { park_reason: 'product-question', note: 'Q-1: the team check freezes this route until a review. Is the review done?' });
  const d = parkDecision(store, 'PMT-31');
  assert.equal(d.options[0].choice, 'answer');
  assert.equal(d.options[0].key, true);
  assert.equal(d.options[0].terminal, 'mirai unpark PMT-31');
  assert.equal(d.recommended.choice, 'answer');
  assert.doesNotMatch(d.recommended.why, /nothing needed a decision/);
  assert.ok(d.options.some((o) => o.choice === 'retry' && o.key === false), 'the session retry stays an option');
  const text = parkDecisionText(d);
  assert.match(text, /answer: mirai unpark PMT-31 \(your key\)/);
  assert.match(text, /MIRAI recommends: answer, because /);
  assert.match(text, /Q-1: the team check freezes this route/);
});
