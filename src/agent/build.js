import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';

import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { againstBaseline } from '../baseline/compare.js';
import { knownFailures, readBaseline } from '../baseline/store.js';
import { INPUT_LIMITS } from '../launch/strict.js';
import { readFrontmatter } from '../lint/frontmatter.js';
import { tableIn } from '../lint/checks.js';
import { scanMarkdown } from '../lint/markdown.js';
import { parkTicket } from '../loop/park.js';
import { attemptsOf, clearOldWork, replanTicket, startAttempt } from '../run/set-aside.js';
import { againLeft } from '../run/again.js';
import { epicNow } from '../epic/tip.js';
import { recheckPlan } from './plan-check.js';
import { sharedFileProblems } from './shared-files.js';
import { attemptOf, buildRecordPath, MAX_NEW_PLANS, newPlansOf, readBuild } from '../store/attempt.js';
import { isWriteStaging } from './staging.js';
import { beforeLaunch, settleLaunch } from '../loop/guard.js';
import { checksFault, envFault } from '../run/faults.js';
import { saveCutShort } from './cut-short.js';
import { replaceWrongTests } from './replace-tests.js';
import { usageCheck, usageStop } from '../loop/ledger.js';
import { TICKET } from '../status/machines.js';
import { move } from '../status/move.js';
import { branchKeys } from '../sign/keys.js';
import { contentHash } from '../sign/sign.js';
import { atomicWrite, ensurePrivateDir } from '../store/files.js';
import { commitOf, fileAt, lsTree, symbolicBranch, isAncestor, changedNames, workTreeChanges } from '../store/git.js';
import { isMigration, migrationProblem } from './migrations.js';
import { endMove, startMove } from '../store/moving.js';
import { readJournal, ticketFacts, withSeq } from '../store/journal.js';
import { ownerWorkInputs } from '../handover/inputs.js';
import { readRunState, writeRunState } from '../store/run.js';
import { readTicketStatus, writeTicketStatus } from '../store/tickets.js';
import { runTest } from '../tests/run.js';
import { changeOf, classify, ignoredFingerprint, protectionRules } from '../trust/protected.js';
import { e2eLevelOf, e2ePathsOf, isE2ePath } from '../config/e2e.js';
import { snapshot, trustedConfig, trustedRegistry } from '../trust/snapshot.js';
import { branchName, prepareBranch, ticketSlug } from './branch.js';
import { checkLine } from './progress.js';
import { verifyBranchAt } from '../store/branch-record.js';
import { epicFor, epicHost, pushStart, ticketBusyElsewhere, ticketBusyRefusal, landedElsewhere, landedElsewhereRefusal } from '../epic/branch.js';
import { writeHeartbeat } from '../store/run.js';
import { addCheckpoint } from './checkpoints.js';
import { decisionsFrom, DECISIONS_SCHEMA, parkForQuestions, planDecisionsPath, questionsFrom, QUESTIONS_SCHEMA, recordDecisions, softQuestion } from './decisions.js';
import { commitStep } from './commit.js';
import { loadRecordSigner } from '../sign/signer.js';
import { installDependencies, releaseInstalls } from './install.js';
import { keepLineEndings } from './line-endings.js';
import { newDependencies } from './deps.js';
import { conventionLines, conventionNames, planInputs } from './inputs.js';
import { withStepFiles } from './fit.js';
import { AGENT, approvalPath, declaredChanges, filesAt, LAUNCH_OPTIONS, namerOf, planApproval, ticketRecord } from './plan.js';
import { fullName } from './names.js';
import { checkLaunchToken } from './requests.js';
import { inRun, launchInRun, preGate } from './run.js';
import { checkNothingHidden } from './scope.js';
import { trustedAdapters } from '../tests/adapters.js';
import { addConfirmedRed, addUnlocks, fewerTests, plannedTestsKept, readConfirmedRed } from './unlock.js';
import { floorGuard, markersOf, MAX_RED_ROUNDS, RED_LOCK_WAY, redLocked, redCheck, redProblems, redRows, rowCounts, tddOf, testFilesOf, testRows } from './tdd.js';

// The build step (unit 21b; design/01 §7, R-M4, R3-C2, R3-M2). Kai, as developer, works from the plan
// you approved, on the ticket's own branch, and runs the tests and checks itself through MIRAI's
// server before it hands over: what fails inside its session costs no round. Then MIRAI checks
// what it did: the launch's own checks (19a, 19b), protected paths against the plan's declared
// ones, new dependencies against the plan's, and a test run of its own, judged against your
// baseline. Nothing is committed (unit 22); a refused run's files stay for you.

export const BUILD_ROLE = 'developer';
export const BUILD_MAX_TURNS = 150;
export const BUILD_TIMEOUT_MS = 60 * 60_000;
const handoverSchema = (statuses) => Object.freeze({
  type: 'object',
  properties: {
    status: { type: 'string', enum: statuses },
    summary: { type: 'string', description: 'what you changed, file by file, in a few lines' },
    tests_run: { type: 'array', items: { type: 'string' }, description: 'the test levels or files you ran, with their results' },
    checks_run: { type: 'array', items: { type: 'string' }, description: 'the named checks you ran, with their results' },
    blocked_reason: { type: 'string', description: 'with status blocked: why you stopped' },
    // Unit 56 (56-36, F26): said in the MR under "Beyond the plan".
    beyond_plan: { type: 'array', maxItems: 10, items: { type: 'string', maxLength: 200 }, description: 'changes you made that the plan didn\'t list, one line each, plain text (at most 10 lines of 200 characters)' },
    // Unit 56c (56c-1, F171): a blocked green half or fix round whose own locked red test is wrong.
    blocked_kind: { type: 'string', enum: ['red-test-wrong', 'product-question', 'needs-ticket', 'old-test-changes', 'other'], description: 'with status blocked: red-test-wrong when a test from your red handover (locked) is itself wrong; product-question only for a choice that can\'t be undone, or two approved documents that contradict each other (in questions); needs-ticket when the work needs code that another ticket of the same epic builds and that ticket hasn\'t landed yet (name it in needs_ticket); old-test-changes when a test from before this ticket has to change and the plan doesn\'t declare it; else other' },
    // Unit 58i (58i-19, F282): the ticket of the same epic this one needs (MIRAI checks it).
    needs_ticket: { type: 'string', maxLength: 40, description: 'with blocked_kind needs-ticket: the key of the ticket of the same epic whose code this one needs (for example SAMPLE-603)' },
    // Unit 58i (58i-7): kind 2, the choices Kai made; kind 3, the product questions he can't answer.
    decisions: DECISIONS_SCHEMA,
    questions: QUESTIONS_SCHEMA,
    wrong_tests: { type: 'array', maxItems: 5, items: { type: 'object', properties: { file: { type: 'string', maxLength: 300 }, why: { type: 'string', maxLength: 300 } }, required: ['file', 'why'], additionalProperties: false }, description: 'with blocked_kind red-test-wrong: each locked test file that is wrong, and why (at most 5)' },
  },
  required: ['status', 'summary'],
  additionalProperties: false,
});
export const HANDOVER_SCHEMA = handoverSchema(['done', 'blocked']);
// Unit 23's red handover: the tests and the stubs, no implementation.
export const RED_HANDOVER_SCHEMA = handoverSchema(['red', 'blocked']);

const fail = (message, code, exit = EXIT.BLOCKED, hint) => Object.assign(new MiraiError(message, exit), { code, hint });
const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').slice(0, max) : null);

// The handover from the run's structured output, or { problem }. A file the agent wrote is never it.
export function handoverFrom(structured, { statuses = ['done', 'blocked'] } = {}) {
  const s = structured;
  if (s === null || typeof s !== 'object' || Array.isArray(s)) return { problem: 'the run\'s structured output has no handover' };
  if (Object.keys(s).some((k) => !Object.hasOwn(HANDOVER_SCHEMA.properties, k))) return { problem: 'the handover has fields MIRAI doesn\'t take' };
  if (!statuses.includes(s.status) || typeof s.summary !== 'string') return { problem: `the handover needs a status (${statuses.join(' or ')}) and a summary` };
  const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 50).map((x) => text(x, 300)) : []);
  // Unit 56 (56-36): optional; one line each (a line break becomes a space), kept only when given.
  const beyond = Array.isArray(s.beyond_plan) ? s.beyond_plan.filter((x) => typeof x === 'string').map((x) => text(x.replace(/[\r\n\t]+/g, ' '), 200).trim()).filter(Boolean).slice(0, 10) : [];
  // Unit 56c (56c-1): kept only with status blocked; a file is a repo path as Kai wrote it.
  const kind = s.status === 'blocked' && ['red-test-wrong', 'product-question', 'needs-ticket', 'old-test-changes', 'other'].includes(s.blocked_kind) ? s.blocked_kind : null;
  // Unit 58i (58i-19): kept only with needs-ticket, a plain key as written (the queue checks it).
  const needs = kind === 'needs-ticket' && typeof s.needs_ticket === 'string' && /^[A-Za-z][A-Za-z0-9]{0,9}-\d{1,9}$/.test(s.needs_ticket.trim()) ? s.needs_ticket.trim() : null;
  // Unit 58i (58i-7): at most 20 of each, one plain line per field.
  const decisions = decisionsFrom(s.decisions);
  const questions = questionsFrom(s.questions);
  const wrong = kind === 'red-test-wrong' && Array.isArray(s.wrong_tests) ? s.wrong_tests.filter((w) => w && typeof w.file === 'string' && typeof w.why === 'string').slice(0, 5).map((w) => ({ file: text(w.file.replace(/[\r\n\t]+/g, ' '), 300).trim().replace(/^\.\//, ''), why: text(w.why.replace(/[\r\n\t]+/g, ' '), 300).trim() })).filter((w) => w.file) : [];
  return { status: s.status, summary: text(s.summary, 4000), tests_run: list(s.tests_run), checks_run: list(s.checks_run), blocked_reason: text(s.blocked_reason, 1000), ...(beyond.length ? { beyond_plan: beyond } : {}), ...(kind ? { blocked_kind: kind } : {}), ...(needs ? { needs_ticket: needs } : {}), ...(wrong.length ? { wrong_tests: wrong } : {}), ...(decisions.length ? { decisions } : {}), ...(questions.length ? { questions } : {}) };
}

// Unit 56c (56c-1, F171): a blocked hand-over that says its own locked red test is wrong is taken
// only when this build's red check confirmed red and every file it names is under that lock;
// anything else is a plain `blocked`. Returns the files [{ file, why }] or null.
export function wrongRedTests(handover, red) {
  if (handover?.status !== 'blocked' || handover.blocked_kind !== 'red-test-wrong') return null;
  const files = handover.wrong_tests ?? [];
  if (!red?.commit || !files.length) return null;
  const locked = new Set(red.files ?? []);
  return files.every((w) => locked.has(w.file)) ? files : null;
}

// Unit 58j (T3): what he settles himself.
const DECIDE_LINE = 'What the plan leaves open and can be undone, decide yourself: take the narrower choice for who may see or do something, and list each in `decisions` (choice, why, reversible, the document that should have said it).';

export function buildPrompt({ ticket, branch, ownerWork = false, conventions = [] }) {
  return [
    `Your step: build. The ticket: ${ticket}. You're on its branch, ${branch}.`,
    'The input folder holds plan.md (the plan the human approved: your only source of truth), ticket.md and index.json.',
    // Unit 46 (Decision 7): the owner did part of it by hand.
    ...(ownerWork ? ['owner-work.md lists the acceptance criteria the human owner already finished by hand, with their commits: build only what the plan still needs, and leave the owner\'s work as it is.'] : []),
    'Follow the plan\'s tasks and test list. Write tests the way this project already does. Change nothing the plan doesn\'t name, add no dependency it doesn\'t declare, and never commit.',
    // Unit 56b (B1): the project's merged conventions.
    ...conventionLines(conventions, 'build'),
    'Before you hand over, run the tests with mcp__mirai__run_tests and the named checks with mcp__mirai__run_check, and fix what fails.',
    DECIDE_LINE,
    'Hand over with your structured output: status done, or blocked with the reason when the plan can\'t be built as it is.',
  ].join('\n');
}

// Unit 23: the red handover, a red round's, and the green resume after it.
export function redPrompt({ ticket, branch, earlier = [], conventions = [] }) {
  return [
    `Your step: build, its red half. The ticket: ${ticket}. You're on its branch, ${branch}.`,
    'The input folder holds plan.md (the plan the human approved: your only source of truth), ticket.md and index.json.',
    'Write the tests the plan\'s test list names (its red and characterization rows; after rows come later), the way this project already writes tests. For each new symbol they call, add a stub that compiles and returns a wrong value, so each red test fails by its check, not by an error. Write no implementation yet.',
    'Run them with mcp__mirai__run_tests: red rows must fail by an assertion, characterization rows must pass. Change nothing else, add no dependency, and never commit.',
    'Run the named checks with mcp__mirai__run_check too: nothing they report may be in your test files, which are locked after this step.',
    ...conventionLines(conventions, 'build'),
    ...(earlier.length ? [`This branch already has code from an earlier plan of this ticket. MIRAI confirmed these tests red then, so they may pass now; keep their test IDs and don't break the code to make them fail: ${earlier.join(', ')}. A new red row must still fail by an assertion.`] : []),
    'Hand over with your structured output: status red, or blocked with the reason. MIRAI then runs them itself and, when it confirms red, sends you on to green.',
  ].join('\n');
}
export function redRoundPrompt({ ticket, round }) {
  return [
    `Your step: build, red again (red round ${round}). The ticket: ${ticket}.`,
    'MIRAI ran the red and characterization tests itself, and red.json in the input folder lists the rows that aren\'t right yet, with why.',
    'An entry with `check` is a named check that fails on your test files: its output says what; fix those files and run that check again.',
    'Fix exactly those: a test that passes already doesn\'t test the new behaviour; one that fails with an error or a load failure needs its stub (a wrong value, not a missing symbol); a characterization test must pass on today\'s code. Still no implementation.',
    'Hand over again with status red, or blocked with the reason.',
  ].join('\n');
}
export function greenPrompt({ ticket, conventions = [] }) {
  return [
    `Your step: build, its green half. The ticket: ${ticket}. MIRAI confirmed red: each red test fails by its check.`,
    'Now write the implementation the plan\'s tasks name, and the after rows\' tests. The tests from your red handover are locked: don\'t change them (only a new plan unlocks them), and add no skip or focus marker anywhere.',
    ...conventionLines(conventions, 'build'),
    'Before you hand over, run the tests with mcp__mirai__run_tests and the named checks with mcp__mirai__run_check, and fix what fails.',
    DECIDE_LINE,
    'Hand over with your structured output: status done, or blocked with the reason when the plan can\'t be built as it is.',
    // Unit 56c (56c-1, F171): the one way out of a wrong locked test.
    RED_TEST_WRONG_LINE,
  ].join('\n');
}
export const RED_TEST_WRONG_LINE = 'If a test from your red handover is itself wrong (it checks something the criteria don\'t say, or can\'t pass with correct code), don\'t work around it: hand over status blocked, blocked_kind red-test-wrong, and wrong_tests with each such file and why. MIRAI then re-plans those tests by itself.';

// Unit 56c (F179): how many of a run's skipped cases are in the project's E2E paths (the case's
// file as the report names it, from the repo or from the level's report root). 0 when the run's
// cases can't be read or don't match their hash: the guard then counts every skip, as before.
export function e2eSkipsIn(cases, { paths = [], reportRoot = null } = {}) {
  if (!paths.length) return 0;
  const root = typeof reportRoot === 'string' ? reportRoot.replace(/\/+$/, '') : '';
  return (cases ?? []).filter((c) => c && c.outcome === 'skip' && typeof c.id === 'string' && c.id.includes('::')).filter((c) => {
    const f = c.id.slice(0, c.id.indexOf('::'));
    return isE2ePath(paths, f) || (root !== '' && isE2ePath(paths, `${root}/${f}`));
  }).length;
}
function e2eSkipsOf(store, result, config, name) {
  try {
    if (!result?.id || typeof result.cases_sha256 !== 'string' || !(result.tests?.skipped > 0)) return 0;
    const bytes = readFileSync(join(store.dir, 'tests', result.id, 'cases.json'));
    if (createHash('sha256').update(bytes).digest('hex') !== result.cases_sha256) return 0;
    const level = (config.testing?.levels ?? []).find((l) => l?.name === name) ?? null;
    return e2eSkipsIn(JSON.parse(bytes.toString('utf8')).cases, { paths: e2ePathsOf(config), reportRoot: level?.report_root ?? null });
  } catch {
    return 0;
  }
}

// MIRAI's own test run after a handover: every named check, then every test level, each judged
// against the baseline for `base` (D-45). { verdict: 'pass' | 'fail' | 'unknown', runs, why? }.
// No baseline is never green, even when every run passed (the spec; 21b review), and a baseline
// that doesn't verify stops (`baseline-invalid`): it may have been tampered with. Until unit 23's
// floor guard, a level that ran fewer tests, or skipped more, than at baseline can't be called
// green either: deleting or skipping a test must not buy a pass (21b review).
export async function testsAfter({ cwd, env, store, trust, config, keys, base, run = runTest, signal = null, onCheck = null }) {
  // A script level (unit 49) runs only with a script, never to judge a step.
  const names = [...Object.keys(config.checks ?? {}).sort(), ...(config.testing?.levels ?? []).filter((l) => l.script !== true && l.qa_command !== true).map((l) => l.name)];
  const baseline = readBaseline(store, base, { keys });
  const runs = [];
  // Each check and level as it starts and ends (unit 21e); a display only, never the run's cost.
  const told = (c) => {
    try {
      onCheck?.(c);
    } catch {
      // the caller's display
    }
  };
  for (const name of names) {
    let result;
    const startedAt = Date.now();
    told({ kind: 'check', name, state: 'running' });
    try {
      result = await run({ cwd, env, name, store, trust, by: 'build', signal });
    } catch (err) {
      result = err.result ?? { outcome: 'env-fault', code: err.code ?? 'error', message: String(err.message).slice(0, 300) };
    }
    let judged = againstBaseline(result, baseline ? knownFailures(baseline, name) : null);
    const then = baseline?.levels?.[name]?.tests;
    const now = result.tests;
    // Unit 56c (F179, found in R2): a skipped case in the project's E2E paths isn't the developer's
    // (he can't write there): Ivy's step (F178) and QA check those. The guard counts the others.
    const nowSkipped = Math.max(0, (now?.skipped ?? 0) - e2eSkipsOf(store, result, config, name));
    if (judged.verdict === 'pass' && then && now && ((now.total ?? 0) < (then.total ?? 0) || nowSkipped > (then.skipped ?? 0))) {
      // Unit 56c (found in R2): only the half that is true ("fewer tests ran (5 against 1)" read wrong).
      const fewer = (now.total ?? 0) < (then.total ?? 0) ? `fewer tests ran (${now.total ?? 0} against ${then.total ?? 0})` : null;
      const skipped = nowSkipped > (then.skipped ?? 0) ? `more were skipped (${nowSkipped} against ${then.skipped ?? 0})` : null;
      judged = { verdict: 'unknown', fresh: [], why: `${[fewer, skipped].filter(Boolean).join(' and ')} than at baseline` };
    } else if (judged.verdict === 'pass' && Boolean(then) !== Boolean(now)) {
      judged = { verdict: 'unknown', fresh: [], why: `its test counts can't be compared with the baseline's (${then ? 'none now' : 'none at baseline'})` };
    }
    // What a fix round is given (unit 21c): the failing tests' messages and the output's tail,
    // from MIRAI's own run, capped, the new failures first (21c re-review).
    const isNew = new Set(judged.fresh ?? []);
    const failing = Array.isArray(result.failing) ? [...result.failing].sort((a, b) => Number(isNew.has(b.id ?? b.name)) - Number(isNew.has(a.id ?? a.name))).slice(0, 50).map((f) => ({ id: f.id ?? null, ...(f.name ? { name: f.name } : {}), kind: f.kind ?? null, message: typeof f.message === 'string' ? f.message.slice(0, 500) : null })) : [];
    const tail = typeof result.output?.tail === 'string' ? result.output.tail.slice(-4000) : null;
    // Unit 52 (52-8): a run cut by an environment fault (Docker, the stack, an image, the disk) says
    // which, so the step's checks are run again instead of the agent, or the step stopping.
    const fault = judged.verdict === 'unknown' ? envFault({ ...result, name }) : null;
    runs.push({ name, outcome: result.outcome, id: result.id ?? null, tests: now ?? null, case_files: Array.isArray(result.case_files) ? result.case_files : [], ...judged, ...(judged.verdict === 'fail' ? { failing, output_tail: tail } : {}), ...(fault ? { fault: { code: fault.code, why: fault.why, level: name, ...(fault.service ? { service: fault.service } : {}) } } : {}) });
    told({ kind: 'check', name, state: judged.verdict === 'fail' ? `fail (${(judged.fresh ?? []).length} new)` : judged.verdict === 'pass' && result.outcome === 'fail' ? 'pass, only known failures' : judged.verdict === 'unknown' ? `unknown${judged.why ? `: ${String(judged.why).slice(0, 80)}` : ''}` : judged.verdict, seconds: (Date.now() - startedAt) / 1000 });
  }
  const incomplete = baseline && baseline.complete === false;
  const verdict = runs.some((r) => r.verdict === 'fail') ? 'fail' : !baseline || incomplete || names.length === 0 || runs.some((r) => r.verdict === 'unknown') ? 'unknown' : 'pass';
  const why = names.length === 0 ? 'the project has no named checks or test levels' : !baseline ? `there's no baseline for ${base.slice(0, 12)}: record it on the integration branch (mirai baseline)` : incomplete ? `the baseline for ${base.slice(0, 12)} isn't complete: finish it (mirai baseline)` : null;
  return { verdict, runs, ...(why ? { why } : {}) };
}

// The work tree as a build left it, from where its branch left base: HEAD, and every changed path
// with a hash of its bytes (or its link's target), so a recheck runs on exactly that tree.
// `ignored`: ignoredFingerprint's map of the ignored files under protected paths, so an edit inside
// an ignored protected folder changes it too; file modes count (21b re-review).
export function treeFingerprint(root, env, changes, ignored = {}) {
  const h = createHash('sha256');
  h.update(`${commitOf(root, 'HEAD', env) ?? 'none'}\n`);
  for (const p of [...changes].sort()) {
    let what;
    try {
      const st = lstatSync(join(root, p));
      what = `${st.mode.toString(8)} ${st.isSymbolicLink() ? `link ${readlinkSync(join(root, p))}` : st.isFile() ? createHash('sha256').update(readFileSync(join(root, p))).digest('hex') : 'other'}`;
    } catch {
      what = 'gone';
    }
    h.update(`${p}\0${what}\n`);
  }
  for (const k of Object.keys(ignored).sort()) h.update(`ignored ${k}\0${ignored[k]}\n`);
  return h.digest('hex');
}

// The levels' adapters for their skip markers; none when a project adapter doesn't load (the test
// run then refuses on its own).
function safeAdapters(trust) {
  try {
    return trustedAdapters(trust);
  } catch {
    return {};
  }
}

// The paths the plan's code map says are removed.
function removedInPlan(plan) {
  let fm = null;
  try {
    fm = readFrontmatter(plan);
  } catch {
    fm = null;
  }
  const body = fm ? fm.body : plan;
  const map = tableIn({ scan: scanMarkdown(body, { firstLine: fm?.bodyLine ?? 1 }) }, 'Code map');
  return (map?.rows ?? []).filter((r) => (r.cells.change ?? '').trim().toLowerCase() === 'remove').map((r) => (r.cells.path ?? '').replace(/`/g, '').trim().replace(/^\.\//, '')).filter(Boolean);
}
// Whether a path is one the code map removes: the file itself, or under a folder row ending "/".
const removes = (rows, p) => rows.some((r) => r === p || (r.endsWith('/') && p.startsWith(r)));

// MIRAI's checks on what a build left, in order (spec item 4): protected paths, dependencies,
// deleted files, then its own test run. Shared by the build and `--recheck`. Returns { outcome,
// why, protectedPaths, dependencies, tests, fingerprint, park? }.
// The tree a build left: its changes (unit 12) and their fingerprint. A recheck compares the
// fingerprint before running anything.
// `base`: the step's checkpoint (unit 22), so only this step's work is measured.
export function observe({ store, base, rules, ignoredBefore }) {
  const change = changeOf({ root: store.checkout, env: store.gitEnv, base, rules, ignoredBefore });
  const ignored = ignoredFingerprint({ root: store.checkout, env: store.gitEnv, rules });
  return { change, fingerprint: treeFingerprint(store.checkout, store.gitEnv, change.changes, ignored) };
}

// `stepBase`: the step's checkpoint, what its changes are measured from; `branchBase`: the commit the
// branch started from, whose baseline judges the test run.
// Unit 23: `stage` 'red' runs the red check (`rows`) in place of the test run; else `red`, the
// confirmed red's { commit, files }, locks those tests. The floor guard runs either way.
// Unit 51 (J-1, built on the spec's recommendation A, waiting for Jet): `ticketE2e`, the ticket's
// `e2e: true`. On such a ticket the journey changes on purpose, so failures in the E2E level alone
// don't stop the handover: they're recorded (`e2e_red`) and Ivy's E2E step takes them (it updates the
// test, or FAILs the app back). Every other level must still be green. See e2eOnlyRed.
async function checkAfter({ cwd, env, store, trust, config, registry, keys, plan, branchBase, codeBase = null, stepBase, rules, ignoredBefore, tests, testRun, signal, onCheck = null, seen = null, stage = null, rows = [], red = null, ticketE2e = false, unlock = null, ticket = null, ticketText = '' }) {
  const declared = declaredChanges(plan);
  // Unit 30c (F25): a CRLF file the agent wrote back as LF gets its CRLF again, before anything is
  // looked at, so the checks, the commit and the MR see only the real change.
  const endingsKept = seen ? { converted: [], mixed: [] } : keepLineEndings({ root: store.checkout, env: store.gitEnv, base: stepBase });
  if (endingsKept.converted.length || endingsKept.mixed.length) {
    try {
      onCheck?.({ kind: 'check', name: 'line-endings', state: `${endingsKept.converted.length ? `CRLF kept in ${endingsKept.converted.join(', ')}` : ''}${endingsKept.converted.length && endingsKept.mixed.length ? '; ' : ''}${endingsKept.mixed.length ? `mixed line endings left as they are in ${endingsKept.mixed.join(', ')}` : ''}` });
    } catch {
      // a display only
    }
  }
  const observed = seen ?? observe({ store, base: stepBase, rules, ignoredBefore });
  const { fingerprint } = observed;
  // Claude Code's own write staging (an empty `.claude/.cc-writes/`): no change of the agent's
  // (src/agent/staging.js, shared with Nora's and Tess's checks).
  const staging = (p) => isWriteStaging(store.checkout, p);
  const change = { ...observed.change, changes: observed.change.changes.filter((p) => !staging(p)), ignored: new Set([...(observed.change.ignored ?? [])].filter((p) => !staging(p))) };
  // Unit 30b: the plan's packages are installed and committed before Kai starts, so any
  // dependency change in a step is Kai's own, and refused: nothing is declared for it.
  const deps = newDependencies({ root: store.checkout, env: store.gitEnv, base: stepBase, changed: change.changes, stacks: registry.stacks, declared: [] });
  // A manifest whose every change is a declared dependency is declared as a protected path too,
  // with its lock files (21b review: node's and php's packs protect them).
  const paths = classify({ change, rules, declared: [...declared.filter((d) => d.kind === 'protected-path').map((d) => d.item), ...deps.covered], actor: BUILD_ROLE });
  const protectedPaths = { touched: paths.touched, undeclared: paths.undeclared, autoRun: paths.autoRun, instructionFiles: paths.instructionFiles, needsYou: paths.needsYou };
  const removable = removedInPlan(plan);
  // Deleted: in the base commit, gone from the work tree. A removed test is never a pass (21b
  // review); a removal the plan's code map names is the plan's.
  const deleted = change.changes.filter((p) => {
    try {
      lstatSync(join(store.checkout, p));
      return false;
    } catch {
      return (lsTree(store.checkout, stepBase, p, store.gitEnv) ?? []).some((e) => e.path === p);
    }
  }).filter((p) => !removes(removable, p));
  const base = { protectedPaths, dependencies: deps, fingerprint, tests: null, line_endings: endingsKept };
  // MIRAI's records and your keys are never a build's to change, declared or not (D-17): a record
  // rewritten by an agent would be committed as MIRAI's (unit 22 review).
  const own = change.changes.filter((p) => /^\.mirai\/(records|keys)(\/|$)/.test(p));
  if (own.length) return { ...base, outcome: 'parked', park: true, why: `it changed MIRAI's records or keys: ${own.slice(0, 10).join(', ')}` };
  // A path that runs by itself parks the ticket, declared or not (D-15).
  if (paths.autoRun.length) return { ...base, outcome: 'parked', park: true, why: `it changed paths that run by themselves: ${paths.autoRun.slice(0, 10).join(', ')}` };
  const stops = [];
  if (paths.undeclared.length) stops.push(`it changed protected paths the plan didn't declare: ${paths.undeclared.slice(0, 10).join(', ')}`);
  if (deps.undeclared.length) stops.push(`it added or changed dependencies the plan didn't declare: ${deps.undeclared.slice(0, 10).map((d) => `${d.dependency} (${d.path})`).join(', ')}`);
  if (deps.sources.length) stops.push(`it changed where dependencies come from: ${deps.sources.slice(0, 10).join(', ')}`);
  if (deps.scripts.length) stops.push(`it changed the scripts the named checks run: ${deps.scripts.slice(0, 10).join(', ')}`);
  if (deps.unreadable.length) stops.push(`a dependency manifest MIRAI can't compare changed: ${deps.unreadable.slice(0, 10).join(', ')}`);
  if (deps.unchecked.length) stops.push(`a manifest MIRAI has no dependency data for changed, so its dependencies weren't checked: ${deps.unchecked.slice(0, 10).join(', ')}`);
  if (deleted.length) stops.push(`it deleted files the plan's code map doesn't remove: ${deleted.slice(0, 10).join(', ')}`);
  if (stops.length) return { ...base, outcome: 'needs-you', why: stops.join('; ') };
  const markers = markersOf(config, safeAdapters(trust));
  const testChanges = declared.filter((d) => d.kind === 'test-change').map((d) => d.item);
  // Unit 51: E2E files are Ivy's (the rule `e2e`): the developer can't change them, so the floor guard,
  // which holds his tests to their floor, leaves them out (her updates may change a journey's test).
  const e2eFiles = e2ePathsOf(config);
  const guard = (testFiles) => floorGuard({ root: store.checkout, env: store.gitEnv, base: codeBase ?? branchBase, red, testFiles: testFiles.filter((f) => !isE2ePath(e2eFiles, f)), declared: testChanges, markers, unlocked: unlock?.paths ?? [] });
  if (stage === 'red') {
    let baseline = null;
    try {
      baseline = readBaseline(store, branchBase, { keys });
    } catch (err) {
      if (err.code !== 'baseline-invalid') throw err;
      return { ...base, outcome: 'needs-you', why: `${err.message}: it may have been changed; record it again (mirai baseline --force)` };
    }
    const known = (level) => new Set((knownFailures(baseline, level) ?? []).filter((k) => k.scope === 'test' && typeof k.id === 'string').map((k) => k.id));
    const confirmed = new Set(readConfirmedRed(store, ticket).filter((r) => isAncestor(store.checkout, r.commit, 'HEAD', store.gitEnv)).map((r) => r.id));
    const check = await redCheck({ rows, run: testRun ?? runTest, cwd, env, store, trust, known, signal, onCheck, confirmed });
    const floor = guard(check.files);
    if (floor.length) return { ...base, red_check: check, floor, outcome: 'needs-you', ...floorCause(floor), why: floor.map((f) => `${f.path}: ${f.why}`).join('; ') };
    base.safe = true;
    if (check.verdict === 'ok') {
      // Unit 51g (pilot F86): a red test a named check rejects (format, lint) is fixed now: once
      // locked, nobody can change it, and the green step fails on it for good.
      let found;
      try {
        found = await checksOnTests({ cwd, env, store, trust, config, keys, base: branchBase, files: check.files, tests, testRun, signal, onCheck });
      } catch (err) {
        if (err.code !== 'baseline-invalid') throw err;
        return { ...base, red_check: check, outcome: 'needs-you', why: `${err.message}: it may have been changed; record it again (mirai baseline --force)` };
      }
      if (found.length) return { ...base, red_check: check, check_problems: found, outcome: 'red-failed', why: found.map((p) => `the ${p.check} check fails${p.files.length ? ` on ${p.files.join(', ')}` : ''}`).join('; ') };
      return { ...base, red_check: check, outcome: 'red-confirmed' };
    }
    if (check.verdict === 'unknown') return { ...base, red_check: check, outcome: 'needs-you', cause: 'unjudged', why: `the red check couldn't judge every row: ${redProblems(check).map((p) => `${p.test}: ${p.problem}`).join('; ')}` };
    return { ...base, red_check: check, outcome: 'red-failed', why: redProblems(check).map((p) => `${p.test}: ${p.problem}`).join('; ') };
  }
  let t;
  try {
    t = await tests({ cwd, env, store, trust, config, keys, base: branchBase, signal, onCheck, ...(testRun ? { run: testRun } : {}) });
  } catch (err) {
    if (err.code !== 'baseline-invalid') throw err;
    return { ...base, outcome: 'needs-you', why: `${err.message}: it may have been changed; record it again (mirai baseline --force)` };
  }
  // The floor guard (unit 23) on the test files MIRAI's own run saw: an existing test only grows,
  // a locked red test doesn't change, no new skip or focus marker. A stop is yours, not committed.
  const floor = guard([...testFilesOf(t.runs)]);
  // Unit 51f: a round that changed a locked test (a finding named it) loses no test by it.
  const unlockedChanged = unlock ? unlock.paths.filter((p) => change.changes.includes(p)) : [];
  if (unlockedChanged.length) {
    floor.push(...fewerTests(unlock, t));
    floor.push(...await plannedTestsKept({ rows: red?.rows, paths: unlockedChanged, run: testRun ?? runTest, cwd, env, store, trust, signal }));
  }
  if (floor.length) return { ...base, tests: t, floor, outcome: 'needs-you', ...floorCause(floor), why: `${floor.map((f) => `${f.path}: ${f.why}`).join('; ')}${redLocked(floor) ? `; ${RED_LOCK_WAY(ticket)}` : ''}` };
  // Unit 58j (P1): a file the ticket shares with another only takes this ticket's own lines: anything
  // else there is a failed check of its own, and the fix rounds' work.
  const shared = sharedFileProblems({ root: store.checkout, env: store.gitEnv, base: codeBase ?? branchBase, ticketText });
  if (shared.length) t = { ...t, verdict: 'fail', runs: [...t.runs, { name: 'shared-files', outcome: 'fail', id: null, tests: null, case_files: [], verdict: 'fail', fresh: shared.map((x) => x.path), why: shared.map((x) => x.why).join('; ').slice(0, 1000), failing: shared.map((x) => ({ id: x.path, message: x.why })), output_tail: null }] };
  // Past every safety check: what's left is the test run's word (unit 22 commits from here on).
  base.safe = true;
  const e2eRed = ticketE2e ? e2eOnlyRed(t, e2eLevelOf(config)?.name ?? null) : null;
  if (e2eRed) return { ...base, tests: t, outcome: 'handed-over', e2e_red: e2eRed };
  if (t.verdict === 'fail') return { ...base, tests: t, outcome: 'checks-failed', why: t.runs.filter((x) => x.verdict === 'fail').map((x) => `${x.name}: ${x.why}`).join('; ') };
  // Unit 52 (52-8): unknown only because a test run ended with an environment fault: the step's
  // checks are run again on this same tree (a recheck, no launch, no round), never the agent.
  const cut = checksFault(t);
  if (cut) return { ...base, tests: t, outcome: 'env-fault', fault: cut, why: `${cut.level}: ${cut.why}` };
  if (t.verdict === 'unknown') return { ...base, tests: t, outcome: 'needs-you', cause: 'unjudged', why: [t.why, ...t.runs.filter((x) => x.verdict === 'unknown').map((x) => `${x.name}: ${x.why}`)].filter(Boolean).join('; ') };
  return { ...base, tests: t, outcome: 'handed-over' };
}

// Unit 51g: whether `output` names `path`, whole or from a check's workdir inside the repo (at
// least the file and its folder).
export function namesFile(output, path, { among = null } = {}) {
  const parts = path.split('/');
  const tails = parts.length < 2 ? [path] : parts.slice(0, -1).map((_, i) => parts.slice(i).join('/'));
  const at = (t, before = '[^A-Za-z0-9_.-]') => new RegExp(`(^|${before})${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Za-z0-9_/-])`, 'm').test(output);
  if (tails.some((t) => at(t))) return true;
  // Unit 51h (pilot, BKT-52 second run): a tool that shortens long paths ("...HolidayCalendarTest.php")
  // names only the file. That counts when no other red file has the same name.
  const base = parts[parts.length - 1];
  return among !== null && among.filter((f) => f.split('/').pop() === base).length === 1 && at(base, '[^A-Za-z0-9_-]');
}
// The checks that only judge style: when one fails newly and its output names no red test file
// (a summary only), it is still the red step's to fix, with its output, before the tests are locked.
const STYLE_CHECKS = new Set(['format', 'lint']);
async function checksOnTests({ cwd, env, store, trust, config, keys, base, files, tests, testRun, signal, onCheck }) {
  if (!Object.keys(config.checks ?? {}).length || !files?.length) return [];
  const t = await tests({ cwd, env, store, trust, config: { ...config, testing: { ...config.testing, levels: [] } }, keys, base, signal, onCheck, ...(testRun ? { run: testRun } : {}) });
  return (t.runs ?? []).filter((r) => r.verdict === 'fail' && Object.hasOwn(config.checks, r.name)).map((r) => {
    const output = [r.output_tail, ...(r.failing ?? []).map((f) => [f.id, f.message].filter(Boolean).join(' '))].filter(Boolean).join('\n');
    return { check: r.name, files: files.filter((f) => namesFile(output, f, { among: files })), output: output.slice(-4000) };
  }).filter((p) => p.files.length || STYLE_CHECKS.has(p.check));
}

// Unit 51 (J-1, recommendation A, isolated here so another answer is a small change): MIRAI's run is
// red only in the E2E level, every other level and check green. { level, fresh, why } or null.
export function e2eOnlyRed(t, level) {
  if (!level || t?.verdict !== 'fail') return null;
  const failing = t.runs.filter((x) => x.verdict === 'fail');
  if (!failing.length || failing.some((x) => x.name !== level) || t.runs.some((x) => x.verdict === 'unknown')) return null;
  return { level, fresh: (failing[0].fresh ?? []).slice(0, 50), why: failing[0].why ?? null };
}

// Unit 58j (T4): an older test changed and nothing else: the plan didn't declare it, so a new one may.
const floorCause = (floor) => (floor.every((f) => f.kind === 'old-test') ? { cause: 'old-test' } : {});

// Whether MIRAI can judge a step against `base` (unit 21e): the project has test levels or checks,
// and a complete baseline for that commit covers each of them. Refused before any launch.
export function checkJudgeable({ store, config, keys, base, branch, integration = null }) {
  const levels = [...Object.keys(config.checks ?? {}), ...(config.testing?.levels ?? []).filter((l) => l.script !== true && l.qa_command !== true).map((l) => l.name)];
  if (!levels.length) throw fail('the project has no test levels or named checks, so MIRAI couldn\'t judge the work', 'no-levels', EXIT.BLOCKED, 'name them in .mirai/config.toml ([[testing.levels]], [checks]), commit, then mirai baseline');
  const baseline = readBaseline(store, base, { keys });
  const missing = baseline ? levels.filter((n) => !Object.hasOwn(baseline.levels ?? {}, n)) : [];
  if (!baseline || baseline.complete === false || missing.length) {
    // A baseline is recorded for the integration branch's HEAD only: for an older base (an existing
    // branch from before main moved), `mirai baseline` can't make one (21e re-review).
    const older = integration !== null && base !== integration;
    throw fail(`${!baseline ? 'there\'s no test baseline' : baseline.complete === false ? 'the test baseline is incomplete' : `the test baseline doesn't cover ${missing.join(', ')}`} for ${base.slice(0, 12)}${older ? `, the commit this ticket's branch starts from (older than ${branch})` : ''}, so MIRAI couldn't judge the work`, 'no-baseline', EXIT.BLOCKED, older ? 'mirai baseline records one for the current integration commit only: start the ticket again from it (discard the step, or delete the branch), or record the old commit\'s baseline by checking it out' : `record it first, on ${branch}: mirai baseline`);
  }
}

// While MIRAI's own checks run after a launch (21e review): the heartbeat keeps going, and carries
// the running check, so `mirai status` doesn't show "handed over" growing old.
export function checkBeat({ store, runId, ticket, step, onCheck = null }) {
  let line = null;
  const beat = () => {
    try {
      writeHeartbeat(store, { runId, ticket, step, ...(line ? { progress: line } : {}) });
    } catch {
      try {
        writeHeartbeat(store, { runId, ...(line ? { progress: line } : {}) });
      } catch {
        // a status detail
      }
    }
  };
  const timer = setInterval(beat, 60_000);
  timer.unref?.();
  return {
    onCheck: (c) => {
      line = checkLine(c).slice(0, 300);
      beat();
      onCheck?.(c);
    },
    stop: () => clearInterval(timer),
  };
}

// The build's record beside the plan, on every outcome after the launch: what happened, MIRAI's
// checks, the tree's fingerprint (what --recheck verifies), and the test runs by id.
export { buildRecordPath };
// A step that ended checks-failed is where fix rounds start (21c): its commit, its tests and its
// plan, kept as `fix_from` and carried by a fix round's later records, so a round that stops for
// another reason (a usage limit, a fault, Ctrl-C) doesn't lose the way back (21c review).
export function keepBuild(store, ticket, given) {
  // The one before is kept too, so a discard back to it can start there again (21c re-review).
  const from = { commit: given.head, branch: given.branch, tests: given.tests ?? null, plan_sha256: given.plan_sha256 ?? null, launch: given.launch ?? null, ...(given.unlock ? { unlock: given.unlock } : {}) };
  const record = given.outcome === 'checks-failed' && given.head
    ? { ...given, fix_from: from, fix_from_prev: given.fix_from && given.fix_from.commit !== from.commit ? given.fix_from : given.fix_from_prev ?? null }
    : { ...given };
  // Unit 58j (S3): a step's record is of the attempt the step began in; one that spreads the last
  // record keeps its number, so a result that comes back after a newer attempt started stays old.
  record.attempt ??= attemptOf(store, ticket);
  ensurePrivateDir(join(store.dir, 'tickets'));
  ensurePrivateDir(join(store.dir, 'tickets', ticket));
  atomicWrite(buildRecordPath(store, ticket), `${JSON.stringify(record, null, 2)}\n`);
}


// What the build's outcome does to the ticket: green moves it to in-review; an auto-run path parks
// it (scope); anything else leaves it in-progress for you or 21c's fix round.
function settleTicket(store, ticket, checked) {
  const current = readTicketStatus(store, ticket).status;
  // F295: only from the state this step started in. A decision of yours during the launch (a plan
  // rejected: ready-for-dev; a drop; a hand-over) is never written over; the compare-and-write is
  // writeTicketStatus's expectSeq, under the store's lock.
  if (current?.state !== 'in-progress') return false;
  if (checked.outcome === 'handed-over') {
    move(TICKET, 'in-progress', 'in-review', { by: 'script', item: ticket });
    writeTicketStatus(store, { ticket, state: 'in-review' }, { expectSeq: current.seq });
  } else if (checked.park) parkTicket(store, ticket, { reason: 'scope', why: checked.why, evidence: [`tickets/${ticket}/build.json`] });
}

// Unit 58j (S3): a result is applied once. A green hand-over of this attempt with the ticket still in
// progress is a crash between the record and the move to review: the move is made now (before, it read
// as a stop of its own, `build-handed-over`). Null when there is nothing to apply.
export const unapplied = (last) => last?.outcome === 'handed-over' && last.handover?.status === 'done' && last.rebased?.conflict !== true;
export function applyHandOver(store, ticket) {
  const last = readBuild(store, ticket);
  if (!unapplied(last)) throw fail(`${ticket} has no finished hand-over to go on from`, 'no-build');
  settleTicket(store, ticket, { outcome: 'handed-over' });
  return { ticket, branch: last.branch, outcome: 'handed-over' };
}

// F295 (58i rehearsal, SAMPLE-605): the plan a step started from still holds: the ticket is still
// `state`, and its plan as it is now is approved and is exactly the text the step began with (so a
// newer approved plan never covers an old build). Null when it holds, else the words why.
export function planWithdrawn(store, ticket, keys, planText, state = 'in-progress') {
  const st = readTicketStatus(store, ticket)?.status ?? null;
  const a = planApproval(store, ticket, keys);
  if (st?.state === state && a.ok && a.text === planText) return null;
  if (st?.state === 'ready-for-dev' && ticketRecord(store, ticket, keys).rejectedLast) return `you rejected ${ticket}'s plan while it was being built: no further launch; the work is set aside and the re-plan reads your note`;
  return `${ticket}'s plan isn't the approved one this step started from any more (${st?.state ?? 'no status'}${a.ok ? '' : `; ${a.reason}`}): no further launch`;
}

// F295: whether the work a build record names may go on (review, QA, E2E, proofs, ship, land).
// Never when your latest decision on the ticket's plan is a rejection, record or no record. With a
// record: the plan it was built from is the approved one now. A record with no plan hash goes on
// only as your own hand-over (src/handover/handover.js, `by_owner`: your code on a ticket MIRAI
// never built, which no plan of MIRAI's covers); any other is no usable record.
// Returns { ok } or { ok: false, code: plan-rejected | no-build-record | plan-not-approved, why }.
export function builtPlanHolds(store, ticket, keys, last) {
  if (ticketRecord(store, ticket, keys).rejectedLast) return { ok: false, code: 'plan-rejected', why: `your latest decision on ${ticket}'s plan is a rejection` };
  if (!last || typeof last !== 'object') return { ok: false, code: 'no-build-record', why: `${ticket} has no build record` };
  if (typeof last.plan_sha256 !== 'string') return last.by_owner === true ? { ok: true } : { ok: false, code: 'no-build-record', why: `${ticket}'s build record names no plan it was built from` };
  const a = planApproval(store, ticket, keys);
  if (!a.ok || contentHash(Buffer.from(a.text)) !== last.plan_sha256) return { ok: false, code: 'plan-not-approved', why: `${ticket}'s branch was built from a plan that isn't the approved one now${a.ok ? '' : ` (${a.reason})`}` };
  return { ok: true };
}

// F295 (58i rehearsal, SAMPLE-605): in-review on a plan you rejected (your rejection came while its
// build ran). You already decided, so MIRAI acts on it as it does during a build: the old work set
// aside (kept locally, never pushed), the ticket back to ready-for-dev through in-progress (04's
// machine; your rejection, so no re-plan of MIRAI's is used), and the re-plan reads your note.
// Null when the ticket isn't in-review or your latest plan decision isn't a rejection; else the
// step's result, outcome `plan-withdrawn` (or `needs-you` when the work tree has changes MIRAI
// won't switch away from).
export function withdrawRejected(store, ticket, keys) {
  const current = readTicketStatus(store, ticket)?.status ?? null;
  // Unit 58j (S3): your rejection is on record and its move isn't: the command died between the two.
  // The move is made, as the command would have.
  if (current?.state === 'in-progress') {
    const last = readJournal(store, { keys }).events.filter((e) => e.type === 'approval' && e.kind === 'plan' && e.item === ticket).at(-1);
    if (last?.decision !== 'rejected' || last.seq < current.seq) return null;
    const { kept_as: kept } = startAttempt(store, { cause: 'rejected', status: { ticket, state: 'ready-for-dev', note: 'your plan rejection: a re-plan with your note' }, options: { expectSeq: current.seq, move: { reason: 'plan-rejected' } } });
    return { outcome: 'plan-withdrawn', why: `you rejected ${ticket}'s plan: the re-plan reads your note`, ...(kept ? { kept_as: kept } : {}) };
  }
  if (current?.state !== 'in-review' || !ticketRecord(store, ticket, keys).rejectedLast) return null;
  if (workTreeChanges(store.checkout, store.gitEnv).length) return { outcome: 'needs-you', why: `you rejected ${ticket}'s plan after its build, and the work tree has changes MIRAI won't switch away from: commit or stash them, then run it again` };
  move(TICKET, 'in-review', 'in-progress', { by: 'script', item: ticket });
  writeTicketStatus(store, { ticket, state: 'in-progress' }, { expectSeq: current.seq });
  const mid = readTicketStatus(store, ticket).status;
  // This move is your rejection's own (mirai approve --plan wrote it, signed; the old build wrote over it, F295).
  const aside = startAttempt(store, { cause: 'rejected', status: { ticket, state: 'ready-for-dev', note: 'your plan rejection: the old work set aside, a re-plan with your note' }, options: { expectSeq: mid.seq, move: { reason: 'plan-rejected' } } });
  const facts = ticketFacts(readJournal(store, { keys }).events, ticket);
  const mr = facts.mr === 'open' && facts.number ? `; its open change request on the host (${facts.url ?? facts.number}) is the old work: close it there` : '';
  return { outcome: 'plan-withdrawn', why: `you rejected ${ticket}'s plan after its build: the old work is set aside${aside.kept_as ? ` (kept as ${aside.kept_as})` : ''} and the re-plan reads your note${mr}`, ...(aside.kept_as ? { kept_as: aside.kept_as } : {}) };
}

// Unit 58j (P3): what the check of an overtaken plan means for its build: null (build it), or the step's
// result. A new plan is one of MIRAI's two; with none left it is yours.
function overtaken({ store, ticket, c, inRun, now }) {
  if (c.kind === 'ok') return null;
  if (c.kind === 'launch') return { outcome: c.r.outcome, why: c.r.why, ...(c.r.fault_code ? { fault_code: c.r.fault_code } : {}) };
  if (c.kind === 'needs') return { outcome: 'blocked', needs_ticket: c.needs, why: `${ticket}'s plan builds on ${c.needs}, which hasn't landed: ${c.why}` };
  if (c.kind === 'replan') {
    if (newPlansOf(store, ticket) >= MAX_NEW_PLANS) return { outcome: 'needs-you', why: `${c.why}; MIRAI's ${MAX_NEW_PLANS} new plans are used` };
    const { kept_as: kept = null } = replanTicket(store, ticket, { cause: 'epic-moved', note: c.why, now });
    return { outcome: 'replan', why: c.why, ...(kept ? { kept_as: kept } : {}) };
  }
  // No answer anyone could use: once more in a run (58j-T1), then yours; or the loop guard's park.
  if (c.reason && inRun && againLeft(store, ticket, 'build', c.reason)) return { outcome: c.reason, why: c.why };
  if (c.reason) parkTicket(store, ticket, { reason: c.reason, why: c.why, evidence: [`tickets/${ticket}/plan.md`] });
  return { outcome: 'parked', ...(c.reason ? { park_reason: c.reason } : {}), why: c.why };
}

// The checks that hold before any build work, for a build and a recheck alike, and (unit 24a) a
// review: `state` is where the step starts, `limits` the room its plan inputs may take.
export function preflight({ cwd, env, store, ticket, unattended, state = 'in-progress', limits = INPUT_LIMITS }) {
  const status = readTicketStatus(store, ticket)?.status ?? null;
  if (status?.state !== state) throw fail(`${ticket} is ${status?.state ?? 'not approved yet'}; ${state === 'in-review' ? 'a review starts from in-review, after a green build or fix round' : 'a build starts from in-progress, with an approved plan'}`, 'not-ready');
  const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
  const approved = planApproval(store, ticket, keys);
  if (!approved.ok) throw fail(`${ticket}'s plan can't be built: ${approved.reason}`, 'plan-not-approved', EXIT.BLOCKED, `read it, then: mirai approve ${ticket} --plan`);
  const usage = usageCheck({ env, unattended, store, ticket });
  if (!usage.go) throw usageStop(usage, ticket);
  const trust = snapshot({ cwd, env });
  const config = trustedConfig(trust);
  const registry = trustedRegistry(trust);
  // Unit 46 (Decision 7): after `mirai handback`, what you did by hand (the ACs you ticked, your
  // commits, your note) goes in as owner-work.md, for the developer and the reviewer.
  const owner = ownerWorkInputs(readJournal(store, { keys }).events, ticket);
  const given = planInputs({ root: store.checkout, env: store.gitEnv, commit: trust.baseSha, ticketId: ticket, config, store, plan: approved.text, limits, adrContext: state === 'in-review', extra: owner, registry });
  const record = ticketRecord(store, ticket, keys);
  if (!record.approved || record.approved.content_hash !== contentHash(given.ticket.bytes)) throw fail(`${ticket} on the integration branch isn't the file you approved`, 'ticket-changed', EXIT.BLOCKED, `read it and approve it as merged: mirai approve ${ticket} --file ${given.ticket.path}`);
  let fm = {};
  try {
    fm = readFrontmatter(approved.text)?.value ?? {};
  } catch {
    fm = {};
  }
  return { keys, plan: approved.text, usage, trust, config, registry, given, fm };
}

// `mirai build <ticket>`: { outcome, ticket, branch, handover, launch, protectedPaths, dependencies,
// tests, why }. Outcomes: `handed-over` (in-review), `checks-failed`, `needs-you`, `blocked`,
// `parked`, or the launch's own (agent-failed, refused, env-fault, usage-limit, killed).
// With `recheck`, no launch: MIRAI's checks again, on exactly the tree the last build left (its
// fingerprint in build.json), after you fixed what stopped it outside the tree (a baseline, Docker).
export async function runBuild({ cwd, env, ticket, launchToken = null, nextToken = null, recheck = false, unattended = false, launchOptions = {}, launch = launchInRun, tests = testsAfter, testRun = undefined, run: outerRun = null, install = installDependencies, now = () => new Date() }) {
  if (!recheck) checkLaunchToken(launchToken);
  const watch = Object.fromEntries(Object.entries(launchOptions).filter(([k]) => LAUNCH_OPTIONS.includes(k)));
  const who = namerOf(watch);
  // The first sign of life (unit 21e), before MIRAI's own checks.
  try {
    if (!recheck) watch.onProgress?.({ kind: 'preparing', agent: who(AGENT), model: null, turns: 0, minutes: 0 });
  } catch {
    // a display only
  }
  return await inRun({ cwd, env, run: outerRun }, async ({ store, runId, tookOver, outer }) => {
    const { keys, plan, usage, trust, config, registry, given, fm } = preflight({ cwd, env, store, ticket, unattended });
    // Unit 58j (S3): an earlier attempt's branch and records are put away first; this step's records
    // carry the attempt it began in.
    if (!clearOldWork(store, ticket)) throw fail('the work tree has uncommitted changes, and an earlier attempt\'s branch has to be put away', 'dirty-tree', EXIT.BLOCKED, 'commit or stash them first');
    const attempt = attemptOf(store, ticket);
    const rules = protectionRules(registry, config);
    if (recheck) return await recheckBuild({ cwd, env, store, runId, fm, ticketText: given.ticket.text, ticket, keys, plan, trust, config, registry, rules, tests, testRun, watch, now, tookOver });
    const risk = fm.risk === 'high' ? 'high' : 'normal';
    const size = given.ticket.fm.size === 'L' ? 'L' : null;
    // Before anything is made (unit 21e, from 21d's checkpoint): a build MIRAI can't judge isn't
    // started, and a stale red team refuses before the branch, not after it.
    // The commit the build will be judged against: an existing branch's own base (its record),
    // else the integration commit (21e review).
    const name = branchName(config.git?.branch_pattern ?? 'feature/{ticket}-{slug}', ticket, ticketSlug(given.ticket.text));
    const existing = commitOf(store.checkout, `refs/heads/${name}`, store.gitEnv) !== null ? verifyBranchAt({ root: store.checkout, env: store.gitEnv, branch: name, keys, repoId: store.repoId }) : null;
    checkJudgeable({ store, config, keys, base: existing?.ok ? existing.record.base_sha : trust.baseSha, branch: trust.branch, integration: trust.baseSha });
    await preGate({ cwd, env, store, trust, role: BUILD_ROLE, ticket, claude: watch.claude ?? null, ...(watch.status ? { status: watch.status } : {}) });
    // The ticket's branch (unit 22): made with its signed record and registered, or an existing
    // MIRAI branch as it is. Its base is the integration commit until stacking (D2) gives a parent.
    // Unit 53 (53-6, 53-11): an epic-flow ticket starts from its epic branch's latest tip.
    const epic = epicFor({ store, env, trust, config, keys, signer: () => loadRecordSigner(env, store), ticket, unattended, ...(launchOptions.hostOf ? { hostOf: launchOptions.hostOf } : {}), now });
    // Unit 55 (55-35, C12): a lone or direct ticket another machine started is skipped, not taken.
    const loneHost = epic ? null : epicHost({ store, env, config, ...(launchOptions.hostOf ? { hostOf: launchOptions.hostOf } : {}) });
    const busy = loneHost ? ticketBusyElsewhere({ store, config, ticket, host: loneHost }) : null;
    if (busy) throw ticketBusyRefusal(busy);
    // R4 (2026-12-13): a ticket another machine already built and landed isn't built again.
    const landed = landedElsewhere({ store, ticket, refs: [...(epic?.tip ? [{ ref: epic.tip, name: epic.branch }] : []), { ref: trust.baseSha, name: trust.branch }] });
    if (landed) throw landedElsewhereRefusal(landed);
    // Unit 58j (P3, F297): what landed since may have changed the plan's ground: its first build checks it
    // again on the epic's tip, before a branch is made.
    let started = false;
    if (epic?.tip && !existing && typeof nextToken === 'function') {
      const now0 = epicNow({ store, trust, config, ticket, epic: epic.epic, branch: epic.branch, tip: epic.tip });
      const c = await recheckPlan({
        store, ticket, plan, start: epic.tip, files: filesAt(store, epic.tip) ?? new Set(), others: now0.tickets, risk, nextToken,
        given: { ...given, ...withStepFiles(given, [{ name: 'epic-now.json', text: `${JSON.stringify(now0, null, 2)}\n`, why: 'the epic\'s other tickets, and which have landed' }]) },
        run: (o) => {
          const begin = !outer && !started;
          started = true;
          return launch({ ...watch, cwd, env, store, runId, startRun: begin, ownsRun: false, progressLabel: who(o.agent), risk, expectBase: trust.baseSha, item: ticket, now, ...o });
        },
      });
      const ended = overtaken({ store, ticket, c, inRun: Boolean(outerRun), now });
      if (ended && started && !outer && readRunState(store)?.state === 'running') writeRunState(store, 'stopped', { clear: true });
      if (ended) return { ticket, branch: null, handover: null, launch: c.r ? { id: c.r.launchId, outcome: c.r.outcome, why: c.r.why, line: c.r.line } : null, protectedPaths: null, dependencies: null, tests: null, warn: usage.warn ?? null, tookOver, ...ended };
    }
    const prep = prepareBranch({ store, env, trust, config, keys, signer: () => loadRecordSigner(env, store), unattended, ticket, ticketText: given.ticket.text, epic, now });
    const { branch } = prep;
    const branchBase = prep.base;
    // 53-12: the ticket's own changes start at its parent (the epic tip); the baseline stays the base.
    const codeBase = prep.codeBase ?? prep.base;
    // 53-41: the start is on the host at once, so another machine sees the ticket in flight.
    // Unit 55 (55-35): a lone or direct ticket's too (a plain push, never forced).
    if (prep.created) pushStart({ store, host: epic ? epic.host : loneHost, branch, sha: prep.head, ticket });
    // Unit 30b: the plan's approved packages, installed and committed by MIRAI before Kai starts,
    // with the ticket's own image for its test runs. A big or odd install parks for you.
    if (install === installDependencies) await releaseInstalls({ store, env, readKeys: () => keys }).catch(() => []);
    const installed = await install({
      store, env, trust, config, registry, ticket, declared: declaredChanges(plan), keys, now,
      say: (line) => {
        try {
          watch.onCheck?.({ kind: 'check', name: line, state: 'note' });
        } catch {
          // a display only
        }
      },
      commit: (what, body) => commitStep({ store, env, config, ticket, what, body }),
    });
    if (installed.parked) {
      parkTicket(store, ticket, { reason: 'deps-review', why: installed.parked, evidence: [`tickets/${ticket}/plan.md`] });
      return { ticket, branch, outcome: 'parked', why: installed.parked, handover: null, launch: null, protectedPaths: null, dependencies: { install: installed.problems }, tests: null, warn: usage.warn ?? null, tookOver };
    }
    // The step's start: its checkpoint, once the launch has run (a refused one adds none, so a
    // discard can still throw the last real step away: unit 22 review). After an install, its commit.
    const stepBase = installed.installed ? commitOf(store.checkout, 'HEAD', store.gitEnv) : prep.head;
    // Ignored files under protected paths as they are right before the launch (unit 12's change).
    const ignoredBefore = ignoredFingerprint({ root: store.checkout, env: store.gitEnv, rules });
    const result = { ticket, branch, outcome: null, why: null, handover: null, launch: null, protectedPaths: null, dependencies: null, tests: null, warn: usage.warn ?? null, tookOver };
    let endState = 'stopped';
    try {
      // Unit 23: the plan's red and characterization rows (none with tdd: after) make the build two
      // handovers in one session, red then green, with MIRAI's red check between them.
      const reds = redRows(testRows(plan), tddOf(fm, config));
      if (reds.length && typeof nextToken !== 'function') throw fail('a test-first build needs a token for each of its launches', 'no-launch-token', EXIT.BLOCKED);
      const planHash = contentHash(Buffer.from(plan));
      // Unit 51f: rows confirmed red earlier on this ticket (a re-plan), and, for a build record from
      // before this unit, the last build's.
      const earlierRecord = readBuild(store, ticket);
      if (earlierRecord?.red?.commit) addConfirmedRed(store, ticket, { commit: earlierRecord.red.commit, rows: earlierRecord.red.rows });
      const earlier = readConfirmedRed(store, ticket).filter((r) => isAncestor(store.checkout, r.commit, 'HEAD', store.gitEnv)).map((r) => r.id);
      let base = stepBase;
      let resumeFrom = null;
      let red = null;
      // One launch of Kai's, a build session (not a round, unit 20), resuming the last one when
      // there is one; its checkpoint, record and MIRAI's checks after it.
      const kai = async ({ token, prompt, schema, inputs, step, stage, what }) => {
        // F295: your plan decision is read again before every launch of the step.
        const gone = planWithdrawn(store, ticket, keys, plan);
        if (gone) return { withdrawn: gone };
        const guard = beforeLaunch(store, ticket, { round: false, risk });
        if (!guard.go) return { parked: guard.park.why ?? guard.park.reason };
        let r;
        try {
          r = await launch({
            ...watch, cwd, env, store, runId, startRun: !outer && !started && resumeFrom === null && base === stepBase, ownsRun: false, launchToken: token, agent: AGENT, progressLabel: who(AGENT), role: BUILD_ROLE, step: 'build', risk, size, expectBase: trust.baseSha,
            prompt, item: ticket, maxTurns: BUILD_MAX_TURNS, timeoutMs: watch.timeoutMs ?? BUILD_TIMEOUT_MS, inputs, jsonSchema: schema, now,
            // Kept for the next half or a fix round to resume (units 21c, 23); a new build starts a new session.
            session: { keep: true, ...(resumeFrom ? { resumeFrom } : {}) },
          });
        } catch (err) {
          settleLaunch(store, ticket, { launch: guard.launch, outcome: 'refused', refundable: true });
          throw err;
        }
        settleLaunch(store, ticket, { launch: guard.launch, outcome: r.outcome, refundable: r.refundable, line: r.line });
        addCheckpoint(store, ticket, { step, sha: base, creationSha: prep.creationSha, now });
        result.launch = { id: r.launchId, outcome: r.outcome, why: r.why, line: r.line, ...(r.fault_code ? { fault_code: r.fault_code } : {}), ...(r.api_status ? { api_status: r.api_status } : {}) };
        const record = (extra) => keepBuild(store, ticket, { attempt, branch, head: commitOf(store.checkout, 'HEAD', store.gitEnv), base: branchBase, ...(codeBase !== branchBase ? { code_base: codeBase } : {}), step_base: base, creation_sha: prep.creationSha, launch: r.launchId, plan_sha256: planHash, at: now().toISOString(), ignored_before: ignoredBefore, tdd: { rows: rowCounts(testRows(plan)), red }, red, ...extra });
        const checking = checkBeat({ store, runId, ticket, step: 'build', onCheck: watch.onCheck ?? null });
        try {
          const after = await afterLaunch({ r, cwd, env, store, runId, trust, config, registry, keys, plan, fm, ticket, branchBase, codeBase, stepBase: base, rules, ignoredBefore, tests, testRun, signal: watch.signal ?? null, onCheck: checking.onCheck, record, what, stage, rows: reds, red, ticketE2e: given.ticket.fm?.e2e === true, ticketText: given.ticket.text, documents: given.inputs, keepClean: Boolean(outerRun) });
          return { r, after };
        } finally {
          checking.stop();
        }
      };
      // F295: the plan was rejected (or changed) while the step ran: the work is set aside, the
      // ticket keeps your state (ready-for-dev: the re-plan reads your note).
      const withdraw = (why) => {
        try {
          // Your rejection started the next attempt; its old work goes now (or before the next step).
          clearOldWork(store, ticket);
        } catch {
          // the next step does it, and says why it can't
        }
        endState = 'finished';
        const kept = attemptsOf(readJournal(store).events, ticket).at(-1)?.kept_as ?? null;
        return { ...result, outcome: 'plan-withdrawn', why, ...(kept ? { kept_as: kept } : {}) };
      };
      if (reds.length) {
        let problems = [];
        let lastWhy = null;
        for (let attempt = 0; attempt <= MAX_RED_ROUNDS && !red; attempt++) {
          const k = await kai({
            token: attempt === 0 ? launchToken : nextToken(),
            prompt: attempt === 0 ? redPrompt({ ticket, branch, earlier: reds.map((r) => r.id).filter((id) => earlier.includes(id)), conventions: conventionNames(given.inputs) }) : redRoundPrompt({ ticket, round: attempt }),
            schema: RED_HANDOVER_SCHEMA,
            inputs: attempt === 0 ? given.inputs : withStepFiles(given, [{ name: 'red.json', text: `${JSON.stringify({ round: attempt, rows: problems }, null, 2)}\n`, why: 'the red rows MIRAI found wrong in your last round' }]).inputs,
            step: attempt === 0 ? 'build-red' : `build-red-${attempt}`, stage: 'red',
            what: attempt === 0 ? 'red: the tests and stubs, before the code' : `red round ${attempt}`,
          });
          if (k.withdrawn) return withdraw(k.withdrawn);
          if (k.parked) return { ...result, outcome: 'parked', why: k.parked };
          writeRedCheck(store, runId, ticket, attempt, k.after.red_check);
          resumeFrom = k.r.launchId;
          if (k.after.outcome === 'red-confirmed') {
            // A branch that already holds every test (a re-plan) has nothing new to commit: HEAD is red's.
          red = { commit: k.after.commit ?? commitOf(store.checkout, 'HEAD', store.gitEnv), files: k.after.red_check.files, rows: k.after.red_check.rows, rounds: attempt };
            addConfirmedRed(store, ticket, { commit: red.commit, rows: red.rows });
            base = red.commit;
            break;
          }
          if (k.after.outcome !== 'red-failed') return { ...result, ...k.after };
          problems = [...redProblems(k.after.red_check), ...(k.after.check_problems ?? [])];
          lastWhy = k.after.why;
          base = k.after.commit ?? base;
        }
        if (!red) {
          const why = `the red check failed ${MAX_RED_ROUNDS + 1} times; the plan's tests may not fit the code or the project's checks: ${lastWhy}`;
          keepBuild(store, ticket, { ...readBuild(store, ticket), outcome: 'needs-you', why });
          return { ...result, outcome: 'needs-you', cause: 'plan', why };
        }
      }
      const k = await kai({
        token: red ? nextToken() : launchToken,
        prompt: red ? greenPrompt({ ticket, conventions: conventionNames(given.inputs) }) : buildPrompt({ ticket, branch, ownerWork: Object.hasOwn(given.inputs, 'owner-work.md'), conventions: conventionNames(given.inputs) }),
        schema: HANDOVER_SCHEMA, inputs: given.inputs, step: 'build', stage: null,
        what: red ? 'green: the code, from the approved plan' : 'build from the approved plan',
      });
      if (k.withdrawn) return withdraw(k.withdrawn);
      if (k.parked) return { ...result, outcome: 'parked', why: k.parked };
      if (k.after.checks_again) return { ...result, ...k.after, ...(red ? { red } : {}), outcome: 'plan-withdrawn' };
      // F295: rejected during the green launch itself: its hand-over moved nothing (settleTicket).
      const nowState = readTicketStatus(store, ticket)?.status?.state ?? null;
      const goneAfter = nowState === 'blocked' ? null : planWithdrawn(store, ticket, keys, plan, k.after.outcome === 'handed-over' ? 'in-review' : 'in-progress');
      if (goneAfter) return withdraw(goneAfter);
      // Unit 56c (56c-2, F171): the green half says its locked red test is wrong: MIRAI plans it again.
      if (k.after.red_test_wrong) {
        const rp = replaceWrongTests({ store, ticket, branch, wrong: k.after.red_test_wrong, now });
        endState = 'finished';
        const { red_test_wrong: _w, ...rest } = k.after;
        return { ...result, ...rest, ...(red ? { red } : {}), outcome: rp.outcome, why: rp.why, ...(rp.park_reason ? { park_reason: rp.park_reason } : {}), ...(rp.kept_as ? { kept_as: rp.kept_as } : {}) };
      }
      const after = { ...k.after, ...(red ? { red } : {}) };
      if (after.outcome === 'handed-over') endState = 'finished';
      return { ...result, ...after };
    } finally {
      const run = readRunState(store);
      if (!outer && run?.state === 'running' && run.run_id === runId) writeRunState(store, endState, { clear: true });
    }
  });
}

// After a build's or a fix round's launch (units 21b, 21c, 22): the handover, MIRAI's checks, its
// commit when the safety checks pass, the run log's checks line, the record, and the ticket's state.
// Returns the result's fields: { outcome, why, handover, commit, protectedPaths, dependencies, tests }.
export async function afterLaunch({ r, cwd, env, store, runId, trust, config, registry, keys, plan, fm, ticket, branchBase, codeBase = null, stepBase, rules, ignoredBefore, tests, testRun, signal, onCheck = null, record, what, stage = null, rows = [], red = null, ticketE2e = false, ticketText = '', documents = {}, unlock = null, round = null, keepClean = false, now = () => new Date() }) {
  const cutShort = (cause) => {
    try {
      return saveCutShort({ store, ticket, launchId: r.launchId, runId, cause });
    } catch (err) {
      return { error: String(err.message).slice(0, 200) };
    }
  };
  if (r.outcome !== 'ok') {
    // Unit 52 (52-14): a launch cut short by an environment fault leaves a clean tree: its edits are
    // kept as a patch in the store, so the step's retry starts from its checkpoint.
    // Unit 58j (T1): in a run, so does one with no usable end (it runs once more).
    const cut = r.outcome === 'env-fault' ? cutShort('env-fault') : r.outcome === 'agent-failed' && keepClean ? cutShort('left-by-step') : null;
    record({ outcome: r.outcome, why: r.why, ...(cut?.patch ? { cut_short: cut.patch } : {}) });
    return { outcome: r.outcome, why: r.why, ...(r.fault_code ? { fault_code: r.fault_code } : {}), ...(cut ? { cut_short: cut } : {}) };
  }
  const handover = handoverFrom(r.structured, { statuses: stage === 'red' ? ['red', 'blocked'] : ['done', 'blocked'] });
  if (handover.problem) {
    const cut = keepClean ? cutShort('left-by-step') : null;
    record({ outcome: 'agent-failed', why: handover.problem, ...(cut?.patch ? { cut_short: cut.patch } : {}) });
    return { outcome: 'agent-failed', why: handover.problem, ...(cut ? { cut_short: cut } : {}) };
  }
  // Unit 58i (58i-7): the hand-over's decisions go on every record of the step.
  if (handover.decisions?.length) {
    const record0 = record;
    record = (extra) => record0({ ...extra, decisions: handover.decisions });
    recordDecisions(store, ticket, handover.decisions);
  }
  if (handover.status === 'blocked') {
    const why = handover.blocked_reason ?? `${fullName(AGENT)} stopped without a reason`;
    // Unit 56c (56c-6, F172): a blocked step's work is kept as a cut-short patch (52-14), never
    // committed, and the tree is left clean, so the checkout doesn't refuse the next request.
    let cut = null;
    try {
      cut = saveCutShort({ store, ticket, launchId: r.launchId, runId, cause: 'blocked' });
    } catch (err) {
      cut = { error: String(err.message).slice(0, 200) };
    }
    // Unit 56c (56c-1, F171): the green half or a fix round says its own locked red test is wrong.
    const wrong = stage === 'red' ? null : wrongRedTests(handover, red);
    record({ outcome: 'blocked', why, handover, ...(handover.blocked_kind ? { blocked_kind: handover.blocked_kind } : {}), ...(handover.wrong_tests ? { wrong_tests: handover.wrong_tests } : {}), ...(cut?.patch ? { cut_short: cut.patch } : {}) });
    // Unit 58j (T3): a question of one of the two hard cases parks the ticket for you. Any other is
    // decided without you: the plan was silent, so a new one says it (58j-T4).
    const asked = handover.blocked_kind === 'product-question' ? handover.questions ?? [] : [];
    const hard = asked.filter((q) => softQuestion(q, documents) === null);
    if (hard.length) {
      const parked = parkForQuestions(store, ticket, hard);
      return { outcome: 'parked', park_reason: 'product-question', why: parked, handover, questions: hard, ...(cut ? { cut_short: cut } : {}) };
    }
    if (asked.length) return { outcome: 'blocked', why: `the plan leaves open: ${asked.map((q) => q.question).join(' ')}; decide it in the plan (it can be undone)`.slice(0, 480), handover, ...(cut ? { cut_short: cut } : {}) };
    return { outcome: 'blocked', why, handover, ...(handover.needs_ticket ? { needs_ticket: handover.needs_ticket } : {}), ...(cut ? { cut_short: cut } : {}), ...(wrong ? { red_test_wrong: wrong } : {}) };
  }
  let checked;
  try {
    checked = await checkAfter({ cwd, env, store, trust, config, registry, keys, plan, branchBase, codeBase, stepBase, rules, ignoredBefore, tests, testRun, signal, onCheck, stage, rows, red, ticketE2e, unlock, ticket, ticketText });
    // Past the safety checks, whatever the tests said: MIRAI commits what Kai produced, so the
    // next step starts from a clean tree (unit 22, open point 3). A safety stop never is.
    if (checked.safe) {
      // What's committed is exactly what passed the checks: the tree looked at again right
      // before, and the ignored files right after (unit 22 review).
      const checkedPrint = checked.fingerprint;
      startMove(store, ticket, { branch: symbolicBranch(store.checkout, 'HEAD', store.gitEnv), from: commitOf(store.checkout, 'HEAD', store.gitEnv), kind: 'step' });
      checked.commit = commitStep({
        store, env, config, ticket, what, body: `${handover.summary ?? ''}${endingsBody(checked.line_endings)}`,
        before: () => {
          if (observe({ store, base: stepBase, rules, ignoredBefore }).fingerprint !== checkedPrint) throw fail('the tree changed between MIRAI\'s checks and its commit: something else is writing to the project', 'changed-before-commit', EXIT.BLOCKED, 'look for a process still working in the project, then build again');
        },
        ignored: () => ignoredFingerprint({ root: store.checkout, env: store.gitEnv, rules }),
      });
      checked.checked_fingerprint = checkedPrint;
      checked.fingerprint = observe({ store, base: stepBase, rules, ignoredBefore }).fingerprint;
      // Unit 56c (56c-8, F174): a hand-over with nothing to commit records the head it checked as
      // its commit, so every reader (handedCommit) finds the code QA and the review saw.
      if (!checked.commit) {
        checked.commit = commitOf(store.checkout, 'HEAD', store.gitEnv);
        checked.unchanged = true;
      }
    }
  } catch (err) {
    // Kept, so --recheck has the build to work from (its fingerprint, taken again).
    let fingerprint = null;
    try {
      fingerprint = observe({ store, base: stepBase, rules, ignoredBefore }).fingerprint;
    } catch {
      fingerprint = null;
    }
    record({ outcome: 'error', why: String(err.message).slice(0, 500), handover, fingerprint });
    endMove(store, ticket);
    throw err;
  }
  // F298 (58i rehearsal, SAMPLE-605, 08:58): a safety stop isn't committed (yours to look at), but
  // inside a run its edits left the tree dirty, and the next ticket's step refused it: the whole
  // epic stopped (dirty-tree) for one ticket's park. In a run its work is kept as a cut-short patch
  // (52-14, as a blocked step's is, 56c-6) and the tree is left clean; `mirai show` names the patch.
  let unsafeCut = null;
  if (keepClean && !checked.safe) {
    try {
      unsafeCut = saveCutShort({ store, ticket, launchId: r.launchId, runId, cause: checked.outcome === 'parked' ? 'parked' : 'needs-you' });
    } catch (err) {
      unsafeCut = { error: String(err.message).slice(0, 200) };
    }
  }
  if (checked.tests) writeChecks(store, runId, ticket, { fm, t: checked.tests, red });
  // Unit 51f: what the round changed of the locked tests it was allowed to: recorded, and, once the
  // checks are green, locked again from this commit.
  let relock = {};
  if (unlock && checked.commit) {
    const changed = (changedNames(store.checkout, stepBase, checked.commit, store.gitEnv) ?? []).filter((p) => unlock.paths.includes(p));
    addUnlocks(store, ticket, changed.map((path) => ({ path, round, source: unlock.source, review: unlock.review, from: stepBase, commit: checked.commit, at: now().toISOString(), findings: unlock.findings })));
    if (changed.length && runId) withSeq(store, ({ take, runLine }) => runLine(runId, take(), { item: ticket, event: 'test_unlock', round: round ?? 0, source: unlock.source, files: changed, findings: unlock.findings.map((f) => f.id) }));
    if (red && checked.outcome === 'handed-over') {
      const relocked = { ...(red.relocked ?? {}) };
      for (const path of changed) relocked[path] = [...(relocked[path] ?? []), checked.commit];
      relock = { red: { ...red, relocked } };
    }
  }
  checked = holdMigration({ store, ticket, plan, base: codeBase ?? branchBase, checked });
  record({ ...relock, ...(unlock ? { unlock: checked.outcome === 'handed-over' ? null : unlock } : {}), outcome: checked.outcome, why: checked.why ?? null, ...(checked.checks_again ? { checks_again: true } : {}), fault: checked.fault ?? null, handover, commit: checked.commit ?? null, ...(checked.unchanged ? { unchanged: true } : {}), checked_fingerprint: checked.checked_fingerprint ?? null, fingerprint: checked.fingerprint, protectedPaths: checked.protectedPaths, dependencies: checked.dependencies, tests: checked.tests, ...(checked.red_check ? { red_check: checked.red_check } : {}), ...(checked.floor ? { floor: checked.floor } : {}), e2e_red: checked.e2e_red ?? null, ...(unsafeCut?.patch ? { cut_short: unsafeCut.patch } : {}) });
  endMove(store, ticket);
  settleTicket(store, ticket, checked);
  return { ...checked, handover, park: undefined, fingerprint: undefined, checked_fingerprint: undefined, safe: undefined, ...(unsafeCut ? { cut_short: unsafeCut } : {}) };
}

// The run log's line for a red check (unit 23).
function writeRedCheck(store, runId, ticket, round, check) {
  if (!runId || !check) return;
  withSeq(store, ({ take, runLine }) => runLine(runId, take(), { item: ticket, event: 'red_check', round, verdict: check.verdict, rows: check.rows.map((x) => ({ test: x.id, kind: x.kind, verdict: x.verdict })) }));
}

// Unit 58j (T2): a green step whose plan a start signature let through with a migration in it: the
// migration as it was built is read again (src/agent/migrations.js). One that needs your eyes goes on the
// plan's record, so its automatic approval no longer holds and the plan waits at your gate; after your
// approval the checks run again on this same tree and the ticket goes on.
function holdMigration({ store, ticket, plan, base, checked }) {
  if (checked.outcome !== 'handed-over' || !checked.commit && !commitOf(store.checkout, 'HEAD', store.gitEnv)) return checked;
  let approval = null;
  try {
    approval = JSON.parse(readFileSync(approvalPath(store, ticket), 'utf8'));
  } catch {
    return checked;
  }
  if (approval?.by !== 'auto' || !approval.start) return checked;
  const files = (changedNames(store.checkout, base, 'HEAD', store.gitEnv) ?? []).filter(isMigration);
  const there = (p) => (lsTree(store.checkout, base, p, store.gitEnv) ?? []).some((e) => e.path === p);
  const problem = files.map((p) => (there(p) ? `${p}: it changes a migration that was there before` : migrationProblem(p, fileAt(store.checkout, 'HEAD', p, store.gitEnv) ?? ''))).find(Boolean);
  if (!problem) return checked;
  const kept = JSON.parse(readFileSync(planDecisionsPath(store, ticket), 'utf8'));
  atomicWrite(planDecisionsPath(store, ticket), `${JSON.stringify({ ...kept, plan_sha256: contentHash(Buffer.from(plan)), migration: problem }, null, 2)}\n`);
  return { ...checked, outcome: 'again', checks_again: true, why: `its migration needs your eyes: ${problem}` };
}

// `mirai build <ticket> --recheck`: no agent. The tree must be exactly what the last build left:
// the same branch, HEAD (the step's commit, unit 22, when it was committed) and fingerprint, so
// nothing but Kai's work is judged.
async function recheckBuild({ cwd, env, store, runId, fm = {}, ticketText = '', ticket, keys, plan, trust, config, registry, rules, tests, testRun, watch, now, tookOver }) {
  const last = readBuild(store, ticket);
  if (!last?.fingerprint) throw fail(`${ticket} has no build whose checks can run again`, 'no-build', EXIT.BLOCKED, `mirai build ${ticket}`);
  const branch = symbolicBranch(store.checkout, 'HEAD', store.gitEnv);
  if (branch !== last.branch || commitOf(store.checkout, 'HEAD', store.gitEnv) !== last.head) throw fail(`the checkout isn't where ${ticket}'s build left it (${last.branch} at ${String(last.head).slice(0, 12)})`, 'build-moved', EXIT.BLOCKED, `git switch ${last.branch}`);
  // The plan Kai built from, and nothing git is told to look past (as every launch: 19b).
  if (last.plan_sha256 !== contentHash(Buffer.from(plan))) throw fail(`${ticket}'s approved plan changed since its build; a recheck judges only what ${fullName(AGENT)} built from`, 'plan-changed', EXIT.BLOCKED, `build it again: mirai build ${ticket}`);
  checkNothingHidden(store.checkout, store.gitEnv);
  const seen = observe({ store, base: last.step_base ?? last.base, rules, ignoredBefore: last.ignored_before ?? null });
  if (seen.fingerprint !== last.fingerprint) throw fail(`the tree changed since ${ticket}'s build; only ${fullName(AGENT)}'s work is checked again`, 'tree-changed', EXIT.BLOCKED, 'put it back as the build left it, or start the ticket again');
  // A recheck runs no launch and no run state, so no heartbeat is shown for it: its checks print only.
  let checked = await checkAfter({ onCheck: watch.onCheck ?? null, cwd, env, store, trust, config, registry, keys, plan, branchBase: last.base, codeBase: last.code_base ?? null, stepBase: last.step_base ?? last.base, rules, ignoredBefore: last.ignored_before ?? null, tests, testRun, signal: watch.signal ?? null, seen, ticketE2e: fm.e2e === true, ticket, ticketText });
  // A tree that wasn't committed (stopped before the safety checks passed, under older rules) and
  // passes them now is committed here, so the next step starts from a clean tree.
  let commit = last.commit ?? null;
  let fingerprint = last.fingerprint;
  if (!commit && checked.safe) {
    commit = commitStep({
      store, env, config, ticket, what: 'build from the approved plan', body: last.handover?.summary ?? '',
      before: () => {
        if (observe({ store, base: last.step_base ?? last.base, rules, ignoredBefore: last.ignored_before ?? null }).fingerprint !== seen.fingerprint) throw fail('the tree changed between MIRAI\'s checks and its commit', 'changed-before-commit', EXIT.BLOCKED);
      },
      ignored: () => ignoredFingerprint({ root: store.checkout, env: store.gitEnv, rules }),
    });
    fingerprint = observe({ store, base: last.step_base ?? last.base, rules, ignoredBefore: last.ignored_before ?? null }).fingerprint;
  }
  checked = holdMigration({ store, ticket, plan, base: last.code_base ?? last.base, checked });
  // The recheck's own results in the run log (unit 21e, from 21d's checkpoint: a report showed the
  // first run's).
  if (checked.tests && runId) writeChecks(store, runId, ticket, { fm, t: checked.tests });
  keepBuild(store, ticket, { ...last, rechecked_at: now().toISOString(), outcome: checked.outcome, why: checked.why ?? null, checks_again: checked.checks_again === true, fault: checked.fault ?? null, commit, fingerprint, head: commitOf(store.checkout, 'HEAD', store.gitEnv), protectedPaths: checked.protectedPaths, dependencies: checked.dependencies, tests: checked.tests, e2e_red: checked.e2e_red ?? null });
  settleTicket(store, ticket, checked);
  return { ticket, branch, outcome: checked.checks_again ? 'plan-withdrawn' : checked.outcome, why: checked.why ?? null, ...(checked.cause ? { cause: checked.cause } : {}), ...(checked.fault ? { fault: checked.fault } : {}), handover: last.handover ?? null, commit, launch: null, protectedPaths: checked.protectedPaths, dependencies: checked.dependencies, tests: checked.tests, warn: null, tookOver, rechecked: true };
}

// The run log's checks line (05b): MIRAI's own run, one result per level and check.
function writeChecks(store, runId, ticket, { fm, t, red = null }) {
  const sum = (k) => t.runs.reduce((n, r) => n + (Number.isSafeInteger(r.tests?.[k]) ? r.tests[k] : 0), 0);
  const line = {
    item: ticket, event: 'checks', tdd: ['auto', 'first', 'after'].includes(fm.tdd) ? fm.tdd : 'auto', tdd_applied: red?.commit ? 'first' : 'after', tests_policy: fm.tests === 'optional' ? 'optional' : 'required',
    tests: { passed: sum('passed'), failed: sum('failed') + sum('errors'), skipped: sum('skipped') },
    named: t.runs.map((r) => ({ name: r.name, result: r.verdict })),
  };
  withSeq(store, ({ take, runLine }) => runLine(runId, take(), line));
}

// Unit 30c (F25): the commit says which files MIRAI gave their CRLF back.
function endingsBody(e) {
  if (!e || (!e.converted?.length && !e.mixed?.length)) return '';
  return `${e.converted?.length ? `\n\nMIRAI kept the CRLF line endings of: ${e.converted.join(', ')}` : ''}${e.mixed?.length ? `\n\nMixed line endings, left as they are: ${e.mixed.join(', ')}` : ''}`;
}
