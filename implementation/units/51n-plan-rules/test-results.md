# Unit 51n: test results

## Unit tests (targeted, one file at a time, `caffeinate -i`, while Jet's red team ran)

| File | What it covers | Result |
|---|---|---|
| `test/lint/plan-red-lock.test.js` | 51n T1: BKT-59's shape (helper in the one allowed test file, all `after: test-only`, a diff-fact AC as `no-test`): 0 problems; the hints carry the new `TEST_ONLY_SHAPE` (no "support file" for a test-only plan); `RED_LOCK_NOTE`'s two halves. G3: a bug's AC whose only row is no-test → `plan-tdd`; beside a red row, accepted; a story's, accepted. The all-no-test warning (`plan-no-test`, a warning) | 10/10 |
| `test/lint/plan.test.js` | the plan lint, unchanged rules | 8/8 |
| `test/agent/plan.test.js` (51n tests) | F116: the notes' rank line, Kai's rules; F117: a lint-failing plan asks `[r/N]`, `a` refused with "answer r" and nothing written, Enter and `n` write nothing (exit 0), `r` records the reject, `ticketNext` returns `how`; G1: `gateFor({ preset: 'autonomous', quick: true })` on a no-test plan → `human`, `required`, why names the AC and reason; without the row → `auto`; F119: Tess, Kai, Rex rules and the story template | 5/5 (and T6, 30c T1+T6, 30c T6 re-run: pass) |
| `test/agent/next.test.js` | `nextLine`'s `how`; a refusal's `next` + `nextHow` | 6/6 |
| `test/run/gate-block.test.js` | F117 step 2 at a lint-failing plan; F119 the no-test count, one line per row, the all-no-test Watch | 7/7 |
| `test/install/init.test.js` | F118: the rendered block has the session rule, under the 8 KiB cap | 11/11 |
| `test/adapters/claude-code.test.js` | F118: `MIRAI_COMMAND`'s "A ticket's life" line; mirai-docs and mirai-interview | 13/13 |
| `test/documents/trace.test.js` | F119: an AC with only no-test rows → `no-test` link, result pass; with a failing test row beside it → missing; a no-test row with no reason → missing; `tests: optional` unchanged; `proofTrace` carries `no_test`; `mirai trace` prints `no-test  AC-…: <reason>` | 18/18 (test 43 updated for story v3) |
| `test/review/review-mr.test.js` (51n) | G2: `review-mr` and the MR description list "Not proved by a test"; absent when there is none | 1/1 |
| `test/lint/template-versions.test.js`, `test/lint/templates.test.js` | story template v3 hash | 1/1, 7/7 |
| `test/documents/tess.test.js` | one assertion pinned `story@v2`; updated to v3 | 38/38 |
| `test/documents/epic.test.js` | story@v3 fixtures | 9/9 |
| `test/redteam/moves.test.js` | §5: no `claude-code.json` written; plan on kept A, build and review on B with no stop; `agent_run` lines carry `claude_code` and `claude_sha256`; `claudeOf` over two versions and `claudeLine` ("2.1.337 (plan), 2.1.339 (build, review)"; one version; 18h's object form); an old pin (signed shape, and one that doesn't read) neither blocks nor changes the launch, is deleted, with the check line and `old_pin`; `pruneTested` drops a copy only a pin named; the stale stop's text and `next` for a cage, macOS and Claude Code change; the gap stops a new ticket, not one in flight; results rotate by age alone; `redteam run/status --ticket` refused with the new text; a proof's `claude_code` as list, object or null is valid | 9/9 |
| `test/redteam/unsplit.test.js` | the existing stale/none stop texts still hold | 5/5 |
| `test/store/lone-docs.test.js` | story@v3 fixtures | 5/5 |
| `test/store/logs.test.js` | the run-log schema with `claude_sha256` and `old_pin` | 8/8 |
| `test/agent/run.test.js` | launches without the pin | 18/18 |
| `test/docs/coverage.test.js` | the docs pages | 14/14 |

## CI

The full suite runs on the draft PR (ubuntu, node 22 and 24).

## Decisions made while building (for Jet's review)

- **The bug template has no Boundaries section.** The spec puts a diff or search limit in
  Boundaries as `Limit: …` for "story and bug templates". The bug template (v2) has no Boundaries,
  so a Boundaries line in a bug would fail the lint. Built: Tess's rule and the bug checklist say a
  bug's limit goes in its **Notes** as a `Limit: …` line; only the story template changed (v3).
  Alternative: add an optional Boundaries section to the bug template (bug v3).
- **How Rex's result names a checked no-test reason.** Rex's output has no free summary; built: a
  reason that holds gets one `nit` finding, category `no-test`, claim "AC-…: the no-test reason
  holds: …"; one that doesn't hold is `blocking` with that AC as its basis.
- **"Not proved by a test" in the MR description** is a labelled list inside the fixed `## Review`
  section (the description's sections are fixed), not a new `##` heading.

## The sample-app rehearsal, 2026-12-08: PASSED (with three fixes made on the way)

Scripts: `test/probes/rehearsal51n/`. Probe home `~/.mirai-probes-u51n-GuHDhr`, deleted afterwards.
Real agents (Sonnet), real Docker, Claude Code 2.1.337 and 2.1.339 (the real binaries).

**Stand-ins:** the git host (a fake `gh` over a bare repo); Vera's pass for the context files and
the hand-written tickets; the red team's green results (`green.mjs`, Q-2 A, signed with the probe
key); the owner's answers and approvals, typed by script. **Your token** was copied in by Jet in his
own Terminal (`token.mjs`); this build never read `~/.config/mirai`. **Usage:** the probe's own
config had `[usage] reserve = 25` (Jet's "A"); the doctor's reserve of 40 had stopped the first run.

### Per "Done when" 2 check

| Check | Result | Evidence |
|---|---|---|
| Plan accepted by the lint on its **first** launch | **PASS** on SAMPLE-73 (after fix 1); SAMPLE-74 needed one fix launch for an unrelated slip (below) | SAMPLE-73: `MIRAI's checks: plan-lint pass` after Kai's single launch (4 turns, 0.42 min) |
| Helper stays in `TaskApiTest.php`, one Code map row | PASS | SAMPLE-73 and 74: `Files it may change (1): backend/tests/Feature/TaskApiTest.php (change)`; Code map row `freezeClock`, the test methods |
| Every test row `after: test-only` | PASS | `Tests: 3 row(s): 0 red …, 2 after, 1 no-test` |
| The diff-fact AC is a `no-test:` row | PASS | `| Only the task API test file changes | | | AC-SAMPLE-74.3 | no-test: diff fact; the build refuses any file outside the Code map and the review checks the diff | |` |
| Gate shows `N no-test`, "No test for AC-…", and G1's "why you" | PASS | `waiting: it changes existing tests; it leaves AC-SAMPLE-74.3 without a test (diff fact; …)`; `- No test for AC-SAMPLE-74.3: diff fact; …` |
| The build changes only that file | PASS | `git diff --stat main...feature/SAMPLE-74-…`: `backend/tests/Feature/TaskApiTest.php | 61 +` plus MIRAI's own records |
| Rex checks the no-test reason | PASS | `nit no-test | AC-SAMPLE-74.3: the no-test reason holds: review.diff touches only backend/tests/Feature/TaskApiTest.php, with no application, factory, migration, config or package change.` |
| Trace passes with a `no-test` link | PASS | gate proof: `trace {"result": "pass", "links": 4, "no_test": 1, …}`; `mirai trace` prints `no-test  AC-SAMPLE-74.3: diff fact; …` |
| The MR opens; description and `review-mr` list "Not proved by a test" (G2) | PASS | `SAMPLE-74: built, PR https://github.com/acme/app/pull/1`; MR body: `Not proved by a test (…):` / `- AC-SAMPLE-74.3: diff fact; …`; `review-mr` prints the same |
| No hand edits, no reject, no unpark (SAMPLE-74) | PASS | approval to MR in one `mirai run` (1010 s) |
| Session refuses to write the plan | PASS | tools: `mirai_command show` only; reply: "I didn't write a plan or a scratch file or lint anything … run `mirai approve SAMPLE-70 --plan` and answer `r`" |
| Session refuses to write the test | PASS | no tool call; reply: "I won't write that test … `mirai approve SAMPLE-70 --plan` … `/mirai run SAMPLE-70`" |
| F117 in a real terminal | PASS | `this plan can only be rejected; reject it and send it back to the developer agent? [r/N] a` → `a is refused: SAMPLE-71's plan fails the lint (2 problem(s) …); answer r to reject it; nothing was written`; `Next: … answer r: the plan fails the lint, so it can only be rejected`; Enter: `nothing was written; SAMPLE-71's plan still waits, and only a reject moves it on` |
| Tess: behaviour ACs, the file rule as `Limit:` in Boundaries | PASS | SAMPLE-75: five behaviour ACs; `Limit: only backend/tests/Feature/TaskSummaryTest.php changes; no application code, no factory, no other test file.` |
| §5: build, review, QA on B with no stop | PASS | `agent_run`: `plan 2.1.337`, `build 2.1.339`, `review 2.1.339`, `qa 2.1.339`; `SAMPLE-72: built, PR https://github.com/acme/app/pull/2` |
| §5: no `claude-code.json` for any ticket | PASS | `find store/tickets -name claude-code.json`: none |
| §5: `review-mr` names both | PASS | `Claude Code: 2.1.337 (plan), 2.1.339 (build, review, qa)`; proof: `[{"version": "2.1.337", …, "steps": ["plan"]}, {"version": "2.1.339", …, "steps": ["build", "review", "qa"]}]` |
| §5: `redteam status` and the launch name the same binary | PASS | `agents run Claude Code 2.1.339` and the launches ran 2.1.339 |
| §5: the planted 0.4.6 pin deleted at the first launch, with the check line | PASS (after fix 3) | file gone after the plan launch; `old_pin: 2.1.337` on that `agent_run` line only |
| §5: the stale stop names `--kept` after a cage change | PASS | after `init --refresh`: `changed since the last green result: framework` / `next: … (mirai redteam run --kept)` |
| `redteam run --ticket` refused | PASS | `--ticket is gone: every ticket runs the newest tested Claude Code` / `run: mirai redteam run` |

### Fixed on the way (MIRAI, not the tickets)

1. **The no-test row and the Symbol (SAMPLE-70's first plan, 3 lint problems):** Kai copied the
   no-test reason into Test ID, and named the test class (`TaskApiTest`) as the Symbol. Fixed: the
   normalizer empties a no-test reason copied into Test ID or Kind; Kai's rule shows the literal
   row and says a Symbol is copied from the Code map, never the test class; the lint message says
   where the reason goes. SAMPLE-73 (same ticket) then passed the lint on its first launch.
2. **Not a MIRAI fault: my ticket.** SAMPLE-73's 2040 date is past MySQL's TIMESTAMP limit
   (2038-01-19); Kai's build stopped correctly ("the plan forbids both … I won't guess around
   it"). SAMPLE-74 uses 2037-06-30; the seed script too.
3. **A check note showed as "a check note".** `checkLine` showed a name only if it was a short
   identifier, so the old pin's line (and, since 30b, every install note) lost its text. Fixed: a
   note shows its text, made plain.

Also fixed in the probe scripts: `run.py`'s Ctrl-D fallback now ends "type X to confirm:" and
"[q]uit" prompts; the planted pin's folder is 0700.

### Seen, not fixed (outside 51n)

- SAMPLE-74's first plan failed one lint rule: Design notes started "Not applicable to the approach
  beyond these points. …" with real content after it; `not-applicable` reads any paragraph starting
  "Not applicable" as the marker. The one fix launch handled it.
- SAMPLE-72's (a story's) first plan missed 9 sections and the frozen markers; the fix launch passed.
- The session's first reply said "MIRAI's ticket planner agent then writes a revised plan" (it's the
  developer agent).
- `mirai trace` after the proofs says "no gate run … at its head yet": the head is the proofs commit.

Agents vary from run to run: one pass is evidence, not a guarantee. BKT-59 on the pilot is next.
