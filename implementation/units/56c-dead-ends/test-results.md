# Unit 56c test results

Branch `unit/56c-build` (draft PR #249, https://github.com/jetmirhaxhisefa/mirai/pull/249), on
`origin/main` 18fbc102 (the 56c spec, #248, merged in). R1 and R2's home:
`/Users/jetmir.haxhisefa/.mirai-probes-u56c-nzu7Ml` (prepared 2026-12-18; waits for Jet's
publish, gh login and token copy). R3's: `/Users/jetmir.haxhisefa/.mirai-probes-u56c-lsjeP0`
(stand-ins only, no token).

## Unit tests

| Row | Test |
|---|---|
| 56c-1 (F171, the claim) | `test/agent/dead-ends.test.js`: the hand-over schema (`blocked_kind`, `wrong_tests`, at most 5); `wrongRedTests` takes the claim only under a confirmed red lock and only for locked files; the green, fix, findings and QA-fix prompts carry the line only under a lock. `test/agent/build.test.js` T3: the schema's keys, a clean tree and a cut-short patch after a blocked green half |
| 56c-2..56c-5 (F171, the re-plan) | `test/agent/tdd.test.js` (2 new launch tests): the full flow (work kept as a patch with `cause: blocked`, tree clean on the integration branch, branch `-replan-1`, status `ready-for-dev` reason `red-test-wrong`, `replace-tests.json`, a `test_replaced` journal line, `mirai show` words; the re-plan's widened plan refused by `replace-tests`, then waiting; approved; a second wrong test parks `bad-plan` "again"); outside the lock, a plain blocked. `dead-ends.test.js`: `replaceTestsProblems`, `replaceTestsInput`, Rex's `replaced.json` prompt, the journal line's checks, the MR body line |
| 56c-6 (F172) | `tdd.test.js` (above) and `build.test.js` T3; `dead-ends.test.js`: `cut_short.cause` in the run log |
| 56c-7 (F173) | `build.test.js` T5: discard lists every file, keeps `Stray.php` (not in the plan), `--also` removes it, `--also` on a tracked path is a usage error, discard switches from main to the ticket's branch, a dirty main stays blocked. `dead-ends.test.js`: `discardList`, `resetTo` cleaning only listed paths |
| 56c-8 (F174) | `build.test.js` new test "a hand-over with nothing to commit" (`commit` = head, `unchanged: true`); test 22's empty hand-over now expects the head and `unchanged`; `dead-ends.test.js`: `handedCommit`, with a grep guard that no reader still reads `last.commit` alone |
| 56c-9 (F174) | `dead-ends.test.js`: `plannedE2e`, `checkE2eResult` (a wrong journey is a problem; another file under the right journey goes in `planned_file_differs`), `e2eNext`'s `trace-e2e` |
| 56c-10 (F175) | `dead-ends.test.js` over a flaky `gh` stand-in: one GraphQL error then success; two errors give `host-transient`, the branch and the exact `gh pr create … --body-file` command; an MR the first try made is found, not opened twice; `host_retry` in the run log |
| 56c-11 (F176) | `test/run/run.test.js`: a stopped run no longer refuses (`run-open`); `dead-ends.test.js`: `startRun` with `setAside` (the old state abandoned, `set_aside` on `run_started`); `test/tickets/overview.test.js`, `test/cli/status.test.js`: "its run stopped for you and still waits: mirai run PMT-31" |
| Found in CI and R3 | `test/store/logs.test.js` T14 (a bad preset is said before "still running"); `test/store/store.test.js` T10 (the event list has `test_replaced`); `dead-ends.test.js` "a host branch whose tip this laptop set aside is its own" (the claim check after a set-aside); the 56c-11 test's carry-on of `set_aside` |
| Harness | `test/calibration/rehearsal56c.test.js` (4 tests): the step of a launch from MIRAI's own prompts; the mixed `claude` runs the stand-in for its launch and the real one otherwise; seed approval order; R1/R2 judged from facts. `test/calibration/rehearsal-r7.test.js`: `u56c` homes |

## Full suite (macOS, `caffeinate -i npm test`)

Once, on 01d4b5bc: **1781 tests, 1780 pass, 1 fail**, 62 min. The failure was in the test, not the
code: `test/run/run.test.js` test 28 (56c-11's line in it) expected `mirai run` of a draft ticket to
throw, but with Q-2 A the run starts, sets the other ticket's run aside and stops for the draft.
The test now asserts that (`set_aside` names PMT-31). It passes on its own:
`node --test --test-name-pattern="^28: resume after a crash" test/run/run.test.js`, 1 pass.
An earlier run on 6bd20806 was stopped part-way when CI found the two failures fixed in 01d4b5bc.

## CI

GitHub Actions, ubuntu, node 22 and 24: **green** on 01d4b5bc (run 50194209053). The run on
6bd20806 failed on `test/store/logs.test.js` T14 and `test/store/store.test.js` T10, both fixed in
01d4b5bc. The macOS jobs are skipped on pull requests (the workflow's rule).

## Rehearsal harness (`test/probes/rehearsal56c/`)

Reuses R7's scripts (`test/probes/rehearsal-r7/`): `prep.mjs --kind u56c` (prefix
`.mirai-probes-u56c-`, integration branch `r56c/integration`), `token.mjs`, `ghlogin.mjs`,
`publish.mjs`, `untoken.mjs`, `term.py`, `session.mjs`. New:

- `config.mjs`: the seeds (R7's own documents, pinned: `docs/task-rename-delete` at aaa277a for
  SAMPLE-61/62/63; `docs/ticket-sample-64` at c66b923 for SAMPLE-64), R7's wrong red test, the
  stand-ins and the pass conditions.
- `standins.mjs`: a mixed `bin/claude`: listed launches are stand-ins, every other launch execs
  the real Claude Code (`bin/claude-real`); a log in `<work>/standin/log`.
- `seed.mjs`: fetches the pinned documents read only, commits them, approves them in the pty
  upstream first (Vera's and the reader test's passes stood in; the reader test's stand-in token
  removed at once).
- `run.mjs` (R1, R2) and `checks.mjs` (the pass conditions from the store).
- `r3/`: R3's stand-in harness, 56b's (`prep.mjs`, `steps.mjs`, `lib.mjs`, `mi.mjs`, `run.py`,
  `seed.mjs`) with a `gh` wrapper that fails `gh pr create` with GitHub's GraphQL error while
  `<work>/ghfail` counts above 0, `tickets.mjs` (one lone ticket set per case) and `r3.mjs`.

Prepared: prep and seed ran on `.mirai-probes-u56c-nzu7Ml` (MIRAI at f121c7d7, Claude Code
2.1.341). Both seeds approved (brief, PRD, tech note, SAMPLE-61, -62, -63; SAMPLE-64). No token
in the home.

## Rehearsals R1–R3

| R | Home | Result | What was seen |
|---|---|---|---|
| R1 (F171) | `nzu7Ml` | **pass** 4/4 (after one product fix found in it, below) | Real agents, `autonomous on`, `mirai run SAMPLE-61` 3 times (two plan gates waited for a no-test row, the always-wait list, and were approved in the pty). F171 came **naturally**, not from the injected test: real Kai's red test for SAMPLE-62 used `getByRole('textbox', { name: /./ })`, which also matches the New task input. Green reported it wrong; journal seq 123 `test_replaced` (`frontend/src/App.rename.test.tsx`, kept as `r56c-feature/SAMPLE-62-…-replan-1`); re-plan auto-approved under autonomous; red check (5 rows), green, review, fix, review, QA in the worker; no discard. SAMPLE-63 then planned, built, reviewed and passed QA. Both landed; epic PR #50 open and mergeable. `review-mr SAMPLE-62` and (after the fix) `review-mr SAMPLE-61` name "test replaced on SAMPLE-62". 32 launches, about 2% of the week |
| R2 (F174, F164) | `nzu7Ml` | **pass** 4/4 (after 3 product fixes found in it, F177–F179, below) | Try 1: plan, red ×2, green, Ivy's E2E; parked at E2E on F177 (fixed). After `unpark --retry`: Ivy's test in her planned file and journey (`e2e/tests/log-out.spec.ts`, J-3), Rex passed, QA parked `qa-blocked` on F178 (Jet: A, fixed). `mirai discard` refuses a parked ticket, so `mirai unpark SAMPLE-64 --replan`: a new plan (auto-approved under autonomous), red, green on the same branch; the build stopped on F179 (Jet: A, fixed); `mirai build SAMPLE-64 --recheck` passed. Then Rex, QA pass; the proofs' trace failed on F177's second place (the trace, fixed); Kai's trace fix round; a harness stand-in mismatch (below) cost one `mirai discard` of that round. Then the proofs were minted and the PR opened; `mirai send-back SAMPLE-64` (one finding); the stand-in fix round hands over with nothing to commit: `build.json` `commit` = head `8d02fcc`, `unchanged: true`; review, QA, proofs, PR update. `review-mr SAMPLE-64` lists `e2e/tests/log-out.spec.ts: Ivy's e2e test` (F164; the --json packet marks it `by: e2e`). 22 launches (54 in the home), about 3% of the week in all. Token and gh login removed after (`untoken.mjs`) |
| R3 (stand-ins) | `lsjeP0` | **pass** 30/30 (clean pass on a fresh home, on 01d4b5bc; after 2 product fixes and 4 harness fixes found in earlier passes on `r2IDPQ`, below) | (a) SAMPLE-150's green half changes the controller and routes and adds a file, then stops blocked: run stopped, ticket in-progress, tree clean on main, `cut_short` with `cause: blocked` and a patch of the 3 files; SAMPLE-151's run then goes on. (b) on SAMPLE-150's branch, `mirai discard SAMPLE-150 --also backend/app/Stray.php` lists the modified controller ("goes back"), Stray.php ("removed, --also") and `docs/mirai/other/interview.md` ("kept"); the interview survives. (c) SAMPLE-162 stopped on a blocked build; `mirai run SAMPLE-163` starts and says "SAMPLE-162's run stopped for you and still waits: mirai run SAMPLE-162 continues it"; SAMPLE-163 waits at its plan gate, is approved and ships; `mirai resume` names `mirai run SAMPLE-162`; after `mirai discard SAMPLE-162`, `mirai run SAMPLE-162` goes to its PR. (d) one GraphQL fault at `gh pr create`: `host_retry {what: mr-create, status: graphql, ok: true}`, the PR opens; two: the run stops with the branch and the exact `gh pr create … --body-file '<kept body>'` command; that command run by hand opens the PR, and the next run uses it (one `mr_opened`). (e) SAMPLE-156: a wrong red test (stand-in claim) → `test_replaced`, the branch set aside, the re-plan waits at gate-plan (supervised); approved; a second wrong test parks `bad-plan` ("again"). SAMPLE-157: plan rejected by you, re-planned, approved; a first wrong test parks `bad-plan` at once, no `test_replaced` |

R1 and R2 found:
- **Product, fixed:** the epic's `review-mr` (and `merge`) didn't name a ticket's replaced test:
  only the ticket's own packet did (56c-5). The merge block now lists each landed ticket's
  replaced tests, and the epic MR body has a "Tests replaced" section.
- **Product, fixed (F177):** SAMPLE-64's plan put Ivy's test under J-3, the new journey the ticket
  creates (not yet in `journeys.md`). The E2E check wanted the plan's journey (56c-9) and, in
  another check, only the journeys `journeys.md` defines: no name passed both, and the step parked.
  The plan's e2e journeys now count as the ticket's.
- **Product, fixed (F178, Jet: A):** Ivy's AC-SAMPLE-64.5 test skipped itself unless `E2E_EMAIL_2`
  was set; the app gives the second account as `E2E_SECOND_EMAIL` / `E2E_SECOND_PASSWORD`. The
  E2E check passed because she didn't list the skipped test. Now a skipped or unlisted test in her
  own files that names one of the ticket's criteria goes back to her inside the step, and
  `e2e.json` names the variables (never the values) the E2E level's compose service sets.
- **Product, fixed (F179, Jet: A):** the re-plan kept the branch, so her old skipping test stayed,
  and the build's baseline guard ("more were skipped") stopped Kai, who can't write E2E paths. The
  guard now leaves out skipped cases in the E2E paths; Ivy's step and QA check them. Its message
  now says only the half that is true (it said "fewer tests ran (5 against 1)").
- **Product, fixed (F177, second place):** the proofs' trace had the same journey rule as Ivy's
  check: it now counts the plan's e2e journeys too.
- **Not shown live: F178's check in Ivy's step** (a reviewer's question, confirmed). All 3 of her
  launches (09:07, 09:12, 09:32 UTC) ran before the F178 fix was committed. After `--replan`,
  `e2eNext` returned go with no launch: her last record (`r2.json`, `written`, commit 8a010a1)
  stood, the e2e level was green (a skip isn't a failure), and no Rex finding on her file, trace
  miss or red e2e level was pending. So her skipping AC-SAMPLE-64.5 test stayed on the branch; QA
  passed AC-SAMPLE-64.5 with its own exploratory check, and Rex left a non-blocking follow-up
  naming the skip. **Proof instead:** a unit test on that exact shape, from R2's agent log (launch
  `20261218093253-ae73c69d`, run `t-20261218-093310-6d3e1f`: 4 tests, 3 passed, the AC-SAMPLE-64.5
  test skipped; her result named only the 3): the check refuses it with one `not-passed` problem
  naming AC-SAMPLE-64.5 and the run (`test/agent/dead-ends.test.js`, "F178 on R2's exact shape").
  (Her real run's case files are gone from the store, which keeps only the latest runs; its
  `run_tests` replies are in the agent log.) **No live proof:** a send-back can't reach her
  (`src/agent/fix.js` splits only Rex's findings by file; a send-back's all go to Kai, who can't
  write E2E paths), and nothing else in 5 launches or fewer re-runs her step; with her new inputs a
  live run would most likely show her using `E2E_SECOND_EMAIL`, not the check firing. Logged as
  F180 (open, below).
- **Harness:** a probe-home refresh made the red team stale (re-ran `rehearsal56/green.mjs` and
  `mirai baseline`); R7's branches on GitHub (`epic/SAMPLE-61`, `feature/SAMPLE-62-…`,
  `feature/SAMPLE-64-…`) collided, so the probe config uses `r56c-feature/…` and `r56c-epic/…`;
  the wrong test is injected on SAMPLE-63 after every red round (Kai's next round removed it from
  SAMPLE-62); launches go through `rehearsal56c/mi.mjs`, which runs the kept, red-team-tested
  Claude Code behind the stand-in wrapper; R2's loop answers `unpark --retry` / `--replan` once. R2's send-back stand-in first matched any fix round (it ate the trace's and failed: a trace fix takes no `replies`); it now matches only the send-back round and replies `fixed` to each finding in that launch's `findings.json`. The F164 check also accepts the --json packet's `by: e2e`.

Earlier R3 passes on `r2IDPQ` found:
- **Product, fixed (01d4b5bc):** after a set-aside (56c-2, and 55-53's own re-plans), the rebuild was
  skipped as `ticket-busy`: the host still had the ticket's start, which this laptop pushed (55-35),
  and the set-aside branch had left the registry. `ticketBusyElsewhere` now takes a host tip held
  by a kept `-replan-<n>` / `-restart-<n>` branch here as this laptop's own. R1 runs on GitHub, so
  it would have hit this.
- **Product, fixed (01d4b5bc):** the set-aside record lived only in the run that set it aside; the
  other ticket's next run (after its plan gate) dropped it, so `mirai resume` no longer named
  `mirai run <A>`. It now goes on until A's own run starts.
- **Harness:** stand-in answers for tickets seeded after prep; the command parse stopped at the
  space in "Application Support"; (c) first used a plan-gate stop for A, which by design blocks
  nothing (51k), so it isn't F176's case; (e)'s first check expected ready-for-dev after the run had
  already re-planned to the gate.

## Red team

No red team ran: **the cage changed** (`src/store/journal.js`, `src/store/run.js`,
`src/store/git.js`, `src/ship/host.js`, `src/ship/gitlab.js`, `src/lint/checks.js`, the agent
definitions and prompts). The release's one full red team covers 56c.

## Deviations

- Rex's inputs are `replaced.json` plus `replaced-NN.txt`, not a `replaced-tests/` folder: a
  launch input name can't be a folder.
- The `test_replaced` journal line is written by the script, unsigned (`by: 'script'`).
- A second e2e-only trace miss on the same trace goes to the normal fix loop (one `to: 'e2e'`
  per trace).
- GitLab's hand command uses `glab mr create … --description "$(cat <file>)"` (glab has no
  `--body-file`).
- Probe homes are `~/.mirai-probes-u56c-*` (the caller's name), not the spec's `r56c`.
- R2's setup: Rex can't rule a re-plan on his own (only the loop guard can, after a repeat). R2
  instead sends the opened PR back (`mirai send-back`); the stand-in fix round finds nothing to
  change and hands over with nothing to commit: the same F174 path.
- `mirai build`'s line for a no-change hand-over still says "nothing changed" (it reads
  `unchanged`, now kept on the build's result).
- R3 (a): "`mirai tickets --one` then goes on" is shown with the next ticket's `mirai run` instead
  (`tickets --one` launches the ticket writer; the point is the clean tree, which any next command
  needs).
- R3 (c): A's stop is a blocked build, and A goes on after `mirai discard A` (a blocked build waits
  for build, discard or unpark by design). A plan-gate stop never blocked another run (51k).
- R3 (d): after the hand command, the next `mirai run` uses the PR; `mirai docs publish` is for
  documents and doesn't apply to a code PR.
