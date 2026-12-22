# Unit 58i: test results

Branch `unit/58i-build`. Targeted files were run while building; the full suite at the end
(counts below). No real agent launches, no tokens.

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
| 58i-9 | test/run/queue58i.test.js: "58i-9: BKT-61's plan waits; after its approval the run goes on …"; "58i-9: with nothing ready and only waits left, the run ends `waiting` at run.idle_hours …" | pass |
| 58i-10 | test/run/queue58i.test.js: "58i-10: BKT-68 and BKT-70 wait together: one block, one command …"; "58i-10: the session run end shows one sitting block …" | pass |
| 58i-11 | test/run/notify-text.test.js: "58i-11: run paused and parked: the fixed templates hold keys, counts and fixed words only" | pass |
| 58i-12 | test/run/shape58i.test.js: "58i-12: BKT-60's shape (19 tickets, 4 high risk, BKT-61 gating all) through the real queue with stub steps …" | pass on the branch; **fails on origin/main 759703f5** ("BKT-61's plan waited while the run was waiting") |
| 58i-13 | test/documents/epic.test.js: "58i-13: the set approval readies its tickets …" | pass |
| 58i-14 | test/run/session-retry58i.test.js: 4 tests (decision text; retry once, then the key; session gates; the alive run goes on) | pass |
| 58i-15 | test/run/evidence58i.test.js: 3 tests (evidence parsed; lint refuses without it on story@v4; internal criterion pass/FAIL from its named test, never inconclusive) | pass |
| 58i-16 | test/run/preflight58i.test.js: 3 tests (preflight lists BKT-66 and BKT-76 with "no red team" wording; the two wait needs-setup, the others run, adding the command lets them run without a park; the plan gate stops on a missing QA command); test/redteam/key58i.test.js: 2 tests (a QA command in an existing service leaves the key unchanged; service, workdir or compose file change it) | pass |
| 58i-17 | test/run/park-replay.test.js: 6 cases (F130; BKT-61 needs-command; BKT-61 unclear-ac and F64; F242/F231; F127; F112) | pass |

## 58i-12 on main vs the branch

| Where | Result |
|---|---|
| origin/main 759703f5 (the test and its helper copied into a temporary worktree) | fail: "BKT-61's plan waited while the run was waiting" |
| unit/58i-build | pass (84 s) |

## Full suite

See "Full suite runs" below.
