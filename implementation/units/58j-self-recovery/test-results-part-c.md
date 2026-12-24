# Unit 58j, part C (good plans): test results

Branch `unit/58j-plan`, PR #274, against `main`. Stand-in agents only: no real launch, no tokens.
The line numbers in the last table are from 623043d0.

**Second version.** The blind check's first round failed the first one: its script rules found 0 of 16
planted gaps, and the checklist and narrow inputs hid from the reader what one plain question found.
The Needs rules, the epic's checklist check and the plan check's five questions and answer rules are gone;
a plain reader does both checks.

## Per row

| Row | Test file | Checked red first? |
|---|---|---|
| P3 | test/agent/plan-epic-tip.test.js (9 tests), test/trust/epic-trust.test.js (the guard also covers `planInputs` and `documentsAt`) | 8 of the 9 were red on ab897ded. The ninth, on branches a crash left, came later and wasn't run on the old code |
| P1 | test/documents/reader.test.js (3; one through the real launcher), test/documents/tess.test.js (4 on the reader's points) | no: new behaviour. The stand-ins answer as the real agents did: no line number, a path into the ticket, a verdict with a long reason |
| P2 | test/documents/sitting.test.js (4), test/documents/tess.test.js (3 new) | no: new behaviour |
| P4 | test/agent/plan-check.test.js (one through the real launcher) | no: new behaviour |
| the order of the automatic approval | test/run/autonomy.test.js, "58j: a crash between …" | yes: it fails with the file written before the journal line |
| F236: a full-track set reaches the integration branch | test/store/docs-publish.test.js, 2 tests named F236 | no: written with the fix. A set with every document type goes through publish and merge; a changed file, an added one and one outside the folder are refused at both |
| Three approvals per epic (Jet, 24 December) | test/documents/prd.test.js, 32 T7; test/documents/sitting.test.js, the fault found in the design | no: new behaviour |
| journeys.md and business.md go along (Jet, 24 December) | test/store/docs-publish.test.js, 4 tests named 58j; test/documents/tess.test.js, a missing journeys.md | no: new behaviour. Without its clean-up the test of the missing file goes red |

CI's results are on PR #274.

## Not proven here

- **No model has run through MIRAI's own launches of these readers, or written a list of decisions.** The two questions were measured outside MIRAI; the next blind round and the proof (A.5) measure the rest.
- The tests that go through the real launcher run on macOS only; CI skips them.
- `recheckPlan` and `needs-ticket` work only once parts A and B call them; their tests call them directly. The journal line `plan_check` is built but not yet written.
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
