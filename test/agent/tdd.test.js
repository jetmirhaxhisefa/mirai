import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { existsSync, readFileSync, realpathSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

import { buildRecordPath, namesFile, runBuild } from '../../src/agent/build.js';
import { runFix } from '../../src/agent/fix.js';
import { afterStep } from '../../src/run/drive.js';
import { runReview } from '../../src/agent/review.js';
import { readConfirmedRed, readUnlocks, unlockFor } from '../../src/agent/unlock.js';
import { packetData, packetText } from '../../src/review/packet.js';
import { renderMrDescription } from '../../src/reports/render.js';
import { describeTicket } from '../../src/ship/describe.js';
import { gateFor, planPath, runPlan } from '../../src/agent/plan.js';
import { mintLaunchToken } from '../../src/agent/requests.js';
import { withRun } from '../../src/agent/run.js';
import { floorGuard, rowVerdict, testRows, redRows, tddOf, markersOf } from '../../src/agent/tdd.js';
import { writeBaseline } from '../../src/baseline/store.js';
import { main } from '../../src/cli/main.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { REGISTRY_DIR } from '../../src/cli/commands/lint.js';
import { loadRegistry } from '../../src/config/registry.js';
import { lintText } from '../../src/lint/lint.js';
import { tddEvidence } from '../../src/proofs/record.js';
import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { loadSigner } from '../../src/sign/signer.js';
import { writeToken } from '../../src/sign/token.js';
import { commitOf } from '../../src/store/git.js';
import { openStore } from '../../src/store/home.js';
import { readRunLog, runIds } from '../../src/store/run-log.js';
import { readTicketStatus } from '../../src/store/tickets.js';
import { newPlansOf } from '../../src/store/attempt.js';
import { appendEvent, readJournal } from '../../src/store/journal.js';
import { readReplaceTests } from '../../src/agent/replace-tests.js';
import { showData, showText } from '../../src/run/show.js';
import { snapshot } from '../../src/trust/snapshot.js';
import { installed, tempDir } from '../tests/run-fixture.js';
import { needsTest } from '../helpers/needs.js';
import { veraBefore } from '../helpers/vera.js';

// Unit 30a: tests of macOS-only code, left out (and listed) where it can't run.
const launchTest = needsTest('macos', 'an agent launch: its scratch folder is macOS\'s /private/tmp (src/launch/strict.js; P01)');

// Unit 23: test-first, proven. A stand-in `claude` (with sessions, as 21c's), a stand-in test run,
// no model.

const TOKEN = `sk-ant-oat01-${'Td3_-k'.repeat(16)}`;
const green = async () => ({ state: 'green', blocker_seen: null, changed: [] });
// The registry's example plan: one characterization row (unit), three red rows (feature).
const PLAN = readFileSync(join(REGISTRY_DIR, 'examples', 'plan.md'), 'utf8');
const CONFIG = '\n[[testing.levels]]\nname = "unit"\ncommand = ["run-tests"]\nservice = "app"\n\n[[testing.levels]]\nname = "feature"\ncommand = ["run-tests"]\nservice = "app"\n\n[compose]\nfiles = ["compose.yml"]\nenv_file = ".env.test"\n';
const doc = (fm, body) => `---\n${Object.entries(fm).map(([k, v]) => `${k}: ${Array.isArray(v) ? `[${v.join(', ')}]` : v}`).join('\n')}\n---\n${body}`;
const ticket = (tdd) => doc({ id: 'PMT-31', type: 'story', template: 'story@v1', repo: '"."', risk: 'normal', size: 'M', verify: '"Rename a team on staging."', tdd },
  '# Renaming a team hides its members\n\n## Acceptance criteria\n\n- AC-PMT-31.1: the members stay after a rename\n- AC-PMT-31.2: the old slug redirects\n');
const EXISTING = '<?php\nclass RenameTeamTest {\n  public function test_keeps_name() { $this->assertSame("a", "a"); }\n}\n';
const files = (tdd) => ({ 'docs/mirai/tickets/PMT-31.md': ticket(tdd), 'package.json': '{\n  "name": "app"\n}\n', 'app/Team.php': '<?php\n', 'tests/Unit/RenameTeamTest.php': EXISTING, 'tests/Feature/.gitkeep': '' });
const PASSED = { state: 'pass', known_failures: [], tests: { total: 3, skipped: 0 } };

async function tty(argv, { cwd, env }, answers) {
  // Unit 42 (Jet's answer 3): a lone ticket's approval needs Vera's result; these tests aren't about her.
  veraBefore(argv, { cwd, env });
  let out = '';
  let err = '';
  const stdin = Readable.from([`${answers.join('\n')}\n`]);
  stdin.isTTY = true;
  const code = await main(argv, { stdin, stdout: { isTTY: true, write: (s) => (out += s) }, stderr: { write: (s) => (err += s) }, env, cwd });
  return { code, out, err };
}

// A stand-in claude answering each launch with the next result after running `before[n]`, keeping
// its session like Claude Code (so a resume shows as --resume <id>), and copying red.json.
function claudeSessions(results, before = []) {
  const dir = realpathSync(tempDir('claude'));
  results.forEach((r, i) => {
    writeFileSync(join(dir, `r${i}.json`), `${JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 4, usage: { input_tokens: 5, output_tokens: 6 }, result: 'done', structured_output: r })}\n`);
    writeFileSync(join(dir, `b${i}.sh`), `${before[i] ?? ':'}\n`);
  });
  writeFileSync(join(dir, 'n'), '0');
  const path = join(dir, 'claude');
  writeFileSync(path, `#!/bin/sh
if [ "$1" = "--version" ]; then echo "2.1.316 (Claude Code)"; exit 0; fi
n=$(cat ${dir}/n); echo $((n+1)) > ${dir}/n
for a in "$@"; do printf '%s\\n' "$a"; done > ${dir}/args$n
sid=0000000a-0000-4000-8000-00000000000$n
prev=$(sed -n '/^--resume$/{n;p;}' ${dir}/args$n)
if [ -n "$prev" ] && [ -f "$CLAUDE_CONFIG_DIR/projects/p/$prev.jsonl" ]; then sid=$prev; fi
mkdir -p "$CLAUDE_CONFIG_DIR/projects/p" && echo "{\\"launch\\":$n}" >> "$CLAUDE_CONFIG_DIR/projects/p/$sid.jsonl"
inputs=$(sed -n '/^--add-dir$/{n;p;}' ${dir}/args$n)
[ -f "$inputs/red.json" ] && cp "$inputs/red.json" ${dir}/red$n.json
[ -f "$inputs/test-unlocks.json" ] && cp "$inputs/test-unlocks.json" ${dir}/unlocks$n.json
. ${dir}/b$n.sh
echo '{"type":"system","subtype":"init","permissionMode":"dontAsk","session_id":"'$sid'"}'
prev=; for a in "$@"; do if [ "$prev" = "--add-dir" ]; then for f in "$a"/*; do [ -f "$f" ] && printf '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t","name":"Read","input":{"file_path":"%s"}}]}}\\n' "$f"; done; fi; prev=$a; done
cat ${dir}/r$n.json
`, { mode: 0o755 });
  const read = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : null);
  return { path, unlocks: (n) => JSON.parse(read(`unlocks${n}.json`) ?? 'null'), args: (n) => readFileSync(join(dir, `args${n}`), 'utf8').split('\n'), red: (n) => JSON.parse(read(`red${n}.json`) ?? 'null'), launches: () => Number(readFileSync(join(dir, 'n'), 'utf8')) };
}
const watch = (claude) => ({ claude: claude.path, status: green, check: () => [] });

// A repo with the ticket and its plan approved, ready to build.
async function ready({ tdd = 'auto', plan = PLAN, config = CONFIG, checks = {} } = {}) {
  const f = installed({ config, files: files(tdd) });
  const key = createKeyPair(f.env);
  writePublicKeyFile(f.root, key.keyId, key.publicPem);
  writeToken(f.env, TOKEN);
  writeFileSync(join(f.home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "Test Author"\nauthor_email = "author@example.com"\n', { mode: 0o600 });
  f.git('add', '-A');
  f.git('commit', '-qm', 'key');
  const io = { cwd: f.root, env: f.env };
  assert.equal((await tty(['approve', 'PMT-31', '--file', 'docs/mirai/tickets/PMT-31.md'], io, ['a', 'PMT-31'])).code, EXIT.OK);
  const sessions = claudeSessions([{ plan }]);
  const r = await runPlan({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchTokens: [mintLaunchToken(), mintLaunchToken()], launchOptions: watch(sessions) });
  assert.equal(r.outcome, 'waiting', JSON.stringify(r.problems));
  assert.equal((await tty(['approve', 'PMT-31', '--plan'], io, ['a', 'PMT-31'])).code, EXIT.OK);
  const store = openStore(io);
  writeBaseline(store, { schema_version: 1, sha: snapshot(io).baseSha, levels: { unit: PASSED, feature: PASSED, ...checks } }, loadSigner(f.env, store));
  return { ...f, store };
}
const build = (f, claude, testRun) => runBuild({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchToken: mintLaunchToken(), nextToken: mintLaunchToken, launchOptions: watch(claude), testRun });

const RED_IDS = ['tests/Feature/TeamRenameTest.php::test_members_stay', 'tests/Feature/TeamRenameTest.php::test_old_slug_redirects', 'tests/Feature/TeamRenameTest.php::test_two_renames'];
// A stand-in test run: a whole level passes (its cases in `caseFiles`); a red row's run answers
// `red(id)` (default: fails by an assertion); the characterization file passes.
function runner({ red = () => 'assertion', caseFiles = ['tests/Unit/RenameTeamTest.php', 'tests/Feature/TeamRenameTest.php'] } = {}) {
  const calls = [];
  const fn = async ({ name, path = null, test: id = null }) => {
    calls.push({ name, path, test: id });
    if (path === null && id === null) return { outcome: 'pass', id: `t-${name}`, tests: { total: 3, passed: 3, failed: 0, errors: 0, skipped: 0 }, case_files: caseFiles };
    if (path === 'tests/Unit/RenameTeamTest.php') return { outcome: 'pass', id: 't-char', tests: { total: 1, passed: 1, failed: 0, errors: 0, skipped: 0 }, failing: [], case_files: [path] };
    const v = red(id);
    if (v === 'passes') return { outcome: 'pass', id: 't-red', tests: { total: 1, passed: 1, failed: 0, errors: 0, skipped: 0 }, failing: [], case_files: [id.split('::')[0]] };
    return { outcome: 'fail', id: 't-red', tests: { total: 1, passed: 0, failed: 1, errors: 0, skipped: 0 }, failing: [{ id, kind: v, message: v === 'assertion' ? 'Failed asserting that 0 matches expected 2.' : 'Call to undefined method' }], case_files: [id.split('::')[0]] };
  };
  return Object.assign(fn, { calls });
}
const RED = { status: 'red', summary: 'Wrote the three red tests and a stub for TeamSlugRedirect::handle.' };
const DONE = { status: 'done', summary: 'Implemented the redirect.' };
const writeRedTests = 'mkdir -p tests/Feature && printf "<?php\\nclass TeamRenameTest {\\n  public function test_members_stay() { $this->assertSame(2, 0); }\\n}\\n" > tests/Feature/TeamRenameTest.php && echo "// stub" >> app/Team.php';
const writeCode = 'echo "// the code" >> app/Team.php';

test('23: the rows and their verdicts: an assertion is red, an error or nothing found is the wrong reason, a pass passes already', () => {
  const rows = testRows(PLAN);
  assert.deepEqual(rows.map((r) => r.kind), ['characterization', 'red', 'red', 'red']);
  assert.equal(rows[1].path, 'tests/Feature/TeamRenameTest.php');
  assert.equal(rows[1].name, 'test_members_stay');
  assert.equal(redRows(rows, 'after').length, 0, 'tdd: after has no red check');
  assert.equal(redRows(rows, 'auto').length, 4);
  assert.equal(tddOf({ tdd: 'first' }, {}), 'first');
  const red = rows[1];
  const fail = (kind) => ({ outcome: 'fail', tests: { passed: 0 }, failing: [{ id: red.id, kind, message: 'm' }] });
  assert.equal(rowVerdict(red, fail('assertion')).verdict, 'ok');
  assert.equal(rowVerdict(red, fail('load')).verdict, 'wrong-reason');
  assert.equal(rowVerdict(red, fail('not-found')).verdict, 'wrong-reason');
  assert.equal(rowVerdict(red, fail('error')).verdict, 'wrong-reason');
  assert.equal(rowVerdict(red, { outcome: 'pass', tests: { passed: 1 }, failing: [] }).verdict, 'passes');
  assert.equal(rowVerdict(red, { outcome: 'env-fault', message: 'docker' }).verdict, 'unknown');
  // A known failure of the baseline isn't the row's.
  assert.equal(rowVerdict(red, fail('error'), new Set([red.id])).verdict, 'passes');
  const ch = rows[0];
  assert.equal(rowVerdict(ch, { outcome: 'pass', tests: { passed: 2 }, failing: [] }).verdict, 'ok');
  assert.equal(rowVerdict(ch, { outcome: 'fail', tests: { passed: 0 }, failing: [{ kind: 'assertion', message: 'x' }] }).verdict, 'fails');
  // `after: <reason>`.
  const after = testRows(PLAN.replace('| feature | red |', '| feature | after: a redirect is glue |'));
  assert.deepEqual([after[1].kind, after[1].reason], ['after', 'a redirect is glue']);
});

test('23: the plan lint: test-change rows, a bug needs a red row, new logic needs a red row or a reason; a test-change brings the plan to you', () => {
  const registry = loadRegistry(REGISTRY_DIR);
  const project = { levels: ['unit', 'feature'] };
  const codes = (text) => lintText(text, { source: 'tickets/PMT-31/plan.md', registry, project }).filter((p) => p.severity === 'error').map((p) => `${p.code}: ${p.reason}`);
  const auto = PLAN.replace('tdd: first', 'tdd: auto');
  assert.deepEqual(codes(auto), []);
  // A bug's plan with no red row.
  const bug = auto.replace('round: 1', 'round: 1\nticket_type: bug').replace(/\| red \|$/gm, '| after: no |');
  assert.ok(codes(bug).some((c) => c.startsWith('plan-tdd: a bug')), codes(bug).join('\n'));
  // An after row for new code with no reason.
  const noReason = auto.replace(/\| red \|$/gm, '| after |');
  assert.ok(codes(noReason).some((c) => c.startsWith('plan-tdd:') && c.includes('TeamSlugRedirect::handle')), codes(noReason).join('\n'));
  assert.deepEqual(codes(auto.replace(/\| red \|$/gm, '| after: glue, proven at feature level |')), []);
  assert.ok(codes(auto.replace('| feature | red |', '| feature | red: why |')).some((c) => c.includes('only an after row takes a reason')));
  // tdd: after: no rule asks for red.
  assert.deepEqual(codes(auto.replace('tdd: auto', 'tdd: after').replace(/\| (red|characterization) \|$/gm, '| after |')), []);
  // test-change: one exact path, with why.
  const tc = (item) => auto.replace('| none | | |', `| test-change | ${item} | the redirect's old expectation was wrong |`);
  assert.deepEqual(codes(tc('tests/Unit/RenameTeamTest.php')), []);
  assert.ok(codes(tc('tests/**/*.php')).some((c) => c.includes('one exact test file path')));
  assert.ok(gateFor({ preset: 'autonomous', text: tc('tests/Unit/RenameTeamTest.php') }).why.includes('it changes existing tests'));
});

test('23: the floor guard: an existing test only grows unless declared; a skip marker stops either way; a red test is locked', () => {
  const root = realpathSync(tempDir('floor'));
  const env = { PATH: '/usr/bin:/bin', HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  const git = (...a) => execFileSync('/usr/bin/git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', ...a], { cwd: root, env }).toString().trim();
  git('init', '-q', '-b', 'main');
  mkdirSync(join(root, 'tests'), { recursive: true });
  writeFileSync(join(root, 'tests/A.php'), EXISTING);
  git('add', '-A');
  git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  const markers = markersOf({ testing: { levels: [{ name: 'unit', adapter: 'phpunit' }] } }, loadRegistry(REGISTRY_DIR).testAdapters);
  const guard = (o = {}) => floorGuard({ root, env, base, testFiles: ['tests/A.php', 'tests/B.php'], markers, ...o });
  // New lines only: fine.
  writeFileSync(join(root, 'tests/A.php'), `${EXISTING.slice(0, -2)}  public function test_new() { $this->assertTrue(true); }\n}\n`);
  assert.deepEqual(guard(), []);
  // A changed expectation: stopped, unless declared.
  writeFileSync(join(root, 'tests/A.php'), EXISTING.replace('assertSame("a", "a")', 'assertSame("a", $x)'));
  assert.match(guard()[0].why, /an existing test changed/);
  assert.deepEqual(guard({ declared: ['tests/A.php'] }), []);
  // A new skip marker: stopped, declared or not.
  writeFileSync(join(root, 'tests/A.php'), `${EXISTING}// and\n`);
  writeFileSync(join(root, 'tests/B.php'), '<?php\nfunction t() { $this->markTestSkipped("later"); }\n');
  assert.ok(guard({ declared: ['tests/A.php'] }).some((s) => /skips or focuses/.test(s.why) && s.path === 'tests/B.php'));
  // The red lock: a red file changed after the red commit stops, declared or not.
  writeFileSync(join(root, 'tests/B.php'), '<?php\nfunction t() { assert(2 === 0); }\n');
  git('add', '-A');
  git('commit', '-qm', 'red');
  const red = { commit: git('rev-parse', 'HEAD'), files: ['tests/B.php'] };
  writeFileSync(join(root, 'tests/B.php'), '<?php\nfunction t() { assert(true); }\n');
  assert.ok(guard({ red, declared: ['tests/B.php'] }).some((s) => s.path === 'tests/B.php' && /locked/.test(s.why)));
  // Unit 51h: only whitespace moved (a brace on its own line): not a change of the test.
  writeFileSync(join(root, 'tests/B.php'), '<?php\nfunction t() { assert(2 === 0);\n}\n');
  assert.deepEqual(guard({ red }), []);
  writeFileSync(join(root, 'tests/B.php'), '<?php\nfunction t() { assert(2 === 1);\n}\n');
  assert.ok(guard({ red }).some((s) => s.path === 'tests/B.php' && /locked/.test(s.why)));
  writeFileSync(join(root, 'tests/B.php'), '<?php\nfunction t() { assert(true); }\n');
  // Unit 51f: unlocked, it may change, and a skip marker still stops it.
  assert.deepEqual(guard({ red, unlocked: ['tests/B.php'] }), []);
  writeFileSync(join(root, 'tests/B.php'), '<?php\nfunction t() { $this->markTestSkipped("later"); }\n');
  assert.ok(guard({ red, unlocked: ['tests/B.php'] }).some((s) => /skips or focuses/.test(s.why)));
});

launchTest('23: the red handover: tests and stubs committed as red, MIRAI\'s red check confirms each row, the same session goes green; the evidence is in the record, the run log and the proof', async () => {
  const f = await ready();
  const claude = claudeSessions([RED, DONE], [writeRedTests, writeCode]);
  const run = runner();
  const r = await build(f, claude, run);
  assert.equal(r.outcome, 'handed-over', r.why);
  assert.equal(claude.launches(), 2, 'red, then green');
  assert.equal(claude.args(1)[claude.args(1).indexOf('--resume') + 1], '0000000a-0000-4000-8000-000000000000', 'green resumes the red session');
  // The red check ran each red row by its test ID and the characterization row by its file.
  assert.deepEqual(run.calls.filter((c) => c.path || c.test).map((c) => c.test ?? c.path), ['tests/Unit/RenameTeamTest.php', ...RED_IDS]);
  // Two commits: red, then green.
  const log = f.git('log', '--format=%s', '-3').trim().split('\n');
  assert.match(log[1], /red: the tests and stubs, before the code/);
  assert.match(log[0], /green: the code, from the approved plan/);
  const record = JSON.parse(readFileSync(buildRecordPath(f.store, 'PMT-31'), 'utf8'));
  assert.equal(record.red.commit, commitOf(f.root, 'HEAD~1', f.store.gitEnv));
  assert.deepEqual(record.red.rows.map((x) => x.verdict), ['ok', 'ok', 'ok', 'ok']);
  assert.equal(record.red.rows[1].message, 'Failed asserting that 0 matches expected 2.');
  assert.deepEqual(record.tdd.rows, { red: 3, after: 0, characterization: 1, no_test: 0 });
  // The run log: the red check, and tdd applied first.
  const lines = runIds(f.store).flatMap((id) => readRunLog(f.store, id).lines);
  assert.equal(lines.find((l) => l.event === 'red_check').verdict, 'ok');
  assert.equal(lines.find((l) => l.event === 'checks').tdd_applied, 'first');
  // The proof's test-first facts.
  const ev = tddEvidence(record);
  assert.equal(ev.red.rows.length, 4);
  assert.equal(ev.red.rows[1].kind, 'red');
  assert.equal(readTicketStatus(f.store, 'PMT-31').status.state, 'in-review');
});

launchTest('23: a red row that passes already, or fails with an error, goes back to Kai with why (a red round); three failed checks stop for you', async () => {
  const f = await ready();
  // Round 0: one red row passes already, one fails with a load error; round 1 fixes them.
  let attempt = 0;
  const red = (id) => (attempt === 0 ? (id === RED_IDS[0] ? 'passes' : id === RED_IDS[1] ? 'load' : 'assertion') : 'assertion');
  const run = runner({ red });
  const claude = claudeSessions([RED, RED, DONE], [`${writeRedTests}`, 'echo "// stub fixed" >> app/Team.php', writeCode]);
  const counting = Object.assign(async (o) => {
    const out = await run(o);
    if (o.test === RED_IDS[2]) attempt++;
    return out;
  }, { calls: run.calls });
  const r = await build(f, claude, counting);
  assert.equal(r.outcome, 'handed-over', r.why);
  assert.equal(claude.launches(), 3);
  const sent = claude.red(1);
  assert.equal(sent.round, 1);
  assert.deepEqual(sent.rows.map((x) => x.test), [RED_IDS[0], RED_IDS[1]]);
  assert.match(sent.rows[0].problem, /passes already/);
  assert.match(sent.rows[1].problem, /load or compile error/);
  assert.equal(JSON.parse(readFileSync(buildRecordPath(f.store, 'PMT-31'), 'utf8')).red.rounds, 1);

  // Never red: three checks, then the ticket stops for you, still in progress.
  const g = await ready();
  const never = claudeSessions([RED, RED, RED, DONE], [writeRedTests]);
  const r2 = await build(g, never, runner({ red: () => 'passes' }));
  assert.equal(r2.outcome, 'needs-you');
  assert.match(r2.why, /the red check failed 3 times/);
  assert.equal(never.launches(), 3, 'no green launch');
  assert.equal(readTicketStatus(g.store, 'PMT-31').status.state, 'in-progress');
});

launchTest('23: a locked red test edited in green stops the ticket, uncommitted; tdd: after is one handover with no red check', async () => {
  const f = await ready();
  const claude = claudeSessions([RED, DONE], [writeRedTests, 'sed -i.bak "s/assertSame(2, 0)/assertSame(0, 0)/" tests/Feature/TeamRenameTest.php && rm tests/Feature/TeamRenameTest.php.bak']);
  const r = await build(f, claude, runner());
  assert.equal(r.outcome, 'needs-you');
  assert.match(r.why, /tests\/Feature\/TeamRenameTest\.php: a test from the red commit changed/);
  assert.match(f.git('log', '--format=%s', '-1'), /red: the tests and stubs/, 'the green work isn\'t committed');

  const g = await ready({ tdd: 'after', plan: PLAN.replace(/\| (characterization|red) \|$/gm, '| after |') });
  const one = claudeSessions([DONE], [writeCode]);
  const run = runner();
  const r2 = await build(g, one, run);
  assert.equal(r2.outcome, 'handed-over', r2.why);
  assert.equal(one.launches(), 1);
  assert.equal(run.calls.filter((c) => c.path || c.test).length, 0, 'no red check');
  const lines = runIds(g.store).flatMap((id) => readRunLog(g.store, id).lines);
  assert.equal(lines.find((l) => l.event === 'checks').tdd_applied, 'after');
  assert.equal(lines.some((l) => l.event === 'red_check'), false);
});

launchTest('23: an existing test weakened in the build stops it; declared, it passes', async () => {
  const weaken = 'sed -i.bak "s/assertSame(\\"a\\", \\"a\\")/assertTrue(true)/" tests/Unit/RenameTeamTest.php && rm tests/Unit/RenameTeamTest.php.bak';
  const plan = PLAN.replace(/\| (characterization|red) \|$/gm, '| after: not about red |');
  const f = await ready({ plan });
  const r = await build(f, claudeSessions([DONE], [`${writeCode} && ${weaken}`]), runner());
  assert.equal(r.outcome, 'needs-you');
  assert.match(r.why, /tests\/Unit\/RenameTeamTest\.php: an existing test changed/);
  const g = await ready({ plan: plan.replace('| none | | |', '| test-change | tests/Unit/RenameTeamTest.php | the old name check is replaced by AC-PMT-31.1 |') });
  const r2 = await build(g, claudeSessions([DONE], [`${writeCode} && ${weaken}`]), runner());
  assert.equal(r2.outcome, 'handed-over', r2.why);
  assert.ok(planPath);
});

// F298 (58i rehearsal, SAMPLE-605, 08:58): a safety stop inside a run (an existing test changed)
// left its edits in the tree; the next ticket's step refused the dirty tree and the whole epic
// stopped. In a run the work is kept as a cut-short patch and the tree is left clean.
launchTest('F298: a safety stop inside a run keeps its work as a patch and leaves the tree clean', async () => {
  const weaken = 'sed -i.bak "s/assertSame(\\"a\\", \\"a\\")/assertTrue(true)/" tests/Unit/RenameTeamTest.php && rm tests/Unit/RenameTeamTest.php.bak';
  const plan = PLAN.replace(/\| (characterization|red) \|$/gm, '| after: not about red |');
  const f = await ready({ plan });
  const claude = claudeSessions([DONE], [`${writeCode} && ${weaken}`]);
  const r = await withRun({ cwd: f.root, env: f.env }, (x) => runBuild({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchToken: mintLaunchToken(), nextToken: mintLaunchToken, launchOptions: watch(claude), testRun: runner(), run: { store: x.store, runId: x.runId } }));
  assert.equal(r.outcome, 'needs-you');
  assert.match(r.why, /tests\/Unit\/RenameTeamTest\.php: an existing test changed/);
  assert.equal(f.git('status', '--porcelain'), '', 'the tree is clean for the next ticket');
  const rec = JSON.parse(readFileSync(buildRecordPath(f.store, 'PMT-31'), 'utf8'));
  assert.match(rec.cut_short ?? '', /^tickets\/PMT-31\/cut-short\/.+\.patch$/);
  assert.match(readFileSync(join(f.store.dir, rec.cut_short), 'utf8'), /assertTrue\(true\)/, 'the work is kept');
  const line = runIds(f.store).flatMap((id) => readRunLog(f.store, id).lines).find((l) => l.event === 'cut_short');
  assert.equal(line?.cause, 'needs-you', 'the run log says it');
});

// ---- Unit 51f (pilot findings F61, F63): the ways out of the red lock ----

const TEST_FILE = 'tests/Feature/TeamRenameTest.php';
const weakFinding = (file) => ({ verdict: 'changes', findings: [{ id: 'F1', severity: 'blocking', category: 'correctness', file, line: file === TEST_FILE ? 3 : 2, symbol: 'test_members_stay', basis: { kind: 'ac', ref: 'AC-PMT-31.1' }, claim: 'The test can pass with the feature broken.' }] });
const FIXED = { status: 'done', summary: 'Strengthened the test.', replies: [{ id: 'F1', outcome: 'fixed' }] };
const strengthen = `sed -i.bak 's/assertSame(2, 0)/assertSame(2, count_members())/' ${TEST_FILE} && rm ${TEST_FILE}.bak`;

async function reviewed(file, { fixBefore = strengthen, more = [], moreBefore = [], fixed = FIXED } = {}) {
  const f = await ready();
  const claude = claudeSessions([RED, DONE, weakFinding(file), fixed, ...more], [writeRedTests, writeCode, ':', fixBefore, ...moreBefore]);
  assert.equal((await build(f, claude, runner())).outcome, 'handed-over');
  const rex = () => runReview({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchToken: mintLaunchToken(), nextToken: mintLaunchToken, launchOptions: watch(claude) });
  const rv = await rex();
  assert.equal(rv.outcome, 'changes', rv.why);
  const fix = (testRun) => runFix({ cwd: f.root, env: f.env, ticket: 'PMT-31', nextToken: mintLaunchToken, launchOptions: watch(claude), testRun });
  return { ...f, claude, rex, fix };
}

launchTest('51f F63: a fix round answering a blocking finding about a locked test may change it: handed over, recorded, Rex is told, the MR and review-mr show it, and it locks again', async () => {
  const f = await reviewed(TEST_FILE, { more: [{ verdict: 'pass', findings: [] }] });
  const r = await f.fix(runner());
  assert.equal(r.outcome, 'handed-over', r.rounds.at(-1)?.why ?? r.why);
  assert.match(f.claude.args(3).join('\n'), /with one exception for this round: a finding names tests\/Feature\/TeamRenameTest\.php/);
  const [u] = readUnlocks(f.store, 'PMT-31');
  assert.deepEqual([u.path, u.source, u.findings[0].id], [TEST_FILE, 'review', 'F1']);
  const record = JSON.parse(readFileSync(buildRecordPath(f.store, 'PMT-31'), 'utf8'));
  assert.deepEqual(record.red.relocked[TEST_FILE], [commitOf(f.root, 'HEAD', f.store.gitEnv)]);
  assert.equal(record.unlock, null);
  assert.ok(runIds(f.store).flatMap((id) => readRunLog(f.store, id).lines).some((l) => l.event === 'test_unlock' && l.files.includes(TEST_FILE)));
  assert.equal((await f.rex()).outcome, 'pass');
  assert.equal(f.claude.unlocks(4).test_unlocks[0].path, TEST_FILE);
  assert.match(packetText(packetData({ cwd: f.root, env: f.env, ticket: 'PMT-31', withHost: false })), /CHANGED A LOCKED TEST: tests\/Feature\/TeamRenameTest\.php/);
  const { data } = describeTicket({ store: f.store, ticket: 'PMT-31', head: commitOf(f.root, 'HEAD', f.store.gitEnv), ticketPath: 'docs/mirai/tickets/PMT-31.md' });
  assert.match(renderMrDescription(data, { root: f.root, home: f.env.HOME }), /tests that were locked[\s\S]*TeamRenameTest\.php/);
});

launchTest('51f F63: no finding names the file, and the locked test stays locked', async () => {
  const f = await reviewed('app/Team.php');
  const r = await f.fix(runner());
  assert.equal(r.outcome, 'needs-you');
  assert.match(r.why, /tests are locked/);
  assert.deepEqual(readUnlocks(f.store, 'PMT-31'), []);
});

// F310 (58i rehearsal, SAMPLE-622, 16:09 UTC): QA failed (the count its plan reads comes from
// SAMPLE-621, not landed), and Kai's fix round stopped blocked, needs-ticket SAMPLE-621. The fix
// step returned only outcome and why, so the queue never saw the ticket it needs and parked it
// needs-you instead of after-missing (58i-19: it wakes by itself once that ticket lands).
launchTest('F310: a fix round that stops needs-ticket says which ticket, so the queue can park it after-missing', async () => {
  const blocked = { status: 'blocked', summary: 'No change: the count comes from PMT-40.', blocked_reason: 'member_count comes from PMT-40, which has not landed', blocked_kind: 'needs-ticket', needs_ticket: 'PMT-40' };
  const f = await reviewed('app/Team.php', { fixed: blocked, fixBefore: ':' });
  const r = await f.fix(runner());
  assert.equal(r.outcome, 'blocked', r.rounds?.at(-1)?.why ?? r.why);
  assert.equal(r.needs_ticket, 'PMT-40');
  const s = afterStep('fix', r, 'PMT-31');
  assert.equal(s.stop?.kind, 'needs-you');
  assert.equal(s.stop?.needs_ticket, 'PMT-40', 'the stop names the ticket for the queue');
});

launchTest('51f F63: an unlocked round still can\'t run fewer tests or lose a planned test', async () => {
  const fewer = await reviewed(TEST_FILE);
  const base = runner();
  const less = async (o) => {
    const out = await base(o);
    return o.path || o.test ? out : { ...out, tests: { ...out.tests, total: 2, passed: 2 } };
  };
  const r = await fewer.fix(less);
  assert.equal(r.outcome, 'needs-you', r.why);
  assert.match(r.why, /fewer tests ran|can't be|than before/);
  const lost = await reviewed(TEST_FILE);
  const g = await lost.fix(runner({ red: (id) => (id.endsWith('test_two_renames') ? 'not-found' : 'assertion') }));
  assert.equal(g.outcome, 'needs-you');
  assert.match(g.why, /test_two_renames no longer runs/);
});

test('51f F63: a finding names a file by its file field or its full path, nothing looser', () => {
  const red = ['tests/a.test.js'];
  const of = (finding) => unlockFor({ findings: [{ id: 'F1', ...finding }], redFiles: red, source: 'qa' })?.paths ?? [];
  assert.deepEqual(of({ file: 'tests/a.test.js' }), red);
  assert.deepEqual(of({ claim: 'tests/a.test.js asserts nothing.' }), red);
  assert.deepEqual(of({ claim: 'old/tests/a.test.js and tests/a.test.jsx are fine' }), []);
  assert.deepEqual(of({ file: 'app/a.js', claim: 'the a test is weak' }), []);
});

launchTest('51f F63: a re-plan on a branch that has the build isn\'t refused for rows confirmed red earlier', async () => {
  const f = await ready();
  const failing = async (o) => (o.path || o.test ? runner()(o) : { ...(await runner()(o)), outcome: 'fail', failing: [{ id: 'tests/X::y', kind: 'assertion', message: 'no' }] });
  const first = await build(f, claudeSessions([RED, DONE], [writeRedTests, writeCode]), failing);
  assert.notEqual(first.outcome, 'handed-over');
  assert.equal(readConfirmedRed(f.store, 'PMT-31').length, 3);
  // The build record a re-plan's red rounds overwrite is gone; the confirmed rows stay.
  const claude = claudeSessions([RED, DONE], [':', 'echo "// more" >> app/Team.php']);
  const again = await build(f, claude, runner({ red: () => 'passes' }));
  assert.equal(again.outcome, 'handed-over', again.why);
  assert.match(claude.args(0).join('\n'), /MIRAI confirmed these tests red then/);
});

launchTest('51f F63: when the unlocked round ends with failing checks, the next round keeps the file until they are green', async () => {
  const again = `sed -i.bak 's/count_members()/count_members($team)/' ${TEST_FILE} && rm ${TEST_FILE}.bak`;
  const f = await reviewed(TEST_FILE, { more: [{ status: 'done', summary: 'Fixed the test again.' }], moreBefore: [again] });
  const base = runner();
  let levels = 0;
  const flaky = async (o) => {
    const out = await base(o);
    // The first round's whole levels: the feature level fails.
    if (!o.path && !o.test && o.name === 'feature' && levels++ === 0) return { ...out, outcome: 'fail', tests: { ...out.tests, passed: 2, failed: 1 }, failing: [{ id: `${TEST_FILE}::test_members_stay`, kind: 'assertion', message: 'no' }] };
    return out;
  };
  const r = await f.fix(flaky);
  assert.equal(r.outcome, 'handed-over', JSON.stringify(r.rounds.map((x) => [x.outcome, x.why])));
  assert.equal(r.rounds.length, 2);
  assert.equal(readUnlocks(f.store, 'PMT-31').length, 2);
});

launchTest('51f F62, 55-53: a re-plan after your rejection keeps the rejected branch aside and starts clean (no branch files given)', async () => {
  const f = await ready();
  const failing = async (o) => (o.path || o.test ? runner()(o) : { ...(await runner()(o)), outcome: 'fail', failing: [{ id: 'tests/X::y', kind: 'assertion', message: 'no' }] });
  await build(f, claudeSessions([RED, DONE], [writeRedTests, writeCode]), failing);
  const branch = f.git('rev-parse', '--abbrev-ref', 'HEAD').toString().trim();
  f.git('checkout', '-q', 'main');
  assert.equal((await tty(['approve', 'PMT-31', '--plan'], { cwd: f.root, env: f.env }, ['r', 'the test was weak', 'PMT-31'])).code, EXIT.OK);
  const claude = claudeSessions([{ plan: PLAN }]);
  const r = await runPlan({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchTokens: [mintLaunchToken(), mintLaunchToken()], launchOptions: watch(claude) });
  assert.equal(r.outcome, 'waiting', JSON.stringify(r.problems));
  assert.ok(branch.startsWith('feature/PMT-31'), branch);
  // Unit 55 (55-53, F139): a re-plan after your rejection starts clean: the rejected round's branch
  // is kept aside as <branch>-replan-1, so nothing of it counts as "already on the branch".
  assert.equal(r.replanFrom, `${branch}-replan-1`);
  assert.ok(f.git('rev-parse', '--verify', '-q', `refs/heads/${branch}-replan-1`).toString().trim());
  assert.doesNotMatch(claude.args(0).join('\n'), /branch-files\.json names the files/);
});

test('51g F86: a check names a file whole or from its workdir, never by the file name alone', () => {
  const file = 'backend/tests/Unit/Holidays/HolidayCalendarTest.php';
  assert.ok(namesFile('  \u2a2f tests/Unit/Holidays/HolidayCalendarTest.php   space_after_semicolon, braces\u2026', file));
  assert.ok(namesFile('/var/www/html/tests/Unit/Holidays/HolidayCalendarTest.php:12', file));
  assert.ok(!namesFile('HolidayCalendarTest.php', file));
  assert.ok(!namesFile('tests/Unit/Holidays/HolidayCalendarTest.phpx', file));
  // Unit 51h: a tool that shortens the path names the file only; that counts when it's the one file of that name.
  assert.ok(namesFile('  \u2a2f ...HolidayCalendarTest.php   braces', file, { among: [file, 'backend/tests/Feature/HolidayIndexTest.php'] }));
  assert.ok(!namesFile('  \u2a2f ...HolidayCalendarTest.php   braces', file, { among: [file, 'backend/tests/Feature/HolidayCalendarTest.php'] }));
});

launchTest('51h: a style check whose output names no file still sends Kai a red round', async () => {
  const f = await ready({ config: `${CONFIG}\n[checks]\nformat = { command = ["pint", "--test"], service = "app" }\n`, checks: { format: { state: 'pass', known_failures: [] } } });
  const kai = claudeSessions([RED, RED, DONE], [writeRedTests, 'echo "// formatted" >> tests/Feature/TeamRenameTest.php', writeCode]);
  const base = runner();
  let formatRuns = 0;
  const run = async (opts) => {
    if (opts.name !== 'format') return base(opts);
    return ++formatRuns === 1 ? { outcome: 'fail', id: 't-format', output: { tail: 'FAIL  8 files, 1 style issue' } } : { outcome: 'pass', id: 't-format' };
  };
  const r = await build(f, kai, run);
  assert.equal(r.outcome, 'handed-over', r.why);
  assert.equal(kai.launches(), 3);
  const problem = kai.red(1).rows.find((x) => x.check === 'format');
  assert.deepEqual(problem.files, []);
  assert.match(problem.output, /1 style issue/);
});

launchTest('51g F86: a check that fails on a red test sends Kai a red round, before the tests are locked', async () => {
  const f = await ready({ config: `${CONFIG}\n[checks]\nformat = { command = ["pint", "--test"], service = "app" }\n`, checks: { format: { state: 'pass', known_failures: [] } } });
  const kai = claudeSessions([RED, RED, DONE], [writeRedTests, 'echo "// formatted" >> tests/Feature/TeamRenameTest.php', writeCode]);
  const base = runner();
  let formatRuns = 0;
  const run = async (opts) => {
    if (opts.name !== 'format') return base(opts);
    // A check has no test counts.
    return ++formatRuns === 1 ? { outcome: 'fail', id: 't-format', output: { tail: '  \u2a2f tests/Feature/TeamRenameTest.php   braces' } } : { outcome: 'pass', id: 't-format' };
  };
  const r = await build(f, kai, run);
  assert.equal(r.outcome, 'handed-over', r.why);
  assert.equal(kai.launches(), 3);
  const problem = kai.red(1).rows.find((x) => x.check === 'format');
  assert.deepEqual(problem.files, ['tests/Feature/TeamRenameTest.php']);
  assert.match(problem.output, /braces/);
});

// Unit 56c (56c-1..56c-6, F171, F172): Kai's locked red test is itself wrong.
const WRONG = { status: 'blocked', summary: 'Stopped: the locked test is wrong.', blocked_reason: 'test_two_renames expects a redirect chain the criteria never ask for', blocked_kind: 'red-test-wrong', wrong_tests: [{ file: 'tests/Feature/TeamRenameTest.php', why: 'expects a redirect chain AC-PMT-31.2 never asks for' }] };

launchTest('56c-2: a wrong locked red test: the work kept as a patch, the branch set aside, one re-plan of that test only (waits at your gate); with no new plan left it parks bad-plan', async () => {
  const f = await ready();
  const integration = f.git('symbolic-ref', '--short', 'HEAD').trim();
  const claude = claudeSessions([RED, WRONG], [writeRedTests, 'echo "// half done" >> app/Team.php && echo helper > app/Helper.php']);
  const r = await build(f, claude, runner());
  assert.equal(r.outcome, 'replan', r.why);
  assert.match(r.why, /the red test is wrong \(tests\/Feature\/TeamRenameTest\.php\)/);
  // 56c-6: the tree is clean, on the integration branch; the blocked work is a cut-short patch.
  assert.equal(f.git('status', '--porcelain').trim(), '');
  assert.equal(f.git('symbolic-ref', '--short', 'HEAD').trim(), integration);
  const lines = runIds(f.store).flatMap((id) => readRunLog(f.store, id).lines);
  assert.equal(lines.find((l) => l.event === 'cut_short')?.cause, 'blocked');
  // 56c-2: the branch, with its locked test, is set aside; the ticket goes back to its plan.
  assert.match(f.git('branch', '--format=%(refname:short)'), /-attempt-1/);
  const status = readTicketStatus(f.store, 'PMT-31').status;
  assert.deepEqual([status.state, newPlansOf(f.store, 'PMT-31')], ['ready-for-dev', 1]);
  const rec = readReplaceTests(f.store, 'PMT-31');
  assert.deepEqual(rec.files.map((x) => x.file), ['tests/Feature/TeamRenameTest.php']);
  assert.match(rec.files[0].text, /test_members_stay/);
  assert.match(rec.approved_plan, /## Code map/);
  // 56c-5: the journal line, and the words in mirai show.
  const ev = readJournal(f.store).events;
  const line = ev.find((e) => e.type === 'test_replaced');
  assert.deepEqual([line.files, line.reason], [['tests/Feature/TeamRenameTest.php'], 'expects a redirect chain AC-PMT-31.2 never asks for']);
  assert.ok(ev.some((e) => e.type === 'status_written' && e.ticket === 'PMT-31' && e.state === 'ready-for-dev'));
  assert.match(showText(showData({ cwd: f.root, env: f.env, ticket: 'PMT-31' })), /test replaced on PMT-31: `tests\/Feature\/TeamRenameTest\.php`, reason: expects a redirect chain/);

  // 56c-3: the re-plan: a plan that also changes the Code map is refused; the one that replaces only
  // those rows passes the check and waits at your gate (supervised).
  const widened = PLAN.replace('| `routes/web.php` | `teams.show` | read |', '| `routes/web.php` | `teams.show` | change |');
  const p = claudeSessions([{ plan: widened }, { plan: PLAN }]);
  const planned = await runPlan({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchTokens: [mintLaunchToken(), mintLaunchToken()], launchOptions: watch(p) });
  assert.equal(planned.outcome, 'waiting', JSON.stringify(planned.problems));
  assert.equal(p.launches(), 2, 'the widened plan went back once');
  assert.ok(p.args(0).some((a) => /This is MIRAI's re-plan/.test(a)), 'the plan prompt names the re-plan');
  assert.ok(readReplaceTests(f.store, 'PMT-31').planned, 'the record is marked planned');
  assert.equal((await tty(['approve', 'PMT-31', '--plan'], { cwd: f.root, env: f.env }, ['a', 'PMT-31'])).code, EXIT.OK);

  // 56c-5, 58j-T4: with both of MIRAI's new plans used, a wrong test parks bad-plan.
  appendEvent(f.store, { type: 'attempt_started', by: 'script', ticket: 'PMT-31', attempt: 9, cause: 'rounds-used' });
  const again = claudeSessions([RED, WRONG], [writeRedTests, ':']);
  const r2 = await build(f, again, runner());
  assert.equal(r2.outcome, 'parked', r2.why);
  const parked = readTicketStatus(f.store, 'PMT-31').status;
  assert.deepEqual([parked.state, parked.park_reason], ['blocked', 'bad-plan']);
  assert.match(parked.note, /the red test is wrong \(tests\/Feature\/TeamRenameTest\.php\).*2 new plans are used/);
});

launchTest('56c-1, 56c-6: a red-test-wrong claim outside the lock is a plain blocked; its work is a patch and the tree is clean', async () => {
  const f = await ready();
  const outside = { ...WRONG, wrong_tests: [{ file: 'app/Team.php', why: 'not a test' }] };
  const claude = claudeSessions([RED, outside], [writeRedTests, 'echo "// half done" >> app/Team.php']);
  const r = await build(f, claude, runner());
  assert.equal(r.outcome, 'blocked', r.why);
  assert.equal(f.git('status', '--porcelain').trim(), '');
  assert.ok(r.cut_short?.patch, 'the blocked work is kept as a patch');
  assert.equal(readTicketStatus(f.store, 'PMT-31').status.state, 'in-progress');
  assert.equal(readReplaceTests(f.store, 'PMT-31'), null);
});

// F295 (58i rehearsal, SAMPLE-605, 2026-12-24): your plan rejection lands while the build's red half
// runs; the red check passes. What starts next must never build, review or land the rejected plan,
// and your rejection (ready-for-dev) must stand.
launchTest('F295: a plan rejected while its red half runs: no green launch, the rejection stands', async () => {
  const f = await ready();
  const claude = claudeSessions([RED, DONE], [writeRedTests, writeCode]);
  const run = runner();
  let rejected = null;
  const rejecting = Object.assign(async (o) => {
    if (!rejected) rejected = await tty(['approve', 'PMT-31', '--plan'], { cwd: f.root, env: f.env }, ['r', 'the screen is unreachable', 'PMT-31']);
    return run(o);
  }, { calls: run.calls });
  const r = await build(f, claude, rejecting);
  assert.equal(rejected.code, EXIT.OK, rejected.err + rejected.out);
  assert.equal(claude.launches(), 1, 'no green launch from a rejected plan');
  assert.equal(readTicketStatus(f.store, 'PMT-31').status.state, 'ready-for-dev', 'your rejection stands');
  assert.equal(r.outcome, 'plan-withdrawn');
  assert.match(r.why, /you rejected PMT-31's plan while it was being built/);
  assert.ok(!existsSync(buildRecordPath(f.store, 'PMT-31')), 'the work set aside (its record renamed)');
});
