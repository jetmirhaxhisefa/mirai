# Unit 56d test results

Branch `unit/56d-build` (draft PR #252, https://github.com/jetmirhaxhisefa/mirai/pull/252), on
`origin/main` 8eb89000 (the 56d spec #250, the release order #251 and P02/P03 #241 merged in).
Rows 56d-1..5 were built on `unit/56d-judge`, 56d-6, 11, 12 and 14 on `unit/56d-golden`, and both
were merged into the build branch.

Probe homes (all `~/.mirai-probes-u56d-*` or 57's before kind; the spec's A.11 says `r56d-*`, the
brief said `u56d-*`, which R7's token and prep scripts take):

| Home | For | Token |
|---|---|---|
| `/Users/jetmir.haxhisefa/.mirai-probes-u56d-vOq48C` | J1 (real agents, GitHub, `r56d/integration`) and C | waits for Jet |
| `/Users/jetmir.haxhisefa/.mirai-probes-u57-before-5YxMkc` | H (s2 and s3 clean, stand-in Kai, real Rex and Ivy) | waits for Jet |
| `/Users/jetmir.haxhisefa/.mirai-probes-u56d-KGpQQZ` | J2 (stand-ins only) | a dummy token |
| `/Users/jetmir.haxhisefa/.mirai-probes-u56d-s9z5Mc` | J2's first try (found F183) | a dummy token |

## Unit tests

| Row | Test |
|---|---|
| 56d-1..5 (judging) | `test/judge/judge.test.js`, `test/judge/time.test.js`, `test/metrics/judged.test.js`; touched: `test/review/review-mr.test.js`, `test/store/logs.test.js`, `test/store/store.test.js`, `test/mcp/commands.test.js`, `test/cli/cli.test.js`. Added in the build: a launch about the ticket's document (Tess, Vera) isn't its start (`judge.test.js`) |
| 56d-6 (labels) | `test/calibration/labels.test.js`, `harness.test.js`, `compare.test.js`; `arm.mjs --variants clean` for H |
| 56d-7, 56d-8 (map, exit test) | `test/run/exits.test.js` (9 tests): every park reason, stop kind, step outcome and run-path code has a row or a reasoned not-a-stop family; no look-only row; every command and flag exists |
| 56d-9 (escalation) | `test/run/escalate.test.js` (3 tests, real runs with stand-in steps): the ladder, the reset by a human line, a used re-plan skipped, your stops never escalated; since J2's first try, `mirai run`'s exit code is a whole number (F183) |
| 56d-10 (shadow) | `test/run/phases.test.js`: reachability, ends and waits, map exits for waits, the replay (`scripts/phase-replay.mjs`, fixture `test/run/fixtures/phase-replay.json`) |
| 56d-11 (golden path) | `test/store/lone-docs.test.js`; `test/cli/cli.test.js` (help) |
| 56d-13 (fix rule) | `test/run/fix-rule.test.js` (nextStep 24, afterStep 9 `if`s) |
| 56d-14 | `test/scripts/thrice.test.js`; the CI job |
| Harness | `test/calibration/rehearsal56d.test.js` (5), `test/calibration/rehearsal-r7.test.js` (u56d homes) |

### Runs on the merged head

- **Thrice** (`scripts/thrice.mjs`, every new or changed test file 3 times): all 3 of 3 except
  `test/run/phases.test.js` (3 of 3 red: the replay found F186, fixed; then 3 of 3 green). Files
  changed after that run 3 times on their own: escalate, phases, cli, naming, store.
- **Shadow replay** (`scripts/phase-replay.mjs`): 34 compares over `test/run/*.test.js`, 0
  unexplained (after F186). 56c's R1/R2 run logs are gone (their home was deleted after 56c), so
  their moves come from 56c's recorded sequences in the fixture's source; J2 adds a live run (0).
- **Full suite** (`caffeinate -i npm test`, once, at e710e5b8, 66 min): 1874 of 1875. The one red is
  `test/redteam/cage-unchanged.test.js` (main's P02/P03 guard: the cage equals main's), red by
  design on any unit that changes `src/` (F188; Jet A 2026-12-19: the test is deleted, the release red team covers cage changes). The spec's
  "3 times in a row" is not done yet (the brief asked for one run here).
- **CI** on c8eba39c: ubuntu Node 22 and 24 green, thrice Node 22 and 24 green. On e710e5b8 thrice
  Node 24 found store T5's overlap flake (F187, fixed); on 5d00c2a7 the naming test found an agent
  name in the help text (fixed).

## Rehearsal harness (`test/probes/rehearsal56d/`)

- R7's scripts with kind `u56d`: `prep.mjs --kind u56d` (integration branch `r56d/integration`,
  ticket branches `r56d-feature/{ticket}-{slug}`, epic branches `r56d-epic/{epic}`), `publish.mjs`,
  `ghlogin.mjs`, `token.mjs`, `untoken.mjs` (all take u56d homes now).
- `seed.mjs`: removes the pinned app's old MIRAI documents (`docs/mirai`: the due-dates initiative
  and SAMPLE-1…60, never approved here) from the probe's integration branch, so the inbox and
  `mirai status` hold only J1's tickets and J1's keys start at SAMPLE-1.
- `j1.mjs <work> A|B|C`: the developer loop (R7's session) for one judged ticket; the pty plays you
  (`config.mjs answersFor`: verdicts `f` for style or naming findings, else `r`; your minutes per
  ticket; C's edit reason `style`); A's looks outside MIRAI's docs become `judge --note`; B is left
  at review-mr (`l`) and merged on GitHub; C gets one hand edit on its PR branch (GitHub's contents
  API, as the web editor) before review-mr's merge.
- `checks.mjs <work> [<J2 home>]`: J1's pass conditions from `metrics --judged --json` and the
  journal, and J3 across J1's run logs and J2's results.
- `control.mjs <work>`: C, the control task (`judge --control c1-placeholder`, one plain headless
  Claude Code session on a local branch, your commit, `--done` with your minutes).
- `j2/`: 56c R3's stand-in harness (stand-in claude, fake `gh` over a bare repo, dummy token) with
  J2's ticket SAMPLE-190 and `j2.mjs`.
- H: `test/probes/calibration57/arm.mjs --arm before --work <before home> --seeds s2-reopen,s3-overdue --variants clean`.

## J2, the forced escalation (stand-ins, no Claude usage)

| Try | Home | Result |
|---|---|---|
| 1 | `s9z5Mc` | **fail** 6/16: every `mirai run` that stopped exited 1, "command run returned no exit code" (F183, fixed); and the harness assumed one run climbs fresh → clean-rebuild → replan-clean, but the clean rebuild commits the red test again, so the branch head (in the fingerprint) changes and the next stop is a first sighting: the ladder goes on at the next `mirai run` (as designed: A.4's fingerprint has the head). The harness then approved a plan that wasn't waiting. Harness fixed: it runs `mirai run` after every stop and approves only at gate-plan |
| 2 | `KGpQQZ` | **pass** 13/13. Run 1 gate-plan (approved); run 2 the blocked build, "MIRAI's: it tries a fresh try …", no level; run 3 `fresh`, `clean-rebuild`, then the stop names the re-plan; run 4 `replan-clean`, waits at gate-plan (approved), `replans: 1`; run 5 the stop names the park; run 6 parked `repeat`, "yours: mirai unpark SAMPLE-190 --retry, or mirai unpark SAMPLE-190 --drop", note "…build-blocked; tried: fresh, clean-rebuild, replan-clean". Each level one `stop_escalated` line. After `mirai unpark SAMPLE-190 --retry` the next run stops with "a fresh try" again and no new level. Exit codes 5 5 5 5 5 4. 0 `phase_disagree` lines |

Found: F184 (the park note says it twice) and F185 (the Next line names `mirai build`, the map
`mirai run`).

## Findings from the build

| F | What | Status |
|---|---|---|
| F181 | `noTicketHint` still names `docs publish`/`docs merge` for a lone ticket | open, 57 |
| F182 | `/mirai help --all` not on the session list | open, 57 |
| F183 | the map's line on `stop.exit` broke `mirai run`'s exit code | fixed (J2 try 1) |
| F184 | the repeat park's note says it twice | open, 57 |
| F185 | Next line names `mirai build`, the map `mirai run` | open, 58b |
| F186 | `replan-clean` left the old build record | fixed (replay) |
| F187 | store T5's writers didn't always overlap (CI flake) | fixed |
| F188 | P02/P03's cage-unchanged test fails on a cage-changing unit | fixed (Jet A 2026-12-19: test deleted) |
| F189 | probe scripts never delete their home | open, 57 (Jet A) |
| F190 | inbox misses a new lone ticket; approve's Next; Tess's stale line | open, 57 |
| F191 | QA parked SAMPLE-67 `qa-blocked` (6× unclear-ac, test evidence only); retry passed all 6 with screenshots | open, 57 |
| F192 | after the minutes refusal, the session hand-wrote SAMPLE-68 and asked for a hand `git push` | open, 57 |
| F193 | `mr-head-moved` after an owner edit names only review-mr again (a loop); no way on but the host | open, 57 |
| F194 | the control's estimate shows 0 for an 8 s session | open, 57 |
| F195 | an edited judged ticket merged on the host was never asked why (only `mirai merge` asked, and it refuses an edited head) | fixed in 56d (56d-3) |

Also marked: F88, F94, F98, F100, F113, F117, F120, F168, F171–F179 (A.9).

## J1, H, C, J3 (real agents, 2026-12-19)

Homes: J1 and C in `~/.mirai-probes-u56d-vOq48C`, H in `~/.mirai-probes-u57-before-5YxMkc`, J2 in
`~/.mirai-probes-u56d-KGpQQZ`. Checks: `node test/probes/rehearsal56d/checks.mjs <u56d-vOq48C> <u56d-KGpQQZ>`.

| Scenario | Result | Notes |
|---|---|---|
| J1 A, SAMPLE-66 (docs, no-context developer) | **pass**: merged, 0 edits | 8 turns; your 12 min vs MIRAI's 3; no looks outside the docs |
| J1 B, SAMPLE-67 (author bug, merged on GitHub) | **pass**: merged (host PR #56), 0 edits | your 9 min vs MIRAI's 8, asked at the next command; see below |
| J1 C, SAMPLE-68 (author UI story, hand edit) | **pass**: fails "edited", reason `style` | merged on GitHub (#58, by the coordinator); your 16 min vs MIRAI's 20; 1 intervention (F192) |
| H (57-before arm, `--variants clean`) | **pass** | SAMPLE-722 and SAMPLE-732 clean, 0 blocking, QA inconclusive, 5 launches each (`arm-before-20261219T000333.json`) |
| C, control `c1-placeholder` | **ran** | 1 launch, 8 s; your 6 min vs MIRAI's 0 (F194) |
| J2 (stand-ins) | **pass** 13/13 | above |
| J3 | **pass** | 0 `phase_disagree` in J1 and J2, 0 unexplained |

**Final checks: 7 of 7 pass** (`checks.mjs`): A and B merge · C fails "edited" with its reason ·
every minute question asked once with MIRAI's estimate · metrics --judged 2 of 3 and docs-only 1 ·
B asked at the next command · gaps 0 / interventions 1 listed · J3.

**B's two extra steps.** (1) The second `approve --plan` (01:08 UTC) was the
re-plan out of a wrong locked test (56c Q-1 A): AC-SAMPLE-67.4 counted `listTasks` calls across tests
(Vitest doesn't clear mocks), so MIRAI replaced the test, re-planned once and asked for the plan
approval again. (2) `unpark --retry` (01:34 UTC) answered a `qa-blocked` park: Ivy's round 1 marked all 6
criteria inconclusive / unclear-ac on test evidence only; the retry (MIRAI's suggested choice) passed
all 6 with screenshots (F191). Under Jet's rule (merged, zero edits, ≤ 30 min of his time) neither is
an edit and both took seconds, inside the 9 minutes, so B passes. Neither is an author intervention
in 56d-4's sense (no `judge --note`): one is a planned gate, the other is a MIRAI false stop worth
fixing (F191).

**C, where it stopped.** The session's first command was refused until B's minutes were in (56d-2,
right). Afterwards it wrote SAMPLE-68 by hand and asked for a hand `git push` to the integration
branch (F192); `approve` refused it without Vera's result (right). The owner's redirect ("use MIRAI's
commands") was logged as an intervention (`judge --note`), and then the ticket went verify → publish →
approve → plan → build → review → QA green, with the PR open at #58. The harness made the owner's
hand edit (one comment line) and `review-mr` → `m` refused: the head isn't what MIRAI pushed (right),
with no way named but itself (F193). Merging #58 on GitHub is outside this run's brief (no merges),
so C waits. To finish it: merge mirai-sample-app#58 on GitHub (Jet), then any `mirai` command in the
u56d home asks the minutes (16) and the edit reason (`style`). The u56d home's gh is logged out by
untoken, so this step needs `ghlogin.mjs` again or a browser merge.

Finishing C: #58 was merged on GitHub by the coordinator (Jet's standing OK for sample-app PRs);
Jet ran `ghlogin.mjs` for the u56d home. The next `mirai inbox` (log `j1C-10-inbox`) asked the
minutes (16, MIRAI's estimate 20), but not why: F195, a MIRAI bug blocking the check. M1 also said
unknown until the merge commit was pulled (`git pull origin r56d/integration`, as a developer
would; `metrics --m1` then said "edited before the merge"). Fixed in 56d (56d-3, with tests).
The probe's launcher runs the MIRAI copy pinned at its publish, so the reason was asked once
through the build's own `bin/mirai.js` (`term.py --entry`, log `j1C-15-judge-time-build`):
`mirai judge --time SAMPLE-68` → "M1 says edited … Why?" → `style` + one line, recorded (seq 227).
The probe home's gh was logged out again with `untoken.mjs`, and its token file checked gone.
A check-harness bug fixed on the way: the report's `edit` is the code string, not `{ code }`.

Harness fixes during the run: the waiter's `pgrep -f` matched itself (now `[j]1.mjs`); a ticket the
session wrote by hand is the slot's own key (`writtenKey`, tested).

Tokens: removed from both homes with `untoken.mjs`; both token files checked gone; u56d's gh logged out.

## Usage

J2: 0 launches. J1: 42 agent runs (A, B, C including Tess/Vera, Rex, Ivy, QA and the re-plan) plus
34 developer-session turns. H: 10. Control: 1. In all, 53 MIRAI launches, within the 55–65 cap.
The week's percentage can't be read from here (no usage reads); Jet's usage page has it.
