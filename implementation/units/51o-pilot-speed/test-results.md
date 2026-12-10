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

## Full suite

`caffeinate -i npm test` on this Mac (macOS, every `launchTest` included), 2026-12-10, about 60
minutes: **1281 tests, 1277 pass, 4 fail.** Three were 51o's own and are fixed (re-run, all pass):
- `18b T7`: an adversarial case now gets 15 runs (12 + 3 more at the end); the test said 12.
- `18f T1`: the session worker (in the cage) had come to import `src/agent/build.js` through the
  end report and the gate block. The worker's part moved to `src/run/end-words.js`, which imports
  nothing of the run's; `src/agent/build.js` is outside the cage again.
- `38b T8`: a stray "MR" default in `runStateWords`; removed.

The fourth, `test/run/run.test.js` "28: one ticket to its MR…", fails on `main` (5f5d894) the
same way (checked in the main checkout): not 51o's; see "Found outside 51o".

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

**Not run yet: waiting for Jet's token copy.** Ready in probe home
`/Users/jetmir.haxhisefa/.mirai-probes-u51o-JAgxO3` (scripts `test/probes/rehearsal51o/`):
`prep.mjs` (sample-app clone, kept Claude Code 2.1.339 with a stand-in green result, the probe's own
`[usage] reserve = 25`), `seed.mjs` (SAMPLE-80..83 = the spec's 8a..8d), `vera.mjs` and
`vera-ticket.mjs` (stand-in Vera passes), the four tickets approved through `run.py` (exit 0 each),
`mirai session-server install` into the probe's own Claude Code config (`CLAUDE_CONFIG_DIR` in
`env.json`), and `mirai redteam status` in the probe: green on 2.1.339, with the new line "known
limits (accepted 2026-11-07, not counted): h-timeout-link, l-cd".

Still to do once the token is in: R1 (`sess.mjs` /mirai run SAMPLE-80; `run.py` mirai run SAMPLE-81),
R2 (`reserve.mjs <home> 97`, /mirai run SAMPLE-82, yes, then SAMPLE-83, no; the negative checks), R3
(a) `r3a.mjs`, (b) the full probe red team (`caffeinate -i`, nohup), R4 (the F122 plan text, "who
re-plans SAMPLE-80?").

| Done when | Result |
|---|---|
| 1. Touched tests pass locally | PASS (above) |
| 1. CI green | pending (the PR) |
| 1. Probe red team GREEN (known limits only) | pending (R3 b, needs the token) |
| 2. Rehearsal R1–R4 | pending (needs the token) |
| 3. Findings updated | PASS: F121, F122, F124, F126, F127, F128, F129 "Fixed in 51o"; F87, F95 the part taken; F109 "Fixed in 51k" |
| 4. Jet reviews; release 0.4.8 | pending |

Deviation to note now: R1's "forced flaky baseline stop" (F129) has no stand-in in the probe yet;
the unit test drives the real `recordBaseline` on a real repo with a scripted test runner and an
empty commit. A probe version would need a flaky test in the sample app's baseline (prep removes
`frontend/src/flaky-seed.test.ts`).

## Found outside 51o (proposed finding)

- `test/run/run.test.js` "28: one ticket to its MR…" fails on `main` (5f5d894) too, on this Mac:
  "a stopped run of PMT-99 … isn't finished: it stopped for you, not at an approval". It is a
  macOS-only test (`launchTest`), so CI (ubuntu) never runs it. Proposed row: F131, unit 51k's
  `blockingStoppedRun` refuses the next `driveTicket` after a refused run of another ticket in the
  same test; check whether the test or the rule is wrong.
