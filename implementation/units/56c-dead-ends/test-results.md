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
| R1 (F171) | `nzu7Ml` | waits for Jet's token copy | |
| R2 (F174, F164) | `nzu7Ml` | waits for Jet's token copy | |
| R3 (stand-ins) | `lsjeP0` | **pass** 30/30 (clean pass on a fresh home, on 01d4b5bc; after 2 product fixes and 4 harness fixes found in earlier passes on `r2IDPQ`, below) | (a) SAMPLE-150's green half changes the controller and routes and adds a file, then stops blocked: run stopped, ticket in-progress, tree clean on main, `cut_short` with `cause: blocked` and a patch of the 3 files; SAMPLE-151's run then goes on. (b) on SAMPLE-150's branch, `mirai discard SAMPLE-150 --also backend/app/Stray.php` lists the modified controller ("goes back"), Stray.php ("removed, --also") and `docs/mirai/other/interview.md` ("kept"); the interview survives. (c) SAMPLE-162 stopped on a blocked build; `mirai run SAMPLE-163` starts and says "SAMPLE-162's run stopped for you and still waits: mirai run SAMPLE-162 continues it"; SAMPLE-163 waits at its plan gate, is approved and ships; `mirai resume` names `mirai run SAMPLE-162`; after `mirai discard SAMPLE-162`, `mirai run SAMPLE-162` goes to its PR. (d) one GraphQL fault at `gh pr create`: `host_retry {what: mr-create, status: graphql, ok: true}`, the PR opens; two: the run stops with the branch and the exact `gh pr create … --body-file '<kept body>'` command; that command run by hand opens the PR, and the next run uses it (one `mr_opened`). (e) SAMPLE-156: a wrong red test (stand-in claim) → `test_replaced`, the branch set aside, the re-plan waits at gate-plan (supervised); approved; a second wrong test parks `bad-plan` ("again"). SAMPLE-157: plan rejected by you, re-planned, approved; a first wrong test parks `bad-plan` at once, no `test_replaced` |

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
