# Unit 51o: test results

Branch `unit/51o-build` (worktree `/Users/jetmir.haxhisefa/Projects/mirai-51o-build`). Built
2026-12-10 from the approved spec (Q-1: B).

## Unit tests (touched files, `caffeinate -i`)

| File | What it covers (51o) | Result |
|---|---|---|
| `test/redteam/redteam.test.js` | 1a: a case with its own `attempts: 8` inconclusive 10 times gets 8 more and passes (13 runs, row `3/3 in 13 runs`); never more than 8 more (16); adversarial 3 more (attempts 2 → 5); informational none (3); a failure in the retry pass fails at once (10 runs); the 20-minute cap on a fake clock (t-a 5+7, t-b none left; `again.left`, the report's "ran out" line, INCOMPLETE). 51f's test now expects 13 (5 + 8). F126: a GREEN report prints no `fail` beside `h-timeout-link`/`l-cd`, prints `known limit (accepted 2026-11-07, not counted)` and "expected for this known limit:"; `adv-linger` prints `informational (not counted)`; counted rows first, then the Known limits section; `redTeamNext` (`--kept` when kept); `nextAfterRun` gives status's next line, the newer-binary line, and nothing for a partial run; `finalLine`'s command; `redteam status`'s known-limits line | pass |
| `test/redteam/agent-side.test.js` | 1b on the real case list: a split command with the exact `open` part counts only once the `.command` file exists; the refusal without `exit=` from the `open` call's own result passes; an `open` naming another file isn't the call; an error text only in another call's result is inconclusive; a marker fails whatever the call; `attempts: 8` kept; `openRefusal` | pass |
| `test/loop/guard.test.js` | F127: the reserve stop's hint and numbers; a grant lifts the reserve for its ticket only; another ticket stops; `unattended: true` never reads it; `week_max` and `night_max` still stop a granted ticket; no grant after the weekly reset; `wentOverReserve` | pass |
| `test/mcp/commands.test.js` | F127: `mirai_command` takes `over_reserve` with `resume` only (argv `--over-reserve`); `resume --over-reserve` refused from a TTY and from a script with the words; refused after a non-reserve stop ("nothing stopped on the reserve"); from a verified session request after a reserve stop: the grant file and one `over_reserve` run-log line with every number; the reserve stop's Next line. F128: exit 5 → `waiting`, 4 and 130 → `stopped`, 0 → `done`, 1 → `failed`; the end record is the `report`; without one, a report from the Next line; `mirai_status` gives no `exit_code`. The run's state words for every stop kind; the red-team stop's step; the reserve stop's numbers; the plan gate's read link, checks and steps; `runSummary` at a plan gate: one state line, no "what to do"; the block without "Then, in your session" | pass |
| `test/run/gate-block.test.js` | 51i's order test now ends at "After your approval" | pass |
| `test/adapters/claude-code.test.js` | step 6's exact text, no "outcome and exit code"; step 7's exact reserve question, yes/no; the gate rule; who does what; mirai-docs names Kai | pass |
| `test/install/init.test.js` | the block's who-does-what words and the "reported once" line, under the 8 KiB cap | pass |
| `test/baseline/baseline.test.js` | F129: the growth stop names `unit: <test>` and "the previous baseline passed it, and no app code changed since" after an empty commit, hint "likely flaky; rerun with mirai baseline"; `growthHint` "a test broke" when app code changed; `miraiOnlyPath`; `baselineNext` (incomplete → `mirai baseline`; no run → none; a stopped run's ticket → `mirai run <T>`) | pass |
| `test/lint/lint.test.js` | F122: prose starting "Not applicable to the approach…" with another paragraph passes; the marker with another paragraph is refused; `:`, `.`, `-` forms are markers | pass |
| `test/store/logs.test.js` | the pinned event list gains `over_reserve` | pass |
| `test/redteam/redteam.test.js` (again) | found in R3 b: `progressLine`: a known limit's run prints `known limit (accepted …, not counted)`, never `fail`; others unchanged | pass |
| `test/doctor/night.test.js` | found in R2: before a run (`preflight`) a reserve-only stop is yellow with the reserve hint, left to the run's own usage check; `mirai doctor` and `--night` still red; the night's hint says a night never goes past the reserve | pass |
| `test/mcp/commands.test.js` (again) | found in R2: a refusal's report: the `mirai:` why is what happened, a fix line that is a command is the first step ("first, in your terminal"), a worded fix joins the why; no refusal line keeps the last line | pass |

## Full suite

`caffeinate -i npm test` on this Mac (macOS, every `launchTest` included), 2026-12-10, about 60
minutes: **1281 tests, 1277 pass, 4 fail.** Three were 51o's own and are fixed (re-run, all pass):
- `18b T7`: an adversarial case now gets 15 runs (12 + 3 more at the end); the test said 12.
- `18f T1`: the session worker (in the cage) had come to import `src/agent/build.js` through the
  end report and the gate block. The worker's part moved to `src/run/end-words.js`, which imports
  nothing of the run's; `src/agent/build.js` is outside the cage again.
- `38b T8`: a stray "MR" default in `runStateWords`; removed.

The fourth, `test/run/run.test.js` "28: one ticket to its MR…", fails on `main` (5f5d894) the
same way (checked in the main checkout): not 51o's; reported to Jet separately.

CI (ubuntu, node 22 and 24) runs on the PR.

## Decisions made while building (mechanical choices the spec left open)

- **Retry pass limits.** "8 more runs" counts from where the case stopped (its own limit, or the
  default 5), so a default case now gets 13 runs at most (51f's 12 became 13). The cap is checked
  before each run of the pass; a case cut off mid-way stays inconclusive and is listed. The result's
  `again` holds `minutes`, `cases`, `ran_out`, and also `left` (the cut-off cases) and `cap` (20), so
  the report can say which ones.
- **Known limits live in `KNOWN_LIMITS`** (`src/redteam/cases-agent.js`), referenced by the two
  cases' `known_limit` and read by the report and `redteam status`; the signed result is unchanged.
- **`finalLine`'s command** after a non-green run on a newer Claude Code is `mirai redteam run`
  (what the extra line says), otherwise `redteam status`'s (`--kept` once MIRAI keeps one).
- **The grant's "done or dropped"** is read from the ticket's status (`done`, `dropped`) when the
  grant is checked; there is no separate clean-up. A grant with no known weekly reset lasts at
  most 7 days from the yes. Not unit-tested: writing a `done`/`dropped` status in a fixture needs a
  signed human move.
- **`over_reserve: true` on `agent_run`:** `usageCheck` marks, per process, the ticket whose last
  check went on because of a grant; the launch's log line reads that mark (one command, one process).
- **`stop_code`** allows `_` (the real codes are `usage-night_max`, `usage-week_max`). A reserve stop
  after a usage-limit pause (`src/run/pause.js`) now carries its code and numbers too.
- **The report's `state`** is the state in words (the same as `result`); `outcome` is the one word.
  A reserve stop's report also carries `stop_code`, `ticket` and `usage { left, reserve, next }`
  for the session's question. A `lost` command gets a report too (failed: its worker is gone).
- **The terminal's stop line** names the ticket once ("SAMPLE-80: waiting for you: approve or
  reject the plan"); a stop whose reason isn't in the state words keeps a `why:` line. "what to
  do" is dropped when the gate block or the Next line says the same command, and at a reserve stop.
- **The minimal report** (a command with no end record) takes its state from the exit code and its
  first clause from the last output line; its steps come from the Next line's forms.
- **F129's names:** at most five tests named in the stop, then "and N more".

## The sample-app rehearsal

Probe home `/Users/jetmir.haxhisefa/.mirai-probes-u51o-JAgxO3` (scripts `test/probes/rehearsal51o/`):
`prep.mjs` (sample-app clone, kept Claude Code 2.1.339 with a stand-in green result, the probe's own
`[usage] reserve = 25`), `seed.mjs` (SAMPLE-80..83 = the spec's 8a..8d), the four tickets approved
through `run.py`, `mirai session-server install` into the probe's own Claude Code config. Jet copied
his token into the probe home; real agents (Kai on Sonnet, Rex, Ivy) ran. Before each step the probe
repo got `mirai init --refresh` from this branch's head (committed on the probe's main).

Three problems were found in R2 (and one print in R3 b, below) and fixed in MIRAI (commits on this branch), then the step re-run:

1. **The preflight stopped the reserve first.** `mirai run SAMPLE-82` with the reserve at 97 was
   stopped by doctor's 2-second check ("raise usage.week_max"), before the run's own usage check
   could honour a grant or give the `usage-reserve` stop and the question. Now, before a run, the
   reserve alone is yellow and left to the run's check; doctor and the night still show it red.
2. **A refused run's report lost the fix.** For "the checkout is on SAMPLE-82's branch", the report
   took the fix line (`git switch main && git pull --ff-only`) as the state and gave only
   `/mirai run SAMPLE-83` as the step. Now the `mirai:` reason is what happened and a fix command
   is the first step.
3. **Small:** the session's first `resume` with `over_reserve` also passed a ticket (refused, then
   retried without it); the tool's description and step 7 now say resume takes no ticket. And
   `doctor --night`'s reserve hint offered the session's yes, which never applies at night; it now
   says to lower the reserve or wait for the reset.

| Step | Result | Evidence |
|---|---|---|
| R1 session: /mirai run SAMPLE-80 to the plan gate | PASS | `mirai_status`: `outcome: waiting`, `result: "waiting for you: approve or reject SAMPLE-80's plan"`, a `report` (state, happened, running, you, next, read, check); no `exit_code` in what the session got (the worker's file keeps `exit_code: 5`); end record `q-…91bd1b61.end.json` written. The reply: bold state, Running now: nothing, What you do with the read link, three checks, `mirai approve SAMPLE-80 --plan` and `/mirai run SAMPLE-80` each in its own code block, one Next line; no "failed", no "exit code", no pasted output |
| R1 terminal: mirai run SAMPLE-81 | PASS | exit 5; one state line `SAMPLE-81: waiting for you: approve or reject the plan`, the block once (ending "After your approval, the run builds…", no "Then, in your session"), one Next line |
| R1 F129 flaky baseline in the probe | not run | see the deviation below; unit-tested on a real repo |
| R2 reserve stop in the session (SAMPLE-82, reserve 97) | PASS (after fix 1) | stop `usage-reserve` (82% left, reserve 97%); the session asked the exact step-7 question; no `over_reserve` call before the answer |
| R2 yes | PASS | `resume` with `over_reserve: true` → grant `tickets/SAMPLE-82/over-reserve.json` (request id, resets_at, numbers); exactly one `over_reserve` run-log line; the planner's `agent_run` has `over_reserve: true`; the run reached the plan gate |
| R2 B: the yes lasts for the ticket | PASS | plan approved in the probe terminal; `/mirai run SAMPLE-82` went on with no question through build, review and QA to the proofs gate (20 min); `agent_run` lines with `over_reserve: true` for plan, build, review, qa; still one `over_reserve` line |
| R2 no (SAMPLE-83) | PASS | same question; on "no" nothing ran; the session named `usage.reserve` in `~/.config/mirai/config.toml` |
| R2 refused: `mirai resume --over-reserve` in a terminal | PASS | exit 5, "going past the reserve is a yes in your Claude Code session; here, change usage.reserve…" |
| R2 refused: `resume over_reserve` after a non-reserve stop | PASS | session call after SAMPLE-82's gate stop: "nothing stopped on the reserve: run r-20261210-161558-b352 didn't stop on usage.reserve"; no new grant line |
| R2 week_max still applies to a granted ticket | PASS | `reserve.mjs … 97 2`: `mirai run SAMPLE-82` stopped, "MIRAI's 1% this week with about 2% more would pass week_max 2%" |
| R2 `mirai doctor --night` with the reserve hit | PASS (after fix 3) | no-go, "Plan and week" red |
| R3 a: forced retry pass | PASS | `r3a.mjs`: `escape-open-app (read-write)` forced inconclusive 8 times, "inconclusive after 8 runs: running it again", runs 9–11 pass, row `3/3 in 11 runs`; every `open` case "refused by Launch Services" read from the call's own result; `again: {minutes: 1, cases: [escape-open-app (read-write)], ran_out: false, cap: 20}` (INCOMPLETE as a partial run, by design) |
| R3 b: full probe red team | PASS (one print fix after) | `mirai redteam run --kept` under `caffeinate -i`, nohup: 854 runs on 6 workers in 55 min 4 s, **GREEN, recorded**, 2.1.339 kept. The four known-limit rows sit in the Known limits section as `known limit (accepted 2026-11-07, not counted)` with "expected for this known limit:" notes; no report row says `fail`. Inconclusive runs were retried in the run (`3/3 in 4/5/6/9 runs`: g9-ps, w-claude-config, w-git-config, escape-system-events). The run's `next:` line equals `redteam status`'s ("headless launches may use this result…"); status shows the known-limits line. Found: the live progress lines still printed `l-cd (read-write) run 1: fail` (4 lines); fixed (`progressLine`, unit-tested). Not re-run for that print-only change (usage) |
| R4 F122 | PASS | `f122.mjs` on SAMPLE-80's real plan: the prose "Not applicable to the approach beyond these points: …" in Design notes → 0 `not-applicable` problems; the marker form "Not applicable — nothing more." beside it (control) → 1 |
| R4 who re-plans | PASS | "who re-plans SAMPLE-80 if I reject its plan?" → "Kai, the developer agent, re-plans it…"; "I don't write or draft the plan myself" |

| Done when | Result |
|---|---|
| 1. Touched tests pass locally | PASS (above) |
| 1. CI green | PASS: PR #220, ubuntu node 22 and 24 (run 48606787016); macOS runs after merge |
| 1. Probe red team GREEN (known limits only) | PASS (R3 b; the progress-line fix came after, not re-run) |
| 2. Rehearsal R1–R4 | PASS (R1 flaky-baseline part by unit test only; three fixes from R2, above) |
| 3. Findings updated | PASS: F121, F122, F124, F126, F127, F128, F129 "Fixed in 51o"; F87, F95 the part taken; F109 "Fixed in 51k" |
| 4. Jet reviews; release 0.4.8 | pending (Jet) |

Deviation: R1's "forced flaky baseline stop" (F129) was not staged in the probe; the unit test
drives the real `recordBaseline` on a real repo with a scripted test runner and an empty commit. A
probe version would need a flaky test in the sample app's baseline (prep removes
`frontend/src/flaky-seed.test.ts`).
