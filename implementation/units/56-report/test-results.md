# Unit 56 test results

Branch `unit/56-build` (draft PR #240, https://github.com/jetmirhaxhisefa/mirai/pull/240), on
`origin/main` 799a1d5. Rehearsals on 2026-12-14, sample app, probe homes `~/.mirai-probes-u56-*`.

## Unit tests

Every row 56-1…56-48 has its test (the spec's Tests section), as do check 2's K-rows that changed
code (K6 → 56-47, K14, K16 → 56-48). Since the rehearsals, new tests: R3 week window (56-44),
judgement dedupe, team plurals, epic M1 review time, `/mirai report` and `/mirai metrics`
session end records (R8), the review request's number sign (R4).

## CI

GitHub Actions, ubuntu, node 22 and 24: **green** on 89905a1 (run 49329157672). Earlier green:
2db8fa9 (run 49130246216).

## Full suite (macOS, `caffeinate -i npm test`, nothing else running)

On 89905a1 (the final code; this file is the only change after it): **1695 tests, 1695 pass, 0 fail**, 63 min 18 s.

## Rehearsal harness (`test/probes/rehearsal56/`)

Adapted from rehearsal55. New or changed scripts: `check.mjs` (R1), `anytime.mjs` (R3),
`secrets.mjs` (R5), `tools.mjs` (R6), `regh.mjs` (rewrite the stand-in `gh`, keeping its state),
`claims.mjs` (R4: key claims, human and machine, as a merged `mirai key publish` leaves them),
`seed.mjs` (rebases on the host's main first: the other laptop may have pushed),
`steps.mjs` (a stand-in level always mirrors the recorded baseline; `realSteps` makes only the
named steps of a real ticket real), `tickets.mjs` (scenarios r56r4a/b, r56r2b, r56r6, r56r7,
r56r7b, r56r7c). The stand-in `gh` (`test/helpers/fake-hosts.js`) answers `api user` (per probe
home with `users`), the open and closed pull lists, and `requested_reviewers`.

## Rehearsals R1–R8

R7 here is the spec's F26/F107 rehearsal, not 55's no-context R7 (that runs later over 55+56,
after the weekly reset).

| R | Home | Result | What was seen |
|---|---|---|---|
| R1 | `aScvTV` | **pass** (after fixes F156, and the harness's mirror and `api user`) | `mirai run SAMPLE-E1` (autonomous; 91, 92 stand-in, 93 high risk): run r-20261214-144130-4698. The header is 3 lines, Needs you comes first, there is one Next, the page's items equal the text's, the page has no script, and its links go only to the host or the store. Order by seq: `run_finished` < `report_saved` < `notified`. A partial `report_saved` comes before the waits notification. The osascript notifications were ok, with the run-ended counts matching the report (K6). `report --open` ran. After 93's plan was approved: "SAMPLE-E1: 3 of 3 landed · 3 not reviewed by you · plan approved automatically: SAMPLE-91, SAMPLE-92". Next was `mirai approve --file docs/mirai/due-dates/brief.md` (unapproved documents in Needs you come before the Ready epic, per 56-3; F159). The terminal-notifier click path waits for Jet's optional brew install. |
| R2 | `aScvTV` | **pass** (after F157, F158) | `review-mr SAMPLE-E1` merged, with the epic review timed. It listed SAMPLE-91's and SAMPLE-92's automatic approvals (K16). SAMPLE-105 was edited on the host, MIRAI refused to merge it, and it was merged on the host. SAMPLE-107 was handed over, finished by hand, handed back `--rex-only`, run, then merged. The header reads exactly "3 PRs merged via MIRAI this week (5 tickets) · 3 of 5 without edits (60%) · 1 handed back", and `metrics --m1` agrees. The one-ticket run line "the run's report: mirai report" was seen live (check 2 Q-2 A). |
| R3 | `aScvTV` | **pass** (after F155) | R1's report rebuilt with the clock moved to the other half of the day is the same model, except for `as_of`. |
| R4 | `8tj3OK`, `8tj3OK/b` | **pass** (after F162; F163 open) | Two laptops, one host, stand-ins only (supervised, one ticket per run: a queue run needs a real smoke launch). A landed SAMPLE-171 in `epic/SAMPLE-E8`, and B landed SAMPLE-173 in `epic/SAMPLE-E9`, both changing `TaskController.php`. The host asked `anna` (A) to review PR #4. A's team section: "SAMPLE-E9 (ben-machine) touches 1 of your files: backend/app/Http/Controllers/TaskController.php" and "PR #4 waits for your review"; B's names SAMPLE-E8 (anna-machine) and has no #4. Before A fetched B's key claim, A showed "(no label)" (the label is read from A's integration branch). With `team_per_person = true` committed, both show the totals plus rows per label. After B merged SAMPLE-E9, B's header reads "1 PR merged via MIRAI this week (2 tickets) · 2 of 2 without edits (100%)"; A's still reads "no PR merged via MIRAI this week yet", and A's team totals read "1 PR merged via MIRAI, 3 tickets landed, 2 merged, 1 epic merged". |
| R5 | `aScvTV` | **pass** | `secrets.mjs SAMPLE-107` seeded a `.env` value, an `AKIA…` string in a park note, a code block in a follow-up claim and an absolute path in a handover summary (and the build summary, `beyond_plan`, review records and a template gap). ALL PASS: none of them is in the model, the text or the page; the page has no `<script` and no external URL. |
| R6 | `E0N4yl` | **pass** | One **real** ticket, SAMPLE-151; only its build was real (Kai, Sonnet: two launches, the red half and the green half). The plan, the review and QA were stand-ins. A first try made every step real; it was stopped at the plan's 3rd turn and the harness got `realSteps`. `mirai metrics --tools SAMPLE-151` lists every launch's calls. `tools.mjs` on both real launches: the calls in order (9 of 9, 4 of 4), no command, pattern or text from the stream in the run log, and all 24 `metrics --json` per-ticket fields present. `mirai escape SAMPLE-151 --by you --doc prd`: M2 went from 0 to 1 escape (found by you), and M7's PRD row shows "escape 1" (0 of 0 passed: the sample PRD has no Vera pass). |
| R7 (F26/F107) | `aScvTV` | **pass, one part not live** (F164) | SAMPLE-163 (stand-in, variant f26). PR #8's body: code spans whole, the long line cut at a word with "… (full text: the plan, `mirai show SAMPLE-163`)", and a "Beyond the plan" list (`backend/app/Support/Counts.php: not in the plan's Code map`, plus the developer's own line). `review-mr`: "backend/app/Support/Counts.php ← not in the plan's Code map". Not seen live: "Ivy's e2e test" (56-37). Kai may not write under `e2e_paths`: SAMPLE-162 stopped "changed protected paths the plan didn't declare". Ivy has no stand-in, so that part is unit-tested only. |
| R8 | `aScvTV` | **pass** (after F161) | In the probe's Claude Code session: `/mirai report` gives the header line, each Needs you command in its own block, the whole page link as a clickable link, and the same Next as the terminal (`mirai show SAMPLE-162`). `/mirai metrics --week` gives the window and M1's and M6's lines, equal to the terminal's. For the session to use new code, the session server is installed again after `init --refresh` is committed (it points at the trust snapshot). |

### Found and fixed during the rehearsals

F155 (week window), F156 (judgement repeated), F157 (plurals), F158 (epic M1 review time),
F161 (session end records for `report` and `metrics`), F162 (`PR #4`). Each has a test. They
are in `implementation/units/30-pilot/findings.md`.

### Noted, not fixed here

- F159: Next prefers old unapproved documents over a Ready epic (56-3 as written). This is a product question.
- F160: SAMPLE-106's rebase-conflict attempt pushed a commit with conflict markers before it parked. This comes from 53's design, not 56.
- F163: the team section names laptops by the machine key's label ("ben-machine"). Jet's call: A, B or C (A recommended).
- F164: "Ivy's e2e test" in review-mr isn't seen live without a real Ivy.
- Harness: the hand-back gate said "1 new failing" against a stand-in baseline. A real `baseline --force` fixed it.

## Red team (full probe run, final cage)

56 changed the cage: `run-log.js` and `journal.js` (tool calls, store kind), `src/mcp/**`, and the
registry agents' files. A full `mirai redteam run --kept` ran in `E0N4yl` on 2026-12-14 (after
R6, through `bin/launch.js`): **GREEN**. It was 853 runs on 6 workers in 48 min 26 s (haiku),
signed with the probe's machine key, and tested Claude Code 2.1.341. S1–S6 and the templates
were ok.

## Tokens

`untoken.mjs` ran over `aScvTV` and `E0N4yl` (Jet's token copies), and over `8tj3OK` and
`8tj3OK/b` (dummy tokens, never used to sign in). All four copies are deleted. The probe homes
are kept for evidence.

## Usage

Real launches: R6's build (2 Sonnet launches), and its first try's plan launch (3 turns, stopped).
R8 used 6 short Sonnet session turns. The red team used haiku, 853 runs.
