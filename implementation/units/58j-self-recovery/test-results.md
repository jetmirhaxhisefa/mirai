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
| Old faults found on the code before their fix | 8 of 11 on 982946c9 (F286, F292, F295, F302, F303, F305, F308, F310), each within 50 sequences. Not found: F274, in 400 sequences. No result: F284 and F288, cut off by the job's 40-minute limit (GitHub run 51746589487) |
| Faults found since, each a fixed sequence that still shows on its `before` commit | 40 (test/state/fixed.json; two of the first 20 are gone, the reasons in test/state/fixed.js) |

What it can't see: the launch itself. Agents, Docker and the host are played, so an error inside a real
launch stays hidden. One did: from c00a378b on, every launch ended in "config is not defined", and the
sequences and Ubuntu's CI were green on it. Only the tests that need a Mac launch for real
(scripts/mac-tests.mjs, and CI's macOS job).

A sequence with no end in 5 minutes counts as broken. Seed 1120, the only one on b5f25bbf, came
from the harness: a landing waited for CI on the real clock. Seed 1665 on 631da6d6 was real: no
retry got past a change request MIRAI had closed itself. The nine on 286a5da9 weren't looked at.

## The rows and their tests

| Row | Tests |
|---|---|
| S1 | test/run/state-sequences.test.js (15 seeds and part C's three ways a plan stops), test/run/state-fixed.test.js; CI: sequences.yml, old-faults.yml |
| S2 | test/run/resume58j.test.js |
| S3 | test/run/attempt58j.test.js, crash58j.test.js, test/agent/work58j.test.js |
| S4 | test/run/rebase.test.js, test/ship/ship.test.js |
| T1 | test/run/again58j.test.js, pause58j.test.js |
| T2 | test/run/start58j.test.js |
| T3 | test/agent/decisions58i.test.js, plan-check.test.js (604's question) |
| T4 | test/run/newplan58j.test.js |
| T5 | test/run/stop58j.test.js, land.test.js (a stop while a landing waits for CI) |
| F313 | test/run/end58j.test.js |
| Part C's hooks | test/run/plan-hooks58j.test.js |
| Transcripts kept for retention.days | test/agent/streams58j.test.js |

Tests whose expectation changed, and why:

- run.test.js (the breaker, the usage limit) and again58j.test.js (two): a stand-in for "a stop" that a row
  now answers itself. An agent's failure is tried once more (T1), and a block the plan caused is a new plan
  (T4). They use a stop that is still yours.
- status.test.js: the ticket's moves have T4's new plan and the wake to a plan.
- dead-ends.test.js, store.test.js, ci.test.js, epic-trust.test.js: lists and rules that name each new kind.

## Failures per 1,000 sequences

The rules changed twice, so the first two blocks can't be compared with each other or with the third.

**Rules as first written (03c35ac4 and what was added since), b5f25bbf only:** 890 sequences, 32 broken, 36 per
1,000. The harness also waited on the real clock, and a stopped worker wasn't replaced.

**Looser rules (631da6d6 to 566e1ec8). Too loose:** the same stop after a retry was let through when any step
had run; a passing problem counted once per ticket for ever; while the epic was blocked nothing was judged;
the launch limit was 45, picked by hand.

| Head | Seeds | Sequences | Broken | Per 1,000 |
|---|---|---|---|---|
| 631da6d6 | 1 to 2000, in part | 1,841 | 18 | 9.8 |
| 5ca4c69f | 1 to 2000, the ones just fixed: not a clean result | 2,000 | 0 | |
| 50d57bda (the first join) | the same | 1,997 | 8 | |
| f586ff1f (the join) | the same | 2,000 | 0 | |
| 50f9a4c3 | 1 to 5000, 2001 to 5000 unseen | 5,000 | 8 | 1.6 |
| 566e1ec8 | 5001 to 10000, unseen | 5,000 | 7 | 1.4 |

**Strict rules, after the review of 25 December.** Only seeds nobody has run before. A known open failure
(test/state/known.js) is counted apart. The rules changed between the runs too, so these numbers don't make one
falling line: each belongs to its own rules.

| Head | Rules | Seeds | Sequences | Broken | Known and open |
|---|---|---|---|---|---|
| 6bb6a0ff, source as on 566e1ec8 | the first strict ones | 10001 to 15000, cut short by the jobs' time limit | 4,376 | 29 | 1 |
| the same | the same | 1 to 2000, the ones fixed before | 2,000 | 15 | 0 |
| 33e891ed | a new rule and two corrections | 15001 to 20000 | 5,000 | 3 | 2 |
| 88e82129 | one correction | 20001 to 25000 | 5,000 | 1 | 0 |
| d08e147b | the reviewer's: a host failure is a passing problem too, and four stricter | 20001 to 25000 again, so not a clean number | 5,000 | 10 | 0 |
| 6117d7a1 | the same as d08e147b | 25001 to 30000 | 5,000 | 1 | 0 |
| 48e15c85 | the same | 30001 to 35000 | 5,000 | 1 | 1 (F315) |
| 982946c9 | the same | 35001 to 40000 | 5,000 | 0 | 0 |

**On 982946c9, 5,000 unseen random sequences, none broke a rule: a true rate below about 0.7 per 1,000 (95 %). The three
runs before each found one new, rare fault, now fixed. F315 is open and didn't come up. Agents, Docker and the host are
played.** (GitHub run 51739632966. The number belongs to the code of 982946c9: a later change in src/, registry/ or test/
needs a new run.)

- **6bb6a0ff, 29:** 14 runs without their run_finished line, 11 passing problems that parked a ticket at once, 4 fix
  rounds refused as `build-moved`. 14 of the 29 came from a rule corrected afterwards: a run counts as begun only
  when it started or resumed, not when a refused command first closed a dead run. Behind them was still a fault
  of MIRAI's: the left-over `.lock.break` that only `mirai doctor --fix` cleared.
- **33e891ed, 3:** its new rule says that no run ends with a ticket parked for `cap`, `no-progress` or
  `rebase-conflict` while MIRAI has a new plan left. 17502 and 18586 came from that rule: a new plan that a crash
  cut off, in a lone ticket's run. 15007 was the harness: the planned crash hit the test's own reading. The second
  correction: an `after-missing` stop for another ticket is another stop.
- **88e82129, 1:** 20241, a new run that asked a dead one to step aside and waited 45 seconds for it.
- **d08e147b, 10, one cause, on seeds that had passed under the looser rules:** the queue counted a host's hiccup per
  ticket and not per step, so two at the ship parked the ticket at the land's first.
- **6117d7a1, 1:** 27219, a ticket that stops for you while main and the epic conflict was never parked, so it held the
  next ticket after your merge, without a word.
- **48e15c85, 1:** 32857, a plan called your merge of main that only lacked your accept someone else's commit, where a build
  named the accept. Fixed in 133ae358: one check for both (`refuseForeign`, src/epic/branch.js).

What the strict rules say (test/state/sequence.js):

- After a retry the same stop needs a launch between, or the played world to have failed again with that very stop.
- A passing problem is counted per step, cause and attempt, as MIRAI counts it. Only a launch of the same step is
  its second try.
- While main and the epic conflict, only the epic's tickets with no branch may wait.
- A review or QA counts once its record is there; `rebase-conflict` is judged like any stop; `build-moved` is
  always MIRAI's own fault; a run that ends without its run_finished line is a failure.
- The launches of an attempt are bounded by the spec's A.1 (29 at normal risk, and 4 more for each conflict), and
  MIRAI's own new plans by 2.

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
