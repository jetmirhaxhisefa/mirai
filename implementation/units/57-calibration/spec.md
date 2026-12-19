---
unit: "57"
name: calibration
status: "Check 2 (2026-12-19), for review; not built, not merged. Approved in #243 (2026-12-15, Phase 1a only since 2026-12-17). Check 2 re-checks it against 56b, 56c and 56d as built (main c5b1f39d), follows the roadmap's new order (#251: one release 52–57), and folds in F180–F194 plus F190 as rows 57-50..57-59. Jet's earlier answers (Q-1..Q-11) stand as recorded in A.9. One new question is open: Q-12 (check 2)."
roadmap: row 57 (design/07; R-M4, PM2-16, P10's cold starts; C17 from 55), with F106 (57's half); build order step 3 (#251): "57 Phase 1a + F180"; findings F180, F181, F182, F184, F189, F190, F191, F192, F193, F194 (30-pilot/findings.md, target 57)
depends_on: ["20", "51", "52", "53", "54", "55", "56", "56b", "56c", "56d"]
---

# Unit 57: the calibration run (Phase 1a) and the fixes before the release

## Check 2 (2026-12-19)

What changed since #243, and why:
- **Order.** 57 now comes **before** the release, not after it: 56d → 57 → **one release 52–57** with one red team → the 15 judged tickets (roadmap #251). The Phase 1a patch release (Q-9 B) is gone, so 57 costs no Thudos round of its own.
- **Already built, not built again.** The quality harness (57-16..57-18) was built during R7 and 56d: seeds, `arm.mjs` (`before`), `compare.mjs`, labels, the catch rate (4 of 4). 56d also built the judged recording and `mirai metrics --judged`. 57 reuses both. It adds a second reader for neither.
- **What 57 still builds of Phase 1a:** per-launch numbers in `metrics/1` (57-10), the measurement marks (57-11), the cost review (57-12..57-14, 57-24) and its session entry (57-15, back from P54 under the session-commands rule: the release's red team covers the cage file).
- **The cost review covers the 15 judged tickets** (the 2026-12-17 decision), read from the judged marks, after the C checkpoint. The cost review's exclusions never change a judged result.
- **Ten findings become rows 57-50..57-59.** The nine in the brief, plus F190, whose proposed target is also 57.
- The clash list is in A.3. The 2026-12-15 text, with Jet's answers, stays as history in A.9.

## Why

The 15 judged tickets are the MVP's go or rethink. Two things must hold before they start:
- **The numbers are recorded per launch.** A ticket's cost can't be split by launch afterwards. F106's 114-turn e2e launch shows only as an average in today's `metrics/1`.
- **The stops 56d's rehearsal found are fixed.** Each one would cost a judged ticket an intervention or a false fail. Examples: QA parked on a screen it never opened (F191). A refusal named only itself (F193). The session wrote a ticket by hand (F192). Ivy's old e2e test survived a re-plan (F180).

## What 57 builds (rows in A.1 and A.2)

1. **Per-launch numbers** (57-10): `launches[]`, the declared size, the ticket type and the e2e flag in `metrics/1`. These are read from the same ticket reader that `--judged` uses.
2. **The cost review** (57-11..57-15, 57-24): `mirai metrics --cost-review` over the judged tickets. It shows usage per step and size, the top 3 sources of waste, proposed values (for P54), the e2e loop count, and a "MIRAI's fault?" list for you to mark (Q-5 A).
3. **The harness baseline, committed** (57-19): the before arm at today's seed hash, with s2/s3's clean rows from 56d. That arm file was lost with its probe home, which is F189's cost.
4. **Ten fixes:**
   - Ivy re-runs after a plan change, and a send-back finding on an e2e file goes to her (F180, 57-50).
   - QA re-runs once by itself when it never opened the screen, before it parks (F191, 57-55).
   - Stop texts that name the way on: F181 (57-51), F184 (57-53), F190 (57-59), F192 (57-56), F193 (57-57).
   - `/mirai help --all` in the session (F182, 57-52).
   - A control's estimate that never shows 0 (F194, 57-58).
   - Probe homes deleted on pass, their results kept (F189, 57-54).

**Not in 57:** budgets, enforcement, the size class, rollback, cheaper models (post-MVP P54). The 20-seed harness (58a). The phase machine deciding (58b). F185 (58b).

## What changes for you

- After the 15 tickets, one command writes the cost review. You mark the "MIRAI's fault?" lines and approve it. P54 is built only if it shows real waste.
- Fewer false stops on judged tickets (F191, F180).
- Every refusal names the way on. Example: after your hand edit, "merge it on the host as an edited ticket (the next command asks why), or `mirai send-back <KEY>`".

## Order

56b → R7 → 56c → 56d → **57** → one release 52–57 and the Thudos update (one full red team) → the 15 judged tickets → the cost review (57's last step, after the C checkpoint).

## Done when

1. The new and touched tests pass 3 times each (56d-14's thrice job). CI is green. The full suite passes 3 times in a row under `caffeinate -i`.
2. The exit test is green. The fix-rule pin is not raised. The shadow replay shows 0 unexplained disagreements, including F180's and F191's new moves.
3. **The rehearsal passes** (A.4), using at most **6% of a week** of real agents. It re-tests F191 and F193 on the sample app.
4. Every finding 57 touches is marked in `30-pilot/findings.md`. The docs are done (57-30).
5. Then the release 52–57, with one red team. 57 runs no red team of its own.
6. **After the 15:** the cost review is generated, marked and approved by you, and copied into this folder.

## Cost

- **Build:** smaller than 56d. Two metrics readers, one generator, and ten small fixes, all local.
- **Rehearsal:** about 30 real launches plus about 20 developer-session turns, which is **about 3–5% of a week**. It stops and reports before 6%. Everything else is stand-ins.
- **Red team:** 0 of its own. 57 changes two cage files (`src/agent/inputs.js`, `src/mcp/tools/commands.js`), and the release's single run covers them.

## Thudos impact (details in A.5)

- **No Thudos step of its own.** 57 rides in the 52–57 release: 55's steps 1–8, then one full `mirai redteam run --kept` (about 75–80 minutes).
- After the 15 judged tickets: `mirai metrics --cost-review` on your laptop. You mark it, approve it, and Claude copies it into MIRAI's repo by PR.
- What you see on Thudos is listed under "What changes for you".

## Open questions

**Q-12 (check 2), answered A: the 5 calibration tickets inside the 15.** Interview: ~85%. Pick: ~75 (product).
Q-4 A asked for 2 small, 2 medium and 1 small epic of 2–3 tickets run unattended. Since 2026-12-17 they count among the 15. 56d's mix (Q-3 A) is a target: 3 medium or large, 3 UI, 3 bugs. The cost review now reads all 15.
- (A) **Fold them into the mix as a target.** Add "at least 2 small, and one small epic of 2–3 run unattended" to 56d's mix line. A shortfall is shown, never a block. The roadmap's "5 calibration tickets marked" becomes those rows in the measurement marks.
- (B) Required: the 15 must include them, and the run waits for the backlog to fill them.
- (C) Drop the 5-ticket shape. The cost review takes whatever the 15 are.
- **Recommended: A.** It keeps the unattended epic, which is the only overnight data before Milestone D, and it follows your Q-3 A rule (real work, a target).
- **Answer: A (Jet, 2026-12-19).** The mix gains "at least 2 small, and one small epic of 2–3 run unattended" as a target; a shortfall is shown, never a block.

---

## Appendix

### A.1 Phase 1a rows after check 2

The requirement text and tests are in A.9 (history). Only the changes are listed here.

| # | Status after check 2 | What changes |
|---|---|---|
| 57-10 | **Build** | `launches[]` per ticket row: launch id, step, round, tier, `model_used`, outcome, turns, tokens in, out and cached, weighted tokens (in + out + 0.1 × cached, C4), minutes, limit share, `run_tests` calls. Also `size_declared`, `ticket_type`, `e2e`. The three come from the ticket reader `src/metrics/judged.js` already uses for the mix (one reader, mine). `budget` and `tier_source` are not added (P54). `RAW_FIELDS`/`TICKET_FIELDS` gain the fields |
| 57-11 | **Build, changed** | The set's tickets are the store's judged tickets (56d-1), not a hand list. `measurement-set.toml` keeps: the seeds, sample-app rows, and `[[marks]]` rows with `key`, `counted`, `excluded_because` (code + finding id), `calibration` (Q-12) and `concurrent_use`. A judged ticket with no mark counts. BKT-59 stays `no`, `mirai-fault`, F99/F110. A mark never changes a judged result (56d-1: a stop is a fail) |
| 57-12 | **Build, changed** | `--set` reads the marks file. The default window is the judged tickets. Section 1's "MIRAI's fault?" list adds 56d's `repeat` parks, `stop_escalated` levels and F191's QA re-runs, beside 56c's `red-test-wrong` re-plans. Section 4 (`tdd` on/off) stays. The judged result is shown per ticket as a column, read from `--judged --json` and not recomputed |
| 57-13, 57-14 | **Build, unchanged** | The proposals are input for P54 only. They are marked "P54 proposal" |
| 57-15 | **Build (back from P54)** | `/mirai metrics --cost-review` on the session list (`src/mcp/tools/commands.js`, quick, read-only). Why: Jet's session-commands rule. With one release red team, the cage file costs nothing extra |
| 57-16, 57-17, 57-18 | **Built** (R7 prep, 56c, 56d-6) | Nothing to build. `arm.mjs --arm after` stays refused until P54. Q-10 B applies in P54 |
| 57-19 | **New (mine)** | Commit `arm-before-2026-12-19.json`: the 12-17 arm with s2/s3's clean rows from 56d's H (0 blocking, QA inconclusive, 5 launches each). Each row is marked `reconstructed: 56d test-results`, because the arm file went with its probe home. Regenerate `quality-2026-12-19.md` at hash `adbcdf54…b853`. No re-run: P54 re-runs `before` if it is ever built. Test: `test/calibration/harness.test.js` (the committed arm's hash = the set's) |
| 57-24 | **Build** | Unchanged (F106: run → edit → run cycles per e2e launch) |
| 57-30 | **Build, Phase 1a part** | `docs/metrics.md` (`--cost-review`, the new fields). `docs/loop-rules.md`: "no caps until 57" → "no caps until P54". `docs/config.md`: `e2e_budget_minutes` "read by nothing (P54)". `docs/judge.md`: the cost review after the 15. Plus each finding's doc line (A.2) |
| 57-1..57-8, 57-21, 57-22, 57-40..57-46 | **P54** (unchanged since 2026-12-17) | — |

### A.2 The findings, as rows

| # | Finding | Requirement | Test / rehearsal |
|---|---|---|---|
| 57-50 | **F180** (Jet OK) | (1) `e2eNext` (`src/agent/e2e.js:376`) takes Ivy's last `written` record as standing only when its `plan_sha256` equals the current plan's. Otherwise her step runs again, why `plan-changed`. (2) A send-back finding (`mirai send-back`, not only Rex's) on an E2E path goes to Ivy, as `splitFindings` does for Rex's (`src/agent/fix.js:286-305`). (3) The phase table knows the move, and 56d K14's known risk is closed | `test/agent/e2e.test.js`: a re-planned e2e ticket → `e2e`, `plan-changed`; the same plan → goes on. `test/review/send-back.test.js`: a send-back finding on `frontend/e2e/*` → Ivy's round, Kai's list empty. Replay 0 unexplained. R1(b) |
| 57-51 | **F181** | `noTicketHint` (`src/agent/inputs.js:133`, cage) names `mirai run <KEY>` for a lone ticket, not `docs publish`/`docs merge` | `test/agent/inputs.test.js`; R1(d) |
| 57-52 | **F182** | The session's `help` takes `--all` (`src/mcp/tools/commands.js:54`, cage) | `test/mcp/commands.test.js`: `/mirai help --all` → the full list |
| 57-53 | **F184** | A `repeat` park from the ladder writes one sentence: "The same stop came back with nothing changed: <code>; tried: <levels>." The loop guard's `repeat` (`src/loop/park.js:14`, after a re-plan) keeps its own sentence. The two are never joined | `test/run/escalate.test.js`: the note's exact text; R1(c) |
| 57-54 | **F189** (Jet OK) | A helper `test/probes/home.mjs`: `probeHome(kind)` makes `~/.mirai-probes-<kind>-*`. `finish(home, { ok, results })` first copies the named result files to `~/.mirai-probe-results/<kind>/<stamp>/` (outside the home). It deletes the home on pass and keeps it on failure, printing its path. A rehearsal that spans scripts deletes at its final `checks.mjs` pass. Every script that makes such a home uses the helper | `test/probes/home.test.js`: pass → home gone, results kept; fail → home kept. A source scan: no file under `test/` makes a `.mirai-probes-` home without the helper. R4 |
| 57-55 | **F191** | QA's result where **every** screen criterion is `inconclusive` with no screenshot in its evidence becomes the stop `qa-no-screen-evidence`. Its map row (`src/run/exits.js`, the fix rule) is owner `mirai`, ladder `fresh` → `park`, and its first sighting takes `fresh` at once: one new QA launch with a line "open each screen criterion's screen". A second identical result parks `qa-blocked` as today, with a note naming the re-run. `unclear-ac` needs a quoted phrase from the criterion, or it counts as `inconclusive` (mine) | `test/agent/qa.test.js`: the shape → one re-run, no park; twice → `qa-blocked` with the note; `unclear-ac` without a phrase → `inconclusive`. `test/run/exits.test.js`: the row. R1(a); watched live in R2 |
| 57-56 | **F192** | (1) The minutes refusal (`src/judge/gate.js`, `minutesRefusal`) ends with "then run it again: <the refused command>". (2) The refusal for a ticket file not yet on the remote names `/mirai docs publish <KEY>`, never a `git push`. (3) The session skill says: "never write interview or ticket files by hand; `/mirai ticket` writes them" | `test/judge/time.test.js`: the line names the refused command. The verify refusal's test. The skill text test. R2 (SAMPLE-B) |
| 57-57 | **F193** (56d-3 fixed the asking, not the text) | The `mr-head-moved` refusal of `mirai merge`/`review-mr` (`src/review/merge.js:66`) and the packet's "someone pushed after MIRAI" line name both ways on: "merge it on the host as an edited ticket (your next MIRAI command asks why), or `mirai send-back <KEY>`". It never names `review-mr` alone. The host-side refusals (`src/ship/host.js:408`, `gitlab.js:375`) keep "review it again", because there the head moved after your review | `test/review/review-mr.test.js` and `test/review/host-merge.test.js`: the text. R2 (SAMPLE-A) |
| 57-58 | **F194** | A control's estimate (`src/judge/control.js`) is at least 1 minute when a session or commit was found. With none, it says "none found" (`estimate: null`) and gives no gap flag | `test/judge/judge.test.js`: 8 s → 1; none → "none found". R1(e) |
| 57-59 | **F190** (proposed target 57; not in the brief's list, folded here) | (1) `mirai inbox` lists a lone ticket that `/mirai ticket` wrote and Vera passed but that isn't approved yet, with its approve command, read from the session's ticket requests. (2) The approval's Next names `/mirai run <KEY>` for a lone ticket. (3) Tess's last line agrees with her result | `test/inbox/inbox.test.js`; the approve Next in `test/cli/cli.test.js`; Tess's line in `test/documents/tess.test.js`; R1(d), R2 (SAMPLE-B) |

### A.3 Clash check 2 (main c5b1f39d)

Checked against 56b, 56c and 56d's specs and test-results, the code at c5b1f39d, roadmap #251, and the findings file. The reference repos were not needed: no decision here turns on them.

| # | Clash | Resolution |
|---|---|---|
| K2-1 | **Order**: the spec says release → 57; #251 says 57 → one release 52–57 | Fixed (Order; A.9's decisions row). 56d's A.12 "57 Phase 1a as a patch" is superseded too |
| K2-2 | **Q-9 B** (1a as a patch release with no red team) | Superseded: there is no patch. Q-9 stays as history |
| K2-3 | **Harness built**: 57-16..57-18 exist (`test/probes/calibration57/*`, `test/calibration/{harness,compare,labels}.test.js`) | Marked built. 57 builds none of it again |
| K2-4 | **Baseline lost**: 56d's H rows (`arm-before-20261219T000333.json`) were never committed, and the home is deleted. `quality-2026-12-17.md` is at the old hash | 57-19: reconstruct and commit, with no re-run. 57-54 keeps results before deleting from now on |
| K2-5 | **Judged recording** (56d-1..5) vs 57-11's hand set | The judged marks are the set (56d K6 taken further). The marks file holds only exclusions and the calibration flag |
| K2-6 | **Size and type twice**: `judged.js` already reads size, type and UI from the ticket file | 57-10 uses the same reader |
| K2-7 | **Exclusion vs judging**: 57's MIRAI-fault exclusion vs 56d's "a stop is a fail" | Different questions. An exclusion removes a ticket from the cost numbers only, never from the judged result |
| K2-8 | **The cage test** C16 / P02's `cage-unchanged` | Gone (F188, Jet A 2026-12-19). The "Phase 1a changes no cage file" test is dropped. The release's red team covers 57's two cage files |
| K2-9 | **57-15 in P54** | Back in 57 (session rule; no extra red team) |
| K2-10 | **The fix rule** (56d-13) vs F180/F191 | F191 is a map row, not a `drive.js` branch. F180 is in `e2eNext`, outside the pinned `nextStep`/`afterStep`. The pin can't rise |
| K2-11 | **The shadow** (56d-10) vs the new moves (Ivy again after a re-plan; QA again) | Moves added to `src/run/phases.js`. The replay fixture regenerated. 0 unexplained |
| K2-12 | **Parks never escalate** (A.4 of 56d) vs F191's re-run | The re-run happens before any park: the QA result is a MIRAI-owned stop, and its `park` level is today's `qa-blocked` |
| K2-13 | **F193 vs 56d-3/F195** | 56d-3 made the host-merge path ask why. F193's text still loops (`merge.js:66`). 57-57 fixes only the text |
| K2-14 | **F184's two `repeat` sources** | The ladder's park and the guard's park get distinct notes (57-53) |
| K2-15 | **Q-4 A's 5 tickets vs 56d's mix (Q-3 A)** | Q-12 (check 2) |
| K2-16 | **The cost review's timing**: after the 5 → after the 15 | After the C checkpoint (2026-12-17 decision; roadmap row 57's done line). It doesn't block the release |
| K2-17 | **56b-6 (F160)**, 56c's re-plan (`red-test-wrong`), set-aside and `host-transient` | No clash. The cost review lists `red-test-wrong` re-plans and set-asides as "check" items |
| K2-18 | **C17**: P02/P03 merged (#241) and shares the subscription | Unchanged: no P02/P03 harness during a judged ticket. `concurrent_use` in the marks |

### A.4 The rehearsal

Scripts are in `test/probes/rehearsal57/`, from `rehearsal56d/`. Homes are `~/.mirai-probes-u57-*`, made through 57-54's helper: deleted on pass, kept on failure, with results copied first. Everything runs under `caffeinate -i`. Results go in `implementation/units/57-calibration/test-results.md`. If a step fails, MIRAI is fixed, not the test, and the step runs again.

- **R1, stand-ins** (stand-in claude, fake `gh`, a dummy token; 0 real launches):
  - (a) **F191:** a stand-in Ivy gives every screen criterion `inconclusive` with no screenshot. QA re-runs once by itself (`stop_escalated`, `fresh`), the stand-in passes, and the ticket goes on to the proofs with no park. The same shape twice → `qa-blocked`, with a note naming the re-run. `unclear-ac` with no phrase → `inconclusive`.
  - (b) **F180:** an e2e ticket, `mirai unpark --replan` → Ivy's step runs again (`plan-changed`). A `mirai send-back` finding on her spec file → her round, not Kai's.
  - (c) **F184:** 56d's J2 ladder up to the park. The note is one sentence.
  - (d) **F181, F190:** a lone ticket's hint and approval Next name `/mirai run`. The inbox lists the written, checked, unapproved lone ticket.
  - (e) **F194:** a control with an 8-second session → 1. One with none → "none found".
  - (f) **The shadow:** 0 unexplained `phase_disagree` across R1 and R2.
- **R2, real** (the sample app on GitHub, judged, supervised; the pty plays you):
  - **SAMPLE-A, a small UI story with e2e.** Real Kai, Ivy, Rex and QA. F191 is watched live: if QA round 1 shows the shape, the re-run fires and nothing parks. Either way the result is recorded. Then the harness makes a one-line owner edit on the PR. `mirai review-mr` → `m` refuses and names both ways on (**F193**), with no review-mr loop. The harness merges on GitHub. The next command asks the minutes, then why. `metrics --judged`: A fails "edited" with its reason.
  - **SAMPLE-B, a small bug, no e2e, from the developer session.** It starts right after A's host merge. The session's first command is refused for A's minutes, and the refusal names the command to run again. After the minutes, the session runs `/mirai ticket`. It writes no ticket files by hand and does no `git push` (**F192**). The inbox lists B for approval (F190). Then the normal path to merge.
  - Pass: everything above, plus 0 interventions and 0 golden-path gaps (each becomes a fix and a re-run).
- **R3, the cost review** (0 real): on R2's store, and on a seeded store of 5 judged tickets (one MIRAI-fault park, one ladder `repeat` park, one e2e launch with 9 run-edit cycles). Pass:
  - every section is there, and the excluded ticket is in no number;
  - a byte search finds no title, path or agent text;
  - `--from` an export gives the same numbers;
  - `/mirai metrics --cost-review` works from the session.
- **R4, F189:** after R1–R3 pass, their homes are gone and their results are in `~/.mirai-probe-results/u57/`. A forced failing step keeps its home and prints the path.
- **Usage:**
  - R2 is about 30 launches (A about 18 with e2e and QA, B about 10, plus Tess and Vera) and about 20 developer-session turns.
  - That is **about 3–5% of a week** (56d's J1: 42 runs for 3 tickets).
  - Stop and report before 6%.
  - R1, R3 and R4 cost 0.

### A.5 Thudos impact, in full

- **The release 52–57** follows 56d's A.12, with "52–56d" read as "52–57":
  - `npm install -g` the release, close and reopen the terminal, then `mirai --version`;
  - `mirai init --refresh` by PR into `mirai/pilot`, then `mirai review-mr --update <n>`;
  - **one full `mirai redteam run --kept`, about 75–80 minutes**;
  - then 55's steps 4–8.
- **Red-team cost of 57:** 0 extra. Without 57 in the release, the release would need the same one run anyway.
- **Files `mirai init --refresh` rewrites, added by 57:** `src/metrics/*`, `src/cli/commands/metrics.js`, `src/agent/{e2e,fix,qa,inputs}.js`, `src/run/{exits,phases}.js`, `src/review/merge.js`, `src/judge/{gate,control}.js`, the inbox and approve files, `src/mcp/tools/commands.js`, the session skill text, the docs, and `.mirai/mirai.lock`. Not touched: `.mirai/config.toml`, `.mirai/context/**`, `.mirai/records/**`, the keys, Thudos's code.
- **After the 15 judged tickets:**
  1. Run `mirai metrics --cost-review --set ~/Projects/mirai/implementation/units/57-calibration/measurement-set.toml` (terminal or session).
  2. Mark each "MIRAI's fault?" line (Q-5 A). Claude writes the marks into the file by PR.
  3. Approve. Claude copies the document to `implementation/units/57-calibration/cost-review.md` by PR.
  4. P54 is decided on it.

### A.6 Two developers

| | In 57 | Later |
|---|---|---|
| The cost review | One store: Jet's laptop and Jet's judged tickets. A colleague's numbers stay in their own `metrics` (56's Q-4 C) | Team pack: P10 |
| The marks file | In MIRAI's repo, written by Jet's PRs only | — |
| F193's way on | Works for whoever owns the ticket. The host merge is asked on the laptop that ran it (56d's per-laptop minutes) | Shared approvals: P09 |
| F191's re-run, F180's re-run | Per laptop. A ticket another laptop holds (55-35) is never re-run here | — |
| F192's refusal | Per developer session | — |
| Probe homes (F189) | Per machine, under that user's home | — |

No two-developer rehearsal in 57: nothing here is shared between laptops. The final two-developer rehearsal stays at the end of the MVP.

### A.7 What's logged

Checked against design/13 §2 and design/09 §4 (rows 2, 7, 8, 9). 57 owns no 13 §2 row. **Cost** (units 20, 56) gains the per-launch view, and M4 "by size" gains the declared size.
- **`metrics/1`:** `launches[]`, `size_declared`, `ticket_type`, `e2e` (57-10).
- **Run log:** no new event. F191's re-run is a `stop_escalated` line (`code: qa-no-screen-evidence`, `level: fresh`). F180's re-run is an `e2e_run` with `why: plan-changed`.
- **Journal:** no new line. `judged_control` may carry `estimate: null` (F194).
- **Committed in MIRAI's repo:** `measurement-set.toml` marks (keys, codes, finding ids), `arm-before-2026-12-19.json` and `quality-2026-12-19.md` (sample app only), and later the approved `cost-review.md` (keys, steps, numbers).
- **Kept local:** the generated `cost-review-<date>.md` in the store's `reports/`, and `~/.mirai-probe-results/`.

### A.8 Tests

Each row's test is in A.1 and A.2. New: `test/calibration/cost-review.test.js`, `test/calibration/set.test.js`, `test/probes/home.test.js`. Touched: `test/cli/metrics.test.js`, `test/agent/{e2e,qa,inputs}.test.js`, `test/review/{send-back,review-mr,host-merge}.test.js`, `test/run/{exits,escalate,phases}.test.js`, `test/judge/{time,judge}.test.js`, `test/mcp/commands.test.js`, `test/calibration/harness.test.js`, `test/inbox/inbox.test.js`, `test/cli/cli.test.js`, `test/documents/tess.test.js`, and `test/store/logs.test.js`. Every new test that needs no Docker, cage or macOS runs on Ubuntu. All run 3 times (56d-14).

### A.9 History: the spec as approved (#243, 2026-12-15, with the 2026-12-17 decisions)

Kept as approved, with one edit: the Order row (check 2). Where it differs from A.1–A.8 above, check 2 wins.

#### Decisions of 2026-12-17 (Jet, 2026-12-17, external review design/21)

These override the rest of this spec where they differ. Jet confirmed them with an explicit
"yes" on 2026-12-17 (`design/21-external-review.md`; roadmap `design/07` version 7).

| What | Now | Was |
|---|---|---|
| **Scope** | **Phase 1a only:** the `metrics/1` additions and per-launch numbers (57-10), the measurement set (57-11), the cost review (57-12..57-14), the quality harness with its seeds (57-16..57-18), F106's e2e loop count (57-24), the docs for these (57-30, Phase 1a part) | Phase 1a, 1b and 2 |
| **Phase 1b and Phase 2** | **Moved to post-MVP P54** (`design/09` §5): 57-1..57-8 (budgets, enforcement, the `budget` park, the size class, the cold-start allowance, `ticket_estimate` by size), 57-15 (the session entry; Phase 1a's `--cost-review` stays terminal-only), 57-21 and 57-22 (rollback and its signal), 57-40..57-46. Built only if the cost review of the 15 judged tickets shows real waste | Built in 57 |
| **The 15 judged tickets** | **Back before Milestone D** (`design/07`'s C checkpoint): 15 in total, the 5 calibration tickets counted among them; at least 3 medium or large, 3 with UI, 3 bugs; the roadmap's pass marks apply; missed → stop adding units and rethink | After the MVP, through `mirai metrics` (Q-1 B) |
| **Q-1 B** | **Reversed in part:** the 5 real Thudos tickets and the MIRAI-fault exclusion stay; the move of the 15 to after the MVP is undone | — |
| **Q-11 B** | **Reversed:** a data-based stop stands before Milestone D (the C checkpoint) | An information line, no stop |
| **R7** | 55's no-context rehearsal, trimmed to 3 features (an unattended epic of 2 started from the session, a lone ticket with e2e, a bug). Its real runs are the harness's `before` arm. **A planted bug today's setup misses is kept**, and the catch rate is reported; 58a must beat it | A missed seed was "a bad seed: replaced" |
| **Unit 58** | Cut from the MVP: post-MVP P55. C11's notes for 58 hold for P55 | Queued after 57 |
| **Order** | **Check 2 (2026-12-19, roadmap #251):** 56b → R7 → 56c → 56d → **57 Phase 1a + F180 and the findings** → **one release 52–57** and the Thudos update, one full red team → the 15 judged tickets (C checkpoint) → the cost review. ~~56b → R7 → 56c → release 52–56 + 56b + 56c and the Thudos update → 57 Phase 1a → the 15 judged tickets~~ | 57 Phase 1a before the 5 tickets, 1b + 2 after |

#### Why

Every ticket runs the same steps on the same models with guessed budgets. The tiers are D-14's
table, "provisional until calibration (unit 57)" (`src/config/defaults.js:1-2, 45-51`). The turn
caps are constants picked by hand in each step's file (`BUILD_MAX_TURNS = 150`, `E2E_MAX_TURNS =
120`, `QA_MAX_TURNS = 120`, `REVIEW_MAX_TURNS = 80`, `PLAN_MAX_TURNS = 60`). `e2e_budget_minutes:
15` is set and read by nothing (`docs/config.md:126`). The usage check plans each next ticket at a
guessed 2% of the week (`ticket_estimate: 2`, `src/loop/ledger.js:19`).

The pilot shows what that costs:
- BKT-59 was a test-only ticket and used about 1.3 M tokens.
- On BKT-57, one e2e step used 114 turns, 1.1 M tokens and 21 minutes for one `data-testid` line
  and a 3-test spec (F106).

Small tickets pay for the setup of large ones.

57 delivers, in two phases:

- **Phase 1 (built now):**
  - every step's budget (turns, tokens, minutes) from one table, enforced, with a clear
    over-budget outcome;
  - a measurement set and an exclusion rule (a MIRAI-fault park never counts);
  - a cost-review generator that turns `metrics/1` into the document Jet approves;
  - a before/after quality harness on the sample app with seeded bugs;
  - a rollback switch per step;
  - F106's measurement of the e2e step. (F160's rebase fix moved to 56b, Jet 2026-12-17.)
- **Phase 2 (after Jet's 5 Thudos tickets and the approved cost review):** the measured budgets,
  step tiers and optimizations go into the framework defaults, the same for both presets. Each
  one ships only after the harness proves it is no worse.

**The bar (Jet):** no optimization may lower quality. A cheaper setup ships only if, on the same
sample-app tickets:
- the same tests pass;
- QA passes;
- every seeded bug is caught;
- there are no extra rounds.

**Jet's intent (2026-12-15, confirmed "yes")**, in this spec's words:
- **Q-1 B:**
  - 5 real Thudos tickets set the budgets; the sample-app tickets of 55's R7 are extra data.
  - ~~The roadmap's "next 15 judged" moves to normal use after the MVP, through `mirai metrics`.
    A wrong budget becomes a finding.~~ **Reversed (Jet, 2026-12-17, external review design/21):**
    the 15 judged tickets come back before Milestone D, the 5 counted among them.
  - A ticket with a MIRAI-fault park never counts, so BKT-59 is out.
- **Q-2 A:** measure, then a cost review document that Jet approves. It shows:
  - usage per step against ticket size;
  - the top 3 sources of waste.

  Then 57 fixes what it can. The budgets and step tiers go into the framework defaults, the same
  for both presets (C17).
- **Q-3 A:** before and after on the sample app, as above. On Thudos, M1 and M2 are watched
  afterwards. A step rolls back to the old setup if edits or escapes rise.
- **Q-4 A:** the 5 tickets come from Jet's real backlog:
  - 2 small, 2 medium, and 1 small epic of 2–3 tickets run unattended;
  - Jet writes them the 51j way, and Claude checks them before they run;
  - they run only after the 52–56 release and the Thudos update.

#### Clash check (2026-12-15; done before writing)

Compared against: `main` 52e60cc7 (units 52–56 merged; files below read on it); roadmap rows 57
and 58, Milestone C and "MVP success and kill criteria" (`design/07:122, 359-360, 424-446`);
design/13 §1–2; design/09 §4; unit 58 (queued, no spec file yet); P02/P03 (PR #241, branch
`unit/p02-p03-build` at cfe88e86, not merged: its spec §2 and `test/redteam/cage-unchanged.test.js`).
The cage was computed on 52e60cc7 with `cageOf` (`src/redteam/cage.js`): **in the cage** are
`src/config/defaults.js`, `src/config/config-schema.js`, `src/config/load.js`,
`src/config/personal-models.js`, `src/agent/run.js`, `src/agent/tiers.js`,
`src/agent/progress.js`, `src/store/run-log.js`, `src/store/journal.js`, `src/loop/ledger.js`,
`src/status/machines.js`, `src/mcp/**`. **Outside it** are `src/agent/{build,e2e,qa,review,plan}.js`,
`src/run/{drive,rebase,land}.js`, `src/loop/{guard,park}.js`, `src/metrics/*`,
`src/cli/commands/metrics.js` and `src/ship/ship.js`.

| # | What clashes | How 57 resolves it | Another spec or doc must change? |
|---|---|---|---|
| C1 | **Turn caps already exist** as one constant per step: `src/agent/build.js:62`, `e2e.js:62`, `qa.js:60`, `review.js:52`, `plan.js:63`, the launcher's default `src/agent/run.js:46` (40), passed as `--max-turns` (`run.js:529`). Each also has a time limit (`*_TIMEOUT_MS`). But `docs/loop-rules.md:34` says "Turns, tokens and minutes have no caps until the calibration run (unit 57)". | 57-1 moves every constant into one table, **with today's values**, so Phase 1 changes no behaviour. Phase 2 sets the numbers. The doc line is corrected (57-30). | No (docs only) |
| C2 | **Hitting the turn cap is an agent failure today.** Claude Code's `error_max_turns` falls through to `agent-failed` (`run.js:631, 635`). It uses a round and is never given back (`src/loop/guard.js:118` refunds only `env-fault`, `usage-limit`, `refused`). A time-out is `killed` (`run.js:626`). Neither one says "budget". | A new outcome `over-budget` with `over: turns \| tokens \| minutes` (57-3). What it does next is **open: Q-6**. It is never refunded. | No |
| C3 | **`budget` is a park reason nobody uses.** It is in `PARK_REASONS` (`src/status/machines.js:50`), in the park words (`src/loop/park.js:13`) and in the unpark interview's finding parks (`src/unpark/interview.js:33`). That interview asks about review findings, which an over-budget park doesn't have. | Under Q-6 A, an over-budget step parks `budget`. The unpark for `budget` asks no finding questions and offers: retry with one more budget of the same size, re-plan, or drop (57-4). A new budget is human-only, like the `new-budget` gate (`defaults.js:6`). | No |
| C4 | **"Tokens" means two things.** The loop guard's per-ticket books count `tokens_in + tokens_out`, with cached input apart (`guard.js:113-115`). 56's metrics count all three together (`src/metrics/usage.js:9`), so F106's "1.1 M" is mostly cached re-reads. | A budget's `tokens` is **weighted tokens**: input + output + 0.1 × cached (mine; bmad-loop's `cache_read_weight`, see Reference repos). It is defined once (57-2). The cost review shows all three numbers apart (57-12). Neither existing field changes meaning. | No |
| C5 | **`e2e_budget_minutes` is dead config**: `defaults.js:62`, `config-schema.js:257`, and "nothing reads it yet" (`docs/config.md:126`). Its name says "the E2E suite", not Ivy's step. | Retired (mine). The key is still accepted, with a config warning: "no longer used: the e2e step's budget is `[budgets.e2e]` (unit 57)". Nothing reads it. | No |
| C6 | **Tiers can only go up.** `pickTier` raises one tier for size L or high risk (`src/agent/tiers.js:28-32`), keeps judgement steps on deep (`:33-36`), and refuses an `asked` tier below the default (`:37-41`). Build reads only `size === 'L'` (`build.js:534`, `fix.js:248`). A cheaper tier for small tickets needs a lower **default**, not a flag. | 57-5 adds a size class (`small` / `normal`, Q-7) to the table's lookup, **before** the raise for L and risk and before the judgement floor. Both rules stay as they are. Phase 1's values for `small` equal `normal`'s. | No |
| C7 | **The tables are cage files.** `defaults.js`, `tiers.js`, `run.js`, `run-log.js` and `config-schema.js` are in the cage, so Phase 1's enforcement (57-1..57-6) changes the cage hash. So does Phase 2's values change, and so does every later budget fix from a finding (Q-1 B). | One full probe red team for the part of Phase 1 inside the cage (Phase 1b), and one full red team on Thudos per release that carries it. **When each part ships: open, Q-9.** Moving the values into a data file outside the cage, so that later tuning costs no red team, is a change to 18f's boundary. Not proposed: listed under "Moved out". | No |
| C8 | **`metrics/1` has no per-launch rows and no declared size.** A ticket row has per-step totals and launch counts (`src/metrics/usage.js:30-38`). Its `size` is measured only (files, lines, ACs, Code map rows; `src/metrics/metrics.js:139, 339-404`). The ticket's own `size: S\|M\|L`, `ticket_type` and `e2e` flag are not in it. The cost review needs per-launch maxima (F106: one launch, 114 turns) and the declared size. | Additive fields in `metrics/1` (same schema name; 56's guard list extended): `launches[]` (launch id, step, round, tier, `model_used`, outcome, turns, tokens in, out and cached, weighted tokens, minutes, limit share, `run_tests` calls from `agent_tools`), `size_declared`, `ticket_type`, `e2e` (57-10). No pass marks: `marks: null` stays (56's C11). | **56's docs, text only**: `docs/metrics.md` "The raw fields" lists them |
| C9 | **QA and the review can't be skipped.** Every branch needs the `review`, `gate` and `qa` proofs (`src/proofs/records.js:36`, `src/proofs/check.js:38, 92-93`), and 54's `mirai-verify` checks them. The e2e step already runs only on `e2e: true` tickets (`src/agent/e2e.js:343`). | A Phase 2 "skip a step" row may skip only a step that carries no proof: the e2e authoring step, the follow-up review launch (55-31), extra lens passes, or a light text step. For review and QA, Phase 2 may change only the tier and the budget. Skipping a proof step would need a new proof kind and a CI change, so it is not in 57. | No |
| C10 | **Moved to 56b (Jet, 2026-12-17): 56b-6 owns F160 and 53-21's sentence; kept here as history.** **F160: the conflict attempt pushes its markers.** The rebase's conflict path commits the three-way result with markers and pushes it to the host at once (`src/run/rebase.js:154, 169`, `pushRebased` `:198-210`). | 57-25: the conflict path no longer pushes. The resolved head goes to the host through the step that pushes after the attempt passes. Ship already accepts a host branch at MIRAI's own last push as the lease (`src/ship/ship.js:138-147`, `lastPushed`). A park leaves the host at the pre-rebase head. The clean rebase still pushes as today (`:147`). | **53's spec, text only**: 53-21's "pushed with a lease" for the conflict case → "pushed only after the attempt passes (57, F160)" |
| C11 | **Unit 58 (queued)** escalates a light step that fails its check twice, once, one tier up, outside the review rounds (`design/07:360`). 57 may make more steps light on small tickets. Fix launches run as step `build` inside rounds (`fix.js:319`). An over-budget end must not be mistaken for a failed check, or the other way round. | Room for 58: (1) the tier is picked from the table first, then the rollback switch (57-21), then L/risk, then the judgement floor; 58 escalates from that result. (2) `agent_run` logs `tier_source` (`table`, `small`, `rollback`, `personal`, `project`) beside `tier_reason`, and 56's C10 field `escalated_from` stays 58's (already read by `metrics.js:166, 174-175`). (3) `over-budget` is its own outcome: 58 decides whether it counts as a failure, and 57 doesn't retry. | **58's spec, when written**: "a step's base tier is 57's table (size class, then rollback); escalation starts from it; `over-budget` is not a failed check unless 58 says so" |
| C12 | **The judging moves.** Roadmap row 57's "the first 5 tickets set the budgets; the next 15 are judged" and done line "the presets carry measured defaults" (`design/07:359`). "Judged on the 15 pilot tickets after the 5 calibration tickets" and the kill rule "before Milestone D" (`:427-443`). 13 §1 says "The MVP judges D-38 on the 15 pilot tickets after the 5 calibration tickets, before Milestone D". Jet's Q-1 B moves the 15 to normal use after the MVP. | Text edits in the build PR: row 57 (the 5 tickets; the 15 move after the MVP through `mirai metrics`; "framework defaults" for "presets"), the success-criteria section, 13 §1 and D-38. **Q-11** asks the one thing Q-1 B doesn't settle: with the 15 after the MVP, there is no data-based stop before Milestone D. | **07, 13, 04 (D-38), text** |
| C13 | **Milestone C's exit** asks for "a morning report inside the calibrated budgets" (`design/07:122`). Phase 2 lands only after the 5 Thudos tickets. | C's exit is checked after Phase 2 ships; "morning report" becomes "end-of-run report" (56's wording). | **07, text** |
| C14 | **55's personal model file** may set step tiers for the developer's own launches (`src/config/personal-models.js:7-13`). A project rollback could be overridden by a personal tier. | Order (mine): a personal step tier still wins for that developer's own launches and is logged `tier_source: personal`. A rollback restores the **default**; it doesn't overwrite anyone's explicit choice. `mirai models` shows both. | No |
| C15 | **55/56 rehearsal data.** Intent Q-1 B counts "R7's sample-app tickets" as extra data. 55's no-context R7 hasn't run yet: it runs over 55 + 56 after the weekly reset (F152), and its requests file doesn't exist yet. | The measurement set takes R7's tickets as `source: sample-app`. They are shown in their own column and never set a budget alone (57-11). The harness's 3–4 tickets are R7's requests once written (57-15). | No |
| C16 | **P02/P03 (PR #241), its cage test.** `test/redteam/cage-unchanged.test.js:58-70` asserts that **no cage file differs from its merge base with `main`**. On P02's branch that is the point. Once merged, it runs on every branch: 57's Phase 1b (and any unit that changes the cage) would fail it. | P02 should scope the second test to its own PR (skip unless the branch changes none of `UNIT_FILES`' neighbours, or drop it at merge and keep only the first test, `:51-56`). If P02 merges first unchanged, 57's PR deletes or scopes that test, with the reason. | **P02/P03, code**: the test at `:58-70` |
| C17 | **P02/P03 shares the subscription.** Its harnesses run about 70 Haiku launches on Jet's Linux server and stop above 0.80 utilization (P02 spec §2). A launch's limit share "still includes whatever else used your subscription at the same time" (`docs/loop-rules.md`, D-57). | No P02/P03 harness runs while a calibration ticket or a harness arm runs (a line in the measurement set, 57-11). The cost review ranks waste by weighted tokens, which are measured per stream and unaffected, and shows limit share beside them. | No (P02's runbook gets one line at its merge) |
| C18 | **56's no-clock rule** (56-41) covers `src/metrics/`. | The cost review uses no clock to decide anything. Its window is the measurement set's tickets. | No |

**Changes other specs must take:** 53's sentence (C10) is now 56b's, done in 56b's spec PR. 56's docs, the new raw fields (C8).
58, three lines when written (C11). P02/P03, its cage test (C16). Design text: 07 (C12, C13),
13 §1 and D-38 (C12).

#### What is built already (verified 2026-12-15 on `main`, 52e60cc7)

| Part | Done in | Where | In 57 |
|---|---|---|---|
| Per-launch numbers: step, round, tier, `tier_reason`, model asked and used, turns, tokens in, out and cached, minutes, measured limit share, cost, outcome | 19a, 20, 28 | `src/agent/run.js:642-660` (`agent_run`) | **Read**; gains `budget`, `over`, `size_class`, `tier_source` (57-6) |
| Each tool call of a launch, in order, sanitised | 56 (56-25) | `agent_tools` run-log line, `run.js:668-675` | **Read** (F106: run → edit → run loops; `run_tests` calls for the cold-start allowance) |
| `mirai metrics [--json]`, schema `metrics/1`: per ticket steps, usage, rounds, parks, rulings, size measured, risk, `tdd` | 56 | `src/metrics/metrics.js:116-176, 339-404`, `src/metrics/usage.js` | **Extended** (C8); the cost review reads it |
| The run's three costliest steps | 56 (56-24) | `src/metrics/usage.js:57-61` | **Reused** in the cost review |
| Per-ticket loop books with a `budget` accumulator | 20 | `src/loop/guard.js:33, 109-120` | **Read**; unchanged |
| Tier picking (step default, project `[models.steps]`, personal file, L/risk up, judgement floor) | 03b, 19b, 45b | `src/agent/tiers.js:20-46`, `src/config/personal-models.js` | **Extended** (57-5) |
| `mirai models [set <step> <tier>] [--mine]`, one-line config edit | 45b | `src/cli/commands/models.js`, `src/config/edit.js` | **Extended**: budgets in the table; `rollback` (57-21) |
| The usage check's next-ticket estimate | 20, 51o | `src/loop/ledger.js:19, 93-114` | **Phase 2** sets `ticket_estimate` per size (57-43) |
| Park reasons incl. `budget`; the unpark interview | 46 | `src/status/machines.js:50`; `src/unpark/interview.js:33, 64` | **Used** (C3) |
| The rebase's conflict attempt | 53 (53-21) | `src/run/rebase.js:150-170` | **Changed in 56b** (F160, 56b-6; was 57-25) |
| Rehearsal scripts with stand-in Kai and steps, pty approvals, probe homes | 55, 56 | `test/probes/rehearsal56/` (`steps.mjs`, `mi.mjs`, `run.py`, `seed.mjs`, `tickets.mjs`) | **Copied** into `test/probes/calibration57/` |
| Claude Code flags | — | `claude --help` 2.1.341: `--max-turns` (used), `--max-budget-usd` (print mode, dollars), `--effort <level>` | `--max-turns` stays the turn cap; tokens are watched on the stream (57-2); `--effort` is a Phase 2 candidate lever, not a Phase 1 mechanism |

#### Reference repos (`~/Projects/mirai-sources`, read-only, 2026-12-15)

| Question | Verdict | Where |
|---|---|---|
| Token budgets for an agent loop | **Supports, adopted in part.** bmad-loop weights cache reads at 0.1 so budgets follow cost, not context re-reads. It has a per-story budget that warns, and a per-session budget that can `enforce`: a wrap-up nudge, then the session ends `over_budget` after a grace period. 57 adopts the weighting (C4) and a distinct over-budget end. The nudge-and-grace option is Q-6 C | `bmad-loop/docs/FEATURES.md:484-494` (commit f580868) |
| Recording the model a session actually ran on | **Already done in MIRAI** (`model_used`); bmad-loop's `tokens_by_model` split isn't needed (one model per launch) | `bmad-loop/docs/FEATURES.md:497-509` |
| Retry and review budgets | **Supports** a fixed count per story, re-armed only by a person (`max_dev_attempts`, `max_review_cycles`; `resolve` re-arms). This matches C3: a new budget is human-only | `bmad-loop/docs/escalations-guide.md:212, 268` |
| Before/after quality with seeded defects | **Supports, adopted.** bmad-tea's eval suites run a **seeded** set (known defects that must be found) and a **clean** set (a ceiling on findings, so over-reporting fails). Mutations are controlled and some probes are **held out**. 57's harness has a seeded variant and a clean variant per ticket. The seeds are fixed in Phase 1, before any cheaper setup is chosen (57-16) | `bmad-tea/test/README.md:86-128`; `bmad-tea/test/evaluations/bmad-tea-evaluate/corpus/README.md:10-17` (commit c54253c) |
| Cheaper models per step | **No source** routes models by ticket size. pstack uses a different model family for its overnight reviewer (a verifier rule MIRAI already has, D-58). Nothing to adopt | `cursor-plugins/pstack/docs/guide/07-overnight.md:68` |

#### Scope and decisions

Each requirement has a number and a "Done when" with its test. Decisions are mine unless marked
"Jet". **Phase 1a** is outside the cage, and **Phase 1b** inside it (C7). Q-9 decides when each
ships.

##### Phase 1. Built now

###### 1. Budgets per step, enforced (Phase 1b; cage) — moved to post-MVP P54 (Jet, 2026-12-17, external review design/21)

| # | Requirement | Done when |
|---|---|---|
| 57-1 | **One table** `STEP_BUDGETS` in `src/config/defaults.js`: for each step in `STEPS`, `{ turns, tokens, minutes }` for the size classes `normal` and `small`. **Phase 1 values:** today's constants (build 150 turns, 60 min; e2e 120, 45; qa 120, 45; review 80, 30; plan 60; launcher default 40, 60 min; Nora, Tess, Vera, Arlo, the research and investigation runs, and the map as in their files), with `tokens: null` (not enforced) and `small` equal to `normal`. Every step file reads its `maxTurns` and `timeoutMs` from the table, and the `*_MAX_TURNS` constants go. A project may override per step in `[budgets.<step>]` (`turns`, `tokens`, `minutes`; `.mirai/config.toml`, a protected path). Judgement steps' budgets may be raised, never lowered below the table (mine, as D-14 does for tiers) | `test/config/budgets.test.js`: each step has a row; Phase 1 values equal the old constants (a pinned list); a project override is used; a typo in a step name → config error; `test/agent/*.test.js`: each step launches with the table's turns and time limit |
| 57-2 | **Weighted tokens, watched on the stream** (C4): input + output + 0.1 × cached input (creation and read), summed from each assistant message's `usage` as the stream arrives. When a launch's `tokens` budget is set and is passed, MIRAI stops the launch the way a time-out does (the process group, then the existing end-of-launch checks) | `test/agent/run.test.js` (stand-in stream with per-message usage): under budget → `ok`; over → stopped within one message of the crossing, outcome `over-budget`, `over: tokens`; `tokens: null` → never stopped |
| 57-3 | **The over-budget outcome** (C2): `error_max_turns` → `over-budget`, `over: turns`; a time-out → `over-budget`, `over: minutes` (the safety kill for a hung process stays `killed`: a launch past 2 × its minutes budget, mine); tokens → 57-2. `why` names the budget and what was used ("e2e: 120 of 120 turns"). Never refunded (`guard.js:118` unchanged). **What the ticket does next: Q-6** | `test/agent/run.test.js`: each of the three; `test/loop/guard.test.js`: an `over-budget` settle keeps its round |
| 57-4 | **The `budget` park** (C3, if Q-6 = A): the step parks the ticket `budget` with the step, the limit and the numbers. `mirai unpark <T>` for `budget` asks no finding questions and offers: (r) retry, which grants that step **one** more budget of the same size, written as a `budget_grant` journal line (`by: human`); (p) re-plan; (d) drop. Never automatic, at any preset (the `new-budget` gate's rule) | `test/unpark/unpark.test.js`: a `budget` park → the three choices, no finding question; a retry → the step runs with 2 × its turns once, then the table again |
| 57-5 | **The size class** (C6; the rule is **Q-7**): `sizeClassOf({ ticketFm, plan })` → `small` or `normal`; L stays "one tier up" as today. `pickTier` reads the step's tier for the class from `STEP_DEFAULTS` (now `{ normal, small }` per step; Phase 1: equal), then the rollback switch (57-21), then L/risk, then the judgement floor; `asked` still only raises. The budget is picked the same way | `test/agent/tiers.test.js`: every old case passes unchanged; a `small` ticket with a lower `small` tier set in a test table → that tier; a `small` judgement step → still deep; `tier_source` per case |
| 57-6 | **Logged on `agent_run`** (`src/store/run-log.js`): `budget` (`{ turns, tokens, minutes, source: table \| project \| rollback \| grant }`), `size_class`, `tier_source`, `tokens_weighted`, and, when over, `over`. The progress line shows "turn 87 of 120" (mine) | `test/store/logs.test.js` (the pinned fields); `test/agent/run.test.js` |
| 57-7 | **The cold-start allowance** (P10, row 57): the first launch of a run whose test level pulled an image, or started its database cold, gets `+cold_minutes` (Phase 1: 10, mine) on its minutes budget. Each hardened test run inside a launch (`run_tests` with a database service) adds `+0.5` minute (P10's 20–30 s). The allowance is logged in `budget` | `test/agent/run.test.js`: a launch with 4 `run_tests` calls → minutes budget + 2 |
| 57-8 | **`ticket_estimate` by size** (Phase 1b): `USAGE_DEFAULTS.ticket_estimate` becomes `{ small, normal, L }` (Phase 1: all `2`). The usage check plans the next ticket at its class's estimate | `test/loop/ledger.test.js`: a small next ticket → the small estimate |

###### 2. The measurement set and the cost review (Phase 1a; outside the cage)

| # | Requirement | Done when |
|---|---|---|
| 57-10 | **`metrics/1` additions** (C8): `launches[]`, `size_declared`, `ticket_type`, `e2e` per ticket row. Before 57-6 is installed, `budget` and `tier_source` are `null` | `test/cli/metrics.test.js`: the fields; 56's guard list (`RAW_FIELDS`) gains them |
| 57-11 | **The measurement set** `implementation/units/57-calibration/measurement-set.toml` (in MIRAI's repo, never in Thudos). One row per ticket: `key`, `source` (`thudos` \| `sample-app`), `size_declared` (Jet's S / M / epic), `ran_on` (MIRAI version), `counted` (`yes` \| `no`), `excluded_because` (a reason code and a finding id), `concurrent_use` (anything else on the subscription at the time, C17). **The exclusion rule** (Jet, Q-1 B): a ticket with a MIRAI-fault park never counts. **Who decides "MIRAI fault": Q-5.** BKT-59 is listed as `no`, `mirai-fault`, F99/F110 (Jet). It holds only keys, sizes, codes and finding ids. Unit 56d: a `judged` column, filled from `mirai metrics --judged --json` (the judged marks in the store are the source) | `test/calibration/set.test.js`: the schema; a row with `counted: no` and no reason → refused; a free-text field → refused |
| 57-12 | **`mirai metrics --cost-review [--set <file>] [--from <metrics.json>]`** writes `cost-review-<date>.md` to the store's private `reports/` folder and prints its path. `--from` reads a `metrics/1` export instead of the store. **Contents:** (1) the set, counted and excluded tickets with reasons; the "check: MIRAI's fault?" list (Q-5 A) names a re-plan with reason `red-test-wrong` (56c's automatic re-plan, with its `test_replaced` line) apart from the other re-plans; (2) per step × size class: launches, rounds, and turns, weighted tokens (and in, out, cached apart), minutes and limit share, each as median and max **per launch**; Thudos and sample-app columns apart; (3) per ticket: share of usage per step; (4) `tdd` on vs off (row 57); (5) cold starts: first-launch minutes and `run_tests` counts; (6) **the top 3 sources of waste**, ranked by weighted tokens (57-13); (7) **proposed values** per step and class (57-14), each marked "proposal, Jet approves"; (8) the e2e step's loop count (F106, 57-24). Keys, step names, numbers and reason codes only: no titles, paths or agent text (56-29's rule) | `test/calibration/cost-review.test.js`: a seeded `metrics/1` export with 5 tickets (one excluded) → each section; the excluded ticket in no number; a byte search finds no title, path or note from the seed |
| 57-13 | **Waste, by a fixed rule** (mine): a candidate is a (step, size class) pair where one of these holds: (a) the step's weighted tokens on small tickets are ≥ 25% of the ticket's total; (b) a launch's turns are ≥ 2 × the step's median; (c) repeated launches of a step on one ticket (fix rounds, retries, re-runs after an env fault); (d) a run → edit → run loop on one file (57-24). Ranked by the weighted tokens they account for. The document names the top 3 and every other candidate below | Same file: one seeded case per rule; the ranking |
| 57-14 | **Proposed budgets** (mine; Jet approves the numbers in the document): per step and class, `turns = ceil(1.25 × max counted)`, `minutes = ceil(1.25 × max) + allowances`, `tokens = ceil(1.25 × max weighted)`. A step with fewer than 3 counted launches gets no proposal ("keep today's: not enough data"). Never below the median of the sample-app column | Same file |
| 57-15 | **Session**: `/mirai metrics --cost-review` is on the session list (read-only, quick). It touches `src/mcp/tools/commands.js` (cage), so it ships with Phase 1b; Phase 1a's command is terminal-only (mine) | `test/mcp/commands.test.js` |

###### 3. The quality harness (Phase 1a; test code, never installed)

| # | Requirement | Done when |
|---|---|---|
| 57-16 | **The tickets and seeds**, `test/probes/calibration57/`. The 3–4 tickets are 55's R7 requests (C15): a new page, an endpoint change with old tests, a data change, a small bug. Each gets: (1) a **real** variant, built by real Kai; (2) a **seeded** variant, where a stand-in Kai hands over a fixed change with one known bug per ticket (a wrong boundary, a missing authorisation check, an off-by-one in a date, a test that asserts nothing). Real Rex and real Ivy must catch it: a blocking finding on the seeded file, or a QA FAIL on the seeded AC; (3) a **clean** variant, the same change without the bug, where no new blocking finding may appear. The seeds are committed before the cost review exists, with a SHA-256 of the seed folder in `measurement-set.toml`, so no cheaper setup is tuned to them (bmad-tea's held-out probes). The committed hash is `5c5596e7…b533` (`measurement-set.toml`): it changed three times, all before any cheaper setup existed (the test methods named with their AC IDs, D-8; s2's missing AC .2 test row, Jet A, 2026-12-17; unit 56d's `plan.clean.md` per seed, whose AC .2 test proves the AC, 2026-12-18). The s2/s3 clean rows of the `before` arm are replaced by 56d's re-run rows, each with its MIRAI version | `test/calibration/harness.test.js` (no launch): each ticket has three variants; the seed hash matches |
| 57-17 | **Arms**: `node test/probes/calibration57/arm.mjs --arm before\|after --config <file>`. `before` = every step rolled back (57-21 `--all`), today's setup. `after` = a candidate config (a `[budgets]` / `[models.steps]` overlay in the probe home's project config). Fresh probe homes `~/.mirai-probes-u57-<arm>-*` on the sample app at one pinned commit, real launches, run under `caffeinate -i`, any hour, waiting out usage limits. Each arm's result file records the MIRAI version it ran (the `before` baseline ran before 56c; 56c changes no seed's inputs, 56c spec A.3 K4) | A dry run with stand-in launches in both arms → two result files |
| 57-18 | **The verdict**: `node test/probes/calibration57/compare.mjs <before> <after>` → `implementation/units/57-calibration/quality-<date>.md`. Per ticket: the same tests pass (the checks' pass list, by ID); QA passes; every seeded bug caught; no new blocking finding on the clean variant beyond `before`'s; rounds after ≤ rounds before. **"No worse" = all five, on every ticket.** Any miss → "worse: <what>", and that change doesn't ship. Usage and weighted tokens per arm beside the verdict. **How many runs per arm: Q-10** | `test/calibration/compare.test.js`: seeded result pairs → "no worse"; one missed seed → "worse: seeded bug in SAMPLE-x not caught"; one extra round → "worse" |

###### 4. Rollback, F106 (Phase 1b)

| # | Requirement | Done when |
|---|---|---|
| 57-21 | **The rollback switch per step** (Jet, Q-3 A; **who flips it and where: Q-8**): `PRE57` is a frozen copy of today's tiers and budgets in `defaults.js`. `[calibration] rollback = ["e2e", …]` (or `["all"]`) makes the listed steps launch with `PRE57`'s tier and budget, logged `tier_source: rollback`, `budget.source: rollback`. `mirai models rollback <step>\|--all [--undo]` edits the line as `models set` does (`src/config/edit.js`). `mirai models` shows "rolled back (57)" per step | `test/cli/models.test.js`: the edit; `test/agent/tiers.test.js`: a rolled-back step → `PRE57`'s tier, also for a small ticket; the harness's `before` arm uses `--all` |
| 57-22 | **The rollback signal** (mine; marks are out of scope): `mirai metrics` shows, per step changed in Phase 2, M1 (edited share) and M2 (escapes) of the tickets that ran on the new setup beside those that ran on the old one, with counts. It judges nothing and colours nothing. Below 5 tickets on either side it says "too few to compare" | `test/cli/metrics.test.js`: seeded before/after tickets → the two columns; 3 tickets → "too few" |
| 57-24 | **F106, why the e2e step iterates**: the cost review counts, per e2e launch, the cycles of `run_tests` → `Edit`/`Write` on one spec file → `run_tests` (from 56's `agent_tools`), and the turns each cycle took. The e2e step's measured turn budget is a Phase 2 row (57-41) | `test/calibration/cost-review.test.js`: a seeded e2e launch with 9 cycles → "9 run-edit cycles on frontend/e2e/x.spec.ts" (a relative path, from `describeTool`) |
| 57-25 | **Moved to unit 56b** (Jet, 2026-12-17, external review item 1 A): F160 is 56b-6, with its test and rehearsal (56b's R3) | — |

###### 5. Docs (Phase 1)

| # | Requirement | Done when |
|---|---|---|
| 57-30 | `docs/loop-rules.md` "Budgets" (rewritten: the table, weighted tokens, over-budget, the `budget` park, the cold-start allowance), `docs/model-tiers.md` (size class, rollback, `tier_source`), `docs/config.md` (`[budgets.<step>]`, `[calibration] rollback`, `e2e_budget_minutes` retired), `docs/metrics.md` (`--cost-review`, the new raw fields, the rollback signal), `docs/unpark.md` (the `budget` park); design text per C12, C13 | The docs test that every command has its reference passes |

##### Phase 2. After the 5 Thudos tickets and the approved cost review

**Moved to post-MVP P54 (Jet, 2026-12-17, external review design/21):** built only if the cost
review of the 15 judged tickets shows real waste. 57-46's done line no longer applies: the 15
judged tickets stay before Milestone D.

These rows are **placeholders**. Each one is filled in from the cost review, marked "Jet, <date>"
when he approves it, and ships only with a harness verdict of "no worse" (57-18). Under Jet's Q-2
A, an optimization the cost review doesn't support isn't added. The values are the same for
both presets (C17).

| # | Row (filled later) | Gate before it ships |
|---|---|---|
| 57-40 | Budgets per step and size class into `STEP_BUDGETS` (the approved numbers of 57-14) | Jet's approval of the cost review |
| 57-41 | F106: the e2e step's turn budget, from the measured loops (57-24) | Approval; harness "no worse" |
| 57-42 | Step tiers per size class into `STEP_DEFAULTS` (for example: a lighter tier for small tickets' light steps). Judgement steps stay deep | Approval; harness "no worse" per changed step |
| 57-43 | `ticket_estimate` per size class (57-8) from the measured limit share | Approval |
| 57-44 | Steps a small ticket doesn't need, skipped (only proof-free steps, C9) | Approval; harness "no worse" |
| 57-45 | Whatever else the top 3 waste sources call for, within C9 and Jet's rule (for example `--effort` per step) | Approval; harness "no worse" |
| 57-46 | Roadmap row 57's done line: "the framework defaults carry the measured budgets and tiers; `measurement-set.toml` lists the measured and excluded tickets; the 15 judged move after the MVP (Q-1 B)" | — |

##### Moved out and not done

- **The 15-ticket judgement**, **pass marks** and **tier escalation (unit 58)** (Jet). 57 leaves
  room for 58 (C11). **Since 2026-12-17** (Jet, external review design/21): the 15-ticket
  judgement is `design/07`'s C checkpoint, right after 57 and before Milestone D; 58 is post-MVP
  P55.
- **New report or UI features** (Jet). The cost review is a generated document. The rollback
  signal (57-22) is two columns in `mirai metrics`, with no colour and no mark.
- **Budget values in a data file outside the cage**, so that tuning costs no red team (C7).
  Mine: not proposed, because it changes 18f's cage boundary. It's worth a decision after the
  MVP, if findings make budget fixes frequent.
- **A team-wide cost review** across laptops (P10's data pack). 57 reads one store.
- No folded finding is dropped.

#### Two developers

| | In 57 | Later |
|---|---|---|
| Budgets and tiers | From the framework defaults and the committed `[budgets]` and `[models.steps]`: the same for every developer, both presets (C17) | — |
| A developer's own tiers | The personal file may still set a step's tier for their own launches; it wins over the table and the rollback, and is logged `tier_source: personal` (C14) | — |
| Rollback | A project setting, per Q-8; under Q-8 A it changes by MR on the integration branch, so both laptops follow it after the merge | Roles (who may roll back): P09 |
| An over-budget park | Waits on the laptop that ran the step; only that developer's terminal grants a new budget (like 55-36's plan approvals) | Shared approvals: P09 |
| Measurement and cost review | Jet's laptop and Jet's set only. A second developer's numbers appear in their own `mirai metrics`, never in Jet's | Team pack: P10 |
| The rollback signal | Each developer's own tickets (56's Q-4 C: personal numbers stay personal) | P10 |

R6 simulates the second developer with a second probe home, key and machine key, never a second
person.

#### What's logged

Checked against design/13 §2 and design/09 §4 (rows 2, 7, 8, 9). **Cost** (13 §2) is owned by
units 20 and 56. 57 adds the applied budget and the over-budget end to it, and the declared size
to M4's "by size". **Park cause** gains no reason: `budget` is already in 13 §2's list and isn't a
dispute reason, so it gets no `dispute_cause`. `unnecessary` findings, ticket decisions, Vera's
misses, agent tool calls, decision questions and store kind are untouched. No other MVP field is
added or removed.

- **Run log** (`agent_run`, new fields): `budget` (`turns`, `tokens`, `minutes`, `source`),
  `size_class`, `tier_source`, `tokens_weighted`, `over` (when `outcome: over-budget`). The new
  outcome value `over-budget`.
- **Journal, new line:** `budget_grant` (`by: 'human'`, `ticket`, `step`, `launch` it follows),
  in `EVENT_TYPES` as a human decision (as `rebase_grant` is a script one).
- **Park:** reason `budget` (existing), its note names the step, the limit and the numbers.
- **`metrics/1`:** `launches[]`, `size_declared`, `ticket_type`, `e2e` (C8).
- **Committed in MIRAI's repo:** `measurement-set.toml`, the approved `cost-review.md` (keys,
  steps, numbers only), `quality-<date>.md`. Nothing is committed in Thudos but the
  framework refresh.
- **Kept local:** the generated `cost-review-<date>.md` in the store's `reports/` until Jet copies
  the approved one.

#### Tests

The "Done when" of each requirement names its test. New: `test/config/budgets.test.js`,
`test/calibration/set.test.js`, `test/calibration/cost-review.test.js`,
`test/calibration/harness.test.js`, `test/calibration/compare.test.js`, `test/run/rebase.test.js`
(extended if it exists). Touched: `test/agent/run.test.js`, `test/agent/tiers.test.js`,
`test/agent/{build,e2e,qa,review,plan}.test.js` (the table's limits),
`test/loop/guard.test.js`, `test/loop/ledger.test.js`, `test/unpark/unpark.test.js`,
`test/cli/models.test.js`, `test/cli/metrics.test.js`, `test/mcp/commands.test.js`,
`test/config/config.test.js`, `test/store/logs.test.js` (the pinned event and field lists). Every
new test that needs no Docker, cage or macOS runs on Ubuntu. Phase 1a carries P02's kind of check:
a test that its files change no cage file (C16's first half).

#### Done when

1. The touched tests pass locally, CI is green, and the full suite passes under `caffeinate -i` on
   Jet's Mac three times in a row.
2. **A full probe red team is GREEN** for Phase 1b (C7: `run.js`, `tiers.js`, `defaults.js`,
   `run-log.js`, `journal.js` and `src/mcp/**` change). Phase 1a alone changes no cage file (its
   test proves it).
3. **Rehearsals on the sample app, before any Thudos step** (Jet, 2026-12-08). Scripts in
   `test/probes/rehearsal57/` (from `rehearsal56/`) and `test/probes/calibration57/`. Probe homes
   are `~/.mirai-probes-u57-*` (`-u57b-*` for the second developer), deleted once the results
   are recorded. Stand-in launches unless marked **real**.
   - **R1, budgets enforced.** (a) **Real**: one sample ticket's e2e step with `[budgets.e2e]
     turns = 5`. Pass: `over-budget`, `over: turns`, the ticket parked `budget` (per Q-6),
     "e2e: 5 of 5 turns" in `mirai show`. `mirai unpark` → `r` → the step runs once more with
     10 turns. (b) Stand-in stream for tokens and minutes: the stop, `over`. (c) No override: a
     full ticket runs with today's limits; every `agent_run` line has a `budget` equal to the old
     constants.
   - **R2, size class and rollback.** A test table with a lower `small` tier for `commit-message`:
     a small ticket uses it (`tier_source: small`). `mirai models rollback commit-message` → MR →
     merged → the next launch uses `PRE57` (`tier_source: rollback`). `--undo` returns it. A
     personal tier still wins (C14).
   - **R3, the cost review.** On a probe home holding 55's R7 tickets' run logs (or, if R7 hasn't
     run, a seeded store of 5 tickets with one MIRAI-fault park): `mirai metrics --cost-review
     --set <file>` → the document's eight sections. The excluded ticket is in no number. A byte
     search finds no title or path. The same with `--from` a `metrics --json` export gives the same
     numbers.
   - **R4, the harness, dry.** Both arms with stand-in launches and the same config → "no worse".
     A stand-in Rex that misses ticket 2's seeded bug → "worse: seeded bug … not caught". One
     extra round → "worse".
   - **R5, F160.** Moved to 56b (its R3).
   - **R6, two developers.** Two probe homes on one remote. B's launches use the committed budgets.
     B's over-budget park waits on B only. A's rollback merged → B's next launch follows it.
   - **R7, the harness, real (the baseline).** The `before` arm on ~~the 3–4 tickets~~ the 3
     features of 55's trimmed no-context rehearsal (an unattended epic of 2 started from the
     session, a lone ticket with e2e, a bug), real launches, per Q-10. Pass: the verdict file
     exists, ~~every seeded bug is caught by today's setup (a seed today's setup misses is a bad
     seed: replaced, then R7 runs again)~~ **a seeded bug today's setup misses is kept, not
     replaced, and the catch rate (seeds caught of seeds planted, per agent: Rex, Ivy) is
     reported** (Jet, 2026-12-17, external review design/21: a missed bug is the evidence
     needed), and the usage is recorded. This is the baseline P54 and 58a compare against; 58a
     must beat its catch rate.
   - If any step fails, MIRAI is fixed, not the test, and the step runs again. Results go in
     `implementation/units/57-calibration/test-results.md`. **Usage (rough):** R1(a) and R2 are a
     few small real launches (about 1–2% of a week). R7 is real: at 55's R7 rate of about 3–5% of a
     week per ticket, 4 real tickets plus 4 seeded and 4 clean review-and-QA runs come to about
     20–35% of a week per arm run.
4. **The Thudos measurement** (after the 52–56 release, the Thudos update and Q-9's step): Jet's 5
   tickets run, and Claude checks them first (the 51j way). Then the cost review is generated,
   copied to `implementation/units/57-calibration/cost-review.md` and approved by Jet.
5. **Phase 2** (moved to post-MVP P54, Jet 2026-12-17; item 2's Phase 1b red team, R1, R2
   and R6 go with it): each approved row is built. The harness's `after` arm runs per Q-10 against R7's
   baseline. Only "no worse" rows ship. Each row is marked "Jet, <date>".
6. Findings updated: F106 → "57's half fixed in 57" (with 57-41's number); F160 is 56b's.
   Every harness or rehearsal problem → `30-pilot/findings.md` with a status and a target unit.
7. docs: 57-30. Jet reviews.

#### Thudos impact

Thudos resumes with 55's update (52–56 in one release, 55's "Thudos impact" steps 1–8). 57 adds
nothing to that update. Its Thudos work starts after it, in this order (steps as recommended
under Q-9 B; under A or C, see the red-team cost below).

**Step 1. The Phase 1a update** (outside the cage; no red team):
1. `npm install -g github:jetmirhaxhisefa/mirai#v0.5.1` (the 1a tag; `v0.5.1` if 52–56 ships as
   `v0.5.0`). Close and reopen the terminal, then `mirai --version`.
2. `mirai init --refresh` on a branch from `mirai/pilot`, in Jet's terminal (it signs the update
   record: type "update"). Commit, push, open the PR into `mirai/pilot`, then
   `mirai review-mr --update <n>`.
3. `mirai doctor`. The red-team line stays green: the cage hash didn't move.

**Step 2. The 5 tickets** (Jet, Q-4 A):
1. Jet writes 2 small and 2 medium lone tickets (`/mirai ticket`, the 51j way: `mirai docs
   publish`, `mirai docs merge`) and one small epic of 2–3 tickets.
2. Claude checks each before it runs (read-only, in the session).
3. Jet adds each key with its size to `measurement-set.toml` (Claude writes the PR).
4. No P02/P03 harness runs meanwhile (C17).
5. Each lone ticket: `/mirai run <KEY>`. The epic, unattended: `mirai run --plan <EPIC>`, then
   `mirai run <EPIC>`.

**Step 3. The cost review:** `mirai metrics --cost-review --set
~/Projects/mirai/implementation/units/57-calibration/measurement-set.toml`. Jet reads the
document, marks each exclusion (Q-5), and approves it.

**Step 4. The Phase 1b + 2 update** (one release, after the harness). **Moved to post-MVP P54
(Jet, 2026-12-17, external review design/21); after step 3 come the rest of the 15 judged
tickets (`design/07`'s C checkpoint).**
1. `npm install -g github:jetmirhaxhisefa/mirai#<tag>`, reopen the terminal, `mirai --version`.
2. `mirai init --refresh` by PR, as in step 1.
3. **One full `mirai redteam run --kept`, about 75–80 minutes**, in Jet's terminal.
4. `mirai models`: each step's tier, budget and "from".

**Afterwards:** `mirai metrics` (the rollback signal, 57-22). If edits or escapes rise for a
changed step: `mirai models rollback <step>`, by PR (Q-8).

**The red team's cost, and the cage:**
- **The agent cage changes in Phase 1b**: the launcher's stream watch and outcome, the tier and
  budget tables, the run log's fields, the session list.
- **Q-9 B (recommended):** 1a costs no red team. 1b and 2 together cost **one** full run of about
  75–80 minutes.
- **Q-9 A:** one full run, but the cost review gets per-step totals only.
- **Q-9 C:** two full runs (1b with 52–56, then 2) and a later 52–56 release.
- **Every later value change** (a finding's budget fix) costs one full run while the values stay
  in the cage (C7).

**Files `mirai init --refresh` rewrites:**
- 1a: `src/metrics/*`, `src/cli/commands/metrics.js`, `src/run/rebase.js`.
- 1b + 2: `src/config/defaults.js`, `src/config/config-schema.js`, `src/agent/*`,
  `src/loop/*`, `src/store/run-log.js`, `src/store/journal.js`, `src/unpark/*`,
  `src/cli/commands/models.js`, `src/mcp/tools/commands.js`.
- Both: `.mirai/mirai.lock`, the docs, the MIRAI block in `AGENTS.md`.
- Not touched: `.mirai/config.toml`, unless Jet rolls a step back. An existing
  `e2e_budget_minutes` key gives a warning, not an error. Also not touched:
  `.mirai/context/**`, `.mirai/records/**`, the keys, Thudos's code.

**What changes for Jet day to day:**
- Small tickets run on the measured, cheaper setup.
- A step that runs away stops at its budget, with the numbers.
- `mirai models` shows what each step runs on and why.
- One command rolls a step back.

#### Open questions

Every mechanical choice above is made and marked "mine". Seven product questions are open. They
are numbered on from the intent's Q-1..Q-4.

**Q-5 (57, measurement): who decides that a park was MIRAI's fault?**
Interview: ~85%. Pick: ~70 (design).
Nothing in the store says "MIRAI's fault". BKT-59 parked `bad-plan` because of a plan-lint gap
(F110), but a `bad-plan` can be the ticket's fault too.
- (A) **MIRAI proposes, Jet confirms in the cost review.** Every ticket with a park, an
  `env-fault` or `refused` launch, a discard or a re-plan is listed as "check: MIRAI's fault?",
  with its reason code. Jet marks each one `mirai-fault <finding>` or `counts` before approving.
  Cost: a few minutes of Jet's time per review.
- (B) **A fixed rule**: any park other than `rebase-conflict` and the QA or e2e app faults
  excludes the ticket. Cost: excludes tickets whose park was the ticket's own (a real dispute),
  which can hide waste.
- (C) **Jet marks by hand**, with no proposal. Cost: easy to miss one.

**Jet picked A (2026-12-15).**

**Recommended: A.** It keeps Jet's judgement where the data can't decide, and the proposal makes
sure nothing is missed.

**Q-6 (57, budgets): what happens when a step hits its budget?**
Interview: ~85%. Pick: ~70 (design).
- (A) **Park `budget` at once**, with the numbers. Only Jet grants one more budget (57-4). Cost: a
  night can end with a parked ticket that needed 10 more turns.
- (B) **A failed launch** that uses a round, as `error_max_turns` does today. The loop goes on;
  the repeat or no-progress rules park it later. Cost: a runaway step can spend its budget twice
  before it stops, which is the waste 57 removes.
- (C) **A wrap-up nudge, then a grace period** (bmad-loop's `enforce`): at the budget, the agent
  is told to finish and hand over, then it is stopped after N turns. Cost: a rushed handover can
  lower quality, and the harness must cover it.

**Jet picked A (2026-12-15).**

**Recommended: A.** It never ships rushed work, so Jet's quality rule holds, and it never spends
twice. A park with numbers is also the finding Q-1 B asks for ("a wrong budget becomes a
finding").

**Q-7 (57, size): what makes a ticket "small" for the cheaper setup?**
Interview: ~80%. Pick: ~65 (product).
- (A) **The ticket's `size: S`**, set by Tess and seen by Jet at ticket approval. Cost: Tess's
  size is a guess before the plan.
- (B) **The plan**: a Code map of at most N rows (from the cost review), normal risk, no
  protected paths. Cost: the plan step itself can't use the class, because it runs before the
  plan exists.
- (C) **Both**: `size: S` and a plan that confirms it. The plan step uses the ticket's size
  alone. Cost: fewer tickets qualify.

**Jet picked C (2026-12-15).**

**Recommended: C.** The cheaper path only when two independent signals agree; a wrongly small
ticket is the main quality risk of Phase 2.

**Q-8 (57, rollback): who rolls a step back, and where does the switch live?**
Interview: ~80%. Pick: ~70 (design).
- (A) **Jet, as a project setting by PR** (`mirai models rollback <step>` → `.mirai/config.toml`,
  a protected path). `mirai metrics` shows the signal (57-22) and never acts on it. It is the
  same for the whole team.
- (B) **Automatic**: MIRAI rolls a step back when its M1 or M2 crosses a line. Cost: that line is
  a pass mark, which is out of 57's scope. With a handful of tickets it would also flip on noise.
- (C) **Per developer**, in the personal file. Cost: one developer's rollback doesn't protect the
  team, and the project's numbers mix two setups.

**Jet picked A (2026-12-15).**

**Recommended: A.** It follows "pass marks are not set here", and the team runs one setup.

**Q-9 (57, release): when does each part of Phase 1 ship?**
Interview: ~85%. Pick: ~70 (product).
Phase 1a (`metrics/1` additions, the cost review; F160 was here until it moved to 56b on 2026-12-17) is outside the cage. Phase 1b (the
enforcement, the size class, the rollback switch and the session entry) is inside it.
- (A) **All of Phase 1 waits for Phase 2**, in one release. The cost review is generated by 57's
  dev build from a `mirai metrics --json` export of the 52–56 release (`--from`). One full red
  team. Cost: 56's export has per-step totals, not per-launch maxima, so F106's 114-turn launch
  shows only as an average. F160 waits too.
- (B) **1a as a patch release before the 5 tickets** (no red team; its test proves the cage
  didn't move), then 1b + 2 in one release. Cost: one more Thudos update round (install and
  refresh PR, about 15 minutes, no red team), and the tickets wait for it.
- (C) **All of Phase 1 in the 52–56 release**: that release waits for 57's build, and Phase 2's
  values need a second full red team later. Cost: Thudos resumes later, and two red teams.

**Jet picked B (2026-12-15).**

**Recommended: B.** The cost review needs per-launch numbers from the real tickets, and F160 is
a host-visible bug worth shipping early. It keeps one red team for 57 (Jet's fewer-red-teams
rule).

**Q-10 (57, harness): how many runs per arm?**
Interview: ~80%. Pick: ~60 (product).
LLM runs vary, so one run each can pass on luck. One arm run on 4 tickets is about 20–35% of a
week (Done when 3, R7).
- (A) **One `before`, one `after`.** About 40–70% of a week. Cost: a lucky "no worse" can ship.
- (B) **One `before`, two `after`**: the cheaper setup must pass twice. About 60–105% of a week,
  run as an unattended batch over a reset. Cost: it may take two weeks.
- (C) **Two of each.** About 80–140% of a week. Cost: two weeks or more.

**Jet picked B (2026-12-15).**

**Recommended: B.** The risk is asymmetric: a false "no worse" ships lower quality, while a false
"worse" only keeps today's cost. So the cheaper side carries the repeat.

**Q-11 (57, roadmap; C12): with the 15 judged tickets after the MVP, what stands before
Milestone D?**
Interview: ~75%. Pick: ~60 (product).
The kill rule ("if the pass marks are missed on the 15 judged tickets, stop adding units and
revisit the design before Milestone D", `design/07:442-443`) loses its data under Q-1 B.
- (A) **Nothing new.** The B checkpoint's stop rule was the last data-based stop. The kill rule
  applies to the first 15 tickets after the MVP, before the post-MVP stages (13 §1's order).
- (B) **An information line**: the cost review also shows the 5 counted tickets against the
  existing marks (07's list, not changed). There is no stop, only a note Jet reads before
  Milestone D.
- (C) **Keep a stop before D** on the 5 tickets. Cost: 5 tickets are too few to judge, and it
  half-undoes Q-1 B.

**Jet picked B (2026-12-15).** **Reversed (Jet, 2026-12-17, external review design/21):** the
15 judged tickets come back before Milestone D (`design/07`'s C checkpoint), 15 in total with the
5 counted among them, and the kill rule applies there.

**Recommended: B.** It costs one table in a document that is already being written, it sets no
mark, and it gives Jet an early signal without pretending 5 tickets are a judgement.
