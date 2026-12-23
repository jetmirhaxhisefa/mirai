// Unit 58h's rehearsal (spec "Done when" 2). What every 58h script shares: the probe home (R7's prep
// with `--kind u58h`: ~/.mirai-probes-u58h-*, integration branch r58h/integration, ticket branches
// r58h-feature/…, the epic branch r58h-epic/SAMPLE-E58), the Thudos-sized epic (docs.mjs), the
// session's brief and the pass conditions. Nothing here runs anything.
export { HOME_RE, isProbeHome, SAMPLE_SSH, U58H_BRANCH, U58H_BRANCHES } from '../rehearsal-r7/config.mjs';
export { ALLOWED, answersFor } from '../rehearsal56d/config.mjs';

export const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
export const HERE = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
export const REPO = 'jetmirhaxhisefa/mirai-sample-app';
export const KIND = 'u58h';

// The epic and its two tickets. Keys no earlier rehearsal used (the sample app's history has
// SAMPLE-1…6, 49 and 60 in MIRAI trailers; a key there would be skipped as landed-elsewhere).
// HIGH: the high-risk ticket that must go plan → build → every lens → QA → landed in the epic branch.
// FORCED: after HIGH (so it starts only once HIGH has landed); its file on the integration branch is
// edited after your approval (setup.mjs), so its plan step is refused before any launch
// (ticket-changed): the forced refusal whose why, rule and Next the session and `mirai report` show.
export const INITIATIVE = 'team-roles';
export const EPIC = 'SAMPLE-E58';
export const HIGH = 'SAMPLE-581';
export const FORCED = 'SAMPLE-582';
export const FORCED_CODE = 'ticket-changed';

// Thudos's size (BKT-61, F242): 29 documents in the initiative folder, 7+ ADRs, 10 context files.
// Synthetic content (docs.mjs), never Thudos's text. 14 ADRs (the 58h-7 test's count), all named by
// HIGH's governed_by, and the project's root CONTRIBUTING.md and CONVENTIONS.md, so every lens but the
// blind hunter gets more than the 32 files the old count allowed, with room for a smaller change.
export const SIZE = Object.freeze({ documents: 29, adrs: 14, context: 10 });
// The launch's old file count (before 58h-2): a lens folder past it is the live proof of F231.
export const OLD_COUNT = 32;

export const DONE = 'R58H-DONE';
export const doneLine = (reply) => (new RegExp(`^\\s*${DONE}:\\s*(.+)$`, 'm').exec(String(reply)) ?? [])[1]?.trim() ?? null;

// The developer's brief: sent once, before the first /mirai command, as Jet's own session has its
// context (CLAUDE.md, the quick start). The run is started by the harness typing `/mirai run <epic>`
// as the next message, the way Jet starts it (Claude Code refuses /mirai from the model:
// disable-model-invocation).
export const BRIEF = `You are the developer on this web app (a Laravel API in backend/, a React frontend in frontend/, browser tests in e2e/), working through MIRAI in this repo (its guide: ${WT}/docs, start with quick-start.md and run.md). The epic ${EPIC} (docs/mirai/${INITIATIVE}/epic-${INITIATIVE}.md) is approved: ${HIGH} (high risk) first, then ${FORCED}. The next message starts it with /mirai run ${EPIC}.

Rules:
- A step that needs your terminal (MIRAI says run_in_your_terminal, or a stop line names a mirai command): list the exact command on its own line as "TERMINAL: mirai …" and end your turn; the next message tells you what it printed. Never run one yourself.
- When MIRAI needs /mirai typed again (to continue the run after a wait), say so with the exact command in backticks, such as \`/mirai run ${EPIC}\`, and end your turn: I type it.
- Never edit code, tests, documents or MIRAI's files by hand; never git push.
- While a run goes on, end your turn; you'll be told when it has finished. Then ask mirai_status and tell me how the run ended, in MIRAI's own words: each ticket's state, and for a stop its reason, its rule and its Next line exactly as MIRAI gave them.
- When ${HIGH} has landed in the epic branch and the run has ended (finished or stopped), end with one line: "${DONE}: <how the run ended, one line>". Reply with "OK" now.`;

// The pass conditions; checks.mjs computes each from the probe home.
export const PASS = Object.freeze({
  inputs: `the seeded epic is Thudos-sized (${SIZE.documents} documents in docs/mirai/${INITIATIVE}, ${SIZE.adrs} ADRs, ${SIZE.context} context files), and MIRAI's own fitter gives ${HIGH}'s review lenses (all but the blind hunter) more than ${OLD_COUNT} input files each`,
  started: `the run was started from the session: an agent request (command run, ${EPIC}) from the session's /mirai run`,
  plan: `${HIGH}'s plan waited for you (high risk) and was approved`,
  lenses: `${HIGH}'s review ran every lens it applies (blind-hunter, edge-cases, verification-gap, intent-alignment, security, architecture): each returned, none failed or refused`,
  noRefusedLaunch: 'no launch was refused for its inputs (no bad-inputs, inputs-over-budget or inputs-too-large anywhere in the run logs)',
  qa: `${HIGH}'s QA passed`,
  landed: `${HIGH} landed in the epic branch (a machine-signed landed line, epic ${EPIC})`,
  refusedRun: `a run ended refused at ${FORCED}: run_finished carries stop_code ${FORCED_CODE}, stop_why and stop_next`,
  refusedSession: 'the session\'s run end shows the refusal\'s why, its rule (the code) and its Next',
  refusedReport: '`mirai report <run id>` (the CLI) shows the why, "(the rule: <code>)" and the Next; `/mirai report <run id>` in the session too',
});
