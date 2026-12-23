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
