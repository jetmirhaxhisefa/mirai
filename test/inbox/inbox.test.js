import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

import { main } from '../../src/cli/main.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { createPrompter } from '../../src/cli/tty.js';
import { collectInbox } from '../../src/inbox/collect.js';
import { listText } from '../../src/cli/commands/inbox.js';
import { mintLaunchToken } from '../../src/agent/requests.js';
import { planApproval, runPlan } from '../../src/agent/plan.js';
import { branchKeys } from '../../src/sign/keys.js';
import { openStore } from '../../src/store/home.js';
import { readJournal } from '../../src/store/journal.js';
import { PLAN_TEXT, approvedTicket, claudeWith, watch } from '../proofs/fixture.js';
import { needsTest } from '../helpers/needs.js';

// Unit 46, T7: the inbox.

// These run a plan step (an agent launch): its scratch folder is macOS's /private/tmp.
const launchTest = needsTest('macos', 'an agent launch: its scratch folder is macOS\'s /private/tmp (src/launch/strict.js; P01)');

const green = async () => ({ state: 'green' });
async function run(argv, io, answers = [], { terminal = true, redTeamStatus = green } = {}) {
  let out = '';
  let err = '';
  const stdin = Readable.from([`${answers.join('\n')}\n`]);
  stdin.isTTY = terminal;
  const code = await main(argv, { stdin, stdout: { isTTY: terminal, write: (s) => (out += s) }, stderr: { write: (s) => (err += s) }, env: io.env, cwd: io.cwd, redTeamStatus });
  return { code, out, err };
}

async function planWaiting() {
  const f = await approvedTicket();
  const p = await runPlan({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchTokens: [mintLaunchToken(), mintLaunchToken()], launchOptions: watch(claudeWith([{ plan: PLAN_TEXT }])) });
  assert.equal(p.outcome, 'waiting', JSON.stringify(p.problems));
  return f;
}

launchTest('46 T7: the inbox collects a plan at the gate and a red team that isn\'t green, each with its command; nothing is written', async () => {
  const f = await planWaiting();
  const box = await collectInbox({ cwd: f.root, env: f.env, redTeam: async () => ({ state: 'stale', why: 'Docker changed' }) });
  assert.deepEqual(box.needs.map((n) => [n.kind, n.item, n.argv.join(' ')]), [['plan', 'PMT-31', 'approve PMT-31 --plan'], ['redteam', 'red team', 'redteam status']]);
  const text = listText(box);
  assert.match(text, /needs a decision \(2\):/);
  assert.match(text, /mirai approve PMT-31 --plan/);
  assert.match(text, /stale: Docker changed/);
  const before = readJournal(openStore(f.io)).events.length;
  const r = await run(['inbox', '--json'], f.io, [], { terminal: false });
  assert.equal(r.code, EXIT.OK, r.err);
  assert.deepEqual(JSON.parse(r.out).needs.map((n) => n.command), ['mirai approve PMT-31 --plan']);
  assert.equal(readJournal(openStore(f.io)).events.length, before);
});

launchTest('46 T7: in a terminal, the ready plans are approved together (one typed count, one signature per plan, the batch line); the walk-through stops on q', async () => {
  const f = await planWaiting();
  const r = await run(['inbox'], f.io, ['y', '1']);
  assert.equal(r.code, EXIT.OK, r.err + r.out);
  assert.match(r.out, /plans ready to approve together \(1\)/);
  assert.match(r.out, /approved: PMT-31's plan \(signed with /);
  const store = openStore(f.io);
  assert.equal(planApproval(store, 'PMT-31', branchKeys(store.checkout, store.branch, store.gitEnv)).ok, true);
  const events = readJournal(store).events;
  const batch = events.filter((e) => e.type === 'inbox_batch');
  assert.equal(batch.length, 1);
  assert.deepEqual(batch[0].plans, ['PMT-31']);
  assert.equal(events.filter((e) => e.type === 'approval' && e.kind === 'plan' && e.item === 'PMT-31').length, 1);
});

launchTest('46 T7: a wrong count cancels the batch and writes nothing; "n" leaves the plan for the walk-through, which opens it in place', async () => {
  const f = await planWaiting();
  const bad = await run(['inbox'], f.io, ['y', '2']);
  assert.notEqual(bad.code, EXIT.OK);
  assert.match(bad.err, /not confirmed/);
  const store = openStore(f.io);
  const keys = () => branchKeys(store.checkout, store.branch, store.gitEnv);
  assert.equal(planApproval(store, 'PMT-31', keys()).ok, false);
  // n: no batch; the walk-through opens `mirai approve PMT-31 --plan`, with the answers going to it.
  const r = await run(['inbox'], f.io, ['n', '', 'a', 'PMT-31']);
  assert.equal(r.code, EXIT.OK, r.err + r.out);
  assert.match(r.out, /\[1\/1\] plan PMT-31/);
  assert.match(r.out, /approved: PMT-31's plan/);
  assert.equal(planApproval(store, 'PMT-31', keys()).ok, true);
  assert.equal(readJournal(store).events.filter((e) => e.type === 'inbox_batch').length, 0);
});

launchTest('46 T7: "l" leaves an item for later and the inbox says what is left; nothing waiting says so', async () => {
  const f = await planWaiting();
  const r = await run(['inbox'], f.io, ['n', 'l']);
  assert.equal(r.code, EXIT.NEEDS_HUMAN);
  assert.match(r.out, /1 item left: mirai inbox shows it again/);
  const fresh = await approvedTicket();
  const none = await run(['inbox'], fresh.io, []);
  assert.equal(none.code, EXIT.OK, none.err);
  assert.match(none.out, /nothing: you are up to date/);
});

test('46 T7: a command opened by the inbox shares its prompter (its close is the inbox\'s)', async () => {
  const stdin = Readable.from(['one\ntwo\n']);
  const io = { stdin, stdout: { write() {} } };
  const outer = createPrompter(io);
  const inner = createPrompter({ ...io, prompter: outer });
  assert.equal(await outer.ask('1? '), 'one');
  inner.close();
  assert.equal(await inner.ask('2? '), 'two');
  outer.close();
});

launchTest('46 T7: a parked ticket is listed with its reason and note, opening mirai unpark; its plan isn\'t listed', async () => {
  const f = await planWaiting();
  const { parkTicket } = await import('../../src/loop/park.js');
  parkTicket(openStore(f.io), 'PMT-31', { reason: 'cap', why: 'its 2 rounds are used', evidence: [] });
  const box = await collectInbox({ cwd: f.root, env: f.env, redTeam: green });
  assert.deepEqual(box.needs.map((n) => [n.kind, n.item, n.argv.join(' ')]), [['park', 'PMT-31', 'unpark PMT-31']]);
  assert.match(box.needs[0].text, /^parked \(cap\): /);
});

launchTest('46 T8: mirai status says how many tickets need you and points to the inbox', async () => {
  const f = await planWaiting();
  const r = await run(['status'], f.io, [], { terminal: false });
  assert.match(r.out, /inbox: 1 ticket needs you \(mirai inbox goes through them\)/);
});
