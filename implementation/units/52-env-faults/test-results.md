# Unit 52: test results

Branch `unit/52-build` (worktree `/Users/jetmir.haxhisefa/Projects/mirai-52-build`). Built
2026-12-10 from the approved spec (Q-1: A). F131 first, then the spec's order.

## Unit tests (touched files, `caffeinate -i`)

| File | What it covers (52) | Result |
|---|---|---|
| `test/run/run.test.js` | F131 (52-1, 52-2; not `launchTest`): an unknown key refused before the run lock, no run state, `blockingStoppedRun` null, then PMT-31 starts; a stopped run of a ticket with no status is given up with its note. 28's PMT-99 assertion expects `unknown-ticket` (52-3). 52-5/6: one fault → one 60 s wait, the recheck, the step again; two in a row → `breaker`, a passing recheck doesn't reset it. 52-8: a stack-down build rechecked on the same tree, no second launch; two in a row stop with the build record kept. 52-13: API backoff 1/4/15 min ±20%, never past `stop_by`. 52-22/23: battery stop before a step, the start warning; a 47-minute sleep → one note and `wake_gap`, Docker dead for 3 min → stop `sleep` | pass |
| `test/run/queue.test.js` (new) | 52-10/11/17: `driveQueue` one run and one breaker for a ticket list; a preflight per ticket (a fault counted, a refusal not); untouched tickets byte-identical; `run_finished` with `untouched` | pass |
| `test/run/pause.test.js`, `test/loop/guard.test.js` | 52-5: breaker default 2 (T8); the waits in 30 s chunks | pass |
| `test/agent/run.test.js`, `test/agent/build.test.js` | 52-12: the API's error shapes (429, 5xx, 529, overloaded, connection lost) → `api`; 52-14: a cut-short launch's patch holds the edit, the tree is clean, the round kept; an empty patch gives it back; `mirai show` names the patch. T5, 22 T7 and the recheck review test: Docker down in a build is now `env-fault` (was `needs-you`) | pass |
| `test/agent/qa.test.js`, `test/agent/e2e.test.js` | 52-7: app-down and blocked → `env-fault stack-down` with the service and its lines, never a park; no script level → `environment` park. 52-32: the plan's QA needs in Ivy's tools text. 52-33: F130's real proposal flagged, the committed copy-in-`mktemp` shape not. 52-34: every inconclusive AC named, "and N more" past 20 | pass |
| `test/mcp/commands.test.js`, `test/agent/next.test.js` | 52-9: the stop's words, the fault's fix, Next `mirai resume` for breaker, fault and power stops | pass |
| `test/doctor/night.test.js`, `test/doctor/checks.test.js` | 52-16: Docker down red before a run; 52-18: a missing image names its levels and build command (yellow); 52-36: a MySQL socket ping yellow, the TCP form not; 52-40: the version note both ways, none when equal | pass |
| `test/redteam/short.test.js` (new), `test/redteam/cases.test.js`, `test/baseline/baseline.test.js` | 52-20..29: caffeinate once per command; battery warning and stop; a sleep → inconclusive / the level again; `rest` hashes; the short/full decision with every reason; the merged result on its base; the guard (every case touching compose has `depends: ['compose']`); the prompt line | pass |
| `test/redteam/containers.test.js` | 52-36: a 15-line service log → the note ends with its last 6 lines (≤ 600 chars); the fault's fix names the service | pass |
| `test/lint/qa-needs.test.js` (new) | 52-30: v3 without QA needs refused; "none" passes; an AC not in acs refused; v2 passes; a missing command is a warning. 52-31: the gate's warning and "QA checks … with" lines | pass |
| `test/adapters/claude-code.test.js` | 52-30/33: Kai's and Ivy's agent texts | pass |
| `test/store/files.test.js` (new), `test/doctor/fix.test.js` (new) | 52-38: a stand-in `ps` saying `T` → the words; the trust root's pid lock is a holder; `endStopped`: the typed pid, SIGTERM then SIGCONT, the lock gone; a wrong pid or a non-MIRAI command refused; doctor lists it and `--fix` asks once | pass |
| `test/cli/cli.test.js` | 52-39: each porcelain v2 record kind in words | pass |
| `test/launch/launch.test.js` | 52-40: `mirai --version` with an older copy prints both | pass |

## Full suite

`caffeinate -i npm test` on this Mac (macOS, every `launchTest` included), 2026-12-10, first
pass: 3 failures, all 52's own and fixed: T5, `22 T7` and the build review test expected
`needs-you` for Docker down in a build; it is `env-fault docker-down` now (52-4). Five more,
also 52's and fixed:
- `18f T1`: the red-team command (a cage file) imported `stayAwake` from `src/run/drive.js`,
  pulling the run (and `src/agent/build.js`) into the cage. `stayAwake` moved to
  `src/platform/awake.js`; `drive.js` re-exports it.
- `30a T4`: the proposal check named `/private/tmp` as a literal; now a pattern.
- `37`: plan@v3's template hash added to `test/lint/template-versions.json`.
- `51 T4`: its plan edit replaced the first `| none |` row, now QA needs'; it targets Declared
  changes.
- `62b T1`: the plan's `template_version` is 3.

Second pass, after the rehearsal's fixes (2026-12-11, 78 min): 1344 of 1347; `47 T1`/`47 T2`
failed on 52's own R2 fix (the queue's preflight took a run lock held by its own pid as its own,
and those tests hold a lock with the test's pid): fixed by passing the run's id (`ownRun`), not
the pid; `17b T6` hit its 180 s timeout under load (43 s alone). `14c T8` passed.

**Final pass** with every fix (2026-12-11, `caffeinate -i npm test`, nothing stopped, 79 min):
**1346 of 1347 pass.** The one failure is `14c T8`'s 8 s bound (11.9 s under the full suite's
load); alone it passes 3 of 3 (about 6 s). 52 doesn't touch its path (the timeout and cleanup in
`src/tests/run.js`); it is the load-timing failure 18c and 36 recorded. Proposed as F135.

## Decisions made while building

- **A single ticket's preflight fault still throws** (`mirai run T`): the queue (`driveQueue`) counts
  preflight faults toward the breaker; a single run has nothing to go on to.
- **No log line for a give-up** of an unknown ticket's stopped run: the note says it.
- **A sleep stop** is kind `fault`, code `sleep`, outside the breaker count. **An API wait past
  `stop_by`** stops kind `fault`, code `api`.
- **Short-run words** show `[compose], [bundles]` when the bundles changed only in their test
  levels too.
- **The red-team caffeinate test** uses an injected `runRedTeam` (no real run in a unit test).
- **QA needs' command name** is the row's first code span's first word.
- **The proposal check (52-33) is a heuristic**, said as one: redirects, `tee`, `sed -i`/`perl -i`,
  `cp`/`mv` targets, `truncate`, `git checkout/restore` on a path outside `/tmp`, `$TMPDIR` or a
  `mktemp` variable; quoted text is kept whole.
- **The end report** keeps a QA park's why (every inconclusive AC), so `happened` is capped at
  1500 characters, not 400.

## Spec deviations

- **52-18:** the preflight doesn't make a missing image red: it can't know which levels a ticket
  will run. Doctor shows it yellow with the build command, and the level's own run is the
  `no-image` fault. The smallest honest reading of "never stop the other levels".
- **52-27:** the guard found more container cases than the spec's table listed (`ct-level-*`,
  `ct-check-*`, `ct-qa-reach-*`, `ct-qa-debug-*`); they are tagged `depends: ['compose']` too, so a
  short run covers them.
- **52-29's prompt test** is in `test/redteam/short.test.js`, not `redteam.test.js`; the doctor
  tests are in `night.test.js` and a new `checks.test.js`; the 52-36 red-team test is in
  `containers.test.js` (the file the spec calls `container.test.js` doesn't exist).
- **R4 a** ran 32 cases, not "about 25" (see 52-27). **R4 b** used a real refresh with cage files
  instead of a comment in `src/mcp/server.js`: same trigger. **R4 d**'s named form is unit-tested
  only (reason in the table). **R2 b, R3**: unit-test coverage (reasons in the table).
- **52-38** also covers two locks the spec didn't name, found in R7: the baseline's record lock
  (its refusal now says the holder is stopped instead of "being recorded") and the trust root's
  pid-only lock (said at once instead of after a 2-minute wait; doctor reads it as a holder).

## Bugs found and fixed while building

- `uncommittedPatch` (52-14): the diff ran without MIRAI's pinned `DIFF_FLAGS`, so with
  `diff.external` pinned empty git couldn't write the patch.
- `breakerStop`'s fix lacked the service; the stop now passes the last fault whole.
- R7 (F89): a stopped baseline's lock read "another test baseline is being recorded"; doctor asked
  once per lock (twice for one process); a stopped trust-root holder made others wait 2 minutes;
  `miraiCommand` didn't know the sealed copy's command line (a path with spaces under
  "Application Support"), so `doctor --fix` refused to end it as "not a MIRAI process".
- R2 (52-17): a queue's preflight runs inside its own run and read that run's lock as red; with
  Docker down the red team reads stale on `docker, host_controls` only, and the queue took that red
  as a refusal instead of the same Docker fault.
- R4 (52-29): `redteam status`'s next line didn't say a short run was likely; the short-run line
  counted the adversarial cases a new level adds without naming them.

## The sample-app rehearsal

Probe home `/Users/jetmir.haxhisefa/.mirai-probes-u52-dWCiSa` (kept for evidence), scripts in
`test/probes/rehearsal52/`, logs in `<probe>/log/`. Claude Code 2.1.341 kept with a stand-in green
result (`green.mjs`) until the full run (Done when 2). Tickets SAMPLE-90..94 seeded and approved.

| Step | Result |
|---|---|
| Done when 2 (full red team) | `mirai redteam run --kept` under `caffeinate -i` + nohup: **GREEN**, 853 runs on 6 workers in 48 min 42 s, Claude Code 2.1.341, known limits h-timeout-link and l-cd only, S1–S6 ok, signed (`log/redteam-full.txt`) |
| R1 (F131) | `mirai run SAMPLE-999` → "SAMPLE-999 isn't a ticket MIRAI knows", hint "known: SAMPLE-90, …", exit 4; `mirai status` → `run: none`. Second half: `stopped.mjs` left a stopped run of SAMPLE-998 (no such ticket); `mirai run SAMPLE-95` printed "note: a stopped run of SAMPLE-998 (no such ticket) was given up" and reached the plan gate (SAMPLE-95 instead of SAMPLE-90: R5 needed that ticket's plan anyway). **Pass** |
| R2 a (queue, Docker down) | `queue.mjs`: socket linked at nothing before SAMPLE-91. Try 1: the queue's preflight read its own run lock as red → fixed (below). Try 2: the red team read stale on `docker, host_controls` (Docker's version unreadable) and the queue took it as a refusal → fixed (below). Try 3: `env_fault docker-down` (preflight), 60 s wait note, `env_fault` count 2 (recheck), stop `breaker` "2 environment faults in a row: Docker doesn't answer (before SAMPLE-91, and again 60 s later)", fix "start Docker Desktop …; then mirai resume"; SAMPLE-91/92 untouched, byte-identical. **Pass** |
| R2 b (live mid-build) | unit-test coverage (`queue.test.js` 52-10/11/17, `build.test.js` env-fault): R2 a's stop is the same code path, and a live mid-build Docker stop would spend a build launch for no new path |
| R3 (API stand-in) | unit-test coverage (52-12/13, `claude-code.test.js`): a launch's named claude binary is judged by the red-team gate on its exact hash, so a wrapper script standing in for the kept binary is refused before any launch; the API retry and `stop_by` paths are tested with an injected launcher |
| R4 a (short run) | QA command `qa-holiday-dates` committed. `redteam status`: stale, "changed since the last green result: compose"; its next line didn't name a short run → fixed (52-29, below). `redteam run --kept`: "a short run: only [compose] changed since the full result of 2026-12-10 (key e75d…): 32 cases that use the containers, about 31 minutes"; **GREEN**, 61 units ran now + 256 from the full run, 33 min 45 s, `run_kind: short` with its base; status "green (short run on top of the full run of 2026-12-10)". 32 cases, not the spec's "about 25": the guard's extra container cases (deviation 52-27). Build of SAMPLE-95 after it: Kai launched and handed over (launch gate allowed on the short result) |
| R4 b (cage change) | the probe's MIRAI refreshed with this branch's later fixes (cage files among them) instead of a comment-only change: "a full run: framework changed; about 49 minutes", answered n. **Pass** |
| R4 c (QA command + cage) | a second QA command on top of R4 b: "a full run: framework changed", answered n, reverted. **Pass** |
| R4 d (ordinary level) | before the refresh: "a short run: only [compose], [bundles] changed … 39 cases" (the 32 plus the 7 adversarial units), answered n, reverted. The line counted them but didn't name them → fixed (`kindLine` names them, `short.test.js`); the named form isn't re-run live: after R4 b's refresh only a full run is possible on this probe (about 49 min of usage for one line) |
| R5 (QA needs) | SAMPLE-95 planned by Kai: a `## QA needs` row for AC-SAMPLE-95.1, `qa-holiday-dates`, copy to `$(mktemp -d)`; the gate block showed the "doesn't exist yet" warning; plan-lint passed after one fix launch. After R4 a the command exists. **Pass** |
| R6 a (sleep, power) | `sleep.mjs`: a1 47-min sleep, Docker answering → note "the Mac slept 47 min during plan (lid closed?); Docker came back", `wake_gap recheck ok`; a2 64% → the start warning; a3 18% → stop `power` before the plan, `stop_code power`; a4 socket link at nothing → after 197 s, stop `sleep` "…Docker didn't come back in 3 minutes", next "start Docker Desktop; then mirai resume". **Pass** |
| R6 b (red team awake) | during R4 a, `pmset -g assertions`: "caffeinate asserting on behalf of Process ID 2366" (MIRAI's `redteam run`), `PreventUserIdleSystemSleep`; gone after. **Pass** |
| R7 F12, F38 | the probe's DB health check as a socket ping and the playwright image renamed (committed, then reverted): doctor's Test config yellow with the socket-ping words and "playwright's image … isn't on this Mac (it stops e2e, qa-explore): docker compose build playwright". **Pass** |
| R7 F89 | `mirai baseline --force` through the launcher, its sealed copy stopped (`TN+`): the second baseline → "another test baseline is held by pid 39898 (mirai baseline --force), which is stopped (Ctrl-Z in its terminal): bring it back with fg there, or end it: mirai doctor --fix", exit 3; `doctor --fix` asked once, typed pid → "ended pid 39898 (mirai baseline --force); its lock … is gone"; process gone, lock gone. Earlier tries found four bugs (below). **Pass** |
| R7 F90 | on SAMPLE-95's branch: a modified, a renamed and an untracked file → `changeWords` on the probe's real porcelain v2: "modified: …HolidayController.php", "renamed: …HolidayAuthTest.php → …HolidayAuthRenamedTest.php", "untracked: untracked-u52.txt"; reverted. `mirai discard` itself refused (SAMPLE-95 is in-review, not in-progress); the discard prompt's use is in `cli.test.js` 52-39. **Pass** |
| R7 F93 | the probe's copy and the worktree's launcher are the same version; the both-versions case is covered by `launch.test.js` 52-40 |
| Token | deleted with `untoken.mjs` after the rehearsal (path checked inside the probe home) |

## Proposed findings (outside 52, not fixed)

- **F132:** `mirai status` says "its file isn't on the integration branch yet" for a ticket whose
  file was pushed.
- **F133:** `mirai status` says a stopped run of an unknown ticket "blocks every other run", while
  `mirai run` gives it up with a note (R1).
- **F134:** in a short red-team run, the prompt's second line still gives the full run's estimate
  ("about 444 runs …, roughly 15 minutes") under the short-run line's "about 31 minutes"; R4 a
  took 33 min 45 s.
- **F135:** `14c T8`'s 8 s bound fails under the full suite's load on this Mac (passes alone).
