import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runBuild } from '../../src/agent/build.js';
import { runPlan } from '../../src/agent/plan.js';
import { mintLaunchToken } from '../../src/agent/requests.js';
import { reviewsOf, runReview } from '../../src/agent/review.js';
import { qaPath, qaRecords } from '../../src/agent/qa-records.js';
import { mkdirSync } from 'node:fs';
import { writeBaseline } from '../../src/baseline/store.js';
import { main } from '../../src/cli/main.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { REGISTRY_DIR } from '../../src/cli/commands/lint.js';
import { checkProofs } from '../../src/proofs/check.js';
import { recordProofs } from '../../src/proofs/record.js';
import { createKeyPair, writePublicKeyFile, branchKeys } from '../../src/sign/keys.js';
import { loadSigner } from '../../src/sign/signer.js';
import { writeToken } from '../../src/sign/token.js';
import { openStore } from '../../src/store/home.js';
import { protectionRules } from '../../src/trust/protected.js';
import { snapshot, trustedConfig, trustedRegistry } from '../../src/trust/snapshot.js';
import { installed, tempDir } from '../tests/run-fixture.js';
import { veraBefore } from '../helpers/vera.js';

// A ticket Kai built and Rex passed, with a stand-in claude and test run (no model, no Docker):
// unit 25a's fixture, shared with unit 26a's push tests.

export const TOKEN = `sk-ant-oat01-${'Ag3_-k'.repeat(16)}`;
const INIT = '{"type":"system","subtype":"init","permissionMode":"dontAsk"}';
const green = async () => ({ state: 'green', blocker_seen: null, changed: [] });
// Unit 23: these tests aren't about test-first, so their plan's rows are `after` (one handover);
// test/agent/tdd.test.js builds from the red rows.
// Unit 43: its tests are named with their ACs, as mirai trace reads them.
const PLAN = readFileSync(join(REGISTRY_DIR, 'examples', 'plan.md'), 'utf8').replace(/\| (characterization|red) \|$/gm, '| after: not what this test is about |')
  .replace('::test_members_stay`', '::AC-PMT-31.1: a renamed team still lists its members`').replace('::test_old_slug_redirects`', '::AC-PMT-31.2: an old slug redirects to the new one`').replace('::test_two_renames`', '::AC-PMT-31.2: two renames both redirect`');
// Unit 43: the cases each level's gate run reports (its cases.json), named with the ACs.
export const CASES = Object.freeze({
  unit: [{ id: 'tests/Unit/RenameTeamTest.php::AC-PMT-31.1: renaming keeps the team\'s name and slug rules', outcome: 'pass' }],
  feature: [
    { id: 'tests/Feature/TeamRenameTest.php::AC-PMT-31.1: a renamed team still lists its members', outcome: 'pass' },
    { id: 'tests/Feature/TeamRenameTest.php::AC-PMT-31.2: an old slug redirects to the new one', outcome: 'pass' },
    { id: 'tests/Feature/TeamRenameTest.php::AC-PMT-31.2: two renames both redirect', outcome: 'pass' },
  ],
});
// A result folder with its cases.json, and the hash a signed result holds: { dir, cases_sha256 }.
export function casesFolder(cases) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'mirai-43-run-')));
  const text = `${JSON.stringify({ schema_version: 1, cases })}\n`;
  writeFileSync(join(dir, 'cases.json'), text);
  return { dir, cases_sha256: createHash('sha256').update(text).digest('hex') };
}
export const CONFIG = '\n[[testing.levels]]\nname = "unit"\ncommand = ["run-tests"]\nservice = "app"\n\n[[testing.levels]]\nname = "feature"\ncommand = ["run-tests"]\nservice = "app"\n\n[compose]\nfiles = ["compose.yml"]\nenv_file = ".env.test"\n';
const doc = (fm, body) => `---\n${Object.entries(fm).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n${body}`;
const ticketDoc = doc({ id: 'PMT-31', type: 'story', template: 'story@v1', repo: '"."', risk: 'normal', size: 'M', verify: '"Rename a team on staging."', tdd: 'auto' },
  '# Renaming a team hides its members\n\n## Acceptance criteria\n\n- AC-PMT-31.1: the members stay after a rename\n- AC-PMT-31.2: the old slug redirects\n');
const FILES = { 'docs/mirai/tickets/PMT-31.md': ticketDoc, 'package.json': '{\n  "name": "app",\n  "dependencies": { "express": "^4" }\n}\n', 'app/Team.php': '<?php\n// one\n// two\n', 'tests/Unit/.gitkeep': '', 'tests/Feature/.gitkeep': '' };
export const PASSED = { state: 'pass', known_failures: [], tests: { total: 3, skipped: 0 } };
export const passing = async ({ name }) => ({ outcome: 'pass', id: `t-${name}`, tests: { total: 3, passed: 3, failed: 0, errors: 0, skipped: 0 }, ...(CASES[name] ? casesFolder(CASES[name]) : {}) });

// `extra` (unit 47): more of the io the command gets, such as `preflight: null` for a run whose
// test isn't about doctor's check before it.
export async function tty(argv, { cwd, env }, answers = [], extra = {}) {
  // Unit 42 (Jet's answer 3): a lone ticket's approval needs Vera's result; these tests aren't about her.
  veraBefore(argv, { cwd, env });
  let out = '';
  let err = '';
  const stdin = Readable.from([`${answers.join('\n')}\n`]);
  stdin.isTTY = true;
  const code = await main(argv, { stdin, stdout: { isTTY: true, write: (s) => (out += s) }, stderr: { write: (s) => (err += s) }, env, cwd, ...(argv[0] === 'gate' ? { testRun: passing } : {}), ...extra });
  return { code, out, err };
}

export function claudeWith(results, before = []) {
  const dir = realpathSync(tempDir('claude'));
  results.forEach((r, i) => {
    writeFileSync(join(dir, `r${i}.json`), `${JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 3, usage: { input_tokens: 5, output_tokens: 6 }, result: 'done', structured_output: r })}\n`);
    writeFileSync(join(dir, `b${i}.sh`), `${before[i] ?? ':'}\n`);
  });
  writeFileSync(join(dir, 'n'), '0');
  const path = join(dir, 'claude');
  writeFileSync(path, `#!/bin/sh
if [ "$1" = "--version" ]; then echo "2.1.316 (Claude Code)"; exit 0; fi
n=$(cat ${dir}/n); echo $((n+1)) > ${dir}/n
. ${dir}/b$n.sh
echo '${INIT}'
prev=; for a in "$@"; do if [ "$prev" = "--add-dir" ]; then for f in "$a"/* "$PWD/app/Team.php"; do [ -f "$f" ] && printf '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t","name":"Read","input":{"file_path":"%s"}}]}}\\n' "$f"; done; fi; prev=$a; done
cat ${dir}/r$n.json
`, { mode: 0o755 });
  return { path };
}
export const watch = (claude) => ({ claude: claude.path, status: green, check: () => [] });
export const done = { status: 'done', summary: 'Changed app/Team.php.', tests_run: ['unit: pass'], checks_run: [] };

// PMT-31 built by Kai and, unless `reviewed: false`, passed by Rex: in-review, on its branch.
// PMT-31 approved by you, nothing else yet: ready-for-dev (unit 28's run starts here).
// F382: `autonomous`: the project allows autonomy, and you signed the opt-in.
export async function approvedTicket({ config = CONFIG, extra = {}, autonomous = false } = {}) {
  const f = installed({ config, files: { ...FILES, ...extra } });
  const cfg = join(f.root, '.mirai', 'config.toml');
  if (autonomous) writeFileSync(cfg, readFileSync(cfg, 'utf8').replace(/^schema_version = 1$/m, 'schema_version = 1\nautonomous_allowed = true'));
  const key = createKeyPair(f.env);
  writePublicKeyFile(f.root, key.keyId, key.publicPem);
  writeToken(f.env, TOKEN);
  writeFileSync(join(f.home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "Test Author"\nauthor_email = "author@example.com"\n', { mode: 0o600 });
  f.git('add', '-A');
  f.git('commit', '-qm', 'key');
  const io = { cwd: f.root, env: f.env };
  if (autonomous) assert.equal((await tty(['autonomous', 'on'], io, ['autonomous'])).code, EXIT.OK);
  assert.equal((await tty(['approve', 'PMT-31', '--file', 'docs/mirai/tickets/PMT-31.md'], io, ['a', 'PMT-31'])).code, EXIT.OK);
  return { ...f, io };
}
export const PLAN_TEXT = PLAN;
// What a run's plan step launches (58j): the plan, once more (nothing in it is seen failing first), and the
// reader who would build it.
export const PLANNED = [{ plan: PLAN_TEXT }, { plan: PLAN_TEXT }, { verdict: 'Build it.', faults: [] }];

// Unit 51: `plan`, another plan text (an e2e ticket's names its journey's Kind e2e row).
export async function passed({ reviewed = true, baseline = { unit: PASSED, feature: PASSED }, config = CONFIG, extra = {}, plan = PLAN, autonomous = false } = {}) {
  const f = await approvedTicket({ config, extra, autonomous });
  const io = f.io;
  const p = await runPlan({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchTokens: [mintLaunchToken(), mintLaunchToken()], launchOptions: watch(claudeWith([{ plan }])) });
  assert.equal(p.outcome, 'waiting', JSON.stringify(p.problems));
  assert.equal((await tty(['approve', 'PMT-31', '--plan'], io, ['a', 'PMT-31'])).code, EXIT.OK);
  const store = openStore(io);
  writeBaseline(store, { schema_version: 1, sha: snapshot(io).baseSha, levels: baseline }, loadSigner(f.env, store));
  const claude = claudeWith([done, { verdict: 'pass', findings: [] }], ['printf "// renamed\\n" >> app/Team.php']);
  const b = await runBuild({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchToken: mintLaunchToken(), launchOptions: watch(claude), testRun: passing });
  assert.equal(b.outcome, 'handed-over', b.why);
  if (reviewed) {
    const r = await runReview({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchToken: mintLaunchToken(), launchOptions: watch(claude) });
    assert.equal(r.outcome, 'pass', r.why);
  }
  const check = (commit = 'HEAD', keys = branchKeys(store.checkout, store.branch, store.gitEnv)) => {
    const trust = snapshot(io);
    const config = trustedConfig(trust);
    return checkProofs({ root: store.checkout, env: store.gitEnv, ticket: 'PMT-31', commit, integration: trust.baseSha, codePaths: config.gate.code_paths, keys, repoId: store.repoId, rules: protectionRules(trustedRegistry(trust), config).rules, docsRoot: config.docs.root });
  };
  // Since unit 51's cut-off (2026-12-02) a branch needs the QA proof, so minting stands in for Ivy's
  // step, as the run does it, unless the test is about QA: it gives its own cut-off, or has a QA record.
  const record = (o = {}) => {
    const reviewedCommit = reviewsOf(store, 'PMT-31').at(-1)?.record.commit;
    if (!('qaCutoff' in o) && reviewedCommit && qaRecords(store, 'PMT-31').at(-1)?.record.commit !== reviewedCommit) qaPass(store);
    return recordProofs({ cwd: f.root, env: f.env, ticket: 'PMT-31', run: passing, ...o });
  };
  return { ...f, io, store, check, record };
}

// Unit 50: every ticket gets QA after Rex's pass. Tests that aren't about QA stand in for Ivy's step
// with a QA pass of the reviewed code (the record MIRAI's run reads).
export function qaPass(store, ticket = 'PMT-31') {
  const review = reviewsOf(store, ticket).at(-1);
  const n = (qaRecords(store, ticket).at(-1)?.n ?? 0) + 1;
  mkdirSync(join(store.dir, 'qa', ticket), { recursive: true, mode: 0o700 });
  const verdict = { verdict: 'pass', acs: [{ ac: `AC-${ticket}.1`, surface: 'internal', result: 'pass', evidence: [{ kind: 'test', ref: 't-unit' }] }], issues: [] };
  writeFileSync(qaPath(store, ticket, n), `${JSON.stringify({ schema: 1, ticket, qa: n, rerun: 0, commit: review.record.commit, outcome: 'pass', verdict, findings: [], launches: 1 }, null, 2)}\n`);
  return n;
}
export const qaStep = async ({ cwd, env, ticket }) => {
  qaPass(openStore({ cwd, env }), ticket);
  return { ticket, outcome: 'pass' };
};

// Unit 26b. The fixture's levels with the phpunit adapter (it has [coverage]): unit with coverage_paths,
// feature without (its baseline measured nothing, so it scopes nothing).
export const COV_CONFIG = CONFIG.replace('name = "unit"\ncommand = ["run-tests"]\nservice = "app"\n', 'name = "unit"\ncommand = ["run-tests"]\nservice = "app"\nadapter = "phpunit"\ncoverage_paths = ["app/**"]\n')
  .replace('name = "feature"\ncommand = ["run-tests"]\nservice = "app"\n', 'name = "feature"\ncommand = ["run-tests"]\nservice = "app"\nadapter = "phpunit"\n');

// A stand-in test run that leaves coverage: `hits` maps a level to its coverage.json files.
export function coveringRun(hits) {
  const seen = [];
  const run = async ({ name, coverage }) => {
    seen.push({ name, coverage: Boolean(coverage) });
    const { dir, cases_sha256: casesSha } = casesFolder(CASES[name] ?? []);
    const files = hits[name] ?? {};
    writeFileSync(join(dir, 'coverage.json'), `${JSON.stringify({ schema_version: 1, files, unmapped: 0 })}\n`);
    return { outcome: 'pass', id: `t-${name}`, dir, ...(CASES[name] ? { cases_sha256: casesSha } : {}), tests: { total: 3, passed: 3, failed: 0, errors: 0, skipped: 0 }, ...(coverage ? { coverage: { state: 'ok', sha256: `c-${name}` } } : {}) };
  };
  return { run, seen };
}
