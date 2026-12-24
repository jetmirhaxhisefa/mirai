# Unit 58j, part C (good plans): test results

Branch `unit/58j-plan`, PR #274, against `unit/58i-build`. Stand-in agents only: no real launch, no
tokens. Lines and paths are from 623043d0.

## Per row

| Row | Test file | Checked red first? |
|---|---|---|
| P3 | test/agent/plan-epic-tip.test.js (9 tests), test/trust/epic-trust.test.js (the guard also covers `planInputs` and `documentsAt`) | 8 of the 9 were red on ab897ded. The ninth, on branches a crash left, came later and wasn't run on the old code |
| P1 | test/lint/needs.test.js (12) | no: the module they test didn't exist. On 58i's rehearsal set, raised to story@v5, the rules name the gaps its lint had passed |
| P2 | test/documents/sitting.test.js (4), test/documents/tess.test.js (3 new) | no: new behaviour |
| P4 | test/agent/plan-check.test.js (9) | no: new behaviour |
| the order of the automatic approval | test/run/autonomy.test.js, "58j: a crash between …" | yes: it fails with the file written before the journal line |

CI's results are on PR #274.

## Not proven here

- **No model has answered the plan check or written a list of decisions.** The blind check (A.4) and the proof (A.5) measure that.
- `recheckPlan`, `sharedFileProblems` and `needs-ticket` work only once parts A and B call them; their tests call them directly. The journal line `plan_check` is built but not yet written.
- P2's "a failed store write leaves nothing approved" holds for a wrong key (tested). For a disk that fills up in the middle it needs the store's batch write.

## Doubtful, to decide after the proof

Each does something that another rule does too, but also something nothing else does, or sits next to
a protection. "Caught" is from a search for the rule's name in implementation/, design/ and docs/,
and the runtime report of 24 December; not every finding was read in full.

| # | What | Where | Lines | Caught | Covered elsewhere | Why it stayed |
|---|---|---|---|---|---|---|
| 1 | The document trace at the set's approval | src/cli/commands/approve.js:1159, 1290, 1306; src/trace/documents.js | about 25, and 153 shared with row 6 | nothing found | coverage: `graph-coverage` | only it refuses when the brief changed after the PRD's approval |
| 2 | The trace of test names before the proofs | src/trace/ticket.js, src/trace/gate.js, src/proofs/record.js:254 | about 420 | one name on 611, for 7 minutes of rework; no product defect | the plan's test list, the review | its result is part of the signed proofs |
| 3 | The LLD's test map | src/lint/lld.js:106 and 117 | about 20 | nothing found | the plan's test list | the plan's instructions use its rows |
| 4 | The PRD's sentence shapes | src/lint/prd.js:30 and 131 | about 8 | nothing found | nothing | a warning only; "Who may do what" uses one of the shapes |
| 5 | The plan lint's warning on install scripts | src/lint/checks.js:491 to 496 | about 6 | nothing found | the always-wait list | next to a protection |
| 6 | `mirai trace <initiative>` | src/trace/documents.js, src/trace/initiative.js, src/cli/commands/trace.js | about 260 | nothing found | the lints, for most of its links | a command of its own; the ADR confirmation links exist only here |
