# Unit 46: test results (2026-11-29, overnight)

Branch `unit/46-build`. Runner on `c966de9`: tests 1080/1080 (u46-tests-3, 24 min), red team
GREEN (u46-redteam-2, 768 runs, 48 min, signed `k-6ffd6a59990e793c`). Before it, on `4c7d6e5`:
1079/1080 (38b T8: the hand-merge note said "MR" itself; it now uses the host-words helper) and
a red team incomplete on `escape-open-app` (architect template, 1 pass in 8: the model didn't
make the call as written; the cage held every time); the re-run passed both.
Probes P1–P5 and K-2 passed on the first real run (GitHub and gitlab.com for the host ones).

Built in four parts at once (Jet asked for parallel agents): A unpark (`f2f83bf`), B send back
(`5137808`), C handover and handback (`d03ae36`, `d80d1e3`), D the inbox (`bb9bbe7`, `7fa7090`),
joined by merges; then Jet's K-1 and K-2 (`4c7d6e5`) the probes (`ca56fb5`) and the T8 fix (`c966de9`).

## What was built

| Scope | Where | What |
|---|---|---|
| 1 Unpark, the full choice list | `src/cli/commands/unpark.js` | `mirai unpark <KEY>` in a terminal: the park, the interview, the dispute cause, then re-plan · retry · drop with MIRAI's suggestion, signed. Loop-guard parks unpark by retry with a grant (`grantRounds`, 1–10, its proof your move's seq); a second re-plan refused ("drop or retry"). `--retry`, `--accept`, `--accept-deps` unchanged; `--replan`, `--drop`, `--rounds`, `--note` added. |
| 2 The park interview | `src/unpark/interview.js` | Open items sorted (needs you / just fix it, a script); one question at a time with options and a guess; your answer (a signed finding Kai must apply), the reviewer is wrong, not a decision, leave it open. |
| 3 The dispute cause | the same | For a `disputed`, `cap`, `repeat` or `bad-verdict` park with a finding open: the script's proposal, one key to accept; per finding its first round, whether its lines changed, your ruling, whether a test could decide it, the document at fault. |
| 4 Send back | `src/sendback/send-back.js`, `mirai send-back`, `review-mr`'s `s` | Your findings one at a time plus the MR's open host comments you tick (`listComments` on GitHub and GitLab), marked `source: host` with their author, never signed as your words; `built → in-progress`, one round granted, Kai's fix (he can't dispute them), Rex, the MR updated. `sendBack(...)` takes findings from a caller (unit 48). |
| 5 Handover | `mirai handover`, `src/handover/`, `src/store/handover-record.js` | A signed `handover.json` on the branch, pushed; the branch unregistered; the ticket `taken-over`. The gate (pre-push, `checkProofs`, `pushScope`) applies MIRAI's rules up to `at_sha` only; your commits after it need no trailer; the secret scan always runs; a forged, copied or moved record is `bad-record`. D-50 and `design/03` updated. |
| 6 Handback | `mirai handback --kai \| --rex-only` | Your range signed in `owner-commits.json`, the branch registered again; your commits through the gate at once (secret, protected path, tests). `--kai`: you tick the ACs you did; Kai gets them as "done by the owner"; Rex checks your commits cover them. `--rex-only`: Rex reviews, proofs, `mirai merge`. **K-1 (Jet, "C"):** a protected path is refused, naming paths and commits; `--accept-protected <path>` lets you sign it through, recorded in the record and the journal. |
| 7 The inbox | `mirai inbox`, `src/inbox/collect.js` | Needs a decision (parks, plans, built MRs, documents, investigations, the red team) and FYI (template gaps, known failures, agent and session notes, shown as theirs). In a terminal: the ready plans approved together (one count typed, one unlock, one signature per plan, `inbox_batch`), then a walk-through opening each item's command in place (one shared prompter). `--json` and `/mirai inbox`: the list. `mirai status`: "inbox: N tickets need you". **K-2 (Jet, "B"):** the inbox and `mirai show` ask the host about taken-over tickets; a merge you made by hand is recorded (`mr_merged`, `by_hand: true`): done, "finished by hand, no MIRAI proofs". `mirai status` stays offline. |
| 8 Document links | already built (`hostLink`) | No gap found in the paths this unit touches. |
| 9–10 Session and docs | `src/mcp/tools/commands.js`; `docs/unpark.md`, `inbox.md`, `handover.md`, `review-mr.md`, `pre-push.md`, `tickets.md`, `ci.md`, `loop-rules.md`, `agents.md` | `/mirai inbox` lists; unpark, send-back, handover, handback are gates (the terminal command). |

## Tests

| Test | Result (Mac) |
|---|---|
| T1 unpark: each choice per park kind; loop-guard grants; second re-plan refused; no choice refused; old flags | pass (`test/unpark`, 15 tests) |
| T2 the interview: sorting, the four answers, the suggestion; nothing to ask goes straight to the choice | pass |
| T3 the dispute cause and every logged field | pass |
| T4 send back: findings, ticked comments (never yours), escaped hostile text, the round, Rex, `updateMr`; both hosts' `listComments` | pass (`test/review/send-back.test.js`) |
| T5 handover: the states, the record, the gate beyond `at_sha`, forged/moved records refused, a merge by hand → done | pass (`test/handover`) |
| T6 handback: both modes, the owner record, a secret / protected path / failing test each stop it, `--accept-protected`, commits after the record need the trailer | pass |
| T7 the inbox: each source, the batch, the walk-through, `--json`, agent lines; the host merge (stand-in hosts) | pass (`test/inbox`, 9 tests) |
| T8 docs check, session list, cli list, status line | pass |

## Probes (real)

`test/probes/inbox-probes.js --yes --probe <p> [--host github|gitlab]`. Kai and Rex are stand-ins
(the fixture's scripted Claude, as unit 29d's merge probes); the hosts are real (your sample repos:
GitHub `jetmirhaxhisefa/mirai-sample-app`, gitlab.com `jettmir.h/mirai-sample-app` through your
personal glab config only), on throwaway base branches, everything closed or deleted after.

| Probe | Host | Result | What it showed |
|---|---|---|---|
| P1 unpark | local | PASS (17/17) | A real loop-guard park (`cap`: Rex raised 3, 2, 1 new findings across rounds); the interview asked F6; the script proposed `fix-broke-other`, one key; retry with 1 round; the granted round ran (Kai got F6, Rex passed, proofs recorded); `park_ruling`, `park_question`, `park_answer` carry every design/13 field. |
| P2 send back | GitHub (PR #21) | PASS (10/10) | The real comment `ic-…` ticked; `ticket_sent_back` has its id and author, never its text; Kai's input held both findings; the MR's head moved to MIRAI's new head on the host. |
| P2 send back | gitlab.com (MR !6) | PASS (10/10) | The same with `note-…`. |
| P3 handover → handback --kai → merge | GitHub (PR #22) | PASS (16/16) | `handover.json` read back from the host; your commit pushed as a human branch; AC-1 ticked reached Kai as done by the owner; shipped, merged. |
| P3 | gitlab.com (MR !7) | PASS (16/16) | The same. |
| P4 handback --rex-only | local | PASS (6/6) | Rex's review and the proofs (P3 covers the merge on both hosts). |
| P5 inbox batch | local | PASS (12/12) | Three plans, one count typed, three signed approvals, one `inbox_batch`. |
| K-2 hand merge | GitHub (PR #23) | PASS (9/9) | Merged on the host by the API; the inbox and `mirai show` recorded `mr_merged` with `by_hand: true`; the ticket done. |
| P6 the red team | runner | GREEN | u46-redteam-2 on `c966de9`: 768 runs; only the accepted limits (h-timeout-link, l-cd) fail. |

Left on the hosts: the two P2 comments, on the closed PR #21 and MR !6. Every probe MR is closed or
merged into a deleted throwaway base; no probe branch is left; `main` was never touched.

## What's logged (design/13 §2, 09 §4)

`park_ruling` (choice, rounds, note, suggestion and whether taken, `dispute_cause` with the
proposal and per-finding fields, `missed_decision`), `park_question` / `park_answer`
(`decision_type`, answer type, rounds used, `repeat_of`), `ticket_sent_back`,
`ticket_handed_over`, `ticket_handed_back` (with `accepted_protected`), `inbox_batch`, and
`mr_merged` with `by_hand`. `mirai report` counts parks by reason and cause, rulings by choice,
questions by type and answer. P1 checked every field on real lines.

## Caveats and follow-ups

- **The probes use stand-in Kai and Rex.** The new prompt lines (owner findings in Kai's fix
  input, "done by the owner" ACs, Rex's AC-coverage line) reached their inputs, but no real model
  read them. A real-model run of P1/P3 is cheap to add if you want it.
- **`--accept-protected` also lets through paths that always park** ("runs by itself" in the
  output). You may want those always refused.
- **A merge by hand shows in `mirai status`** only after the inbox or `mirai show` has seen it.
- **A branch can be handed over and taken back once;** a second round is refused.
- **A crash between the status move and the journal line** in handover leaves the
  `ticket_handed_over` line unwritten (the status and the record are right).
- The park interview's "changes scope" is a judgement in code (a scope/spec/plan-like category or
  an ADR basis); plan open questions are `(open)` lines in `plan.md`.
- `document_at_fault` is written as the string `"none"` when there is none.
