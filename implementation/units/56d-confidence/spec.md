---
unit: "56d"
name: confidence
status: "Spec for review; not built, not merged. Scope and the judged run's rules are Jet's (interview 2026-12-18, Q-1 A, Q-2 A, Q-3 C, Q-4 A, confirmed yes). Every other choice is mine and marked as such. Three questions are open (Q-1..Q-3 below; numbered fresh for this spec)."
roadmap: new fix unit after 56c, before the release and the C checkpoint (the 15 judged tickets); source is the five-role confidence review of 2026-12-18, items 1–7
depends_on: ["48", "53", "55", "56", "56b", "56c"]
---

# Unit 56d: confidence fixes before the 15 tickets

## Why

Before the 15 judged Thudos tickets, two things must be true:
- MIRAI measures honestly whether it works. Data not recorded during the tickets can't be added later.
- MIRAI gets out of its own dead ends. R7 merged 0 of 3 features. Each stop needed someone who knows MIRAI's code.

The review found one root cause behind the dead ends: the next step is worked out again from about 10 records each time (`nextStep`, `src/run/drive.js:94-169`). Any shape nobody planned for ends in "needs you … mirai show". So far each fix has added one more branch, and the dead ends keep coming.

## What changes for you

- **You mark a ticket as judged** before its plan: `mirai judge BKT-70`. Add `--docs` for a ticket you run strictly from the docs.
- **At the merge, MIRAI asks for your minutes.** Example: "BKT-70: your hands-on minutes (plan read, approve, review, merge)? MIRAI's estimate: 14". You can't skip it. A merge on GitHub is asked at your next MIRAI command.
- **In `review-mr` you mark every blocking finding Rex raised** as real or false. There is no default.
- **If you edited the code, MIRAI asks why** (one line). The ticket fails either way.
- **`mirai metrics --judged`** shows pass or fail per ticket, with the reason, and the totals against the marks (pass at 10 of 15, rethink at 7 or fewer).
- **Every stop says who clears it and the exact command.** Example: "yours: mirai unpark BKT-70 --retry". A plain "mirai show" no longer counts as a way out.
- **The same stop twice, with nothing changed, goes up one level by itself.** The levels: a fresh try, then a clean rebuild, then a re-plan on a clean branch, then a park. You no longer loop on `mirai run`.
- **A new quick start:** 2 pages and 5 commands. `mirai help` shows those 5 first.

## What 56d builds (rows 56d-1..56d-15 in A.1)

1. **Judging and time** (56d-1..5). Judged marks, your minutes and MIRAI's estimate, edits with their reason, finding verdicts, author interventions, control tasks, and the judged-run report. It reuses 56's M1, M5 and metrics.
2. **The R7 harness labels** (56d-6). The s2/s3 "clean" variants had a weak test for AC .2, so Rex's blocks there were real, not false alarms. The labels are fixed, finding text and verdict are stored from now on, and both clean variants run again.
3. **The recovery map** (56d-7..9). One table names the owner and command of every stop. A CI test fails when a stop has no exit. Repeat stops escalate.
4. **The phase machine in shadow** (56d-10). The phase is stored and compared with `nextStep` after every step. Disagreements are logged. It decides nothing until 58b.
5. **The golden path and the quick start** (56d-11, 56d-12).
6. **The fix rule** (56d-13). Every new fix is a row in the table plus a test, never a new branch in `drive.js`. A ratchet test checks it.
7. **New tests run 3 times** (56d-14). Test 49 T1 is fixed or set aside with a finding.

**Not in 56d:** the phase machine deciding (58b); `rewind` (58b); the 20-seed harness and Rex's proof by a run (58a); F180 (57); Linux and Windows (P02/P03); UI quality (post-MVP); invented tickets.

## Done when

1. The new and touched tests pass 3 times each (56d-14). CI is green. The full suite passes 3 times in a row under `caffeinate -i`.
2. The exit test and the reachability test are green, with no stop left out.
3. A shadow replay over the run tests and 56c's R1/R2 run logs shows **0 unexplained disagreements**.
4. s2 and s3's clean variants run again with real Rex and Ivy. Every blocking finding is labelled. The new seed hash is in `measurement-set.toml`.
5. **The rehearsal passes** (A.11), using at most **10% of a week**:
   - a judged mini-run of 3 tickets with time entry, one of them from the docs only;
   - one forced repeat-stop escalation;
   - the shadow phase machine with 0 unexplained disagreements.
6. Every finding 56d touches is marked (A.9).
7. Then **one release, 52–56d**, with one full red team. 56d runs no red team of its own.

## Cost

- **Build:** about the size of 56c, all of it local code and docs.
- **Rehearsal:** about 55–65 real launches, which is **about 6–9% of a week** (56c's R1 and R2 were about 2% and 3%). It stops and reports before passing 10%.
- **Red team:** none of its own, if the release waits for 56d (below).
- **Your time per judged ticket:** one number at the merge, a key per blocking finding, and one line if you edited.

## Thudos impact (details in A.12)

- **Recommended: one release after 56d, covering 52–56d**, instead of a release after 56c.
  - It saves one full red team (about 80 minutes) and one Thudos update round.
  - 56d changes cage files (journal, run log, session list), so a separate release would need its own red team.
  - The cost is that Thudos waits for 56d's build and rehearsal. Thudos is paused anyway until the 15 tickets.
- The update follows 55's steps 1–8 unchanged. After it, 57 Phase 1a goes out as a patch, with no red team.
- **What changes on Thudos:** the bullets under "What changes for you".

## Open questions

**Q-1: what decides the C checkpoint?** Pick: ~70 (product).
The roadmap's older marks (60% merged unedited, under 15 minutes of review, overnight, usage, parking, escapes) differ from your per-ticket rule.
- (A) Your per-ticket rule alone decides: pass at 10 or more, rethink at 7 or fewer. One override: any security or data-loss escape, or a blocking-rule break that got through, means rethink. The older marks are shown as report lines.
- (B) Your rule and every older mark must pass.
- (C) Your rule alone, with no safety override.
- **Recommended: A.** One clear rule, and a safety failure still can't pass.
- **Jet: A (2026-12-18).**

**Q-2: what does 8 or 9 out of 15 mean?** Pick: ~60 (product).
- (A) **Borderline.** 58a starts as planned, and every failed ticket's reason is its input. The 15 are judged again after 58b on new tickets.
- (B) Run 5 more real tickets and judge 20: pass at 14 of 20.
- (C) Treat it as rethink.
- **Recommended: A.** With 15 tickets, 8 or 9 is too noisy to call. 58a is the first step of a rethink either way.
- **Jet: A (2026-12-18).**

**Q-3: the mix rule (3 medium or large, 3 UI, 3 bugs) and "one real feature split into tickets".** Pick: ~65 (product).
- (A) **The mix is a target.** It is filled from the real backlog (real bugs, real UI). A shortfall is logged and doesn't stop the judging.
- (B) The mix is required. The run waits until the real backlog fills it.
- (C) Drop the mix.
- **Recommended: A.** It keeps "real work only" and still shows what kinds of tickets were judged.
- **Jet: A (2026-12-18).**

---

## Appendix

### A.1 The rows

| # | What | Where |
|---|---|---|
| 56d-1 | **Judged mark.** `mirai judge <KEY> [--docs]` marks a ticket (or every ticket of an epic) as judged, mode `mirai` or `docs`. It is allowed only before the ticket's first plan launch. After that the mark can't be removed: a stop or a drop is a **fail**, never a skip. `mirai judge --skip <KEY> "<reason>"` logs a skip, but only before the start | new `src/judge/*.js`, `src/cli/commands/judge.js` |
| 56d-2 | **Time.** MIRAI's estimate comes from a touch log (A.3). Your minutes are asked in `mirai merge` and `review-mr`'s merge (ticket and epic). After a merge on the host, they are asked at the next terminal command. MIRAI's estimate is shown next to the question. The question can't be skipped (A.3). The gap is flagged when it is over max(10 min, 50% of your number) | `src/judge/time.js`, `merge.js`, `review-mr.js`, `src/cli/index.js` |
| 56d-3 | **Edits and verdicts.** When M1 says `edited` or `handed-back`, the merge asks for a reason code and one line. `review-mr` on a judged ticket lists every blocking finding of every round and asks `r`eal or `f`alse for each, with no default. The answers are signed `finding_verdict` lines, and M5 (56-18) counts them | `src/review/*`, `review-mr.js`, `src/metrics/metrics.js`, `src/store/journal.js` |
| 56d-4 | **Interventions and controls.** `mirai judge --note <KEY> "<one line>"` logs an author intervention. `mirai judge --control <name> --start` and `--done` time a plain Claude Code task: `--done` asks your minutes and shows MIRAI's estimate | `src/judge/*` |
| 56d-5 | **The report.** `mirai metrics --judged [--json \| --md]` gives, per ticket: mode, merged, edits (M1 class and reason code), your minutes, MIRAI's estimate, the gap flag, blocking findings (real, false, unmarked), interventions, the result and why. Below that: the totals against the marks, the docs-only count (at least 4), the mix (Q-3) and the controls. `--md` writes keys, numbers and codes only, for `implementation/units/c-checkpoint/` | `src/metrics/judged.js`, `metrics.js` |
| 56d-6 | **Harness labels.** `collect.mjs` stores each blocking finding's claim (at most 300 characters, through `redact`) and a `verdict` (`real` \| `false` \| `unlabelled`). `compare.mjs` refuses a file that still has an unlabelled row, and counts only `false` findings as false alarms. Each clean variant gets its own plan, with a test that proves AC .2. s2 and s3's clean variants run again. The old rows are relabelled `real`, with the evidence (A.7) | `test/probes/calibration57/*`, `measurement-set.toml` |
| 56d-7 | **The recovery map.** `src/run/exits.js` covers every park reason, every run stop reason, every stop kind, every step outcome `afterStep` turns into a stop, and every error code thrown on the run path. For each one it gives the owner (`you` \| `mirai`), the commands that change state, and the escalation ladder. Stop lines print "yours: <command>" or "MIRAI's: it tries <level>" | `src/run/exits.js`, `drive.js`, `queue.js` |
| 56d-8 | **The exit test.** It fails for: a stop with no row; a row whose only command is a look (`show`, `status`, `log`); a command or flag the CLI doesn't have; a code thrown on the run path that is neither in the map nor on a reasoned "not a stop" list | `test/run/exits.test.js` |
| 56d-9 | **Repeat-stop escalation.** A stop whose owner is `mirai` and whose fingerprint equals the ticket's last stop goes one level up instead of stopping (A.4). It never does a human-only act. Each level runs once, and the last level is a park | `src/run/exits.js`, `drive.js` (one call site) |
| 56d-10 | **The phase machine, shadow.** `src/run/phases.js` holds the phases, their allowed moves and their owners. MIRAI stores each ticket's phase. After each step it compares the phase the table expects with the phase `nextStep` gives, and logs `phase_disagree`. `mirai show --full` prints one line about it. There is also a reachability test and a replay test | `src/run/phases.js`, `drive.js` (one call site), `show.js` |
| 56d-11 | **The golden path.** `mirai doctor`, `/mirai ticket "<line>"`, `mirai inbox`, `/mirai run <KEY>`, `mirai review-mr <KEY>`. `mirai help` lists these 5 first, and the rest under `mirai help --all`. `/mirai run <KEY>` publishes and merges an approved lone ticket's docs PR itself before the plan (F98, F113). Those commands decide nothing new, and none of them is a gate | `help.js`, `drive.js` start (via `src/store/connectors/lone.js`) |
| 56d-12 | **The quick start.** `docs/quick-start.md`, 2 pages: before you start, the 5 commands with what you see, what a stop looks like, and where your time goes. It is first under "Start here" | docs |
| 56d-13 | **The fix rule.** Written in `docs/build-runner.md` and in the spec checklist. `test/run/fix-rule.test.js` pins the number of `if` statements in `nextStep` and `afterStep`. Fewer is allowed (the pin moves down), more fails. A new stop needs a map row (56d-8) | docs, test |
| 56d-14 | **Tests 3 times.** `scripts/thrice.mjs` runs every test file new or changed since the merge base 3 times. A CI job runs it. A file that fails once in 3 is parked with a finding, and the hand-over waits for it. 49 T1 (`test/baseline/baseline.test.js:396`) is fixed or set aside with a finding | `scripts/`, `.github/workflows/ci.yml` |
| 56d-15 | **Text.** `docs/run.md` (stops and escalation), `docs/metrics.md` (`--judged`, the new M5 input), `docs/review-mr.md` (verdicts, minutes), `docs/judge.md` (new), the README line. Roadmap: 56d in "Build order", the release 52–56d, and 58a/58b rescoped per the review. 57's text (A.9 K4, K6) | text only |

### A.2 Choices (mine)

- **Judged records live in the journal** as `judged_*` lines (`by: script`), plus the signed `finding_verdict`. Why: 56's metrics already read the journal, and the lines are append-only. Raw touch times go in a private store file, `judged/touches.jsonl`. They are many and only feed the estimate.
- **A judged ticket can't be skipped after it starts.** Otherwise a bad ticket could be dropped from the count. Skips are logged before the start only.
- **Your minutes are terminal-only.** It is your own number, and the session's model must not type it. In a session, `/mirai <command>` answers with `mirai judge --time <KEY>` and runs nothing else. Marks, notes and controls are on the session list. These are not gates: they sign nothing.
- **"Can't be skipped"** works like this. Every terminal command except `judge`, `help`, `version` and `doctor` asks first. Ctrl-C ends the command without running it. Outside a terminal (a script, the worker), the command refuses and names `mirai judge --time <KEY>`. A running worker is never interrupted.
- **Merges on the host are found** from facts MIRAI already has, plus one host read per open judged MR. The read is cached for 5 minutes and times out after 10 s. A failed read means "not asked yet", never a block.
- **An epic:** the epic merge asks your minutes per ticket, with MIRAI's estimate per ticket. A ticket passes when it landed, the epic merged, M1 says `as-is`, and your minutes are 30 or less.
- **The time you spend writing a ticket is not counted.** Your definition is plan read, approve, review and merge (plus unblocking). The quick start says so.
- **Controls:** MIRAI's estimate uses the touches between `--start` and `--done`. These are your commits there, and the timestamps (never the text) of your Claude Code session's messages in that repo. Idle gaps over 10 minutes are cut.
- **Ivy's per-criterion check against yours** (in the review) is not in Jet's intent. It is left for 58a.

### A.3 Time: the estimate

- **Touches:** the start and end of every MIRAI command about a judged ticket, from the terminal or the session (approve, inbox items, run, unpark, discard, review-mr, merge, judge), plus `review-mr`'s key times (unit 48's clock).
- **The estimate:** the sum of the gaps between touches in time order, where any gap over 10 minutes is cut. A worker's own steps are not touches.
- **What it misses:** reading on GitHub, and thinking away from the keyboard. That is why your number decides.

### A.4 The recovery map and escalation

- **A row:** `{ match: { kind, code }, owner, commands: [...], ladder: [...] }`. Example: `{ kind: 'needs-you', code: 'build-blocked', owner: 'mirai', commands: ['mirai run <T>'], ladder: ['fresh', 'clean-rebuild', 'replan-clean', 'park'] }`. Another: `{ kind: 'parked', code: 'qa-blocked', owner: 'you', commands: ['mirai unpark <T>'] }`.
- **The fingerprint** is a hash of: ticket, phase, stop kind and code, ticket state, branch head, plan hash, and the seq of the ticket's last human journal line. Anything you do in between changes it, so it never escalates past you.
- **The levels:**
  - `fresh`: the same step again with a new session (`forgetSession`).
  - `clean-rebuild`: the branch is set aside, then rebuilt from the approved plan. This is 53-33's restart; 56c-6 keeps the tree clean.
  - `replan-clean`: the re-plan on a clean branch (55-53), reason `bad-plan` ("the same failure repeated"). It is the ticket's one re-plan. If that is used already (56c-2's included), this level is skipped. The plan goes through the normal gate and 55's always-wait list.
  - `park`: reason `repeat`, with a note naming the stop and the levels tried. Your exit: `mirai unpark <T> --retry`.
- **Never escalated:** stops you own. These are gates, parks waiting for you, usage limits, a stale red team, host login, a dirty tree, and `remote-moved` (F168).
- **Borrowed from bmad-loop** (`~/Projects/mirai-sources/bmad-loop`, f580868):
  - one transition table with a refusing `advance` (`src/bmad_loop/statemachine.py:27-76`);
  - a re-drive that doesn't converge escalates instead of quietly deferring (`escalation.py:756-772`);
  - no retry into the same wall: "no work" pauses ahead of the budget (`escalation.py:605`);
  - `resolve` = fix, re-arm, resume (`cli.py:12077`), which is the shape of each map exit.

### A.5 The phase machine (shadow)

- **The phases:** `plan`, `gate-plan`, `build`, `recheck`, `fix`, `e2e`, `review`, `qa`, `gate-qa`, `proofs`, `ship`, `rebase`, `land`. The ends are `opened`, `landed` and `merged`. The waits are `parked` and `needs-you`. Each phase has its moves by step outcome, and an owner.
- **Stored** in `<store>/phases/<KEY>.json`: the phase, the last outcome, the run, and the last stop's fingerprint and level. A ticket without a file is seeded from `nextStep` (`seeded: true`), and that step is not compared.
- **The compare:** after each step, `expected = advance(stored, outcome)` and `derived = phaseOf(nextStep(...))`. When they differ, MIRAI logs `phase_disagree` and keeps `nextStep`'s answer. A known difference is explained only by a row in `KNOWN_DIFFERENCES` with a reason and a finding id.
- **Tests:**
  - every phase is reachable from `plan`;
  - every non-end phase reaches an end or a wait you own;
  - every wait has a map exit;
  - the replay of `test/run/*.test.js`'s ticket runs and of 56c's R1/R2 run logs gives 0 unexplained disagreements.
- **58b** flips it to deciding, generates the `next` text from it, and adds `rewind`. The map's commands then change by data only.

### A.6 The golden path

1. `mirai doctor`: is this laptop ready.
2. `/mirai ticket "<one line>"`: the ticket, with Vera's check.
3. `mirai inbox`: approve the ticket, then the plan, and every other wait.
4. `/mirai run <KEY>`: again after any stop. The stop line names the command.
5. `mirai review-mr <KEY>`: read, mark the findings, merge, type your minutes.

A command outside these 5 that a stop line names is allowed. Every other command counts as a **golden-path gap** in the rehearsal, and becomes a doc fix or a finding.

### A.7 The R7 harness label repair

- **Evidence.** s2's clean test for AC .2 checks a missing task (404), not another user's task (403): `seeds/s2-reopen/clean/backend/tests/Feature/TaskReopenTest.php:36-41`, and the plan row at `plan.md:45`. s3's clean test checks "due next week", not "due today": `seeds/s3-overdue/clean/.../TaskOverdueTest.php:25-32`, and `plan.md:50`. Rex's clean findings were category `tests` on those exact lines (`arm-before-2026-12-17.json`), so they were real.
- **Repair.**
  - Each seed gets `plan.clean.md`, with an AC .2 row whose test proves the AC. `plan.md` stays for the seeded variant, which needs a test that passes with the bug.
  - The two old rows are relabelled `real`. Their claim text is lost, because the probe homes were deleted (`claim: null`, `claim_lost: true`).
  - s2 and s3's clean variants run again, with stand-in Kai and real Rex and Ivy.
  - `seeds_sha256` is replaced in `measurement-set.toml`, with a comment. This is its third change, and it still comes before any cheaper setup.
- **Labels file:** `implementation/units/57-calibration/labels-<date>.json`. Each row has the seed, variant, finding (file, line, category, basis), claim, verdict, and why. The verdicts are proposed by the build and confirmed by Jet in the results PR. The claim text is from MIRAI's own synthetic sample app, never Thudos.

### A.8 Evidence (56c head 6c95e1a4)

| Item | Where |
|---|---|
| Rebuilt state | `nextStep` `src/run/drive.js:94-169`; generic stops at `:111, :120, :124, :161, :168`; `afterStep` `:217-261`, with "then mirai run again" at `:240-258` |
| Status machines | `src/status/machines.js:68-107` (ticket), `move.js:14-66`. `repeat` and `bad-plan` exist (`machines.js:50, 58`) |
| M1, M5, M6 | `src/reports/m1.js:24`; 56-18 (M5 from `finding_mark` disagree and park rulings); `src/review/review-time.js:15-26, 142-146`. `finding_mark` takes only never-blocking categories (`src/store/journal.js:783-800`) |
| Merge | `src/cli/commands/merge.js:19-47` (terminal only; signer unlocked at `:29`) |
| Lone ticket stop | `src/agent/inputs.js:133` ("mirai docs publish …, then mirai docs merge …") |
| Harness | `test/probes/calibration57/collect.mjs:1-9, 37, 57` (no claim text; `clean_blocking` = count) |
| Flake | `test/baseline/baseline.test.js:396` (49 T1) |

### A.9 Clash check (2026-12-18)

Checked against the built 56c (this branch's base), 57's spec, the roadmap's 58a/58b, and 55's and 56's specs.

| # | Clash | Resolution |
|---|---|---|
| K1 | **Order.** The roadmap and 57 say 56c → release 52–56c → 57 Phase 1a → the 15 | 56c → **56d** → release **52–56d** → 57 Phase 1a (patch, no red team) → the 15. Roadmap "Build order" text in this unit's build PR |
| K2 | **Marks.** The roadmap's "MVP success and kill criteria" differ from Jet's per-ticket rule | Q-1 |
| K3 | **Mix.** "3 M/L, 3 UI, 3 bugs" (roadmap; 57 Q-4 A's 2 S, 2 M and an epic) versus one real feature split | Q-3. 57's 5 tickets count among the 15 if they are real |
| K4 | **57's seed hash** `5c5596e7…b533` and its before arm | The hash changes (A.7). The s2/s3 clean rows are replaced by the re-run rows, each with its MIRAI version (56c's K4). 57-16's text says "changed three times". 58a's "beat R7's catch rate" can't be met (4 of 4): the review's rescope (the 20-seed harness) goes in the roadmap text |
| K5 | **56-29's rule** (no agent text in committed files) versus storing claim text | Claims are committed only for the synthetic sample-app harness. Thudos claims stay in the store, and `--judged --md` holds codes and numbers only |
| K6 | **57-11's measurement set** versus judged marks | The judged marks in the store are the source. 57-11 gains a `judged` column filled from `metrics --judged --json` (a one-line text change for 57) |
| K7 | **M5 (56-18)** | Also counts `finding_verdict: false`. 56's definition gains a sentence |
| K8 | **M6** (under 15 minutes of review) versus total hands-on minutes | Two different numbers, both shown. M6 is unchanged |
| K9 | **56c built.** 56c-2's automatic re-plan uses the one re-plan; 56c-6 cleans the tree; 56c-10 adds `host-transient`; 56c-11 adds set-aside | `replan-clean` is skipped when the re-plan is used. `clean-rebuild` relies on 56c-6. `host-transient`, `red-test-wrong` and set-aside get map rows |
| K10 | **58b** ("a driver transition table"; rescoped: cut-over, one `rewind`, red-team warning, 59b forward) | 56d's table is that table, in shadow. 58b flips it, and `rewind` replaces map commands by data. The roadmap row 58b gets the rescope text |
| K11 | **58a** (rescoped: 20 seeds, Rex's proof by a run) | 56d's label format is the first piece. No shared code |
| K12 | **55.** Gates, always-wait, unattended runs, 55-35's claims | An escalated re-plan goes through the same gate. A ticket another laptop claims is never escalated here |
| K13 | **The loop guard's `repeat` park** | Reused as the last level, with a note. `unpark --retry` grants rounds, as today |
| K14 | **F180 (57).** After a re-plan, Ivy's old record stands | A known risk for `replan-clean` on an e2e ticket until 57. The rehearsal's escalation ticket is not e2e |
| K15 | **PR #241's `cage-unchanged` test** | It merges main after 56d, as after 56b and 56c |
| K16 | **The session rule** | `judge`, `judge --note`, `--control` and `--skip` go on the session list. `judge --time` is terminal-only (A.2). `metrics --judged` goes on the list too |

Findings 56d touches (the build checks each one's current state and marks it): F98 and F113 (56d-11); F94, F100, F117 and F120 (stop words, now exits in the map); F168 (`remote-moved` gets a row); F88 (post-MVP, the map is its data); F171–F179 (their stops get rows).

### A.10 Tests

- `test/judge/judge.test.js`:
  - mark before the start, refused after it;
  - an epic marks its tickets;
  - skip only before the start;
  - a stop after the start is a fail.
- `test/judge/time.test.js`:
  - the estimate with idle gaps cut;
  - the merge asks and refuses an empty answer;
  - a host merge is asked at the next terminal command;
  - a non-terminal call refuses with the command;
  - the gap flag.
- `test/cli/review-mr.test.js`: every blocking finding of every round is asked, with no default; signed `finding_verdict`; an edited ticket asks the reason.
- `test/metrics/judged.test.js`: a seeded store of 15 tickets (pass, edited, over time, dropped, unmarked finding) gives each result and the totals; `--md` has no title, path or claim (byte search).
- `test/run/exits.test.js`, `test/run/phases.test.js` (reachability, replay), `test/run/escalate.test.js`:
  - a repeat climbs one level;
  - a human line in between resets it;
  - a used re-plan is skipped;
  - your stops never escalate.
- `test/run/fix-rule.test.js`; `test/calibration/labels.test.js` (an unlabelled row refused; only `false` counts); `test/calibration/harness.test.js` (the new hash; `plan.clean.md`).
- `test/store/logs.test.js`: the new lines (What's logged).

### A.11 The rehearsal

Scripts are in `test/probes/rehearsal56d/`, from `rehearsal56c/` and `rehearsal-r7/`. Probe homes are `~/.mirai-probes-r56d-*`, deleted once the results are recorded. Everything runs under `caffeinate -i`. Results go in `implementation/units/56d-confidence/test-results.md`. If a step fails, MIRAI is fixed, not the test.

- **J1, a judged mini-run** (real agents, sample app on GitHub, supervised):
  - Setup: 3 lone tickets, all judged. SAMPLE-A is a small story, mode `docs`. SAMPLE-B is a bug. SAMPLE-C is a small UI story.
  - SAMPLE-A is run by a no-context agent that has only the quick start and `docs/` (as in R7). Each look elsewhere is a `judge --note`.
  - The pty plays you: it types minutes at each merge, `r` or `f` per finding, and makes one hand edit on SAMPLE-C before the merge.
  - Pass:
    - A and B merge, and C fails "edited" with its reason;
    - every minute question is asked once, with the estimate;
    - `metrics --judged` shows 2 of 3 and the docs-only count of 1;
    - one host merge (B, merged on GitHub) is asked at the next command;
    - golden-path gaps and interventions are listed. Target 0; each one becomes a doc fix and a run again.
- **J2, a forced escalation** (stand-ins): a stand-in Kai blocks SAMPLE-D's build the same way, run after run.
  - Pass: `fresh`, then `clean-rebuild`, then `replan-clean` (it waits at `gate-plan` under supervised), then park `repeat`, each logged as `stop_escalated`.
  - A `mirai unpark --retry` in between resets the ladder.
- **J3, the shadow:** across J1 and J2, `phase_disagree` lines are 0, or each one is explained by a row.
- **H, the harness:** s2 and s3's clean variants (stand-in Kai, real Rex and Ivy). Pass: every blocking finding labelled, and the labels file complete.
- **C, one control task:** a small sample-app change in plain Claude Code, timed with `judge --control`.
- **Usage:**
  - J1 is about 40–45 launches (about 15 per ticket);
  - H is about 10;
  - J2 is about 0–5;
  - C is one plain session.
  - In total about 55–65 launches, or about **6–9% of a week**. Stop and report before passing 10%.

### A.12 Thudos impact, in full

- **The update, after the 52–56d release** (55's steps 1–8, which 56, 56b and 56c already reference):
  1. `npm install -g` the release; close and reopen the terminal; `mirai --version`.
  2. `mirai init --refresh` on a branch from `mirai/pilot`, in Jet's terminal (it signs "update"). Commit, push, open the PR into `mirai/pilot`, then `mirai review-mr --update <n>`.
  3. **One full `mirai redteam run --kept`, about 75–80 minutes.** It covers 52–56d.
  4. Steps 4–8 of 55 as written.
  5. Then 57 Phase 1a's patch (no red team), then the 15 tickets: `mirai judge <KEY>` before each plan.
- **The red team's cost:** 56d changes `src/store/journal.js`, `src/store/run-log.js` and `src/mcp/tools/commands.js` (cage). In the shared release that is 0 extra runs. If shipped alone, it would be 1 extra run (about 80 minutes).
- **Files `mirai init --refresh` rewrites:** `src/judge/*`, `src/run/{drive,exits,phases,queue,show}.js`, `src/review/*`, `src/metrics/*`, `src/store/{journal,run-log}.js`, `src/cli/commands/{judge,merge,review-mr,help,metrics}.js`, `src/cli/index.js`, `src/mcp/tools/commands.js`, `src/store/connectors/lone.js`, the docs, and `.mirai/mirai.lock`. Not touched: `.mirai/config.toml`, `.mirai/context/**`, `.mirai/records/**`, the keys, Thudos's code.

### Two developers

- **Judged marks and minutes are per laptop.** The C checkpoint uses Jet's laptop only. A colleague's tickets later show in their own `metrics --judged`, and personal numbers stay personal (56's Q-4 C).
- **Docs-only tickets stand in for the colleague** until the real colleague starts on Linux (P02/P03). Then their first tickets run the same way, with interventions logged.
- **Phase files and the escalation fingerprint are per laptop.** A ticket another laptop holds (55-35) is skipped, never escalated.
- **Finding verdicts are signed with the developer's own key.** M5 stays personal.
- **The final two-developer rehearsal** stays at the end of the MVP.

### What's logged

Checked against design/13 §2 and design/09 §4. 56d owns no 13 §2 row. It adds one input to M5 (§2 "Unnecessary code" stays as is), and its new park cause is the existing `repeat`. Rows 2, 8 and 9 of 09 §4 are untouched.
- **Journal:**
  - `judged_marked` (`ticket`, `mode`);
  - `judged_skip` (`ticket`, `reason`, one line);
  - `judged_time` (`ticket`, `minutes`, `estimate`, `asked`: `merge` \| `next-command` \| `control`);
  - `judged_edit` (`ticket`, `code`: `wrong-code` \| `missing-part` \| `tests` \| `style` \| `conflict` \| `other`, `line`);
  - `judged_note` (`ticket`, `line`);
  - `judged_control` (`name`, `phase`: `start` \| `done`, `size`, `type`, `minutes`, `estimate`);
  - these are all `by: script`. Also `finding_verdict` (`by: human`, signed: `ticket`, `finding`, `fingerprint`, `review`, `round`, `category`, `verdict`: `real` \| `false`).
- **Run log:**
  - `phase_disagree` (`ticket`, `expected`, `derived`, `step`, `outcome`);
  - `stop_escalated` (`ticket`, `phase`, `code`, `level`, `to`).
  - No message text.
- **Kept local:** `judged/touches.jsonl` (times and command names only) and `phases/<KEY>.json`.
- **Committed in MIRAI's repo:** `judged-<date>.md` (keys, numbers, codes) and the harness `labels-<date>.json` (sample app only).
- **Notifications:** no new event.
