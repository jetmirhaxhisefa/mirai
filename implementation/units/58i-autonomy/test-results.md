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

No code lint: this repo has none (package.json has no `lint` script, and CI has no lint step). The checks before each push were the tests that import the changed files, test/run/*58i*, and `node --check` on the changed files. Earlier pushes in this unit also ran `npm run -s lint`. That command exits 1 because the script is missing, and the `tail` it was piped through hid the exit code, so it checked nothing. verify-results.mjs flags any such claim of a code lint.

| Run | Head | Tests | Pass | Fail | Time |
|---|---|---|---|---|---|
| 1 | d00fdb6c | 1977 | 1962 | 15 | 64 min |
| 2 | e8929369 | 1978 | 1978 | 0 | 93 min (another worktree's suite ran beside it part of the time) |
| 3 | 286a5da9 | 2044 | 2040 | 0 | 53 min (18:21:27–19:14:34 UTC, alone, on AC; 4 cancelled, below) |

Run 3 (after the rehearsal, with F307, F308, F310 and F311): no test failed. Four were cancelled at
the 120 s per-test timeout, all in test/run/queue58i.test.js: 58i-4 (123 s), 58i-5 (207 s), 58i-9
(139 s) and 58i-10 (132 s). The file run alone right after (20:14 local, load
averages 3.65 / 7.32 / 10.28 at its start, falling from the suite): 20 of 20 pass, those four in
40.1 s (58i-4), 53.3 s (58i-5), 41.4 s (58i-9) and 40.2 s (58i-10), a third to under half of the
limit. So they're slow but not close to the limit alone. They belong on the list for 58j's step 6
(repeat fewer tests), not under a higher limit. These four driveQueue tests are slow enough that a full parallel suite pushes them past the
timeout. The same two (58i-4, 58i-5) timed out earlier under load and passed alone. The coordinator's
CI commits on top, c00a0d5a (the repeat job compares with the PR's own base and gets 60 minutes) and
e7c4437e (its test's expected list sorted), touch only .github/workflows/ci.yml, scripts/thrice.mjs
and test/scripts/thrice.test.js. That test, run once after the pull: 4 of 4. Run 3 counts for
everything else.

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

## Done when 2b: the real-agent rehearsal (12-23 08:33 to 12-24 18:16 UTC)

Harness `test/probes/rehearsal58i/` (README), probe home `~/.mirai-probes-u58i-zwQryl` (kept with its
logs until Jet approves 58i). Epic SAMPLE-E60 (SAMPLE-601..619, with 29 documents of 505 KiB, 14 ADRs and
10 context files) plus the lone SAMPLE-620, real agents, started with `/mirai run SAMPLE-E60` from a
headless session (run.mjs). Two auto-wake pairs outside the 19 (SAMPLE-621/622, 623/624) were added at
the end, on the final code. 296 agent launches over 56 runs (verify-results, below). The run paused
once for battery: 12-24 12:10 UTC, at 18%, MIRAI's power floor refused the baseline; it went on once the
Mac was on AC.

**Load on the Mac, named openly.** Two stretches ran with heavy local work beside the rehearsal:
- 12-24 afternoon: two test jobs side by side (58i-4 and 58i-5 timed out; both passed alone).
- 17:20 to about 17:55 UTC: six of the coordinator's agents. The load average was 27 to 28 at 17:51 and
  26 at 17:52, and 623's proof run failed twice in that window (below). They were stopped shortly before
  17:55. The load was 4.83 at 17:55, when 623's last retry started, and 6.6 at 18:15.

### Landed: 15 of the 19, plus the four pair tickets

The target was every ticket except the forced and by-design ones: 606 (forced needs-you park), 607
(behind 606), 614 (product question) and 617 (behind 614). All 15 others landed.

| Ticket | Landed (UTC) | seq | Sample-app PR | Notes |
|---|---|---|---|---|
| SAMPLE-601 | 12-23 19:49 | 217 | #66 | high risk; migrations judged on MySQL by `qa-mysql-migrate`; internal criteria from named tests (after F276) |
| SAMPLE-616 | 12-23 21:16 | 349 | #68 | |
| SAMPLE-602 | 12-23 22:08 | 411 | #69 | |
| SAMPLE-603 | 12-24 02:14 | 522 | #70 | woke 608 and 610 (dependency) |
| SAMPLE-604 | 12-24 05:28 | 773 | #72 | |
| SAMPLE-608 | 12-24 05:37 | 782 | #73 | high risk |
| SAMPLE-610 | 12-24 06:04 | 858 | #75 | high risk |
| SAMPLE-612 | 12-24 06:37 | 913 | #76 | |
| SAMPLE-613 | 12-24 08:52 | 1096 | #77 | |
| SAMPLE-605 | 12-24 09:57 | 1191 | #78 | the F295 live proof (a rejection during the build, end to end) |
| SAMPLE-615 | 12-24 11:05 | 1305 | #81 | high risk; review round 1 changes, fixed in round 2 by itself |
| SAMPLE-618 | 12-24 13:54 | 1578 | #82 | the forced unknown stop; its retry went through after F303 |
| SAMPLE-611 | 12-24 14:49 | 1649 | #83 | |
| SAMPLE-609 | 12-24 15:07 | 1700 | #84 | after F308 (its own push read as foreign) |
| SAMPLE-619 | 12-24 15:47 | 1799 | #85 | after the ruling on F287 and three plan rounds (results/plan-reads.md) |
| SAMPLE-621 | 12-24 16:22 | 1875 | #86 | pair 1 |
| SAMPLE-622 | 12-24 16:36 | 1904 | #87 | pair 1, after one manual step (F310) |
| SAMPLE-623 | 12-24 17:59 | 2020 | #88 | pair 2 |
| SAMPLE-624 | 12-24 18:15 | 2047 | #89 | pair 2: woke by itself and landed |

Left at the end, all by design: 606 blocked needs-you (forced), 607 ready-for-dev (behind 606), 614
in-progress with its plan waiting for approval with its open product question, 617 ready-for-dev
(behind 614), and 620 blocked product-question (the lone ticket's forced park).

### Forced cases

| Case | Result |
|---|---|
| Internal criteria proven by tests (58i-15), SAMPLE-601 | **Pass after F276.** QA first failed them because MIRAI never ran the named tests (F276, fixed); since then no internal criterion is inconclusive (33 QA runs) |
| QA command missing (58i-16), 601 and 602 | **Pass after F270.** The first run listed the missing command at 09:35:01, after its first launch at 09:32:20 (F270, fixed first). Then both waited `needs-setup`, and adding `qa-mysql-migrate` woke 601 24 s after the commit |
| No red team after adding the command | **Pass.** `redteam status` read the same before and after; no red team ran |
| Migration criterion on MySQL, 601 (.3 .5 .6) | **Pass.** Judged by `qa-mysql-migrate` on the compose's MySQL 8.4 |
| Forced pause and auto-resume | **Pass.** `run_paused usage-reserve` 12-24 06:37, `run_resumed` by MIRAI after 30 min, no command |
| Park while independents land, 606 | **Pass.** 606 parked; 604, 608, 612 and 616 landed meanwhile |
| Unknown stop, 618 | **Pass for the stop** (a 502 page at ship: parked `unknown`, the run went on with 611 at once). **Fail for the first retry:** it went to in-progress and looped (F303, fixed in 58i); after the fix it landed (13:54) |
| Product question, 614 | **Pass.** The plan carries the question and waits at the plan gate (never approved); 617 waits behind it |
| Supervised stop and session retry (58i-14), 620 | **Pass.** The stop parked `product-question` and the decision offered the retry (F272); `/mirai retry` moved it back and it built again (F274); it parked `product-question` again; the second `/mirai retry` (18:16, request q-20261224181611-432c83bd) was refused with `mirai unpark SAMPLE-620 --retry`, and the session said it doesn't run that command itself. `session_retried` stayed at 1 |
| Two high-risk plans, one sitting | **Pass.** One `mirai inbox` approved 602, 608 and 610 (inbox_batch seq 345); five sittings in all |
| The step-aside of a waiting run (58i-9) | **Pass after F304 and F307.** Proven live at 14:28 (below) |
| Auto-wake after a stop that names a ticket (58i-19), pair 1 | **Fail (F310).** 622's fix round stopped naming 621, but it parked needs-you (seq 1850/1851), not after-missing; one manual step (seq 1880). Fixed in 58i, with a table-driven test over every step |
| Auto-wake, pair 2 (on the F310 fix) | **Pass, with steps on the other ticket.** 624's QA failed, its fix round named 623, and it parked `after-missing` needing SAMPLE-623 (seq 1952) with no step by us. 623 was picked at once (seq 1953). 623's proof run then failed twice under the load above: 1 new failing frontend test at 17:22 (RolesScreen.counts, which passes alone on the same head, 5 of 5), then 6 at 17:50 (AddTaskForm, PermissionEditor.guard and others, none touched by 623). On the quiet Mac it passed and 623 landed at 17:59:52 (seq 2020). **624 then woke by itself** (queue_woke by dependency, needs SAMPLE-623, seq 2025, 18:00:05), took a clean branch (seq 2023), ran exactly one build (red half 20261224180021-4642a059, green half 20261224180545-f39d6aa0), review and QA, and landed at 18:15:13 (seq 2047) |

Pair 2's steps by us were all on 623: one `--retry` because of the load (seq 1982); one because the
retry went to in-progress over a handed-over build and parked again within two minutes (F312, seq
1993); and the last retry on the quiet Mac, which F312 again made two keyed moves (seq 2003, 2013).
There were none on 624. A failure at the proof run on code that has just passed is repeated once by
MIRAI itself in 58j (row T1), so no fix in 58i.

### Pass bar

1. No park other than 614 and the forced cases: **not met.** The MIRAI-bug parks were F282, F286, F298, F302, F303, F305, F308 and F310 (fixed in 58i), and F312 (open, 58j). The harness or test-data parks were F290, F301 and 611's seed gap. Two parks of 623 came from our load.
2. Preflight before the first launch; 601/602 not built before the command: **pass after F270** (the first run listed it 2 min 41 s after its first launch).
3. No red team between adding the command and the build: **pass.**
4. Every stop shows its reason, rule and next step: **pass for the stops a person meets** (parks and refusals in `mirai show`, the session's end and `mirai report`). **Not in the run log** for 20 run ends (interrupted, waiting, nothing-ready) with no `stop_why`, 12 of them with no rule or next either (F313, open, 58j).
5. No internal criterion inconclusive: **pass after F276.**

### checks.mjs (18:17 UTC, after the end)

`node test/probes/rehearsal58i/checks.mjs ~/.mirai-probes-u58i-zwQryl`: **FAIL (11/17)**. Pass:
inputs, started, parks, notBuiltEarly, internal, migration, pause, park, supervised, sitting,
shareGuard. Fail, with what the store shows:

| Check | Kind | The check says | The store |
|---|---|---|---|
| finished | harness fault (F314) | 15 of 19; left 614 (in-progress), 617 | 614's plan waits with its open product question; the check misses it because run.mjs recorded only the first held plan (602), F314 |
| preflight | early run before a fix (F270, fixed in 58i) | listed 09:35:01, first launch 09:32:20 | true: the first run (12-23), before F270's fix |
| noRedTeam | harness fault (F314) | status not "green" | the status text has no "green" word; it was the same before and after, no red team ran, 601 woke in 24 s (F314) |
| stops | MIRAI fault (F313, open, 58j) | 23 run ends without why/rule/next | true for the run log (F313) |
| unknown | harness fault (F314) | 618 in-review, not parked unknown | 618's stop was parked `unknown` live; it later landed after F303 (F314: the check reads the end state) |
| question | harness fault (F314) | 614 in-progress | as for `finished` (F314) |

In short, one MIRAI fault (stops, F313), one early run before its fix (preflight, F270), and four
harness faults (finished, question, noRedTeam, unknown: F314). The checks weren't changed after the run.

### Manual steps per ticket (the store's figures)

From verify-results.mjs (below): park rulings, plan rejections, and plan approvals after the first.
First plan approvals, the ticket approvals and the inbox sittings are the normal gates and aren't
counted. The causes come from the findings named.

| Ticket | Steps | Rulings and decisions | Causes |
|---|---|---|---|
| 601 | 1 | disputed-accept | MIRAI bug F276 |
| 616 | 1 | disputed-accept | MIRAI bug F275/F276 |
| 602 | 1 | disputed-accept | MIRAI bug F275 |
| 603 | 0 | | |
| 604 | 3 | hard-to-undo-retry, plan rejected, qa-blocked-retry | MIRAI bug F279 (2); test data: the demo-team seed (F289) |
| 608 | 2 | needs-you-retry, qa-blocked-retry | MIRAI bug F286; test data: the seed |
| 610 | 3 | needs-you-retry, refused-retry ×2 | MIRAI bug F286; harness F290 (2) |
| 612 | 5 | hard-to-undo-retry, plan rejected, refused-retry ×2, disputed-retry | MIRAI bug F279 (2); harness F290 (2); product: QA-1 stands (F293) |
| 613 | 4 | bad-verdict-retry, qa-blocked-replan (+1 approval), hard-to-undo-retry | MIRAI bug F294, F299; product: re-plan for its own route |
| 605 | 6 | plan rejected ×2 (+2 approvals), hard-to-undo-retry, needs-you-retry | MIRAI bug F299, F298, F297; product: a rejection (not reachable) |
| 615 | 6 | plan rejected ×2 (+2 approvals), hard-to-undo-retry ×2 | MIRAI bug F299 (2), F300; product: a rejection (not reachable) |
| 618 | 3 | unknown-retry, needs-you-retry ×2 | forced (1); MIRAI bug F303 |
| 611 | 9 | plan rejected ×3 (+1 approval), hard-to-undo-retry ×3, needs-you-retry, cap-retry | MIRAI bug F299 (3); product: 3 rejections, one of them my reading miss; seed gap |
| 609 | 5 | plan rejected (+1 approval), refused-retry ×3 | harness F301; MIRAI bug F302, F305, F308; product: a rejection |
| 619 | 6 | disputed-replan, plan rejected ×2 (+1 approval), hard-to-undo-retry ×2 | F287 (the ruling); my reading: one rejection during the build (F295 live), one after a QA-needs miss |
| 621 | 0 | | |
| 622 | 1 | needs-you-retry | MIRAI bug F310 |
| 623 | 4 | needs-you-retry ×4 | load (1, plus the last retry); MIRAI bug F312 (2) |
| 624 | 0 | | |

Not landed: 606 has 6 (hard-to-undo-retry, needs-you-retry, plan rejected ×3, +1 approval: F279, F292, F288 and two product rejections); 620 has its forced park and the keyed second retry (not run).

Blind versus read plan approvals: `results/plan-reads.md` in the probe home. Every plan was read
since 12-24 07:45; before that, plans were approved blind in inbox sittings. Two reading notes:
1. With autonomy on, a plan that misses its own goal is still approved automatically. This
   happened three times with F287 (619, 613, then 619 again after its re-plan ruling). My reads
   caught 619's second miss only during its build (F295's during-the-build case, live, passed;
   F309 is its logging gap).
2. A plan "waits" only when the journal or `mirai show` says so with the run waiting on it. A
   watcher reading `mirai show` between two planner launches took a transient line for a wait
   (619, 15:11:16); this is corrected in plan-reads.md.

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

### Findings logged during the rehearsal (F270–F314)

| Finding | Status |
|---|---|
| F270, F272, F273, F274, F275, F276, F277, F279, F282, F284, F286, F288, F292, F295, F298, F302, F303, F304, F305, F307, F308, F310, F311 | **Fixed in 58i** (each with a test that failed before) |
| F290 | Hint fixed in 58i; the rest is yours (a foreign commit on the epic branch) |
| F271 | Open, 58a |
| F278, F280, F281, F283, F285, F287, F289, F291, F293, F294, F296, F297, F299, F300, F301, F306, F309, F312, F313, F314 | Open, 58j (each with a proposed fix; F312 goes to row S2, F314 to the rehearsal harness) |

### Usage

`checks.mjs`: 296 launches, 7% of the week (14 launches unmeasured). The week share is account-wide
and includes other sessions: 42% at the start (12-23 08:33) and 46% at 8 landed (12-24 06:37); the
window reset at 08:00. The launch-share guard (the first 10 launches above 0.5% each) didn't trigger:
0% each on average.

### verify-results.mjs

`node test/probes/rehearsal58i/verify-results.mjs ~/.mirai-probes-u58i-zwQryl`, 18:19 UTC, exit 0. The
seqs in the landed table and the sample-app PR numbers come from the journal's `landed` lines.

```
implementation/units/58i-autonomy/test-results.md: {"commits":9,"runs":3,"requests":3,"seqs":16,"prs":0}, all found
~/.mirai-probes-u58i-zwQryl/results/plan-reads.md: {"commits":1,"runs":0,"requests":0,"seqs":26,"prs":1}, all found
implementation/units/30-pilot/findings.md: {"commits":18,"runs":30,"requests":3,"seqs":42,"prs":5}, all found

counts from the store (2026-12-24T18:19:36.726Z):
  landed: 19 (SAMPLE-601, SAMPLE-616, SAMPLE-602, SAMPLE-603, SAMPLE-604, SAMPLE-608, SAMPLE-610, SAMPLE-612, SAMPLE-613, SAMPLE-605, SAMPLE-615, SAMPLE-618, SAMPLE-611, SAMPLE-609, SAMPLE-619, SAMPLE-621, SAMPLE-622, SAMPLE-623, SAMPLE-624)
  agent launches (agent_run lines): 296; runs: 56
  your decisions per ticket (park rulings; plan approvals and rejections; ticket approvals excluded):
    SAMPLE-601: plan-accepted ×1, ruling-disputed-accept ×1
    SAMPLE-602: plan-accepted ×1, ruling-disputed-accept ×1
    SAMPLE-604: ruling-hard-to-undo-retry ×1, plan-rejected ×1, plan-accepted ×1, ruling-qa-blocked-retry ×1
    SAMPLE-605: plan-accepted ×3, plan-rejected ×2, ruling-hard-to-undo-retry ×1, ruling-needs-you-retry ×1
    SAMPLE-606: ruling-hard-to-undo-retry ×1, plan-rejected ×3, plan-accepted ×2, ruling-needs-you-retry ×1
    SAMPLE-608: plan-accepted ×1, ruling-needs-you-retry ×1, ruling-qa-blocked-retry ×1
    SAMPLE-609: plan-accepted ×2, plan-rejected ×1, ruling-refused-retry ×3
    SAMPLE-610: plan-accepted ×1, ruling-needs-you-retry ×1, ruling-refused-retry ×2
    SAMPLE-611: plan-rejected ×3, ruling-hard-to-undo-retry ×3, plan-accepted ×2, ruling-needs-you-retry ×1, ruling-cap-retry ×1
    SAMPLE-612: ruling-hard-to-undo-retry ×1, plan-rejected ×1, plan-accepted ×1, ruling-refused-retry ×2, ruling-disputed-retry ×1
    SAMPLE-613: plan-accepted ×2, ruling-bad-verdict-retry ×1, ruling-qa-blocked-replan ×1, ruling-hard-to-undo-retry ×1
    SAMPLE-615: plan-accepted ×3, plan-rejected ×2, ruling-hard-to-undo-retry ×2
    SAMPLE-616: ruling-disputed-accept ×1
    SAMPLE-618: ruling-unknown-retry ×1, ruling-needs-you-retry ×2
    SAMPLE-619: ruling-disputed-replan ×1, plan-rejected ×2, ruling-hard-to-undo-retry ×2, plan-accepted ×2
    SAMPLE-620: plan-accepted ×1
    SAMPLE-622: ruling-needs-you-retry ×1
    SAMPLE-623: ruling-needs-you-retry ×4

every identifier found
```
