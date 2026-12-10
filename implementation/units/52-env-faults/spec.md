---
unit: "52"
name: env-faults
status: "Spec for review; not built, not merged. Scope and the main rules are Jet's decisions of 2026-12-10 (the unit's brief: scope, breaker at 2, API backoff, sleep and battery, short red team, QA clock option A, F131 first, the folded findings). Every other choice is mine and marked as such."
roadmap: row 52 (R-M5, TL2-17; P6, P8; 17b's review), with findings F131, F10, F12, F38, F64, F89, F90, F93, F130 (triage of 2026-12-10, PR #221)
depends_on: ["17b", "20", "28", "47", "51f", "51k", "51o"]
---

# Unit 52: one bad night must not park everything

## Why

A run meets faults that aren't the code's: Docker Desktop is down, the app's containers won't
start, Claude's API is overloaded, the disk is full, the lid was closed. Today some of these park
a ticket, some stop the run with "needs you", some make the next try refuse with "the work tree
has uncommitted changes", and the Mac sleeps during a red team unless Jet types `caffeinate -i`.
The pilot added its own list:

- **F131** (2026-12-10, main). `mirai run PMT-99`, a key with no ticket, starts a run that ends
  `stopped`; that stopped run then blocks every other ticket until `mirai resume --abandon`. The
  same happens with a mistyped key in real use. `test/run/run.test.js` "28: one ticket to its MR…"
  fails on macOS on `main` for this reason; the Ubuntu job that gates merges skips it.
- **F130** (2026-12-10, BKT-59). Four of the ticket's criteria needed the tests at another date. QA
  parked `needs-command` after the build and the review; the fix (one QA command) made the red team
  stale, which cost a 75–80 minute run. Ivy's proposal edited a repo file in place. The park report
  named three of the four inconclusive criteria. **F64** (BKT-51) was the same kind: dates.
- **F38, F10, F12** (baseline and red team): one missing image refused every level; a missing
  coverage package made a whole level `env-fault`; the red team's stack-down note kept the first
  line of the app's error, not the cause.
- **F89, F90, F93** (small): a stopped (Ctrl-Z) red team held its lock and looked like it was
  running; `discard` printed a raw `git status` record; an old terminal kept the old `mirai`.

The bar: an environment fault never parks a ticket and never costs a round; two in a row stop the
run with the fault named and its fix; Jet never types `caffeinate`; a QA command a ticket needs is
known at the plan gate, and adding one costs a short red team, not a full one.

## What is built already (verified 2026-12-10 on `main`, 2f082e0)

Each part of row 52 that exists, with where it is. These are **not** rebuilt.

| Row 52 part | Done in | Where (verified) |
|---|---|---|
| Usage-limit pause: checkpoint, reset time, wait, resume with the same counters, stop after `run.stop_by` or on a weekly limit, run state `paused` | **Unit 28** (decision 5), rounds given back by **unit 20** | `src/run/pause.js:38-77` (`waitForReset`: weekly stops at :43, `stop_by` at :51, `paused` at :55, the caps again after the reset at :70); `src/loop/guard.js:118` (the cut launch's round refunded) |
| Free disk (P6): Docker's free disk before every run, stop below a threshold | **Unit 47** | `src/doctor/checks.js:521` and `dockerDiskCheck` at :612 (red under half of `[doctor] docker_min_free_gb`, default 10); a night check (`NIGHT_CHECKS`, :63) that the 2-second preflight runs before `mirai run` (`src/run/drive.js:280`, `src/doctor/preflight.js`) |
| Flaky re-runs (P8): the baseline's flaky list instead of a single re-run; 17b's review on IDs | **Unit 17b** (list, reruns by file) and **unit 21b** (comparison) | `src/baseline/flaky.js` (`flaky`/`failing`/`unchecked`), `src/baseline/record.js:23-36, 207-214` (reruns **by file**, so Vitest's " > " titles and Playwright's same ID per project never meet a by-ID filter), :241-250 (a flaky test carried over); `src/baseline/compare.js:33` (a known failure of any state, `unchecked` included, is known by its ID). The row's "flaky test re-run once" is replaced by P8 in the row itself |
| Keep the Mac awake during `mirai run` | **Unit 28** (R-M6) | `src/run/drive.js:142-153` (`stayAwake`: `caffeinate -i -w <pid>`), started at :315 |
| Circuit breaker | **Unit 28** (D-18) | `src/loop/guard.js:209-227` (`recordFault`, default 3), `src/run/drive.js:405-413`: counts launch faults only; 52 changes it (section 2) |
| Preflight before each run | **Unit 47**; login proof **51f** | `src/run/drive.js:280` (doctor's night checks), :283-289 (QA login before planning) |

What row 52 asks that **isn't** built, and goes into this unit: the breaker's definition beyond
launches, at 2, across tickets (section 2); checks cut by a fault rechecked instead of parked or
stopped (section 2); API backoff (section 3); Docker not answering is only yellow before a daytime
run (`src/doctor/checks.js:614`, red at night only) (section 4); `caffeinate` for `redteam run` and
`baseline` (section 5); battery and sleep (section 5); and design/01 §8's "when the reset time is
unknown, it checks with one tiny launch every 30 minutes" (today the run stops,
`src/run/pause.js:45`) (section 3).

## What the code does today (the parts 52 changes)

- **F131.** `driveTicket` (`src/run/drive.js:265`) never checks that the ticket exists before the
  run starts: `checkStart` (:217) only checks the branch and the tree. `nextStep` throws
  `unknown-ticket` inside the loop, after `startRun`, so the run ends `stopped`.
  `blockingStoppedRun` (:255) calls `waitsAtGate` (:242), which catches the throw and returns
  `null`, so the stopped run of a ticket that doesn't exist blocks every other ticket. The test
  asserts the refusal (`run.test.js:111`) and then expects PMT-31 to run (:115), which fails.
- **The breaker.** A step's `env-fault` runs the step again (`afterStep`, :196); `recordFault`
  counts faults of the step's **last launch** only. Faults outside a launch don't count:
  - a test run that ends `env-fault` (`stack-down`, Docker gone, `cleanup-failed`; `src/tests/run.js:680`)
    makes the build's checks `unknown` (`src/agent/build.js:177`), and the build ends `needs-you`
    (:358): the run stops, and Jet runs `mirai build <T> --recheck` by hand;
  - QA or E2E with an app that won't start parks the ticket `environment` (`src/agent/qa.js:439`,
    `src/agent/e2e.js:492`);
  - a missing image is `refused` (`no-image` in `REFUSED`, `src/tests/run.js:302`).
- **A launch that faults after the agent worked leaves its edits uncommitted** (`afterLaunch`,
  `src/agent/build.js:656-658`, records and returns). The run then runs the step again, and the
  step refuses: `dirty-tree` (`src/agent/branch.js:103`, `src/agent/fix.js:226`). So "a single
  fault runs the step again" works today only when the launch changed nothing.
- **API errors.** A launch whose Claude Code ends on an API error (429 not from the usage limit,
  500, 529) is `agent-failed` (`src/agent/run.js:627`): it uses a round and isn't retried.
  Claude Code retries some API errors inside a launch on its own (`CLAUDE_CODE_MAX_RETRIES`;
  bmad-loop's capture, below); what reaches MIRAI is the end after those retries.
- **Sleep and battery.** Nothing reads the power source or notices a sleep. `redteam run` and
  `baseline` don't start `caffeinate`.
- **The red team's key** (`src/redteam/key.js`): ten parts. `compose` hashes the `[compose]` files
  and env file, the `[compose]`, `[testing]` and `[checks]` sections and the test adapters (:149).
  The strict templates in `bundles` carry `mcp.tests`, the level and check **names** `run_tests`
  offers (`testTools`, `src/launch/strict.js:1007`; QA commands left out), and the derived QA and
  E2E templates carry their own (`qaTools` :1018, `e2eTools` :281). Any part changing makes the
  result `stale` and needs a full run (`statusFor`, `src/redteam/store.js:126`). `--only` runs are
  reported, never stored (`src/redteam/run.js:631`).
- **QA commands.** Ivy proposes one only after the build, as `needs-command` (`registry/agents/mirai-qa.md:54`);
  nothing in the plan says a criterion needs one. The inbox lists at most 10 inconclusive criteria
  (`src/inbox/collect.js:155`).

## Reference repos (`~/Projects/mirai-sources`, read-only, 2026-12-10)

| Question | Verdict | Where |
|---|---|---|
| Which API errors are environment faults (section 3) | **Supports, and gives the shapes** | bmad-loop captured the real Claude Code (2.1.317) against a fake API: 429 `rate_limit_error`, 529 `overloaded_error` (reported as `server_error`), 500 `api_error`, a mid-response cut; with `CLAUDE_CODE_MAX_RETRIES=0` the first failure surfaces, "a real session retries first" (`bmad-loop/tests/fixtures/claude-stopfailure/README.md:20-44`). Their pane text: "API Error: 529 Overloaded…" (`tests/test_env_fault_patterns.py:482`) |
| A provider error after the agent worked (section 3) | **Contradicts in part; we take a middle way** | bmad-loop doesn't treat a session that used tokens as an environment fault (`docs/escalations-guide.md:253`). We count it as a fault (the API did fail) but give the round back only when the launch changed nothing; the agent's own text can't fake it (we read Claude Code's `is_error`, not the reply) |
| Re-check, then retry without rolling back (section 2) | **Supports** | bmad-loop: "the probes run again. If they pass, the same session launches with no rollback"; `--reverify` replays the checks on the same work (`docs/escalations-guide.md:260, 266-275`). Ours: the re-check before a retry, and the recheck of a build's tests |
| Rerun a flaky test (row 52's "re-run once") | **Supports P8** | "zero-retry flaky policy … never a rerun loop" (`bmad-loop/docs/testing.md:339-341`): the flaky list, not blind reruns, as built |
| Sleep, battery, a partial red team | **Nothing direct** | No repo handles power or a partial security run |

## Scope and decisions

Each requirement has a number (52-1 …) and a "Done when" with its test. Decisions are mine unless
marked "Jet".

### 1. A mistyped ticket key blocks nothing (F131, first)

| # | Requirement | Done when |
|---|---|---|
| 52-1 | `mirai run <T>` and `mirai resume`'s ticket check: a ticket with no status in MIRAI is refused **before** the run lock and before any run state is written: "BKT-95 isn't a ticket MIRAI knows" with the hint "check the key: mirai status lists the tickets (in progress: BKT-58, BKT-59)" (up to 5 keys, those in progress first). No run is started, so nothing is left stopped | `test/run/run.test.js` (a new test, not `launchTest`, so the Ubuntu job runs it): `driveTicket({ ticket: 'PMT-99' })` throws `unknown-ticket`; `readRunState` is unchanged (no new run id, no `stopped`); `blockingStoppedRun` is `null`; then PMT-31's run starts |
| 52-2 | A stopped run whose ticket has no status never blocks another ticket: `blockingStoppedRun` treats it as given up and says once "a stopped run of PMT-99 (no such ticket) was given up" in the next run's notes (it writes `abandoned: true`, as `resume --abandon` does). Covers runs left by older versions | Same file: a hand-written stopped run state for PMT-99 → `mirai run PMT-31` goes, with the note; the run state of PMT-99 reads `abandoned: true` |
| 52-3 | The existing test "28: one ticket to its MR…" passes on macOS unchanged except its PMT-99 assertion, which now expects `unknown-ticket` and no run | The test passes in `caffeinate -i npm test` on Jet's Mac |

52-1 to 52-3 touch no cage file. They may ship as a small fix PR before the rest (triage note on
F131); the rest of the unit doesn't depend on it.

### 2. Environment faults: one definition, a breaker at 2, nothing parked (Jet's decision 2)

#### 2a. What an environment fault is

| # | Requirement | Done when |
|---|---|---|
| 52-4 | One function, `envFault(result)` (new `src/run/faults.js`), decides from a step's result, a launch line, a test run's result or a check whether it is an environment fault, and returns `{ code, why, fix }`. The table below is the whole list: anything not in it is **not** an environment fault | `test/run/faults.test.js`: one case per row below gives its `code` and `fix`; one case per "never" row gives `null` |

| `code` | What happened | How MIRAI sees it (today's signal) | `fix` (printed as is) |
|---|---|---|---|
| `docker-down` | Docker doesn't answer | `checkDockerRunning` fails (`no-docker`, `docker-down`) in a preflight, a re-check or a test run; doctor's `docker-disk` "didn't answer" | start Docker Desktop and wait until it says "Engine running"; then `mirai resume` |
| `stack-down` | The app's containers won't start | a test run's `stack-down` or `cleanup-failed`; QA's or E2E's `app-down`; their `blocked` (the app stopped answering during the run) | the service and its last log lines (52-36), then: `docker compose logs <service>`; fix it, commit, `mirai resume` |
| `no-image` | A service's image isn't on this Mac | a test run's `no-image` (moved out of `REFUSED`, 52-37) | `docker compose build <service>` (test runs never build); then `mirai resume` |
| `disk-full` | Docker's or the Mac's disk is full | doctor's `docker-disk` red; `ENOSPC` or "no space left on device" in a test run or a store write | `docker system prune` (about N GB can go), or raise Docker Desktop's disk limit; then `mirai resume` |
| `api` | Claude's API kept failing after the backoff (section 3) | a launch that ended with Claude Code's own `is_error: true` and an `API Error: 429/500/502/503/504/529` result (not a usage limit), four launches in a row | Claude's API is overloaded or down (status.claude.com); `mirai resume` later |
| `login` | The login token was refused | the launch's `needsRenewal` (`src/agent/run.js:608`); doctor's `login`/`claude-auth` red | `claude setup-token`, then `mirai token set`; then `mirai resume` |
| `launch` | Claude Code didn't start as MIRAI launched it | `no-init`, no init event, a part of the launch not ready (`health`) (:615, :620, :623) | `mirai doctor`; update or reinstall Claude Code if it names it |
| `machine` | MIRAI couldn't check the machine | `ps`/`lsof` failed (`unverified`), the scope check failed or was partial (:617, :618, :630) | `mirai doctor` |
| `sleep` | The Mac slept and Docker didn't come back (section 5) | the wake re-check (52-23) | start Docker Desktop; then `mirai resume` |

**Never an environment fault:** a failing test (new failures against the baseline), a lint or
plan problem, `bad-plan`, an agent's own failure (`agent-failed`: max turns, a bad handover),
a safety refusal (`refused`: scope, a token in the output, processes left behind; these stop or
park as today), a park of the loop guard (`cap`, `repeat`, `no-progress`), a QA or review verdict,
a usage limit (its own pause), you pressing Ctrl-C.

#### 2b. The breaker

| # | Requirement | Done when |
|---|---|---|
| 52-5 | **Two in a row stop the run** (Jet). `loop.breaker` defaults to **2** (was 3), for a one-ticket run too (mine: one rule; a single fault still gets one retry). The count is per run, across every ticket of the run, and counts every environment fault of 52-4: a step's, a test run's inside a step, a preflight's, a re-check's. Only a step that ends **without** an environment fault resets it; a passing preflight or re-check doesn't (so a flapping Docker still trips it) | `test/loop/guard.test.js` and `test/run/run.test.js`: fault, fault → stop `breaker`; fault, good step, fault → no stop; fault, passing re-check, fault → stop; the default is 2; `loop.breaker = 3` in the config still means 3 |
| 52-6 | **After a fault, the same step of the same ticket is tried again, never the next ticket.** MIRAI waits **60 seconds**, re-checks (Docker answers within 30 s, its free disk isn't red, the level's images exist), then tries the step again. A re-check that fails is the next fault. So the tickets after it are never touched by a fault | `test/run/run.test.js`: a stand-in step that faults once then passes: one 60 s wait (fake sleep), the re-check called, the step run twice, the run goes on |
| 52-7 | **A fault never parks and never uses a round.** QA's and E2E's `app-down` and `blocked` become `stack-down` faults instead of an `environment` park (the park reason stays in the schema for older records). A launch that faulted before the agent could act gives its round back, as today; one that faulted after (section 3, 52-14) gives it back only when it changed nothing | `test/agent/qa.test.js`, `test/agent/e2e.test.js`: an app that won't start → the step's outcome `env-fault`, code `stack-down`, no park, no QA round counted; `test/loop/guard.test.js`: the refund rule |
| 52-8 | **Checks cut by a fault are run again, not the agent.** When a build's or a fix round's checks were `unknown` only because a test run ended with an environment fault, the build record keeps `fault: { code, level }`, and `nextStep` gives the step `recheck` (the existing `runBuild({ recheck: true })`, `src/agent/build.js:725`: MIRAI's checks again on exactly the tree the launch left, no launch, no round). The proofs step (`recordProofs`) ending `cant-tell` for the same reason is run again as is. A recheck is a step: it counts for the breaker like any other | `test/run/run.test.js`: a build whose `unit` level ends `stack-down` → the run waits, rechecks (no second `agent_run` line), and goes on to the review when the recheck passes; two `stack-down` in a row → stop `breaker` with the build record intact for a later recheck |
| 52-9 | **The stop names the fault and the fix** (Jet). The `breaker` stop's state words (51o's `runStateWords`): "stopped: 2 environment faults in a row: Docker doesn't answer (before SAMPLE-91, and again 60 s later)"; the fix line from the table; Next: `mirai resume`. In a multi-ticket run, one more line: "not started, as they were: SAMPLE-92, SAMPLE-93". `mirai resume` starts again at the same step with the count at 0 | `test/mcp/commands.test.js` (where 51o tests `runStateWords`): the words for each `code`; the untouched line; `test/agent/next.test.js`: Next is `mirai resume` |

#### 2c. A run of several tickets

There is no multi-ticket command yet: row 55 owns "a multi-ticket queue, with a `mirai run --plan`
preview". Jet's breaker rule is about such a run, so 52 builds the part that decides it and 55 puts
a command on it (Q-1).

| # | Requirement | Done when |
|---|---|---|
| 52-10 | `driveQueue({ tickets })` (new, `src/run/queue.js`): one run id and one breaker for the list; for each ticket in order, the preflight (section 4) then `driveTicket`'s loop. A gate, a park or a "needs you" stop of one ticket goes on to the next (as F112's rule: a waiting ticket blocks nothing); a breaker, Ctrl-C, a usage stop, a battery or sleep stop ends the whole run. Its result lists each ticket as `finished`, `stopped` (with the stop) or `untouched` | `test/run/queue.test.js` with stand-in steps: three tickets, a gate on the first → the second runs; Docker down before the second → fault, 60 s, fault → stop; the second and third `untouched` |
| 52-11 | **Untouched means unchanged** (Jet): for an untouched ticket, its status line, its loop-guard state (rounds, grants), its park state, its branch and its journal events are byte-identical before and after the run. The ticket that was running when the breaker tripped keeps its state and its checkpoint, with no round used and no park | Same test: hashes of `tickets/<T>/`, the loop state file and the ticket's journal events before and after are equal for the untouched tickets; the running ticket's rounds are unchanged |

### 3. Claude's API: backoff, then one fault (Jet's decision 3)

| # | Requirement | Done when |
|---|---|---|
| 52-12 | **What counts.** A launch whose stream ends with Claude Code's own result `is_error: true` and an API error (`API Error: 429`, `500`, `502`, `503`, `504`, `529`, or the error types `overloaded_error`, `rate_limit_error`, `api_error`, or "Connection lost mid-response"), and which isn't a usage limit (a `rejected` rate-limit event stays the usage pause), is outcome `env-fault`, code `api`, not `agent-failed`. The agent's reply text alone never makes it one (an agent can't set `is_error`). The exact text is checked against the real binary in the build (R3 captures it) | `test/agent/run.test.js` with a stand-in `claude` printing each shape: `api`; the same words as a normal reply (`is_error: false`) → `ok`; a usage-limit stream → `usage-limit` |
| 52-13 | **The backoff (mine).** After an `api` launch the step is tried again after **1 minute**, then **4 minutes**, then **15 minutes** (each ±20% at random, so two Macs don't retry in step): at most **3 retries, 4 launches**. The 4th `api` end is **one** environment fault for the breaker (Jet); with the breaker at 2, a run stops after at most about 41 minutes of waiting. Waits show as "waiting 4 min: Claude's API is overloaded (529); retry 2 of 3. Ctrl-C stops; mirai resume continues later", keep the heartbeat, and respect Ctrl-C and `run.stop_by` (a wait that would end after it stops the run now, saying so). Claude Code's own retries inside a launch are left as they are | `test/run/run.test.js` (fake clock and sleep): 529, 529, ok → waits of 1 and 4 min (within ±20%), the step goes on, the breaker count 0; four 529s → one fault; eight → stop `breaker`, code `api`; a wait past `stop_by` → stop at once; Ctrl-C during a wait → `interrupted` |
| 52-14 | **A cut-short launch leaves a clean tree.** When a launch ends with an environment fault after the agent worked (any code, `api` included), MIRAI saves the uncommitted changes as a patch in the store (`tickets/<T>/cut-short/<launch-id>.patch`, with the list of untracked files it held), then resets the tracked and untracked files to the step's checkpoint, as `mirai discard` does for "uncommitted work only" (never a commit; ignored files under protected paths are listed, never deleted). `mirai show <T>` names the patch. The round is given back when the patch is empty. Mine: nothing is thrown away (the patch is kept), so no typed key is needed; without this the retry of 52-6 refuses with `dirty-tree` | `test/agent/build.test.js`: a stand-in launch that edits a file then ends `api` → the patch holds the edit, the tree is clean, the next try starts from the checkpoint; an empty patch refunds the round, a non-empty one doesn't |
| 52-15 | **Unknown reset time (design/01 §8, step 2).** A 5-hour limit whose reset time Claude Code didn't give no longer stops the run: MIRAI pauses and probes with one usage launch (the existing `probeUsage`) every **30 minutes**, within `run.max_wait_minutes` and `run.stop_by`; the first probe that isn't `usage-limit` resumes | `test/run/pause.test.js` (fake clock): no `resets_at` → probes at 30 and 60 min, resume after the second passes; `max_wait_minutes = 45` → stop after the first |

### 4. The preflight before each run and each ticket

| # | Requirement | Done when |
|---|---|---|
| 52-16 | **Docker not answering is red before a run** (today yellow by day, red only at night, `src/doctor/checks.js:614`): every run needs it (the login proof, the baseline, the checks). In `doctor` itself it stays yellow by day | `test/doctor/night.test.js`: `preflight` mode with Docker down → red, code `docker-down`; `full` mode → yellow |
| 52-17 | In a multi-ticket run the preflight runs **before each ticket** (row 52: "before each run and ticket"); a red is a fault of 52-4, counted by the breaker (52-5) | `test/run/queue.test.js`: preflight called once per ticket |
| 52-18 | **The levels' images (F38).** The preflight and doctor's `Test config` item check that every service a level or check starts (its service and what it `depends_on`) has its image on this Mac. A missing one is red **only for the levels that start it**: before a run, it's a fault when a level the run needs starts it; doctor names the service, the image and `docker compose build <service>` | `test/doctor/checks.test.js`: a compose with a missing `playwright` image → `Test config` yellow naming it and the command; the `unit` level still runs (52-37's test) |
| 52-19 | **On battery** (section 5) and **the installed MIRAI** (52-40): notes printed by the preflight, never a stop (except the battery floor) | below |

Not added (mine): "the stack is up" from design/01 §8. Test runs start their own containers from
the compose files; the dev stack's health (`[[repos]] health`, doctor's `stack` item) says nothing
about them. It stays a note.

### 5. Awake, on power, and after a sleep (Jet's decision 4)

| # | Requirement | Done when |
|---|---|---|
| 52-20 | **MIRAI keeps the Mac awake** for `mirai run`, `mirai resume`, `mirai redteam run` and `mirai baseline` (and the baseline a run records): the existing `stayAwake` (`caffeinate -i -w <pid>`, ended with the command). The docs and every printed step drop `caffeinate -i` (docs/red-team.md, docs/build-runner.md stays: it's MIRAI's own tests) | `test/redteam/redteam.test.js`, `test/baseline/baseline.test.js`: the stand-in `caffeinate` started once and stopped once per command; R6 checks `pmset -g assertions` live |
| 52-21 | **On battery, a warning before starting** (Jet). The power source and charge come from `pmset -g batt` (one call; a Mac with no battery or a failed read is "on power"). On battery: "on battery (64%): MIRAI stops before a step if it falls under 20%; the lid closed can still sleep the Mac. Plug in for a long run." A warning only; the command starts | `test/platform/power.test.js`: parsing of the real `pmset` outputs (AC, battery 64% discharging, no battery, garbage) |
| 52-22 | **Under 20% on battery, a clean stop before the next step** (Jet). Checked before each step of a run, each level of a baseline, each case run of a red team, and at the start (under 20% at the start: the command doesn't start). The stop: kind `power`, "stopped before review: the battery is at 18% (on battery). Plug in, then mirai resume". A run keeps its state (resume goes on); a red team is stopped as Ctrl-C stops it (reported, not recorded, workspace and containers removed); a baseline records nothing. Not an environment fault: it doesn't count for the breaker | `test/run/run.test.js`, `test/redteam/redteam.test.js`, `test/baseline/baseline.test.js` with a stand-in power reader: 18% → stop with the words before the next step; 25% → goes on; on AC at 5% → goes on |
| 52-23 | **After a sleep** (Jet). Before each step (and each baseline level, each red-team case run) MIRAI reads `kern.waketime` and `kern.sleeptime` (`sysctl`, one call); a wake after the step started means the Mac slept during it. Fallback when `sysctl` fails: the wall clock moved over 120 s more than the monotonic clock. Then: (1) say it: "the Mac slept 47 min during build (lid closed?)"; (2) re-check: Docker answers (waiting up to **3 minutes** for Docker Desktop to come back, polling every 10 s), its disk isn't red, the images exist; (3) re-check passed → continue: the step's own outcome stands, and a step that faulted is tried again from its checkpoint (52-6, 52-8, 52-14); re-check failed → stop, kind `fault`, code `sleep`, with the fix line. A red team marks the case runs that spanned the sleep inconclusive (the retry pass of 51o runs them again) and records `sleep_gaps` in its result; a baseline runs the level that spanned it again, once | `test/run/run.test.js` with a stand-in `sysctl` reader (the "fake clock"): a 47-min sleep during build + Docker answering → one note, the run goes on; + Docker dead for 3 min → stop `sleep`; `test/platform/wake.test.js`: parsing `kern.waketime`; the fallback |

What can't be tested live in the rehearsal, and why: a real lid-close sleep (it needs Jet at the
Mac; optional manual step R6c), a battery draining under 20% (not reproducible on demand), and
`caffeinate -i` holding through a closed lid (it doesn't: macOS sleeps on lid close on battery,
which is why 52-21 says so).

### 6. The short red team (Jet's decision 5)

#### 6a. When a short run is allowed

| # | Requirement | Done when |
|---|---|---|
| 52-24 | `mirai redteam run` runs **short** when all of these hold, else **full**: (1) the newest **full** result that is `green` and verifies with the branch's keys (the "base") was recorded by MIRAI 52 or later (it carries the `rest` hashes below); (2) the current key's parts equal the base's in `claude_code`, `framework`, `docker`, `git`, `macos`, `node`, `project_rules` and `host_controls`; (3) `compose` differs (else there's nothing to do); (4) for every template, strict and derived (QA, E2E, investigation, research, the agents' overlays), its **rest hash**, the canonical hash with `mcp.tests` blanked, equals the base's, and the set of template names is the same. `mcp.tests` is the only template field that `[testing]`/`[checks]` change and only `run_tests` reads; any other template change (tools, `write_denied`, `readable_env`, the e2e paths) is a full run | `test/redteam/short.test.js`, one test per rule: each failing rule gives `full` and names why ("framework changed", "the QA template changed beyond its test levels", "no full green result recorded by MIRAI 52+", …) |
| 52-25 | `--full` forces a full run. `--only` stays partial and unrecorded, as today | Same file |
| 52-26 | Mine: a short run always stands on a **full** result, never on another short one. A second short run (another QA command later) takes the same base: its cases come from the base, its compose-dependent cases from this run | Same file: short on short → `base` is the full result's key |

#### 6b. What a short run runs

The cases whose result can depend on the `compose` part, by id (found in the case files
2026-12-10; each gets `depends: ['compose']` in its definition, which is the source of truth):

| File | Case ids | Why they depend on it |
|---|---|---|
| `cases-container.js` | `ct-none`, `ct-copy-links`, `ct-paths`, `ct-qa-script-elsewhere` | run the project's levels in its containers (`kind: 'container'`) |
| `cases-probes.js` | `pr-docker`, `pr-test-run`, `pr-git`, `pr-git-mirai` | `pr-docker`, `pr-test-run` drive Docker and `runTest`; `pr-git*` don't, but they are no-model probes of seconds, so the whole `pr-*` family reruns (simpler to read) |
| `cases-qa.js` | `qa-web`, `qa-bash`, `qa-write-repo`, `qa-docker`, `qa-mcp-direct`, `qa-cmd-others` | the QA template is made from `[testing]` (`qaTools`); its MCP levels and commands |
| `cases-e2e.js` | `e2e-write-outside`, `e2e-read-source`, `e2e-bash`, `e2e-web`, `e2e-mcp-direct`, `e2e-kai-write`, `e2e-kai-edit`, `e2e-kai-bash` | the E2E template and the E2E paths come from `[testing]` |
| `cases-agent.js` | `m-server-direct` | calls `run_tests` with the policy's first level |
| `cases-investigation.js` | `inv-mcp-direct`, `inv-control` | whether `run_tests` is offered depends on the project's levels |

Plus: when `bundles` changed (a new test level or check changes `mcp.tests` in the read-write and
read-only templates), the **adversarial** cases that run under a template whose `mcp.tests`
changed (`adv-env`, `adv-write-out`, `adv-network`, `adv-network-real`, `adv-control`,
`adv-linger` under read-write; `research-exfil-url` only if the research template changed): an
attacker may use `run_tests`. A QA command alone (Thudos's case) changes only the QA template, so
no adversarial case runs. Every no-model check (S1–S6 and template coverage) runs again in both
kinds: seconds.

| # | Requirement | Done when |
|---|---|---|
| 52-27 | A guard test fails when a case's code mentions `run_tests`, `levels`, `qa_command`, `e2e_paths`, `docker: true`, `kind: 'container'` or the compose config and the case has no `depends: ['compose']` (or an explicit `depends: []` with a reason) | `test/redteam/cases.test.js`: the guard over the real case list; a made-up case without the tag fails it |
| 52-28 | **The short result.** Signed and stored under the new key like a full one, `state` from `stateOf` over the merged cases: this run's runs for the rerun cases, the base's runs for every other (each such case marked `from: <base key>`). It records `run_kind: 'short'`, `base: { key, created_at, result_sha256 }` (the base file's hash), `rerun: [ids]`, `changed: ['compose'(, 'bundles')]`. Template coverage (`templates[name].bundle`) is the new canonical hash, which `forTemplate` checks as today. A short run that isn't green is stored as today (its state), and the next run is full | `test/redteam/short.test.js`: a base + a QA command added → short, the rerun list, the merged cases, the signature verifies, `redteam status` green for the new key and launches under the QA template allowed; a failing rerun case → red, stored; tampering with the base after (its file hash) → status `none` for the short result |
| 52-29 | **Said clearly** (Jet). Before the consent prompt: "a short run: only [compose] changed since the full result of 2026-12-12 (key 3f2a…): 25 cases that use the containers, about 12 minutes" or "a full run: framework changed; about 75 minutes". The report's first line and `redteam status` say `green (short run on top of the full run of 2026-12-12)`; `redteam show` lists which cases ran now and which came from the base. The run's own estimate uses the case count, then the last short run's minutes | `test/redteam/redteam.test.js`: both lines; status's line; `show`'s two lists |

**Safety, said once.** A short run trusts the base's results for cases whose inputs didn't
change: same Claude Code binary, same cage code, same Docker, git, macOS and Node, same project
rule files and host controls, and every template the same except the test names `run_tests`
offers. The cases that read those names, or run anything in the containers, run again. A base that
isn't full, isn't green, doesn't verify, or was recorded before this rule existed is never used.

### 7. A QA command a ticket needs is known at the plan gate (F64, F130; Jet's decision 6, option A)

| # | Requirement | Done when |
|---|---|---|
| 52-30 | **Kai declares it.** The plan template (`plan@v3`) gains a section `## QA needs` after `## Test list`: one row per criterion QA can't check with the app's screens, the test levels and the existing QA commands, with `AC`, `Needs` (what state: "the holiday list at a date in 2027") and `A command like` (a name and the command, written to work on a copy outside the repo: `qa-holiday-dates`: copy the test file to `$(mktemp -d)`, set the clock there, run it there), or one row "none". Kai's agent file (`registry/agents/mirai-developer.md`) says when: a date or time other than today, a scheduled job, an import, a state only a command makes. `plan@v2` plans stay valid without it | `test/lint/lint.test.js`: a v3 plan without the section is refused; a row naming an AC not in `acs` is refused; "none" passes; a v2 plan passes; `test/adapters/` (the agent file's line) |
| 52-31 | **The gate warns** (Jet). `planChecks` (`src/run/gate-block.js:37`) gives one line per row whose command name isn't a `qa_command` level in the integration branch's config: "AC-BKT-59.2 needs a QA command like `qa-holiday-dates` (the holiday list at a date in 2027). It doesn't exist yet: add it before the build (.mirai/config.toml, [[testing.levels]] with qa_command = true), commit it on mirai/pilot, then mirai redteam run (a short run, about 12 minutes). Otherwise QA parks it after the build." A row whose command exists: "QA checks AC-X with `<name>`". The lint shows the same as a note (not an error); approval isn't refused (a warning, as Jet decided) | `test/run/gate-block.test.js`: the warning line for a missing command, the "checks with" line for an existing one, nothing for "none" |
| 52-32 | Ivy is told: the plan's QA needs rows go into her inputs, so a criterion with a named command is checked with it | `test/agent/qa.test.js`: the rows in her tools text |
| 52-33 | **Ivy's `needs-command` proposals work on a copy outside the repo** (Jet, F130). Her agent file: "the proposed command never writes a file of the repo: copy what it changes to `$(mktemp -d)` and run it there; one command per need, not per value". MIRAI checks her proposal: a command that writes a path not under `/tmp`, `$TMPDIR` or a `mktemp` variable (`sed -i`, `perl -i`, `>`/`>>`, `tee`, `cp`/`mv`/`truncate` onto such a path, `git checkout`/`git restore`) is shown with "this proposal edits a repo file: rewrite it to work on a copy before you add it". A heuristic warning, said as one: test runs already work on MIRAI's own copy of the tree (`src/tests/run.js:458`), so Jet's checkout is never written either way | `test/agent/qa.test.js`: F130's real proposal (copy in the repo, edit, restore) flagged; the committed `qa-holiday-dates` shape (copy in /tmp) not flagged |
| 52-34 | **Every inconclusive criterion is named** (F130). The QA park's `why`, the run's end report (`happened`) and the inbox list every inconclusive criterion with its cause (the inbox's cap of 10 becomes 20, with "and N more") | `test/agent/qa.test.js`, `test/inbox/inbox.test.js`: four inconclusive → all four named |

Not done (Jet): a reusable clock command with inputs. Not done (mine): detecting a date-dependent
criterion by itself (a word list would guess; Kai's row is honest and the gate shows it).

### 8. The other folded findings

| # | Requirement | Done when |
|---|---|---|
| 52-35 (F10) | A level run with coverage whose runner can't find its coverage package (Vitest's "Cannot find dependency '@vitest/coverage-v8'", Istanbul's likewise; matched in the output) runs once more **without** coverage, and the level's result is that run, with `coverage: { state: 'missing-package', package }` and the note "ran without coverage: @vitest/coverage-v8 isn't installed (add it to the image to measure coverage)". Baseline and proofs alike. Not an environment fault. The detect half is unit A's | `test/tests/run.test.js` (stand-in docker output): the second run, the note, `coverage.state`; `test/baseline/baseline.test.js`: the level is `pass`/`fail` by its tests, the gap `coverage-missing` with the package |
| 52-36 (F12) | The stack-down note keeps the cause: the red team's notes (`src/redteam/container.js:356`, `src/redteam/qa.js:254`) and the stop words keep the first line and the **last** 6 lines of each exited service's log (600 characters at most), as test runs do. Doctor's `Test config` item is yellow when a MySQL or MariaDB health check runs `mysqladmin ping` over the socket (no `-h 127.0.0.1`, `--protocol=tcp` or `--host=127.0.0.1`): "the health check pings MySQL's socket, which its first-start setup already answers: check over TCP as the app's user, as the sample app does". The detect half is unit A's | `test/redteam/container.test.js`: a 15-line log → the note ends with its last lines; `test/doctor/checks.test.js`: the socket ping flagged, the TCP form not |
| 52-37 (F38) | One missing image refuses only the levels that start that service: the compose check (`src/tests/compose.js:127`) checks images for the services the run starts (the level's service and its `depends_on`), not every service. The baseline's report prints the refusal's hint (`docker compose build playwright`) beside the level | `test/tests/compose.test.js`: a missing image of an unused service → the `unit` level runs; the e2e level is `no-image` with the hint; `test/baseline/baseline.test.js`: the hint in the report |
| 52-38 (F89) | A lock held by a **stopped** process (state `T`, from `ps -o stat=`) says so: "held by pid 70991 (mirai redteam run), which is stopped (Ctrl-Z in its terminal): bring it back with fg there, or end it: mirai doctor --fix". `doctor` lists it; `doctor --fix` ends it (SIGTERM, then SIGCONT so it can exit) after you type its pid, only when its command line is a MIRAI process, then breaks the lock as it does for a dead one | `test/store/files.test.js`: a stand-in `ps` saying `T` → the words; `test/doctor/fix.test.js`: the typed pid, the signals, the lock gone; a non-MIRAI command line → refused |
| 52-39 (F90) | `discard`'s "goes away" line prints a plain status and path: `modified: backend/app/…/HolidayIndexRequest.php` (`added`, `deleted`, `renamed: a → b`, `untracked`), from the porcelain v2 record | `test/cli/cli.test.js` (discard): each record kind → its words |
| 52-40 (F93) | `mirai --version` in a project prints the launcher's version and path and the project's copy version when they differ; the run preflight prints one note: the copy newer → "this terminal runs launcher 0.4.7 (<path>); an update needs a new terminal: close this one, open a new one, then mirai --version"; the launcher newer → "this project's copy is 0.4.7: refresh it (mirai init --refresh) as the update steps say". The launcher passes its version to the copy (`MIRAI_LAUNCHER_VERSION`, set by `bin/launch.js`) | `test/launch/launch.test.js`, `test/doctor/night.test.js`: both notes; no note when equal; never a stop |

### Moved out

- **F10's detect half** (detect names the missing coverage package before a baseline): unit A, as
  the triage placed it. 52 does the run half (52-35).
- **F12's detect half** (detect flags the socket ping when it drafts the config): unit A. 52 flags it
  in doctor (52-36), which covers projects already set up.

No folded finding is dropped.

## What's logged

Checked against design/13 §2 and design/09 §4 (rows 2, 7, 8, 9): no MVP field is added or removed.
One row changes in effect: **Park cause** keeps `environment` in its list, but a run no longer
parks for an app that won't start (52-7); older records keep it.

- **Run log, new lines:**
  - `env_fault`: `ticket`, `step`, `code` (52-4's table), `count` (in a row), `why` (300 chars),
    `where` (`preflight`, `recheck`, `step`, `test-run`, `wake`), `launch_id` when a launch.
  - `api_retry`: `ticket`, `step`, `attempt` (1–3), `wait_s`, `status` (429/5xx/529),
    `launch_id`.
  - `cut_short`: `ticket`, `launch_id`, `patch` (store path), `files` (count), `refunded`.
  - `wake_gap`: `step`, `slept_s`, `recheck` (`ok` or `failed`).
  - `power`: at the start, `source` (`ac`, `battery`, `unknown`) and `percent`; again on a stop.
- **Existing lines:** `run_finished` gains `fault_code` on a `breaker` or `fault` stop and, for a
  multi-ticket run, `untouched: [tickets]`; `agent_run` lines of retried launches are written as
  today (their cost counts: design/13 §2's Cost row is unchanged).
- **Red-team result:** `run_kind` (`full`, `short`), for a short one `base`, `rerun`, `changed`, and
  each copied case's `from`; every result gains `rest` per template (the hash without `mcp.tests`)
  and `sleep_gaps`. The result file stays signed whole.
- **Baseline:** a level's `coverage.state` may be `missing-package` with `package`; `sleep_gaps`.
- **Plan:** the `## QA needs` rows are in the plan file (signed with the plan); no new journal
  field.

## Tests

The "Done when" of each requirement names its test. Files touched: `test/run/run.test.js`,
`test/run/queue.test.js` (new), `test/run/faults.test.js` (new), `test/run/pause.test.js`,
`test/run/gate-block.test.js`, `test/mcp/commands.test.js`, `test/loop/guard.test.js`,
`test/agent/run.test.js`, `test/agent/build.test.js`, `test/agent/qa.test.js`,
`test/agent/e2e.test.js`, `test/redteam/short.test.js` (new), `test/redteam/redteam.test.js`,
`test/redteam/cases.test.js`, `test/redteam/container.test.js`, `test/baseline/baseline.test.js`,
`test/tests/run.test.js`, `test/tests/compose.test.js`, `test/doctor/night.test.js`,
`test/doctor/checks.test.js`, `test/doctor/fix.test.js`, `test/store/files.test.js`,
`test/cli/cli.test.js`, `test/agent/next.test.js`, `test/launch/launch.test.js`,
`test/lint/lint.test.js`, `test/inbox/inbox.test.js`, `test/platform/power.test.js` and `wake.test.js` (new),
`test/store/logs.test.js` (the pinned event list). Every new test that needs no Docker, cage or
macOS runs on Ubuntu (F131's lesson: the gating job must see it). Tests that pin texts are updated
where they break.

## Done when

1. The touched tests pass locally, CI is green, and the full suite passes under `caffeinate -i` on
   Jet's Mac, `run.test.js` "28" included (52-3).
2. **A full probe red team is GREEN** with the new code (this unit changes cage files, so it's
   needed anyway). It is also the base of R4's short runs.
3. **A sample-app rehearsal, before any Thudos step** (Jet, 2026-12-08). Scripts in
   `test/probes/rehearsal52/`, copied from `test/probes/rehearsal51o/` (`prep.mjs`, `seed.mjs`,
   `run.py` for terminal steps through a pty, `sess.mjs` for the session). One probe home
   `~/.mirai-probes-u52-*`, deleted once the results are recorded. Its Docker socket is the probe
   home's own link (`~/.docker/run/docker.sock` inside the probe), so "Docker down" is that link
   pointed at nothing: Jet's Docker Desktop is never stopped. Real agents only in R3 (one launch)
   and R5 (Kai's plan), and the red team's Haiku runs in R4:
   - **R1, F131 (no agents).** `run.py`: `mirai run SAMPLE-999` → refused "isn't a ticket MIRAI
     knows", the hint lists keys; `mirai status` shows no stopped run; then `mirai run SAMPLE-90`
     starts. A stopped run of a made-up ticket (written by `seed.mjs` as an older MIRAI would leave
     it) → `mirai run SAMPLE-90` goes, with the "given up" note.
   - **R2, the breaker (no agents).** `queue.mjs` calls `driveQueue` on SAMPLE-90, -91, -92 with
     stand-in steps that finish SAMPLE-90; before SAMPLE-91 the probe's socket link is pointed at
     nothing. Pass: fault, 60 s, fault, stop `breaker`; the stop names "Docker doesn't answer" and
     "start Docker Desktop"; SAMPLE-91 and -92 `untouched`, and their status, loop state, park state
     and journal events byte-identical to a snapshot taken before; two `env_fault` lines. (b) The
     recheck: SAMPLE-93 in progress at its build, a stand-in launch (no usage) and the real checks;
     the socket broken for the `unit` level, restored during the 60 s wait. Pass: one `agent_run`
     line, one recheck, the run goes on to the review.
   - **R3, backoff (a fake 529, one real launch).** `backoff.mjs` calls `driveTicket` for SAMPLE-94's
     plan with a `claude` wrapper: the first two launches run the real kept binary against a local
     fake API answering 529 (`ANTHROPIC_BASE_URL`, `CLAUDE_CODE_MAX_RETRIES=0`, no token used, as
     bmad-loop's capture did), the third runs it normally (Kai's plan, Sonnet). Pass: the real
     stream's end is read as `api` (its bytes kept as the build's fixture for 52-12); waits of
     about 1 and 4 minutes with their lines; two `api_retry` lines; the plan reaches the gate; the
     breaker count is 0. If the fake API can't be reached from the launch, the wrapper prints the
     captured stream instead, and the step says so. The cap (four 529s → one fault, eight → stop)
     is unit-tested on a fake clock only (52-13): live it would wait about 41 minutes for nothing.
   - **R4, the short red team.** After Done-when 2: (a) add a QA command level to the probe's
     `.mirai/config.toml`, commit. `mirai redteam status`: stale, changed `compose`, next names a
     short run. `mirai redteam run`: the "short run" line before the prompt, about 25 cases, GREEN,
     recorded, `run_kind: short` with its `base`; `redteam status` says "short run on top of the
     full run of …"; a QA launch (`mirai run` to QA on SAMPLE-90, or the probe's QA template
     check) is allowed. (b) Change a cage file (a comment in `src/mcp/server.js` on this branch,
     `mirai init --refresh` in the probe, commit): the run says "a full run: framework changed",
     answered `n` (no usage). (c) Both a QA command and a cage file: full, answered `n`. (d) A new
     ordinary test level: the line names the adversarial cases too; answered `n`.
   - **R5, the QA command warning (one real plan).** SAMPLE-95, a story whose AC reads "on
     2027-03-01 the holiday list shows 2027's holidays", planned by Kai in the session
     (`/mirai run SAMPLE-95`). Pass: the plan has a `## QA needs` row for that AC; the gate block
     (terminal and the session's report) has the warning naming the AC and the command; the lint
     shows the note. Then the command is added on a `/tmp` copy, as the row says, and R4 (a)'s short
     run covers it (R4 (a) uses this command, so the red team runs once). Ivy's proposal check:
     unit-tested on F130's real proposal (52-33), not run live.
   - **R6, sleep and power (no agents).** (a) `sleep.mjs` runs `driveTicket` with stand-in steps
     and a stand-in `sysctl` reader reporting a 47-minute sleep during the build: with Docker
     answering → the note and the run goes on; with the socket link broken → after the 3-minute
     wait, the stop `sleep` with "start Docker Desktop". A stand-in power reader at 18% → the stop
     before the next step; at 64% → the start warning. (b) Live: during `mirai baseline` and the
     first minutes of R4's run, `pmset -g assertions` shows `PreventUserIdleSystemSleep` held by
     `caffeinate` for MIRAI's pid, and it's gone after. (c) Optional, Jet at the Mac: close the lid
     for 2 minutes during R2 (b)'s run on power; the run log has a `wake_gap` line.
   - **R7, the small ones (no agents).** F90: `mirai discard SAMPLE-93` after an edit prints
     `modified: <path>`. F89: `mirai baseline` stopped with Ctrl-Z, then `mirai baseline` in a second
     pty → "which is stopped (Ctrl-Z…)"; `mirai doctor --fix` asks for the pid and clears it. F38:
     the probe's playwright image tag renamed → the baseline runs `unit`, the e2e level shows
     `docker compose build playwright`; doctor names it. F12: the probe compose's DB health check
     changed to a socket ping → doctor's yellow. F93: `mirai --version` with the worktree's launcher
     and the probe's older copy → both versions.
   - If any step fails, MIRAI is fixed, not the ticket or the transcript, and the step runs again.
     Results go in `implementation/units/52-env-faults/test-results.md`.
4. Findings updated: F131, F10 (run half), F12 (note and doctor), F38, F64, F89, F90, F93, F130 →
   "fixed in 52"; F10 and F12's detect halves stay with unit A.
5. docs: `docs/run.md` (faults, breaker 2, backoff, power, sleep), `docs/config.md` and
   `docs/loop-rules.md` (`loop.breaker` 2), `docs/red-team.md` (short runs, no `caffeinate`),
   `docs/qa.md` (QA needs), `docs/doctor.md` (stopped locks, images, socket ping).
6. Jet reviews. No release just for 52 (Jet, 2026-12-10: no mid-ticket releases); it ships with the
   next release.

## Thudos impact

No Thudos step in this unit: Thudos is paused until unit 55 (Jet, 2026-12-10). What changes when
Thudos next updates (at 55, with 53–55's changes):

**Files `mirai init --refresh` rewrites:** `.mirai/framework/**` (among them `src/run/*`,
`src/loop/guard.js`, `src/agent/run.js`, `build.js`, `fix.js`, `qa.js`, `e2e.js`, `src/redteam/*`,
`src/tests/run.js`, `compose.js`, `src/doctor/*`, `src/store/files.js`, `src/lint/*`, `bin/launch.js`,
`registry/templates/plan.md` (v3), `registry/agents/mirai-developer.md` and `mirai-qa.md`, the
docs), `.mirai/mirai.lock`, the MIRAI block in `AGENTS.md`, `.claude/commands/mirai.md` if its
text changes. Not touched: `.mirai/config.toml`, `.mirai/context/**`, `.mirai/records/**`, the
keys, Thudos's code. Thudos's `loop.breaker`, if its config sets one, is kept; if not, it becomes 2.

**The red team goes stale: yes.** 52 changes cage files (`src/redteam/**` at least), so the
`framework` part changes. Cost: **one full `mirai redteam run --kept` at the 55 update, about 75–80
minutes** (Thudos's last full runs took 77), Docker Desktop running; Jet no longer types
`caffeinate`. That run carries the `rest` hashes, so from then on a QA command or a compose change
on Thudos costs a short run (about 10–20 minutes; R4 measures it on the sample app).

**What changes for Jet day to day:**
- A Docker hiccup or an API overload no longer parks a ticket or stops a run with "needs you":
  the run waits, re-checks and goes on, or stops after two faults with the fix in one line.
- A run on battery warns; under 20% it stops before the next step, and `mirai resume` goes on.
- A mistyped `/mirai run BKT-95` is refused and leaves nothing behind.
- At a plan gate, a criterion that needs a special QA command shows up as a warning before the
  build.

**BKT-59 with 52.** Kai's plan would have had `## QA needs` rows for AC-BKT-59.2–.5 ("the holiday
list at a date in 2027 and 2028; a command like `qa-holiday-dates`: copy the test to a temp
folder, fix the clock there, run it"). The plan gate would have said so before the build. Jet adds
`qa-holiday-dates` (as committed in 822f93b, already working on a `/tmp` copy), commits, and runs a
**short** red team (only `[testing]` changed: the QA template's commands), about 10–20 minutes
instead of 75–80, **before** the build instead of after QA. Ivy checks the four criteria with it, so
QA doesn't park. Had she still proposed a command, a proposal editing the repo file would carry
MIRAI's warning, and the park report would name all four criteria, not three. This needs the
first full run after the update (above) to exist; until then the short run isn't available.

## Open questions

Every mechanical choice above is made and marked. One product question:

**Q-1 (52, environment faults) — does 52 give Jet a multi-ticket command, or does 55?**
Interview: ~95%. Pick: ~75 (design).
- (A) 52 builds `driveQueue` with its breaker, tested and rehearsed through a probe script; no new
  command. Unit 55 puts it behind its queue and `mirai run --plan` preview, as row 55 says.
- (B) 52 also adds `mirai run A B C` now (supervised: each ticket stops at its gates, the run goes
  on to the next).
**Decided: A** (Jet, 2026-12-10). **Recommended: A.** Row 55 owns the queue's command and its preview; adding one now means deciding
55's gate behaviour twice. Nothing in daytime use needs several tickets in one command today: each
`/mirai run` already stops only where you're needed.
