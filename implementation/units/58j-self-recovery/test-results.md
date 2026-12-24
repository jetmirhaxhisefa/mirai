# 58j test results: state and recovery (parts A and B)

Part C (planning) has its own file: test-results-part-c.md.

## One check that must not fail: src/agent/work.js

`workOn` holds what a step began on: the ticket's state and attempt, its approved plan, the integration
commit its inputs were read from, and the commit it judges. Two things run through it.

| Protection | Where it asks | What happens when it doesn't hold |
|---|---|---|
| No launch on a plan you rejected, or on another plan than the one the step read | before every launch of plan, build, fix, review, QA and E2E (`still`, run by `launchInRun`) | refused (`taken-back`); the ticket is read again |
| No launch for a ticket you dropped, took over or restarted, or that was parked meanwhile | the same | the same |
| No launch on inputs from an older integration commit | the same | refused (`base-moved`); tried once more |
| No review, QA or E2E of another commit than the one handed over | the same | refused (`build-moved`) |
| No result written over a decision of yours | every move of a step's result (`handOn`, `mine`) | the ticket stays where you put it |

Missing or unreadable is a refusal, never a pass: no status, no plan, no approval, or a file cut in two
(test/agent/work58j.test.js, each of the three files both ways). Two gates further on don't rely on it:
the proofs need a complete review pass of the same code (src/proofs/record.js), and a land needs the
approved plan the branch was built from (`builtPlanHolds`, src/run/land.js).

## S1: the random sequences

| Measure | Result |
|---|---|
| Old faults found on the code before their fix | 8 of 11 (F286, F292, F295, F302, F303, F305, F308, F310); not found: F274, F284, F288 |
| Faults found since, each a fixed sequence that still shows on its `before` commit | 22 (test/state/fixed.json) |

What it can't see: the launch itself. Agents, Docker and the host are played, so an error inside a real
launch stays hidden. One did: from c00a378b on, every launch ended in "config is not defined", and the
sequences and Ubuntu's CI were green on it. Only the tests that need a Mac launch for real
(scripts/mac-tests.mjs, and CI's macOS job).

A sequence with no end in 5 minutes counts as broken. Seed 1120, the only one on b5f25bbf, came
from the harness: a landing waited for CI on the real clock. The nine on 286a5da9 weren't looked at.

## Failures per 1,000 sequences

| Head | Sequences | Broken | Per 1,000 | Most common |
|---|---|---|---|---|
| b5f25bbf | 890 | 32 | 36 | the epic branch read as someone else's (10), a build with no decision on record (7), a ship or land without a review (4) |
| 631da6d6 | 1,841 | 18 | 9.8 | your merge of main, not accepted yet, read as someone else's commit (14) |
| 5ca4c69f | 2,000 | 0 | 0 | |

## The 22 manual steps on MIRAI's side in 58i's rehearsal, and what takes each away

From 58i's table (implementation/units/58i-autonomy/test-results.md, 60 steps on 19 landed tickets).
Read from the code and the findings; the 19-ticket proof has to show it.

**"Hard to undo", 11 retries.** The park is gone (T2), so its second command goes for all 11. What's left:

| Ticket | Steps | Why it was parked | Now |
|---|---|---|---|
| 613, 605, 615, 611 | 1 + 1 + 2 + 3 | a feature-map row (F299) | T2: the plan may not name the map; it goes back to the planner, nobody is asked |
| 604, 612 | 1 + 1 | a path declared protected that isn't (F279) | T2: the retry goes; if the plan still says so, it waits for your one approval |
| 619 | 2 | not named in 58i's table | T2: the retry goes; the plan may still wait for your one approval |

**Retries after MIRAI had lost its place, 11.**

| Ticket | Steps | Finding | Row |
|---|---|---|---|
| 608, 610 | 1 + 1 | F286: a woken ticket read its old stop as the current one | S3: a wake is a new attempt |
| 618 | 2 | F303: the retry went back to the wrong step | S2: a park keeps its step |
| 623 | 2 | F312: the same after failed proofs | S2 |
| 609 | 1 | F301: the integration branch moved during a build | T1: tried once more by MIRAI |
| 609 | 1 | F302: a rebase turned a half-done build into a finished one | S3 (fixed in 58i already) |
| 609 | 1 | F305, F308: its own push read as someone else's | none of the rows: 58i's fix; the sequences find both when it's taken out |
| 605 | 1 | F298: the stop on a changed older test | T4: a new plan by MIRAI, up to two |
| 622 | 1 | F310: the ticket it needed wasn't passed on | none of the rows: 58i's fix; the sequences find it when it's taken out |

So 9 of the 11 are taken away by a row of 58j, 2 by 58i's own fixes. Two of the 11 "hard to undo" tickets'
plans, and 619's, may still ask for one approval, which is a normal gate.
