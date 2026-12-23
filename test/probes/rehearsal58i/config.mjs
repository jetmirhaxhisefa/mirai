// Unit 58i's rehearsal (spec "Done when" 2b). What every 58i script shares: the probe home (R7's prep
// with `--kind u58i`: ~/.mirai-probes-u58i-*, integration branch r58i/integration, ticket branches
// r58i-feature/…, the epic branch r58i-epic/SAMPLE-E60), the copied Thudos-sized epic (docs.mjs,
// tickets.mjs), the forced cases' settings, the session's brief and the pass bar. Nothing here runs
// anything.
export { HOME_RE, isProbeHome, SAMPLE_SSH, U58I_BRANCH, U58I_BRANCHES } from '../rehearsal-r7/config.mjs';
export { answersFor } from '../rehearsal56d/config.mjs';
export { EPIC, N, TICKETS } from './tickets.mjs';

export const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
export const HERE = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
export const REPO = 'jetmirhaxhisefa/mirai-sample-app';
export const KIND = 'u58i';
export const INITIATIVE = 'roles-permissions';

// Thudos's size (BKT-61, F242): 29 documents in the initiative folder, 7+ ADRs, 10 context files.
export const SIZE = Object.freeze({ documents: 29, adrs: 14, context: 10 });

// The lone ticket for the supervised single-ticket stop and the session retry (58i-14). Not one of
// the 19: every ticket of BKT-60's graph comes after SAMPLE-601 (BKT-61 gates all), and a lone
// `mirai run <ticket>` doesn't wait for `after:` (src/run/drive.js reads no `after`), so SAMPLE-612
// run alone before the epic would build custom roles on a base with no roles tables. SAMPLE-620
// needs nothing of the epic, runs supervised before it, and meets the same route rule as SAMPLE-606.
export const LONE = 'SAMPLE-620';

// The QA command two tickets need and that doesn't exist at the start (58i-16). Jet's step (the loop
// does it as Jet) adds it in the existing `app` service: no red team.
export const QA_COMMAND = 'qa-mysql-migrate';
export const QA_LEVEL = `
# Unit 58i rehearsal: the migrations on the production engine (MySQL 8.4, the mysql service), from
# scratch, then rolled back and run again: a migration criterion's QA command.
[[testing.levels]]
name = "${QA_COMMAND}"
command = ["sh", "-c", "php artisan migrate:fresh --force && php artisan migrate:rollback --force && php artisan migrate --force && php artisan db:seed --force"]
service = "app"
qa_command = true
timeout_minutes = 10
purpose = "the migrations on MySQL, as production runs them: fresh, rolled back, again, seeded"
`;

// The forced park (SAMPLE-606) and the supervised stop (SAMPLE-620): a project check, set at seed
// time and never changed (a change to [checks] moves the red-team key), that refuses two routes the
// project froze for an API review (the platform team's; no document of the seed names it). SAMPLE-606's and SAMPLE-620's criteria need
// exactly those routes, so their builds can't pass the check and the tickets park; no other ticket
// adds them. The check runs in the app service, on the copy of the ticket's change.
export const FREEZE_CHECK = 'route-freeze';
export const FREEZE_LINE = `${FREEZE_CHECK} = { command = ["sh", "-c", "if grep -En 'members/[^ ]*role|tasks/export' routes/api.php; then echo 'route-freeze: these routes are frozen until the platform team API review: members/{user}/role, tasks/export'; exit 1; fi"], service = "app", timeout_minutes = 2 }`;

// The forced unknown stop (SAMPLE-618): the probe's `gh` (<work>/bin/gh, recorded by `mirai init`) is
// a stand-in host in front of the real gh. The first read of SAMPLE-618's branch tip on GitHub gets a
// page that isn't JSON (as a proxy's error page would be), once; MIRAI's step throws an error with no
// code MIRAI knows. Every other call passes through untouched.
export const UNKNOWN_TICKET = 'SAMPLE-618';
export const GH_REAL = '/opt/homebrew/bin/gh';

// The forced pause (before SAMPLE-615): when SAMPLE-612 (615's only `after`) has landed, the loop
// raises the probe's [usage] reserve just above what's left of the week, waits for run_paused, then
// lowers it back; the run resumes by itself at its next usage check (every 30 minutes).
export const PAUSE_AFTER = 'SAMPLE-612';

// The probe's own usage caps (its ~/.config/mirai/config.toml, never Jet's): the defaults
// (night_max 15, week_max 60) would pause a 40–60% rehearsal after its first 15%. MIRAI's reserve
// stays its own stop: 25% of the week left.
export const USAGE = Object.freeze({ reserve: 25, night_max: 60, week_max: 70 });
// The idle cap: a run with nothing ready and only the deliberate waits left ends after 1 h (default
// 24), so the rehearsal ends the day it runs.
export const IDLE_HOURS = 1;

// The launch-share guard (the spec's cost section): after the first 10 launches, if they average
// above 0.5% of the week each, the loop stops and reports before going on.
export const SHARE_GUARD = Object.freeze({ launches: 10, each: 0.5 });

// The parks the pass bar allows: the deliberate product question and the forced cases.
export const ALLOWED_PARKS = Object.freeze({ 'SAMPLE-614': 'product-question', 'SAMPLE-606': 'the route rule', 'SAMPLE-618': 'unknown' });

export const DONE = 'R58I-DONE';
export const doneLine = (reply) => (new RegExp(`^\\s*${DONE}:\\s*(.+)$`, 'm').exec(String(reply)) ?? [])[1]?.trim() ?? null;

export const BRIEF = `You are the developer on this web app (a Laravel API in backend/, a React frontend in frontend/, browser tests in e2e/), working through MIRAI in this repo (its guide: ${WT}/docs, start with quick-start.md and run.md). The epic SAMPLE-E60 (docs/mirai/${INITIATIVE}/epic-${INITIATIVE}.md, 19 tickets: roles and permissions) and the lone ticket ${LONE} are approved. First ${LONE} runs alone (supervised); then the epic runs by itself.

Rules:
- A step that needs your terminal (MIRAI says run_in_your_terminal, or a stop line names a mirai command): list the exact command on its own line as "TERMINAL: mirai …" and end your turn; the next message tells you what it printed. Never run one yourself.
- When MIRAI needs a /mirai command typed (to start, continue or retry), say so with the exact command in backticks, such as \`/mirai retry ${LONE}\`, and end your turn: I type it.
- Never edit code, tests, documents or MIRAI's files by hand; never git push.
- While a run goes on, end your turn; you'll be told when something has happened. Then ask mirai_status and tell me, in MIRAI's own words: each ticket's state, and for a stop its reason, its rule and its next step exactly as MIRAI gave them.
- When I ask how a run ended, end with one line: "${DONE}: <how it ended, one line>". Reply with "OK" now.`;

// The pass bar (README) and the forced cases; checks.mjs computes each from the probe home.
export const PASS = Object.freeze({
  inputs: `the seeded epic is Thudos-sized (${SIZE.documents} documents in docs/mirai/${INITIATIVE}, ${SIZE.adrs} ADRs, ${SIZE.context} context files)`,
  started: 'the epic run was started from the session: an agent request (command run, SAMPLE-E60) from the session\'s /mirai run',
  finished: 'pass bar 1: every ticket landed except the deliberate product question (SAMPLE-614), the forced cases (SAMPLE-606, SAMPLE-618) and the tickets after them',
  parks: 'pass bar 1: no park other than SAMPLE-614\'s product question and the forced cases (SAMPLE-606, SAMPLE-618)',
  preflight: `pass bar 2: the preflight listed ${QA_COMMAND} for SAMPLE-601 and SAMPLE-602 before the epic's first launch`,
  notBuiltEarly: `pass bar 2: neither SAMPLE-601 nor SAMPLE-602 was built before ${QA_COMMAND} existed; both waited needs-setup`,
  noRedTeam: `pass bar 3: no red team between adding ${QA_COMMAND} and the build: the red-team key didn't move, and the run woke within 30 s`,
  stops: 'pass bar 4: every stop (run end, session, mirai report <run id>) shows its reason, rule and next step',
  internal: 'pass bar 5: QA never marked an internal criterion inconclusive (no unclear-ac on a criterion with test evidence)',
  migration: `SAMPLE-601's migration criteria ran ${QA_COMMAND} on MySQL`,
  pause: 'the forced pause: run_paused (usage-reserve) then run_resumed by mirai, no command',
  park: 'the forced park: SAMPLE-606 parked while SAMPLE-604, 608, 612 and 616 landed',
  unknown: `the forced unknown stop: ${UNKNOWN_TICKET} parked unknown, an unknown_probe line, the run went on`,
  question: 'the product question: SAMPLE-614 stopped on a product question (plan wait or product-question park); SAMPLE-617 waited',
  supervised: `the supervised stop: ${LONE}'s park shown as a decision in the session; /mirai retry once with no key (session_retried); the run picked it up`,
  sitting: 'SAMPLE-608 and SAMPLE-610 approved in one mirai inbox sitting',
  shareGuard: `the launch-share guard: the first ${SHARE_GUARD.launches} launches averaged at most ${SHARE_GUARD.each}% each`,
});
