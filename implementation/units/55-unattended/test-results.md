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
