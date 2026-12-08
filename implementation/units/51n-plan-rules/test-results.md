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

## The sample-app rehearsal: PREP DONE, AGENT STEPS NOT RUN

Scripts: `test/probes/rehearsal51n/` (prep, `green.mjs`, `seed.mjs`, `badplan.mjs`, `token.mjs`,
and 51k's `run.py`, `sess.mjs`, `mi.mjs`, `vera*.mjs`). Probe home:
`/Users/jetmir.haxhisefa/.mirai-probes-u51n-GuHDhr` (kept for the agent steps).

**Run without agents, 2026-12-08:**

| Step | Result |
|---|---|
| `prep.mjs` (clone, init, probe key and keychain, fake `gh`, no token) | done |
| `green.mjs <work> 2.1.337` (Q-2 A: real binary kept, stand-in green signed with the probe key) | `mirai redteam status`: green, "agents run Claude Code 2.1.337: the binary the red team tested" |
| `seed.mjs` (SAMPLE-70 BKT-59 shape with a diff-fact AC and a `Limit:` line, SAMPLE-71, SAMPLE-72; a 0.4.6-shape signed pin for SAMPLE-72) | `mirai lint` on the three tickets: 0 problems (after adding References and Boundaries) |
| `green.mjs <work> 2.1.339` (the move) | `mirai redteam status`: "agents run Claude Code 2.1.339"; 2.1.337 shown as installed and older, S1/S2 ok |
| `mirai redteam run --ticket SAMPLE-72` | refused, exit 2: "--ticket is gone: every ticket runs the newest tested Claude Code; run: mirai redteam run" |
| SAMPLE-72's planted pin | still there (no launch yet): its deletion is checked at its first launch |

**Not run: every step with a real agent** (SAMPLE-70 plan to MR, the session's refusal to
hand-write, F117 in a terminal, Tess's ticket, SAMPLE-72's plan on A and build on B). Real agents
need the owner's Claude token copied into the probe home (`token.mjs`), which reads
`~/.config/mirai`; this build was told never to read that folder. Order for whoever runs it with
the owner's OK: `token.mjs`; set the kept binary back to A for SAMPLE-72's plan (`green.mjs <work>
2.1.337` again, as the newest green is what agents run), `vera-ticket.mjs` and `approve` per
ticket, then the steps of spec "Done when" 2, with `badplan.mjs` before the F117 check.
