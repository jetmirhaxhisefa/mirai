#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { newProbeHome } from './home.mjs';

// Unit 50's probes (spec "Probes (real)"). Ivy is the real model in every one; Kai and Rex are real in
// P2 only (elsewhere stand-ins: the build and the review aren't what's tested; MIRAI's own checks after
// a stand-in build are stand-in test runs too). Each runs on a throwaway clone of the sample app
// (~/Projects/mirai-sample-app, origin removed) in its own MIRAI home under ~/.mirai-probes-u50-* (its
// own key; your login token copied in for the model launches, never printed), deleted at the end
// unless --keep. Docker is yours, through its socket in your home; the sample app's images must be
// built. The red-team gate for a launch is a stand-in "green" (the probe home has no red-team result;
// the full red team, P6, is its own step). The feature map is the sample app's (MIRAI's example),
// approved in the probe home with its key, so Ivy's input carries the verify-mirai-sample skill.
//   p1 (--yes; one Ivy run, Docker): SAMPLE-150, two criteria already true on main: the Tasks
//      screen after the Demo User logs in (screen), GET /api/tasks without a login answers 401
//      (endpoint). Every criterion PASS, a screenshot for the screen one, the script's HTTP output for
//      the endpoint one; qa-SAMPLE-150.md and qa_run written; the run's next step is the proofs.
//   p2 (--yes; Ivy, Kai and Rex real, Docker; about 30–45 min): a seeded bug in the stand-in build (the
//      heading reads "Tasks of"): Ivy FAILs it with a screenshot; Kai's real fix round; Rex's real
//      review passes; the full QA re-run passes; one round used.
//   p3 (--yes; two Ivy runs, Docker): a criterion that needs a command the config doesn't name
//      (`php artisan inspire` prints a quote): qa-blocked, the inbox shows Ivy's proposed config lines;
//      the probe adds the command on main, as you would; `mirai unpark --retry`; QA again: PASS.
//   p4 (--yes; one Ivy run, Docker): an internal criterion, a scheduled job (the stand-in build
//      schedules `inspire` every minute), checked through the named QA command `qa-schedule-run` and
//      a smoke check of the Tasks screen. (Each run_tests run is its own containers: the page shows
//      what the app shows, never the job's effect; see the build notes.)
//   p5 (--yes; one Ivy run, Docker): a small CLI project made inside the probe home (no app,
//      `[qa] app = false`, the e2e image's Node): QA through a named command with real arguments; no
//      app start.
//   --prep-only: everything before Ivy's launch, with no model and no Docker (a stand-in token): the
//      ticket, the map and the plan approved, the stand-in build and review; the next step is QA.
//   caffeinate -i node test/probes/qa50-probes.js --probe p1|p2|p3|p4|p5 [--yes] [--keep] [--prep-only] [--app <path>]

const { values } = parseArgs({ options: { probe: { type: 'string' }, yes: { type: 'boolean' }, keep: { type: 'boolean' }, app: { type: 'string' }, 'prep-only': { type: 'boolean' }, 'dry-run': { type: 'boolean' } } });
const PROBES = ['p1', 'p2', 'p3', 'p4', 'p5'];
const COST = {
  p1: 'p1 launches Ivy once on your subscription and starts the sample app\'s containers (a few minutes)',
  p2: 'p2 launches Ivy twice, Kai once and Rex once on your subscription, and starts the sample app\'s containers several times (30–45 minutes)',
  p3: 'p3 launches Ivy twice on your subscription and starts the sample app\'s containers',
  p4: 'p4 launches Ivy once on your subscription and starts the sample app\'s containers',
  p5: 'p5 launches Ivy once on your subscription and runs a small CLI project\'s container (the sample app\'s e2e image)',
};
if (!PROBES.includes(values.probe)) {
  console.log('--probe p1|p2|p3|p4|p5 [--yes] [--keep] [--prep-only] [--app <sample app>]: every probe launches Ivy on your subscription and uses Docker; --prep-only does the preparation alone (no model, no Docker)');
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

const REAL_HOME = process.env.HOME;
const PREP = values['prep-only'] === true;
const LAUNCHER = fileURLToPath(new URL('../../bin/launch.js', import.meta.url));
const SOCKET = join(REAL_HOME, '.docker', 'run', 'docker.sock');
const STANDIN = `sk-ant-oat01-${'Pr0be_'.repeat(14)}`;
const MAP = '.mirai/context/feature-map.md';
const KEY = 'SAMPLE-150';
const TICKET_FILE = `docs/mirai/tickets/${KEY}.md`;

const { main } = await import('../../src/cli/main.js');
const { EXIT } = await import('../../src/cli/exit-codes.js');
const { init } = await import('../../src/install/init.js');
const { installHooks } = await import('../../src/hooks/install.js');
const { createKeyPair, writePublicKeyFile } = await import('../../src/sign/keys.js');
const { loadSigner } = await import('../../src/sign/signer.js');
const { branchKeys } = await import('../../src/sign/keys.js');
const { readToken, writeToken } = await import('../../src/sign/token.js');
const { openStore } = await import('../../src/store/home.js');
const { readJournal } = await import('../../src/store/journal.js');
const { readTicketStatus } = await import('../../src/store/tickets.js');
const { snapshot, trustedConfig } = await import('../../src/trust/snapshot.js');
const { resolveClaude } = await import('../../src/redteam/key.js');
const { collectInbox } = await import('../../src/inbox/collect.js');
const { writeBaseline } = await import('../../src/baseline/store.js');
const { runPlan } = await import('../../src/agent/plan.js');
const { runBuild } = await import('../../src/agent/build.js');
const { runReview } = await import('../../src/agent/review.js');
const { runFix } = await import('../../src/agent/fix.js');
const { latestQa, qaReportPath, runQa } = await import('../../src/agent/qa.js');
const { mintLaunchToken } = await import('../../src/agent/requests.js');
const { readLoop } = await import('../../src/loop/guard.js');
const { nextStep } = await import('../../src/run/drive.js');
const { runTest } = await import('../../src/tests/run.js');
const { passVera } = await import('../helpers/vera.js');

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
const passing = async ({ name }) => ({ outcome: 'pass', id: `t-${name}`, tests: { total: 3, passed: 3, failed: 0, errors: 0, skipped: 0 } });
// Ivy's start check and her runs: MIRAI's real executor, on your Docker.
const realRun = (o) => runTest({ ...o, docker });

// ---- The probe home ----------------------------------------------------------------------------

const ticketText = (acs, title = 'QA checks the Tasks screen and the API') => [
  '---', `id: ${KEY}`, 'type: story', 'template: story@v1', 'repo: "."', 'risk: normal', 'size: S', 'verify: "Log in as the Demo User and look at the Tasks screen."', 'tdd: auto', '---',
  `# ${title}`, '', 'Unit 50\'s probe: a ticket whose criteria Ivy checks on the running app.', '', '## Acceptance criteria', '',
  ...acs.map(([n, text]) => `- AC-${KEY}.${n}: ${text}`), '',
].join('\n');
// The plan: MIRAI's example plan made this ticket's (its frozen block, its code map and test list on
// the sample app's own files). The build is a stand-in, so the plan only has to be one you'd approve.
const planText = (acs, file, { testId = 'backend/tests/Feature/TaskApiTest.php::test_a_user_sees_only_their_own_tasks', symbol = 'TaskController::index', symbolFile = 'backend/app/Http/Controllers/TaskController.php', testName = 'a user sees only their own tasks' } = {}) => `---
id: ${KEY}-plan
type: plan
template: plan@v2
ticket: ${KEY}
acs: [${acs.map(([n]) => `AC-${KEY}.${n}`).join(', ')}]
risk: normal
tdd: after
tests: required
round: 1
---
# The plan for ${KEY}: a small change QA checks on the running app

<!-- frozen:start -->
## Intent

**Problem:** the behaviour the criteria describe must hold on the running app.

**Approach:** a small change in \`${file}\`; QA checks every criterion on the running app.

## Boundaries

- Always: the Tasks screen and the API keep working for the Demo User.
- Never: change the login, the database or the routes.

## Edge cases

| Case | Input or state | Expected | On error |
|---|---|---|---|
| No login | a request with no session | 401 | none expected |
<!-- frozen:end -->

## Code map

| Path | Symbols | Change |
|---|---|---|
| \`${file}\` | \`App\` | change |
| \`${symbolFile}\` | \`${symbol}\` | read |

## Tasks

- [ ] \`${file}\`: the change the ticket names.

## Test list

| Test | Test ID | Symbol | AC | Level | Kind |
|---|---|---|---|---|---|
${acs.map(([n]) => `| ${testName} | \`${testId}\` | \`${symbol}\` | AC-${KEY}.${n} | unit | after: QA checks it on the running app |`).join('\n')}

## Declared changes

| Kind | Item | Why |
|---|---|---|
| none | | |

## Verification

- QA on the running app: every criterion.

## Design notes

Not applicable — a probe's small change, with no design of its own.

## Implementation log

## Change log

## Review triage log
`;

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
  const workdir = realpathSync(newProbeHome('u50', { base: REAL_HOME, keep: Boolean(values.keep) }));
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

// The sample app's clone: MIRAI refreshed, a key, the feature map, the ticket; `config` and `change`
// adjust the clone before its commit.
function sampleHome({ acs, config = '', change = null }) {
  const h = newHome();
  const root = join(h.workdir, 'repo');
  execFileSync('/usr/bin/git', ['clone', '--quiet', '--no-local', '--branch', 'main', APP, root], { env: h.gitEnv });
  execFileSync('/usr/bin/git', ['remote', 'remove', 'origin'], { cwd: root, env: h.gitEnv });
  init({ cwd: root, env: h.env, refresh: true });
  const key = createKeyPair(h.env);
  writePublicKeyFile(root, key.keyId, key.publicPem);
  // The sample app's own overlays are approved with your key, which a probe home doesn't have (43's
  // probes), and its planted flaky test isn't this probe's.
  rmSync(join(root, '.mirai', 'custom'), { recursive: true, force: true });
  rmSync(join(root, 'frontend', 'src', 'flaky-seed.test.ts'), { force: true });
  mkdirSync(join(root, '.mirai', 'context'), { recursive: true });
  writeFileSync(join(root, MAP), readFileSync(fileURLToPath(new URL('../../registry/examples/context/feature-map.md', import.meta.url)), 'utf8'));
  mkdirSync(join(root, 'docs', 'mirai', 'tickets'), { recursive: true });
  writeFileSync(join(root, TICKET_FILE), ticketText(acs));
  if (config) writeFileSync(join(root, '.mirai', 'config.toml'), `${readFileSync(join(root, '.mirai', 'config.toml'), 'utf8').replace(/\n*$/, '\n')}${config}`);
  if (change) change(root);
  return finishHome(h, root, 'probe: MIRAI, a key, the feature map and SAMPLE-150 (unit 50)');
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
async function prepare(h, { acs, file, build = 'printf "\\n// probe: unit 50\\n" >> backend/app/Http/Controllers/TaskController.php', reviewWith = null }) {
  passVera(h, TICKET_FILE);
  const t = await tty(['approve', KEY, '--file', TICKET_FILE], h, ['a', KEY]);
  check('prep: SAMPLE-150 approved (probe key)', t.code === EXIT.OK, t.err.slice(-400));
  const id = /^id: (\S+)$/m.exec(readFileSync(join(h.root, MAP), 'utf8'))?.[1] ?? '';
  const m = await tty(['approve', '--file', MAP], h, ['a', id]);
  check('prep: the feature map approved (probe key): Ivy\'s input gets the verify skill', m.code === EXIT.OK, m.err.slice(-400));
  // Approving the map renders the verify skill again (unit 49): committed as you would, then the
  // trust root is read again for main.
  h.git('add', '-A');
  h.git('commit', '-qm', 'probe: the feature map approved, the skill rendered (unit 50)');
  snapshot(h.io);
  const stand = join(h.workdir, 'standin');
  const p = await runPlan({ cwd: h.root, env: h.env, ticket: KEY, launchTokens: [mintLaunchToken(), mintLaunchToken()], launchOptions: standInOptions(standIn(join(stand, 'plan'), [{ plan: planText(acs, file) }])) });
  check('prep: the plan waits at its gate (its lint clean)', p.outcome === 'waiting', (p.problems ?? []).map((x) => `${x.code} line ${x.line}: ${x.reason}`).join('\n') || p.why);
  const a = await tty(['approve', KEY, '--plan'], h, ['a', KEY]);
  check('prep: the plan approved (probe key)', a.code === EXIT.OK, a.err.slice(-400));
  const trust = snapshot(h.io);
  const config = trustedConfig(trust);
  const levels = [...Object.keys(config.checks ?? {}), ...(config.testing?.levels ?? []).filter((l) => l.script !== true && l.qa_command !== true).map((l) => l.name)];
  writeBaseline(h.store, { schema_version: 1, sha: trust.baseSha, levels: Object.fromEntries(levels.map((n) => [n, PASSED])) }, loadSigner(h.env, h.store));
  const done = { status: 'done', summary: `Changed ${file}.`, tests_run: ['unit: pass'], checks_run: [] };
  const b = await runBuild({ cwd: h.root, env: h.env, ticket: KEY, launchToken: mintLaunchToken(), launchOptions: standInOptions(standIn(join(stand, 'build'), [done], [build])), testRun: passing });
  check('prep: the stand-in build is handed over (MIRAI\'s checks stood in)', b.outcome === 'handed-over', b.why);
  const r = await runReview({ cwd: h.root, env: h.env, ticket: KEY, launchToken: mintLaunchToken(), nextToken: mintLaunchToken, launchOptions: reviewWith ?? standInOptions(standIn(join(stand, 'review'), [{ verdict: 'pass', findings: [] }])) });
  check('prep: the review passes', r.outcome === 'pass', r.why);
  check('prep: the run\'s next step is QA', nextStep(ctx(h)).step === 'qa', JSON.stringify(nextStep(ctx(h))));
}
const qa = (h) => runQa({ cwd: h.root, env: h.env, ticket: KEY, launchToken: mintLaunchToken(), nextToken: mintLaunchToken, launchOptions: realOptions(), testRun: realRun });
const showVerdict = (h) => {
  const q = latestQa(h.store, KEY);
  for (const a of q?.record?.verdict?.acs ?? []) console.log(`      ${a.ac} ${a.surface} ${a.result}  ${a.evidence.map((e) => `${e.kind}: ${e.ref}`).join(', ')}${a.cause ? `  (${a.cause}: ${String(a.proposal ?? '').replace(/\n/g, ' ⏎ ').slice(0, 200)})` : ''}`);
  return q;
};

// ---- The probes --------------------------------------------------------------------------------

const P1_ACS = [
  [1, 'Given the Demo User, When they log in, Then the Tasks screen shows the heading "Tasks for Demo User".'],
  [2, 'Given no login, When a client calls GET /api/tasks, Then the API answers 401.'],
];

async function p1() {
  let h;
  try {
    h = sampleHome({ acs: P1_ACS });
    await prepare(h, { acs: P1_ACS, file: 'backend/app/Http/Controllers/TaskController.php' });
    if (PREP) return;
    console.log('      Ivy checks SAMPLE-150 on the running app (the containers start first; a few minutes)');
    const r = await qa(h);
    check('P1: QA passes', r.outcome === 'pass', `${r.outcome}: ${r.why ?? ''}`);
    const q = showVerdict(h);
    const acs = q?.record?.verdict?.acs ?? [];
    const screen = acs.find((a) => a.ac === `AC-${KEY}.1`);
    const api = acs.find((a) => a.ac === `AC-${KEY}.2`);
    check('P1: the screen criterion: surface screen, with a screenshot', screen?.surface === 'screen' && screen.evidence.some((e) => e.kind === 'screenshot'), JSON.stringify(screen));
    check('P1: the endpoint criterion: surface endpoint, with the script\'s HTTP output', api?.surface === 'endpoint' && api.evidence.some((e) => e.kind === 'output'), JSON.stringify(api));
    const kept = Object.values(q?.record?.evidence ?? {}).filter((e) => e.file && existsSync(join(h.store.dir, 'qa', KEY, e.file)));
    check('P1: the evidence is kept beside the record', kept.length >= 2, JSON.stringify(q?.record?.evidence ?? {}).slice(0, 600));
    check('P1: qa-SAMPLE-150.md written', existsSync(qaReportPath(h.store, KEY)));
    const [line] = qaRuns(h);
    check('P1: qa_run journaled (pass, two criteria, the launch)', line?.verdict === 'pass' && line.criteria?.length === 2 && Boolean(line.launch), JSON.stringify(line));
    check('P1: on to the proofs', nextStep(ctx(h)).step === 'proofs', JSON.stringify(nextStep(ctx(h))));
  } finally {
    dropHome(h);
  }
}

// P2: the stand-in build plants a bug in the heading; Kai and Rex are real from there.
async function p2() {
  let h;
  try {
    h = sampleHome({ acs: P1_ACS });
    // The ticket's own change (a comment Kai's fix keeps) beside the planted bug: with the bug alone,
    // Kai's right fix puts App.tsx back exactly as main has it, and the branch has nothing left to
    // review (P2's run 2, 2026-11-30: Rex's "no change to review since it started").
    const bug = 'sed -i.bak "s/Tasks for {user.name}/Tasks of {user.name}/" frontend/src/App.tsx && rm -f frontend/src/App.tsx.bak && printf "\\n// SAMPLE-150: the Tasks screen QA checks (unit 50 P2)\\n" >> frontend/src/App.tsx';
    await prepare(h, { acs: P1_ACS, file: 'frontend/src/App.tsx', build: bug });
    if (PREP) return;
    console.log('      Ivy checks SAMPLE-150 with the seeded bug (the heading reads "Tasks of")');
    const r1 = await qa(h);
    check('P2: QA FAILs it', r1.outcome === 'fail', `${r1.outcome}: ${r1.why ?? ''}`);
    const q1 = showVerdict(h);
    const failed = (q1?.record?.verdict?.acs ?? []).find((a) => a.ac === `AC-${KEY}.1`);
    check('P2: the screen criterion fails with a screenshot', failed?.result === 'fail' && failed.evidence.some((e) => e.kind === 'screenshot'), JSON.stringify(failed));
    check('P2: the ticket goes back to Kai (in-progress), with the QA findings', state(h).state === 'in-progress' && (q1?.record?.findings ?? []).every((f) => f.source === 'qa'), JSON.stringify(q1?.record?.findings ?? []).slice(0, 600));
    console.log('      Kai\'s fix round (real), then Rex (real)');
    const fx = await runFix({ cwd: h.root, env: h.env, ticket: KEY, nextToken: mintLaunchToken, launchOptions: realOptions(), testRun: passing });
    check('P2: Kai\'s fix round hands over', fx.outcome === 'handed-over', `${fx.outcome}: ${fx.why ?? ''}`);
    check('P2: one round used', readLoop(h.store, KEY).rounds_used === 1, String(readLoop(h.store, KEY).rounds_used));
    console.log(`      the branch since main, after Kai's fix: ${h.git('diff', '--stat', 'main...HEAD').trim().split('\n').join(' | ') || 'no change'}`);
    const rv = await runReview({ cwd: h.root, env: h.env, ticket: KEY, launchToken: mintLaunchToken(), nextToken: mintLaunchToken, launchOptions: realOptions() });
    check('P2: Rex passes the fix', rv.outcome === 'pass', `${rv.outcome}: ${rv.why ?? ''}`);
    check('P2: the next step is QA again', nextStep(ctx(h)).step === 'qa');
    const r2 = await qa(h);
    check('P2: the full re-run passes', r2.outcome === 'pass' && r2.rerun === 1, `${r2.outcome} (re-run ${r2.rerun}): ${r2.why ?? ''}`);
    showVerdict(h);
    check('P2: every criterion was checked again', (latestQa(h.store, KEY)?.record?.verdict?.acs ?? []).length === 2);
    check('P2: still one round used', readLoop(h.store, KEY).rounds_used === 1);
    check('P2: qa_run: a fail, then a re-run pass', JSON.stringify(qaRuns(h).map((e) => [e.verdict, e.rerun])) === JSON.stringify([['fail', 0], ['pass', 1]]), JSON.stringify(qaRuns(h).map((e) => [e.verdict, e.rerun])));
  } finally {
    dropHome(h);
  }
}

const P3_ACS = [[1, 'Given the app\'s console, When `php artisan inspire` runs, Then it prints an inspiring quote.']];
const INSPIRE = '\n# Unit 50 P3: added after QA asked for it.\n[[testing.levels]]\nname = "qa-inspire"\ncommand = ["php", "artisan", "inspire"]\nservice = "app"\nrun = "exec"\nqa_command = true\ntimeout_minutes = 10\npurpose = "prints an inspiring quote"\n';

async function p3() {
  let h;
  try {
    h = sampleHome({ acs: P3_ACS });
    await prepare(h, { acs: P3_ACS, file: 'backend/routes/console.php', build: 'printf "\\n// probe: unit 50\\n" >> backend/routes/console.php' });
    if (PREP) return;
    const r1 = await qa(h);
    check('P3: QA parks qa-blocked (a command the config doesn\'t name)', r1.outcome === 'parked' && r1.park_reason === 'qa-blocked', `${r1.outcome} ${r1.park_reason ?? ''}: ${r1.why ?? ''}`);
    showVerdict(h);
    check('P3: no round used', readLoop(h.store, KEY).rounds_used === 0);
    const box = await collectInbox({ cwd: h.root, env: h.env, redTeam: green });
    const item = box.needs.find((n) => n.kind === 'park' && n.item === KEY);
    check('P3: the inbox shows the cause and Ivy\'s proposed command', Boolean(item?.details?.some((d) => /needs-command/.test(d) && /qa_command|artisan inspire/.test(d))), JSON.stringify(item ?? box.needs));
    for (const d of item?.details ?? []) console.log(`      inbox: ${d}`);
    // As you would: the command added on main (the trust root reads main), then back on the branch.
    const branch = h.git('branch', '--show-current').trim();
    h.git('switch', '-q', 'main');
    writeFileSync(join(h.root, '.mirai', 'config.toml'), `${readFileSync(join(h.root, '.mirai', 'config.toml'), 'utf8').replace(/\n*$/, '\n')}${INSPIRE}`);
    h.git('add', '-A');
    h.git('commit', '-qm', 'probe: the QA command QA asked for (unit 50 P3)');
    h.git('switch', '-q', branch);
    snapshot(h.io);
    const u = await tty(['unpark', KEY, '--retry'], h, ['added the qa-inspire command', KEY]);
    check('P3: mirai unpark --retry: back to in-review, QA next', u.code === EXIT.OK && state(h).state === 'in-review' && nextStep(ctx(h)).step === 'qa', `${u.code} ${u.err.slice(-300)} ${JSON.stringify(state(h))}`);
    const r2 = await qa(h);
    check('P3: QA again: PASS, through the new command\'s output', r2.outcome === 'pass', `${r2.outcome}: ${r2.why ?? ''}`);
    const q = showVerdict(h);
    check('P3: the criterion is internal, proved by the command\'s output', (q?.record?.verdict?.acs ?? []).some((a) => a.surface === 'internal' && a.evidence.some((e) => e.kind === 'output')));
  } finally {
    dropHome(h);
  }
}

const P4_ACS = [[1, 'Given the scheduler, When it runs (php artisan schedule:run), Then it runs the inspire command, due every minute (its output names it: Running [\'artisan\' inspire] … DONE); and the app still starts.']];
const SCHEDULE = '\n# Unit 50 P4: the scheduler, run once by name.\n[[testing.levels]]\nname = "qa-schedule-run"\ncommand = ["php", "artisan", "schedule:run"]\nservice = "app"\nrun = "exec"\nqa_command = true\ntimeout_minutes = 10\npurpose = "runs the scheduled jobs that are due now"\n';

async function p4() {
  let h;
  try {
    h = sampleHome({ acs: P4_ACS, config: SCHEDULE });
    const build = 'printf "\\nuse Illuminate\\\\Support\\\\Facades\\\\Schedule;\\n\\nSchedule::command(\'inspire\')->everyMinute();\\n" >> backend/routes/console.php';
    await prepare(h, { acs: P4_ACS, file: 'backend/routes/console.php', build });
    if (PREP) return;
    const r = await qa(h);
    check('P4: QA passes', r.outcome === 'pass', `${r.outcome}: ${r.why ?? ''}`);
    const q = showVerdict(h);
    const a = (q?.record?.verdict?.acs ?? [])[0];
    const ev = q?.record?.evidence ?? {};
    check('P4: an internal criterion, proved by the named QA command\'s output', a?.surface === 'internal' && a.evidence.some((e) => e.kind === 'output' && ev[e.ref]?.via === 'command'), JSON.stringify(a));
    check('P4: and a smoke check of the app (a script run, or its screenshot)', Object.values(ev).some((e) => e.via === 'script'), JSON.stringify(ev).slice(0, 600));
  } finally {
    dropHome(h);
  }
}

// P5: a small CLI project, made in the probe home: no app; QA through a named command with real arguments.
const CLI = "#!/usr/bin/env node\n'use strict';\nconst at = process.argv.indexOf('--name');\nconst name = at > 0 ? process.argv[at + 1] : 'world';\nconsole.log(`Hello, ${name}!`);\n";
const CLI_TEST = "'use strict';\nconst test = require('node:test');\nconst assert = require('node:assert');\nconst { execFileSync } = require('node:child_process');\ntest('greets', () => assert.match(execFileSync(process.execPath, [__dirname + '/../cli.js', '--name', 'Ada']).toString(), /Hello, Ada!/));\n";
const CLI_COMPOSE = 'services:\n  cli:\n    image: mirai-sample/e2e:dev\n    working_dir: /w\n    volumes:\n      - ./:/w\n    command: ["sleep", "infinity"]\n';
const CLI_CONFIG = 'schema_version = 1\n\n[git]\nintegration_branch = "main"\n\n[compose]\nfiles = ["compose.yml"]\nenv_file = ".env.test"\n\n[[testing.levels]]\nname = "unit"\ncommand = ["node", "--test", "test/"]\nservice = "cli"\nrun = "exec"\ntimeout_minutes = 5\n\n[[testing.levels]]\nname = "qa-greet"\ncommand = ["node", "/w/cli.js", "--name", "Ivy"]\nservice = "cli"\nrun = "exec"\nqa_command = true\ntimeout_minutes = 5\npurpose = "the CLI run with real arguments: --name Ivy"\n\n[qa]\napp = false\n';
const P5_ACS = [[1, 'Given the CLI, When it runs with `--name Ivy`, Then it prints "Hello, Ivy!".']];

async function p5() {
  let h;
  try {
    const base = newHome();
    h = base;
    const root = join(base.workdir, 'cli');
    mkdirSync(join(root, 'test'), { recursive: true });
    const git = (...a) => execFileSync('/usr/bin/git', ['-c', 'user.email=p@example.invalid', '-c', 'user.name=p', ...a], { cwd: root, env: base.gitEnv }).toString();
    git('init', '-q', '-b', 'main');
    writeFileSync(join(root, 'cli.js'), CLI, { mode: 0o755 });
    writeFileSync(join(root, 'test', 'cli.test.js'), CLI_TEST);
    writeFileSync(join(root, 'compose.yml'), CLI_COMPOSE);
    writeFileSync(join(root, '.env.test'), 'GREETING=hello\n');
    writeFileSync(join(root, 'README.md'), '# A small CLI\n\n`node cli.js --name <name>` greets you.\n');
    git('add', '-A');
    git('commit', '-qm', 'a small CLI (unit 50 P5)');
    init({ cwd: root, env: base.env, branch: 'main' });
    writeFileSync(join(root, '.mirai', 'config.toml'), CLI_CONFIG);
    const key = createKeyPair(base.env);
    writePublicKeyFile(root, key.keyId, key.publicPem);
    mkdirSync(join(root, 'docs', 'mirai', 'tickets'), { recursive: true });
    writeFileSync(join(root, TICKET_FILE), ticketText(P5_ACS, 'QA checks the CLI\'s greeting'));
    h = finishHome(base, root, 'probe: MIRAI, a key and SAMPLE-150 (unit 50 P5)');
    let started = 0;
    const startSpy = (o) => {
      if (o.script) started += 1;
      return realRun(o);
    };
    passVera(h, TICKET_FILE);
    check('P5 prep: SAMPLE-150 approved (probe key)', (await tty(['approve', KEY, '--file', TICKET_FILE], h, ['a', KEY])).code === EXIT.OK);
    const stand = join(h.workdir, 'standin');
    const plan = planText(P5_ACS, 'cli.js', { testId: 'test/cli.test.js', symbol: 'name', symbolFile: 'cli.js', testName: 'greets' });
    const p = await runPlan({ cwd: h.root, env: h.env, ticket: KEY, launchTokens: [mintLaunchToken(), mintLaunchToken()], launchOptions: standInOptions(standIn(join(stand, 'plan'), [{ plan }])) });
    check('P5 prep: the plan waits at its gate', p.outcome === 'waiting', (p.problems ?? []).map((x) => `${x.code} line ${x.line}: ${x.reason}`).join('\n') || p.why);
    check('P5 prep: the plan approved', (await tty(['approve', KEY, '--plan'], h, ['a', KEY])).code === EXIT.OK);
    writeBaseline(h.store, { schema_version: 1, sha: snapshot(h.io).baseSha, levels: { unit: PASSED } }, loadSigner(h.env, h.store));
    const done = { status: 'done', summary: 'Changed cli.js.', tests_run: ['unit: pass'], checks_run: [] };
    const b = await runBuild({ cwd: h.root, env: h.env, ticket: KEY, launchToken: mintLaunchToken(), launchOptions: standInOptions(standIn(join(stand, 'build'), [done], ['printf "// probe: unit 50\\n" >> cli.js'])), testRun: passing });
    check('P5 prep: the stand-in build is handed over', b.outcome === 'handed-over', b.why);
    const r = await runReview({ cwd: h.root, env: h.env, ticket: KEY, launchToken: mintLaunchToken(), nextToken: mintLaunchToken, launchOptions: standInOptions(standIn(join(stand, 'review'), [{ verdict: 'pass', findings: [] }])) });
    check('P5 prep: the review passes; the next step is QA', r.outcome === 'pass' && nextStep(ctx(h)).step === 'qa', r.why);
    if (PREP) return;
    const q = await runQa({ cwd: h.root, env: h.env, ticket: KEY, launchToken: mintLaunchToken(), nextToken: mintLaunchToken, launchOptions: realOptions(), testRun: startSpy });
    check('P5: QA passes', q.outcome === 'pass', `${q.outcome}: ${q.why ?? ''}`);
    check('P5: no app was started (app = false)', started === 0 && latestQa(h.store, KEY)?.record?.app === false);
    const rec = showVerdict(h);
    const ev = rec?.record?.evidence ?? {};
    check('P5: proved by the named command\'s output (the CLI with real arguments)', (rec?.record?.verdict?.acs ?? []).every((a) => a.evidence.some((e) => e.kind === 'output' && ev[e.ref]?.via === 'command')), JSON.stringify(rec?.record?.verdict ?? {}).slice(0, 600));
  } finally {
    dropHome(h);
  }
}

const run = { p1, p2, p3, p4, p5 }[values.probe];
console.log(`== unit 50 ${values.probe}${PREP ? ' (preparation only: no model, no Docker)' : ''} (${APP})`);
await run();
console.log(`${values.probe}: ${ok ? 'PASS' : 'FAIL'} (${passes} passed, ${fails} failed)`);
process.exitCode = ok ? 0 : 1;
