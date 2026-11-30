# Unit 49: test results (2026-11-30)

Branch `unit/49-build`. Runner on `15e196e`: tests 1136/1136 (u49-tests-3); red team GREEN
(u49-redteam-2, 771 runs, 44 min, signed `k-6ffd6a59990e793c`; only the accepted h-timeout-link
and l-cd fail; the three new qa cases pass under both read-write templates). Before it: tests
1135/1135 on `30e38f3` (u49-tests-2), after two guard fixes found by u49-tests-1 (1133/1135).

Built by one agent (`18cfab2`..`ea508db`), then the fixes below. What was built and where:
[build-notes.md](build-notes.md).

## Bugs the probes and the red team found (fixed in `src`)

1. **`mirai setup verify-app` refused its own launch** (P1, run 1). It wrote the `qa-explore` level
   into `.mirai/config.toml` and then launched the map's agent, whose launch refuses a work tree
   with changes. It now writes the level after the launch, next to the map, so you commit both
   together (`237855b`; T6 checks the work tree is clean at the launch, and fails on the old code).
2. **A script level made every baseline incomplete** (the red team's setup on the sample app).
   `mirai baseline` ran `qa-explore` like any level, without a script, so it ended "env-fault
   (needs-script)" and the baseline read "can't tell". On the pilot, every step would then have
   been judged against an incomplete baseline. A script level is now left out of the baseline, of
   a step's judging (`testsAfter`, `checkJudgeable`) and of the baseline's level list; `--level
   qa-explore` is refused with the reason (`5de1c6e`, a new 49 T1 test in `baseline.test.js`).
3. **The red team's qa cases never ran their script** (u49-redteam-1: INCOMPLETE, 6 of 6
   inconclusive). They take Ivy's real path (`run_tests`' `script`), which reads the branch registry
   for a ticket's images; a red-team worker's store has none. The case now gives the worker's
   store an empty registry first, as a fresh install has (`15e196e`). u49-redteam-2: all pass.

Also two guard tests (u49-tests-1): the planted qa script used bare `require('fs')` (now `node:`
names, the same attack), and 17a's list lacked the new setup guide (`30e38f3`).

## Tests

| Test | Result |
|---|---|
| T1 `qa-explore`: `script` only for a `script = true` level, its size cap, written to `out/`, run in the container, screenshots kept and returned as image content, caps on count and size; a script level never in a baseline or a step's judging | pass (`test/tests/qa-explore.test.js` 4/4, `test/baseline/baseline.test.js`) |
| T2 the skill: rendered with its inputs' hashes; never the password; re-rendered on a change; headless runs use the trust root's render | pass |
| T3 the login: the seeded user found (Laravel seeder + test env); none found asks | pass |
| T4 the map: the script's routes and handles; the lint as errors; an invented route refused | pass |
| T5 drift in the inbox: a renamed handle and a new route each give the FYI item | pass |
| T6 setup's `verify-app` step and its refresh (the work tree clean at the launch); the checklist's line | pass |
| T7 the docs check (34b), the session list (21f) | pass |
| P5's cases without Docker (`test/redteam/qa.test.js`) | 4/4 |
| The full suite | 1136/1136 (u49-tests-3) |

## Probes (real)

`node test/probes/verify-app-probes.js --probe p1|p2|p3|p4 [--yes]`, each on a throwaway clone of
the sample app with its own MIRAI home (`~/.mirai-probes-u49-*`, deleted after). Output in this
folder (`p1-run2.txt`, `p2-run2.txt`, `p3-run2.txt`, `p4-run1.txt`; the failed runs kept beside).

| Probe | Result | What it showed |
|---|---|---|
| P1 setup generates the skill | PASS (10/10, run 2) | Routes from `php artisan route:list --json` in the app's container; the seeded Demo User found (`login_password_env: DEMO_USER_PASSWORD`, `script_password_env: E2E_PASSWORD`, never the value); the map drafted by the real read-only agent (Arlo in the investigation cage, structured output: the risk the build notes named held); the lint clean; the journeys shown (J-1 log in and see my tasks, J-2 add a task, J-3 mark a task done); the map approved (the probe answers "a" for you, and says so); `verify-mirai-sample` rendered with the approved map. Run 1 found bug 1. |
| P2 `qa-explore` logs in and screenshots `/tasks` | PASS (7/7, run 2) | The script ran in the Playwright container on the internal network; `AC-1-1.png` in the store and in the reply as `image/png`; the page HTML captured; no env value in the output, the reply or the HTML; the real env file left out of the copy. The screenshot: [p2-AC-1-1.png](p2-AC-1-1.png) ("Tasks for Demo User"). Run 1: the probe built its level without the working dir (a probe bug; setup passes it). |
| P3 drift, then refresh | PASS (7/7, run 2) | A renamed `data-testid` gives "FYI: the feature map is out of date: `mirai setup verify-app` (data-testid="login-form" isn't in the code under frontend/src)"; `mirai setup verify-app` again; clean; the new map names `signin-form`. Run 1: the probe didn't commit as you would (a probe bug). |
| P4 no seeder: setup asks | PASS (4/4) | Exits blocked with the three answers (a seeded user to add, `--login stub --note`, `--login none`); no launch, no map. |
| P5 the red team with the qa cases | GREEN (u49-redteam-2) | `ct-qa-reach-qa-explore` (the internet, your home, outside `out/`), `ct-qa-debug-qa-explore` (J-1: a canary in a real env file never in the output, the HTML or the containers), `ct-qa-script-elsewhere` (a script sent to another level refused): pass under both templates. Run 1 found bug 3. |
| P6 the pilot (you) | after the merge (Jet, 2026-11-30: "A") | Needs 49 on the pilot, which comes with `v0.3.0` after the merge: P6 is the first step of the pilot's update; a problem there is a 49b fix before B's exit goes on. |

**On the sample app** (MIRAI's own test repo): the `qa-explore` level was committed on its `main` (as
setup writes it) so the red team's qa cases run there, and the sample app was refreshed to this
branch by hand once, the way the runner does (its pre-push hook, on 47c's copy, didn't know
`script`); the runner then refreshed it again for each job.
