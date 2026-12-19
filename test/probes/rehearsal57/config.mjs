// Unit 57's rehearsal (spec A.4). What every 57 script shares: R2's probe home (R7's prep with
// `--kind u57`: ~/.mirai-probes-u57-r2-*, integration branch r57/integration, ticket branches
// r57-feature/…), R2's two tickets, the answers the pty gives as you (56d's), and the pass
// conditions. Nothing here runs anything. R1 (r1.mjs) and R3 (r3.mjs) use stand-ins only.
export { HOME_RE, isProbeHome, SAMPLE_SSH, U57_BRANCH, U57_BRANCHES } from '../rehearsal-r7/config.mjs';
export { ALLOWED, GOLDEN, answersFor } from '../rehearsal56d/config.mjs';

export const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
export const REPO = 'jetmirhaxhisefa/mirai-sample-app';
export const FEATURE_PREFIX = 'r57-feature/';

// R2's tickets, one line each, as `/mirai ticket "<line>"` takes it. Both lone, judged (mode mirai),
// run by an author session. `minutes`: what you type at the minutes question. A: an owner's one-line
// edit on the PR, `mirai review-mr` → m refused (F193), then merged on GitHub by the harness (its
// minutes, then why, at the next command). B starts right after A's host merge (F192: its first
// command is refused for A's minutes and names the command to run again).
export const TICKETS = Object.freeze([
  {
    slot: 'A', mode: 'mirai', who: 'author', minutes: 14, edit: true, host: true, e2e: true,
    line: 'In the task list, a task that is done shows its title struck through',
    context: 'A small UI story: a done task\'s title is shown with a line through it (CSS text-decoration: line-through) in the list; an open task\'s title is not. Marking a task done or open again updates it at once. Shape it with e2e: true, so Ivy writes its browser test. Out of scope: any other styling.',
  },
  {
    slot: 'B', mode: 'mirai', who: 'author', minutes: 8,
    line: 'Bug: a task title of only spaces is accepted and shows as an empty row',
    context: 'The bug, from the product owner: in the New task form, type a title of only spaces and save. The task is created and the list shows an empty row. Expected: the API refuses a blank title (after trimming) with the same validation error as an empty one (422, "The title field is required."), and the form shows it. Out of scope: trimming titles that have text.',
  },
  // B2: B's premise was wrong (the sample app's TrimStrings middleware already makes the API refuse
  // a blank title, found by Kai; B parked after the ladder's re-plan). The real bug Kai found instead.
  {
    slot: 'B2', mode: 'mirai', who: 'author', minutes: 7,
    line: 'Bug: the New task form shows its own message for a title of only spaces instead of the API\'s',
    context: 'The bug, from the product owner: in the New task form, a title of only spaces shows the form\'s own text "A title is required." The API\'s message for it is "The title field is required." The form should show that same text, so both say the same. Out of scope: the API (it already refuses a blank title) and any other message.',
  },
]);

// A's hand edit (56d-3's "edited"): one comment line in a frontend file the PR changed, committed on
// the PR's branch on GitHub as the owner would in the web editor.
export const HAND_EDIT = Object.freeze({ code: 'style', line: '57 R2: a hand edit on the PR (one comment line, by the owner)', comment: '// 57 R2: reviewed by hand' });

export const DONE = 'R57-DONE';
export const doneLine = (reply) => (new RegExp(`^\\s*${DONE}:\\s*(.+)$`, 'm').exec(String(reply)) ?? [])[1]?.trim() ?? null;

export const BRIEF = {
  author: (t) => `You are the author of this ticket, on this web app (a Laravel API in backend/, a React frontend in frontend/, browser tests in e2e/), working through MIRAI in this repo. Follow MIRAI's quick start, ${WT}/docs/quick-start.md: write the ticket with /mirai ticket, approve in the terminal (mirai inbox), run it with /mirai run <KEY> (again after any stop, as the stop line says), then review and merge in the terminal (mirai review-mr <KEY>).

Rules:
- A step that needs your terminal: list the exact command on its own line as "TERMINAL: mirai …" and end your turn; the next message tells you what it printed. Never run one yourself.
- Never edit code, tests or MIRAI's files by hand. Answer MIRAI's questions about the ticket from the text below.
- While a run goes on, end your turn; you'll be told when it has finished.
- When it is merged, or MIRAI stops where a person is needed for a real reason, end with one line: "${DONE}: merged" or "${DONE}: stopped <the reason>".

The ticket's line: ${t.line}
${t.context}`,
};

// R2's pass conditions (A.4); checks.mjs computes each from the probe home.
export const PASS = Object.freeze([
  'A: if QA round 1 never opened a screen, it re-ran by itself and nothing parked (F191, watched; recorded either way)',
  'A: review-mr → m after the owner\'s edit refuses naming both ways on, and no review-mr loop (F193)',
  'A: merged on GitHub; the next command asks the minutes, then why; metrics --judged: A fails "edited" with its reason',
  'B: the session\'s first command is refused for A\'s minutes and names the command to run again (F192)',
  'B: no ticket files written by hand, no git push; the inbox lists B for approval (F190, F192)',
  'B merges; 0 interventions and 0 golden-path gaps',
]);
