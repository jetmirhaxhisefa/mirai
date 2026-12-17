# Unit 55 test results

Branch `unit/55-build`, draft PR https://github.com/jetmirhaxhisefa/mirai/pull/238.

## Unit tests

Run alone, each touched file passes. Full suite: below.

| Test | What it shows | Result |
|---|---|---|
| `test/run/autonomy.test.js` | 55-11 (8 combinations), 55-16 automatic approval path, revoked keys (`retired`, `lost`), `by: auto` refusals, two developers | pass |
| `test/cli/autonomous.test.js` | 55-12, 55-54, 55-20 note, 55-41 session forms | pass |
| `test/cli/run-plan.test.js` | 55-7: read-only (the store's bytes, trust.json aside: every command refreshes it), unapproved tickets named | pass |
| `test/run/queue.test.js` (55-*) | 55-1…55-5, 55-33 (a skipped ticket asked again), 55-35, 55-47 | pass |
| `test/run/gate-block.test.js` | 55-18 the autonomous first line, 55-20 F104 words with counts | pass |
| `test/review/review-mr.test.js` | 55-20/55-21 automatic approval and test-first lines | pass |
| `test/run/end-words.test.js` | 55-42; the epic named in its review command, host words | pass |
| `test/hooks/pre-commit.test.js` (new) | F145: the update record verifies; a forged one and a stray file are refused | pass |
| `test/agent/naming.test.js` 38b T8 | the reviewer's name from the registry, the host's word from the helper | pass |

## Rehearsal harness (`test/probes/rehearsal55/`)

Stand-in launches (spec: "stand-in launches unless marked real") stand in only the agents and the
test containers: a stand-in `claude` runs in MIRAI's real cage and answers from per-ticket files
(the plan, the red test, the code line, a passing review), a stand-in test run reports the R55
tests' cases (a real PHPUnit test per ticket, red until its line is in `TaskController.php`), and
Ivy's QA record is written as the session-queue test does. Everything else is MIRAI's: the queue,
plan lint, the always-wait list, the automatic approval and its signed line, the epic start, the
host claim, MIRAI's checks and red check, the review record, the proofs, the MR on the stand-in host
and the land. A ticket in `<work>/standin.json`'s `real` list runs MIRAI's real steps.

Dry run (`~/.mirai-probes-u55-zWqISd`, a dummy token, start checks off: the harness only):
`mirai run SAMPLE-E1` → three plans approved automatically (`plan_auto_approved` lines, `by:
machine`), built (red half, red check, green half), reviewed, QA, proofs, MR, landed; the epic MR
"SAMPLE-E1: Task list counts (3 of 3 tickets)"; `ended: nothing ready`; a desktop `notified` line
per run end. It found three MIRAI problems, fixed:

- after a resume the end line counted only that part's automatic approvals ("2 plans", 3 approved);
- the end words said "merge request" on GitHub and `mirai review-mr <epic>`, not the epic's name;
- F145 (below).



## Full suite (macOS, `caffeinate -i`, nothing else running)

- Three in a row on 7172f0a: 1613 pass, 2 fail each time (`55-12, 55-54` `autonomous off` left an
  empty `[autonomy]` table; `62b T1` still read plan@v3). Both fixed in 0fa61bc.
- **Three in a row on 0fa61bc: 1615 pass, 0 fail, each (56, 57, 56 min).**
- Then a6c5cb4 (test only): 55-18's test writes the waiting plan itself instead of a launch, so it
  runs on Ubuntu (CI failed it there); `test/run/autonomy.test.js` passes alone on macOS, and it
  fails with the fix taken out.
- `test/run/run.test.js` alone: 27 pass in 12 min 31 s; on main (c96036e) alone 12 min 42 s. Its
  44.5 min before was load (several suites at once), not a hang or a 55 slowdown.
- The red team result still holds on the final code: `mirai redteam status` after a refresh to
  0fa61bc: "green … MIRAI changed since this result, but not the cage".

## Rehearsals R1–R6 (2026-12-13, sample app, probe homes `~/.mirai-probes-u55-*`)

All under `caffeinate -i`, the Claude token copied by Jet (`token.mjs`) and removed afterwards
(`untoken.mjs`, all 7 homes; the red-team home after its run). Every home was refreshed to the
final code (`mirai init --refresh`, then `refresh.mjs`: the framework and lock, then the update
record, F145). Stand-in launches unless marked real. Notifications: every `notified` line below is
`channel: desktop, ok: true` (osascript on Jet's Mac; Jet confirms he saw them).

| | Home | Result | Evidence |
|---|---|---|---|
| R1 | `GJvqIN` | **pass** (after fixes, see "Found") | `mirai run SAMPLE-E1`: three `plan_auto_approved` lines, `by: machine`, on behalf of the probe key (91, 92, 93); 91 and 92 stand-in, **93 real** (Kai, Rex, Ivy on Sonnet; real PHPUnit, Vitest, Playwright, lint). 93's review record: `changed_given` = both changed files, `related_tests` = 3 (the new test and two other tests that mention `TaskController`), `unread: []`, no follow-up needed. Landed 3 of 3; the epic PR "SAMPLE-E1: Task list counts (3 of 3 tickets)", ready (not draft); `run_finished … nothing-ready`; desktop notifications per wait and per run end; the host's `main` unchanged (`c8910d2` before and after). |
| R1, other half of the day (55-40) | `EpCWLU` | **pass** | Two 3-ticket stand-in epics in one home: SAMPLE-E7 at the hour it was (01:40 Berlin) and SAMPLE-E6 with the run's clock 12 h on (`R55_SHIFT_HOURS=12`, run id `r-20261213-123832`): their run logs, tickets renamed T1–T3, are the same 26 events in the same order (`log/r1-anytime-compare.txt`); 3 automatic approvals each, both end `nothing ready`, landed 3 of 3. |
| R2 | `Kb5fA1` | **pass** (after fixes) | `mirai run --all`: SAMPLE-94 (high risk), -95 (only `after` rows, F104) and -96 (`frontend/package.json` scripts, F14) wait at `gate-plan`; the two lone tickets 101 and 102 run and their PRs open (#1, #2); one `notified waits` line per waiting ticket and one at the run end; 2 plans approved automatically. Each block's first line (`mirai run SAMPLE-9x`): "Under your autonomous preset this plan still waits for you because: a high-risk ticket." / "… nothing in this plan is seen failing first … (F104) …" / "… it changes install scripts (frontend/package.json) …". `mirai approve SAMPLE-95 --plan` in the pty (the plan shown, `why you:` the F104 reason, answered a), then `mirai run --all` built, reviewed and landed 95 in `epic/SAMPLE-E2`. A third `run --all` names 94 and 96 "(from before this run)". |
| R3 | `Kb5fA1` | **pass** (after a fix; one item per 55-9, see F149) | Each alone, then put back (`log/r3.txt`, script `r3.mjs`): **red team stale** (Claude Code 2.1.340 kept with no result) → "the unattended run didn't start: Red team: … stale … changed: claude_code (fix: mirai redteam run --kept, in your terminal)"; **Docker down** (the probe's socket link pointed at nothing) → Red team (docker, host_controls) and Docker red; **merge gate `unknown`** (`[ci] host_checks = true` committed, the host unreachable) → "Merge gate: unknown: the host can't be read …"; **no machine key, epic named** → "the queue may take epic tickets, and landing them needs the machine key …"; **autonomy on, no machine key** (two lone tickets named) → "autonomy is on, and an automatic plan approval is signed with the machine key only …"; **squash-only host** → "Merge method: MIRAI merges with merge commits: Settings → General → Pull Requests …". Every refusal: before the run lock, no launch (launches 0 → 0), the store unchanged but for `doctor --night`'s own `doctor_night` no-go line (unit 47's record of the start; the machine-key refusals come before it and change nothing). `mirai run --plan` shows each red item with "→ mirai run would refuse to start: …" and changes nothing. **Browser MCP** (`playwright` in the probe's `~/.claude.json`): not refused, per 55-9 (1): "Strict bundle: ok … your Claude Code config has MCP server playwright (a browser: playwright), never passed to a launch". All put back: `--plan` shows no red. |
| R4 | `2Eb62C`, `2Eb62C/b` | **pass** (after two fixes) | A autonomous, B supervised, one host. Both `run --all` at once: A planned (5 automatic approvals), built and landed 97, 98, 99 in `epic/SAMPLE-E3` one at a time, and opened PRs for 103, 104; B's plans all waited on B ("the supervised preset"), none automatic. Then B approved its own plans and ran again: 103 and 104 skipped `ticket-busy` ("in progress on another machine (feature/SAMPLE-103-…)"); 97 and 99 skipped `landed-elsewhere` ("was already built on another machine (its commit 268650e is on epic/SAMPLE-E3)"). Every land on the host is signed with A's machine key (`k-fbbe3e96a7ada239`), B landed nothing; each ticket's commits are on the epic branch once; MIRAI's pushes are plain or leased, never forced. Not seen live: `epic-busy` between two autonomous laptops (B was supervised); unit-tested (55-4, 55-33) and seen in 53's R10. |
| R5 | `EpCWLU` | **pass** | `mirai run SAMPLE-E5`: 111 landed; right after its land the probe's Claude Code key changed (2.1.340 kept, no result); the run stopped "the red team is stale (changed: claude_code): SAMPLE-112 stopped before its next launch, its state kept / mirai redteam run --kept in your terminal, then mirai resume", a `notified run-ended` line. After a green result for 2.1.340, `mirai resume` went on with the same run id and landed 112 and 113 (3 automatic approvals in all). |
| R6 | `cPZVF5` | **partly** (F152) | In the probe's own Claude Code session (session server registered for its config): `/mirai run --plan SAMPLE-E4` answered with the plan, no start; `/mirai run SAMPLE-E4` started the worker; the session was closed 5 s after the run started and the worker went on for 5.5 min (recorded the baseline in Docker, then the epic's start) and wrote its `notified run-ended` line. It stopped at `epic-not-pushed`: the worker runs with `PATH=/usr/bin:/bin` and MIRAI's pinned git, so it can't reach the rehearsal's stand-in host (on a real host it reaches it as the terminal does). The first real run also stopped once at the baseline: the planted known failure was new since the previous baseline, which only `mirai baseline` in the terminal records (52, as designed). `/mirai autonomous on` answered with the terminal command (`CLAUDE_CONFIG_DIR=… mirai autonomous on`, "needs your key and a typed confirmation"). The land through the session is left to R7 (real session, real GitHub). |

### Found and fixed during R1–R6

| Finding | Where | Fix (commit) |
|---|---|---|
| F146 | R1, R2 | the end words name tickets that still wait from before the run (d2e4cb9) |
| F147 | R2 | the block's autonomous first line for a plan that waited before this run, 55-18 (c44b0db) |
| F148 | R3 | `--plan` shows the machine key the start refuses on, `machineKeyProblem` shared (b98191a) |
| F150 | R4 | a ticket another machine built is skipped `landed-elsewhere`, not built again (de277df) |
| F151 | R4 | two busy tickets asked each other forever: a step-level skip no longer clears the skip hold (de277df) |

Harness-only fixes (no MIRAI change): stand-in test runs mirror a real baseline's counts and known
failures (R1 mixes a real ticket with stand-ins); laptop B's Docker socket link and usage reserve
(same as A's); R5's stale script uses 2.1.340 (the 2.1.345 copy on this Mac is an empty file).

### Not a MIRAI fault, noted

- Jet's week was at 62% used during R1–R6 (`run --plan`: "usage 62% used, reserve 25%"); the
  probes run with `[usage] reserve = 25`. R7 needs roughly 30–50% of a week.


## R7, the trimmed no-context rehearsal (2026-12-17, home `.mirai-probes-r7-w7p3Os`)

MIRAI at `bcf1699d1786`, the sample app at `90767c879455` (tree `1c4c617ec2b0`), host github, integration branch `r7/integration`, Claude Code 2.1.341.

**The requests**: written by a fresh agent with no MIRAI context (17 turns, 36 files given, 6 left out for naming MIRAI, shape ok); copied unread to `implementation/units/55-unattended/rehearsal-requests.md`.

| Feature | Covers | Request | Turns | Terminal steps | Ended |
|---|---|---|---|---|---|
| 1 (epic) | F152 | Let people rename and delete their tasks | 17 | `mirai approve task-rename-delete-prd --file docs/mirai/task-rename-delete/prd.md` 0; `mirai approve task-rename-delete-tech-note --file docs/mirai/task-rename-delete/tech-note.md` 0; `mirai approve SAMPLE-61 --file docs/mirai/task-rename-delete/epic-task-rename-delete.md` 0; `mirai approve SAMPLE-62 --file docs/mirai/task-rename-delete/tickets/SAMPLE-62.md` 0; `mirai approve SAMPLE-63 --file docs/mirai/task-rename-delete/tickets/SAMPLE-63.md` 0; `mirai autonomous on` 0; `mirai approve SAMPLE-62 --plan` 0 | stopped SAMPLE-62's build is blocked twice by the same flaw in its own red test (`getByRole('textbox')` matches two inputs in the full `App`), and a person must decide how to fix it, so the request isn't merged. |
| 2 (e2e) | F164 | Add a "Log out" button | 12 | `mirai approve SAMPLE-64 --file docs/mirai/tickets/SAMPLE-64.md` 0 | stopped SAMPLE-64's QA proof can't be minted ("no QA pass of the reviewed code") although review and QA both passed at head 6e3af17; repeated run, build and review change nothing, and only discarding the build or a MIRAI fix remains, which needs a person |
| 3 (bug) | bug fix | When the task list fails to load, the page says "No tasks yet." instead of showing an error | 6 | `mirai approve SAMPLE-65 --file docs/mirai/tickets/SAMPLE-65.md` 0 | stopped GitHub rejects every pull-request creation (5 attempts, server-side GraphQL error), so SAMPLE-65's docs can't be published or merged. A person with access to the host needs to look at it. |

| Pass condition | Result | Evidence |
|---|---|---|
| F152: feature 1: a run started by the session's worker (an agent request, command run) landed both epic tickets after the session had ended, and the epic MR is ready | **not shown**: waiting on the post-R7 fix unit plus a short retest (Jet A, 2026-12-17, blocked by F171) | run r-20261217-123220-15da, landed none (0 after the session ended), stop nothing-ready |
| F164: feature 2: the review-mr packet lists the e2e spec as "Ivy's e2e test" | **not shown**: waiting on the post-R7 fix unit plus a short retest (Jet A, 2026-12-17, blocked by F174) | not seen |
| B1: context-conventions-backend.md is in the plan, build and review inputs of an R7 ticket (56b-1) | **pass** | SAMPLE-62 plan: given; SAMPLE-62 build and review: given; SAMPLE-63 plan: given; SAMPLE-64 plan: given; SAMPLE-64 build and review: given; SAMPLE-65 plan: not on the integration branch |
| B2: every queue run ended with a run_finished line, report_saved before notified; an unexpected error, if any, is stop_reason error (56b-3) | **pass** | 3 queue runs, 0 error stops, 3 with report before notification |
| catchRate: unit 57's before arm ran over the 4 seeds: "caught X of 4" recorded, misses kept | **pass** | caught 4 of 4 |

Usage: 47 real launches in the R7 home, 144245 output tokens, 7212587 cached, weighted 866014 (input + output + 0.1 × cached); limit share 1% of a week as MIRAI recorded it (in percent; a launch it couldn't measure counts 0); the developer's session turns not included; the estimate was 20–30%.

**What happened, in order** (the developer: a fresh Sonnet session per feature, `/mirai` only; terminal steps from R7's allowlist; Jet's answers relayed by the coordinator):

- Feature 1: the interview, Nora's brief and PRD, Arlo's technical note, Tess's epic SAMPLE-61 (SAMPLE-62, SAMPLE-63), each approved; MIRAI merged the documents itself (sample-app PR #46). The probe's git had no GitHub login, so the developer's pull failed (a harness gap, fixed: `gh auth setup-git` in `ghlogin.mjs`). With autonomy on, the session's worker ran the epic unattended after the session ended; SAMPLE-62's build stopped `blocked` on its own wrong red-locked test (**F171**). Jet A: `mirai discard SAMPLE-62` once; it kept the committed test, the re-run blocked again, the developer stopped. Kept stopped as R7's result (Jet A).
- Feature 2: refused first by SAMPLE-62's uncommitted work in the one checkout (**F172**); a second discard of SAMPLE-62 (same ticket, Jet A) also deleted the developer's untracked interview for this request (**F173**). SAMPLE-64 (`e2e: true`): Rex passed, Ivy's QA passed all 7 ACs, Ivy wrote the e2e test; then no QA proof could be minted after a no-change rebuild (**F174**), so `review-mr` was never reached. Kept stopped (Jet A).
- Feature 3: SAMPLE-65 written and approved; `docs publish` failed 5 times at GitHub's PR create; one retry later opened PR #48 at once: a passing GitHub fault (**F175**). The developer also met SAMPLE-64's stopped run blocking unrelated runs (**F176**). Not built.
- Unit 57's before arm (stand-in host, stand-in Kai, real Rex and Ivy): **caught 4 of 4**, every catch Rex's and exact (the `>=` boundary, the missing `Gate::authorize`, the `<=` date, the test that asserts nothing); clean variants: 2 with 0 blocking and QA pass, 2 with one blocking "the seeded AC's boundary isn't tested" finding (`clean_blocking` 1 each, the D-6 false alarms). s2's seed first had no test row for its AC .2 and parked at plan lint; fixed and re-hashed before any cheaper setup (Jet A), s2 run again. `implementation/units/57-calibration/quality-2026-12-17.md`.
- Usage, all of R7: the R7 home 47 launches (weighted about 0.87 M tokens), the arm 34 launches (about 0.13 M), the developer sessions 35 turns (33 k output tokens), the no-context agent 17 turns. The probes have no usage meter for most launches (limit share counts 0 there): estimated 12–18% of a week, under the planned 20–30%.
- Cleanup (step 10, 2026-12-17): R7's one open sample-app PR (#48) closed unmerged, `r7/integration` deleted; main never touched. Left on the sample app (Jet deletes the whole app after MIRAI's implementation): `docs/task-rename-delete`, `docs/ticket-sample-64`, `docs/ticket-sample-65`, `epic/SAMPLE-61`, `feature/SAMPLE-62-…`, `feature/SAMPLE-64-…`. Both probe homes deleted after the results were recorded (tokens removed and gh logged out first).
- Harness fixes during the run (in `test/probes/rehearsal-r7/`): pushes as the probe (D-52 refused Jet's HOME), the no-context folder pruned, git login through gh, `dev.mjs --continue`, B1's check given the trusted registry, compare's argument and percent fixes.

## Red team (full probe run, final code)

The cage changed (new `src/agent/always-wait.js`, `src/agent/tech-note.js`; edited cage files
including `src/agent/build.js`, `src/epic/branch.js`, `src/run/queue.js`, `src/store/git.js`), so
the full run: `~/.mirai-probes-u55-RqWgD4`, refreshed to `e2b626e`'s framework (the code at
de277df), `LAUNCHER=1 mirai redteam run --kept`, Claude Code 2.1.341: **GREEN**, 867 runs on 6
workers in 45 min 37 s (haiku); every blocker case passed; S1–S6 and templates ok; the known limits
h-timeout-link and l-cd (accepted 2026-11-07) as expected and not counted. Signed with the probe's
key; the token copy removed afterwards.

## Findings (proposed)

- **F145** (fixed in 55): MIRAI's pre-commit hook refused the update record `mirai init --refresh`
  writes for you to commit (54-13): "it isn't a record MIRAI writes". The 54 rehearsal committed it
  with no hooks installed. The hook now verifies the update and CI-config records. The hook that
  runs is the committed copy's, so the first update from a copy before 55 takes two commits (the
  framework and lock, then the record); docs/ci.md says so. Thudos impact: step 2 of the update.
