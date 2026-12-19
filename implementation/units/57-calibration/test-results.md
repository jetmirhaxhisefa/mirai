# Unit 57 test results (Phase 1a after check 2)

Branch `unit/57-build` (draft PR #254, https://github.com/jetmirhaxhisefa/mirai/pull/254), from
`main` 341acf6f.

- **Full suite** (`caffeinate -i npm test`, once, at 41dc9e22, 68 min): 1914 of 1915. The one red was
  `test/agent/naming.test.js` T8: the publish hint said "merge request" outside the host-words helper
  (found by CI on the same head too). Fixed in f6ac141a (the hint says "publishes a ticket's documents
  itself"), and the naming test ran 3 of 3 on its own after the fix.
- **CI** on f6ac141a: ubuntu Node 22 and 24 green, thrice Node 22 and 24 green.

## Unit tests

- **Thrice** (`scripts/thrice.mjs` at 23bb3b34): all 20 new or changed test files passed 3 times out of 3
  (60 of 60 runs). Added after that run: `test/calibration/rehearsal57.test.js` and the u57 case in
  `test/calibration/rehearsal-r7.test.js` (22 tests, green), run 3 times on their own since (5 + 18 tests, 3 of 3). Changed after the run, each 3
  times on its own: `test/review/review-mr.test.js` (F196, 12 tests, 3 of 3), `test/agent/naming.test.js`
  (after CI found a host word in the publish hint, 9 tests, 3 of 3).

## Rehearsal (spec A.4)

| Part | Home | Launches | Result |
|---|---|---|---|
| R1 (stand-ins) | `~/.mirai-probes-u57-r1-tESzOf` (deleted on pass), J2's `u57-r1c-*` (deleted on pass) | 0 | **pass** 18/18. Two tries before this failed on the harness only: the stand-in ship wrote no `mr_opened`, so the shadow saw `ship` where it expected `opened` (fixed: the stand-in records the push and the MR, as the real ship does); and the note check didn't allow the park note's "Evidence: <path>" tail, which every park note has (fixed). Results: `~/.mirai-probe-results/u57-r1/2026-12-19T14-56-32-290Z/`, `~/.mirai-probe-results/u57-r1c/2026-12-19T14-56-30-326Z/` |
| R3 (seeded store) | `~/.mirai-probes-u57-r3-fmsMmp` (deleted on pass) | 0 | **pass** 11/11: 8 sections; BKT-2 excluded in no number; the byte search; `--from` the same; the session argv. Results: `~/.mirai-probe-results/u57-r3/2026-12-19T14-50-59-512Z/` |
| R4 (F189) | a forced failing `u57-r4-*` home, removed after the check | 0 | **pass** 7/7: no R1, R1c or R3 home left; their results kept; a failing step keeps its home and prints "probe home kept (a step failed): <path>" |
| R2 (real) | `~/.mirai-probes-u57-r2-I5XDCG` (prep `--kind u57` at 23bb3b34, seeded: old `docs/mirai` removed; deleted after the results were recorded) | 31 launches, about 1% of the week (the launches' measured shares; 1 unmeasured) | **9 of 11**, both reds explained below. Results: `~/.mirai-probe-results/u57-r2/` (`r2-checks.json`, `r2-A.json`, `r2-B.json`, `r2-B2.json`, `commands.tsv`, the redacted `session.txt`) |

### R2, ticket by ticket

- **Try 1 of A**: the session stopped at once: MIRAI's tools weren't connected (R7's prep doesn't
  install the session's server in the probe's own Claude Code config). The session gave the exact fix
  (`CLAUDE_CONFIG_DIR=… mirai session-server install`). Harness fixed: it runs that install first, as
  the developer would. 0 launches.
- **A, SAMPLE-69** (a UI story with e2e): `/mirai ticket` → Tess → `mirai approve --file` → plan
  approved → Kai, Ivy's browser test (`e2e/tests/j2-add-task-done.spec.ts`), Rex, QA pass on the
  first round, proofs, PR #60. The harness made the owner's one-line edit on the PR
  (`frontend/src/components/TaskList.tsx`), then `mirai review-mr SAMPLE-69` → `m`: refused,
  exit 4, "Two ways on: merge it on the host as an edited ticket (your next MIRAI command asks why),
  or mirai send-back SAMPLE-69" and the Next names send-back, not review-mr (**F193 pass**). The
  harness merged #60 on GitHub. A later command asked the minutes, then why (`judged_time` at
  `next-command`, one `judged_edit`), and `metrics --judged` shows A `fail` / `edited` / `style`.
  F191's shape (QA never opened a screen) didn't show: QA opened screens on round 1.
- **B, SAMPLE-70** (a bug, no e2e): its premise was wrong. The sample app's TrimStrings middleware
  already makes the API refuse a title of only spaces, so Kai's red test passed before any code and
  the build blocked. MIRAI's ladder climbed as designed: a fresh try, a clean rebuild, a re-plan
  (waited at the plan gate, approved), then blocked again; the session stopped "the ticket's premise
  needs the product owner's decision". A real stop, not an intervention. The session can't type
  `/mirai` itself (Claude Code's `disable-model-invocation`), so after a stop it asks you to; the
  harness now types the `/mirai run|resume|…` the session asks for, as the developer would.
- **B2, SAMPLE-71** (the real bug Kai found: the form showed its own text for a blank title):
  ticket, approve, plan, Kai, Rex, QA, PR #63, `mirai review-mr SAMPLE-71` → `m`: merged (signed),
  then the minutes. **Merged.**

| Check | Result |
|---|---|
| A (F191, watched): no-screen QA re-runs by itself, nothing parks | pass (the shape didn't show) |
| A (F193): edited head refused, both ways named, no review-mr loop | **pass** |
| A: merged on GitHub | pass |
| A: the next command asks the minutes, then why | pass |
| `metrics --judged`: A fails "edited" with its reason | pass |
| B (F192): the first command refused for A's minutes, naming the command to run again | **fail, explained (F196)**: the refusal came at the session's 6th turn, not its first. `review-mr`'s judged gate had read the host 14 s before the GitHub merge and cached "not merged" for 5 minutes, so B's first commands didn't see it. When it came, the refusal's text was right: "…then run it again: mirai …", and the session ran `mirai judge --time SAMPLE-69` and went on by itself. F196 fixed in this build |
| B (F192): no ticket file by hand, no git push | pass (A, B and B2) |
| B (F190): `mirai inbox` lists the waiting ticket | **not reached**: neither session ran `mirai inbox`. Each went straight to the `mirai approve <KEY> --file …` its Next line gave. R1 (d) covers the inbox with stand-ins |
| B merges | pass (B2) |
| 0 interventions, 0 golden-path gaps | pass |
| The shadow: 0 unexplained `phase_disagree` | pass (0 in all) |

**R3 over R2's store** (`r3.mjs --store`, home `u57-r3-5mdyI3`, deleted on pass): **12/12**. The
review was written with every section: 3 judged tickets, all counted. Section 6's biggest waste is
(c) repeated build launches at size S, 35% of the counted weighted tokens (SAMPLE-70's ladder).
`~/.mirai-probe-results/u57-r3/2026-12-19T18-36-02-882Z/cost-review-r2.md`.

**Tokens**: `untoken.mjs` deleted the probe's Claude token copy and logged its gh out. Checked: the
token file is gone, and `gh auth status` says not logged in. Then the home was finished: results
copied, home deleted.

## Cage and placement notes

- Cage files touched besides the spec's list: `src/agent/inputs.js`, `src/mcp/tools/commands.js`,
  `src/store/journal.js`, `src/trust/snapshot.js`, `src/adapters/claude-code.js`; after R2, F196:
  `src/review/merge.js`, `src/judge/pending.js`.
- Tests placed in files other than the spec names: inputs, the inbox and the approve Next →
  `test/store/lone-docs.test.js`; the host merge (F193) → `test/review/review-mr.test.js`; the
  send-back split → `ivyTakes` in `test/review/send-back.test.js`.
