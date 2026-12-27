import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { checkE2eResult } from '../../src/agent/e2e.js';
import { proveInternal, settleInternal } from '../../src/agent/qa.js';
import { ticketNext } from '../../src/cli/next.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { collectInbox } from '../../src/inbox/collect.js';
import { parkTicket } from '../../src/loop/park.js';
import { parkStep } from '../../src/run/again.js';
import { exitLine } from '../../src/run/exits.js';
import { newPlanCause } from '../../src/run/new-plan.js';
import { miraiBuild, readOwnCheck, refusalOf } from '../../src/run/own-check.js';
import { parkDecision, parkDecisionText } from '../../src/run/park-decision.js';
import { MAX_SESSION_RETRIES, parkWay, sessionRetry } from '../../src/run/session-retry.js';
import { showData, showText } from '../../src/run/show.js';
import { TICKET } from '../../src/status/machines.js';
import { move } from '../../src/status/move.js';
import { openStore } from '../../src/store/home.js';
import { appendEvent, readJournal } from '../../src/store/journal.js';
import { readTicketStatus, writeTicketStatus } from '../../src/store/tickets.js';
import { approveAll, bkt60, runBkt60, stubSteps } from '../helpers/bkt60.js';
import { approvedTicket, tty } from '../proofs/fixture.js';

// The way out of a park (blocked-states-2026-12-27, proposals 1 to 3): it names the retry that is still free
// and what is missing; the session's retry counts per cause and MIRAI build; and a fixed check of MIRAI's
// own that refuses the same way again is said to be the likely cause, and gets no more retries.

const T = 'PMT-31';
const status = (store, t = T) => readTicketStatus(store, t).status;
const step = (store, to) => {
  const cur = status(store);
  move(TICKET, cur.state, to, { by: 'script', item: T });
  writeTicketStatus(store, { ticket: T, state: to }, { expectSeq: cur.seq });
};
async function inReview() {
  const f = await approvedTicket();
  const store = openStore(f.io);
  step(store, 'in-progress');
  step(store, 'in-review');
  return { f, store };
}
// Parks it again from where a retry left it.
const park = (store, o) => {
  if (status(store).state === 'ready-for-dev') step(store, 'in-progress');
  if (status(store).state === 'in-progress') step(store, 'in-review');
  parkTicket(store, T, { why: 'why', ...o });
};
const retry = (f, store) => sessionRetry(store, T, { env: f.env });
// MIRAI changed: another framework copy on the integration branch.
const changeMirai = (f, name = 'changed.txt') => {
  mkdirSync(join(f.root, '.mirai', 'framework'), { recursive: true });
  writeFileSync(join(f.root, '.mirai', 'framework', name), 'x\n');
  f.git('add', '-Af', '.mirai/framework');
  f.git('commit', '-qm', 'another MIRAI');
};

test('a park names the session\'s retry first while it is free, then its new plan: the stop, show, next, the inbox', async () => {
  const { f, store } = await inReview();
  const shown = () => showText(showData({ cwd: f.root, env: f.env, ticket: T }));
  const inbox = async () => (await collectInbox({ cwd: f.root, env: f.env, redTeam: async () => ({ state: 'green' }) })).needs.find((n) => n.item === T).details.at(-1);
  park(store, { step: 'review', reason: 'bad-verdict' });
  assert.equal(parkWay(store, T).text, `/mirai retry ${T} (no key), or mirai unpark ${T} --retry`);
  assert.match(shown(), /then: \/mirai retry PMT-31 \(no key\), or mirai unpark PMT-31 --retry/);
  assert.equal(ticketNext({ ...f.io, ticket: T }).command, `mirai retry ${T}`);
  assert.match(await inbox(), /^next: \/mirai retry PMT-31/);
  assert.match(exitLine({ kind: 'parked', code: 'bad-verdict', retry: `mirai retry ${T}` }, T), /^yours: \/mirai retry PMT-31 \(no key\), or mirai unpark PMT-31 --retry/);
  retry(f, store);
  park(store, { step: 'review', reason: 'bad-verdict' });
  assert.match(parkWay(store, T).text, /^\/mirai retry PMT-31 --replan "<why>" \(no key\), or mirai unpark PMT-31 --retry$/);
  assert.match(shown(), /then: \/mirai retry PMT-31 --replan/);
  assert.match(ticketNext({ ...f.io, ticket: T }).command, /^mirai retry PMT-31 --replan/);
  assert.match(await inbox(), /^next: \/mirai retry PMT-31 --replan/);
});

test('a retry isn\'t named first where it can\'t help: the missing E2E level, an ADR of yours, an install', async () => {
  const { f, store } = await inReview();
  park(store, { step: 'e2e', reason: 'qa-blocked', cause: 'no-e2e-level' });
  assert.match(parkWay(store, T).text, /^first add the E2E level \(mirai setup verify-app --e2e-paths\); then \/mirai retry/);
  assert.match(ticketNext({ ...f.io, ticket: T }).how, /^first add the E2E level/);
  retry(f, store);
  park(store, { reason: 'adr-conflict' });
  assert.match(parkWay(store, T).text, /^mirai unpark PMT-31 --retry/);
  retry(f, store);
  park(store, { reason: 'deps-review' });
  assert.match(parkWay(store, T).text, /^mirai unpark PMT-31 --accept-deps/);
  assert.throws(() => retry(f, store), (e) => e.code === 'needs-key', 'reserved for you, as before');
});

test('the session\'s retry counts per cause and per MIRAI build, at most 3 between two signed moves of yours', async () => {
  const { f, store } = await inReview();
  const refused = (code, re) => assert.throws(() => retry(f, store), (e) => e.code === code && re.test(e.message));
  park(store, { step: 'qa', reason: 'bad-verdict', cause: 'a' });
  retry(f, store);
  const line = () => readJournal(store).events.filter((e) => e.type === 'session_retried').at(-1);
  assert.equal(line().cause, 'qa:bad-verdict:a');
  assert.equal(line().framework, miraiBuild(store));
  park(store, { step: 'qa', reason: 'bad-verdict', cause: 'a' });
  refused('session-retry-used', /the second retry of this park needs your key/);
  // Another MIRAI since: one more.
  changeMirai(f);
  retry(f, store);
  park(store, { step: 'qa', reason: 'bad-verdict', cause: 'a' });
  refused('session-retry-used', /the second retry/);
  assert.equal((await tty(['unpark', T, '--retry'], f.io, ['go on', T])).code, EXIT.OK);
  // Your signed move starts it again. Another code or another step is another cause; the fourth is yours.
  const causes = [{ step: 'qa', cause: 'a' }, { step: 'qa', cause: 'b' }, { step: 'e2e', cause: 'b' }];
  assert.equal(causes.length, MAX_SESSION_RETRIES);
  for (const c of causes) {
    park(store, { reason: 'bad-verdict', ...c });
    retry(f, store);
  }
  park(store, { reason: 'bad-verdict', step: 'review', cause: 'new' });
  refused('session-retry-used', /its 3 retries with no key are used/);
  changeMirai(f, 'again.txt');
  refused('session-retry-used', /its 3 retries/);
});

test('an older store: a park and a retry line with no cause still work, and the line counts to the most', async () => {
  const { f, store } = await inReview();
  const line = () => appendEvent(store, { type: 'session_retried', by: 'script', ticket: T, park_seq: 1, move_seq: 2, park_reason: 'bad-verdict' });
  line();
  writeTicketStatus(store, { ticket: T, state: 'blocked', park_reason: 'bad-verdict', note: 'an older park' });
  assert.ok(retry(f, store).to, 'another MIRAI wrote that line: one more');
  step(store, 'in-progress');
  writeTicketStatus(store, { ticket: T, state: 'blocked', park_reason: 'bad-verdict', note: 'an older park' });
  assert.throws(() => retry(f, store), (e) => e.code === 'session-retry-used');
  line();
  assert.match(parkWay(store, T).no.why, /its 3 retries/);
});

// F349 (SAMPLE-638): MIRAI cut the plan's `task-<id>` at `<` and asked for data-testid="task-", which no
// test can use. The real check, the real park and the real queue; the step around them is a stand-in.
test('F349, end to end: the same refusal on MIRAI\'s second try parks it as likely MIRAI\'s own check; no retry until MIRAI changes; the rest of the epic goes on', { timeout: 300_000 }, async () => {
  const f = await bkt60({ keys: ['BKT-61', 'BKT-72', 'BKT-73', 'BKT-76'] });
  const seen = { plan: [], build: [] };
  const base = stubSteps(f, seen);
  let tries = 0;
  const runBuild = async (o) => {
    if (o.ticket !== 'BKT-72') return base.runBuild(o);
    tries += 1;
    const file = 'e2e/tests/tasks.spec.ts';
    const name = 'J-1, AC-BKT-72.1: a task is ticked';
    const c = checkE2eResult({ result: 'written', summary: 's', files: [file], tests: [{ file, name, run: `t-${tries}` }] }, { e2ePaths: ['e2e/tests/**'], level: 'e2e', acs: ['AC-BKT-72.1'], journeys: ['J-1'], runs: [{ id: `t-${tries}`, name: 'e2e', cases: [{ file, name, outcome: 'pass' }] }], changed: [file], testids: ['task-'], contents: { [file]: "page.getByTestId('task-7')" } });
    assert.equal(c.ok, false);
    const refusal = refusalOf(c.problems, `the e2e level, launch ${tries}`);
    return parkStep({ store: openStore(f.io), ticket: o.ticket, step: 'build', inRun: true, again: 'bad-verdict', reason: 'bad-verdict', why: c.problems[0].reason, cause: refusal.rule, refusal });
  };
  const { r } = await runBkt60(f, { you: approveAll, extra: { steps: { ...base, runBuild } } });
  const s = status(f.store, 'BKT-72');
  assert.equal(tries, 2, 'MIRAI\'s one more try, and no other');
  assert.deepEqual([s.state, s.own_check, s.cause], ['blocked', true, 'build:bad-verdict:testid-unused']);
  assert.match(s.note, /^Likely MIRAI's own check, not the work: .*The rule: testid-unused\. It refused: .*data-testid="task-".*What ran: the e2e level, launch 2/);
  const kept = readOwnCheck(f.store, 'BKT-72');
  assert.deepEqual([kept.rule, kept.times, kept.framework], ['testid-unused', 2, miraiBuild(f.store)]);
  assert.match(kept.input, /data-testid="task-"/);
  // The rest went on; its own work, and the ticket after it, did not pass.
  const merged = readJournal(f.store).events.filter((e) => e.type === 'mr_merged').map((e) => e.ticket);
  assert.deepEqual(merged, ['BKT-61', 'BKT-76'], JSON.stringify(r.stop ?? null));
  // "Likely" can be wrong: the session has its one retry. The same again: none until MIRAI changes.
  const again = status(f.store, 'BKT-72');
  assert.equal(sessionRetry(f.store, 'BKT-72', { env: f.env }).ticket, 'BKT-72');
  parkStep({ store: f.store, ticket: 'BKT-72', step: 'build', inRun: true, reason: again.park_reason, why: 'w', cause: 'testid-unused', refusal: { rule: kept.rule, input: kept.input, ran: kept.ran } });
  assert.equal(status(f.store, 'BKT-72').cause, again.cause);
  assert.throws(() => sessionRetry(f.store, 'BKT-72', { env: f.env }), (e) => e.code === 'own-check');
  const d = parkDecision(f.store, 'BKT-72');
  assert.equal(d.recommended.choice, 're-plan', 'other work may pass the check');
  assert.match(parkDecisionText(d), /Likely MIRAI's own check[^]*retry: mirai unpark BKT-72 --retry \(your key\)/);
  changeMirai(f);
  assert.equal(sessionRetry(f.store, 'BKT-72', { env: f.env }).ticket, 'BKT-72');
});

// F348 (SAMPLE-637): the named test exists, and MIRAI's search doesn't find it by that spelling.
test('F348: a named test MIRAI can\'t find: the first park names it before the retry; the same again is likely MIRAI\'s own check, and your signature starts it again', async () => {
  const { f, store } = await inReview();
  const evidence = { [`AC-${T}.1`]: { kind: 'test', name: 'backend/tests/Feature/TaskSummaryTest.php' } };
  const qa = async () => {
    const results = await proveInternal({ cwd: f.root, env: f.env, evidence, levels: [{ name: 'unit' }], testRun: async () => ({ outcome: 'pass', id: 't-1' }), find: () => [] });
    const verdict = settleInternal({ verdict: 'pass', acs: [{ ac: `AC-${T}.1`, result: 'pass', evidence: [] }], issues: [] }, evidence, results);
    mkdirSync(join(store.dir, 'qa', T), { recursive: true });
    writeFileSync(join(store.dir, 'qa', T, 'r1.json'), JSON.stringify({ n: 1, ticket: T, verdict }));
    const unfound = Object.values(results).flat().filter((x) => x.rule);
    assert.equal(unfound.length, 1);
    return parkStep({ store, ticket: T, step: 'qa', inRun: true, reason: 'qa-blocked', why: 'w', cause: 'needs-command', refusal: refusalOf(unfound.map((x) => ({ code: x.rule, reason: `${x.test} (${x.why})` })), 'the search') });
  };
  await qa();
  assert.match(parkWay(store, T).text, /^first settle what QA couldn't run \(AC-PMT-31\.1: the named test backend\/tests\/Feature\/TaskSummaryTest\.php didn't run.*; then \/mirai retry PMT-31/);
  assert.match(parkDecision(store, T).recommended.choice, /^first settle what QA couldn't run/);
  retry(f, store);
  const again = await qa();
  assert.match(again.why, /^likely MIRAI's own check \(named-test\)/);
  assert.equal(status(store).own_check, true);
  assert.throws(() => retry(f, store), (e) => e.code === 'own-check');
  assert.equal(parkDecision(store, T).recommended.choice, 'leave it parked', 'the name is the ticket\'s, so another plan has it too');
  assert.equal(newPlanCause(store, T, { kind: 'parked', step: 'qa' }), null);
  assert.equal((await tty(['unpark', T, '--retry'], f.io, ['the name is right', T])).code, EXIT.OK);
  await qa();
  assert.equal(status(store).own_check, undefined, 'counted from your signature');
});

test('a refusal with other words, or an agent\'s missing result, is never called MIRAI\'s own check', async () => {
  const { f, store } = await inReview();
  const end = (problems) => parkStep({ store, ticket: T, step: 'qa', inRun: false, reason: 'bad-verdict', why: 'w', refusal: refusalOf(problems, 'launch 1') });
  end([{ code: 'enum', path: '/result', reason: 'one' }]);
  retry(f, store);
  end([{ code: 'enum', path: '/result', reason: 'two' }]);
  assert.equal(status(store).own_check, undefined);
  assert.equal(refusalOf([{ code: 'no-verdict', reason: 'x' }], 'r'), null);
  assert.equal(refusalOf([{ code: 'plan-check', reason: 'x' }], 'r'), null);
  assert.equal(refusalOf([], 'r'), null);
});

test('the same refusal on changed work says so, and a new plan is still tried', async () => {
  const { f, store } = await inReview();
  const { readBuild } = await import('../../src/store/attempt.js');
  const { keepBuild } = await import('../../src/agent/build.js');
  const refusal = refusalOf([{ code: 'trace-test', reason: 'AC-1: no test' }], 'the trace');
  const end = () => parkStep({ store, ticket: T, step: 'trace', inRun: true, reason: 'cap', why: 'w', refusal });
  end();
  retry(f, store);
  keepBuild(store, T, { ...readBuild(store, T), head: 'f'.repeat(40) });
  end();
  assert.match(status(store).note, /^Likely MIRAI's own check \(or the same gap in the work again/);
  assert.equal(newPlanCause(store, T, { kind: 'parked', step: 'trace' }), 'rounds-used');
});
