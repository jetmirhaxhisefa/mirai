# Unit 56c test results

Branch `unit/56c-build` (draft PR #249, https://github.com/jetmirhaxhisefa/mirai/pull/249), on
`origin/main` 18fbc102 (the 56c spec, #248, merged in). Rehearsal home
`/Users/jetmir.haxhisefa/.mirai-probes-u56c-nzu7Ml` (prepared 2026-12-18; R1 and R2 wait for
Jet's token copy and gh login).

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
| Harness | `test/calibration/rehearsal56c.test.js` (4 tests): the step of a launch from MIRAI's own prompts; the mixed `claude` runs the stand-in for its launch and the real one otherwise; seed approval order; R1/R2 judged from facts. `test/calibration/rehearsal-r7.test.js`: `u56c` homes |

## Full suite (macOS, `caffeinate -i npm test`)

Pending: to be filled in when the run ends.

## CI

GitHub Actions, ubuntu, node 22 and 24: pending.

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

Prepared: prep and seed ran on `.mirai-probes-u56c-nzu7Ml` (MIRAI at f121c7d7, Claude Code
2.1.341). Both seeds approved (brief, PRD, tech note, SAMPLE-61, -62, -63; SAMPLE-64). No token
in the home.

## Rehearsals R1–R3

| R | Home | Result | What was seen |
|---|---|---|---|
| R1 (F171) | `nzu7Ml` | waits for Jet's token copy | |
| R2 (F174, F164) | `nzu7Ml` | waits for Jet's token copy | |
| R3 (stand-ins) | | not yet built | its five cases are each covered by the launch tests above |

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
