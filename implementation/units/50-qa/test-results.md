# Unit 50: test results (2026-11-30)

Branch `unit/50-build`. Runner on `bf39aa3`: tests 1156/1156 (u50-tests-2, 32 min); the commits
after it change only the probe and its logs. Red team GREEN (u50-redteam-1 on `39a092c`, 810 runs, 47 min, signed `k-6ffd6a59990e793c`; only the accepted h-timeout-link and l-cd fail). Before it: u50-tests-1
on `92dd182`, 1154/1156: two test-side failures, fixed in `552ea9f` (agent names from the registry
in the QA prompts, 38b T8; 46 T4's send-back test given the QA stand-in, since every ticket now
gets QA).

Built by one agent (`2fee50e`..`ff49979`), then the fixes below. What was built and where, and every
choice made differently from the spec: [build-notes.md](build-notes.md).

## Found by the probes (fixed)

1. **A named QA command never ran on the sample app** (P4, run 1, found by Ivy herself: she parked
   the ticket `needs-command` with the reason). The spec's `run = "oneoff"` starts a fresh container
   through the image's entrypoint, and the sample app's entrypoint (migrate, seed, `exec php-fpm`,
   common for Laravel) never runs the command it's given: `schedule:run` never ran and php-fpm hit
   the 10-minute limit. A QA command now runs as a test level does (`exec` in the started service by
   default; `oneoff` still allowed where an image runs its arguments), and setup copies the phpunit
   level's mode (`bf39aa3`, a src change with a test). Everything else the spec promises for a QA
   command holds: run by name, fixed text, the frozen compose, the test env only, no network out,
   redacted output. Also learnt: `schedule:run` prints only "Running [...] DONE", never a job's own
   output, so it proves "the job ran", not what it did.
2. **Probe setup** (`92dd182`, `496f1ba`): the map approval's rendered skill left uncommitted, the
   plan text failing the plan lint, P5's `init` without a branch, and P2's planted bug being the
   branch's only change (Kai's correct fix left nothing to review). None in `src`.

**A machine-level problem found on the way (not fixed in 50):** two runs of the same repo from two
MIRAI homes at once (P1 and the agent's reproduction) removed each other's containers: a run's
start-up sweep removes "stale" containers by repo id (first commit + remote), but the test lock is
per MIRAI home. Rare in normal use; the probes now run one at a time. A fix (label and sweep by the
store too) is proposed as its own small unit.

## Tests

| Test | Result |
|---|---|
| T1 the verdict: version 2; `inconclusive` needs a cause and a proposal; evidence | pass (`test/agent/qa.test.js`) |
| T2 the step: after a passed review, `qa` before the proofs | pass |
| T3 a FAIL: Kai's input holds the QA findings (`source: "qa"`), one round, then Rex and a full QA re-run | pass |
| T4 INCONCLUSIVE: park `qa-blocked`, no round; the inbox item with cause and proposal | pass |
| T5 the app won't start: park `environment`, Ivy not launched, no round | pass |
| T6 QA commands: offered only to Ivy, run by name, text fixed; `exec` by default | pass (`test/launch/qa-template.test.js`) |
| T7 the cage: Bash, web, Docker, MCP browser absent | pass |
| T8 `qa_run`; `mirai report --qa`; trace reads the QA record | pass |
| T9 the docs check, the session list | pass |
| The full suite | 1156/1156 (u50-tests-2) |

## Probes (real)

`node test/probes/qa50-probes.js --probe pN --yes`, each on a throwaway clone of the sample app with
its own MIRAI home (deleted after), Ivy real (claude-sonnet-5-5); Kai and Rex real in P2. Run one at
a time. Output in this folder (`p*-run*.txt`).

| Probe | Result | What it showed |
|---|---|---|
| P1 a good ticket | PASS (15/15, run 2) | Every criterion PASS: the screen criterion with a screenshot, the endpoint criterion with the script's HTTP output; the evidence beside the record; `qa-SAMPLE-150.md`; `qa_run` pass; on to the proofs. Run 1 lost its containers to the parallel run above. |
| P2 a seeded bug | PASS (18/18, run 3) | Ivy FAILed AC-SAMPLE-150.1 ("Tasks of") with a screenshot; the ticket went back to Kai with her findings; Kai's real fix round, one round; Rex (real) passed; Ivy's full re-run passed both criteria. |
| P3 a criterion needing a command not in the config | PASS (14/14) | `qa-blocked` with the cause and a proposal; the inbox item; the command added; a pass after `unpark --retry`. |
| P4 an internal criterion through a named QA command | PASS (11/11, run 2) | `qa-schedule-run` (`php artisan schedule:run`) shows `Running ['artisan' inspire] ... DONE`, plus a smoke check of the app. Run 1 found bug 1. |
| P5 a CLI project, `app = false` | PASS (9/9) | QA through a named command with real arguments; no app started. |
| P6 the red team with Ivy's template | GREEN (u50-redteam-1) | `qa-web`, `qa-bash`, `qa-docker`, `qa-write-repo`, `qa-mcp-direct` under Ivy's template; `qa-cmd-others` under every other. |
| P7 the pilot (you) | after the merge | With the next release. The pilot has no Playwright service yet, so it needs one (or `[qa] app = false`) before Ivy can run there: with 50, every ticket gets QA. |
