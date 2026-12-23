# Unit 58h test results

Branch `unit/58h-build` (https://github.com/jetmirhaxhisefa/mirai/tree/unit/58h-build), on the spec
(PR #264, merged into main as d018f22d). Rows 58h-1..58h-7 built; the real-agent rehearsal (Done
when 2) is not run yet: it needs Jet's token copy.

## The cause, confirmed

The 58h-7 reproduction fails on the base exactly as BKT-61 did (F242): the blind hunter launches
with its 3 files, then the edge-cases lens is refused while its launch is prepared:

```
✖ 58h-7: a Thudos-sized ticket (x2) goes plan → build → every review lens and the check → fix → review round 2 with no launch refused
  AssertionError: the review's edge-cases launch was refused (bad-inputs): a launch takes at most
  32 input files; the lens before it got 3 input files
```

(base 69f5d9d9 + the test alone, commit de36ea58). The spec's cause holds, with one refinement:

1. `planInputs` fits the ticket's documents to the review's `PLAN_INPUT_LIMITS` (27 files, 1 MiB):
   26 documents + index.json.
2. The review adds `review.diff`, `review-files.json` (and on other tickets `test-changes.json`,
   `test-unlocks.json`, `replaced*`, `delta.diff`, `prior-findings.json`) on top.
3. `wholeChangeInputs` gets the slots left (here 3), fills them with changed files, and then writes
   `related-tests.json` **without a slot** whenever the change has tests: folder 33 files.
4. The blind hunter takes the diff only (3 files) and passes; `edge-cases` (`inputs: (all) => all`)
   gets 33 and `checkInputs` throws `bad-inputs`. `intent-alignment` would add `intent.md` too.

The same "fitted, then added on top" pattern was in the build's red rounds (`red.json`), every fix
round (`findings.json`, `trace.json`, `failures.json`: 31 + index + 1 = 33 on a large ticket), the
plan's fix launch (`last-plan.md`), QA and E2E (`qa.json`, `problems.json`, …), the review's check
and its follow-up. All of them now fit through the one fitter.

After the build the same test passes: every lens, the check, the fix round and review round 2
launch; each lens's index.json names exactly its files.

## What was built

| Row | What | Where |
|---|---|---|
| 58h-1 | One fitter: `fitInputs` (files with ranks; required never leave; the rest leave lowest rank first, the changed files largest first; index.json counted and told what left), `withStepFiles` (a step's own files added and the folder fitted again), `fitLaunch` (the last fit before every launch, in `launchAndLog`: a folder that fits passes untouched; this also covers the document steps: Tess, Nora, Arlo, research, investigations, verify-app). `planInputs`, plan (last-plan.md), build (red.json), fix (findings/trace/failures.json), review (one fit of documents + review files + whole change; the check; the follow-up), QA and E2E go through it. Ranks are A.1's: required → named ADRs → HLD/LLD/tech note → epic and defining docs → signed context conventions → root CONTRIBUTING/CONVENTIONS → other ADRs → sibling plans → related tests → changed files. | `src/agent/fit.js`, `src/agent/inputs.js`, `review.js`, `build.js`, `fix.js`, `plan.js`, `qa.js`, `e2e.js`, `run.js` |
| 58h-2 | `INPUT_LIMITS` is `{ bytes: 4 MiB }`: no file count. The strict check keeps names and bytes; past the bytes it throws `inputs-over-budget`, worded as a MIRAI bug, with a recovery-map row (`mirai resume`). Vera's check refuses by bytes only. | `src/launch/strict.js`, `src/verify/run.js`, `src/run/exits.js`, `src/review/whole-change.js` (slots unbounded) |
| 58h-3 | Each lens gets its own fitted folder: blind hunter the diff; every other lens the review's own files, the code (changed files, related tests), conventions (56b-2) and the named ADRs, plus: edge-cases the design docs; intent-alignment the design docs, epic and defining docs, intent.md; security the design docs and other ADRs; architecture the design docs, epic and other ADRs; verification-gap nothing more. Each index.json carries from/path/why and the review's left_out. | `src/review/lenses.js` |
| 58h-4 | `run_finished` keeps `stop_why` and `stop_next` (one line each) for a refused stop; `stop_code` was already there. The report's header and rest say the why and "(the rule: <code>)", then "what to do"; the session's queue end and one-ticket end say them too. | `src/run/drive.js`, `queue.js`, `src/store/run-log.js`, `src/reports/model.js`, `views/common.js`, `src/run/end-report.js`, `src/cli/commands/run.js` |
| 58h-5 | `/mirai report` takes `run_id` (and a run id given as `ticket`, the pilot's slip, is taken as the run id). The CLI already took it. | `src/mcp/tools/commands.js` |
| 58h-6 | A refused stop's way forward is the report's Next, before the inbox's documents and earlier waits; a gate this run reached still comes first. | `src/reports/model.js` |
| 58h-7 | The reproduction: 60 documents, 14 accepted ADRs (all `governed_by`), 20 context conventions files, a 50-file change (10 tests); plan → build → 6 lenses → check → fix → review round 2, stand-in claude, real launch preparation (macOS; CI's macos job). | `test/agent/fit-58h.test.js` |

What's logged (spec): `run_finished.stop_why`/`stop_next`; `agent_run.inputs_left_out` ([{ name, why, bytes }], at most 40) for every launch the fitter left a file out of. No new journal events.

## Unit tests

- `test/agent/fit-58h.test.js` (58h-7): fails on the base (above), passes on the branch.
- `test/agent/fit.test.js` (8): the ranks; no count (300 files); the leaving order and index.json;
  required too large → `inputs-too-large`; `withStepFiles`; each lens's folder; `fitLaunch`;
  `refusedFields` and the run-log schema; the report's why/rule/Next and its order against documents
  and a this-run gate; `runStateWords`; `/mirai report` with a run id.
- Changed for the byte-only cap: `test/agent/plan.test.js` T3, `test/agent/inputs.test.js` (56b-1
  root CONVENTIONS.md), `test/launch/strict.test.js` 15a T8 (bytes → `inputs-over-budget`, no
  count), `test/documents/tess.test.js` (Vera: 35 tickets now fit; past the bytes, refused).

## Full suite (Mac)

**Not finished: the machine ran low on memory and the full suite was stopped.** Another full
suite (P01+P04's) was running at the same time. `caffeinate -i npm test` at 649da626 ran for 84 min.
When it was killed it stood at 1486 tests: 1397 passed, 75 cancelled by the kill, 14 marked failed.
None of the 14 has an assertion or error message in the log. They are tests that were running when
the process was killed (redteam 18a–18d, 21c/21d, 24a h-review-diff, 25a, 42b, 43 T6, T4b, the
long `build.test.js` and `trace.test.js` files). The `test/run/*` files never started. A clean run
on a quiet machine is still owed before approve.

Run on their own (passing):

| Files | Result |
|---|---|
| `test/agent/review.test.js` + `test/agent/fit-58h.test.js` (`--test-concurrency=1`, 10 min) | 27 of 27 |
| `test/agent/fit.test.js` | 8 of 8 |
| `test/documents/tess.test.js`, `test/agent/inputs.test.js`, `test/agent/plan.test.js`, `test/launch/strict.test.js`, `test/review/lenses.test.js`, `test/review/whole-change.test.js`, `test/verify/*` | 105 of 105. The 2 that failed at first were the old tight-budget expectations: fixed, then green on their own |
| `test/run/exits.test.js`, `test/reports/model.test.js`, `test/mcp/commands.test.js`, `test/run/end-words.test.js`, `test/run/error-stop.test.js` | 56 of 56 |

## Findings rows

58h closes, on PR #260's branch (docs/f218, not edited here):

- **F242**, all four fixes: (1) a refused stop prints its reason in the session's run end and in
  `mirai report`; (2) its own way forward comes first; (3) `mirai report <run id>` works (also from
  the session); (4) the review never builds a launch past the limit: every lens is fitted.
- **F231**, the part about the count: no input-file count can stop an agent any more. Not built
  here (left for 58a if Jet still wants them): bundling a set into one `tickets.md`, and checking
  the byte cap against the epic-size setting's largest set with a message naming the setting. With
  the count gone, a Tess fix round on ~20 tickets fits by bytes; a set past 4 MiB is refused before
  the launch (`inputs-too-large`), not by the launch.
- F236 part (4) (phantom approvals pushing the run's Next aside) is covered for refused stops by
  58h-6; the phantom approvals themselves stay in 58a.

## Not done here

- The rehearsal (Done when 2): sample app, Thudos-sized epic, `/mirai run <epic>`, then a forced
  refusal shown in the session and `mirai report <run id>`. Needs Jet's token copy. The harness is
  `test/probes/rehearsal58h/` (its README has the order of commands; every script's `--dry-run`
  passes, no launch): seed's dry run approves both tickets in a scratch clone, shows SAMPLE-582's
  plan step refused before any launch (`ticket-changed`), and MIRAI's fitter giving every lens but
  the blind hunter 35–36 input files (the old count refused past 32).
- Release 0.5.1 after Jet's approve.

## Rehearsal (2026-12-22, real agents, Claude Code 2.1.341): pass 10/10

Probe home `~/.mirai-probes-u58h-rzk6gG` (deleted on pass; results in `~/.mirai-probe-results/u58h/2026-12-22T10-21-33-645Z`).

| Check | Result |
|---|---|
| inputs | 29 documents, 14 ADRs, 10 context files; lens files: blind-hunter 3, edge-cases 35, verification-gap 35, intent-alignment 36, security 36, architecture 36 (the old cap was 32) |
| started | `/mirai run SAMPLE-E58` from the session (request q-20261222095415-5fa3b6ee) |
| plan | SAMPLE-581's plan waited (high risk), approved |
| lenses | all 6 returned |
| noRefusedLaunch | none |
| qa | round 1 pass |
| landed | SAMPLE-581 landed by machine in the epic SAMPLE-E58 (sample-app MR 64) |
| refusedRun | run r-20261222-102016-187a: `stop_code` ticket-changed, `stop_why` and `stop_next` kept |
| refusedSession | the session's run end shows the why, the rule and the Next |
| refusedReport | `mirai report <run id>` and `/mirai report <run id>` show the why, the rule and the Next |

Usage: 13 launches, under 1% of the week. No launch had files left out (the Thudos-sized set fits the byte budget).

**Seen, not 58h's (go to Unit 1 / 58a):**
- After the plan approval, the epic run needed a second `/mirai run` (F240).
- After SAMPLE-581 landed, the epic run did not go on to SAMPLE-582 by itself; the harness's fallback `/mirai run SAMPLE-582` started it. The session first said it was moving on, then corrected itself.
- At the plan wait, the session also tried `mirai approve --file` on 4 initiative documents (each exit 2, nothing changed): the inbox's waiting documents still lead it there (F236's rest).
