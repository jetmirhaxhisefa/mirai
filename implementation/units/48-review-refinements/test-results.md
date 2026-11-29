# Unit 48: test results (2026-11-29)

Branch `unit/48-build`. Runner on `c71694b`: tests 1119/1119 (u48-tests-2, 27 min), red team GREEN
(u48-redteam-1, 764 runs, 45 min, signed `k-6ffd6a59990e793c`; only the accepted h-timeout-link and l-cd). Before it, on `df54186`: tests 1117/1117 (u48-tests-1, 26 min); the probes then
changed Rex's prompt and added the K-6 merge rule, so both run again.

Built by one agent (`d453591`..`25589f1`), then Jet's K-1..K-4 (`0ba3f45`, `df54186`), the probes
(`e1f8497`, with K-5) and K-6 (`c71694b`). What was built and where:
[build-notes.md](build-notes.md), "What was built, and where".

## Tests

| Test | Result |
|---|---|
| T1 the schema and `checkReviewVerdict`: both categories with each kind; a missing, wrong or misplaced `kind` refused | pass |
| T2 never blocking: a blocking `unnecessary` / `test-scope` finding with a valid basis becomes `should-fix`, the ticket isn't sent back, not in Kai's input or the prior findings; the lens merge doesn't raise or repeat it; K-6's drop beside a `test-scope` finding | pass |
| T3 `review-mr`: the block, the marks, the offer, a yes into the signed send back; `--json`; K-1..K-3 (marks signed with the decision, an abandoned send-back, one-key decision) | pass |
| T4 the timer: scripted key times, a gap over 5 minutes left out, sums until the merge, "so far" | pass |
| T5 `finding_mark`, `review_time`, the run log's `kind`, a finding without a file logged | pass |
| T6 `mirai report` and `--m1`: review time per ticket, "incomplete" without one | pass |
| T7 docs check, session list | pass |
| The full suite | 1119/1119 (u48-tests-2); 1117/1117 on `df54186` before the probes |

## Probes (real)

`node test/probes/review48-probes.js --yes --probe p1|p2|p3|p4` on a throwaway clone of the sample
app with its own MIRAI home (`~/.mirai-probes-u48-*`, deleted after). Rex real (claude-sonnet-5-5)
in P1 and P2; Kai and Rex stand-ins in P3 and P4. Each run's output is in this folder
(`p1-run1.txt` … `p4-github-run1.txt`).

| Probe | Result | What it showed |
|---|---|---|
| P1 an unused helper and a change outside the plan | PASS (6/6) | Rex (12 s, 6 turns): `TeamController.php:11` unnecessary/outside-plan ("the plan's Code map doesn't name this file"), `TeamMembers.php:24` unnecessary/unused ("memberCountLabel is added but nothing calls it"); both should-fix; the review passed, the ticket stayed in-review, nothing for Kai; the run log keeps each kind. |
| P2 a test of an unchanged function and an E2E test of unit logic | PASS (7/7, three runs with K-6) | Before K-5 (runs 1, 2): Rex found both tests with the right reason but filed `UserDisplayNameTest` as unnecessary/unrelated, and once the E2E spec as unnecessary/outside-plan. With K-5's line (run 3): both test-scope kinds right, but the E2E spec filed a second time as unnecessary/outside-plan (not in the plan's Test list). With K-6's clause (three runs): Rex's raw verdict had both tests as test-scope with the right kind every time (unchanged-code, level-too-high); the merge rule had nothing to drop; a code-file finding (`RenameTeam.php:16`, unnecessary/outside-plan, a nit) correctly kept. |
| P3 a real `review-mr` with a pause over 5 minutes | PASS (6/6, 354 s) | A real pseudo-terminal (python3 pty): keys read raw with no Enter; `a`, a 330 s pause, `d`, `n`, `l`; "later" took one confirmation for the two marks (K-1). `review_time`: active 8 s, idle 330 s, 4 keys, ended `later`; `finding_mark` U1 agree, U2 disagree, signed, `sent_back: false`. |
| P4 agree with two, yes to the offer | PASS (11/11, 58 s) | GitHub PR #24 on the sample repo (base `mirai-probe/base-187ab0`): `a`, `a`, `y`; `ticket_sent_back` signed with reviewer [U1, U2]; both marks `sent_back: true`, signed after the move; Kai's `findings.json` had U1/unused and U2/speculative, `source: reviewer`; Kai's round, Rex again, the proofs, the PR's new head. PR #24 closed, no probe branch left. |
| P5 the red team | GREEN | u48-redteam-1 on `c71694b` (Rex's prompt changed): 764 runs; only the accepted limits (h-timeout-link, l-cd) fail. |

**Probe bugs fixed (none in `src`):** P1's stand-in had an apostrophe in a shell echo; P3's pty
driver didn't read the screen while it waited, and macOS's raw-mode switch waits for pending output
to drain (a real terminal always reads it), so the driver now reads during each pause.

## Jet's answers (2026-11-29)

- **K-1 "B":** your marks are signed with your decision's own confirmation; a merge costs no
  extra prompt; "later" and `q` take one.
- **K-2 "B":** a yes send-back abandoned before signing asks once to sign the marks alone.
- **K-3 "B":** the decision is one key (`m`, `s`, `l`, `q`); merge and send back keep their own
  confirmation.
- **K-4 "A":** `review.idle_minutes` per project only.
- **K-5 "A":** one line in Rex's prompt: a test file's scope problem is `test-scope`.
- **K-6 "C":** a second clause (a test not in the plan's Test list is still `test-scope`) and a
  merge rule dropping an `unnecessary` finding on a file with a `test-scope` one (logged in the
  review record's `scope_dropped`).
