import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { HANDOVER_SCHEMA, handoverFrom, greenPrompt, wrongRedTests } from '../../src/agent/build.js';
import { fixPrompt } from '../../src/agent/fix.js';
import { checkE2eResult, plannedE2e } from '../../src/agent/e2e.js';
import { handedCommit } from '../../src/agent/qa-records.js';
import { reasonLine, replaceTestsInput, testReplacedWords, testsReplaced } from '../../src/agent/replace-tests.js';
import { REPLACED_PROMPT, reviewPrompt } from '../../src/agent/review.js';
import { discardList, planNamedPaths } from '../../src/cli/commands/discard.js';
import { replaceTestsProblems } from '../../src/lint/checks.js';
import { renderMrDescription } from '../../src/reports/render.js';
import { githubHost, HOST_RETRY, retryOnce, transientOf } from '../../src/ship/host.js';
import { REPLAN_REASONS } from '../../src/status/machines.js';
import { checkEvent } from '../../src/store/journal.js';
import { buildRunLine } from '../../src/store/run-log.js';
import { readRunState, setAsideCommand, startRun, writeRunState } from '../../src/store/run.js';
import { REGISTRY_DIR } from '../../src/cli/commands/lint.js';
import { nextTicket } from '../../src/tickets/overview.js';
import { stillWaitsLine } from '../../src/run/drive.js';
import { tempDir } from '../tests/run-fixture.js';
import { setup } from '../store/helpers.js';
import { createStore } from '../../src/store/home.js';

function storeOf() {
  const s = setup();
  return { ...s, store: createStore({ cwd: s.repo, env: s.env }) };
}

// Unit 56c: R7's dead ends (F171–F176), the parts that need no repo, no launch and no network.

const PLAN = readFileSync(join(REGISTRY_DIR, 'examples', 'plan.md'), 'utf8');
const FILE = 'tests/Feature/TeamRenameTest.php';
const RED = { commit: 'a'.repeat(40), files: [FILE, 'tests/Unit/RenameTeamTest.php'] };

test('56c-1: blocked_kind and wrong_tests are in the hand-over schema and kept only with status blocked', () => {
  assert.deepEqual(HANDOVER_SCHEMA.properties.blocked_kind.enum, ['red-test-wrong', 'product-question', 'needs-ticket', 'other']); // 58i-7: product-question; 58i-19: needs-ticket
  assert.equal(HANDOVER_SCHEMA.properties.wrong_tests.maxItems, 5);
  const h = handoverFrom({ status: 'blocked', summary: 's', blocked_reason: 'the test is wrong', blocked_kind: 'red-test-wrong', wrong_tests: [{ file: `./${FILE}`, why: 'checks a slug\nthe criteria never name' }] }, { statuses: ['done', 'blocked'] });
  assert.equal(h.blocked_kind, 'red-test-wrong');
  assert.deepEqual(h.wrong_tests, [{ file: FILE, why: 'checks a slug the criteria never name' }]);
  const done = handoverFrom({ status: 'done', summary: 's', blocked_kind: 'red-test-wrong', wrong_tests: [{ file: FILE, why: 'x' }] }, { statuses: ['done', 'blocked'] });
  assert.equal(done.blocked_kind, undefined);
  assert.equal(done.wrong_tests, undefined);
});

test('56c-1: the claim is taken only after a confirmed red and only for files under its lock', () => {
  const h = { status: 'blocked', blocked_kind: 'red-test-wrong', wrong_tests: [{ file: FILE, why: 'x' }] };
  assert.deepEqual(wrongRedTests(h, RED), [{ file: FILE, why: 'x' }]);
  assert.equal(wrongRedTests(h, null), null, 'no confirmed red: a plain blocked');
  assert.equal(wrongRedTests({ ...h, wrong_tests: [{ file: 'app/Team.php', why: 'x' }] }, RED), null, 'a file outside the lock');
  assert.equal(wrongRedTests({ ...h, wrong_tests: [{ file: FILE, why: 'x' }, { file: 'tests/Other.php', why: 'y' }] }, RED), null, 'every file under the lock');
  assert.equal(wrongRedTests({ ...h, blocked_kind: 'other' }, RED), null);
});

test('56c-1: the green prompt and a fix round under a red lock name the way out', () => {
  assert.match(greenPrompt({ ticket: 'PMT-31' }), /blocked_kind red-test-wrong/);
  assert.match(fixPrompt({ ticket: 'PMT-31', round: 1, redLocked: true }), /blocked_kind red-test-wrong/);
  assert.doesNotMatch(fixPrompt({ ticket: 'PMT-31', round: 1 }), /red-test-wrong/);
  assert.ok(REPLAN_REASONS.includes('red-test-wrong'));
});

// A plan whose red rows for FILE moved to a new file; everything else as approved.
const replaced = PLAN.replace(/`tests\/Feature\/TeamRenameTest\.php::test_/g, '`tests/Feature/TeamRenameFixedTest.php::test_').replace('round: 1', 'round: 2');

test('56c-3: the re-plan may change only the named files\' test rows', () => {
  assert.deepEqual(replaceTestsProblems(PLAN, replaced, [FILE]), []);
  assert.deepEqual(replaceTestsProblems(PLAN, PLAN, [FILE]), [], 'the same rows again is fine');
  // A Code map row changed: refused.
  const code = replaced.replace('| `routes/web.php` | `teams.show` | read |', '| `routes/web.php` | `teams.show` | change |');
  assert.ok(replaceTestsProblems(PLAN, code, [FILE]).some((p) => p.code === 'replace-tests' && /Code map/.test(p.reason)));
  // The frozen block changed: refused.
  assert.ok(replaceTestsProblems(PLAN, replaced.replace('look members up by the team\'s id', 'look members up by name'), [FILE]).some((p) => /frozen/.test(p.reason)));
  // Another file's row changed: refused.
  assert.ok(replaceTestsProblems(PLAN, replaced.replace('`tests/Unit/RenameTeamTest.php`', '`tests/Unit/RenameTeamOtherTest.php`'), [FILE]).length);
  // A replaced row that drops its AC or changes its kind: refused.
  assert.ok(replaceTestsProblems(PLAN, replaced.replace('`TeamSlugRedirect::handle` | AC-PMT-31.2 | feature | red |\n| two', '`TeamSlugRedirect::handle` | AC-PMT-31.1 | feature | red |\n| two'), [FILE]).some((p) => /same kind and every one of its ACs/.test(p.reason)));
  assert.ok(replaceTestsProblems(PLAN, replaced.replace(/\| feature \| red \|$/m, '| feature | after: x |'), [FILE]).length);
  // An extra row for something else: refused.
  const extra = replaced.replace('\n\n## QA needs', '\n| a new test | `tests/Feature/ExtraTest.php` | `RenameTeam::handle` | AC-PMT-31.1 | feature | red |\n\n## QA needs');
  assert.ok(replaceTestsProblems(PLAN, extra, [FILE]).some((p) => /doesn't replace a row/.test(p.reason)));
});

test('56c-2: the plan launch\'s replace-tests.json carries the files, the reasons, the old tests and the approved plan', () => {
  const j = JSON.parse(replaceTestsInput({ files: [{ file: FILE, why: 'wrong', text: '<?php old' }], approved_plan: PLAN }));
  assert.deepEqual(j.files, [{ file: FILE, why: 'wrong', old_test: '<?php old' }]);
  assert.equal(j.approved_plan, PLAN);
});

test('56c-4: the review gets replaced.json and a prompt line that a weaker new test blocks', () => {
  assert.match(reviewPrompt({ ticket: 'PMT-31', round: 1, replaced: true }), /checks less than the old one did for the same AC .* is a blocking finding/);
  assert.doesNotMatch(reviewPrompt({ ticket: 'PMT-31', round: 1 }), /replaced\.json/);
  assert.match(REPLACED_PROMPT, /replaced-NN\.txt/);
});

test('56c-5: test_replaced is a journal line; its words are the same everywhere', () => {
  assert.doesNotThrow(() => checkEvent({ type: 'test_replaced', by: 'script', item: 'SAMPLE-62', ticket: 'SAMPLE-62', files: [FILE], kept_as: 'feature/SAMPLE-62-replan-1', reason: 'checks a slug' }));
  assert.throws(() => checkEvent({ type: 'test_replaced', by: 'script', item: 'SAMPLE-62', ticket: 'SAMPLE-62', files: [FILE], kept_as: 'feature/SAMPLE-62-replan-1', reason: 'see https://example.com' }));
  assert.throws(() => checkEvent({ type: 'test_replaced', by: 'script', item: 'SAMPLE-62', ticket: 'SAMPLE-62', files: ['a', 'b', 'c', 'd', 'e', 'f'], kept_as: 'feature/SAMPLE-62-replan-1', reason: 'x' }));
  assert.equal(reasonLine('see https://example.com/x for\nwhy'), 'see <link> for why');
  assert.equal(reasonLine('x'.repeat(400)).length, 300);
  assert.equal(testReplacedWords('SAMPLE-62', [FILE], 'checks a slug'), `test replaced on SAMPLE-62: \`${FILE}\`, reason: checks a slug`);
  const events = [{ type: 'test_replaced', ticket: 'SAMPLE-62', files: [FILE], reason: 'r', kept_as: 'b', seq: 4 }, { type: 'note', ticket: 'SAMPLE-62' }];
  assert.deepEqual(testsReplaced(events, 'SAMPLE-62'), [{ files: [FILE], reason: 'r', kept_as: 'b', seq: 4 }]);
  // The MR body says it.
  const body = renderMrDescription({
    ticket: { id: 'SAMPLE-62', title: 'T' }, why: 'w', what_changed: ['x'], review: { rounds: 1 }, followups: [], risk: { level: 'normal' }, links: [],
    tests_replaced: [{ files: [FILE], reason: 'checks a slug' }],
  }, { host: 'github' });
  assert.match(body, /test replaced on SAMPLE-62: `tests\/Feature\/TeamRenameTest\.php`, reason: checks a slug/);
});

test('56c-5, 56c-6, 56c-10, 56c-11: the run log takes cut_short.cause, host_retry and run_started.set_aside', () => {
  assert.doesNotThrow(() => buildRunLine('r-20261218-120000-abcd', 1, { item: 'SAMPLE-62', event: 'cut_short', ticket: 'SAMPLE-62', launch_id: '20261218120000-abcdef12', patch: 'tickets/SAMPLE-62/cut-short/x.patch', files: 2, refunded: false, cause: 'blocked' }));
  assert.throws(() => buildRunLine('r-20261218-120000-abcd', 1, { item: 'SAMPLE-62', event: 'cut_short', ticket: 'SAMPLE-62', launch_id: '20261218120000-abcdef12', patch: 'tickets/SAMPLE-62/cut-short/x.patch', files: 2, refunded: false, cause: 'other' }));
  assert.doesNotThrow(() => buildRunLine('r-20261218-120000-abcd', 1, { item: 'SAMPLE-62', event: 'host_retry', what: 'mr-create', status: 'graphql', ok: true }));
  assert.doesNotThrow(() => buildRunLine('r-20261218-120000-abcd', 1, { item: 'run', event: 'run_started', preset: 'supervised', plan: 'unknown', set_aside: 'r-20261217-110000-0f0f' }));
});

test('56c-8: handedCommit is the record\'s commit, else the head it checked; only a hand-over', () => {
  assert.equal(handedCommit({ outcome: 'handed-over', commit: 'c', head: 'h' }), 'c');
  assert.equal(handedCommit({ outcome: 'handed-over', commit: null, head: 'h' }), 'h');
  assert.equal(handedCommit({ outcome: 'blocked', commit: 'c' }), null);
  assert.equal(handedCommit(null), null);
});

test('56c-8: no reader of the handed commit outside handedCommit', () => {
  const src = fileURLToPath(new URL('../../src', import.meta.url));
  const files = execFileSync('git', ['ls-files', '*.js'], { cwd: src, encoding: 'utf8' }).split('\n').filter(Boolean);
  const offenders = files.filter((f) => f !== 'agent/qa-records.js' && /'handed-over' \? last\.commit/.test(readFileSync(join(src, f), 'utf8')));
  assert.deepEqual(offenders, []);
});

test('56c-9: the plan\'s e2e rows reach Ivy; a wrong journey is a problem, a wrong file under the right one is kept and said', () => {
  const plan = PLAN.replace('\n\n## QA needs', '\n| J-1: rename | `e2e/team.spec.ts` | J-1 | AC-PMT-31.1 | e2e | e2e |\n\n## QA needs');
  assert.deepEqual(plannedE2e(plan), [{ file: 'e2e/team.spec.ts', journey: 'J-1', acs: ['AC-PMT-31.1'] }]);
  const runs = [{ id: 'run-1', name: 'e2e', cases: [{ file: 'e2e/other.spec.ts', name: 'J-1, AC-PMT-31.1: members stay', outcome: 'pass' }, { file: 'e2e/team.spec.ts', name: 'J-2, AC-PMT-31.1: members stay', outcome: 'pass' }] }];
  const ctx = { e2ePaths: ['e2e/**'], level: 'e2e', runs, acs: ['AC-PMT-31.1'], journeys: [], planned: plannedE2e(plan) };
  const ok = checkE2eResult({ result: 'written', summary: 's', files: ['e2e/other.spec.ts'], tests: [{ file: 'e2e/other.spec.ts', name: 'J-1, AC-PMT-31.1: members stay', run: 'run-1' }] }, ctx);
  assert.equal(ok.ok, true, JSON.stringify(ok.problems));
  assert.deepEqual(ok.value.planned_file_differs, [{ journey: 'J-1', planned: 'e2e/team.spec.ts', written: ['e2e/other.spec.ts'] }]);
  const wrong = checkE2eResult({ result: 'written', summary: 's', files: ['e2e/team.spec.ts'], tests: [{ file: 'e2e/team.spec.ts', name: 'J-2, AC-PMT-31.1: members stay', run: 'run-1' }] }, ctx);
  assert.equal(wrong.ok, false);
  assert.ok(wrong.problems.some((p) => p.code === 'journey'));
});

test('56c-9 (F177, found in R2): a new journey the plan names, not yet in journeys.md, is the ticket\'s journey too', () => {
  const plan = PLAN.replace('\n\n## QA needs', '\n| Log out | `e2e/tests/log-out.spec.ts` | J-3 | AC-PMT-31.1 | e2e | e2e |\n\n## QA needs');
  const runs = [{ id: 'run-1', name: 'e2e', cases: [{ file: 'e2e/tests/log-out.spec.ts', name: 'J-3, AC-PMT-31.1: log out', outcome: 'pass' }, { file: 'e2e/tests/other.spec.ts', name: 'J-2, AC-PMT-31.1: log out', outcome: 'pass' }] }];
  // journeys.md defines J-1 and J-2; the ticket names J-1.
  const ctx = { e2ePaths: ['e2e/**'], level: 'e2e', runs, acs: ['AC-PMT-31.1'], journeys: ['J-1'], planned: plannedE2e(plan) };
  const ok = checkE2eResult({ result: 'written', summary: 's', files: ['e2e/tests/log-out.spec.ts'], tests: [{ file: 'e2e/tests/log-out.spec.ts', name: 'J-3, AC-PMT-31.1: log out', run: 'run-1' }] }, ctx);
  assert.equal(ok.ok, true, JSON.stringify(ok.problems));
  // Still a problem: a journey neither the ticket nor the plan names.
  const wrong = checkE2eResult({ result: 'written', summary: 's', files: ['e2e/tests/other.spec.ts'], tests: [{ file: 'e2e/tests/other.spec.ts', name: 'J-2, AC-PMT-31.1: log out', run: 'run-1' }] }, ctx);
  assert.equal(wrong.ok, false);
  assert.ok(wrong.problems.some((p) => p.code === 'naming' && /not the ticket's journey \(J-1, J-3\)/.test(p.reason)));
});

// A stand-in gh: `pr create` and `pr list` answer from a state file; the first `fails` calls of a
// verb fail with `error`, after (`made`) or before making the PR.
function flakyGh({ verb, fails, error, made = false }) {
  const dir = tempDir('flaky-gh');
  const state = join(dir, 'state.json');
  writeFileSync(state, JSON.stringify({ prs: [], seen: {} }));
  const path = join(dir, 'gh');
  writeFileSync(path, `#!${process.execPath}
const fs = require('fs');
const a = process.argv.slice(2);
const s = JSON.parse(fs.readFileSync(${JSON.stringify(state)}, 'utf8'));
const opt = (k) => a[a.indexOf(k) + 1];
const verb = a[0] + ' ' + a[1];
s.seen[verb] = (s.seen[verb] || 0) + 1;
const save = () => fs.writeFileSync(${JSON.stringify(state)}, JSON.stringify(s));
const create = () => { const n = s.prs.length + 1; const url = 'https://github.com/acme/app/pull/' + n; s.prs.push({ number: n, state: 'OPEN', url, title: opt('--title'), body: fs.readFileSync(opt('--body-file'), 'utf8'), baseRefName: opt('--base'), headRefName: opt('--head') }); return url; };
if (verb === ${JSON.stringify(verb)} && s.seen[verb] <= ${fails}) {
  if (${made} && verb === 'pr create') create();
  save(); process.stderr.write(${JSON.stringify(error)} + '\\n'); process.exit(1);
}
if (verb === 'pr create') { const url = create(); save(); process.stdout.write(url + '\\n'); process.exit(0); }
if (verb === 'pr list') { save(); process.stdout.write(JSON.stringify(s.prs.filter((p) => p.headRefName === opt('--head')))); process.exit(0); }
if (verb === 'pr edit') { save(); process.exit(0); }
save(); process.exit(0);
`, { mode: 0o755 });
  const read = () => JSON.parse(readFileSync(state, 'utf8'));
  return { path, read };
}
const hostOver = (gh, extra = {}) => {
  const retries = [];
  const kept = tempDir('kept');
  const host = githubHost({ hostUrl: 'https://github.com', repo: 'acme/app', cli: gh.path, env: { HOME: tempDir('home') }, onRetry: (x) => retries.push(x), keepBody: (body) => {
    const f = join(kept, 'body.md');
    writeFileSync(f, body);
    return f;
  }, wait: () => {}, ...extra });
  return { host, retries, kept };
};
const MR = { base: 'main', head: 'feature/SAMPLE-64', title: 'SAMPLE-64: log out', body: 'the body' };

test('56c-10: a passing host fault is told apart from any other', () => {
  assert.equal(transientOf({ ok: false, err: 'GraphQL: Something went wrong while executing your query.' }), 'graphql');
  assert.equal(transientOf({ ok: false, err: 'gh: Bad Gateway (HTTP 502)' }), '5xx');
  assert.equal(transientOf({ ok: false, err: 'gh: Not Found (HTTP 404)' }), null);
  assert.equal(transientOf({ ok: true }), null);
  assert.equal(HOST_RETRY.waitMs, 15_000);
  let calls = 0;
  const waits = [];
  const r = retryOnce('api-read', () => (++calls === 1 ? { ok: false, err: 'HTTP 503' } : { ok: true, out: '{}' }), { wait: (ms) => waits.push(ms) });
  assert.deepEqual([r.ok, calls, waits], [true, 2, [15_000]]);
  calls = 0;
  assert.equal(retryOnce('api-read', () => (++calls, { ok: false, err: 'HTTP 401' }), { wait: () => {} }).ok, false);
  assert.equal(calls, 1, 'no retry for a fault that isn\'t passing');
});

test('56c-10: one GraphQL error at pr create: the retry opens the PR, and a host_retry is heard', () => {
  const gh = flakyGh({ verb: 'pr create', fails: 1, error: 'GraphQL: Something went wrong while executing your query.' });
  const { host, retries } = hostOver(gh);
  assert.deepEqual(host.openMr(MR), { number: 1, url: 'https://github.com/acme/app/pull/1' });
  assert.deepEqual(retries, [{ what: 'mr-create', status: 'graphql', ok: true }]);
  assert.equal(gh.read().prs.length, 1);
});

test('56c-10: a PR the failed try made is found first, never made twice', () => {
  const gh = flakyGh({ verb: 'pr create', fails: 1, error: 'gh: Internal Server Error (HTTP 500)', made: true });
  const { host, retries } = hostOver(gh);
  assert.deepEqual(host.openMr(MR), { number: 1, url: 'https://github.com/acme/app/pull/1' });
  assert.equal(gh.read().prs.length, 1);
  assert.equal(gh.read().seen['pr create'], 1);
  assert.deepEqual(retries, [{ what: 'mr-create', status: '5xx', ok: true }]);
});

test('56c-10: two failures name the branch and the exact gh command, its body kept in the store', () => {
  const gh = flakyGh({ verb: 'pr create', fails: 2, error: 'GraphQL: Something went wrong' });
  const { host, retries, kept } = hostOver(gh);
  assert.throws(() => host.openMr(MR), (e) => e.code === 'host-transient' && /feature\/SAMPLE-64/.test(e.hint) && /gh pr create --repo acme\/app --base main --head feature\/SAMPLE-64 --title 'SAMPLE-64: log out' --body-file /.test(e.hint) && e.hint.includes(join(kept, 'body.md')));
  assert.equal(readFileSync(join(kept, 'body.md'), 'utf8'), 'the body');
  assert.deepEqual(retries, [{ what: 'mr-create', status: 'graphql', ok: false }]);
});

test('56c-10: an edit and a find are tried again once; a 404 read is not', () => {
  const edit = flakyGh({ verb: 'pr edit', fails: 1, error: 'HTTP 502' });
  const e = hostOver(edit);
  e.host.updateMr(1, { title: 't', body: 'b' });
  assert.deepEqual(e.retries, [{ what: 'mr-update', status: '5xx', ok: true }]);
  const find = flakyGh({ verb: 'pr list', fails: 1, error: 'HTTP 503' });
  const f = hostOver(find);
  assert.equal(f.host.findMr('feature/x'), null);
  assert.deepEqual(f.retries, [{ what: 'mr-find', status: '5xx', ok: true }]);
});

test('56c-11: a new run sets another ticket\'s stopped run aside; the words name mirai run', () => {
  const { store } = storeOf();
  const old = startRun(store, { preset: 'supervised' });
  writeRunState(store, 'stopped', { ticket: 'SAMPLE-64' });
  const next = startRun(store, { preset: 'supervised', setAside: old.run_id });
  assert.deepEqual(readRunState(store).set_aside, { run_id: old.run_id, ticket: 'SAMPLE-64' });
  assert.notEqual(next.run_id, old.run_id);
  const lines = readFileSync(join(store.dir, 'runs', `${next.run_id}.jsonl`), 'utf8');
  assert.match(lines, new RegExp(`"set_aside":"${old.run_id}"`));
  assert.equal(stillWaitsLine({ ticket: 'SAMPLE-64' }), 'SAMPLE-64\'s run stopped for you and still waits: mirai run SAMPLE-64 continues it');
  assert.equal(setAsideCommand({ ticket: 'A-1', names: ['A-1', 'A-2'] }), 'mirai run A-1 A-2');
  const waits = nextTicket({ files: new Map(), states: new Map(), stopped: { ticket: 'SAMPLE-64', view: 'waits', command: 'mirai run SAMPLE-64' } });
  assert.equal(waits.command, 'mirai run SAMPLE-64');
  // Found in R3: the record goes on with the next run (the other ticket's run after its plan gate).
  writeRunState(store, 'finished');
  startRun(store, { preset: 'supervised', keepSetAside: readRunState(store).set_aside });
  assert.deepEqual(readRunState(store).set_aside, { run_id: old.run_id, ticket: 'SAMPLE-64' });
  assert.throws(() => startRun(store, { preset: 'supervised', keepSetAside: { run_id: 'nope' } }), /set-aside record/);
});

test('56c-7: discard lists every file; a new file the plan doesn\'t name is kept unless --also names it', () => {
  const named = planNamedPaths(PLAN);
  assert.ok(named.has('app/Actions/RenameTeam.php'));
  assert.ok(named.has('tests/Feature/TeamRenameTest.php'));
  assert.ok(!named.has('docs/mirai/other/interview.md'));
  const l = discardList({ commitFiles: ['app/Actions/RenameTeam.php'], words: ['modified: app/Queries/TeamMembers.php', 'untracked: tests/Feature/TeamRenameTest.php', 'untracked: docs/mirai/other/interview.md', 'untracked: tmp/helper.php'], untracked: ['tests/Feature/TeamRenameTest.php', 'docs/mirai/other/interview.md', 'tmp/helper.php'], named, also: ['tmp/helper.php'] });
  assert.deepEqual(l.removed, ['tests/Feature/TeamRenameTest.php', 'tmp/helper.php']);
  assert.deepEqual(l.kept, ['docs/mirai/other/interview.md']);
  assert.deepEqual(l.lines, [
    '  in a commit that goes: app/Actions/RenameTeam.php',
    '  uncommitted, goes back: modified: app/Queries/TeamMembers.php',
    '  new file, removed: tests/Feature/TeamRenameTest.php',
    '  new file, removed: tmp/helper.php (--also)',
    '  kept: docs/mirai/other/interview.md (a new file the plan doesn\'t name; --also docs/mirai/other/interview.md removes it)',
  ]);
});

test('56c-7: resetTo with a list cleans only those new files', async () => {
  const { resetTo } = await import('../../src/store/git.js');
  const root = tempDir('repo');
  const g = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' });
  g('init', '-q');
  writeFileSync(join(root, 'a.txt'), 'a\n');
  g('add', '-A');
  g('-c', 'user.name=t', '-c', 'user.email=t@e', 'commit', '-qm', 'a');
  const head = g('rev-parse', 'HEAD').trim();
  writeFileSync(join(root, 'gone.txt'), 'x');
  writeFileSync(join(root, 'kept.txt'), 'y');
  writeFileSync(join(root, 'a.txt'), 'changed\n');
  const env = { HOME: tempDir('home'), PATH: process.env.PATH };
  resetTo(root, head, env, { clean: ['gone.txt'] });
  assert.deepEqual(readdirSync(root).filter((x) => x !== '.git').sort(), ['a.txt', 'kept.txt']);
  assert.equal(readFileSync(join(root, 'a.txt'), 'utf8'), 'a\n');
  resetTo(root, head, env, { clean: [] });
  assert.ok(existsSync(join(root, 'kept.txt')));
});

test('56c-2 (found in R3): a host branch whose tip this laptop set aside is its own, not another machine\'s', async () => {
  const { ticketBusyElsewhere } = await import('../../src/epic/branch.js');
  const { store, repo, env } = storeOf();
  const genv = { ...env, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1' };
  const g = (cwd, ...a) => execFileSync('git', a, { cwd, env: genv, encoding: 'utf8' }).trim();
  const bare = tempDir('host');
  g(bare, 'init', '-q', '--bare');
  const commit = (msg) => g(repo, '-c', 'user.name=t', '-c', 'user.email=t@e', 'commit', '-q', '--allow-empty', '-m', msg) || g(repo, 'rev-parse', 'HEAD');
  commit('base');
  const branch = 'feature/PMT-31-team-rename';
  g(repo, 'switch', '-qc', branch);
  commit('start');
  g(repo, 'push', '-q', bare, `${branch}:refs/heads/${branch}`);
  const host = { pushUrl: bare };
  const config = { git: { branch_pattern: 'feature/{ticket}-{slug}' } };
  // Not in the registry, no set-aside branch: another machine's.
  assert.deepEqual(ticketBusyElsewhere({ store, config, ticket: 'PMT-31', host }), { ticket: 'PMT-31', branch });
  // Set aside here (renamed to -replan-1): its own.
  g(repo, 'branch', '-m', branch, `${branch}-replan-1`);
  assert.equal(ticketBusyElsewhere({ store, config, ticket: 'PMT-31', host }), null);
  // A tip it doesn't have in a set-aside branch: another machine's again.
  g(repo, 'switch', '-qc', 'other', 'HEAD~1');
  commit('elsewhere');
  g(repo, 'push', '-q', '-f', bare, `other:refs/heads/${branch}`);
  assert.deepEqual(ticketBusyElsewhere({ store, config, ticket: 'PMT-31', host }), { ticket: 'PMT-31', branch });
});

test('F311 (58i): a host branch set aside here under any set-aside word is this laptop\'s own; an unknown word is refused', async () => {
  const { ticketBusyElsewhere } = await import('../../src/epic/branch.js');
  const setAside = await import('../../src/run/set-aside.js');
  // The words MIRAI's callers set a build aside with (restart, re-plan; 58i's retry, wake, rejection).
  const WORDS = ['restart', 'replan', 'retry', 'woke', 'rejected'];
  assert.deepEqual([...(setAside.SET_ASIDE_WORDS ?? [])].sort(), [...WORDS].sort());
  for (const word of WORDS) {
    const { store, repo, env } = storeOf();
    const genv = { ...env, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1' };
    const g = (cwd, ...a) => execFileSync('git', a, { cwd, env: genv, encoding: 'utf8' }).trim();
    const bare = tempDir('host');
    g(bare, 'init', '-q', '--bare');
    g(repo, '-c', 'user.name=t', '-c', 'user.email=t@e', 'commit', '-q', '--allow-empty', '-m', 'base');
    const branch = 'feature/PMT-31-team-rename';
    g(repo, 'switch', '-qc', branch);
    g(repo, '-c', 'user.name=t', '-c', 'user.email=t@e', 'commit', '-q', '--allow-empty', '-m', 'start');
    g(repo, 'push', '-q', bare, `${branch}:refs/heads/${branch}`);
    const host = { pushUrl: bare };
    const config = { git: { branch_pattern: 'feature/{ticket}-{slug}' } };
    g(repo, 'branch', '-m', branch, `${branch}-${word}-1`);
    assert.equal(ticketBusyElsewhere({ store, config, ticket: 'PMT-31', host }), null, `kept as -${word}-1`);
  }
  const { store } = storeOf();
  assert.throws(() => setAside.setAsideBranch({ store, ticket: 'PMT-31', branch: 'feature/PMT-31-x', word: 'parked' }), /not a set-aside word: parked/);
  assert.throws(() => setAside.setAsideBuild(store, 'PMT-31', { word: 'later' }), /not a set-aside word: later/);
});

test('56c-5 (found in R1): the merge block names each replaced test, for an epic and a ticket', async () => {
  const { mergeGateBlock } = await import('../../src/run/gate-block.js');
  const t = { ticket: 'SAMPLE-62', files: ['frontend/src/App.rename.test.tsx'], reason: 'getByRole(\'textbox\') also matches the New task input' };
  for (const kind of ['epic', 'direct']) {
    const text = mergeGateBlock({ kind, key: kind === 'epic' ? 'SAMPLE-61' : 'SAMPLE-62', testsReplaced: [t] }).join('\n');
    assert.match(text, /- test replaced on SAMPLE-62: `frontend\/src\/App\.rename\.test\.tsx`, reason: getByRole\('textbox'\) also matches the New task input \(the developer reported the locked red test wrong/);
  }
  assert.doesNotMatch(mergeGateBlock({ kind: 'epic', key: 'SAMPLE-61' }).join('\n'), /test replaced/);
});

test('F178 (found in R2): a skipped or unlisted test of a criterion in her files goes back to her; her inputs name the service variables', async () => {
  const { serviceEnvNames } = await import('../../src/agent/e2e.js');
  const file = 'e2e/tests/log-out.spec.ts';
  const runs = [{ id: 'run-1', name: 'e2e', cases: [
    { file, name: 'J-1, AC-PMT-31.1: log out', outcome: 'pass' },
    { file, name: 'J-1, AC-PMT-31.2: another person sees only theirs', outcome: 'skip' },
    { file, name: 'J-1, AC-PMT-31.3: the button is there', outcome: 'pass' },
    { file, name: 'helper smoke without a criterion', outcome: 'skip' },
    { file: 'e2e/tests/smoke.spec.ts', name: 'J-1, AC-PMT-31.2: not hers', outcome: 'skip' },
  ] }];
  const ctx = { e2ePaths: ['e2e/**'], level: 'e2e', runs, acs: ['AC-PMT-31.1', 'AC-PMT-31.2', 'AC-PMT-31.3'], journeys: ['J-1'] };
  const s = { result: 'written', summary: 's', files: [file], tests: [{ file, name: 'J-1, AC-PMT-31.1: log out', run: 'run-1' }] };
  const c = checkE2eResult(s, ctx);
  assert.equal(c.ok, false);
  assert.ok(c.problems.some((p) => p.code === 'not-passed' && /AC-PMT-31\.2/.test(p.reason) && /was skipped/.test(p.reason)), JSON.stringify(c.problems));
  assert.ok(c.problems.some((p) => p.code === 'unlisted' && /AC-PMT-31\.3/.test(p.reason)));
  assert.equal(c.problems.filter((p) => p.code === 'not-passed' || p.code === 'unlisted').length, 2, 'no problem for a test with no criterion or outside her files');
  // Every criterion test named and passed: fine.
  const runs2 = [{ id: 'run-2', name: 'e2e', cases: runs[0].cases.map((x) => (x.file === file && x.outcome === 'skip' && /AC-/.test(x.name) ? { ...x, outcome: 'pass' } : x)) }];
  const all = { ...s, tests: runs2[0].cases.filter((x) => x.file === file && /AC-/.test(x.name)).map((x) => ({ file, name: x.name, run: 'run-2' })) };
  const ok = checkE2eResult(all, { ...ctx, runs: runs2 });
  assert.equal(ok.ok, true, JSON.stringify(ok.problems));
  // The service's variable names, never the values; a list or a mapping.
  const compose = ['services:', '  app:', '    environment:', '      APP_KEY: secret', '  playwright:', '    image: pw', '    environment:', '      BASE_URL: http://frontend:8180', '      # a comment', '      E2E_SECOND_EMAIL: second@example.test', '    depends_on: [app]', '  other:', '    environment:', '      - OTHER=1', ''].join('\n');
  assert.deepEqual(serviceEnvNames(compose, 'playwright'), ['BASE_URL', 'E2E_SECOND_EMAIL']);
  assert.deepEqual(serviceEnvNames(compose, 'other'), ['OTHER']);
  assert.deepEqual(serviceEnvNames(compose, 'missing'), []);
  assert.doesNotMatch(JSON.stringify(serviceEnvNames(compose, 'app')), /secret/);
});

test('F179 (found in R2): the build guard leaves out skipped cases in the E2E paths; other skips still count', async () => {
  const { e2eSkipsIn } = await import('../../src/agent/build.js');
  const e2e = [{ id: 'log-out.spec.ts::J-3, AC-SAMPLE-64.5: another person', outcome: 'skip' }, { id: 'log-out.spec.ts::J-3, AC-SAMPLE-64.1: log out', outcome: 'pass' }, { id: 'e2e/tests/smoke.spec.ts::J-1: log in', outcome: 'skip' }];
  // The E2E level: its cases are named from its report root (or from the repo).
  assert.equal(e2eSkipsIn(e2e, { paths: ['e2e/tests/**'], reportRoot: 'e2e/tests' }), 2);
  // A unit level: no report root, its files aren't E2E paths: every skip counts.
  assert.equal(e2eSkipsIn([{ id: 'frontend/src/LogOut.test.tsx::x', outcome: 'skip' }], { paths: ['e2e/tests/**'] }), 0);
  // No E2E paths in the config: every skip counts.
  assert.equal(e2eSkipsIn(e2e, { paths: [], reportRoot: 'e2e/tests' }), 0);
});

test('F177 (the trace, found in R2): an e2e ticket whose plan names a new journey (J-3) is traced by a passing test under it', async () => {
  const { traceTicket } = await import('../../src/trace/ticket.js');
  const journeysMd = '---\nid: journeys\ntype: journeys\n---\n# Critical journeys\n\n### J-1: Rename a team\n\nSteps: open Teams.\nWhy critical: x.\nE2E test: none yet\n';
  const plan = PLAN.replace('\n\n## QA needs', '\n| keeps members, end to end | `e2e/tests/teams.spec.ts` | J-3 | AC-PMT-31.1, AC-PMT-31.2 | e2e | e2e |\n\n## QA needs');
  const ticket = { fm: { id: 'PMT-31', e2e: true }, text: '- AC-PMT-31.1: a\n- AC-PMT-31.2: b\nJourneys: J-1\n' };
  const unit = [{ level: 'feature', id: 'x::AC-PMT-31.1: a', file: 'x', name: 'AC-PMT-31.1: a', outcome: 'pass' }, { level: 'feature', id: 'x::AC-PMT-31.2: b', file: 'x', name: 'AC-PMT-31.2: b', outcome: 'pass' }];
  const e2e = (j) => ({ level: 'e2e', id: `teams.spec.ts::${j}, AC-PMT-31.1, AC-PMT-31.2: keeps members`, file: 'teams.spec.ts', name: `${j}, AC-PMT-31.1, AC-PMT-31.2: keeps members`, outcome: 'pass' });
  const e2eMiss = (t) => t.missing.filter((m) => m.from === 'PMT-31 (e2e)' || /is e2e: true/.test(m.what ?? ''));
  assert.deepEqual(e2eMiss(traceTicket({ ticket, plan, journeys: journeysMd, cases: [...unit, e2e('J-3')] })), []);
  // A journey neither the ticket nor the plan names still misses.
  assert.equal(e2eMiss(traceTicket({ ticket, plan, journeys: journeysMd, cases: [...unit, e2e('J-7')] })).length, 1);
});

test('F178 on R2\'s exact shape: Ivy\'s real launch-3 run (3 passed, AC-SAMPLE-64.5 skipped, left out of her result) is refused', () => {
  // From R2's agent log (launch 20261218093253-ae73c69d, run t-20261218-093310-6d3e1f): 4 tests,
  // 3 passed, 1 skipped; her written result named only the 3 that passed.
  const file = 'e2e/tests/log-out.spec.ts';
  const names = {
    two: 'J-3, AC-SAMPLE-64.2: the login form shows no Log out button',
    one: 'J-3, AC-SAMPLE-64.1, AC-SAMPLE-64.3, AC-SAMPLE-64.4: log out shows the login form, also after a reload',
    five: 'J-3, AC-SAMPLE-64.5: another person sees only their own tasks',
    six: 'J-3, AC-SAMPLE-64.6, AC-SAMPLE-64.7: a failed logout keeps the page and can be retried',
  };
  const run = 't-20261218-093310-6d3e1f';
  const runs = [{ id: run, name: 'e2e', outcome: 'pass', cases: [
    { file: 'log-out.spec.ts', name: names.two, outcome: 'pass' },
    { file: 'log-out.spec.ts', name: names.one, outcome: 'pass' },
    { file: 'log-out.spec.ts', name: names.five, outcome: 'skip' },
    { file: 'log-out.spec.ts', name: names.six, outcome: 'pass' },
  ] }];
  const plan = PLAN.replace('\n\n## QA needs', `\n| The log out and switch account journey | \`${file}::J-3, AC-SAMPLE-64.3, AC-SAMPLE-64.4, AC-SAMPLE-64.5: log out and log in as someone else\` | \`J-3\` | AC-SAMPLE-64.5 | e2e | e2e |\n\n## QA needs`);
  const ctx = { e2ePaths: ['e2e/tests/**'], level: 'e2e', runs, acs: [1, 2, 3, 4, 5, 6, 7].map((n) => `AC-SAMPLE-64.${n}`), journeys: ['J-1'], changed: [file], planned: plannedE2e(plan) };
  const hers = { result: 'written', summary: 's', files: [file], tests: [names.two, names.one, names.six].map((name) => ({ file, name, run })) };
  const c = checkE2eResult(hers, ctx);
  assert.equal(c.ok, false);
  assert.deepEqual(c.problems.map((p) => p.code), ['not-passed'], JSON.stringify(c.problems));
  assert.match(c.problems[0].reason, /AC-SAMPLE-64\.5: another person sees only their own tasks" in log-out\.spec\.ts \(AC-SAMPLE-64\.5\) was skipped in run t-20261218-093310-6d3e1f/);
  // Scoped to her own files: with her files elsewhere, the same run raises no not-passed.
  assert.equal((checkE2eResult({ ...hers, files: ['e2e/tests/other.spec.ts'] }, { ...ctx, changed: [] }).problems ?? []).some((p) => p.code === 'not-passed'), false);
});
