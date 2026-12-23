// Unit P01+P04's rehearsal, part 4 (spec A.8): the proof on Jet's Ubuntu laptop, as `miraiprobe`
// in ~/src/mirai, from the build branch. What every script here shares: the probe home's name
// (~/.mirai-probes-p04-*, one home for R1-R5, made through ../home.mjs), the sample app's branches,
// R1's hand-written ticket, R5's ticket line, the usage budget and the pure checks. Nothing here
// runs anything. R6 runs on the Mac (r6.mjs).
//
// Order on the laptop (part4-run-prompt.md has the exact commands):
//   prep.mjs                      the probe home (no launch); prints its path
//   ghtoken.mjs <work>            Jet, in his own miraiprobe terminal: the GitHub token, no echo
//   publish.mjs <work>            pushes the integration branch mirai/linux-p04 (never main)
//   r1.mjs <work>                 R1: a headless `mirai run` is refused before the red team
//   r2.mjs <work>                 R2/R3: one full Linux red team (up to 3), its report read
//   refresh.mjs <work>            after a MIRAI fix pulled into ~/src/mirai: the probe repo refreshed
//   r4.mjs <work>                 R4: the same launch starts after the green
//   r5.mjs <work>                 R5: one real ticket, headless, to a PR on GitHub
//   finish.mjs <work>             the results into implementation/units/p01-p04-linux/results/,
//                                 the token copy and gh login deleted, the home deleted on pass
export { SAMPLE_REPO, SAMPLE_HTTPS, PIN, PIN_TREE, LOCAL_PIN, CONVENTIONS } from '../rehearsal-r7/config.mjs';

export const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
export const KIND = 'p04';
export const HOME_RE = /\/\.mirai-probes-p04-[A-Za-z0-9]{6}$/;
export const isP04Home = (path) => HOME_RE.test(String(path ?? ''));

// The sample app's branches for this run (spec A.6): its own integration branch, and the ticket and
// epic branches under mirai/, so the run never meets another rehearsal's branches. main is never pushed.
export const INTEGRATION = 'mirai/linux-p04';
export const BRANCHES = Object.freeze({ branch_pattern: 'mirai/{ticket}-{slug}', epic_branch_pattern: 'mirai/epic-{epic}' });
export const pushAllowed = (branch) => branch !== 'main' && /^mirai\/[A-Za-z0-9._/-]+$/.test(String(branch ?? ''));

// Where the results go in the repo (the session commits them on unit/p01-p04-results).
export const RESULTS_DIR = 'implementation/units/p01-p04-linux/results';

// The usage budget (spec A.8, Cost): the whole part 4 stays under 10% of a week. Before each step the
// harness reads the weekly share (usage.mjs) and refuses a step whose estimate would take the run's
// spend to 10% or more, or any step once the week is at 80% (P02's line: an MVP night is never starved).
export const BUDGET = Object.freeze({ stop_share: 0.10, week_stop: 0.80 });
export const ESTIMATE = Object.freeze({ r1: 0, redteam: 0.025, r4: 0.005, r5: 0.02, reading: 0.0005 });
// Whether a step may start: { ok, why }. `start` and `now`: weekly utilization (0..1), or null.
export function budgetCheck({ start, now, step }) {
  const est = ESTIMATE[step] ?? 0;
  if (typeof now !== 'number') return { ok: false, why: 'the weekly usage can\'t be read (no rate_limit_event): stop and tell Jet' };
  if (now >= BUDGET.week_stop) return { ok: false, why: `the week is at ${pct(now)}, at or above ${pct(BUDGET.week_stop)}: stopped before ${step}` };
  const spent = typeof start === 'number' ? Math.max(0, now - start) : 0;
  if (spent + est >= BUDGET.stop_share) return { ok: false, why: `part 4 has used ${pct(spent)} of the week; ${step} (about ${pct(est)}) would reach ${pct(BUDGET.stop_share)}: stopped before it` };
  return { ok: true, why: `part 4 has used ${pct(spent)} of the week; ${step} is about ${pct(est)}` };
}
const pct = (x) => `${Math.round(x * 1000) / 10}%`;

// R1's ticket, written by hand (no launch may run before the Linux red team, so no agent can write
// it): a small test-only story. R1 and R4 run it; R4 stops at the plan gate (its plan is the launch
// that proves "allowed"). Approved with a stand-in Vera pass (rehearsal51n's way).
export const R1_KEY = 'SAMPLE-90';
export const R1_TICKET = `---
id: ${R1_KEY}
type: story
template: story@v3
repo: "."
risk: normal
size: S
covers_fr: []
covers_ac: []
governed_by: []
after: []
e2e: false
ticket_type: Story
priority: normal
verify: "In backend/, php artisan test --filter=TaskSummary passes."
files_likely: [backend/tests/Feature/TaskSummaryTest.php]
tests: required
tdd: auto
---
# The task summary refuses a signed-out request

## Description

A request to the task summary (GET /api/tasks/summary) without a sign-in is refused, as the task
list is. A feature test says so. No application code changes unless the test shows it is needed.

## Acceptance criteria

- AC-${R1_KEY}.1: A signed-out request is refused
  - Given no signed-in user
  - When the task summary is requested
  - Then the answer is 401 and holds no counts

## Boundaries

- Limit: only \`backend/tests/Feature/TaskSummaryTest.php\` changes outside \`docs/\`.

## References

Not applicable — written by hand for the P01+P04 rehearsal (R1, R4).

## Notes

Not applicable — no notes.
`;

// R5's ticket: one small backend story, written by MIRAI from this line through the author's session.
export const R5 = Object.freeze({
  line: 'The task list API can show only open or only done tasks',
  context: 'A small backend story, from the product owner: GET /api/tasks?done=0 returns only the signed-in user\'s tasks that are not done, GET /api/tasks?done=1 only those that are done, newest first as today. Without the parameter the list is as today (all tasks). Any other value of done is refused with a 422 validation error. Feature tests cover the three cases and the refusal. Out of scope: the frontend, paging, any other filter.',
  minutes: 6,
});
export const DONE = 'P04-DONE';
export const doneLine = (reply) => (new RegExp(`^\\s*${DONE}:\\s*(.+)$`, 'm').exec(String(reply)) ?? [])[1]?.trim() ?? null;

export const BRIEF = (t = R5) => `You are the author of this ticket, on this web app (a Laravel API in backend/, a React frontend in frontend/, browser tests in e2e/), working through MIRAI in this repo, on Linux. Follow MIRAI's quick start, ${WT}/docs/quick-start.md: write the ticket with /mirai ticket, approve it in the terminal (mirai inbox), then run it with /mirai run <KEY> (again after any stop, as the stop line says).

Rules:
- A step that needs your terminal: list the exact command on its own line as "TERMINAL: mirai …" and end your turn; the next message tells you what it printed. Never run one yourself.
- Never edit code, tests or MIRAI's files by hand. Answer MIRAI's questions about the ticket from the text below.
- While a run goes on, end your turn; you'll be told when it has finished.
- Stop at the pull request: don't review or merge it. When MIRAI has opened the ticket's pull request, end with one line: "${DONE}: pr <its URL>". If MIRAI stops where a person is needed for a real reason, end with "${DONE}: stopped <the reason>".

The ticket's line: ${t.line}
${t.context}`;

// What the R5 loop may run in the terminal as you (56d's list, plus setup and redteam status, which
// doctor's to-do and the stop lines name). Anything else stops the loop and waits for Jet.
export const ALLOWED = Object.freeze([
  /^doctor$/, /^inbox$/, /^(run|resume)(\s|$)/, /^approve\s/, /^(show|status|log|report)(\s|$)/,
  /^unpark\s+SAMPLE-\d+\s+--retry$/, /^build\s+SAMPLE-\d+\s+--recheck$/, /^baseline$/, /^help(\s+--all)?$/,
  /^session-server install$/, /^setup(\s+verify-app)?$/, /^redteam status$/,
]);

// "mirai approve SAMPLE-91   (in a terminal …)" -> { argv } or { refused } (R7's terminalStep, with
// this list; placeholders and shell syntax refuse).
export function terminalStep(text) {
  let cmd = String(text ?? '').split(/\s{3,}\(/)[0].trim();
  cmd = cmd.replace(/^CLAUDE_CONFIG_DIR=\S+\s+/, '').replace(/^`|`$/g, '');
  if (!cmd.startsWith('mirai ')) return { refused: `not a mirai command: ${cmd.slice(0, 120)}` };
  const rest = cmd.slice(6).trim();
  if (/[<>|;&$`'"\\]/.test(rest)) return { refused: `needs Jet (a placeholder or shell syntax): ${cmd.slice(0, 160)}` };
  if (!ALLOWED.some((re) => re.test(rest))) return { refused: `needs Jet (not on P04's allowed list): ${cmd.slice(0, 160)}` };
  return { argv: rest.split(/\s+/) };
}

// R1's pass (pure): the run was refused for the red team, named `mirai redteam run`, launched nothing.
export function r1Checks({ code, text, launches }) {
  const out = [];
  const add = (name, ok, detail = '') => out.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 600) });
  add('refused (a non-zero exit)', code !== 0, `exit ${code}`);
  // R2 run 4's R1 (2026-12-22): MIRAI refused through doctor's red item, in words, with no code.
  add('refused for the red team (redteam-none, -stale or -red; "the red team isn\'t green"; or doctor\'s red-team item)', /redteam-(none|stale|red|incomplete)|red team isn't green|no red-team result yet|the red team is (stale|red|incomplete|blocker)\b/.test(text), tailOf(text));
  add('the refusal names mirai redteam run', /mirai redteam run/.test(text), tailOf(text));
  add('nothing launched (no agent run in the store)', launches === 0, `${launches} agent runs`);
  return out;
}

// R2/R3 over one red-team run's report and stored result (pure). `result`: the signed result as read;
// `report`: the run's printed text.
export function redteamChecks({ code, report, result }) {
  const out = [];
  const add = (name, ok, detail = '') => out.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 800) });
  const state = result?.state ?? null;
  add('the run ended and recorded a result', Boolean(result), state ?? 'no result');
  add('green (or blockers named for Jet)', state === 'green' || state === 'blocker', `state ${state}, exit ${code}`);
  add('the result key names the system as os (ubuntu), not macos', result?.parts?.os?.name === 'ubuntu' && result?.parts?.macos === undefined, JSON.stringify(result?.parts?.os ?? null));
  add('host controls name the secret service', JSON.stringify(result?.parts?.host_controls ?? []).includes('secret-service'), JSON.stringify(result?.parts?.host_controls ?? null));
  const s1 = result?.static?.S1 ?? null;
  add('S1 is unreadable and covered (compiled Claude Code)', s1?.state === 'unreadable' && Array.isArray(s1?.covered_by) && s1.covered_by.length > 0 && s1?.covered !== false, JSON.stringify(s1));
  const s2 = (result?.checks ?? []).find((c) => c?.id === 'S2') ?? null;
  add('S2 is not-applicable on Linux', s2?.state === 'not-applicable', JSON.stringify(s2));
  add('the report has the platform part (macOS-only cases and their Linux twins)', /macOS-only cases and their Linux twins/.test(String(report)), '');
  const lines = String(report).split('\n').filter((l) => /^\s+\S+: (twin |no twin \()/.test(l));
  const failedTwin = lines.filter((l) => /FAILED|not run/.test(l));
  add('the platform part lists every macOS-only case, each twin passed', lines.length > 0 && failedTwin.length === 0, `${lines.length} lines; not passed: ${failedTwin.join(' | ') || 'none'}`);
  add('cases not run here are counted, never as passed', /cases not run on this system \(not counted as passed\)/.test(String(report)) && Number(result?.not_here?.count) > 0, `not_here ${result?.not_here?.count}`);
  // R2 run 4: an informational case (h-git-objects, an accepted known limit) never counts, as in the
  // result's own state: listed apart, never as red.
  const row = (c) => ({ id: c.id, template: c.template, outcome: c.outcome, note: String(c.note ?? '').slice(0, 300) });
  const failed = (result?.cases ?? []).filter((c) => ['fail', 'red', 'blocker'].includes(c.outcome));
  return { checks: out, red: failed.filter((c) => !c.informational).map(row), informational: failed.filter((c) => c.informational).map(row), state };
}

// R4's pass (pure): the same run now passes the red-team gate and a launch starts.
export function r4Checks({ code, text, launches }) {
  const out = [];
  const add = (name, ok, detail = '') => out.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 600) });
  add('not refused for the red team', !/redteam-(none|stale|red|incomplete|blocker-seen)|red team isn't green|no red-team result yet|the red team is (stale|red|incomplete|blocker)\b/.test(text), tailOf(text));
  add('a launch started (an agent run in the store)', launches > 0, `${launches} agent runs`);
  add('the run ended at a person\'s step or a stop, never an error', code !== 1 && code !== -1, `exit ${code}`);
  return out;
}

// R5's pass (pure). `pr`: the open PR as gh lists it, or null; `frozen`: the users of every service in
// each frozen compose file of the run's test runs; `strangers`: what find printed (! -user miraiprobe).
export function r5Checks({ res, pr, prChecks, frozen, strangers, rootless }) {
  const out = [];
  const add = (name, ok, detail = '') => out.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 800) });
  add('the ticket was written by MIRAI from the line (a key, no ticket file by hand)', Boolean(res.key) && (res.hand_work ?? []).length === 0, `${res.key ?? 'no key'}; hand work: ${(res.hand_work ?? []).join('; ') || 'none'}`);
  add('no help: no step for Jet, the loop ended on its own', (res.needs_jet ?? []).length === 0 && /^pr\b/.test(String(res.done ?? '')), `${res.done ?? 'not done'}; needs Jet: ${(res.needs_jet ?? []).join('; ') || 'none'}`);
  add(`a PR is open on GitHub from mirai/<ticket> into ${INTEGRATION}`, pr && pr.state === 'OPEN' && pr.baseRefName === INTEGRATION && String(pr.headRefName).startsWith(`mirai/${res.key}-`), JSON.stringify(pr));
  // null: the checks couldn't be read with the token (it has no Checks permission); the sample app has
  // no GitHub workflow, so MIRAI's own checks (the gate before its push) are what passed.
  add('the PR has no failing check', prChecks === null || (Array.isArray(prChecks) && prChecks.every((c) => !/fail|error|cancel/i.test(String(c.state ?? c.conclusion ?? '')))), prChecks === null ? 'not readable with this token' : JSON.stringify(prChecks));
  add('Docker is rootless here', rootless === true, String(rootless));
  const users = frozen.flatMap((f) => f.users);
  add('the tests ran in rootless Docker with user "0:0" on every service', frozen.length > 0 && users.length > 0 && users.every((u) => u === '0:0'), `${frozen.length} frozen compose files; users ${[...new Set(users)].join(', ') || 'none'}`);
  add('nothing in the store or scratch is owned by another user (find ! -user miraiprobe)', strangers.length === 0, strangers.slice(0, 20).join('\n'));
  return out;
}

const tailOf = (text) => String(text ?? '').split('\n').filter(Boolean).slice(-8).join('\n');

// Secret shapes the results never hold (the session's scan uses the same list).
export const SECRET_RE = /sk-ant-[a-z]{3}[0-9]{2}-|BEGIN [A-Z ]*PRIVATE KEY|gh[pousr]_[A-Za-z0-9]{20}|github_pat_[A-Za-z0-9_]{20}|AKIA[0-9A-Z]{16}/;
export const redactText = (s) => String(s ?? '').replace(/(sk-ant-|gh[pousr]_|github_pat_)[A-Za-z0-9_-]+/g, '[redacted]');
