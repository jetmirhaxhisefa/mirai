import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { readPlanDecisions } from '../../src/agent/decisions.js';
import { autoApprovePlan, planApproval, planPath, readPlan, runPlan } from '../../src/agent/plan.js';
import { answersFrom, planCheckEvent, planCheckLines, planCheckOf, QUESTIONS, reachProblems, recheckPlan } from '../../src/agent/plan-check.js';
import { mintLaunchToken } from '../../src/agent/requests.js';
import { REGISTRY_DIR } from '../../src/cli/commands/lint.js';
import { readLoop } from '../../src/loop/guard.js';
import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { loadSigner } from '../../src/sign/signer.js';
import { readTicketStatus } from '../../src/store/tickets.js';
import { approveTicket } from '../helpers/bkt60.js';
import { epicRepo } from '../helpers/epic.js';

// Unit 58j (58j-P4): a fresh agent checks each plan, and a script decides from her answers. No model:
// the launch is a stand-in that answers as Kai or as Vera by its role.

const CONFIG = '\n[[testing.levels]]\nname = "unit"\ncommand = ["run-tests"]\nservice = "app"\n\n[[testing.levels]]\nname = "feature"\ncommand = ["run-tests"]\nservice = "app"\n\n[compose]\nfiles = ["compose.yml"]\nenv_file = ".env.test"\n';
const story = (id, { after = [] } = {}) => `---\nid: ${id}\ntype: story\nepic: BKT-50\nrisk: normal\nafter: [${after.join(', ')}]\ntdd: first\n---\n# ${id}: renaming a team\n\n## Acceptance criteria\n\n- AC-${id}.1: The members stay\n  - Then the page lists them\n  - Evidence: screen\n- AC-${id}.2: The old slug redirects\n  - Then the new page opens\n  - Evidence: endpoint\n`;
const DOCS = {
  'docs/mirai/holidays/epic-holidays.md': '---\nid: BKT-50\ntype: epic\n---\n# Teams\n',
  ...Object.fromEntries(['BKT-51', 'BKT-52', 'BKT-53'].map((k) => [`docs/mirai/holidays/tickets/${k}.md`, story(k)])),
  'routes/web.php': '<?php\n', 'database/seeders/TeamSeeder.php': '<?php\n', 'app/Queries/TeamMembers.php': '<?php\n',
  'tests/Unit/TeamMembersTest.php': '<?php // TeamMembers\n', 'tests/Feature/.gitkeep': '',
};
const PLAN = readFileSync(join(REGISTRY_DIR, 'examples', 'plan.md'), 'utf8').replaceAll('PMT-31', 'BKT-52');
const TICKET = story('BKT-52');
const yes = (o = {}) => ({ answers: Object.keys(QUESTIONS).map((question) => ({ question, answer: 'yes', why: `seen: ${question}`, places: ['routes/web.php:1'], ...(o[question] ?? {}) })) });
const no = (question, why, extra = {}) => yes({ [question]: { answer: 'no', why, places: ['plan.md:40'], ...extra } });

function repo() {
  const f = epicRepo({ docs: DOCS, config: CONFIG });
  const key = createKeyPair(f.env);
  writePublicKeyFile(f.root, key.keyId, key.publicPem);
  f.git('add', '-A');
  f.git('commit', '-qm', 'your key');
  f.git('push', '-q', f.bare, 'main');
  const signer = loadSigner(f.env, f.store);
  for (const k of ['BKT-51', 'BKT-52', 'BKT-53']) approveTicket(f.store, signer, k, `docs/mirai/holidays/tickets/${k}.md`, readFileSync(join(f.root, `docs/mirai/holidays/tickets/${k}.md`)));
  f.make();
  return f;
}
// `checks`: Vera's structured answers, in order (the last one repeats).
async function plan(f, checks, { plans = [PLAN], tokens = true, questions = [] } = {}) {
  const calls = [];
  const launch = async (o) => {
    const mine = calls.filter((c) => c.role === o.role).length;
    calls.push({ role: o.role, agent: o.agent, step: o.step, prompt: o.prompt, inputs: o.inputs, expectBase: o.expectBase, head: f.git('rev-parse', 'HEAD') });
    const structured = o.role === 'planner' ? { plan: plans[Math.min(mine, plans.length - 1)], decisions: [{ choice: 'SECRET REASONING', why: 'mine', reversible: true }], ...(questions[mine] ? { questions: questions[mine] } : {}) } : checks[Math.min(mine, checks.length - 1)];
    return { launchId: `l${calls.length}`, outcome: 'ok', why: null, line: { turns: 1, minutes: 1 }, refundable: false, text: '', structured };
  };
  const r = await runPlan({ cwd: f.root, env: f.env, ticket: 'BKT-52', launchTokens: [mintLaunchToken(), mintLaunchToken()], ...(tokens ? { nextToken: () => mintLaunchToken() } : {}), launchOptions: { claude: '/stand-in', hostOf: () => f.host }, launch });
  return { ...r, calls, roles: calls.map((c) => c.role) };
}
const status = (f) => readTicketStatus(f.store, 'BKT-52').status;

test('58j-P4: her answers are used only when each question is answered once, with places that exist', () => {
  const o = { files: new Set(['routes/web.php']), plan: PLAN, ticketText: TICKET, lines: () => 1 };
  assert.equal(answersFrom(yes(), o).problem, undefined);
  for (const [bad, re] of [
    [null, /no answers/], [{ answers: yes().answers.slice(1) }, /no answer to reach/], [{ answers: [...yes().answers.slice(1), yes().answers[1]] }, /twice/],
    [yes({ reach: { answer: 'probably' } }), /isn't yes, no/], [yes({ reach: { places: [] } }), /names no place/],
    [yes({ reach: { places: ['routes/api.php:3'] } }), /routes\/api\.php:3, which isn't/], [yes({ reach: { places: ['plan.md:9999'] } }), /plan\.md:9999/], [yes({ reach: { places: ['routes/web.php:40'] } }), /routes\/web\.php:40/], [yes({ reach: { places: ['the router'] } }), /the router, which isn't/],
    [yes({ data: { answer: 'cannot-tell', why: 'no seeder found', places: [] } }), /data can't be told: no seeder found/],
  ]) assert.match(answersFrom(bad, o).problem, re);
  // "Doesn't apply" is taken only where a script sees that it doesn't: five of them never pass a plan.
  for (const q of Object.keys(QUESTIONS)) assert.match(answersFrom(yes({ [q]: { answer: 'does-not-apply', places: [] } }), o).problem, new RegExp(`${q} does apply`), q);
  const internal = { ...o, ticketText: TICKET.replace(/Evidence: \w+/g, 'Evidence: test unit:ATest'), plan: PLAN.replace(/## Reach\n[^]*?(?=## Tasks)/, '').replace(/\| change \|/g, '| add |') };
  for (const q of ['reach', 'data', 'tests']) assert.equal(answersFrom(yes({ [q]: { answer: 'does-not-apply', places: [] } }), internal).problem, undefined, q);
  for (const q of ['landed', 'whole']) assert.match(answersFrom(yes({ [q]: { answer: 'does-not-apply', places: [] } }), internal).problem, /does apply/, q);
});

test('58j-T3 (604): a question the planner can settle goes back once, and the plan it returns goes on; a hard one, and one asked again, wait for you', async () => {
  const soft = [{ question: 'Which page size?', why: 'not in the PRD' }];
  const f = repo();
  const r = await plan(f, [yes()], { questions: [soft] });
  assert.deepEqual(r.roles, ['planner', 'planner', 'verifier'], 'asked back before the check');
  assert.match(r.calls[1].prompt, /open-question \(1\):\n- line 1: "Which page size\?": it can be undone, so it is yours to decide/);
  assert.equal(r.gate.waits.some((w) => w.code === 'product-question'), false);
  const again = await plan(repo(), [yes()], { questions: [soft, soft] });
  assert.equal(again.outcome, 'waiting');
  assert.ok(again.gate.waits.some((w) => w.code === 'product-question'));
  const hard = await plan(repo(), [yes()], { questions: [[{ question: 'Delete the old teams?', why: 'w', because: 'rewrites-data' }]] });
  assert.deepEqual(hard.roles, ['planner', 'verifier']);
  assert.ok(hard.gate.waits.some((w) => w.code === 'product-question'));
});

test('58j-P4: the Reach table: a row per criterion a person sees or calls, filled, made by files that are there or that the plan adds', () => {
  const files = new Set(['routes/web.php', 'database/seeders/TeamSeeder.php']);
  const reasons = (text, o = {}) => reachProblems(text, { ticketText: TICKET, files, ...o }).map((p) => p.reason).join('\n');
  assert.equal(reasons(PLAN), '');
  assert.match(reasons(PLAN.replace(/## Reach\n[^]*?(?=## Tasks)/, '')), /has no "Reach" table/);
  assert.match(reasons(PLAN.replace(/^\| AC-BKT-52\.2 \| a bookmark.*\n/m, '')), /AC-BKT-52\.2 has no row in Reach/);
  assert.match(reasons(PLAN.replace('`routes/web.php`, `database', '`routes/teams.php`, `database')), /routes\/teams\.php isn't in the project, and no Code map row adds it/);
  assert.match(reasons(PLAN.replace('the demo manager', 'as needed')), /names nothing/);
  assert.equal(reasons(PLAN.replace(/## Reach\n[^]*?(?=## Tasks)/, ''), { ticketText: TICKET.replace(/Evidence: \w+/g, 'Evidence: test unit:ATest') }), '', 'nothing a person sees: no table');
});

test('58j-P4: a plan the check passes waits as before, with the five answers beside it; Vera reads it on the same code and never sees the planner\'s reasoning', async () => {
  const f = repo();
  const r = await plan(f, [yes()]);
  assert.equal(r.outcome, 'waiting', JSON.stringify(r.problems));
  assert.deepEqual(r.roles, ['planner', 'verifier']);
  const [kai, vera] = r.calls;
  assert.deepEqual([vera.agent, vera.step, vera.head, vera.expectBase], ['mirai-verifier', 'verify', kai.head, kai.expectBase]);
  assert.equal(vera.inputs['plan.md'], readPlan(f.store, 'BKT-52'));
  assert.ok(vera.inputs['ticket.md']);
  assert.doesNotMatch(JSON.stringify(vera.inputs) + vera.prompt, /SECRET REASONING/);
  assert.deepEqual(JSON.parse(vera.inputs['tests-naming.json']), [{ test: 'tests/Unit/TeamMembersTest.php', names: ['TeamMembers'] }]);
  const text = readPlan(f.store, 'BKT-52');
  assert.equal(planCheckOf(f.store, 'BKT-52', text).result, 'pass');
  assert.equal(planCheckLines(f.store, 'BKT-52', text).length, 5);
  assert.equal(planCheckOf(f.store, 'BKT-52', `${text}\nedited\n`), null, 'only for the plan it read');
});

test('58j-P4 (F287): a "no" goes back to the planner once, with the answer; the second one sets the ticket aside, and nobody can have that plan built', async () => {
  const f = repo();
  const r = await plan(f, [no('whole', 'the plan says it does not wire its screen, so AC-BKT-52.1 is not met'), yes()], { plans: [PLAN, PLAN.replace('add `forTeam(id)`', 'add and wire `forTeam(id)`')] });
  assert.equal(r.outcome, 'waiting', r.why);
  assert.deepEqual(r.roles, ['planner', 'verifier', 'planner', 'verifier']);
  assert.match(r.calls[2].prompt, /failed MIRAI's check: a fresh agent read it.*[^]*does not wire its screen/);

  const g = repo();
  const twice = await plan(g, [no('reach', 'nothing links to the page')]);
  assert.equal(twice.outcome, 'bad-plan');
  assert.deepEqual([status(g).state, status(g).park_reason], ['blocked', 'bad-plan']);
  assert.match(status(g).note, /its check by a fresh agent twice/);
  assert.deepEqual(planApproval(g.store, 'BKT-52'), { ok: false, reason: 'the plan failed its check twice, so it is never built' });
});

test('58j-P4: at most three plans of his, whatever fails', async () => {
  const f = repo();
  const bad = PLAN.replace('| none | | |', '| nothing | | |');
  const r = await plan(f, [no('data', 'no team exists')], { plans: [bad, PLAN, bad, PLAN] });
  assert.equal(r.outcome, 'bad-plan');
  assert.deepEqual(r.roles, ['planner', 'planner', 'verifier', 'planner']);
  assert.equal(readLoop(f.store, 'BKT-52').rounds_used, 0, 'a check isn\'t a round');
});

test('58j-P4: a ticket of the epic that hasn\'t landed is waited for, before any build; one that has, or isn\'t there, is the planner\'s to solve', async () => {
  const f = repo();
  const r = await plan(f, [no('landed', 'the slug history comes from 53', { ticket: 'BKT-53' })]);
  assert.deepEqual([r.outcome, r.needs_ticket, status(f).state], ['needs-ticket', 'BKT-53', 'ready-for-dev']);
  assert.deepEqual(r.roles, ['planner', 'verifier']);
  const g = repo();
  g.land('BKT-51', 'app/Slug.php', { trailer: true });
  g.git('push', '-q', g.bare, 'epic/BKT-50');
  for (const [x, ticket] of [[g, 'BKT-51'], [repo(), 'BKT-99']]) {
    const again = await plan(x, [no('landed', 'not there', { ticket }), yes()]);
    assert.equal(again.outcome, 'waiting', again.why);
    assert.equal(again.roles.length, 4);
  }
});

test('58j-P4: no usable answer twice parks bad-verdict; with no check at all a plan is never approved by itself', async () => {
  const f = repo();
  const r = await plan(f, [yes({ reach: { places: ['nowhere.js:1'] } })]);
  assert.equal(r.outcome, 'parked');
  assert.deepEqual(r.roles, ['planner', 'verifier', 'verifier']);
  assert.match(r.calls[2].prompt, /couldn't be used: the answer to reach names nowhere\.js:1/);
  assert.deepEqual([status(f).state, status(f).park_reason], ['blocked', 'bad-verdict']);
  const h = repo();
  assert.equal((await plan(h, [yes({ tests: { answer: 'cannot-tell', places: [] } })])).outcome, 'parked');
  assert.equal((await plan(repo(), [{ answers: [] }])).outcome, 'parked');
  const g = repo();
  const unchecked = await plan(g, [], { tokens: false });
  assert.equal(unchecked.outcome, 'waiting');
  assert.notEqual(autoApprovePlan({ store: g.store, env: g.env, ticket: 'BKT-52' }).ok, true);
});

test('58j-P4: the journal line of a check: what it said, which round, why it was asked', () => {
  const base = { ticket: 'BKT-52', plan: PLAN, commit: 'a'.repeat(40), round: 2 };
  const answers = answersFrom(no('data', 'none'), { files: new Set(['routes/web.php']), plan: PLAN }).answers;
  const { plan_sha256, ...e } = planCheckEvent(base, { kind: 'no', answers });
  assert.match(plan_sha256, /^sha256:/);
  assert.deepEqual(e, { type: 'plan_check', by: 'script', item: 'BKT-52', ticket: 'BKT-52', result: 'no', round: 2, cause: 'plan', commit: 'a'.repeat(40), faults: 1 });
  assert.equal(planCheckEvent({ ...base, cause: 'epic-moved' }, { kind: 'needs', needs: 'BKT-53', answers }).needs, 'BKT-53');
  assert.deepEqual(planCheckEvent(base, { kind: 'unusable', why: 'x' }).faults, 0);
});

test('58j-P3, P4 (F297): an approved plan right before its build: checked again only when a land touched its files, on the code the build starts from', async () => {
  const f = repo();
  await plan(f, [yes()]);
  const text = readFileSync(planPath(f.store, 'BKT-52'), 'utf8');
  const heads = [];
  const again = async (answers) => {
    const start = f.git('rev-parse', 'epic/BKT-50');
    return recheckPlan({ store: f.store, ticket: 'BKT-52', plan: text, start, files: new Set(f.git('ls-tree', '-r', '--name-only', start).split('\n')), given: { inputs: { 'index.json': '{}' }, index: { files: [] } }, risk: 'normal', nextToken: () => mintLaunchToken(),
      run: async () => {
        heads.push(f.git('rev-parse', 'HEAD'));
        return { outcome: 'ok', line: { turns: 1 }, refundable: false, structured: answers };
      } });
  };
  f.land('BKT-51', 'app/Unrelated.php');
  assert.deepEqual(await again(yes()), { kind: 'ok' });
  assert.equal(heads.length, 0, 'nothing of the plan changed: no launch');
  mkdirSync(dirname(join(f.root, 'app/Queries/x')), { recursive: true });
  f.land('BKT-53', 'app/Queries/TeamMembers.php');
  const start = f.git('rev-parse', 'epic/BKT-50');
  const lost = await again(no('landed', 'forSlug is gone'));
  assert.equal(lost.kind, 'replan');
  assert.match(lost.why, /app\/Queries\/TeamMembers\.php changed on the epic branch since it was written, and it no longer holds: forSlug is gone/);
  assert.deepEqual(await again(yes()), { kind: 'ok' });
  assert.deepEqual(heads, [start, start]);
  assert.equal(readPlanDecisions(f.store, 'BKT-52').planned_on, start);
  assert.equal(f.git('symbolic-ref', '--short', 'HEAD'), 'main');
  assert.deepEqual(await again(no('data', 'x')), { kind: 'ok' }, 'checked on this commit already');
});
