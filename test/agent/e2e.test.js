import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildRecordPath, e2eOnlyRed, keepBuild } from '../../src/agent/build.js';
import { e2eFindings, e2eNext, e2ePath, e2eRecords, e2eStart, checkE2eResult, journeySections, planTestIds, runE2e, splitFindings, E2E_SCHEMA } from '../../src/agent/e2e.js';
import { e2eWrittenAt } from '../../src/agent/e2e-records.js';
import { fixFrom, runFix } from '../../src/agent/fix.js';
import { mintLaunchToken } from '../../src/agent/requests.js';
import { withRun } from '../../src/agent/run.js';
import { reviewPrompt } from '../../src/agent/review.js';
import { collectInbox, journeyNotes } from '../../src/inbox/collect.js';
import { readLoop } from '../../src/loop/guard.js';
import { parkingNote } from '../../src/loop/park.js';
import { qaSummary, qaSummaryText } from '../../src/reports/qa-summary.js';
import { nextStep } from '../../src/run/drive.js';
import { sessionRetry } from '../../src/run/session-retry.js';
import { showData, showText } from '../../src/run/show.js';
import { branchKeys } from '../../src/sign/keys.js';
import { readJournal } from '../../src/store/journal.js';
import { startRun } from '../../src/store/run.js';
import { readTicketStatus } from '../../src/store/tickets.js';
import { traceLines } from '../../src/trace/item.js';
import { traceTicket } from '../../src/trace/ticket.js';
import { snapshot, trustedConfig } from '../../src/trust/snapshot.js';
import { CONFIG, PASSED, PLAN_TEXT, passed, passing, watch } from '../proofs/fixture.js';
import { realpathSync } from 'node:fs';
import { tempDir } from '../tests/run-fixture.js';
import { needsTest } from '../helpers/needs.js';

// These run an agent launch (or MIRAI's launch path): its scratch folder is macOS's /private/tmp.
const launchTest = needsTest('macos', 'an agent launch: its scratch folder is macOS\'s /private/tmp (src/launch/strict.js; P01)');

// Unit 51: Ivy's E2E step. No model: her launches are a stand-in that writes her test into the
// checkout and leaves the runs her run_tests calls would (result.json and cases.json in the store,
// with her launch's id), then returns her result; the app's start check is a stand-in test run.

export const E2E_CONFIG = `\n[testing]\ne2e_paths = ["e2e/tests/**"]\n${CONFIG}\n[[testing.levels]]\nname = "e2e"\ncommand = ["npx", "playwright", "test"]\nservice = "app"\nadapter = "playwright"\nreport_root = "e2e/tests"\n\n[[testing.levels]]\nname = "qa-explore"\ncommand = ["node"]\nservice = "app"\nrun = "oneoff"\nscript = true\n`;
const doc = (fm, body) => `---\n${Object.entries(fm).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n${body}`;
export const e2eTicket = (e2e = true) => doc({ id: 'PMT-31', type: 'story', template: 'story@v1', repo: '"."', risk: 'normal', size: 'M', verify: '"Rename a team on staging."', tdd: 'auto', e2e: String(e2e) },
  '# Renaming a team hides its members\n\nJourney: J-1.\n\n## Acceptance criteria\n\n- AC-PMT-31.1: the members stay after a rename\n- AC-PMT-31.2: the old slug redirects\n');
const JOURNEYS = '---\nid: journeys\ntype: journeys\n---\n# Critical journeys\n\n### J-1: Rename a team\n\nSteps: open Teams, rename, see the members.\nWhy critical: every admin does it.\nE2E test: none yet\n';
// The plan with the journey's Kind e2e row and the data-testid the test needs.
export const E2E_PLAN = PLAN_TEXT.replace('| `routes/web.php` | `teams.show` | read |', '| `routes/web.php` | `teams.show` | read |\n| `resources/views/teams/show.blade.php` | `data-testid="team-members"` | change |')
  .replace(/(\| two renames both redirect \|[^\n]*\n)/, '$1| a renamed team keeps its members, end to end | `e2e/tests/teams.spec.ts` | J-1 | AC-PMT-31.1, AC-PMT-31.2 | e2e | e2e |\n');
const EXTRA = (e2e = true) => ({ 'docs/mirai/tickets/PMT-31.md': e2eTicket(e2e), 'e2e/tests/.gitkeep': '', 'resources/views/teams/show.blade.php': '<div></div>\n', '.mirai/context/journeys.md': JOURNEYS });
const BASE = { unit: PASSED, feature: PASSED, e2e: PASSED };
export const e2eReady = (o = {}) => passed({ reviewed: false, config: E2E_CONFIG, extra: EXTRA(o.e2e ?? true), plan: E2E_PLAN, baseline: BASE, ...o });

const up = async () => ({ outcome: 'pass', id: 't-start' });
let seq = 0;
// One run of a level, as MIRAI's executor leaves it, with its cases: { id }.
export function writeRun(store, launchId, { name = 'e2e', outcome = 'pass', cases = [] }) {
  seq += 1;
  const id = `t-20261130-${String(200000 + seq).slice(-6)}-${randomBytes(3).toString('hex')}`;
  const dir = join(store.dir, 'tests', id);
  mkdirSync(dir, { recursive: true });
  const text = `${JSON.stringify({ schema_version: 1, cases })}\n`;
  writeFileSync(join(dir, 'cases.json'), text);
  writeFileSync(join(dir, 'result.json'), `${JSON.stringify({ schema_version: 1, id, name, kind: 'level', launch_id: launchId, outcome, cases_sha256: createHash('sha256').update(text).digest('hex'), output: { tail: 'ok\n', truncated: false } })}\n`);
  return id;
}
const TEST_NAME = 'J-1, AC-PMT-31.1, AC-PMT-31.2: a renamed team keeps its members';
// Ivy, stood in: each launch runs `steps[i](store, launchId, root)`, which writes files and runs and
// returns her result.
export function ivy(steps) {
  const calls = [];
  const launch = async (o) => {
    const i = calls.length;
    calls.push(o);
    const launchId = `20261130130${String(i).padStart(3, '0')}-${randomBytes(4).toString('hex')}`;
    return { outcome: 'ok', launchId, structured: steps[i](o.store, launchId, o.cwd), line: { turns: 4, minutes: 2 }, refundable: false };
  };
  return { launch, calls };
}
export const writes = (store, launchId, root, { name = TEST_NAME, outcome = 'pass', file = 'e2e/tests/teams.spec.ts' } = {}) => {
  mkdirSync(join(root, 'e2e', 'tests'), { recursive: true });
  writeFileSync(join(root, file), `test('${name}', async ({ page }) => { await page.getByTestId('team-members').isVisible(); });\n`);
  const run = writeRun(store, launchId, { cases: [{ id: `${file.replace(/^e2e\/tests\//, '')}::Teams › ${name}`, outcome }] });
  return { result: 'written', summary: 'the journey\'s test', files: [file], tests: [{ file, name, run }] };
};
const e2e = (f, o = {}) => runE2e({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchToken: mintLaunchToken(), nextToken: mintLaunchToken, testRun: up, ...o });
const ctx = (f) => {
  const trust = snapshot(f.io);
  return { store: f.store, ticket: 'PMT-31', trust, config: trustedConfig(trust), keys: branchKeys(f.store.checkout, f.store.branch, f.store.gitEnv) };
};
const state = (f) => readTicketStatus(f.store, 'PMT-31').status;
const build = (f) => JSON.parse(readFileSync(buildRecordPath(f.store, 'PMT-31'), 'utf8'));
const e2eRuns = (f) => readJournal(f.store).events.filter((e) => e.type === 'e2e_run');

// ---- T1: the step ------------------------------------------------------------------------

test('51 T1: e2eNext: no e2e ticket goes on; a first run, a red E2E level, Rex\'s findings on the test and a fix after her finding each mean the step; her written run at the handed commit goes on', () => {
  const dir = realpathSync(tempDir('e2e-next'));
  const store = { dir, checkout: dir };
  const last = (o = {}) => ({ outcome: 'handed-over', commit: 'k1', ...o });
  const put = (n, record) => {
    mkdirSync(join(dir, 'e2e', 'T-1'), { recursive: true });
    writeFileSync(join(dir, 'e2e', 'T-1', `r${n}.json`), JSON.stringify(record));
  };
  assert.deepEqual(e2eNext({ store, ticket: 'T-1', last: last(), ticketFm: { e2e: false } }), { go: true });
  assert.deepEqual(e2eNext({ store, ticket: 'T-1', last: last(), ticketFm: {} }), { go: true });
  assert.deepEqual(e2eNext({ store, ticket: 'T-1', last: last(), ticketFm: { e2e: true } }), { step: 'e2e', why: 'new' });
  put(1, { result: 'written', base: 'k1', commit: 'i1' });
  assert.deepEqual(e2eNext({ store, ticket: 'T-1', last: last({ commit: 'i1' }), ticketFm: { e2e: true } }), { go: true });
  // New code from Kai after a fix: only a red E2E level (J-1 "A") brings her back; green goes on.
  assert.deepEqual(e2eNext({ store, ticket: 'T-1', last: last({ commit: 'k2' }), ticketFm: { e2e: true } }), { go: true });
  assert.deepEqual(e2eNext({ store, ticket: 'T-1', last: last({ commit: 'k2', e2e_red: { level: 'e2e' } }), ticketFm: { e2e: true } }), { step: 'e2e', why: 'checks-e2e-failed' });
  assert.deepEqual(e2eNext({ store, ticket: 'T-1', last: last({ commit: 'k2', e2e_findings: { review: 2, round: 1, findings: [{ id: 'F1' }] } }), ticketFm: { e2e: true } }), { step: 'e2e', why: 'review-findings' });
  put(2, { result: 'written', base: 'k2', commit: 'i2', answers_review: 2, answers_round: 1 });
  assert.deepEqual(e2eNext({ store, ticket: 'T-1', last: last({ commit: 'k3', e2e_findings: { review: 2, round: 1, findings: [{ id: 'F1' }] } }), ticketFm: { e2e: true } }), { go: true });
  put(3, { result: 'app-fail', base: 'k3', commit: 'i3' });
  assert.deepEqual(e2eNext({ store, ticket: 'T-1', last: last({ commit: 'k4' }), ticketFm: { e2e: true } }), { step: 'e2e', why: 'after-fix' });
  // Not handed over: nothing to say.
  assert.deepEqual(e2eNext({ store, ticket: 'T-1', last: { outcome: 'checks-failed' }, ticketFm: { e2e: true } }), { go: true });
});

test('57-50 (F180): her written test stands only for the plan it was written for: a re-plan brings her step back, why plan-changed; the same plan goes on', () => {
  const dir = realpathSync(tempDir('e2e-plan'));
  const store = { dir, checkout: dir };
  mkdirSync(join(dir, 'e2e', 'T-1'), { recursive: true });
  writeFileSync(join(dir, 'e2e', 'T-1', 'r1.json'), JSON.stringify({ result: 'written', base: 'k1', commit: 'i1', plan_sha256: 'p1' }));
  const last = (o) => ({ outcome: 'handed-over', commit: 'k2', ...o });
  assert.deepEqual(e2eNext({ store, ticket: 'T-1', last: last({ plan_sha256: 'p1' }), ticketFm: { e2e: true } }), { go: true });
  assert.deepEqual(e2eNext({ store, ticket: 'T-1', last: last({ plan_sha256: 'p2' }), ticketFm: { e2e: true } }), { step: 'e2e', why: 'plan-changed' });
  // Her run under the new plan: it stands again.
  writeFileSync(join(dir, 'e2e', 'T-1', 'r2.json'), JSON.stringify({ result: 'written', base: 'k2', commit: 'i2', plan_sha256: 'p2' }));
  assert.deepEqual(e2eNext({ store, ticket: 'T-1', last: last({ commit: 'k3', plan_sha256: 'p2' }), ticketFm: { e2e: true } }), { go: true });
  // A build record with no plan hash (older): nothing to compare, as before.
  assert.deepEqual(e2eNext({ store, ticket: 'T-1', last: last({ commit: 'k3' }), ticketFm: { e2e: true } }), { go: true });
});

launchTest('51 T1: an e2e: true ticket goes build → checks → e2e → review; no E2E level parks qa-blocked (no-e2e-level) and the app not starting is an environment fault (52-7), with no launch', async () => {
  const f = await e2eReady();
  assert.equal(state(f).state, 'in-review');
  assert.equal(nextStep(ctx(f)).step, 'e2e');
  // The app won't start: environment, Ivy not launched.
  const none = ivy([]);
  const down = await e2e(f, { launch: none.launch, testRun: async () => ({ outcome: 'fail', id: 't-down', output: { tail: 'connection refused' } }) });
  // Unit 52 (52-7): an environment fault, no park.
  assert.equal(down.outcome, 'env-fault');
  assert.equal(down.fault.code, 'stack-down');
  assert.equal(state(f).state, 'in-review');
  assert.equal(none.calls.length, 0);
  assert.equal(e2eRuns(f).at(-1).result, 'app-down');

  // A project with no E2E level: the plan has no Kind e2e row to name, and the step parks.
  const g = await passed({ reviewed: false, extra: { 'docs/mirai/tickets/PMT-31.md': e2eTicket(true) } });
  assert.equal(nextStep(ctx(g)).step, 'e2e');
  const none2 = ivy([]);
  const r = await runE2e({ cwd: g.root, env: g.env, ticket: 'PMT-31', launchToken: mintLaunchToken(), nextToken: mintLaunchToken, testRun: up, launch: none2.launch });
  assert.equal(r.outcome, 'parked');
  assert.equal(r.park_reason, 'qa-blocked');
  assert.equal(none2.calls.length, 0);
  assert.match(readTicketStatus(g.store, 'PMT-31').status.note, /no-e2e-level/);
  assert.deepEqual(e2eRuns(g).map((e) => [e.result, e.reason]), [['no-e2e-level', 'qa-blocked']]);
});

launchTest('51 T1: an e2e: false ticket skips the step: build → checks → review', async () => {
  const f = await e2eReady({ e2e: false });
  assert.equal(nextStep(ctx(f)).step, 'review');
});

// ---- T2: her result -------------------------------------------------------------------------

launchTest('51 T2: written: each named test passed in a run of this launch; MIRAI commits her files with the trailer; the build record\'s handed commit is hers, so the review covers Kai\'s and Ivy\'s commits', async () => {
  const f = await e2eReady();
  const kai = build(f).commit;
  const i = ivy([(store, id, root) => writes(store, id, root)]);
  const r = await e2e(f, { launch: i.launch });
  assert.equal(r.outcome, 'written', r.why);
  assert.equal(i.calls[0].agent, 'mirai-qa-e2e');
  assert.equal(i.calls[0].role, 'qa');
  assert.equal(i.calls[0].step, 'e2e');
  assert.equal(i.calls[0].verifies, build(f).launch, 'on the verifier ladder against Kai\'s launch');
  // Black-box: no plan in her inputs; the testids the plan names are in e2e.json.
  assert.equal(Object.hasOwn(i.calls[0].inputs, 'plan.md'), false);
  const e2eJson = JSON.parse(i.calls[0].inputs['e2e.json']);
  assert.deepEqual(e2eJson.testids, ['team-members']);
  assert.deepEqual(e2eJson.journeys.map((j) => j.id), ['J-1']);
  // Her commit: the trailer, MIRAI as committer, only her file.
  const head = f.git('rev-parse', 'HEAD');
  assert.notEqual(head, kai);
  assert.equal(f.git('rev-parse', 'HEAD^'), kai);
  assert.match(f.git('log', '-1', '--format=%B'), /Mirai-Ticket: PMT-31/);
  assert.equal(f.git('log', '-1', '--format=%cn'), 'MIRAI');
  assert.deepEqual(f.git('diff', '--name-only', 'HEAD^', 'HEAD').split('\n'), ['e2e/tests/teams.spec.ts']);
  assert.equal(build(f).commit, head);
  assert.deepEqual(build(f).e2e, { n: 1, kai_commit: kai });
  const rec = e2eRecords(f.store, 'PMT-31').at(-1).record;
  assert.equal(rec.result, 'written');
  assert.equal(rec.base, kai);
  assert.equal(rec.commit, head);
  assert.deepEqual(rec.tests.map((t) => t.name), [TEST_NAME]);
  // The run goes on to the review, of both commits.
  assert.equal(nextStep(ctx(f)).step, 'review');
  assert.equal(state(f).state, 'in-review');
  assert.deepEqual(e2eWrittenAt(f.store, 'PMT-31', head), { n: 1, commit: head, files: ['e2e/tests/teams.spec.ts'], tests: rec.tests, journeys: ['J-1'] });
});

launchTest('51 T2: refused results: a test not named "J-n, AC-…", a run of another launch, a test that didn\'t pass; refused twice parks bad-verdict and puts the tree back', async () => {
  const ok = { e2ePaths: ['e2e/tests/**'], level: 'e2e', acs: ['AC-X.1'], journeys: ['J-1'] };
  const runs = [{ id: 't-1', name: 'e2e', outcome: 'pass', cases: [{ file: 'a.spec.ts', name: 'J-1, AC-X.1: works', outcome: 'pass' }, { file: 'a.spec.ts', name: 'J-1, AC-X.1: fails', outcome: 'fail' }] }, { id: 't-2', name: 'unit', outcome: 'pass', cases: [] }];
  const codes = (s) => {
    const c = checkE2eResult(s, { ...ok, runs, changed: ['e2e/tests/a.spec.ts'] });
    // Unit 56c (F178): the whole-result codes for her unlisted criterion tests are asserted below.
    return c.ok ? [] : c.problems.filter((p) => p.path !== '/tests').map((p) => `${p.path} ${p.code}`);
  };
  const w = (tests, extra = {}) => ({ result: 'written', summary: 's', files: ['e2e/tests/a.spec.ts'], tests, ...extra });
  assert.deepEqual(codes(w([{ file: 'e2e/tests/a.spec.ts', name: 'J-1, AC-X.1: works', run: 't-1' }])), []);
  // The failing "fails" test is hers and names AC-X.1, and her result leaves it out: refused (F178).
  const left = checkE2eResult(w([{ file: 'e2e/tests/a.spec.ts', name: 'J-1, AC-X.1: works', run: 't-1' }]), { ...ok, runs, changed: ['e2e/tests/a.spec.ts'] });
  assert.deepEqual(left.problems.map((p) => `${p.path} ${p.code}`), ['/tests not-passed']);
  assert.deepEqual(codes(w([{ file: 'e2e/tests/a.spec.ts', name: 'AC-X.1: works', run: 't-1' }])), ['/tests/0/name naming', '/tests/0/run not-in-run']);
  assert.deepEqual(codes(w([{ file: 'e2e/tests/a.spec.ts', name: 'J-2, AC-X.1: works', run: 't-1' }])), ['/tests/0/name naming', '/tests/0/run not-in-run']);
  assert.deepEqual(codes(w([{ file: 'e2e/tests/a.spec.ts', name: 'J-1, AC-X.1: works', run: 't-2' }])), ['/tests/0/run not-this-launch']);
  assert.deepEqual(codes(w([{ file: 'e2e/tests/a.spec.ts', name: 'J-1, AC-X.1: fails', run: 't-1' }])), ['/tests/0/run not-passed']);
  assert.deepEqual(codes(w([{ file: 'src/a.spec.ts', name: 'J-1, AC-X.1: works', run: 't-1' }], { files: ['src/a.spec.ts'] })), ['/files/0 outside', '/tests/0/file outside']);
  assert.deepEqual(codes({ result: 'app-fail', summary: 's', app_fail: { ac: 'AC-X.9', step: 'x', expected: 'y', actual: 'z', run: 't-1' } }), ['/app_fail/ac unknown-ac']);
  assert.deepEqual(codes({ result: 'missing-selector', summary: 's', missing_selector: [{ element: 'Done', page: '/tasks', testid: 'no spaces' }] }), ['/missing_selector/0/testid pattern']);
  assert.deepEqual(codes({ result: 'written', summary: 's', bogus: 1, files: ['e2e/tests/a.spec.ts'], tests: [{ file: 'e2e/tests/a.spec.ts', name: 'J-1, AC-X.1: works', run: 't-1' }] }), ['/bogus unknown']);
  assert.equal(E2E_SCHEMA.required.join(','), 'result,summary');

  const f = await e2eReady();
  const kai = build(f).commit;
  const bad = (store, id, root) => ({ ...writes(store, id, root), tests: [{ file: 'e2e/tests/teams.spec.ts', name: 'renamed team: members stay', run: 't-none' }] });
  const i = ivy([bad, bad]);
  const r = await e2e(f, { launch: i.launch });
  assert.equal(r.outcome, 'parked');
  assert.equal(r.park_reason, 'bad-verdict');
  assert.equal(i.calls.length, 2);
  assert.ok(i.calls[1].inputs['problems.json'], 'the retry is told why');
  assert.equal(f.git('rev-parse', 'HEAD'), kai);
  assert.equal(f.git('status', '--porcelain'), '', 'her files were taken back');
  assert.equal(e2eRuns(f).at(-1).result, 'bad-result');
});

launchTest('51 T3: MIRAI\'s own reading of her change: a file outside the E2E paths parks scope, nothing committed', async () => {
  const f = await e2eReady();
  const kai = build(f).commit;
  const i = ivy([(store, id, root) => {
    writeFileSync(join(root, 'app', 'Team.php'), '<?php\n// Ivy edits the app\n');
    return writes(store, id, root);
  }]);
  const r = await e2e(f, { launch: i.launch });
  assert.equal(r.outcome, 'parked');
  assert.equal(r.park_reason, 'scope');
  assert.match(r.why, /app\/Team\.php/);
  assert.equal(f.git('rev-parse', 'HEAD'), kai);
});

// ---- T5: findings ---------------------------------------------------------------------------

launchTest('51 T5: app-fail goes to Kai as a finding (source qa, kind app-fail), her failing test committed; his fix round counts in the review\'s budget; after it, the checks, then her step again', async () => {
  const f = await e2eReady();
  const kai = build(f).commit;
  const appFail = (store, id, root) => {
    const w = writes(store, id, root, { outcome: 'fail' });
    return { result: 'app-fail', summary: 'the members list is empty after a rename', app_fail: { ac: 'AC-PMT-31.1', step: 'open the renamed team', expected: 'its 3 members', actual: 'an empty list', run: w.tests[0].run } };
  };
  const i = ivy([appFail]);
  const r = await e2e(f, { launch: i.launch });
  assert.equal(r.outcome, 'fail', r.why);
  assert.equal(state(f).state, 'in-progress');
  assert.notEqual(f.git('rev-parse', 'HEAD'), kai, 'her failing test is committed');
  const from = fixFrom(f.store, 'PMT-31', build(f));
  assert.equal(from.e2e, 1);
  assert.equal(from.findings[0].source, 'qa');
  assert.equal(from.findings[0].kind, 'app-fail');
  assert.equal(from.findings[0].symbol, 'AC-PMT-31.1');
  assert.equal(e2eStart(f.store, 'PMT-31', build(f)).commit, f.git('rev-parse', 'HEAD'));
  // Kai's round: his findings.json carries hers; a round used; the E2E level red (her test) doesn't
  // stop his handover on an e2e: true ticket (J-1); then her step again.
  const before = readLoop(f.store, 'PMT-31').rounds_used;
  const claude = (await import('../proofs/fixture.js')).claudeWith([{ status: 'done', summary: 'fixed the members query', replies: [{ id: 'E2E-1', outcome: 'fixed' }] }], ['printf "// fixed\\n" >> app/Team.php']);
  const failingE2e = async (o) => (o.name === 'e2e' ? { outcome: 'fail', id: 't-e2e', tests: { total: 1, passed: 0, failed: 1, errors: 0, skipped: 0 }, failing: [{ id: 'teams.spec.ts::x', kind: 'assertion', message: 'empty' }] } : passing(o));
  const fx = await runFix({ cwd: f.root, env: f.env, ticket: 'PMT-31', nextToken: mintLaunchToken, launchOptions: watch(claude), testRun: failingE2e });
  assert.equal(fx.outcome, 'handed-over', fx.why);
  assert.equal(readLoop(f.store, 'PMT-31').rounds_used, before + 1);
  assert.ok(build(f).e2e_red, 'the red E2E level is recorded for her');
  assert.equal(nextStep(ctx(f)).step, 'e2e');
  assert.equal(nextStep(ctx(f)).why, 'after-fix', 'her step again, after his fix');

  // missing-selector, MIRAI's reading.
  const ms = e2eFindings({ result: 'missing-selector', missing_selector: [{ element: 'the Done button', page: '/tasks', testid: 'task-done' }] }, { ticket: 'PMT-31' });
  assert.equal(ms[0].kind, 'missing-selector');
  assert.equal(ms[0].source, 'qa');
  assert.match(ms[0].claim, /data-testid="task-done"/);
});

launchTest('51 T5: Rex\'s findings split by file: the test\'s to Ivy, the code\'s (or no file) to Kai; with only hers, no Kai launch, one round counted, then her step with his findings; her dispute parks disputed, in an autonomous run it is the judge\'s (F382)', async () => {
  const split = splitFindings([{ id: 'F1', file: 'e2e/tests/teams.spec.ts' }, { id: 'F2', file: 'app/Team.php' }, { id: 'F3', file: null }], ['e2e/tests/**']);
  assert.deepEqual(split.ivy.map((x) => x.id), ['F1']);
  assert.deepEqual(split.kai.map((x) => x.id), ['F2', 'F3']);
  assert.deepEqual(splitFindings([{ id: 'F1', file: 'e2e/tests/a.ts' }], []).kai.map((x) => x.id), ['F1'], 'no E2E paths: all Kai\'s');
  assert.match(reviewPrompt({ ticket: 'T', round: 1, e2ePaths: ['e2e/tests/**'] }), /end-to-end test, which Ivy \(mirai-qa-e2e\) wrote/);
  assert.doesNotMatch(reviewPrompt({ ticket: 'T', round: 1 }), /end-to-end test, which/);

  // Ivy's test written, then Rex's review with one blocking finding, on her test only.
  const f = await e2eReady({ autonomous: true });
  await e2e(f, { launch: ivy([(store, id, root) => writes(store, id, root)]).launch });
  const head = f.git('rev-parse', 'HEAD');
  const { runReview } = await import('../../src/agent/review.js');
  const { claudeWith } = await import('../proofs/fixture.js');
  const finding = { id: 'F1', severity: 'blocking', category: 'convention', file: 'e2e/tests/teams.spec.ts', line: 1, symbol: 'Teams', basis: { kind: 'ac', ref: 'AC-PMT-31.1' }, claim: 'a CSS path selector, not a data-testid' };
  const rex = claudeWith([{ verdict: 'changes', findings: [finding] }]);
  const rv = await runReview({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchToken: mintLaunchToken(), launchOptions: watch(rex) });
  assert.equal(rv.outcome, 'changes', rv.why);
  const before = readLoop(f.store, 'PMT-31').rounds_used;
  const kaiClaude = claudeWith([]);
  const fx = await runFix({ cwd: f.root, env: f.env, ticket: 'PMT-31', nextToken: mintLaunchToken, launchOptions: watch(kaiClaude), testRun: passing });
  assert.equal(fx.outcome, 'handed-over', fx.why);
  assert.equal(fx.rounds[0].to, 'e2e');
  assert.equal(readLoop(f.store, 'PMT-31').rounds_used, before + 1, 'one round');
  assert.equal(f.git('rev-parse', 'HEAD'), head, 'no launch of Kai\'s, nothing new');
  assert.deepEqual(build(f).e2e_findings.findings.map((x) => x.id), ['F1']);
  assert.deepEqual(nextStep(ctx(f)), { step: 'e2e', branch: build(f).branch, why: 'review-findings' });
  const pending = build(f).e2e_findings;
  // Her step gets his finding, and disputes it: in an autonomous run no park, and the judge is next (F382).
  const disputes = () => ivy([(store, id, root) => ({ ...writes(store, id, root), replies: [{ id: 'F1', outcome: 'disputed', reason: 'getByTestId is used; the line names a describe block' }] })]);
  const r2 = await withRun({ cwd: f.root, env: f.env }, async ({ store, runId }) => {
    startRun(store, { runId, preset: 'autonomous' });
    return await e2e(f, { launch: disputes().launch, run: { store, runId } });
  });
  assert.equal(r2.outcome, 'written', r2.why);
  assert.equal(state(f).state, 'in-review');
  assert.deepEqual(nextStep(ctx(f)), { step: 'judge', branch: build(f).branch });
  // The same outside one: parked disputed.
  keepBuild(f.store, 'PMT-31', { ...build(f), e2e_findings: { ...pending, round: (pending.round ?? 0) + 1 } });
  const i = disputes();
  const r = await e2e(f, { launch: i.launch });
  assert.deepEqual(JSON.parse(i.calls[0].inputs['findings.json']).findings.map((x) => x.id), ['F1']);
  assert.equal(r.outcome, 'parked');
  assert.equal(r.park_reason, 'disputed');
  assert.equal(state(f).park_reason, 'disputed');
});

// ---- T6: J-1 (built on the recommendation A) ------------------------------------------------

test('51 T6: J-1: an E2E-only failure on an e2e: true ticket hands over (recorded for Ivy); another level\'s failure still stops', () => {
  const run = (name, verdict) => ({ name, verdict, fresh: verdict === 'fail' ? [`${name}::x`] : [], why: verdict === 'fail' ? 'a new failure' : null });
  assert.deepEqual(e2eOnlyRed({ verdict: 'fail', runs: [run('unit', 'pass'), run('e2e', 'fail')] }, 'e2e'), { level: 'e2e', fresh: ['e2e::x'], why: 'a new failure' });
  assert.equal(e2eOnlyRed({ verdict: 'fail', runs: [run('unit', 'fail'), run('e2e', 'fail')] }, 'e2e'), null);
  assert.equal(e2eOnlyRed({ verdict: 'fail', runs: [run('unit', 'unknown'), run('e2e', 'fail')] }, 'e2e'), null);
  assert.equal(e2eOnlyRed({ verdict: 'pass', runs: [run('e2e', 'pass')] }, 'e2e'), null);
  assert.equal(e2eOnlyRed({ verdict: 'fail', runs: [run('e2e', 'fail')] }, null), null);
});

launchTest('51 T6: J-1: on an e2e: false ticket, Kai\'s blocked "the journey changed" after an E2E-only failure parks qa-blocked (e2e-flag)', async () => {
  const { approvedTicket, claudeWith } = await import('../proofs/fixture.js');
  assert.ok(approvedTicket);
  const f = await passed({ reviewed: false, config: E2E_CONFIG, extra: EXTRA(false), plan: PLAN_TEXT, baseline: BASE });
  // Kai's last step ended with the E2E level red (MIRAI's checks), as a build would.
  const last = build(f);
  const runs = [{ name: 'unit', verdict: 'pass' }, { name: 'feature', verdict: 'pass' }, { name: 'e2e', verdict: 'fail', fresh: ['teams.spec.ts::J-1'], why: 'a new failure', failing: [] }];
  const { keepBuild } = await import('../../src/agent/build.js');
  keepBuild(f.store, 'PMT-31', { ...last, outcome: 'checks-failed', tests: { verdict: 'fail', runs } });
  const { writeTicketStatus } = await import('../../src/store/tickets.js');
  const { move } = await import('../../src/status/move.js');
  const { TICKET } = await import('../../src/status/machines.js');
  const cur = state(f);
  move(TICKET, 'in-review', 'in-progress', { by: 'script', item: 'PMT-31' });
  writeTicketStatus(f.store, { ticket: 'PMT-31', state: 'in-progress' }, { expectSeq: cur.seq });
  const claude = claudeWith([{ status: 'blocked', summary: 'nothing changed', blocked_reason: 'the journey changed on purpose: the test checks the old flow' }]);
  const fx = await runFix({ cwd: f.root, env: f.env, ticket: 'PMT-31', nextToken: mintLaunchToken, launchOptions: watch(claude), testRun: passing });
  assert.equal(fx.outcome, 'parked', fx.why);
  assert.equal(fx.park_reason, 'qa-blocked');
  assert.equal(fx.cause, 'e2e-flag');
  assert.equal(state(f).park_reason, 'qa-blocked');
  assert.match(state(f).note, /e2e-flag/);
  assert.match(parkingNote({ reason: 'qa-blocked', cause: 'no-e2e-level' }), /no-e2e-level/);
});

// ---- T8: journeys ---------------------------------------------------------------------------

launchTest('51 T8: journeys: a proposal in her E2E result and in a version-3 QA verdict shows in the inbox under FYI; the "none yet" line\'s FYI names the file; nothing writes a context file', async () => {
  const f = await e2eReady();
  const journeysBefore = readFileSync(join(f.root, '.mirai', 'context', 'journeys.md'), 'utf8');
  const i = ivy([(store, id, root) => ({ ...writes(store, id, root), journey_proposals: [{ name: 'Archive a team', steps: ['Open Teams', 'Archive one'], why: 'admins do it weekly' }] })]);
  assert.equal((await e2e(f, { launch: i.launch })).outcome, 'written');
  // A version-3 QA verdict with a proposal of its own.
  mkdirSync(join(f.store.dir, 'qa', 'PMT-31'), { recursive: true });
  writeFileSync(join(f.store.dir, 'qa', 'PMT-31', 'r1.json'), JSON.stringify({ schema: 1, ticket: 'PMT-31', qa: 1, outcome: 'pass', verdict: { verdict: 'pass', acs: [], issues: [], journey_proposals: [{ name: 'Invite a member', steps: ['Open Team', 'Invite'], why: 'growth' }] } }));
  const notes = journeyNotes(f.store, [{ ticket: 'PMT-31', state: 'in-review' }]);
  const kinds = notes.map((n) => `${n.kind}: ${n.text}`);
  assert.ok(kinds.some((k) => k.startsWith('journey-proposal: a new critical journey proposed: "Archive')), kinds.join('\n'));
  assert.ok(kinds.some((k) => k.startsWith('journey-proposal: a new critical journey proposed: "Invite')), kinds.join('\n'));
  const named = notes.find((n) => n.kind === 'journey-test');
  assert.match(named.text, /J-1's "E2E test:" line reads none yet.*e2e\/tests\/teams\.spec\.ts/);
  assert.match(named.text, /mirai approve --file \.mirai\/context\/journeys\.md/);
  const inbox = await collectInbox({ cwd: f.root, env: f.env, redTeam: async () => ({ state: 'green' }) });
  assert.ok(inbox.fyi.some((x) => x.kind === 'journey-proposal'));
  assert.equal(readFileSync(join(f.root, '.mirai', 'context', 'journeys.md'), 'utf8'), journeysBefore);
  assert.deepEqual(journeySections(JOURNEYS)['J-1'].test, null);
  assert.deepEqual(planTestIds(E2E_PLAN), ['team-members']);
  // The review of F349: a whole value or none, and a removed element asks nothing.
  assert.deepEqual(planTestIds('data-testid="filter.status" data-testid="nav/home" data-testid="row:id"\n| `a.tsx` | data-testid="gone" | remove |\n| `a.tsx` | data-testid="old" | `read` |'), ['filter.status', 'nav/home', 'row:id']);
  // F349 (SAMPLE-638): a row that is only read, and a name with a part that changes, ask nothing of the test.
  assert.deepEqual(planTestIds('| `a.tsx` | `data-testid="task-list"`, `data-testid="task-<id>"` | read |\n| `b.tsx` | `data-testid="row-<id>"`, `data-testid="row${n}"`, `data-testid="add-form"` | change |\n- [ ] render `<p data-testid="task-progress">`'), ['add-form', 'task-progress']);
});

// ---- T9: what's logged and shown ------------------------------------------------------------

launchTest('51 T9: e2e_run and its fields; mirai report --qa\'s E2E rows; mirai trace\'s e2e line names Ivy\'s run; mirai show lists the E2E runs before the reviews', async () => {
  const f = await e2eReady();
  await e2e(f, { launch: ivy([(store, id, root) => writes(store, id, root)]).launch });
  const line = e2eRuns(f).at(-1);
  assert.equal(line.by, 'script');
  for (const k of ['ticket', 'run_id', 'round', 'rerun', 'ticket_type', 'result', 'journeys', 'files', 'tests', 'why', 'findings_in', 'journey_proposals', 'launch', 'launches']) assert.ok(Object.hasOwn(line, k), k);
  assert.deepEqual([line.result, line.why, line.round, line.tests, line.journeys, line.files], ['written', 'new', 1, 1, ['J-1'], ['e2e/tests/teams.spec.ts']]);
  const s = qaSummary({ events: readJournal(f.store).events, store: f.store });
  assert.equal(s.e2e[0].results.written, 1);
  assert.match(qaSummaryText(s), /E2E on story: 1 run \(0 re-runs\) on 1 ticket, 1 test written/);
  assert.equal(qaSummary({ events: [] }).e2e, undefined, 'no E2E run: the report as before');
  // trace: the e2e link names who wrote the test.
  const t = traceTicket({ ticket: { fm: { id: 'PMT-31', e2e: true }, text: '- AC-PMT-31.1: a\n- AC-PMT-31.2: b\nJourney J-1\n' }, journeys: JOURNEYS, cases: [{ level: 'e2e', id: `teams.spec.ts::${TEST_NAME}`, file: 'teams.spec.ts', name: TEST_NAME, outcome: 'pass' }, { level: 'feature', id: 'x::AC-PMT-31.1: a', file: 'x', name: 'AC-PMT-31.1: a', outcome: 'pass' }, { level: 'feature', id: 'x::AC-PMT-31.2: b', file: 'x', name: 'AC-PMT-31.2: b', outcome: 'pass' }], e2e: { n: 1, files: ['e2e/tests/teams.spec.ts'] } });
  const link = t.links.find((l) => l.from === 'PMT-31 (e2e)');
  assert.equal(link.by, 'mirai-qa-e2e (E2E run 1)');
  assert.ok(traceLines(t).some((l) => /written by mirai-qa-e2e \(E2E run 1\)/.test(l)));
  const d = showData({ cwd: f.root, env: f.env, ticket: 'PMT-31' });
  assert.equal(d.e2e[0].result, 'written');
  const text = showText(d);
  assert.match(text, /E2E 1 {6}WRITTEN/);
  assert.match(text, /test {2}J-1, AC-PMT-31\.1, AC-PMT-31\.2: a renamed team keeps its members/);
  assert.ok(existsSync(e2ePath(f.store, 'PMT-31', 1)));
});

// ---- After P1's run 2 (2026-12-01): the launcher's own scope check, not stubbed ----------------

launchTest('51 T3: the real launch\'s after-launch scope check: under Ivy\'s E2E template her role (qa, read-only) may change e2e_paths and nothing else', async () => {
  const { scopeRole } = await import('../../src/agent/run.js');
  const role = { name: 'qa', mode: 'read-only', may_write: { paths: [] } };
  assert.equal(scopeRole(role, { e2e: null }), role, 'no other template widens');
  assert.deepEqual(scopeRole(role, { e2e: { write: ['e2e/tests'] } }).may_write.paths, ['e2e/tests/**']);

  const { claudeWith } = await import('../proofs/fixture.js');
  const result = { result: 'written', summary: 's', files: ['e2e/tests/teams.spec.ts'], tests: [{ file: 'e2e/tests/teams.spec.ts', name: TEST_NAME, run: 't-none' }] };
  // Her write under e2e/tests: the launcher lets it through (each launch ends ok); her result, naming
  // no run of hers, is then refused by the E2E step's own check, twice: bad-verdict, the tree put back.
  const f = await e2eReady();
  const kai = build(f).commit;
  const writeE2e = 'mkdir -p e2e/tests && printf "test(1)\\n" > e2e/tests/teams.spec.ts';
  const ok = await e2e(f, { launchOptions: watch(claudeWith([result, result], [writeE2e, writeE2e])) });
  assert.equal(ok.outcome, 'parked', ok.why);
  assert.equal(ok.park_reason, 'bad-verdict', ok.why);
  assert.deepEqual(ok.launches.map((l) => l.outcome), ['ok', 'ok'], JSON.stringify(ok.launches));
  assert.equal(f.git('rev-parse', 'HEAD'), kai);
  assert.equal(f.git('status', '--porcelain'), '');
  // A write outside them: the launcher refuses it (role qa), and the step parks scope, files left.
  const g = await e2eReady();
  const out = await e2e(g, { launchOptions: watch(claudeWith([result], ['printf "// x\\n" >> app/Team.php'])) });
  assert.equal(out.outcome, 'parked', out.why);
  assert.equal(out.park_reason, 'scope');
  assert.match(out.why, /app\/Team\.php/);
});

launchTest('51 T5: Q-8 "A" (P6 run 2): a written test must use every data-testid the plan names; one the app lacks is missing-selector, never a fallback selector', async () => {
  const ok = { e2ePaths: ['e2e/tests/**'], level: 'e2e', acs: ['AC-X.1'], journeys: ['J-1'], runs: [{ id: 't-1', name: 'e2e', cases: [{ file: 'a.spec.ts', name: 'J-1, AC-X.1: w', outcome: 'pass' }] }], changed: ['e2e/tests/a.spec.ts'], testids: ['task-done'] };
  const w = { result: 'written', summary: 's', files: ['e2e/tests/a.spec.ts'], tests: [{ file: 'e2e/tests/a.spec.ts', name: 'J-1, AC-X.1: w', run: 't-1' }] };
  const fallback = checkE2eResult(w, { ...ok, contents: { 'e2e/tests/a.spec.ts': "await page.getByRole('checkbox', { name: 'Done: Buy milk' }).check();" } });
  assert.deepEqual(fallback.problems.map((p) => p.code), ['testid-unused']);
  assert.ok(checkE2eResult(w, { ...ok, contents: { 'e2e/tests/a.spec.ts': "await page.getByTestId('task-done').check();" } }).ok);
  // Through the step (her launch stood in, MIRAI's check real): a fallback twice parks bad-verdict.
  const f = await e2eReady();
  const fall = (store, id, root) => {
    const r = writes(store, id, root);
    writeFileSync(join(root, 'e2e/tests/teams.spec.ts'), `test('${TEST_NAME}', async ({ page }) => { await page.getByRole('list').isVisible(); });\n`);
    return r;
  };
  const i = ivy([fall, fall]);
  const r = await e2e(f, { launch: i.launch });
  assert.equal(r.park_reason, 'bad-verdict');
  assert.match(JSON.parse(i.calls[1].inputs['problems.json']).problems[0].reason, /data-testid="team-members"/);
  assert.equal(state(f).cause, 'e2e:bad-verdict:testid-unused');
  assert.equal(state(f).own_check, undefined);
  // F349: refused the same way again after a retry: likely MIRAI's own check, kept with what ran.
  sessionRetry(f.store, 'PMT-31', { env: f.env });
  assert.equal((await e2e(f, { launch: ivy([fall, fall]).launch })).park_reason, 'bad-verdict');
  assert.equal(state(f).own_check, true);
  assert.match(state(f).note, /^Likely MIRAI's own check.*testid-unused.*data-testid="team-members".*the e2e level, launch /);
});

test('51 T9 (P1 run 5): trace finds a Kind e2e row\'s test by its journey and ACs, in whatever file Ivy wrote it, as the runner names it from its report folder', () => {
  const ticket = { fm: { id: 'PMT-31', e2e: true }, text: '- AC-PMT-31.1: a\n- AC-PMT-31.2: b\nJourney J-1\n' };
  const e2eCase = (file, name, outcome = 'pass') => ({ level: 'e2e', id: `${file}::Teams › ${name}`, file, name: `Teams › ${name}`, outcome });
  const missFor = (cases) => traceTicket({ ticket, plan: E2E_PLAN, journeys: JOURNEYS, cases }).missing.filter((m) => /teams\.spec\.ts/.test(m.what)).map((m) => m.what);
  assert.deepEqual(missFor([e2eCase('smoke.spec.ts', TEST_NAME)]), [], 'another file, the report folder\'s path: found');
  assert.match(missFor([e2eCase('smoke.spec.ts', 'J-2, AC-PMT-31.1: another journey')])[0] ?? '', /isn't in the gate's results/);
  assert.match(missFor([e2eCase('smoke.spec.ts', TEST_NAME, 'fail')])[0] ?? '', /didn't pass/);
});
