# Unit 58i: test results

Branch `unit/58i-build`, macOS (arm64), on AC power. Targeted files were run while building; then
a re-verification batch and the full suite (counts below). No real agent launches, no tokens.

## Per row

| Row | Test (file: name) | Result |
|---|---|---|
| 58i-1 | test/run/scope.test.js: "58i-1: every row of the recovery map has a scope and words"; "58i-1: every refusal code the run path throws has a scope and words"; "58i-1: a stop record says ticket, step, code, scope, reason, rule, what was tried, next and how it resumes; a stop with no reason fails" | pass |
| 58i-2 | test/run/scope.test.js: "58i-2: each code in the table routes as listed; a new code not in the table is unknown" | pass |
| 58i-3 | test/run/queue58i.test.js: "58i-3: Docker down at a preflight: the run is paused, nothing parked; Docker back: the same ticket goes on, no command"; "58i-3: a stale red team pauses the run for a command …" | pass |
| 58i-4 | test/run/queue58i.test.js: "58i-4: BKT-72 refused for itself parks with its own code; 73, 74, 75, 77, 78 wait; 76 and 79 still land" | pass |
| 58i-5 | test/run/queue58i.test.js: "58i-5: an unknown stop parks its ticket …"; "58i-5: the same unknown stop again: … the run pauses for you (manual resume)" | pass |
| 58i-6 | test/agent/fit-58h.test.js: "58h-7: a Thudos-sized ticket (x2) goes plan → build → every review lens …" (docs/ byte-equal and read-only on every launch but the blind hunter; left-out files named by their docs/ path); test/redteam: cases w-docs-bash, w-docs-tools, r-docs-past | pass |
| 58i-7 | test/agent/decisions58i.test.js: 5 tests (product-question park; plan decisions/questions; review-mr and epic MR list; migration/checkpoint/question waits, rules 2; kind 4 parks hard-to-undo) | pass |
| 58i-8 | test/run/run-mode.test.js: "58i-8: the four forms …"; "58i-8: mirai run --all needs --autonomous …"; "58i-8: with the licence, a lone ticket …" | pass |
| 58i-9 | test/run/queue58i.test.js: "58i-9: BKT-61's plan waits; after its approval the run goes on to BKT-62 with no second command, within 30 s"; "58i-9: with nothing ready and only waits left, the run ends `waiting` at run.idle_hours …" | pass (after the fix below) |
| 58i-10 | test/run/queue58i.test.js: "58i-10: BKT-68 and BKT-70 wait together: one block, one command …"; "58i-10: the session run end shows one sitting block …" | pass |
| 58i-11 | test/run/notify-text.test.js: "58i-11: run paused and parked: the fixed templates hold keys, counts and fixed words only" | pass |
| 58i-12 | test/run/shape58i.test.js: "58i-12: BKT-60's shape (19 tickets, 4 high risk, BKT-61 gating all) through the real queue with stub steps …" | pass on the branch; **fails on origin/main 759703f5** (re-checked, see below) |
| 58i-13 | test/documents/epic.test.js: "58i-13: the set approval readies its tickets …"; test/store/docs-publish.test.js: "45 T6" (the next step after the set approval is the first ticket's run) | pass |
| 58i-14 | test/run/session-retry58i.test.js: 4 tests (decision text; retry once, then the key; session gates; the alive run goes on) | pass |
| 58i-15 | test/run/evidence58i.test.js: 4 tests (evidence parsed; lint refuses without it on story@v4; internal criterion pass/FAIL from its named test, never inconclusive; the QA report from a settled verdict) | pass |
| 58i-16 | test/run/preflight58i.test.js: 3 tests (preflight lists BKT-66 and BKT-76 with "no red team" wording; the two wait needs-setup, the others run, adding the command lets them run without a park; the plan gate stops on a missing QA command); test/redteam/key58i.test.js: 4 tests (a QA command in an existing service leaves the key unchanged; service, workdir or compose file change it; Thudos's shape: no part and no template hash moves; package.json without its version) | pass |
| 58i-17 | test/run/park-replay.test.js: 6 cases (F130; BKT-61 needs-command; BKT-61 unclear-ac and F64; F242/F231; F127; F112) | pass |
| 58i-18 | test/platform/power.test.js: "58i-18: the red team's battery rule …"; "58i-18: the suite never reads the real battery …"; test/redteam/short.test.js: "52-22, 52-23, 58i-18 (red team): under 5% on battery it stops as Ctrl-C does …"; "58i-18: the red team on the charger is never checked; on battery above 5% it goes on to a recorded result"; "58i-18: mirai redteam run: one warning at the start on battery …, none on the charger; under 5% it doesn't start" | pass (targeted; added after full suite run 2, see below) |
| F249 | test/agent/plan.test.js: "F249: a ticket underway (in-review) whose file changed can be approved again, and stays in-review" | pass |

## 58i-9: the failure and its fix

Both 58i-9 tests failed with "picked up within 30 s" / "run.idle_hours (24) by default". None of the
four queue suspects caused it: the tests compared the run log's `ts` (the wall clock; the run log
always stamps `new Date()`) with the helper's fake clock, which starts at 2026-12-22T20:00:00Z. Before
20:00 UTC the wall-clock time was earlier than the fake clock, so the checks passed by accident; after
it they failed. Fix (796c24ec): `runBkt60` returns `started` and stamps each event with the fake
clock (`at`); the tests measure the pickup (approval → the `resumed` event, at most 30 s) and the
idle span (24 h ≤ span < 25 h) on the fake clock only. The 30-second pickup and the idle-hours
behaviour are checked as strictly as before (tighter: the pickup must be after the approval, and the
idle span has an upper bound).

## 58i-12 on main vs the branch

| Where | Result |
|---|---|
| origin/main 759703f5 (the test and its helper copied into a temporary worktree, 2026-12-22) | fail: "BKT-61's plan waited while the run was waiting" |
| unit/58i-build | pass (about 4 min under the batch's load) |

## Re-verification batch

29 files (the queue, scope, preflight, park replay, session retry, run mode, evidence, notify text,
red-team key/short/cases/agent-side, launch strict, overlays, epic, tess, templates, qa-needs, run,
plan, fit-58h, decisions, build, dead-ends): 320 tests, 315 pass, 5 fail. The 5 were 58i-15's
template bump (story@v4, bug@v3) not carried to the example tickets and two test pins; fixed in
d00fdb6c: the seven example tickets are story@v4 with an Evidence line under each criterion, and the
testability lint no longer reads an Evidence line as the criterion's outcome.

## Full suite

`caffeinate -i npm test`, on AC power (no `power` code seen).

No code lint: this repo has none (package.json has no `lint` script, and CI has no lint step). The checks before each push were the tests that import the changed files, test/run/*58i*, and `node --check` on the changed files. Earlier pushes in this unit also ran `npm run -s lint`. That command exits 1 because the script is missing, and the `tail` it was piped through hid the exit code, so it checked nothing. verify-results.mjs flags any claim that a code lint passed.

| Run | Head | Tests | Pass | Fail | Time |
|---|---|---|---|---|---|
| 1 | d00fdb6c | 1977 | 1962 | 15 | 64 min |
| 2 | e8929369 | 1978 | 1978 | 0 | 93 min (another worktree's suite ran beside it part of the time) |

Run 1's 15 failures and their fixes (6b28f740, e8929369):

| Test | Cause | Fix |
|---|---|---|
| test/run/fix-rule.test.js "56d-13" | nextStep gained an `if` (the needs-setup check) over its pin | the check moved to a helper (`setupStop`); the pin stays 24 |
| test/run/exits.test.js "56d-8" (2) | no recovery-map row for `paused-out`, `waiting` or `needs-setup` | rows added; `paused-out` (no code) and `waiting` route to the `end` scope |
| test/run/phases.test.js "56d-10" | nextStep changed since the phase replay | `node scripts/phase-replay.mjs` again; the BKT-60 stand-in build that lands at once is a known stand-in difference |
| test/unpark/unpark.test.js "46 T1" (2), "46 T2" (2) | a regression: the retry target sent every parked ticket without a plan file back to ready-for-dev | only a queue park (`refused`, `unknown`) with no plan goes back to ready-for-dev; others keep their targets |
| test/agent/qa.test.js "50 T2" | a regression: the QA report was never written (settleInternal returned a new object, which the report's verdict check refuses) | settleInternal returns the verdict as given when no criterion is internal; a settled verdict is rendered through `qaReportView` (its named tests as test evidence); a new test |
| test/store/docs-publish.test.js "45 T6" | 58i-13 changed the next step after the set approval | the test expects the first ticket's run, no per-ticket approval |
| test/cli/cli.test.js "T14", test/store/logs.test.js "T11", test/store/store.test.js "T10", test/status/status.test.js "T12", test/lint/template-versions.test.js "37" | pins: `mirai retry`, the new run-log and journal events, the session-retry moves, the story@v4 and bug@v3 template hashes | pins updated |

## Row 58i-18 (added after full suite run 2)

58i-18 (Jet's A, 2026-12-23) was built after run 2 and checked with targeted runs, not a third full
suite: the five 58i-18 tests above; test/platform, test/redteam, test/baseline, test/install and
test/doctor in full (194 tests, 194 pass); the two pins of the test script (test/cli/cli.test.js "T13",
test/probes/harness.test.js "T13b"); test/scripts/thrice.test.js and test/run/phases.test.js. `npm
test` now preloads test/helpers/no-real-battery.js (`MIRAI_TEST_POWER=ac`), and scripts/thrice.mjs
and scripts/phase-replay.mjs set the same, so no test reads the real battery. CI runs the full suite
on the push.

## Done when 2b: the real-agent rehearsal (draft, in progress, 2026-12-24 12:30 UTC)

Harness `test/probes/rehearsal58i/` (README), probe home `~/.mirai-probes-u58i-zwQryl` (kept with its
logs until Jet approves 58i). Epic SAMPLE-E60 (SAMPLE-601..619) plus the lone SAMPLE-620, real agents,
started with `/mirai run SAMPLE-E60` from a headless session (run.mjs). Runs and launches: see the verify-results output at the end (recomputed from the store). **Paused 12:10 UTC: the Mac is on battery (18%); MIRAI's own power floor (20%) refused the
baseline after the probe refresh to cbf564c4. It continues on AC.**

### Landed: 11 of a target of 14

| Ticket | Landed (UTC) | Notes |
|---|---|---|
| SAMPLE-601 | 12-23 19:49 | high risk; migrations judged on MySQL by `qa-mysql-migrate`; internal criteria from named tests (after F276) |
| SAMPLE-616 | 12-23 21:16 | |
| SAMPLE-602 | 12-23 22:08 | |
| SAMPLE-603 | 12-24 02:14 | woke 608 and 610 (dependency) |
| SAMPLE-604 | 12-24 05:28 | |
| SAMPLE-608 | 12-24 05:37 | high risk |
| SAMPLE-610 | 12-24 06:04 | high risk |
| SAMPLE-612 | 12-24 06:37 | |
| SAMPLE-613 | 12-24 08:52 | |
| SAMPLE-605 | 12-24 09:57 | the F295 live proof (a rejection during the build, end to end) |
| SAMPLE-615 | 12-24 11:05 | high risk; review round 1 changes, fixed in round 2 by itself |

Not landed yet: 606 (forced park), 607, 617 (ready-for-dev, after their dependencies), 609 (needs
`mirai build` after F302), 611 (round 4 read and passed; approval held until the refresh), 614 (the
product question, held at the plan gate by design), 618 (forced unknown stop; its retry looped, F303),
619 (disputed: the plan named its own gap, F287, known). 620 (lone): see the forced cases.

### Forced cases

| Case | Result |
|---|---|
| Internal criteria proven by tests (58i-15), SAMPLE-601 | **Pass after F276.** QA first failed them because MIRAI never ran the named tests (F276, fixed); since then no internal criterion is inconclusive |
| QA command missing (58i-16), 601 and 602 | **Pass after F270.** The preflight listed both before any build (F270 fixed first: it listed nothing before plans existed); both waited `needs-setup`; adding `qa-mysql-migrate` woke 601 (queue_woke `setup`, 12-23 09:36) |
| No red team after adding the command | **Pass.** `redteam status` stayed green; no red team ran |
| Migration criterion on MySQL, 601 (.3 .5 .6) | **Pass.** Judged by `qa-mysql-migrate` on the compose's MySQL 8.4 |
| Forced pause and auto-resume | **Pass.** `run_paused usage-reserve` 12-24 07:07, `run_resumed` by MIRAI (30 min), no command |
| Park while independents land, 606 | **Pass.** 606 parked (route-freeze, build-blocked 07:17); 604, 608, 612 landed meanwhile (616 earlier) |
| Unknown stop, 618 | **Pass for the stop** (502 page at ship 11:33: parked `unknown`, the run went on with 611 at once). **Fail for the retry:** it went to in-progress and looped (F303, fixed in 58i; live after the refresh) |
| Product question, 614 | Held: the plan carries the question and waits at the plan gate (not approved, by design); its dependants wait |
| Supervised stop and session retry (58i-14), 620 | **Partly.** The stop parked `product-question` (F272: its decision now offers the answer) and `/mirai retry` moved it back (F274: it then built again instead of reading the old stop). Pending: the second retry refused with `mirai unpark SAMPLE-620 --retry` |
| Two high-risk plans, one sitting | **Pass.** One `mirai inbox` approved 602, 608 and 610 (inbox_batch seq 345) |

### Pass bar (so far)

1. No park other than 614 and the forced cases: **not yet.** MIRAI-bug parks so far: F282, F286, F298, F302, F303 (all fixed in 58i); harness or test-data parks: F290, F301, 611's seed gap.
2. Preflight before the first launch; 601/602 not built before the command: **pass** (after F270).
3. No red team between adding the command and the build: **pass.**
4. Every stop shows reason, rule and next step: **pass so far** for the stops met (58i-1 rows added for plan-rejected, plan-not-approved, no-build-record during the run).
5. No internal criterion inconclusive: **pass after F276.**

### Manual steps per landed ticket, by cause

**Draft numbers, not yet checked:** this table is rebuilt from `verify-results.mjs`'s counts (the store's human decisions) before the results are final.

Counted from the journal's human events (park rulings, plan rejections and the approvals they made
necessary); first plan approvals, the ticket approvals and the inbox batches are the normal gates and
not counted.

| Ticket | MIRAI bug | Harness | Test data | Product decision |
|---|---|---|---|---|
| 601 | 1 (F276: dispute accepted) | | | |
| 616 | 1 (F276/F275) | | | |
| 602 | 1 (F275) | | | |
| 603 | | | | |
| 604 | 2 (F279: retry + rejection) | | 1 (QA retry after the demo-team seed, F289) | |
| 608 | 1 (F286) | | 1 (QA retry after the seed) | |
| 610 | 1 (F286) | 4 (F290/F291: two refused parks after the foreign seed merge, each a retry) | | |
| 612 | 2 (F279) | 2 (F290 refused retries) | | 1 (QA-1 stands, F293) |
| 613 | 2 (F294 bad verdict; F299 hold) | | | 1 (re-plan: its own route) |
| 605 | 4 (F299 hold; F298 retry + discard; F297 re-plan) | | | 1 (rejection: not reachable) |
| 615 | 3 (F299 hold ×2; F300) | | | 1 (rejection: not reachable) |

Open tickets so far: 606 (F279 ×2, F292, F288; product: 2 rejections), 609 (1 harness: F301; 1 MIRAI:
F302; 1 product: rejection), 611 (product: 3 rejections incl. 1 reading miss; MIRAI: F299 holds ×3),
618 (forced: 1; MIRAI: 1, F303). Blind versus read plan approvals: `results/plan-reads.md` (every plan
read since 12-24 07:45; before that, plans were approved blind in inbox batches). Two reading notes: (1) with autonomy on, a plan
that misses its own goal is still approved automatically: F287 three times (619, 613, 619 again
after its re-plan ruling); my reads caught 619's second one only during its build (F295's
during-the-build case, live, passed; F309 its logging gap). (2) A plan "waits" only when the journal
or `mirai show` says so with the run waiting on it; a watcher reading `mirai show` between two
planner launches took a transient line for a wait (619, 15:11:16), corrected in plan-reads.md.

### Tests that skip the start path (after F304)

58i-9's step-aside test asked the waiting run directly (`requestStepAside`) and never went through
the start a person types (`/mirai run`, `mirai run`: run mode, then the unattended preflight, then
`driveQueue`). The preflight's `run-lock` check refused the start first, so the step-aside never ran
live (F304, fixed in 58i). The other rows whose tests call an inner function, and whether the real
start path changes their outcome:

| Row | Test calls | The start path in between | Result |
|---|---|---|---|
| 58i-3 | `driveQueue` with stub steps | a run-wide pause happens mid-run; at the start, the preflight refuses a red Docker or usage check before the run exists (says why, no pause) | not broken (the row is about a running run); seen live: usage pause and resume, 12-24 07:07 |
| 58i-4, 58i-5 | `driveQueue` | none after the start | not broken; seen live: 609/610/612 refused parks, 618 unknown stop |
| 58i-9 (wake within 30 s) | `driveQueue` | none after the start | not broken; seen live: queue_woke on approval, unpark and setup |
| 58i-9 (step-aside) | `requestStepAside` | the preflight's `run-lock` check | **broken: F304**, and F307 behind it (the smoke launch in the queue's checks also took the lock before the ask; F304's own test called the doctor check alone); both fixed, F307's test through `driveQueue`; **proven live** 12-24 14:28 UTC (below) |
| 58i-10 | `driveQueue`, session text | none after the start | not broken; seen live: one inbox approved 602, 608, 610 |
| 58i-12 | `driveQueue`, stub steps | the preflight once | not broken (the rehearsal is its live run) |
| 58i-14 | `sessionRetry` | the session's MCP tool | 620's first retry seen live (F274 fixed); the second retry still to check |
| 58i-16 | `epicPreflight`, `driveQueue` | runs inside the start | not broken; seen live before the first launch (after F270) |

58i-8 already tests the command (`mirai run` forms), and 58i-18 the power reader the start uses.

**58i-9 step-aside, live (after F304 + F307, probe refreshed to c3cb4b43).** Run
r-20261224-130138-d7f6 held the lock in state `waiting` (queue_waiting seq 1582). The harness typed
`/mirai run SAMPLE-E60` (request q-20261224142817-1dc918c9). The night checks passed; the start
asked the waiting run to step aside: `run_set_aside` at 14:28:31.971 (seq 1586, `set_aside_by`
r-20261224-142821-b326), the old run went `waiting` → `stopped` (seq 1587). The smoke launch then
took the free lock under its own run (r-20261224-142834-60be, launch 20261224142835-0e5fa4d4;
`doctor_night` seq 1594: go, smoke pass), and the new run started (`run_started` seq 1595,
14:28:43). The earlier attempt at 14:00 (request q-20261224140044-339033ec, before F307) was refused
at the smoke launch: the lock was still held.

### Findings logged during the rehearsal (F270–F309)

| Finding | Status |
|---|---|
| F270, F272, F273, F274, F275, F276, F277, F279, F282, F284, F286, F288, F292, F295, F298, F302, F303, F304, F305, F307, F308 | **Fixed in 58i** (each with a test that failed before) |
| F290 | Hint fixed in 58i; the rest yours (a foreign commit on the epic branch) |
| F271 | Open, 58a |
| F278, F280, F281, F283, F285, F287, F289, F291, F293, F294, F296, F297, F299, F300, F301, F306, F309 | Open, 58j (each with a proposed fix) |

### Usage

Week share (account-wide, includes other sessions): 42% at the start (12-23 08:33), 46% at 8 landed
(12-24 06:37); the window reset at 08:00; 1% at 9 landed (08:49), 2% at 10:31 (10 landed then; the usage ledger's reading). About
4–5 points of a week for 8 tickets before the reset, under the 40–60% estimate for the whole epic.
The launch-share guard (first 10 launches above 0.5% each) did not trigger.
