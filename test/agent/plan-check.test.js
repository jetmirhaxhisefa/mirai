import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { readPlanDecisions } from '../../src/agent/decisions.js';
import { autoApprovePlan, planApproval, planPath, readPlan, runPlan } from '../../src/agent/plan.js';
import { PLAN_QUESTION, QA_DATA_LINE, planCheckEvent, planCheckLines, planCheckOf, recheckPlan, verdictOf } from '../../src/agent/plan-check.js';
import { mintLaunchToken } from '../../src/agent/requests.js';
import { REGISTRY_DIR } from '../../src/cli/commands/lint.js';
import { readLoop } from '../../src/loop/guard.js';
import { replanTicket } from '../../src/run/set-aside.js';
import { branchKeys, createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { contentHash } from '../../src/sign/sign.js';
import { loadSigner } from '../../src/sign/signer.js';
import { writeToken } from '../../src/sign/token.js';
import { appendEvent } from '../../src/store/journal.js';
import { readTicketStatus } from '../../src/store/tickets.js';
import { approveTicket } from '../helpers/bkt60.js';
import { epicRepo } from '../helpers/epic.js';
import { needsTest } from '../helpers/needs.js';
import { openedAll, readingClaude } from '../helpers/plain-reader.js';

// Unit 58j (58j-P4): a fresh agent reads each plan and says build it or don't. No model: the launch is a
// stand-in that answers as Kai or as the reader by its role.

const launchTest = needsTest('macos', 'an agent launch: its scratch folder is macOS\'s /private/tmp (src/launch/strict.js; P01)');
const CONFIG = '\n[[testing.levels]]\nname = "unit"\ncommand = ["run-tests"]\nservice = "app"\n\n[[testing.levels]]\nname = "feature"\ncommand = ["run-tests"]\nservice = "app"\n\n[compose]\nfiles = ["compose.yml"]\nenv_file = ".env.test"\n';
const story = (id, { after = [] } = {}) => `---\nid: ${id}\ntype: story\nepic: BKT-50\nrisk: normal\nafter: [${after.join(', ')}]\ntdd: first\n---\n# ${id}: renaming a team\n\n## Acceptance criteria\n\n- AC-${id}.1: The members stay\n  - Then the page lists them\n  - Evidence: screen\n- AC-${id}.2: The old slug redirects\n  - Then the new page opens\n  - Evidence: endpoint\n`;
const DOCS = {
  'docs/mirai/holidays/epic-holidays.md': '---\nid: BKT-50\ntype: epic\n---\n# Teams\n',
  ...Object.fromEntries(['BKT-51', 'BKT-52', 'BKT-53'].map((k) => [`docs/mirai/holidays/tickets/${k}.md`, story(k)])),
  'routes/web.php': '<?php\n', 'database/seeders/TeamSeeder.php': '<?php\n', 'app/Queries/TeamMembers.php': '<?php\n',
  'tests/Unit/TeamMembersTest.php': '<?php // TeamMembers\n', 'tests/Feature/.gitkeep': '',
};
const PLAN = readFileSync(join(REGISTRY_DIR, 'examples', 'plan.md'), 'utf8').replaceAll('PMT-31', 'BKT-52');
// Answers as real agents write them.
const build = { verdict: 'Build. I read the ticket, the plan and the query class; it does not break the team list.', faults: [] };
const fault = (o = {}) => ({ where: 'Code map and Tasks', problem: 'Nothing adds the new page to the router.', consequence: 'Nobody can open it.', evidence: 'routes/web.php has no entry for it', ...o });
const dont = (o = {}) => ({ verdict: "Don't build. The plan is close, and its tests are right, but as written the page can't be opened by anybody, and I would not find that out before QA.", faults: [fault(o)] });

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
async function plan(f, checks, { plans = [PLAN], tokens = true, skip = null, questions = [] } = {}) {
  const calls = [];
  const launch = async (o) => {
    const mine = calls.filter((c) => c.role === o.role).length;
    calls.push({ role: o.role, agent: o.agent, step: o.step, prompt: o.prompt, inputs: o.inputs, still: o.still, head: f.git('rev-parse', 'HEAD') });
    const mineIsPlan = o.role === 'planner';
    const structured = mineIsPlan ? { plan: plans[Math.min(mine, plans.length - 1)], decisions: [{ choice: 'SECRET REASONING', why: 'mine', reversible: true }], ...(questions[mine] ? { questions: questions[mine] } : {}) } : checks[Math.min(mine, checks.length - 1)];
    return { launchId: `l${calls.length}`, outcome: 'ok', why: null, line: { turns: 1, minutes: 1 }, refundable: false, text: '', structured, opened: mineIsPlan ? [] : openedAll(o, f.root, 'app/Queries/TeamMembers.php').filter((p) => !skip || calls.length > skip.until || !p.endsWith(skip.file)) };
  };
  const r = await runPlan({ cwd: f.root, env: f.env, ticket: 'BKT-52', launchTokens: [mintLaunchToken(), mintLaunchToken()], ...(tokens ? { nextToken: () => mintLaunchToken() } : {}), launchOptions: { claude: '/stand-in', hostOf: () => f.host }, launch });
  return { ...r, calls, roles: calls.map((c) => c.role) };
}
const status = (f) => readTicketStatus(f.store, 'BKT-52').status;

test('58j-P4: a verdict however it is written; only no verdict, or one its faults contradict, is unusable; evidence is never a reason to refuse', () => {
  for (const v of ['build', 'Build it.', '**BUILD**', 'Build. The plan is right and complete, and it does not break the sign-in; I would not change its order.', 'Good enough to build: nothing that works today breaks, no test is lost.']) assert.deepEqual(verdictOf({ verdict: v, faults: [] }), { build: true, faults: [] }, v);
  for (const v of ["don't build", 'Don’t build', 'do not build', 'dont_build', "DON'T BUILD (yet)", 'Don\'t build — the plan would build the list, but nobody can open it.', 'The plan isn\'t good enough to build as it is.', 'I would not build this.']) assert.equal(verdictOf({ verdict: v, faults: [fault()] }).build, false, v);
  assert.deepEqual(verdictOf({ verdict: "don't build", faults: [{ problem: 'It breaks the login test.' }] }).faults, [{ problem: 'It breaks the login test.' }], 'no place, no evidence: still a fault');
  for (const [a, re] of [[null, /no verdict/], [{}, /no verdict/], [{ verdict: 'looks fine' }, /no verdict/], [{ verdict: "don't build", faults: [] }, /names no fault/], [{ verdict: 'build', faults: [fault()] }, /and names faults/]]) assert.match(verdictOf(a).problem, re);
});

test('58j-T3 (604): a question the planner can settle goes back once, and the plan it returns goes on; a hard one, and one asked again, wait for you', async () => {
  const soft = [{ question: 'Which page size?', why: 'not in the PRD' }];
  const f = repo();
  const r = await plan(f, [build], { questions: [soft] });
  assert.deepEqual(r.roles, ['planner', 'planner', 'verifier'], 'asked back before the check');
  assert.match(r.calls[1].prompt, /open-question \(1\):\n- line 1: "Which page size\?": it can be undone, so it is yours to decide/);
  assert.equal(r.gate.waits.some((w) => w.code === 'product-question'), false);
  const again = await plan(repo(), [build], { questions: [soft, soft] });
  assert.equal(again.outcome, 'waiting');
  assert.ok(again.gate.waits.some((w) => w.code === 'product-question'));
  const hard = await plan(repo(), [build], { questions: [[{ question: 'Delete the old teams?', why: 'w', because: 'rewrites-data' }]] });
  assert.deepEqual(hard.roles, ['planner', 'verifier']);
  assert.ok(hard.gate.waits.some((w) => w.code === 'product-question'));
});

test('58j-T2 (F326): under a start signature, a plan that changes a test the signature doesn\'t cover goes back once; kept with its reason, it waits for you; without the signature nothing is sent back', async () => {
  const T = 'tests/Unit/TeamMembersTest.php';
  const changes = PLAN.replace('| none | | |', `| test-change | ${T} | the page takes one more value |`);
  const sign = (f) => {
    const signer = { ...loadSigner(f.env, f.store), keys: branchKeys(f.store.checkout, f.store.branch, f.store.gitEnv) };
    const tickets = ['BKT-51', 'BKT-52', 'BKT-53'].map((ticket) => ({ ticket, content_hash: contentHash(readFileSync(join(f.root, `docs/mirai/holidays/tickets/${ticket}.md`))) }));
    appendEvent(f.store, { type: 'autonomy_set', by: 'human', on: true, repo_id: f.store.repoId, key_id: signer.keyId, epic: 'BKT-50', tickets, reasons: ['sensitive-path', 'test-change', 'dependency'], packages: [] }, { signer });
    return f;
  };
  const solved = await plan(sign(repo()), [build], { plans: [changes, PLAN] });
  assert.deepEqual(solved.roles, ['planner', 'planner', 'verifier'], JSON.stringify(solved.problems));
  assert.match(solved.calls[1].prompt, /locked-test \(1\):\n- line 1: it changes lines of tests\/Unit\/TeamMembersTest\.php/);
  assert.equal(solved.gate.waits.some((w) => w.code === 'test-change'), false);
  const kept = await plan(sign(repo()), [build], { plans: [changes] });
  assert.deepEqual(kept.roles, ['planner', 'planner', 'verifier'], 'once, never twice');
  assert.equal(kept.outcome, 'waiting');
  assert.ok(kept.gate.waits.some((w) => w.code === 'test-change'));
  const unsigned = await plan(repo(), [build], { plans: [changes] });
  assert.deepEqual(unsigned.roles, ['planner', 'verifier']);
});

test('F381: after a QA that couldn\'t reach the data, the check of the new plan asks for that data; the planner, the ticket planner and the verifier are told to bring it', async () => {
  const f = repo();
  await plan(f, [build]);
  replanTicket(f.store, 'BKT-52', { cause: 'qa-unreachable', note: 'AC-BKT-52.1 needs entries on several days, one with a note' });
  const r = await plan(f, [build]);
  const check = r.calls.find((c) => c.role === 'verifier');
  assert.equal(check.prompt, `${PLAN_QUESTION}\n\n${QA_DATA_LINE}`);
  assert.match(check.inputs['qa-missing.md'], /entries on several days, one with a note/);
  const text = (...p) => readFileSync(join(REGISTRY_DIR, ...p), 'utf8').replace(/\s+/g, ' ');
  assert.match(text('agents', 'mirai-developer.md'), /\(`qa-unreachable`\), the new plan brings exactly that data, or a way for QA to make it/);
  assert.match(text('agents', 'mirai-ticket-planner.md'), /Each screen or endpoint AC has its data\..*test installations only.*Never write a fixed calendar date as "today"/);
  for (const t of ['story', 'bug']) assert.match(text('templates', `${t}-checklist.md`), /\[vera\] Does each `Evidence: screen` or `endpoint` criterion have its data/);
});

test('58j-P4: a plan the reader would build waits as before; she reads it on the same code, with the documents, and never sees the planner\'s reasoning', async () => {
  const f = repo();
  const r = await plan(f, [build]);
  assert.equal(r.outcome, 'waiting', JSON.stringify(r.problems));
  assert.deepEqual(r.roles, ['planner', 'verifier']);
  const [kai, vera] = r.calls;
  assert.equal(vera.prompt, PLAN_QUESTION);
  assert.deepEqual([vera.agent, vera.step, vera.head, vera.still], ['mirai-reader', 'verify', kai.head, kai.still]);
  assert.equal(vera.inputs['plan.md'], readPlan(f.store, 'BKT-52'));
  assert.ok(vera.inputs['ticket.md']);
  assert.doesNotMatch(JSON.stringify(vera.inputs) + vera.prompt, /SECRET REASONING/);
  for (const n of ['epic.md', 'epic-now.json']) assert.ok(vera.inputs[n], n);
  const text = readPlan(f.store, 'BKT-52');
  assert.equal(planCheckOf(f.store, 'BKT-52', text).result, 'pass');
  assert.deepEqual(planCheckLines(f.store, 'BKT-52', text), ['build it']);
  assert.equal(planCheckOf(f.store, 'BKT-52', `${text}\nedited\n`), null, 'only for the plan it read');
});

test('58j-P4 (F287): a "no" goes back to the planner once, with the answer; the second one sets the ticket aside, and nobody can have that plan built', async () => {
  const f = repo();
  const r = await plan(f, [dont({ problem: 'The plan says it does not wire its screen, so AC-BKT-52.1 is not met.' }), build], { plans: [PLAN, PLAN.replace('add `forTeam(id)`', 'add and wire `forTeam(id)`')] });
  assert.equal(r.outcome, 'waiting', r.why);
  assert.deepEqual(r.roles, ['planner', 'verifier', 'planner', 'verifier']);
  assert.match(r.calls[2].prompt, /would not build it yet\..*already covered.*Design notes[^]*does not wire its screen/);

  const g = repo();
  const twice = await plan(g, [dont()]);
  assert.equal(twice.outcome, 'bad-plan');
  assert.deepEqual([status(g).state, status(g).park_reason], ['blocked', 'bad-plan']);
  assert.match(status(g).note, /its check by a fresh agent twice/);
  assert.deepEqual(planApproval(g.store, 'BKT-52'), { ok: false, reason: 'the plan failed its check twice, so it is never built' });
});

test('58j-P4: at most three plans of his, whatever fails', async () => {
  const f = repo();
  const bad = PLAN.replace('| none | | |', '| nothing | | |');
  const r = await plan(f, [dont()], { plans: [bad, PLAN, bad, PLAN] });
  assert.equal(r.outcome, 'bad-plan');
  assert.deepEqual(r.roles, ['planner', 'planner', 'verifier', 'planner']);
  assert.equal(readLoop(f.store, 'BKT-52').rounds_used, 0, 'a check isn\'t a round');
});

test('58j-P4: a ticket of the epic that hasn\'t landed is waited for, before any build; one that has, or isn\'t there, is the planner\'s to solve', async () => {
  const f = repo();
  const r = await plan(f, [dont({ problem: 'The slug history comes from 53.', ticket: 'BKT-53 (not landed yet)' })]);
  assert.deepEqual([r.outcome, r.needs_ticket, r.needs_launch, status(f).state], ['needs-ticket', 'BKT-53', 'l2', 'ready-for-dev']);
  assert.deepEqual(r.roles, ['planner', 'verifier']);
  const g = repo();
  g.land('BKT-51', 'app/Slug.php', { trailer: true });
  g.git('push', '-q', g.bare, 'epic/BKT-50');
  for (const [x, ticket] of [[g, 'BKT-51'], [repo(), 'BKT-99']]) {
    const again = await plan(x, [dont({ ticket }), build]);
    assert.equal(again.outcome, 'waiting', again.why);
    assert.equal(again.roles.length, 4);
  }
});

test('58j-P4: a reader that left the plan, the ticket or the touched code unread is replaced once; two of them, or no usable verdict twice, park the ticket: never a pass', async () => {
  const f = repo();
  const again = await plan(f, [build], { skip: { file: 'TeamMembers.php', until: 2 } });
  assert.deepEqual([again.outcome, again.roles], ['waiting', ['planner', 'verifier', 'verifier']]);
  for (const o of [{ checks: [build], skip: { file: '/plan.md', until: 9 }, why: /didn't open plan\.md/ }, { checks: [build], skip: { file: 'TeamMembers.php', until: 9 }, why: /didn't open any of the code/ }, { checks: [{}], why: /no verdict came back/ }, { checks: [{ verdict: "don't build", faults: [] }], why: /names no fault/ }]) {
    const g = repo();
    const r = await plan(g, o.checks, { skip: o.skip });
    assert.deepEqual([r.outcome, r.roles.length], ['parked', 3]);
    assert.match(r.why, o.why);
    assert.deepEqual([status(g).state, status(g).park_reason], ['blocked', 'bad-verdict']);
  }
  const h = repo();
  assert.equal((await plan(h, [], { tokens: false })).outcome, 'waiting');
  assert.notEqual(autoApprovePlan({ store: h.store, env: h.env, ticket: 'BKT-52' }).ok, true, 'unread: never approved by itself');
});

test('58j-P4: the journal line of a check: what it said, which round, why it was asked', () => {
  const base = { ticket: 'BKT-52', plan: PLAN, commit: 'a'.repeat(40), round: 2 };
  const { plan_sha256, ...e } = planCheckEvent(base, { kind: 'no', faults: [fault()] });
  assert.match(plan_sha256, /^sha256:/);
  assert.deepEqual(e, { type: 'plan_check', by: 'script', item: 'BKT-52', ticket: 'BKT-52', result: 'no', round: 2, cause: 'plan', commit: 'a'.repeat(40), faults: 1 });
  assert.equal(planCheckEvent({ ...base, cause: 'epic-moved' }, { kind: 'needs', needs: 'BKT-53', faults: [fault()] }).needs, 'BKT-53');
  assert.equal(planCheckEvent(base, { kind: 'unusable', why: 'x' }).faults, 0);
});

launchTest('58j-P3, P4: through MIRAI\'s real launcher: the planner and the reader both on the epic tip, the reader with her own neutral agent; what she opened comes from the launch\'s own record', async () => {
  const f = repo();
  writeToken(f.env, `sk-ant-oat01-${'Ag3_-k'.repeat(16)}`);
  f.land('BKT-51', 'app/Landed.php', { trailer: true });
  f.git('push', '-q', f.bare, 'epic/BKT-50');
  const go = async (claude) => runPlan({ cwd: f.root, env: f.env, ticket: 'BKT-52', launchTokens: [mintLaunchToken(), mintLaunchToken()], nextToken: () => mintLaunchToken(), launchOptions: { claude: claude.path, status: async () => ({ state: 'green', blocker_seen: null, changed: [] }), check: () => [], hostOf: () => f.host } });
  const claude = readingClaude([{ plan: PLAN }, build], { code: 'app/Queries/TeamMembers.php' });
  const r = await go(claude);
  assert.equal(r.outcome, 'waiting', r.why ?? JSON.stringify(r.problems));
  const seen = (n) => readFileSync(join(claude.dir, 'seen', n), 'utf8');
  for (const n of [0, 1]) assert.match(seen(`head${n}`), /refs\/heads\/mirai\/plan-BKT-52/);
  assert.match(seen('args1'), /^mirai-reader$/m);
  assert.match(seen('args1'), /You are an experienced software engineer\./);
  assert.doesNotMatch(seen('args1'), /You are Vera/);
  assert.equal(planCheckOf(f.store, 'BKT-52', readPlan(f.store, 'BKT-52')).result, 'pass');
  assert.equal(f.git('symbolic-ref', '--short', 'HEAD'), 'main');
});

test('58j-P3, P4 (F297): an approved plan right before its build: checked again only when a land touched its files, on the code the build starts from', async () => {
  const f = repo();
  await plan(f, [build]);
  const text = readFileSync(planPath(f.store, 'BKT-52'), 'utf8');
  const heads = [];
  const again = async (answers) => {
    const start = f.git('rev-parse', 'epic/BKT-50');
    return recheckPlan({ store: f.store, ticket: 'BKT-52', plan: text, start, files: new Set(f.git('ls-tree', '-r', '--name-only', start).split('\n')), given: { inputs: { 'index.json': '{}', 'ticket.md': '# the ticket' }, index: { files: [{ name: 'ticket.md' }] } }, risk: 'normal', nextToken: () => mintLaunchToken(),
      run: async () => {
        heads.push(f.git('rev-parse', 'HEAD'));
        return { outcome: 'ok', line: { turns: 1 }, refundable: false, structured: answers, opened: ['/l/input/ticket.md', '/l/input/plan.md', join(f.root, 'app/Queries/TeamMembers.php')] };
      } });
  };
  f.land('BKT-51', 'app/Unrelated.php');
  assert.deepEqual(await again(build), { kind: 'ok' });
  assert.equal(heads.length, 0, 'nothing of the plan changed: no launch');
  mkdirSync(dirname(join(f.root, 'app/Queries/x')), { recursive: true });
  f.land('BKT-53', 'app/Queries/TeamMembers.php');
  const start = f.git('rev-parse', 'epic/BKT-50');
  const lost = await again(dont({ problem: 'forSlug is gone.', consequence: '', evidence: '' }));
  assert.equal(lost.kind, 'replan');
  assert.match(lost.why, /app\/Queries\/TeamMembers\.php changed on the epic branch since it was written, and it no longer holds: forSlug is gone\./);
  assert.equal((await again(build)).kind, 'ok');
  assert.deepEqual(heads, [start, start]);
  assert.equal(readPlanDecisions(f.store, 'BKT-52').planned_on, start);
  assert.equal(f.git('symbolic-ref', '--short', 'HEAD'), 'main');
  assert.deepEqual(await again(dont()), { kind: 'ok' }, 'checked on this commit already');
});
