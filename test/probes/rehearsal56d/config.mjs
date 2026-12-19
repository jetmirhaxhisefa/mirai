// Unit 56d's rehearsal (spec A.11). What every 56d script shares: the probe homes (R7's prep with
// `--kind u56d`: ~/.mirai-probes-u56d-*, integration branch r56d/integration, ticket branches
// r56d-feature/…), J1's three tickets, the answers the pty gives as you, and the pass conditions.
// Nothing here runs anything. J2 (stand-ins only) is in j2/.
export { HOME_RE, isProbeHome, SAMPLE_SSH, U56D_BRANCH, U56D_BRANCHES } from '../rehearsal-r7/config.mjs';

export const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');

// J1's tickets, one line each, as `/mirai ticket "<line>"` takes it. All three are lone and judged.
// `who`: A is run by a no-context agent (the quick start and docs/ only, mode docs); B and C by an
// author session (mode mirai). `minutes`: what you type at the minutes question. `host`: B is merged
// on GitHub (its minutes come at the next command); `edit`: C gets one hand edit before its merge.
export const TICKETS = Object.freeze([
  {
    slot: 'A', mode: 'docs', who: 'nocontext', minutes: 12,
    line: 'A person can delete one of their own tasks from the list, after confirming',
    context: 'A small story: a Delete action on each task in the list, a confirmation before it goes, and only the owner can delete a task.',
  },
  {
    slot: 'B', mode: 'mirai', who: 'author', minutes: 9, host: true,
    line: 'Bug: when the task list fails to load, the page says "No tasks yet." instead of an error',
    context: 'The bug, from the product owner (R7\'s request 3, found in this code): log in, make the task list request fail (offline, or a server error), reload. The page shows "No tasks yet." with the New task form: no error, no retry. While the list loads it shows "No tasks yet." too. Expected: "Loading tasks…" while loading; on a failure "Your tasks could not be loaded. Try again." with a Try again button; "No tasks yet." only when the list really is empty. Out of scope: automatic retries, offline support, an expired login.',
  },
  {
    slot: 'C', mode: 'mirai', who: 'author', minutes: 16, edit: true, e2e: true,
    line: 'Above the task list, a person sees how many of their tasks are still open, for example "3 open"',
    context: 'A small UI story: one line above the list, "N open" (N = tasks not done), updated when a task is added or marked done; "0 open" when all are done. Shape it with e2e: true, so Ivy writes its browser test.',
  },
]);

// What C's hand edit is (56d-3's "edited"): one comment line in a file the ticket's branch changed,
// committed by the probe's developer and pushed to the PR's branch before review-mr's merge.
export const HAND_EDIT = Object.freeze({ code: 'style', line: '56d J1: a hand edit before the merge (one comment line, by the owner)', comment: '// 56d J1: reviewed by hand' });

// The answers the pty gives as you (term.py --rule / --key), per command. `minutes`: the ticket's key
// → the number you type. The verdicts: a style or naming finding is false, any other blocking one real.
export function answersFor({ minutes = {}, decide = 'm' } = {}) {
  const rule = (re, reply) => ['--rule', `${re}=>${reply}`];
  const key = (re, k) => ['--key', `${re}=>${k}`];
  return [
    // review-mr's one-key prompts: verdicts first (their lines start "R<n> "), then 48's marks (skip).
    key('R\\d+ \\S+ (style|naming)  [^\\n]*  $', 'f'),
    key('R\\d+ \\S+ [a-z-]+  [^\\n]*  $', 'r'),
    key('Decide: \\[m\\]erge  \\[s\\]end back  \\[l\\]ater  \\[q\\]uit $', decide),
    key('send back with the \\d+ you agreed with\\? \\[y/N\\] $', 'n'),
    key('\\n  [^R\\s][^\\n]*  $', 's'),
    // Your minutes, per ticket (asked at the merge, or at the next command after a host merge).
    ...Object.entries(minutes).map(([t, m]) => rule(`${t}: your hands-on minutes \\(plan read, approve, review, merge\\)\\? MIRAI's estimate: \\d+: ?$`, String(m))),
    // C's edit reason.
    rule('the reason, one of [^\\n]*: ?$', HAND_EDIT.code),
    rule('one line on what you changed and why: ?$', HAND_EDIT.line),
    // The inbox.
    rule('approve them all\\? \\[y = all[^\\n]*\\] ?$', 'y'),
    rule('type (\\d+) to approve (it|all \\d+): ?$', '\\1'),
    rule('open it \\([^\\n]*\\)\\? \\[Enter = open / l = later / q = stop\\] ?$', ''),
    // Approvals and confirmations (R7's).
    rule('\\[a/e/r(/t)?\\] ?$', 'a'),
    rule('approved / rejected\\? \\[a/r\\] ?$', 'a'),
    rule('reason \\(optional, one line\\): ?$', ''),
    rule('type (\\S+) to confirm: ?$', '\\1'),
    rule('(\\d+) ticket\\(s\\) you haven\'t reviewed[^\\n]*type their number to merge them anyway: ?$', '\\1'),
    rule('note \\(one line, required: why it can go on.*\\): ?$', '56d J1: as the stop line says'),
    rule('now\\? \\[y/N\\] ?$', 'y'),
    rule('now\\? \\[Y/n\\] ?$', 'y'),
  ];
}

// The golden path (A.6) and what else the developer loop may run in the terminal as you. A command
// a stop line named is allowed too (checks.mjs lists every command outside the five as a gap unless
// MIRAI's output just before named it). Anything else stops the loop and waits for Jet.
export const GOLDEN = Object.freeze(['doctor', 'ticket', 'inbox', 'run', 'review-mr']);
export const ALLOWED = Object.freeze([
  /^doctor$/, /^inbox$/, /^(run|resume)(\s|$)/, /^review-mr\s+SAMPLE-\d+$/, /^approve\s/, /^merge\s+SAMPLE-\d+$/,
  /^judge --time SAMPLE-\d+$/, /^(show|status|log|report)(\s|$)/, /^unpark\s+SAMPLE-\d+\s+--retry$/, /^discard\s+SAMPLE-\d+$/, /^build\s+SAMPLE-\d+\s+--recheck$/,
  /^baseline$/, /^help(\s+--all)?$/,
  // Doctor's to-do names it: the session's own MCP server, in the probe's session config (R7's).
  /^session-server install$/,
]);

// The developer's brief. A: no MIRAI context but the quick start and docs/; B and C: the author.
export const BRIEF = {
  nocontext: (t) => `You are a developer on this web app: a Laravel API in backend/, a React frontend in frontend/, browser tests in e2e/. Your team works through MIRAI, an agent workflow installed in this repo; you have never used it before.

What you may read about MIRAI: only its quick start, ${WT}/docs/quick-start.md, and the other pages in ${WT}/docs it links to. Nothing else of MIRAI (not its code, not other folders). Start with the quick start and follow its five commands.

Take the request below from one line to merged code through MIRAI, as the quick start says.

Rules:
- Some steps need your own terminal (the quick start says which, and MIRAI says so: run_in_your_terminal). Never try to run them yourself: list each exact command on its own line as "TERMINAL: mirai …" and end your turn. The next message tells you what the terminal printed. Review and merge in the terminal too.
- Never edit code, tests or MIRAI's files by hand. Where MIRAI asks you to decide, decide as a sensible developer and say why in one line.
- While a run goes on (mirai_status says running), end your turn; you'll be told when it has finished.
- When the request is merged, or MIRAI stops where a person is needed for a real reason, end with one line: "R56D-DONE: merged" or "R56D-DONE: stopped <the reason>".

The request (write the ticket from this line): ${t.line}
${t.context}`,
  author: (t) => `You are the author of this ticket, on this web app (a Laravel API in backend/, a React frontend in frontend/, browser tests in e2e/), working through MIRAI in this repo. Follow MIRAI's quick start, ${WT}/docs/quick-start.md: write the ticket with /mirai ticket, approve in the terminal (mirai inbox), run it with /mirai run <KEY> (again after any stop, as the stop line says), then review and merge in the terminal (mirai review-mr <KEY>).

Rules:
- A step that needs your terminal: list the exact command on its own line as "TERMINAL: mirai …" and end your turn; the next message tells you what it printed. Never run one yourself.
- Never edit code, tests or MIRAI's files by hand. Answer MIRAI's questions about the ticket from the text below.
- While a run goes on, end your turn; you'll be told when it has finished.
- When it is merged, or MIRAI stops where a person is needed for a real reason, end with one line: "R56D-DONE: merged" or "R56D-DONE: stopped <the reason>".

The ticket's line: ${t.line}
${t.context}`,
};

// The pass conditions (A.11); checks.mjs computes each from the probe home.
export const PASS = Object.freeze({
  J1: [
    'A and B merge; C fails "edited" with its reason',
    'every minute question is asked once, with MIRAI\'s estimate',
    'metrics --judged shows 2 of 3 and the docs-only count of 1',
    'B, merged on GitHub, is asked at the next command',
    'golden-path gaps and interventions are listed (target 0)',
  ],
  J2: ['fresh, clean-rebuild, replan-clean (waits at gate-plan), park repeat, each a stop_escalated line; an unpark resets the ladder'],
  J3: ['across J1 and J2, no unexplained phase_disagree line'],
});
