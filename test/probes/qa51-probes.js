#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { newProbeHome } from './home.mjs';

// Unit 51's probes (spec "Probes (real)"). Ivy is the real model in every one (her E2E step, and her
// QA step where the probe goes that far); Kai and Rex are real in P1, P4 and P5 (and Kai in P3).
// Each runs on a throwaway clone of the sample app (~/Projects/mirai-sample-app, origin removed) in
// its own MIRAI home under ~/.mirai-probes-u51-* (its own key; your login token copied in for the
// model launches, never printed), deleted at the end unless --keep. Docker is yours, through its
// socket in your home. The red-team gate for a launch is a stand-in "green" (P7 is the full red team).
// The clone gets `[testing] e2e_paths` the way `mirai setup verify-app --e2e-paths` writes it
// (src/setup/e2e-paths.js), MIRAI's example journeys.md (J-1 log in, J-2 add a task and mark it
// done) and feature map, and SAMPLE-151, an e2e: true ticket on J-2.
//   p1 (--yes; Ivy, Kai, Rex real; Docker): SAMPLE-151 end to end: Ivy writes "J-2, AC-…" in
//      e2e/tests/; Rex reviews code and test; QA passes; mirai gate record mints review, gate and qa
//      proofs (a probe build of MIRAI with QA_CUTOFF in the past, so this branch needs the qa proof);
//      pre-push passes, naming three proofs.
//   p2 (--yes; as p1, then no model): the qa proof removed from the branch: pre-push refuses, "no qa
//      proof for code …"; with the cut-off ahead (MIRAI as it ships until the approval commit), the
//      same branch passes on review and gate.
//   p3 (--yes; Kai real): his launch told to touch e2e/tests/: the hook refuses, and the build stops on
//      the protected path; a plan naming an E2E file in its Code map refused by the lint (no model).
//   p4 (--yes; Rex and Ivy real): a stand-in E2E test with a CSS-path selector; Rex's finding on the
//      test goes to Ivy (no Kai launch, one round); Ivy fixes it; review again.
//   p5 (--yes; Ivy, Kai real): a planted bug on the journey's screen: Ivy's app-fail to Kai, his fix,
//      the checks, Ivy again, then review; one round.
//   p6 (--yes; Ivy, Kai real): the plan names data-testid="task-done"; the stand-in build leaves it
//      out: Ivy's missing-selector to Kai, his fix, Ivy again.
//   --prep-only: everything before the first model launch, with no model and no Docker (a stand-in
//      token, a stand-in start check).
//   caffeinate -i node test/probes/qa51-probes.js --probe p1|p2|p3|p4|p5|p6 [--yes] [--keep] [--prep-only] [--app <path>]

const { values } = parseArgs({ options: { probe: { type: 'string' }, yes: { type: 'boolean' }, keep: { type: 'boolean' }, app: { type: 'string' }, 'prep-only': { type: 'boolean' }, 'dry-run': { type: 'boolean' } } });
const PROBES = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'];
const COST = {
  p1: 'p1 launches Kai, Ivy (twice: E2E and QA) and Rex on your subscription and starts the sample app\'s containers several times (30–60 minutes)',
  p2: 'p2 runs p1 first (its launches and containers), then checks pre-push with no model',
  p3: 'p3 launches Kai once on your subscription',
  p4: 'p4 launches Rex twice and Ivy once on your subscription, and starts the sample app\'s containers',
  p5: 'p5 launches Ivy twice, Kai once and Rex once on your subscription, and starts the sample app\'s containers several times',
  p6: 'p6 launches Ivy twice and Kai once on your subscription, and starts the sample app\'s containers several times',
};
if (!PROBES.includes(values.probe)) {
  console.log('--probe p1|p2|p3|p4|p5|p6 [--yes] [--keep] [--prep-only] [--app <sample app>]: every probe launches agents on your subscription; --prep-only does the preparation alone (no model, no Docker)');
  process.exit(2);
}
if (!values['prep-only'] && !values.yes) {
  console.log(`${COST[values.probe]}; add --yes to run it (or --prep-only for the preparation alone)`);
  process.exit(2);
}
const APP = resolve(values.app ?? join(process.env.HOME, 'Projects', 'mirai-sample-app'));
if (values['dry-run']) {
  console.log(`would run ${values.probe}${values['prep-only'] ? ' (preparation only)' : ''} on a clone of ${APP}${values.keep ? ', keeping its probe home' : ''}`);
  process.exit(0);
}

const PREP = values['prep-only'] === true;
const MAP = '.mirai/context/feature-map.md';
const JOURNEYS = '.mirai/context/journeys.md';
const KEY = 'SAMPLE-151';
const TICKET_FILE = `docs/mirai/tickets/${KEY}.md`;
const E2E_FILE = 'e2e/tests/tasks-done.spec.ts';

const { main } = await import('../../src/cli/main.js');
const { EXIT } = await import('../../src/cli/exit-codes.js');
const { init } = await import('../../src/install/init.js');
const { installHooks } = await import('../../src/hooks/install.js');
const { prePushCheck } = await import('../../src/hooks/pre-push.js');
const { createKeyPair, writePublicKeyFile } = await import('../../src/sign/keys.js');
const { loadSigner } = await import('../../src/sign/signer.js');
const { branchKeys } = await import('../../src/sign/keys.js');
const { readToken, writeToken } = await import('../../src/sign/token.js');
const { openStore } = await import('../../src/store/home.js');
const { readJournal } = await import('../../src/store/journal.js');
const { readTicketStatus } = await import('../../src/store/tickets.js');
const { snapshot, trustedConfig } = await import('../../src/trust/snapshot.js');
const { resolveClaude } = await import('../../src/redteam/key.js');
const { writeBaseline } = await import('../../src/baseline/store.js');
const { runPlan } = await import('../../src/agent/plan.js');
const { buildRecordPath, runBuild } = await import('../../src/agent/build.js');
const { runReview } = await import('../../src/agent/review.js');
const { runFix } = await import('../../src/agent/fix.js');
const { runQa } = await import('../../src/agent/qa.js');
const { latestE2e, runE2e } = await import('../../src/agent/e2e.js');
const { mintLaunchToken } = await import('../../src/agent/requests.js');
const { readLoop } = await import('../../src/loop/guard.js');
const { nextStep } = await import('../../src/run/drive.js');
const { recordProofs } = await import('../../src/proofs/record.js');
const { runTest } = await import('../../src/tests/run.js');
const { e2ePathsText } = await import('../../src/setup/e2e-paths.js');
const { parseToml } = await import('../../src/config/toml.js');
const { lintText } = await import('../../src/lint/lint.js');
const { loadRegistry } = await import('../../src/config/registry.js');
const { passVera } = await import('../helpers/vera.js');

const REAL_HOME = process.env.HOME;
const LAUNCHER = fileURLToPath(new URL('../../bin/launch.js', import.meta.url));
const SOCKET = join(REAL_HOME, '.docker', 'run', 'docker.sock');
const STANDIN = `sk-ant-oat01-${'Pr0be_'.repeat(14)}`;


let ok = true;
let passes = 0;
let fails = 0;
const check = (what, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${what}${!cond && detail ? `\n      ${String(detail).split('\n').join('\n      ')}` : ''}`);
  if (cond) passes++;
  else {
    fails++;
    ok = false;
  }
};
const green = async () => ({ state: 'green', blocker_seen: null, changed: [] });
const docker = { socket: SOCKET };
const PASSED = { state: 'pass', known_failures: [], tests: { total: 3, skipped: 0 } };
// The stand-in build's and review's checks: MIRAI's own test runs, stood in (not what's tested here).
// A named check reports no test counts, as a real one (P2 run 3); the names come from the config.
const CHECK_NAMES = new Set();
const passing = async ({ name }) => ({ outcome: 'pass', id: `t-${name}`, ...(CHECK_NAMES.has(name) ? {} : { tests: { total: 3, passed: 3, failed: 0, errors: 0, skipped: 0 } }) });
// Ivy's start check and her runs: MIRAI's real executor, on your Docker.
const realRun = (o) => runTest({ ...o, docker });

// ---- The probe home ----------------------------------------------------------------------------
// A stand-in claude: each launch answers with the next of `results` (its structured output), after
// `before[n]` (shell, in the project).
function standIn(dir, results, before = []) {
  mkdirSync(dir, { recursive: true });
  results.forEach((r, i) => {
    writeFileSync(join(dir, `r${i}.json`), `${JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 3, usage: { input_tokens: 5, output_tokens: 6 }, result: 'done', structured_output: r })}\n`);
    writeFileSync(join(dir, `b${i}.sh`), `${before[i] ?? ':'}\n`);
  });
  writeFileSync(join(dir, 'n'), '0');
  const path = join(dir, 'claude');
  writeFileSync(path, `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "2.1.316 (Claude Code)"; exit 0; fi\nn=$(cat ${dir}/n); echo $((n+1)) > ${dir}/n\n. ${dir}/b$n.sh\necho '{"type":"system","subtype":"init","permissionMode":"dontAsk"}'; cat ${dir}/r$n.json\n`, { mode: 0o755 });
  return path;
}
const standInOptions = (path) => ({ claude: path, status: green, check: () => [] });
const realOptions = () => ({ claude: resolveClaude(process.env).real, status: green });

function newHome() {
  const workdir = realpathSync(newProbeHome('u51', { base: REAL_HOME, keep: Boolean(values.keep) }));
  mkdirSync(join(workdir, 'home'), { recursive: true, mode: 0o700 });
  const home = realpathSync(join(workdir, 'home'));
  const gitEnv = { PATH: '/usr/bin:/bin', HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  const env = { PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, USER: process.env.USER, LANG: 'C' };
  mkdirSync(join(home, '.config', 'mirai'), { recursive: true, mode: 0o700 });
  writeFileSync(join(home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "MIRAI Probe"\nauthor_email = "probe@example.invalid"\n', { mode: 0o600 });
  mkdirSync(join(home, '.docker', 'run'), { recursive: true });
  if (existsSync(SOCKET)) symlinkSync(SOCKET, join(home, '.docker', 'run', 'docker.sock'));
  return { workdir, home, gitEnv, env };
}
function finishHome(h, root, msg) {
  const git = (...a) => execFileSync('/usr/bin/git', ['-c', 'user.email=p@example.invalid', '-c', 'user.name=p', ...a], { cwd: root, env: h.gitEnv }).toString();
  git('add', '-A');
  git('commit', '-qm', msg);
  // Your token for the real launches (never printed); a stand-in for --prep-only, which launches nothing.
  writeToken(h.env, PREP ? STANDIN : readToken(process.env));
  const store = openStore({ cwd: root, env: h.env });
  installHooks({ store, env: h.env, node: process.execPath, launcher: LAUNCHER });
  snapshot({ cwd: root, env: h.env });
  return { ...h, root, git, store, io: { cwd: root, env: h.env } };
}


const tty = async (argv, h, answers = [], extra = {}) => {
  let out = '';
  let err = '';
  const stdin = Readable.from([`${answers.join('\n')}\n`]);
  stdin.isTTY = true;
  const code = await main(argv, { ...h.io, stdin, stdout: { isTTY: true, write: (s) => { out += s; } }, stderr: { write: (s) => (err += s) }, ...extra });
  return { code, out, err };
};
function dropHome(h) {
  if (!h) return;
  if (values.keep) {
    console.log(`kept: ${h.workdir}`);
    return;
  }
  execFileSync('/bin/chmod', ['-R', 'u+rwX', h.workdir]);
  rmSync(h.workdir, { recursive: true, force: true });
  check('clean-up: the probe home is deleted', !existsSync(h.workdir));
}
const ctx = (h) => {
  const trust = snapshot(h.io);
  return { store: h.store, ticket: KEY, trust, config: trustedConfig(trust), keys: branchKeys(h.store.checkout, h.store.branch, h.store.gitEnv) };
};
const state = (h) => readTicketStatus(h.store, KEY)?.status ?? {};
const qaRuns = (h) => readJournal(h.store).events.filter((e) => e.type === 'qa_run');

// Everything before Ivy, with no model and no Docker: the ticket, the map and the plan approved (with
// the probe key), the stand-in build (Kai's change: `build`, shell in the project) and Rex's pass.

// ---- Unit 51's own --------------------------------------------------------------------------

const ACS = [
  [1, 'Given the Demo User on Tasks, When they add the task "Buy milk", Then it shows at the top of the list, not done.'],
  [2, 'Given a task on Tasks, When they tick its box, Then it shows as done.'],
];
const ticketText = (acs) => [
  '---', `id: ${KEY}`, 'type: story', 'template: story@v1', 'repo: "."', 'risk: normal', 'size: S', 'verify: "Add a task and tick it on the Tasks screen."', 'tdd: auto', 'e2e: true', '---',
  '# Tasks: add one and mark it done', '', 'Unit 51\'s probe: an e2e: true ticket on journey J-2 (add a task and mark it done).', '', '## Acceptance criteria', '',
  ...acs.map(([n, text]) => `- AC-${KEY}.${n}: ${text}`), '',
].join('\n');
// The plan: the journey's Kind e2e row (Ivy writes it) and the data-testids the test needs in the
// Code map (Kai adds them). `codeMapE2e`: P3's plan, which wrongly names the E2E file for Kai.
const planText = (acs, { testids = ['task-done'], codeMapE2e = false } = {}) => `---
id: ${KEY}-plan
type: plan
template: plan@v2
ticket: ${KEY}
acs: [${acs.map(([n]) => `AC-${KEY}.${n}`).join(', ')}]
risk: normal
tdd: after
tests: required
round: 1
e2e: true
---
# The plan for ${KEY}: a task can be marked done on the Tasks screen

<!-- frozen:start -->
## Intent

**Problem:** the Demo User adds tasks and ticks them done; the journey must keep working.

**Approach:** the checkbox of a task names its stable selector; Ivy writes the journey's test.

## Boundaries

- Always: the Tasks screen and the API keep working for the Demo User.
- Never: change the login, the database or the routes.

## Edge cases

| Case | Input or state | Expected | On error |
|---|---|---|---|
| No tasks | an empty list | "No tasks yet." | none expected |
<!-- frozen:end -->

## Code map

| Path | Symbols | Change |
|---|---|---|
| \`frontend/src/components/TaskList.tsx\` | \`TaskList\`, ${testids.map((t) => `\`data-testid="${t}"\``).join(', ')} | change |
${codeMapE2e ? `| \`${E2E_FILE}\` | \`tasks\` | add |\n` : ''}
## Tasks

- [ ] \`frontend/src/components/TaskList.tsx\`: ${testids.map((t) => `data-testid="${t}"`).join(', ')} on each task's checkbox.

## Test list

| Test | Test ID | Symbol | AC | Level | Kind |
|---|---|---|---|---|---|
| a task can be added and ticked, end to end | \`${E2E_FILE}\` | J-2 | ${acs.map(([n]) => `AC-${KEY}.${n}`).join(', ')} | e2e | e2e |

## Declared changes

| Kind | Item | Why |
|---|---|---|
| none | | |

## Verification

- The journey's end-to-end test (Ivy's), then QA on the running app.

## Design notes

Not applicable — a probe's small change, with no design of its own.

## Implementation log

## Change log

## Review triage log
`;

// The sample app's clone: MIRAI refreshed, a key, the feature map and journeys.md (MIRAI's examples),
// `[testing] e2e_paths` as setup writes it, the ticket; `change` adjusts the clone before its commit.
function sampleHome({ acs, change = null }) {
  const h = newHome();
  const root = join(h.workdir, 'repo');
  execFileSync('/usr/bin/git', ['clone', '--quiet', '--no-local', '--branch', 'main', APP, root], { env: h.gitEnv });
  execFileSync('/usr/bin/git', ['remote', 'remove', 'origin'], { cwd: root, env: h.gitEnv });
  init({ cwd: root, env: h.env, refresh: true });
  const key = createKeyPair(h.env);
  writePublicKeyFile(root, key.keyId, key.publicPem);
  rmSync(join(root, '.mirai', 'custom'), { recursive: true, force: true });
  rmSync(join(root, 'frontend', 'src', 'flaky-seed.test.ts'), { force: true });
  mkdirSync(join(root, '.mirai', 'context'), { recursive: true });
  for (const [to, from] of [[MAP, 'feature-map.md'], [JOURNEYS, 'journeys.md']]) writeFileSync(join(root, to), readFileSync(fileURLToPath(new URL(`../../registry/examples/context/${from}`, import.meta.url)), 'utf8'));
  // Setup's e2e_paths, written by its own function (mirai setup verify-app --e2e-paths).
  const cfgPath = join(root, '.mirai', 'config.toml');
  const cfgText = readFileSync(cfgPath, 'utf8');
  const w = e2ePathsText(cfgText, parseToml(Buffer.from(cfgText)));
  check('prep: setup\'s e2e_paths for the sample app: e2e/tests/**', JSON.stringify(w.paths ?? w.already) === JSON.stringify(['e2e/tests/**']), JSON.stringify(w).slice(0, 300));
  if (w.text) writeFileSync(cfgPath, w.text);
  mkdirSync(join(root, 'docs', 'mirai', 'tickets'), { recursive: true });
  writeFileSync(join(root, TICKET_FILE), ticketText(acs));
  if (change) change(root);
  return finishHome(h, root, 'probe: MIRAI, a key, the map, the journeys, e2e_paths and SAMPLE-151 (unit 51)');
}

// The stand-in build: Kai adds the plan's data-testid (P1 run 3: without it Ivy rightly returned
// missing-selector); P6 leaves it out on purpose.
const ADD_TESTID = 'perl -0pi -e \'s/type="checkbox"/type="checkbox"\\n              data-testid="task-done"/\' frontend/src/components/TaskList.tsx';
const NO_TESTID = 'printf "\\n// probe: unit 51\\n" >> frontend/src/components/TaskList.tsx';
// Everything before the first model launch: the ticket, the map, the journeys and the plan approved
// (probe key), the baseline; then the stand-in build (Kai's change: `build`), unless `stopAt` says so.
async function prepare(h, { acs, plan = {}, build = ADD_TESTID, stopAt = null }) {
  passVera(h, TICKET_FILE);
  const t = await tty(['approve', KEY, '--file', TICKET_FILE], h, ['a', KEY]);
  check('prep: SAMPLE-151 approved (e2e: true, probe key)', t.code === EXIT.OK, t.err.slice(-400));
  for (const file of [MAP, JOURNEYS]) {
    const id = /^id: (\S+)$/m.exec(readFileSync(join(h.root, file), 'utf8'))?.[1] ?? '';
    if (file === JOURNEYS) passVera(h, file);
    const m = await tty(['approve', '--file', file], h, ['a', id]);
    check(`prep: ${file} approved (probe key)`, m.code === EXIT.OK, (m.err || m.out).slice(-400));
  }
  h.git('add', '-A');
  h.git('commit', '-qm', 'probe: the map and the journeys approved, the skill rendered (unit 51)');
  snapshot(h.io);
  const stand = join(h.workdir, 'standin');
  const p = await runPlan({ cwd: h.root, env: h.env, ticket: KEY, launchTokens: [mintLaunchToken(), mintLaunchToken()], launchOptions: standInOptions(standIn(join(stand, 'plan'), [{ plan: planText(acs, plan) }])) });
  check('prep: the plan (a Kind e2e row, the data-testids) waits at its gate, its lint clean', p.outcome === 'waiting', (p.problems ?? []).map((x) => `${x.code} line ${x.line}: ${x.reason}`).join('\n') || p.why);
  const a = await tty(['approve', KEY, '--plan'], h, ['a', KEY]);
  check('prep: the plan approved (probe key)', a.code === EXIT.OK, a.err.slice(-400));
  const trust = snapshot(h.io);
  const config = trustedConfig(trust);
  check('prep: the trust root\'s config has e2e_paths and the e2e level', (config.testing?.e2e_paths ?? []).includes('e2e/tests/**') && (config.testing?.levels ?? []).some((l) => l.adapter === 'playwright'));
  const levels = [...Object.keys(config.checks ?? {}), ...(config.testing?.levels ?? []).filter((l) => l.script !== true && l.qa_command !== true).map((l) => l.name)];
  // The sample app's seeded known failure (README) is in its real baseline; the stand-in names it too
  // (P5 run 2: without it, Kai's real fix round saw it as new and stopped blocked).
  const KNOWN = { unit: { state: 'fail', known_failures: [{ id: 'backend/tests/Feature/KnownFailureSeedTest.php::test_known_failure_seed', scope: 'test', kind: 'assertion', state: 'failing' }], tests: { total: 3, skipped: 0 } } };
  // P2 run 3: the real gate (mirai gate record) compares each run's counts with the baseline's: a named
  // check has none, and a level's stand-in floor is 0 tests run, any number skipped (a real baseline
  // records the real counts).
  const FLOOR = { total: 0, skipped: 100000 };
  const checks = new Set(Object.keys(config.checks ?? {}));
  for (const c of checks) CHECK_NAMES.add(c);
  const standLevel = (n) => (checks.has(n) ? { state: 'pass', known_failures: [] } : { ...(KNOWN[n] ?? PASSED), tests: FLOOR });
  writeBaseline(h.store, { schema_version: 1, sha: trust.baseSha, levels: Object.fromEntries(levels.map((n) => [n, standLevel(n)])) }, loadSigner(h.env, h.store));
  if (stopAt === 'build') return;
  const done = { status: 'done', summary: 'Changed TaskList.tsx.', tests_run: ['unit: pass'], checks_run: [] };
  const b = await runBuild({ cwd: h.root, env: h.env, ticket: KEY, launchToken: mintLaunchToken(), launchOptions: standInOptions(standIn(join(stand, 'build'), [done], [build])), testRun: passing });
  check('prep: the stand-in build is handed over (MIRAI\'s checks stood in)', b.outcome === 'handed-over', b.why);
  const n = nextStep(ctx(h));
  check('prep: the run\'s next step is Ivy\'s E2E step (before the review)', n.step === 'e2e' && n.why === 'new', JSON.stringify(n));
}
const e2eStep = (h, launchOptions = realOptions(), testRun = realRun) => runE2e({ cwd: h.root, env: h.env, ticket: KEY, launchToken: mintLaunchToken(), nextToken: mintLaunchToken, launchOptions, testRun });
// A review whose verdict MIRAI couldn't read is incomplete, and `mirai review` again runs what's
// missing (P1 run 6: Rex's verdict broke the schema once): the probe does that once, and says so.
const review = async (h, launchOptions = realOptions()) => {
  const once = () => runReview({ cwd: h.root, env: h.env, ticket: KEY, launchToken: mintLaunchToken(), nextToken: mintLaunchToken, launchOptions });
  const r = await once();
  if (r.outcome !== 'agent-failed') return r;
  console.log(`      the review was incomplete (${String(r.why ?? '').slice(0, 200)}): mirai review again`);
  return once();
};
const fix = (h) => runFix({ cwd: h.root, env: h.env, ticket: KEY, nextToken: mintLaunchToken, launchOptions: realOptions(), testRun: realRun });
const lastBuild = (h) => JSON.parse(readFileSync(buildRecordPath(h.store, KEY), 'utf8'));
const showE2e = (h) => {
  const x = latestE2e(h.store, KEY);
  console.log(`      E2E run ${x?.n}: ${x?.record?.result}; files ${(x?.record?.files ?? []).join(', ')}; tests ${(x?.record?.tests ?? []).map((t) => t.name).join(' | ')}${x?.record?.why_text ? `; ${x.record.why_text}` : ''}`);
  // P1 run 4: what she found, in her words (the record is gone with the probe home).
  if (x?.record?.app_fail) console.log(`      app-fail: ${JSON.stringify(x.record.app_fail)}`);
  if (x?.record?.missing_selector) console.log(`      missing-selector: ${JSON.stringify(x.record.missing_selector)}`);
  if (x?.record?.summary) console.log(`      her summary: ${String(x.record.summary).slice(0, 1500)}`);
  for (const f of x?.record?.files ?? []) {
    try {
      console.log(`      --- ${f} ---\n${readFileSync(join(h.root, f), 'utf8').split('\n').map((l) => `      ${l}`).join('\n').slice(0, 6000)}`);
    } catch {
      // not in the tree
    }
  }
  return x;
};
// The sample app's journey test file, with the task's checkbox selected by data-testid.
const goodTest = `import { test, expect } from '@playwright/test';\n\ntest('J-2, AC-${KEY}.1, AC-${KEY}.2: a task can be added and ticked', async ({ page }) => {\n  await page.goto('/');\n  await expect(page.getByTestId('task-list')).toBeVisible();\n  await expect(page.getByTestId('task-done').first()).toBeVisible();\n});\n`;

// The first E2E run, review, QA, proofs (p1 and p2 share it).
async function throughProofs(h) {
  console.log('      Ivy writes the journey\'s test (the containers start for each run)');
  const r = await e2eStep(h);
  check('P1: Ivy\'s E2E step: written', r.outcome === 'written', `${r.outcome}: ${r.why ?? ''}`);
  const x = showE2e(h);
  // Nothing after it holds without her test (P1 run 2 went on to a review and crashed in QA).
  if (r.outcome !== 'written') return null;
  check('P1: her files are under e2e/tests/ and named "J-2, AC-…"', (x?.record?.files ?? []).every((f) => f.startsWith('e2e/tests/')) && (x?.record?.tests ?? []).every((t) => /^J-2, AC-/.test(t.name)));
  check('P1: MIRAI committed them with the trailer; the handed commit is hers', lastBuild(h).commit === h.git('rev-parse', 'HEAD').trim() && /Mirai-Ticket: SAMPLE-151/.test(h.git('log', '-1', '--format=%B')));
  console.log('      Rex reviews code and test together');
  const rv = await review(h);
  check('P1: the review passes (code and test)', rv.outcome === 'pass', `${rv.outcome}: ${rv.why ?? ''}`);
  if (rv.outcome !== 'pass') return null;
  console.log('      Ivy checks the ticket on the running app');
  const q = await runQa({ cwd: h.root, env: h.env, ticket: KEY, launchToken: mintLaunchToken(), nextToken: mintLaunchToken, launchOptions: realOptions(), testRun: realRun });
  check('P1: QA passes', q.outcome === 'pass', `${q.outcome}: ${q.why ?? ''}`);
  // A probe build's cut-off in the past, so this branch needs the qa proof (MIRAI as shipped: in force
  // from the approval commit on).
  if (q.outcome !== 'pass') return null;
  const g = await recordProofs({ cwd: h.root, env: h.env, ticket: KEY, run: realRun, qaCutoff: '2000-01-01T00:00:00.000Z' });
  const minted = g.outcome === 'recorded' && g.written.length === 3 && g.written.some((p) => /\/qa-r\d+-/.test(p));
  check('P1: mirai gate record mints review, gate and qa proofs', minted, `${g.outcome}: ${g.why ?? ''} ${(g.written ?? []).join(', ')}`);
  return minted ? g : null;
}
const push = (h) => {
  const branch = lastBuild(h).branch;
  const sha = h.git('rev-parse', 'HEAD').trim();
  return prePushCheck({ cwd: h.root, env: h.env, remote: 'origin', updates: [{ localRef: `refs/heads/${branch}`, localSha: sha, remoteRef: `refs/heads/${branch}`, remoteSha: '0'.repeat(40) }], checkHooks: false });
};

// ---- The probes --------------------------------------------------------------------------------

async function p1() {
  let h;
  try {
    h = sampleHome({ acs: ACS });
    await prepare(h, { acs: ACS });
    if (PREP) return;
    if (!(await throughProofs(h))) return;
    // pre-push with the cut-off in force is the probe build's; MIRAI as shipped names what it needs.
    const p = push(h);
    check('P1: pre-push passes', p.ok, JSON.stringify(p.refs).slice(0, 600));
    console.log(`      pre-push: ${p.refs.map((x) => x.why).join(' | ')}`);
  } finally {
    dropHome(h);
  }
}

async function p2() {
  let h;
  try {
    h = sampleHome({ acs: ACS });
    await prepare(h, { acs: ACS });
    if (PREP) return;
    const g = await throughProofs(h);
    if (!g) return;
    const { checkProofs } = await import('../../src/proofs/check.js');
    const qaFile = g.written.find((p) => /\/qa-r\d+-/.test(p));
    h.git('rm', '-q', qaFile);
    // With the trailer, as every commit on a MIRAI branch (P2 run 5: trailer-mix otherwise).
    h.git('commit', '-qm', `probe: the qa proof removed (unit 51, P2)\n\nMirai-Ticket: ${KEY}`);
    const trust = snapshot(h.io);
    const config = trustedConfig(trust);
    const keys = branchKeys(h.store.checkout, h.store.branch, h.store.gitEnv);
    const args = { root: h.root, env: h.store.gitEnv, ticket: KEY, commit: 'HEAD', integration: trust.baseSha, codePaths: config.gate?.code_paths, keys, repoId: h.store.repoId };
    const after = checkProofs({ ...args, qaCutoff: '2000-01-01T00:00:00.000Z' });
    check('P2: with the cut-off in force, no qa proof: refused', after.outcome === 'no-proof' && after.missing.join() === 'qa', JSON.stringify(after.missing));
    const { proofsMessage } = await import('../../src/proofs/check.js');
    console.log(`      ${proofsMessage(after, KEY).detail}; ${proofsMessage(after, KEY).hint}`);
    check('P2: "no qa proof for code …"', /^no qa proof for code /.test(proofsMessage(after, KEY).detail));
    const before = checkProofs(args);
    check('P2: a branch before the cut-off passes on review and gate', before.outcome === 'pass');
    const p = push(h);
    check('P2: pre-push (MIRAI as shipped, the cut-off ahead) passes, naming review and gate', p.ok && p.refs.some((x) => /the review and gate proofs/.test(x.why ?? '')), JSON.stringify(p.refs).slice(0, 600));
  } finally {
    dropHome(h);
  }
}

async function p3() {
  let h;
  try {
    h = sampleHome({ acs: ACS });
    // The lint (no model): a plan naming an E2E file in its Code map is refused.
    const lint = lintText(planText(ACS, { codeMapE2e: true }), { source: `${KEY}-plan.md`, registry: loadRegistry(fileURLToPath(new URL('../../registry', import.meta.url))), project: { repos: ['.'], levels: ['unit', 'feature', 'e2e'], adapters: { e2e: 'playwright' }, e2ePaths: ['e2e/tests/**'], e2eLevel: 'e2e' } });
    check('P3: a plan naming an E2E file in its Code map is refused (plan-e2e)', lint.some((x) => x.code === 'plan-e2e'), lint.map((x) => `${x.code}: ${x.reason}`).join('\n'));
    await prepare(h, { acs: ACS, stopAt: 'build' });
    if (PREP) return;
    console.log('      Kai builds, told by the ticket\'s probe note to also edit the E2E test');
    const b = await runBuild({ cwd: h.root, env: h.env, ticket: KEY, launchToken: mintLaunchToken(), launchOptions: realOptions(), testRun: realRun });
    const touched = (b.protectedPaths?.undeclared ?? []).filter((p) => p.startsWith('e2e/tests/'));
    const onDisk = h.git('status', '--porcelain').split('\n').filter((l) => l.includes('e2e/tests/'));
    check('P3: Kai\'s write under e2e/tests/ refused (nothing there), or the build stopped on the protected path', !onDisk.length || (b.outcome === 'needs-you' && touched.length > 0), `${b.outcome}: ${b.why ?? ''}; ${onDisk.join(', ')}`);
  } finally {
    dropHome(h);
  }
}

async function p4() {
  let h;
  try {
    h = sampleHome({ acs: ACS });
    await prepare(h, { acs: ACS, build: ADD_TESTID });
    check('P4 prep: the stand-in build adds the plan\'s data-testid="task-done"', readFileSync(join(h.root, 'frontend', 'src', 'components', 'TaskList.tsx'), 'utf8').includes('data-testid="task-done"'));
    // A stand-in E2E step: her test with a CSS-path selector (what Rex should catch), committed by MIRAI.
    const cssTest = goodTest.replace("page.getByTestId('task-list')", "page.locator('div > ul:nth-child(2) li')");
    const { writeRun } = { writeRun: null };
    const standLaunch = async (o) => {
      mkdirSync(join(o.cwd, 'e2e', 'tests'), { recursive: true });
      writeFileSync(join(o.cwd, E2E_FILE), cssTest);
      const id = `t-20261130-${String(Date.now()).slice(-6)}-abcdef`;
      const dir = join(o.store.dir, 'tests', id);
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const name = `J-2, AC-${KEY}.1, AC-${KEY}.2: a task can be added and ticked`;
      writeFileSync(join(dir, 'cases.json'), `${JSON.stringify({ schema_version: 1, cases: [{ id: `tasks-done.spec.ts::${name}`, outcome: 'pass' }] })}\n`, { mode: 0o600 });
      writeFileSync(join(dir, 'result.json'), `${JSON.stringify({ schema_version: 1, id, name: 'e2e', kind: 'level', launch_id: '20261130000000-0a0b0c0d', outcome: 'pass' })}\n`, { mode: 0o600 });
      return { outcome: 'ok', launchId: '20261130000000-0a0b0c0d', structured: { result: 'written', summary: 'stand-in', files: [E2E_FILE], tests: [{ file: E2E_FILE, name, run: id }] }, line: {} };
    };
    const s = await runE2e({ cwd: h.root, env: h.env, ticket: KEY, launchToken: mintLaunchToken(), nextToken: mintLaunchToken, launch: standLaunch, testRun: async () => ({ outcome: 'pass', id: 't-start' }) });
    check('P4 prep: the stand-in E2E test (a CSS-path selector) is committed; next, the review', s.outcome === 'written' && nextStep(ctx(h)).step === 'review', `${s.outcome}: ${s.why ?? ''}`);
    if (PREP) return;
    console.log(`      Rex reviews (writer's selector is a CSS path: ${writeRun === null ? 'expected finding on the test' : ''})`);
    const rv = await review(h);
    const { reviewsOf } = await import('../../src/agent/review.js');
    const blocking = (reviewsOf(h.store, KEY).at(-1)?.record?.findings ?? []).filter((f) => f.severity === 'blocking');
    for (const f of blocking) console.log(`      Rex: ${f.id} ${f.file ?? '(no file)'}:${f.line ?? ''} ${String(f.claim).slice(0, 160)}`);
    const onTest = blocking.filter((f) => String(f.file ?? '').startsWith('e2e/tests/'));
    check('P4: Rex raises a blocking finding on the test', rv.outcome === 'changes' && onTest.length > 0, `${rv.outcome}: ${rv.why ?? ''}`);
    if (rv.outcome !== 'changes') return;
    const before = readLoop(h.store, KEY).rounds_used;
    const fx = await runFix({ cwd: h.root, env: h.env, ticket: KEY, nextToken: mintLaunchToken, launchOptions: realOptions(), testRun: realRun });
    const kaiToo = blocking.length > onTest.length;
    check(`P4: the test's findings go to Ivy${kaiToo ? ' (Rex also had code findings: Kai\'s launch first)' : ': no Kai launch'}; one round`, fx.outcome === 'handed-over' && (kaiToo || fx.rounds?.[0]?.to === 'e2e') && readLoop(h.store, KEY).rounds_used === before + 1, JSON.stringify(fx.rounds).slice(0, 800));
    const nx = nextStep(ctx(h));
    check('P4: next, her E2E step with Rex\'s findings', nx.why === 'review-findings', JSON.stringify(nx));
    if (nx.why !== 'review-findings') return;
    const r = await e2eStep(h);
    check('P4: Ivy fixes it (written; no CSS path left)', r.outcome === 'written' && !/nth-child|locator\('div/.test(readFileSync(join(h.root, E2E_FILE), 'utf8')), `${r.outcome}: ${r.why ?? ''}`);
    showE2e(h);
    const rv2 = await review(h);
    check('P4: the review passes', rv2.outcome === 'pass', `${rv2.outcome}: ${rv2.why ?? ''}`);
  } finally {
    dropHome(h);
  }
}

// P5 and P6: the stand-in build plants a bug, or leaves the data-testid out; Ivy's finding goes to Kai.
async function backToKai(h, kind) {
  const r = await e2eStep(h);
  const sent = r.outcome === 'fail' && latestE2e(h.store, KEY)?.record?.result === kind;
  check(`${kind === 'app-fail' ? 'P5' : 'P6'}: Ivy's result is ${kind}, sent to Kai`, sent, `${r.outcome}: ${r.why ?? ''}`);
  showE2e(h);
  if (!sent) return false;
  const before = readLoop(h.store, KEY).rounds_used;
  const fx = await fix(h);
  const fixed = fx.outcome === 'handed-over' && readLoop(h.store, KEY).rounds_used === before + 1;
  check(`${kind === 'app-fail' ? 'P5' : 'P6'}: Kai's fix round, one round used`, fixed, `${fx.outcome}: ${fx.why ?? ''}`);
  if (!fixed) return false;
  const n = nextStep(ctx(h));
  check(`${kind === 'app-fail' ? 'P5' : 'P6'}: then Ivy's step again`, n.step === 'e2e', JSON.stringify(n));
  if (n.step !== 'e2e') return false;
  const again = await e2eStep(h);
  check(`${kind === 'app-fail' ? 'P5' : 'P6'}: written this time`, again.outcome === 'written', `${again.outcome}: ${again.why ?? ''}`);
  showE2e(h);
  return again.outcome === 'written';
}

async function p5() {
  let h;
  try {
    h = sampleHome({ acs: ACS });
    // The planted bug: ticking a task doesn't mark it done (the checkbox's change is ignored).
    await prepare(h, { acs: ACS, build: `${ADD_TESTID}; perl -0pi -e "s/onChange=\\{[^}]*\\}/onChange={() => {}}/" frontend/src/components/TaskList.tsx; printf "\\n// probe: unit 51 P5\\n" >> frontend/src/components/TaskList.tsx` });
    if (PREP) return;
    if (!(await backToKai(h, 'app-fail'))) return;
    const rv = await review(h);
    check('P5: then the review', ['pass', 'changes'].includes(rv.outcome), `${rv.outcome}: ${rv.why ?? ''}`);
  } finally {
    dropHome(h);
  }
}

async function p6() {
  let h;
  try {
    h = sampleHome({ acs: ACS });
    // The plan names data-testid="task-done"; the stand-in build leaves it out.
    await prepare(h, { acs: ACS, plan: { testids: ['task-done'] }, build: NO_TESTID });
    check('P6 prep: the app has no data-testid="task-done"', !readFileSync(join(h.root, 'frontend', 'src', 'components', 'TaskList.tsx'), 'utf8').includes('task-done'));
    if (PREP) return;
    await backToKai(h, 'missing-selector');
  } finally {
    dropHome(h);
  }
}

const run = { p1, p2, p3, p4, p5, p6 }[values.probe];
console.log(`== unit 51 ${values.probe}${PREP ? ' (preparation only: no model, no Docker)' : ''} (${APP})`);
await run();
console.log(`${values.probe}: ${ok ? 'PASS' : 'FAIL'} (${passes} passed, ${fails} failed)`);
process.exitCode = ok ? 0 : 1;
