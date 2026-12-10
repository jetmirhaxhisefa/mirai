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

The full suite runs again after these fixes and the rehearsal; its result is added here before
the PR leaves draft.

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
- **52-38** also covers two locks the spec didn't name, found in R7: the baseline's record lock
  (its refusal now says the holder is stopped instead of "being recorded") and the trust root's
  pid-only lock (said at once instead of after a 2-minute wait; doctor reads it as a holder).

## Bugs found and fixed while building

- `uncommittedPatch` (52-14): the diff ran without MIRAI's pinned `DIFF_FLAGS`, so with
  `diff.external` pinned empty git couldn't write the patch.
- `breakerStop`'s fix lacked the service; the stop now passes the last fault whole.
- R7 (F89): a stopped baseline's lock read "another test baseline is being recorded"; doctor asked
  once per lock (twice for one process); a stopped trust-root holder made others wait 2 minutes.

## The sample-app rehearsal

Probe home `/Users/jetmir.haxhisefa/.mirai-probes-u52-dWCiSa` (kept for evidence), scripts in
`test/probes/rehearsal52/`, logs in `<probe>/log/`. Claude Code 2.1.341 kept with a stand-in green
result (`green.mjs`) until the full run (Done when 2). Tickets SAMPLE-90..94 seeded and approved.

| Step | Result |
|---|---|
| R1 (F131) | `mirai run SAMPLE-999` → "SAMPLE-999 isn't a ticket MIRAI knows", hint "known: SAMPLE-90, …", exit 4; `mirai status` → `run: none`. **Pass.** The "then SAMPLE-90 starts" half waits for the token |
| R6 a (sleep, power) | `sleep.mjs`: a1 47-min sleep, Docker answering → note "the Mac slept 47 min during plan (lid closed?); Docker came back", `wake_gap recheck ok`; a2 64% → the start warning; a3 18% → stop `power` before the plan, `stop_code power`; a4 socket link at nothing → after 197 s, stop `sleep` "…Docker didn't come back in 3 minutes", next "start Docker Desktop; then mirai resume". **Pass** |
| R7 F12, F38 | the probe's DB health check as a socket ping and the playwright image renamed (committed, then reverted): doctor's Test config yellow with the socket-ping words and "playwright's image … isn't on this Mac (it stops e2e, qa-explore): docker compose build playwright". **Pass** |
| R7 F89 | `mirai baseline` stopped (state `Ts+`); first try: the second baseline said "being recorded" and doctor asked twice → fixed (above); second try stopped it while it held the trust-root lock → fixed (above). Rerun after the token step |
| R7 F93 | the probe's copy and the worktree's launcher are the same version; the both-versions case is covered by `launch.test.js` 52-40 |
| R2, R3, R4, R5, R6 b, R7 F90, Done when 2 | wait for the token copy |
