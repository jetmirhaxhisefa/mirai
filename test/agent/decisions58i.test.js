import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { ALWAYS_WAIT_RULES, alwaysWait } from '../../src/agent/always-wait.js';
import { handoverFrom, HANDOVER_SCHEMA } from '../../src/agent/build.js';
import { decisionLines, parkForQuestions, questionsFrom, recordDecisions, softQuestion } from '../../src/agent/decisions.js';
import { gateFor, PLAN_SCHEMA, planFrom, planPrompt } from '../../src/agent/plan.js';
import { epicPacketText } from '../../src/epic/merge.js';
import { STEPS } from '../../src/run/drive.js';
import { driveQueue } from '../../src/run/queue.js';
import { TICKET } from '../../src/status/machines.js';
import { move } from '../../src/status/move.js';
import { openStore } from '../../src/store/home.js';
import { readJournal } from '../../src/store/journal.js';
import { readRunLog } from '../../src/store/run-log.js';
import { readTicketStatus, writeTicketStatus } from '../../src/store/tickets.js';
import { approvedTicket, PLAN_TEXT } from '../proofs/fixture.js';

// Unit 58i (58i-7, decision style A): the agents decide the small things and ask you the product
// ones. Hand-overs carry `decisions` (kind 2) and `questions` (kind 3); a question parks the ticket
// (`product-question`); the always-wait list gains sensitive paths, `checkpoint: plan` and an open
// product question (rules 1 → 2); kind 4 parks the ticket in a run; decisions are listed at
// `mirai review-mr <EPIC>` and in the epic MR.

const inProgress = (store, ticket) => {
  const cur = readTicketStatus(store, ticket).status;
  move(TICKET, cur.state, 'in-progress', { by: 'script', item: ticket });
  writeTicketStatus(store, { ticket, state: 'in-progress' }, { expectSeq: cur.seq });
};

test('58i-7: a stubbed build hand-over with a question parks the ticket with that question (product-question, a decision_question line)', async () => {
  assert.ok(HANDOVER_SCHEMA.properties.questions && HANDOVER_SCHEMA.properties.decisions, 'the hand-over schema takes both');
  assert.ok(HANDOVER_SCHEMA.properties.blocked_kind.enum.includes('product-question'));
  const h = handoverFrom({ status: 'blocked', summary: 'stopped', blocked_reason: 'a product question', blocked_kind: 'product-question', questions: [{ question: 'Should a viewer see archived projects?', why: 'the PRD names viewers but not archives', decision_type: 'scope', because: 'rewrites-data' }] });
  assert.deepEqual(h.questions, [{ question: 'Should a viewer see archived projects?', why: 'the PRD names viewers but not archives', decision_type: 'scope', because: 'rewrites-data' }]);
  const many = handoverFrom({ status: 'done', summary: 'x', decisions: Array.from({ length: 30 }, (_, i) => ({ choice: `c${i}`, why: 'w', reversible: true })) });
  assert.equal(many.decisions.length, 20, 'at most 20');
  const f = await approvedTicket();
  const store = openStore(f.io);
  inProgress(store, 'PMT-31');
  const words = parkForQuestions(store, 'PMT-31', h.questions, { path: 'docs/mirai/tickets/PMT-31.md' });
  const st = readTicketStatus(store, 'PMT-31').status;
  assert.deepEqual([st.state, st.park_reason], ['blocked', 'product-question']);
  assert.match(st.note, /Should a viewer see archived projects\?/);
  assert.match(words, /^parked: product-question \(1 question/);
  const q = readJournal(store).events.filter((e) => e.type === 'decision_question' && e.item === 'PMT-31');
  assert.deepEqual(q.map((e) => [e.question_id, e.decision_type, e.source]), [['Q-1', 'scope', 'mirai']]);
});

test('58i-7: the plan\'s structured output takes decisions and questions beside the plan', () => {
  assert.ok(PLAN_SCHEMA.properties.decisions && PLAN_SCHEMA.properties.questions);
  const got = planFrom({ structured: { plan: PLAN_TEXT, decisions: [{ choice: 'a Map for the cache', why: 'keys are strings', reversible: true }], questions: [{ question: 'Who may export?', why: 'not in the PRD' }] } });
  assert.equal(got.problem, undefined);
  assert.deepEqual(got.decisions, [{ choice: 'a Map for the cache', why: 'keys are strings', reversible: true }]);
  assert.deepEqual(got.questions, [{ question: 'Who may export?', why: 'not in the PRD', decision_type: 'other' }]);
});

test('58i-7: one with decisions lists them at review-mr (the epic packet) and in the epic MR', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  mkdirSync(join(store.dir, 'tickets', 'PMT-31'), { recursive: true });
  writeFileSync(join(store.dir, 'tickets', 'PMT-31', 'build.json'), JSON.stringify({ outcome: 'handed-over', decisions: [{ choice: 'paginate by 50', why: 'the list endpoint\'s default', reversible: true }, { choice: 'drop the old column', why: 'unused', reversible: false }] }));
  const lines = decisionLines(store, ['PMT-31']);
  assert.deepEqual(lines, ['PMT-31 (build): paginate by 50; why: the list endpoint\'s default', 'PMT-31 (build): drop the old column; why: unused (hard to undo)']);
  const text = epicPacketText({ epic: 'PMT-E1', host: null, mr: null, branch: 'epic/PMT-E1', trust: { branch: 'main' }, chain: { ok: true, checked: 1 }, rows: [], unreviewed: [], problems: [], decisions: lines });
  assert.match(text, /^decisions the agents made \(2\):\n {2}PMT-31 \(build\): paginate by 50/m);
});

test('58i-7: a plan touching a migration waits under autonomy; checkpoint: plan and an open product question wait too; the rules are version 3', () => {
  assert.equal(ALWAYS_WAIT_RULES, 4);
  const migration = PLAN_TEXT.replace('| `app/Actions/RenameTeam.php` |', '| `database/migrations/2026_12_22_add_roles.php` |');
  assert.notEqual(migration, PLAN_TEXT, 'the fixture plan has a Code map row to rewrite');
  const codes = alwaysWait(migration).map((w) => w.code);
  assert.ok(codes.includes('sensitive-path'), codes.join(', '));
  const g = gateFor({ preset: 'autonomous', text: migration });
  assert.equal(g.gate, 'human');
  assert.ok(g.waits.some((w) => w.code === 'sensitive-path'));
  assert.ok(alwaysWait(PLAN_TEXT, { checkpoint: 'plan' }).some((w) => w.code === 'checkpoint'));
  assert.ok(alwaysWait(PLAN_TEXT, { questions: 2 }).some((w) => w.code === 'product-question' && /an open product question/.test(w.why)));
  assert.ok(!alwaysWait(PLAN_TEXT).some((w) => ['sensitive-path', 'checkpoint', 'product-question'].includes(w.code)), 'the plain plan has none of them');
});

test('58j-T2 (F299): a plan with a protected path, new dependencies or install scripts waits at its gate in a run, with no park on top: one approval clears it', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  const steps = { ...STEPS, probeUsage: null, writeRunReport: null, runPlan: async ({ ticket }) => {
    inProgress(store, ticket);
    return { outcome: 'waiting', path: null, gate: { gate: 'human', why: ['it declares new dependencies (left-pad)'], waits: [{ code: 'dependency', why: 'it declares new dependencies (left-pad)' }] } };
  } };
  let clock = Date.parse('2026-12-22T10:00:00Z');
  const next = ({ exclude }) => (exclude.has('PMT-31') || readTicketStatus(store, 'PMT-31').status.state !== 'ready-for-dev' ? null : { ticket: 'PMT-31', why: 'named' });
  const r = await driveQueue({ cwd: f.root, env: f.env, next, queue: { names: ['PMT-31'] }, steps, preflight: null, usage: () => ({ go: true }), power: () => ({ source: 'ac', percent: 100 }), wake: () => null, recheck: async () => ({ ok: true }), caffeinate: () => ({ stop: () => {} }), now: () => new Date(clock), sleep: async (ms) => { clock += ms; } });
  const st = readTicketStatus(store, 'PMT-31').status;
  assert.deepEqual([st.state, st.park_reason], ['in-progress', undefined]);
  assert.deepEqual(readRunLog(store, r.runId).lines.filter((l) => l.event === 'queue_park'), []);
  assert.deepEqual(r.waits.map((w) => [w.ticket, w.kind, w.reasons]), [['PMT-31', 'gate-plan', ['dependency']]]);
  assert.equal(r.stopReason, 'nothing-ready');
});

// Unit 58j (T3): 604's planner asked what the PRD answers, and the ticket waited for you.
test('58j-T3: only a choice that can\'t be undone, or a contradiction whose two quotes are there, is a question', () => {
  const documents = { 'prd.md': 'Members see their own team.\nA **viewer** may not export.', 'hld.md': 'Every viewer may export\n  the report.', 'plan.md': 'a viewer may not export' };
  const why = (q) => softQuestion(questionsFrom([{ question: 'May a viewer export?', why: 'w', ...q }])[0], documents);
  assert.match(why({}), /can be undone/);
  assert.match(why({ because: 'taste' }), /can be undone/);
  for (const because of ['rewrites-data', 'outside-app', 'money-legal']) assert.equal(why({ because }), null, because);
  const prd = { file: 'prd.md', text: 'a viewer may not export' };
  assert.equal(why({ because: 'contradiction', quotes: [prd, { file: 'hld.md', text: 'every viewer may export the report' }] }), null, 'spaces, case and markup don\'t matter');
  assert.match(why({ because: 'contradiction', quotes: [prd] }), /a quote from each of two documents/);
  assert.match(why({ because: 'contradiction', quotes: [prd, prd] }), /a quote from each of two documents/);
  assert.match(why({ because: 'contradiction', quotes: [prd, { file: 'hld.md', text: 'no viewer may ever export' }] }), /the quote from hld\.md isn't in it/);
  assert.match(why({ because: 'contradiction', quotes: [prd, { file: 'plan.md', text: 'a viewer may not export' }] }), /the quote from plan\.md isn't in it/, 'the plan isn\'t an approved document');
  assert.match(why({ because: 'contradiction', quotes: [prd, { file: 'hld.md', text: 'viewer' }] }), /isn't in it/, 'a word proves nothing');
});

test('58j-T3: a choice the agent made is a decision_question line with its choice, once per ticket; the list names the document that should have said it', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  const mine = { choice: 'only managers see the export', why: 'the narrower choice', reversible: true, document: 'prd.md, "Who may do what"' };
  recordDecisions(store, 'PMT-31', [mine], { path: 'docs/mirai/tickets/PMT-31.md' });
  recordDecisions(store, 'PMT-31', [mine, { choice: 'paginate by 50', why: 'w', reversible: true }]);
  assert.deepEqual(readJournal(store).events.filter((e) => e.type === 'decision_question').map((e) => [e.question_id, e.choice]), [['Q-1', mine.choice], ['Q-2', 'paginate by 50']]);
  mkdirSync(join(store.dir, 'tickets', 'PMT-31'), { recursive: true });
  writeFileSync(join(store.dir, 'tickets', 'PMT-31', 'build.json'), JSON.stringify({ outcome: 'handed-over', decisions: [mine] }));
  assert.deepEqual(decisionLines(store, ['PMT-31']), ['PMT-31 (build): only managers see the export; why: the narrower choice; should have been in: prd.md, "Who may do what"']);
});

// The pilot's plans dropped what was typed during a save, and a failure after leaving the form went untold.
test('keep-text: where no document answers, the developer and the plan prompt keep what a person typed and tell a failure where they are', () => {
  const agent = readFileSync(new URL('../../registry/agents/mirai-developer.md', import.meta.url), 'utf8');
  const prompt = planPrompt({ ticket: 'PMT-31', fields: { ticket: 'PMT-31', acs: [], risk: 'normal', tdd: 'auto', tests: 'required', round: 1 } });
  for (const text of [agent, prompt].map((t) => t.replace(/\s+/g, ' '))) {
    assert.match(text, /keep what a person typed \(never a password or other secret\), and tell a failure where the person then is, also after they left the form/i);
    assert.match(text, /this adds no screen, setting or package/);
    assert.match(text, /who may see or do something/);
  }
});
