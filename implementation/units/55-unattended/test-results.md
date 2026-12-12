# Unit 55 test results (in progress)

Branch `unit/55-build`, draft PR https://github.com/jetmirhaxhisefa/mirai/pull/238.

## Unit tests

Run alone, each touched file passes (full-suite runs: below, once the three in a row are done).

| Test | What it shows | Result |
|---|---|---|
| `test/run/autonomy.test.js` | 55-11 (8 combinations), 55-16 automatic approval path, revoked keys (`retired`, `lost`), `by: auto` refusals, two developers | pass |
| `test/cli/autonomous.test.js` | 55-12, 55-54, 55-20 note, 55-41 session forms | pass |
| `test/cli/run-plan.test.js` | 55-7: read-only (the store's bytes, trust.json aside: every command refreshes it), unapproved tickets named | pass |
| `test/run/queue.test.js` (55-*) | 55-1…55-5, 55-33 (a skipped ticket asked again), 55-35, 55-47 | pass |
| `test/run/gate-block.test.js` | 55-18 the autonomous first line, 55-20 F104 words with counts | pass |
| `test/review/review-mr.test.js` | 55-20/55-21 automatic approval and test-first lines | pass |
| `test/run/end-words.test.js` | 55-42; the epic named in its review command, host words | pass |
| `test/hooks/pre-commit.test.js` (new) | F145: the update record verifies; a forged one and a stray file are refused | pass |
| `test/agent/naming.test.js` 38b T8 | the reviewer's name from the registry, the host's word from the helper | pass |

## Rehearsal harness (`test/probes/rehearsal55/`)

Stand-in launches (spec: "stand-in launches unless marked real") stand in only the agents and the
test containers: a stand-in `claude` runs in MIRAI's real cage and answers from per-ticket files
(the plan, the red test, the code line, a passing review), a stand-in test run reports the R55
tests' cases (a real PHPUnit test per ticket, red until its line is in `TaskController.php`), and
Ivy's QA record is written as the session-queue test does. Everything else is MIRAI's: the queue,
plan lint, the always-wait list, the automatic approval and its signed line, the epic start, the
host claim, MIRAI's checks and red check, the review record, the proofs, the MR on the stand-in host
and the land. A ticket in `<work>/standin.json`'s `real` list runs MIRAI's real steps.

Dry run (`~/.mirai-probes-u55-zWqISd`, a dummy token, start checks off: the harness only):
`mirai run SAMPLE-E1` → three plans approved automatically (`plan_auto_approved` lines, `by:
machine`), built (red half, red check, green half), reviewed, QA, proofs, MR, landed; the epic MR
"SAMPLE-E1: Task list counts (3 of 3 tickets)"; `ended: nothing ready`; a desktop `notified` line
per run end. It found three MIRAI problems, fixed:

- after a resume the end line counted only that part's automatic approvals ("2 plans", 3 approved);
- the end words said "merge request" on GitHub and `mirai review-mr <epic>`, not the epic's name;
- F145 (below).

## Findings (proposed)

- **F145** (fixed in 55): MIRAI's pre-commit hook refused the update record `mirai init --refresh`
  writes for you to commit (54-13): "it isn't a record MIRAI writes". The 54 rehearsal committed it
  with no hooks installed. The hook now verifies the update and CI-config records. The hook that
  runs is the committed copy's, so the first update from a copy before 55 takes two commits (the
  framework and lock, then the record); docs/ci.md says so. Thudos impact: step 2 of the update.
