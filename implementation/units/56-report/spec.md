---
unit: "56"
name: report
status: "Spec for review; not built, not merged. Who sees what (Q-1 C), one model with two views (Q-2 C), the week's numbers first (Q-3 B), own numbers only with a team-totals section (Q-4 C), the folded findings and the scope are Jet's decisions of 2026-12-11 (the unit's brief). Every other choice is mine and marked as such. Two product questions are open (Q-1, Q-2 below). Q-1 and Q-2 answered A (Jet, 2026-12-12). Check 2 against 55's build (main 0c2755a, 2026-12-13): K1..K20 below, rows marked (check 2, 2026-12-13); two product questions open (Q-1 (check 2), Q-2 (check 2))."
roadmap: row 56 (design/07; from 19c, 29, 48, 53; D-58; design/13 §2; design/09 §4 row 9; R-M18, PM2-4, PM2-5, PM3-5), with findings F26, F48 (rest), F55, F63 (rest), F106 (56's half), F107 (triage of 2026-12-10, PR #221)
depends_on: ["19c", "29a", "40", "44", "45", "46", "48", "53", "54", "55"]
---

# Unit 56: the end-of-run report and `mirai metrics`

## Why

Unit 55 lets a run go on without anyone watching. When it ends, the developer needs to know, in
one place and in this order: what waits for them, what is ready to merge, and what else happened.
They also need to see whether MIRAI is worth it: how many MRs it got merged this week, how many
went through without edits, and what they cost in review minutes and usage. Today `mirai report`
(unit 29a) prints one run's tickets in run order, with each ticket's whole path. It is a good
log, but it doesn't tell you what to do next. M1 lives behind a flag, and most of the raw fields
the review after 20 tickets needs (design/13 §2) aren't collected anywhere.

56 delivers:

- **One report model** (JSON) per run, built from the store, git and the host. **Two views**
  render it: the terminal and session text (`mirai report`, `/mirai report`, and the end of
  every run), and a **static HTML page** in the store, opened from 55's notification or with
  `mirai report --open`. The two can't disagree: one test renders both from one model.
- **The week's numbers first:** MRs merged via MIRAI, the share merged without edits (M1), review
  minutes per MR (M6), usage per ticket and the share of the weekly limit (M4), rounds and parks
  per ticket (M3).
- **`mirai metrics`:** M1–M7 and every raw field design/13 §2 asks of 56, including each
  agent tool call per launch (tool, sanitised target, order, no content).
- **`mirai escape <ticket>`:** the capture point for a bug found after a PASS (M2).
- **A short team section:** other developers' epics that touch yours, MRs waiting for **your**
  review, and team totals. No one else's personal numbers unless the project allows it.

The bar: a seeded 3-ticket unattended run gives a text view and an HTML page with the same items
in the same order; needs-you comes first and there is exactly one `Next:` line; the week's numbers
are on top; `mirai metrics --json` holds every 13 §2 field for the seeded run; a launch's tool
calls are listed in order with no file content; a run ending at 14:00 and one ending at 03:00 give
the same report; and nothing secret is in either view.

> **No time-of-day rule** (Jet, 2026-12-11). "Morning report" is now the **end-of-run report**: it
> is written when a run ends, whatever the hour. "The week" is the subscription's weekly window
> (the ledger's `resets_at`, as 55's usage check reads it), else the last 7 × 24 hours. Neither is
> a time of day. 56-44 tests a run ending at 14:00 and at 03:00.

## Clash check (2026-12-11; done before writing)

Compared against: unit 53 as merged on `main` (40d1b78: `src/epic/*`, `src/run/land.js`,
`src/cli/commands/review-mr.js`, `src/reports/m1.js`); unit 54's spec on `main` plus its check-2
branch (`unit/54-check2`, PR #232, open: 54-60..54-68 read, nothing there touches 56); unit 55's
spec on `main` (notifications 55-22..55-24, autonomy records 55-16, `run.max_hours` 55-37,
`driveQueue({ next })` 55-3, end words 55-42, "What's logged"); roadmap rows 57 and 58
(`design/07`); unit A (the setup and detect bundle, `30-pilot/triage-2026-12-10.md`, "open → A");
design/13 §2, design/09 §4, design/14 §2.3 (P15's renderer rules), D-38, D-58; the code paths
below.

| # | What clashes | How 56 resolves it | Another spec must change? |
|---|---|---|---|
| C1 | **55-22's macOS notifier can't open anything on a click.** `osascript -e 'display notification …'` shows a notification owned by Script Editor; a click opens Script Editor, never a file. Jet's Q-2 C says the page is "opened by clicking unit 55's notification". | **Open: Q-1** (what a click does). Whichever answer: `notify()` takes an optional `open` (a `file://` URL to the report page that MIRAI builds from the store path). It is never shown in the text, so 55-24's text rule holds. The body's last words are always "mirai report --open", so the page can be reached with no click at all. | **55, text only.** 55-22: "`notify({ title, body }, platform)`" → "`notify({ title, body, open }, platform)` (`open`: an optional `file://` URL of 56's report page, never part of the shown text; how a click uses it is 56's Q-1)". **Done in 55** (check 2, K3): the notifier side of Q-1 A is built; with no `open` passed, nothing is added to the text, and the hint "(mirai report --open)" is added only on the `osascript` path (and Linux/WSL) when a page link is passed. 56 passes the link (K2). |
| C2 | **55-24 sends the run-end notification "when the run ends"**, but the page it should open is written at the end of the run too. | Order at a run's end (mine): `run_finished`, then 56's model and views are saved (56-5), then the notification goes out. If the report fails, `report_failed` is logged and the notification still goes, without `open`. | **55, text only.** 55-24, after "one notification when the run ends (any reason)": add "(sent after 56's report is saved; a report failure never holds it back)". **Built in 55** (check 2, K1): `driveQueue` already calls the report step after `run_finished` and before the run-ended notification (`src/run/queue.js:361-379`); 56 plugs its saver into that step. |
| C3 | **55's wait notification fires mid-run**, and `runReportData` refuses a run that is still going (`src/reports/run-report.js:64`, `run-going`). | The model can be built for a running run (`partial: true`). A wait notification saves a partial page first ("the run is still going: as of …") and opens that. `mirai report` on a running run prints the partial view and doesn't refuse (mine) | No |
| C4 | **55-42's end words** are "one line per ticket … and each waiting item's block (55-25). The full morning report is 56's." Q-2 C orders things differently: needs-you, ready to merge, the rest, then one `Next:` line. 55's full blocks for several waits would bury the rest. | A queue run's end words **are** 56's text view of that run (56-8). Each waiting item gets one line with its reason and its one command; the block (55-25) is printed by the command it names (`mirai approve … --plan`, `review-mr`, …). 55's facts (stop reason, effective preset, per-ticket outcome) all stay in the view. | **55, text only.** 55-42's requirement becomes: "**End words** of a queue run are 56's text view of the run's report (needs you, ready to merge, the rest, one `Next:` line), carrying this run's facts: each ticket's outcome (landed, MR open, waits for you + why, parked + reason, skipped + why, not started), the stop reason and the effective preset. A waiting item shows one line and its command; the command prints its block (55-25)." 55's "Moved out" line "**Morning report and metrics** (56)" → "**End-of-run report and metrics** (56)"; C17's "row 56 (morning report)" → "row 56 (end-of-run report)". |
| C5 | **53's epic review times nothing.** `review-mr <EPIC>` uses no review clock (`src/cli/commands/review-mr.js:49-70`; `:88-145` on 0c2755a, check 2 K18). The landed-ticket ok logs only `answered_after_s`, the time from opening the packet to answering (:99; `:140` on 0c2755a), not active time. So M6 for an epic MR, the MR a developer actually merges under 53, would always be "incomplete". | 56 runs unit 48's clock (`reviewClock`, `logReviewTime`) in both 53 paths. An epic MR's review time is its own `review_time` sessions (`item: <EPIC>`) plus its landed tickets' sessions (56-12). `answered_after_s` stays as the timeline upper bound. | **53 code, changed in 56** (53's spec unchanged) |
| C6 | **M1 for epics.** `classifyTicket` still returns `unknown` "merged into an epic branch: M1 for epics comes with unit 53" (`src/reports/m1.js:31`). Row 56 (from 53): "M1 reads `mr_merged` with `target: 'integration'` only, so a land never counts as Jet's merge". 53's epic merge writes one such line per ticket with its `head` (`src/epic/merge.js:93`). | M1 per ticket (56-10): an epic ticket's "MIRAI's code" is its land (`landed.code_hash`). Its class is `edited` when a commit on the epic branch that isn't a land, sync or accept (in 53's chain these are `foreign`, and only an accepted conflict resolution gets through) changed one of its files before the merge; otherwise `as-is`. A land is never counted as a merge. The stale `unknown` line goes. | No |
| C7 | **F63's rest: a handed-back ticket.** After `handback --rex-only`, MIRAI ships the owner's commit, so M1 (code hash against MIRAI's last push) counts it `as-is` | A new M1 class `handed-back`: any `ticket_handed_over` or `ticket_handed_back` line before the merge (mine). It is shown as such, and the rate counts it as **not** merged as is (56-10). | No |
| C8 | **54's "For 56": "the merge-gate state per day from `doctor`'s line".** Nothing logs doctor's line per day, and a daily job would be a clock rule. | The report shows the merge-gate state **as of each run's preflight** (55's `doctorNight`, its `doctor_night` line), and M9 bypasses from `ci_bypass` in `mirai metrics`. | **54, text only** (PR #232 or 54's build). "What's logged", "For 56": "the merge-gate state per day from `doctor`'s line" → "the merge-gate state as of each run's preflight (`doctor_night`, 55-9)". |
| C9 | **54-34 / 55-36: "Roles … stay in 56–58's sections, then P09".** | 56 adds no roles (mine, Jet's Q-4 C keeps numbers personal). "MRs waiting for your review" comes from the host's review requests, which the host already controls. See "Two developers". | No |
| C10 | **D-58: "the run report and morning report show [the judgement model] per PRD, design and high-risk review"**, and row 56: "flags a tier mapped outside its usual family". **Row 58** will run an escalated light step on the next tier up. | The flag compares a launch's `model_used` with the tier **it ran on** (`agent_run.tier`, `familyNote`, `src/agent/tiers.js:68`), never with the step's default tier. So an escalation (58) is shown as "escalated", not as a family warning. | **58's spec, when written** (no file yet): "an escalated launch logs `tier` as the tier it ran on and `escalated_from: <tier>`; 56's report shows it as escalated". Roadmap row 58 is unchanged. |
| C11 | **Row 57 reads these metrics** (turns, tokens, minutes, limit share per ticket size; `tdd` on and off). Pass marks are "not set here; fixed below" (07's success and kill criteria). | `mirai metrics --json` (schema `metrics/1`) carries per ticket: size (files, lines changed, ACs, Code map rows), risk, `tdd` on or off, turns, tokens and minutes per step, rounds and parks. **56 shows no pass marks and colours nothing good or bad** (the brief). The model keeps a `marks: null` slot that 57 or D-38 can fill without changing either view's layout. | No (57 reads `metrics/1`; its spec cites it) |
| C12 | **29a's saved report is never rebuilt** (`report.js:51-56` returns a saved one as is). After a merge the needs-you and ready sections would be wrong. | The saved files are the run's end state (what the notification opens). `mirai report` rebuilds the model each time and rewrites the page, marked "as of <time>" (mine). `--json` prints the current model. | No |
| C13 | **29a's views carry free text**: park notes (500 chars), Rex's follow-up claims, feedback text (`run-report.js:141, 189, 191`). Any of them can quote code or a value. | The model holds **no agent free text and no file content**: keys, counts, fixed words, reason codes, relative paths, host URLs (56-29). A note or claim is reached through its command (`mirai show <T>`) or the MR. | No |
| C14 | **55-23's phone push** carries "nothing else" but the line. | The page is local only; it is never sent anywhere. Phone pushes stay text (no click URL, mine: a `file://` link means nothing on a phone). | No |
| C15 | **The cage.** `src/store/run-log.js` and `src/store/journal.js` are reached from `src/agent/run.js` (cage roots, `src/redteam/cage.js:16-23`), and `src/mcp/**` is a root. 56's new lines (`agent_tools`, `escape`, `report_saved`) and its session commands change the cage hash. | Expected: one full red team. **Open: Q-2** (ship 56 in the 52–55 release, or after it). | **55's text only if Q-2 = A**: 55's Done when 6, "The release that carries 52–55 ships after 55" → "…carries 52–56 ships after 56"; Thudos impact's "(52–55 in one release)" → "(52–56 in one release)". |
| C16 | **Unit A** (setup and detect; F91's closing rehearsal from the findings) | No overlap in code. A's closing rehearsal can read 56's report as evidence. F55's template change (56-39) is in the document templates, not in setup. | No |
| C17 | **Two answers of Jet's that meet:** Q-3 B "the report leads with the week's numbers" and Q-2 C "needs-you first". | The week's numbers are a **header of at most three lines**; the first section is Needs you (mine; Pick 85). | No |

**Applied to 55's spec (2026-12-12, this PR; each marked "(56 clash Cn, 2026-12-12)"):** C1 in
55-22 (`notify({ title, body, open })`, terminal-notifier per Q-1 A) and its test; C2 in 55-24; C4 in
55-42 (rewritten), C17's row 56, "Moved out" and "What's logged"'s "For 56" line; C15 (Q-2 A) in
Done when 2 and 6 and Thudos impact (the update's heading, step 3, the red team's cost). 54's C8 is
taken by 54's builder.

**Changes other specs must take:** 55: four text edits (C1, C2, C4; C15 only if Q-2 = A). 54: one
sentence (C8). 58: one line when its spec is written (C10). 53: nothing in its spec; 56 adds the
review clock to two of 53's code paths (C5).

## What is built already (verified 2026-12-11 on `main`, 40d1b78)

These are **not** rebuilt; 56 builds on them.

| Part | Done in | Where (verified) | In 56 |
|---|---|---|---|
| `mirai report [<run-id>] [--json]`: one run's tickets with each whole path (launches, approvals, pushes, MRs), rounds of the cap, plan launches, parks by reason, park rulings and dispute causes, decision questions, review time, `tdd` rows, usage per ticket, done/parked/inbox, template gaps, known failures, the red team; saved as `.md` and `.json` in `<store>/reports/` | **29a**, 30c, 46, 48, 51o | `src/cli/commands/report.js:26-61`; `src/reports/run-report.js:53-222` (`runReportData`), `:225` (`saveRunReport`) | **Reused** as the run section's source; its output is reshaped into the model (56-1). The `.md` file stays for old runs |
| `mirai report --m1`: as-is / edited / closed / unknown by code hash, with review time per row | **29a**, 48 | `src/reports/m1.js:26-114` (`classifyTicket`, `m1`, `m1Rate`, `m1Line`); `report.js:63-89` | **Reused**, extended (C6, C7). `report --m1` stays as an alias of `metrics --m1` |
| `mirai report --qa`: QA runs per ticket type | **50** | `src/reports/qa-summary.js` | **Reused** in `mirai metrics` (M8's raw part); `report --qa` stays as an alias |
| Text and Markdown rendering helpers: `redact` (repo root and home), `inline`, `codeSpan`, `plain` | **29a**, 27a | `src/reports/render.js:63-106`, `src/status/text.js` | **Reused** by both views |
| Your active review time per MR (idle cut at 5 min) | **48** | `src/review/review-time.js:15-85` (`reviewClock`, `logReviewTime`, `reviewTimeOf`) | **Reused**; added to 53's two paths (C5) |
| `unnecessary` findings with your agree or disagree | **48** | `finding_mark` lines (`review-time.js:83-85`: `category`, `kind`, `mark`) | **Read** for 13 §2 and M5 |
| Ticket decisions at ticket-set approval | **45** | `ticket_decision` lines | **Read** |
| Park cause, dispute cause, rulings, decision questions | **46**, 44 | `park_ruling`, `park_question`, `park_answer`, `decision_question`, `decision_answer` | **Read** |
| What Vera passed that you rejected later; template gaps | **40**, 34 | `verifier_miss` (`src/cli/commands/approve.js:901`), `template_gap` (journal and run log) | **Read**; `mirai escape --doc` adds the third source (13 §2) |
| Per-launch numbers: step, agent, round, tier, model asked and used, turns, tokens, minutes, limit share, cost, `tool_calls` as a count per tool | **19a**, 20, 28, 51n | `src/agent/run.js:640-655` | **Read**; the per-call list is new (56-25) |
| The sanitised `{ tool, target }` of one tool call (a project path, a level name, or nothing) | **21e** | `src/agent/progress.js:28-46` (`describeTool`) | **Reused** for the per-call list |
| A tier's usual model family | **03b**, 19b | `src/agent/tiers.js:68` (`familyNote`) | **Reused** (C10) |
| Session runs as start and end lines in the run log | **19c** | `session_started`, `session_ended` (`src/store/run-log.js:156-157`, `src/mcp/tools/sessions.js:37`) | **Matched** by time (56-15) |
| The inbox: every item waiting for you (plans, QA, parks, landed tickets not reviewed, journeys) | **46**, 53 | `src/inbox/collect.js:49` (`collectInbox`), `:44` (`landedReviewed`) | **Reused** as the Needs you source |
| Epic rows "n of m", the landed info | **53** | `src/epic/mr.js:23-116` | **Reused** in Ready to merge |
| The week's usage: the ledger's weekly reading and MIRAI's share since the window began | **20**, 51o | `src/loop/ledger.js:90-119` | **Reused** for M4 and "the week" |
| `/mirai report` in the session (read-only, quick) | **21f**, 29a | `src/mcp/tools/commands.js:78-80` | **Extended** (56-9) |
| The MR description | **27a**, 51f | `src/ship/describe.js:26` (`oneLine`), `:88` (`why`) | **Changed** (F26, 56-36) |
| `review-mr`'s "not in the plan's Code map" flag | **29d**, 48 | `src/review/packet.js:155` (`:170` on 0c2755a, check 2 K18) | **Changed** (F107, 56-37) |
| **Added by 55 (check 2, 2026-12-13, main 0c2755a):** | | | |
| The report step at a run's end: after `run_finished`, before the run-ended notification; a failure is a note | **55** (29a's step) | `src/run/queue.js:367-374, 378-379`; one ticket `src/run/drive.js:503-510`; the step is `STEPS.writeRunReport` (`drive.js:182`) | **Replaced** by 56's saver in the same place (K1, 56-5) |
| `sendNotification({ …, open })` and `notify({ title, body, open })`: terminal-notifier `-open` when on PATH, else `osascript` with "(mirai report --open)" appended when a link is passed; only a `file:///` link with no whitespace is kept | **55** (Q-1 A) | `src/run/notify.js:30, 45`; `src/os/notify.js:37-38, 69, 73-89`; doctor's optional note `src/doctor/checks.js:676-690`; `src/cli/commands/notify.js:36` | **Reused**; 56 passes `open` (K2, 56-46) |
| The notification lines: fixed-word tables for waits (`WAIT_REASON_WORDS`, `LAND_WORDS`), stops (`STOP_WORDS`), `waitWords`, `runEndedLine`, `NOTIFY_KEY` | **55** (55-24) | `src/run/notify-text.js:11-93` | **Reused** by both views for wait and stop words (K8, K10); `runEndedLine`'s counts from the model (K6) |
| Interim queue end words (needs you, ready, the rest, one `Next:`), with F146's earlier waits, the merge setting, host words | **55** (55-42) | `src/run/queue-words.js:24-68`; `src/cli/commands/run.js:92-107` (`waitingBefore`), `:200` | **Replaced** by `renderText(model)` (K7, 56-8); its facts move into the model |
| Run-log lines `queue_started` (names/all, effective preset, autonomy), `queue_pick`, `queue_skip` (5 codes); `run_finished.stop_reason`, `auto_approved`, `waits`, `skipped` (counts, queue runs only) | **55** (55-5) | `src/store/run-log.js:159-175, 217-218`; written `src/run/queue.js:211, 216, 231, 361` | **Read** (K9, K10) |
| Journal `plan_auto_approved`, `autonomy_set`, `notified`, `notify_failed`; one `seq` counter shared with the run log | **55** | `src/store/journal.js:876-917`; `withSeq` `:1020-1027` | **Read**; the save/notify order is checked by `seq` (K4) |
| An automatic approval per ticket in words; the epic rows' `planAuto` and `unread`; the review record's `unread`, `not_given`, `related_tests` | **55** (55-21, 55-31) | `src/run/autonomy.js:141, 152` (`autoApprovalOf`, `autoApprovalWords`); `src/epic/mr.js:46, 62-67`; `src/review/packet.js:245-248` | **Read** in Ready and `metrics` (K15) |
| The plan gate's always-wait reasons re-read for a plan that waited before this run | **55** (F147) | `src/cli/commands/run.js:113-121` (`planForApproval(…).gate`); `src/agent/always-wait.js` | **Reused** for a wait's reason after the run (K9) |

## Reference repos (`~/Projects/mirai-sources`, read-only, 2026-12-11)

| Question | Verdict | Where |
|---|---|---|
| An end-of-run summary for an unattended loop | **Partly supports**: bmad-loop sends one notice per event (deferred, CRITICAL escalation, done) and an extra "attention" notice when a person must act, but it has no ordered summary at the end. 56's "needs you first" order is Jet's, not borrowed | `bmad-loop/docs/FEATURES.md:134, 146, 238` |
| A local HTML report with no server | No source repo writes one. Playwright's HTML reporter is the known pattern (one self-contained file, opened locally); MIRAI's page is smaller (no JS, no attachments). Nothing to adopt beyond "one file, opened locally" | — |
| Recording each agent tool call | No reference logs per-call targets with a sanitiser. pstack keeps whole transcripts, which 56 must not (no content). Nothing to adopt | — |

## Scope and decisions

Each requirement has a number (56-1 …) and a "Done when" with its test. Decisions are mine unless
marked "Jet".

### 1. One model, two views (Jet, Q-2 C)

| # | Requirement | Done when |
|---|---|---|
| 56-1 | **The model** `reportModel({ store, runId, host, now })` in `src/reports/model.js` returns schema `report/2`: `header` (the week's numbers, 56-10..56-14, and the value line), `needs_you[]`, `ready[]`, `rest` (this run: per ticket outcome and path, stop reason, effective preset, usage, the judgement model, template gaps, the red team, the merge-gate state), `team` (56-31..56-34), `next` (one command or one "nothing waits for you" line), `as_of`, `partial`, `marks: null` (C11). Every item has a stable `id`, a `kind`, a ticket or epic key, fixed words, and links (`mr`, `diff`, `plan`, each optional). Built from 29a's `runReportData`, `collectInbox`, the epic rows, the ledger and the journal; no model call | `test/reports/model.test.js`: a seeded store (3-ticket epic landed, one plan waiting, one park, one lone MR open) → the schema, the sections and their items |
| 56-2 | **Section order and contents** (Jet): **Needs you**: every inbox item (plans, QA, parks, a `needs-you` land, landed tickets you haven't reviewed (per Q-1 (check 2) A: folded into their epic's item, one Ready item when the epic is complete, else one Needs you line per epic), an epic sync to accept), plus this run's waits, ordered by the step they block (a plan before QA before a park), then age. **Ready to merge**: open MRs whose proofs pass at the head, and epic MRs with every ticket landed ("3 of 3"), each with its `mirai-verify` state (54-27's last `ci_checked`) and automatic plan approvals marked (55-21; from `autoApprovalOf` and the epic rows' `planAuto`, K15), and the changed files Rex didn't read as a count with up to 5 relative paths (55-31's `unread`, K15). **The rest**: this run's other tickets (landed into an epic, parked earlier and still parked, skipped and why, not started), the stop reason, usage, the judgement model, template gaps, the red team. **Where each fact comes from after the run** (check 2, K9): a skip from `queue_skip` (`ticket`, `code`: `epic-busy`, `epic-blocked`, `ticket-busy`, `landed-elsewhere`, `merge-method`), a land's wait from the `land` line's `condition`, a plan wait's reasons by re-reading the gate (`planForApproval(…).gate`, as F147's fix does), a park's reason from the park state; a wait or skip is shown by its code's fixed words (`waitWords`, a skip-code table), never the `why` (K8). A wait that began before this run is marked "(from before this run)" (F146). **Where a landed-not-reviewed ticket goes: per Q-1 (check 2)** | Same file: an item in each place; a waiting plan from an earlier run is in Needs you, marked; a landed-not-reviewed ticket per Q-1 (check 2); each of the five skip codes → its words, the `why`'s branch name and SHA absent |
| 56-3 | **Exactly one `Next:` line** (Jet): the first Needs you item's command; else **the run's stop command** when it stopped for a reason that has one (`redteam-stale` → `mirai redteam run --kept`, then `mirai resume`; `breaker`, `usage-*`, `interrupted` → `mirai resume`; Docker down → start Docker, then `mirai resume`; 55's order, `src/run/queue-words.js:66`, check 2 K11); else the first Ready item's `mirai review-mr <X>`; else `mirai run --plan --all` when tickets are ready; else "Next: nothing waits for you". Each wait's command is 55's: `gate-plan` → `mirai approve <T> --plan`, `gate-qa` → `mirai approve <T> --qa`, a land stopped on `merge-method` → `mirai run <T>` (after the setting), a park or any other wait → `mirai show <T>`, a landed ticket → `mirai review-mr <T>` (inbox). Never two commands, never a wait without its reason | Same file: one case per branch (a `redteam-stale` stop with nothing waiting → its command, not "nothing waits"); a grep over both rendered views finds exactly one `Next:` |
| 56-4 | **The header**: at most three lines (C17), the week's numbers then this run's one-line outcome ("run r-…: ended, nothing ready; 3 landed, 1 waits for you"). With no MR merged this week: "no MR merged via MIRAI this week yet" instead of the rates (never 0% from an empty set) | Same file: the line count; the empty week's words |
| 56-5 | **Saved when a run ends** (C2): `<store>/reports/<run-id>.json` (the model), `.txt` (the text view), `.html` (the page), each written atomically, `0600` in the private reports folder; `latest.html` is replaced by the newest page. A failure logs `report_failed` (`why`, ≤ 200 chars) and never changes the run's outcome. Written after `run_finished` and before 55's notification. **Where** (check 2, K1): 56's saver replaces `STEPS.writeRunReport` (`src/run/drive.js:182`), which both `driveQueue` (`src/run/queue.js:368-374`) and `driveTicket` (`drive.js:503-510`) already call at that point; it returns the page's path, and their `catch` (today a note) also writes `report_failed`. No new hook. Only a queue run notifies (55 built 55-24 for queue runs only, `queue.js:378-379`); a one-ticket run saves the report and sends nothing, as today (K4) | `test/reports/save.test.js`: the files and their modes; a failing renderer → `report_failed`, the run's state unchanged; `test/run/queue.test.js`: the order `run_finished`, `report_saved` (run log), `notified` (journal) by their `seq` (one counter, `withSeq`, K4) |
| 56-6 | **Both views from one model; they never disagree** (Jet): `renderText(model)` and `renderHtml(model)` are pure and take only the model. A parity test renders both from one model and checks the same item ids, in the same order, in the same sections, with the same numbers and the same `Next:` line. Neither renderer reads the store | `test/reports/parity.test.js`: 5 seeded models (empty week, partial run, epic, two developers, every section full) → equal sequences; a grep guard: `src/reports/views/*.js` imports nothing from `src/store/` |
| 56-7 | **`mirai report [<run-id>] [--json] [--open]`**: the text view of the last run (or the named one), rebuilt now (C12); `--json` prints the model; `--open` rewrites the page and opens it with the system's opener (`src/os`: macOS `open`; `xdg-open` on Ubuntu and `wslview` on WSL are built and unit-tested, live in 0b). On a running run: the partial view (C3). `report --m1` and `report --qa` stay as aliases of `metrics --m1` and `metrics --qa` (same function, same output) | `test/cli/report.test.js`: each form; `--open` calls the opener once with the page's path (stand-in); the aliases print byte-equal output |
| 56-8 | **The end of every run** prints the text view (C4): `mirai run` for one ticket (**per Q-2 (check 2) A, Jet 2026-12-13: keeps that ticket's gate block plus one line "the run's report: mirai report"; the view ends queue runs and a queue's resume only**; 55 prints that ticket's gate block there, `finishRun`, `src/cli/commands/run.js:109-134`), a queue run, `resume`. The view stops at the first screen when stdout is a terminal: the header, Needs you, Ready, then "the rest: mirai report" if it doesn't fit in 40 lines (mine). **For a queue run** (check 2, K7) `renderText(model)` replaces 55's interim `queueEndWords` (`src/run/queue-words.js:38-68`, called at `run.js:200`); every fact it carries moves into the model: the run's notes, F146's earlier waits ("(from before this run)", `waitingBefore`, `run.js:92-107`), the stop with its command, 55-47's merge setting (`mergeSettingWords`), the effective preset and the automatic approvals count, and the host's words (PR on GitHub, MR on GitLab: the model carries the host kind, so the pure renderers name it right, R1 2026-12-13) | `test/run/end-words.test.js` (55's file): a queue run's end is the text view; the fold; **55's cases kept** (earlier waits named, the epic in its review command, "pull request" on GitHub, the merge setting line) |
| 56-9 | **`/mirai report`** in the session prints the same text view and the page's `file://` link (clickable, F84). `/mirai report --json`, `--m1`, `--qa` as today. `/mirai metrics …` and `/mirai escape …` are added to the session list (not gates). Opening a browser from the session is not offered (mine: the link is one click). **A queue run started from the session** (check 2, K14): its end report (`writeEnd`, `src/cli/commands/run.js:203`, today `mirai show` for every wait but a plan, QA too, and `next: ''`) takes `you` from the model's Needs you commands, `next` from the model's `Next:` and `read` from the page's `file://` link (51o's report field, `src/run/end-report.js:12-17`) | `test/mcp/commands.test.js`: the argv for each; the link line; `test/run/session-queue.test.js` (55's file): a session queue's end report has the model's commands (a QA wait → `mirai approve <T> --qa`), its `Next:` and the link |

### 2. The week's numbers (Jet, Q-3 B)

| # | Requirement | Done when |
|---|---|---|
| 56-10 | **M1 and the value line** (PM2-4; C6, C7): **MRs merged via MIRAI this week** counts the MRs you merged into the integration branch through MIRAI (ticket, direct and epic MRs; `mr_merged` with `target: 'integration'`, an epic counted once) with the tickets in them. **M1** is per ticket: `as-is`, `edited`, `handed-back`, `closed`, `unknown` (named, left out of the rate). `handed-back` and `edited` count as not merged as is (mine: both needed a person's code). The line: "6 MRs merged via MIRAI this week (9 tickets) · 7 of 9 without edits (78%) · 1 handed back". A land is never a merge | `test/reports/m1.test.js`: an epic of 3 merged as is → 3 `as-is`, one MR; an accepted conflict touching ticket B's file → B `edited`, A and C `as-is`; a handed-back ticket → `handed-back`, not in the as-is count; a land with no epic merge → not counted |
| 56-11 | **M6, your review minutes per MR** (PM2-5, PM3-5): your active time from unit 48's clock (C5 adds the epic paths), summed per merged MR (an epic MR: its own sessions plus its tickets'). The MR timeline (opened → merged, and 53's `answered_after_s`) is shown beside it as an upper bound, labelled as such. An MR with no timed session is "incomplete", never 0, and is left out of the average with a count ("2 of 6 not timed") | `test/review/review-time.test.js` (48's file, extended; check 2 K18): an epic MR with 2 epic sessions and 3 ticket sessions → their sum; an untimed MR → incomplete; the upper bound from the timeline |
| 56-12 | **M6 for 53's paths** (C5): `review-mr <EPIC>` and the landed-ticket ok/send-back run `reviewClock` and write `review_time` (`item` = the epic or ticket key) when the packet closes, as 48 does for a ticket MR | `test/review/review-mr.test.js` (check 2 K18; `test/cli/review-mr.test.js` doesn't exist): an epic packet answered `l` after 90 s of keys → one `review_time` line for the epic; a landed ticket's ok → one for the ticket |
| 56-13 | **M4, usage**: per ticket, the sum of its launches' `limit_share` (measured) and turns, tokens and minutes; per week, MIRAI's share of the weekly limit (the ledger's `week`) and the average per merged ticket. A launch with `limit_share_source: 'unknown'` makes that ticket's share "incomplete" (counted, named) | `test/reports/usage.test.js`: three tickets, one with an unknown share → its words; the week's share from a seeded ledger |
| 56-14 | **M3, loops**: average rounds used per ticket (of the cap), re-plans, and the share of tickets parked at least once, with parks by reason (29a's counts) | `test/reports/model.test.js`: the numbers for the seeded store |
| 56-15 | **Which runs count** (19c): a ticket counts in the week when its MR was merged in the window (M1, M6) or its launches ran in it (M3, M4). Session runs are matched by time: a journal line written between a session run's `session_started` and `session_ended` for the same item belongs to that run (row 56: "match them by time") | `test/reports/runs.test.js`: two session runs and a queue run, journal lines interleaved → each line to its run |

### 3. `mirai metrics` and `mirai escape` (Jet; row 56; 13 §2)

| # | Requirement | Done when |
|---|---|---|
| 56-16 | **`mirai metrics [--week \| --since <YYYY-MM-DD> \| --all] [--json] [--m1] [--qa]`**: the metrics over the window (default `--all`). Text: one block per metric with its definition (design/00 line 117-124) and the counts it rests on. `--json` is schema `metrics/1` (C11): a `tickets[]` array with every raw field below, plus the computed metrics. Read-only | `test/cli/metrics.test.js`: the text and JSON for a seeded store; `--since` excludes older tickets |
| 56-17 | **M2, escapes**: escapes per merged ticket, by who found them (`qa`, `you`, `production`), from `escape` lines (56-21) | Same file |
| 56-18 | **M5, reviewer precision**: of Rex's blocking findings, the share that were real: not marked `disagree` (48's marks), not ruled `reviewer-wrong` in a park ruling (46). Unmarked findings are counted apart ("12 of 15 marked") | Same file: seeded marks and rulings → the share and the unmarked count |
| 56-19 | **M7, Vera's misses** (13 §2): per document type, documents Vera passed, and of them how many had a problem caught later: a rejection after her pass (`verifier_miss`), a `template_gap`, a document at fault named in a park ruling or by `mirai escape --doc` | Same file: one of each source → counted once per document |
| 56-20 | **The other raw fields** (13 §2, row 56): `unnecessary` findings per ticket and `kind` with your agree or disagree; dispute causes and rulings; ticket decisions with reasons (counts and reason codes; the one-line reasons stay in the journal); decision questions by type and answer type; the store kind per ticket (`store_kind`: `repo` or `local` from `docs.store`, an external tracker's name reserved for the connectors); M9 bypasses from `ci_bypass` (54-44); automatic plan approvals per ticket (55-16; `plan_auto_approved` lines through `autoApprovalOf`, with `on_behalf_of` as the key id, check 2 K15); the review's `unread` and `not_given` counts per ticket (55-31); queue skips per code (`queue_skip`); the judgement model per PRD, design and high-risk review step with its family flag (C10); per step, turns, tokens, minutes, limit share (F106) | `test/cli/metrics.test.js`: **every field above is present in `--json` for the seeded run** (row 56's done line), a guard test lists them against design/13 §2's table |
| 56-21 | **`mirai escape <ticket> --by qa\|you\|production [--doc <type>] [--note "<one line>"]`** (R-M18): a bug found after the ticket passed. It refuses a ticket that never passed review and QA. It writes a journal line `escape` (`by: 'script'`, `ticket`, `found_by`, `doc` (a document type from the registry, optional), `note` (≤ 200 chars, plain, kept in the journal only), `source`: terminal or session). It is not a gate (D-34), so it works from the session too. `mirai escape --list` lists them | `test/cli/escape.test.js`: an escape on a merged ticket → the line; on an unbuilt one → refused; `--doc prd` → counted under M7's PRD row; a note with a newline and a path → stored plain, never shown in a view |
| 56-22 | **Template gaps listed** (row 56): the report's rest section and `metrics` list `template_gap` lines by template and section (counts; the message is reached through `mirai log`) | `test/reports/model.test.js` |
| 56-23 | **F48's rest, the owner's time in the document stages**: per document (brief, PRD, technical note, tickets), the time from "ready for you" (Vera's pass) to your approval, as an upper bound, plus rounds (rejections) and decision questions. In `metrics` only, under "Documents" | `test/cli/metrics.test.js`: a seeded initiative → the three stages' times and rounds |
| 56-24 | **F106's 56 half, the cost per step**: the report's rest section shows, per ticket, each step's turns, tokens and minutes (29a has them per launch), and the run's three costliest steps by tokens. No limit is judged here (57 sets the e2e step's budget) | `test/reports/model.test.js`: an e2e step with 114 turns is first in the three |

### 4. Each agent tool call (13 §2, row 56)

| # | Requirement | Done when |
|---|---|---|
| 56-25 | **The per-call list**: for every launch, a run-log line `agent_tools` (`launch_id`, `calls`: `[{ i, tool, target }]` in the order the calls were made, subagents' calls with `sub: true`, `truncated` when over 2 000 calls). `tool` and `target` come from `describeTool` (21e): a project-relative path, a level or check name, or `null`. **Never a command, a pattern, file content, a URL or the agent's text** | `test/agent/run.test.js` (stand-in stream): Read, Grep, Bash, Edit, `mcp__mirai__run_tests` → five entries in order; the Grep's pattern, the Bash command and the Edit's text appear nowhere in the run log (byte search); a path outside the project → `null` |
| 56-26 | **`mirai metrics --tools <launch-id>`** lists a launch's calls in order ("12 Read src/app.ts"); `--tools <ticket>` lists every launch of the ticket, one block each | `test/cli/metrics.test.js`: the order; no content (the seeded stream's secrets absent) |
| 56-27 | **Kept with the run log**, not pruned with the raw streams (the last 50 launches, design/13 §2): a line is a few kilobytes at most | `test/store/logs.test.js`: the pinned event list gains `agent_tools`, `report_saved`, `report_failed` |

### 5. Safe views (Jet: nothing secret in any view)

| # | Requirement | Done when |
|---|---|---|
| 56-28 | **A static page, no server** (Jet): one HTML file, inline CSS, **no JavaScript**, no external resource (no font, image, script or stylesheet URL), a `Content-Security-Policy` meta of `default-src 'none'; style-src 'unsafe-inline'`, `referrer` `no-referrer`. Every value goes through one HTML escaper | `test/reports/html.test.js`: the CSP meta; no `<script`, no `src=` or `href=` to anything but 56-30's links; a ticket title with `<script>`, `"><img`, and `javascript:` renders as text |
| 56-29 | **What a view may hold** (C13): keys checked against the key pattern, counts, reason codes and fixed words, relative project paths through `redact` (the repo root and home replaced; a path outside the repo dropped), host URLs, titles of tickets and epics (plain, ≤ 120 chars). Never: file content, a diff, a code span from a plan, a note or claim from an agent, a handover summary, a value from `.env` or the config's secrets, a token, an absolute path | `test/reports/secrets.test.js`: a seeded store whose park note, follow-up claim, handover summary and feedback carry `AKIA…`, a `.env` line, a code block and `/Users/x/…` → none of them in the model, the text or the page (byte search over all three) |
| 56-30 | **Links**: each MR (the host's URL, checked to be `https` on the origin's host), its diff (GitHub `<mr>/files`, GitLab `<mr>/diffs`), a waiting plan (`file://` to the plan in the store, F84's `pathToFileURL`), the epic MR. Nothing else is a link | `test/reports/html.test.js`: an MR URL on another host → shown as text, not linked; the plan link opens the store file |

### 6. The team section (Jet, Q-1 C, Q-4 C)

| # | Requirement | Done when |
|---|---|---|
| 56-31 | **Your runs in full, the team short** (Jet): everything above is this laptop's store (your runs). The team section adds: (1) **other developers' epics that touch yours**: an open epic branch on the host whose epic record is signed by another laptop's machine key, and whose changed files (`merge-base..tip`, names only) overlap the files of your open epics or in-flight tickets: epic key, owner label (54's claim), overlapping files (count and up to 5 relative paths); (2) **MRs waiting for your review**: open MRs in which the host asks this developer for a review (GitHub `requested_reviewers` against `gh api user`; GitLab `reviewers` against `glab api user`), read-only; (3) **team totals** for the week: MIRAI MRs merged into the integration branch by anyone, tickets landed and merged, epics merged (from the host and the records committed on the integration branch) | `test/reports/team.test.js` (stand-in host and a two-laptop fixture repo): B's epic touching A's file → listed in A's report with B's label; a review request for A → in A's report, not B's; the totals |
| 56-32 | **Personal numbers stay personal** (Jet, Q-4 C): M1, M3, M4 and M6 are only ever this store's. The team section shows totals only. A committed project setting `[report] team_per_person = true` (in `.mirai/config.toml`, a protected path; default false) adds per-developer rows of the totals (MRs merged, tickets landed), by owner label, read from the host and the records. Personal metrics (review time, usage) are never in it (mine: they exist only in each laptop's store) | Same file: default → no per-person row; the setting on → rows by label; a personal file setting it → config error "a project setting" |
| 56-33 | **The host unreachable**: the team section says "team: the host can't be read (<reason>)"; the rest of the report is unchanged. Every host read has a 10 s timeout and runs once per report | Same file: a host stand-in that times out → the line, the rest present |
| 56-34 | **No roles** (C9): the team section never says who may approve what | — |

### 7. Folded findings (Jet, triage 2026-12-10)

| # | Requirement | Done when |
|---|---|---|
| 56-35 | **F63's rest**: 56-10's `handed-back` class. `docs/report.md`'s M1 section says so | 56-10's test |
| 56-36 | **F26, the MR description**: `oneLine` is replaced by a cut that keeps code spans whole, cuts at a word boundary, ends a cut sentence with "…" and a pointer ("full text: the plan, `mirai show <T>`"); "Why" is labelled "From the ticket as approved on <date>" so a stale ticket line reads as the ticket's; a **"Beyond the plan"** list: the files changed outside the Code map (the same function as `review-mr`'s flag, 56-37's exemption applied) and, when Kai's handover has them, its `beyond_plan` lines (a new optional handover field, "changes you made that the plan didn't list, one line each", ≤ 10 lines of ≤ 200 chars, plain). **Kept** (check 2, K17): 55's "Plan: approved automatically …" line (`plan_auto`, `src/ship/describe.js:146-152`, `src/reports/render.js:193, 293`) and 51f's locked-tests line stay first under Review; `oneLine` is at `describe.js:28`, "Why" at `:90` on 0c2755a | `test/ship/ship.test.js` (check 2 K18; there is no `test/ship/describe.test.js`) and `test/reports/render.test.js`: F26's own strings (`` `(@storybook/addon-docs,` ``, "MemoryRouter, Toolt") → spans whole, no mid-word cut; a file outside the Code map → listed; `beyond_plan` → listed; `test/agent/build.test.js`: the schema takes `beyond_plan` |
| 56-37 | **F107, Ivy's e2e file**: in `review-mr` and the MR description, a file under `[testing] e2e_paths` on a ticket with an `e2e` row, committed by the ticket's e2e step, is listed as "Ivy's e2e test", not "not in the plan's Code map". The build checks which record names the e2e step's commits; failing that, any file under `e2e_paths` on a ticket with an `e2e` row (mine) | `test/review/review-mr.test.js` (check 2 K18; there is no `test/review/packet.test.js`): BKT-57's shape (`frontend/e2e/holidays.spec.ts`) → "Ivy's e2e test"; the same file on a ticket with no `e2e` row → still flagged |
| 56-38 | **F106's 56 half**: 56-24 | 56-24's test |
| 56-39 | **F55, mock data**: when a feature replaces mocked or invented data, (1) Nora's interview asks "what mock data stays, and who removes it?" (the interview skill's question list); (2) Tess's ticket checklist adds "each mock this feature replaces: removed by which ticket, or kept and why"; (3) Vera's checklist for the PRD, technical note and tickets flags a missing answer as a finding; (4) a document that passed Vera without it and is caught later is a Vera miss with a `template_gap` for that template (56-19), which the report lists (56-22) | `test/lint/templates.test.js` (and `test/lint/template-versions.json`; check 2 K18, there is no `test/registry/`), `test/documents/nora.test.js`, `test/documents/tess.test.js`: the three texts present; `test/documents/verify.test.js` (stand-in; not `test/agent/`): a PRD replacing a mock with no answer → Vera's finding; the gap counted in `metrics` |
| 56-40 | **F48's rest**: 56-23 | 56-23's test |

### 8. No time-of-day rule (Jet)

| # | Requirement | Done when |
|---|---|---|
| 56-41 | **No clock decides anything** in `src/reports/`, `src/metrics/`, `src/cli/commands/{report,metrics,escape}.js`: a grep test finds no `getHours` in a condition, no hour literal compared with a time. Times shown in words stay | `test/reports/no-clock.test.js` |
| 56-42 | **"The week"** is the ledger's weekly window (from `resets_at`), else the last 168 hours; never a calendar week or a weekday | `test/reports/usage.test.js`: a ledger with `resets_at` → that window; none → 168 h |
| 56-43 | **Times shown** are the developer's local time in words ("as of 14:02, 11 Dec"); the model stores ISO times | `test/reports/model.test.js` |
| 56-44 | **14:00 and 03:00 give the same report** (Jet): the seeded 3-ticket epic run from 55-40, ended once with the clock at 14:00 and once at 03:00 (every event shifted by the same amount) → models equal except `as_of` and the times shown; the same sections, items, order, numbers and `Next:` | `test/reports/any-time.test.js` |

### 9. Docs

| # | Requirement | Done when |
|---|---|---|
| 56-45 | `docs/report.md` (rewritten: the sections, the header, the page, `--open`, what is never shown, the team section, `team_per_person`), `docs/metrics.md` (new: each metric's definition and data, the raw fields, `--tools`, `escape`), `docs/config.md` (`[report] team_per_person`), `docs/review-mr.md` (Ivy's e2e file, the epic review time), `docs/run.md` ("The run's report", `:359-366`, still says `.md` and `.json`; the end-words paragraph `:40`), `docs/notify.md` (`:43-46`: the click opens the page 56 saves; check 2 K19); design: "morning report" → "end-of-run report" in roadmap row 56, design/01, D-58 and design/14 §3; roadmap row 56's done line names `report/2` and `metrics/1` | The docs test that every command has its reference passes with `metrics` and `escape` |

### Moved out and not done

- **Slack** (P17), **a hosted dashboard**, **metric pass marks** (57 and D-38), **live Ubuntu and
  Windows openers and notifications** (0b) (Jet).
- **M8** (AC evidence coverage) as a computed metric: its raw part is in `metrics --qa` (50's
  summary); the computed share waits for the review data pack (P10) (mine).
- **M16** (metrics by model and tool): the fields exist (`model_used`, `claude_code`); slicing is
  P10's.
- **Roles** (who may approve whose plan): P09 (C9).
- **A live page** (refreshing while a run goes): post-MVP P14/P15; 56's partial page is a
  snapshot.
- No folded finding is dropped.

## Check 2 against 55's build (2026-12-13)

Checked against 55 as merged (`main` 0c2755a, PR #238; diff `c96036e..0c2755a`):
`implementation/units/55-unattended/spec.md` (with its section 11, K1–K14) and `test-results.md`
(R1–R6, F145–F152, F149 and F152 decided by Jet 2026-12-13), `src/os/notify.js`,
`src/run/{notify,notify-text,queue-notify,queue-words,queue,drive,autonomy}.js`,
`src/cli/commands/{run,review-mr,merge,notify}.js`, `src/store/{run-log,journal,run}.js`,
`src/epic/{mr,merge}.js`, `src/review/packet.js`, `src/ship/describe.js`, `src/reports/render.js`,
`src/mcp/tools/commands.js`, `src/doctor/checks.js`, `docs/{notify,run}.md`. The 56 clash edits
55 took (C1, C2, C4, C15) are in its spec and built. Choices are mine (mechanical) unless marked;
two were Jet's (Q-1 (check 2) A, Q-2 (check 2) A, 2026-12-13). Lines are on 0c2755a.

| # | What 55 built differently (or left for 56) | Evidence | 56 change |
|---|---|---|---|
| K1 | The report step already sits where C2 wants it: `driveQueue` calls `steps.writeRunReport` (29a's) after `run_finished` and before the run-ended notification; `driveTicket` calls it too. A failure is a note; there is no `report_failed` | `src/run/queue.js:361, 367-374, 378-379`; `src/run/drive.js:182, 503-510` | 56-5: 56's saver replaces `STEPS.writeRunReport`, returns the page path, and the two `catch`es also log `report_failed`. No new hook |
| K2 | `open` is plumbed but never passed: `sendNotification` and `notify` take it, `queueNotifier` sends without it. The OS layer keeps only a `file:///` link with no whitespace, so a raw store path with a space would be dropped silently | `src/run/queue-notify.js:16`; `src/run/notify.js:30, 45`; `src/os/notify.js:69` | New 56-46: the run-ended (and wait, K5) notification gets `pathToFileURL(page).href`; a test with a space in the store path |
| K3 | Q-1 A's notifier side is **done in 55**: terminal-notifier with `-open` when on PATH; `osascript` with "(mirai report --open)" appended only when a link is passed; doctor's full report and `mirai notify test` name terminal-notifier as optional; `docs/notify.md` says so. Phone pushes get the line only (C14 holds) | `src/os/notify.js:37-38, 73-89, 138-142`; `src/doctor/checks.js:676-690`; `src/cli/commands/notify.js:36`; `docs/notify.md:43-46` | C1 marked done in 55; C1's "the body's last words are always mirai report --open" now reads: only on the `osascript` (and Linux/WSL) path, when a page exists. Nothing to build but K2 |
| K4 | `notified` is a **journal** line; `run_finished` and 56's `report_saved` are run-log lines. Both files take numbers from one `seq` counter. Only queue runs notify | `src/store/journal.js:907-916, 1020-1027`; `src/run/queue.js:342, 379` | 56-5's order test compares `seq`; a one-ticket run saves its report and sends nothing (as built) |
| K5 | A wait notification fires mid-run with no page, but C3 says it opens a partial page | `src/run/queue.js:342`; `src/run/queue-notify.js:10` | 56-46: before a `waits` notification, the partial model and page are saved (`partial: true`) and linked; a failure sends it without `open` |
| K6 | The run-ended line's counts don't match the run: `landed` counts every finished ticket (lone MRs opened too), and `opened` counts lands stopped `needs-you` with a condition, worded "ready for your review" (so a land whose CI failed reads "ready for your review") | `src/run/queue.js:379`; `src/run/queue-notify.js:12-13`; `src/run/notify-text.js:84-85` | New 56-47: the line's counts come from the model (landed, MRs open, waiting), still through `runEndedLine`'s fixed words; 55's `test/run/notify-text.test.js` cases updated. Proposed finding for triage |
| K7 | The queue's end words are an interim `queueEndWords` carrying facts 56 must not lose: F146's earlier waits ("(from before this run)"), the stop line, 55-47's merge setting, notes, the host's words (PR on GitHub, R1's fix), the epic named in its review command | `src/run/queue-words.js:38-68`; `src/cli/commands/run.js:92-107, 200` | 56-8: `renderText(model)` replaces it; each fact goes into the model; 55's end-words cases kept |
| K8 | 55's end words print free text: a wait's `why` (gate text, park note) and a skip's `why` (another laptop's branch name, a commit SHA) | `src/run/queue-words.js:26-30, 64`; R4's "feature/SAMPLE-103-…", "its commit 268650e" (test-results) | 56-2: waits by `waitWords` (55's fixed tables), skips by a code table; the `why` through `mirai show` (C13, 56-29) |
| K9 | Per-ticket wait and skip facts after the run: `run_finished` has counts only; the skip code is in `queue_skip`, a land's condition in `land`; a plan's always-wait reasons are logged nowhere (in memory only). The saved report (built from `runId` only) and every rebuild (C12) need them from the store. Five skip codes, not three | `src/store/run-log.js:168-175, 209`; `src/run/drive.js:229`; F147's re-read `src/cli/commands/run.js:113-121` | 56-2: the sources named in the row; no new run-log line ("What's logged") |
| K10 | Stop reasons as built: `stop_reason` has `fault` and `power` and no `docker-down` (Docker down is `fault` + `fault_code`); two word tables disagree (`STOP_WORDS` has `docker-down`, lacks `fault`/`power`; `REASON_WORDS` the reverse); a one-ticket run logs `stop_code` but no `stop_reason` | `src/store/run-log.js:169`; `src/run/notify-text.js:42-56`; `src/run/queue-words.js:8-19`; `src/run/queue.js:76-86`; `src/run/drive.js:498` | New 56-47 (with K6): one stop-word table (in `notify-text.js`) used by the notification and both views; `fault` with `fault_code: docker-down` → "Docker is down"; a one-ticket run's reason by `stopReasonOf` on its stop |
| K11 | 55's `Next:` puts the stop's command second (after waits, before a review); 56-3 had no such step, so a `redteam-stale` stop with nothing waiting would say "nothing waits for you" | `src/run/queue-words.js:66`; `src/run/queue.js:71` | 56-3: the stop's command is step 2; each wait's command as 55 built it |
| K12 | Landed-not-reviewed tickets: 55's end words put them under "ready" with `mirai review-mr <EPIC>` (56's R1 expects that `Next:`), but 56-2 puts each in Needs you (the inbox's `review-mr <ticket>`). The epic merge takes unreviewed tickets with a typed count (53 Q-2 A) | `src/run/queue-words.js:54-59, 66`; `src/inbox/collect.js:75`; `src/epic/merge.js:80, 115` | **Q-1 (check 2)**; 56-2 and R1 follow the answer |
| K13 | A one-ticket `mirai run T` ends with that ticket's gate block (51i, 55-18's first line, F147's fix); 55's R2 read the blocks there. 56-8 makes the end of a one-ticket run the view, and C4 moves the block to the command it names | `src/cli/commands/run.js:109-134` (`finishRun`) | **Q-2 (check 2)**; 56-8 follows the answer |
| K14 | A session-started queue's end report gives `mirai show` for every wait but a plan (QA too), an empty `next`, and no `read` link | `src/cli/commands/run.js:203`; `src/run/end-report.js:12-17` | 56-9: `you`, `next` and `read` from the model and the page |
| K15 | Automatic approvals and unread files are already per ticket: `autoApprovalOf` / `autoApprovalWords`, the epic rows' `planAuto` and `unread`, the review record's `unread`, `not_given`, `related_tests` | `src/run/autonomy.js:141, 152`; `src/epic/mr.js:46, 62-67`; `src/review/packet.js:245-248`; `src/store/journal.js:891` | 56-2, 56-20 read them (no new parsing); built-already table rows added |
| K16 | The **epic** merge block never lists automatic approvals or unread files: `epicMergeChecks` returns neither, so `review-mr <EPIC>` and `mirai merge <EPIC>` pass empty lists to `mergeGateBlock` (the epic MR body has both). 55-21 and 55-28 are half done for epics | `src/epic/merge.js:49, 81`; `src/cli/commands/review-mr.js:98`; `src/cli/commands/merge.js:52` | New 56-48 (56 touches the epic review path for C5 anyway). Proposed finding for triage |
| K17 | F26's MR body now carries 55's `plan_auto` line | `src/ship/describe.js:146-152`; `src/reports/render.js:193, 293` | 56-36 keeps it first under Review |
| K18 | Stale references: 53's review paths moved (`review-mr.js:88-145`, `ticket_reviewed` at `:140`), the Code map flag is at `packet.js:170`, `oneLine` / "Why" at `describe.js:28, 90`; test files that don't exist (`test/cli/review-mr`, `test/ship/describe`, `test/review/packet`, `test/registry/templates`, `test/agent/verify`, `test/config/load`, `test/cli/report`), and a new `test/reports/review-time` beside 48's `test/review/review-time` | `ls test/…` on 0c2755a | C5, the built-already table, 56-7, 56-11, 56-12, 56-36, 56-37, 56-39, Tests corrected in place |
| K19 | Rehearsal and release facts from 55: R7 (no context, real) didn't run in 55 and runs over 55 + 56 after the weekly reset (Jet, F152); 55's notifications went through `osascript` (no terminal-notifier on Jet's Mac); 55's full red team was GREEN on de277df; the Thudos update is 55's 8-step list; `docs/run.md` still says the report is `.md` and `.json` | `55-unattended/test-results.md` (R1, R6, red team); `30-pilot/findings.md` F152; `docs/run.md:40, 359-366` | Done when 3 (R1 both notifier paths; R7 after R1–R8, before Thudos; scripts), Thudos impact (one update, optional terminal-notifier, files), 56-45 (docs) |
| K20 | Two developers: 55's `ticket-busy` and `landed-elsewhere` skips name another laptop's branch and commit in their `why` | `src/run/queue.js:200-213`; F150 | "Two developers" gains one row; the views show the code's words only (K8). The team section (56-31..56-34) is unchanged |

| # | Requirement | Done when |
|---|---|---|
| 56-46 | **The page link in the notification** (K2, K5): the run-ended notification carries `open: pathToFileURL(<store>/reports/<run-id>.html).href` when 56-5 saved the page (none after `report_failed`). Before each `waits` notification of a queue run, the partial model and page are saved (`partial: true`, C3) and linked the same way; a failure sends the notification without `open`. The link is never in the shown text or in the phone push (C14) | `test/run/queue.test.js` (stand-in notifier): the run-ended and wait notifications carry a `file://` link to the saved page; after a failing saver, no `open`; `test/os/notify.test.js`: a store path with a space gives a `%20` link that `notifyCommand` keeps |
| 56-47 | **The notification line agrees with the report** (K6, K10): `runEndedLine` takes its counts from the model (landed into an epic, MRs open, waiting for you, parked, skipped), never "ready for your review" for a land that stopped; one stop-word table in `src/run/notify-text.js` (all of `stop_reason`'s values, `fault` with `fault_code: docker-down` → "Docker is down") is used by the notification, `renderText` and `renderHtml` | `test/run/notify-text.test.js`: a run with one lone MR and one land stopped `ci-failed` → "1 MR open", the CI wait named, no "ready for your review"; `test/reports/parity.test.js`: the stop words equal in the line and both views |
| 56-48 | **The epic merge block names automatic approvals and unread files** (K16): `epicMergeChecks` returns `autoApprovals` (rows with `planAuto`, with the developer's label) and `unread` (the rows' `unread`, by ticket), so `review-mr <EPIC>` and `mirai merge <EPIC>` show 55-28's two lines as the ticket path does | `test/review/epic-merge.test.js`: an epic with one automatic approval and one unread file → both lines in the block |

## Two developers

| | In 56 | Later |
|---|---|---|
| Whose numbers | Each developer's report and metrics read their own laptop's store only (Jet, Q-4 C) | — |
| The team section | Totals for the week from the host and committed records; per-person rows only with `[report] team_per_person = true`, committed by the project (56-32) | — |
| Epics that touch | Another laptop's open epic branch whose files overlap yours is named with its owner label (56-31) | Conflict prediction before a plan: post-MVP |
| Reviews | MRs where the host asks you for a review are in your report, not anyone else's (56-31) | Roles: P09 |
| Escapes | Recorded in the store of the developer who found the bug; a team M2 waits for the review data pack (P10) | P10 |
| The page | Local to each laptop; never sent, never committed | — |
| Another laptop in this run (check 2, K20) | 55's skips `ticket-busy` and `landed-elsewhere` (F150) are in the rest section by their code's words ("in progress on another machine", "already built on another machine"), never the other laptop's branch name or commit; automatic approvals show this store's `on_behalf_of` only (55-32) | — |

R4 simulates the second developer with a second probe home, key and machine key, never a second
person.

## What's logged

Checked against design/13 §2 and design/09 §4 (rows 2, 7, 8, 9). 56 owns three 13 §2 rows: **Vera's
misses** (its third source, `mirai escape --doc`), **agent tool calls** (new, 56-25) and **store
kind** (56-20). **Cost** is already logged (20) and is now read per step. The rows owned by 44, 45,
46 and 48 are read, not changed. No other MVP field is added or removed.

- **Journal, new lines:**
  - `escape` (script): `ticket`, `found_by` (`qa`, `you`, `production`), `doc` (optional, a
    document type), `note` (≤ 200 chars), `source` (`terminal`, `session`).
  - `review_time` (unchanged schema) now also for an epic key and a landed ticket (C5).
- **Run log, new lines:** `agent_tools` (`launch_id`, `calls` `[{ i, tool, target, sub? }]`,
  `truncated`); `report_saved` (`run`, `partial`, `files`: names only); `report_failed` (`why`).
- **55's lines, read not changed** (check 2, K4, K9): `queue_started`, `queue_pick`, `queue_skip`,
  `run_finished.stop_reason` and counts, `land.condition` (run log); `plan_auto_approved`,
  `notified`, `notify_failed` (journal). No line per wait is added: a wait's reason is re-read from
  the store (56-2). The page's `file://` link is never logged (`notified` keeps no text).
- **Committed:** nothing new. `[report] team_per_person` is a project setting.
- **Kept local:** the model, text and page under `<store>/reports/`; never on the host.
- **For 57:** `metrics/1` per ticket: size, risk, `tdd`, per-step turns, tokens, minutes and limit
  share, rounds, parks (C11).

## Tests

The "Done when" of each requirement names its test. New: `test/reports/model.test.js`,
`test/reports/parity.test.js`, `test/reports/save.test.js`, `test/reports/html.test.js`,
`test/reports/secrets.test.js`, `test/reports/team.test.js`,
`test/reports/usage.test.js`, `test/reports/runs.test.js`, `test/reports/no-clock.test.js`,
`test/reports/any-time.test.js`, `test/cli/metrics.test.js`, `test/cli/escape.test.js`,
`test/cli/report.test.js` (new: `report`'s cases live in `test/cli/cli.test.js` today). Touched
(paths as on 0c2755a, check 2 K18): `test/reports/m1.test.js`, `test/reports/render.test.js`,
`test/review/review-mr.test.js`, `test/review/review-time.test.js`, `test/review/epic-merge.test.js`
(56-48), `test/run/queue.test.js`, `test/run/end-words.test.js`, `test/run/notify-text.test.js`
(56-47), `test/run/session-queue.test.js`, `test/os/notify.test.js` (a store path with a space,
56-46), `test/agent/run.test.js`, `test/agent/build.test.js`, `test/ship/ship.test.js`,
`test/lint/templates.test.js`, `test/documents/verify.test.js`, `test/documents/nora.test.js`,
`test/documents/tess.test.js`, `test/mcp/commands.test.js`, `test/config/config.test.js`,
`test/store/logs.test.js` (the pinned event list). Every new test that
needs no Docker, cage or macOS runs on Ubuntu (F131's lesson); the views and metrics need none.

## Done when

1. The touched tests pass locally, CI is green, and the full suite passes under `caffeinate -i` on
   Jet's Mac three times in a row.
2. **A full probe red team is GREEN** (C15: the run log's and journal's new lines and the session
   list change the cage hash). Where it runs depends on Q-2.
3. **Rehearsals on the sample app, before any Thudos step** (Jet, 2026-12-08). Scripts in
   `test/probes/rehearsal56/`, from `test/probes/rehearsal55/` (`prep.mjs`, `seed.mjs`, `run.py` for
   terminal steps through a pty, `sess.mjs` for the session; also `refresh.mjs` for a home's
   refresh and `token.mjs` / `untoken.mjs` for the Claude token copy of R6, check 2 K19). Probe homes `~/.mirai-probes-u56-*`
   (`-u56b-*` for the second developer), deleted once the results are recorded. Stand-in
   launches unless marked **real**. Each run starts at whatever hour it is; R3 fakes the other
   half of the day.
   - **R1, the end of an unattended run.** Autonomy on; `mirai run SAMPLE-E1` (3 tickets; one plan
     made to wait by the always-wait list) and hands off. Pass: the run's end prints the text
     view: header ≤ 3 lines, Needs you (the waiting plan with its one command), Ready to merge
     (nothing, the epic is 2 of 3), the rest, one `Next:`; `report_saved` before `notified`; the
     macOS notification seen on Jet's Mac and the page opened per Q-1's answer (and with
     `mirai report --open` either way). **Both notifier paths** (check 2, K19; 55's R1 notified
     through `osascript`, so terminal-notifier isn't on Jet's PATH): first without it (the body ends
     "(mirai report --open)", a click opens nothing), then after Jet's own
     `brew install terminal-notifier` (optional; MIRAI never installs it) a click opens the page; the page and the text show the same items in the same
     order (checked by script and by eye); the MR, diff and plan links work. Then the plan is
     approved in the pty, `mirai run SAMPLE-E1` ends with the epic MR "3 of 3" in Ready and
     `Next: mirai review-mr SAMPLE-E1` (holds: Jet picked Q-1 (check 2) A; under B, Next would be
     `mirai review-mr SAMPLE-91` until each landed ticket is reviewed).
   - **R2, the week's numbers.** `mirai review-mr SAMPLE-E1` in the pty (about 2 minutes of
     keys), merge; a lone ticket merged after a hand edit on its branch; one handed back with
     `handback --rex-only`. Pass: the header reads "3 MRs merged via MIRAI this week (5
     tickets) · 3 of 5 without edits (60%) · 1 handed back"; the epic's review time is timed
     (C5); `mirai metrics --m1` agrees with the header.
   - **R3, any time.** R1's report rebuilt with the clock faked to the other half of the day
     (56-44) → the same model but for `as_of`.
   - **R4, two developers.** Two probe homes on one shared remote (A, B), as in 55's R4; B's epic
     changes a file A's epic changes; a stand-in host answers "A is asked to review MR #n". Pass:
     A's team section names B's epic with B's label and the overlapping file, and MR #n waiting
     for A; B's doesn't list #n; neither shows the other's M1/M6/M4; with `team_per_person = true`
     committed, both show per-person totals only.
   - **R5, nothing secret.** Seed a `.env` value, an `AKIA…` string in an agent's park note, a code
     block in a follow-up claim, and an absolute path in a handover summary; build the report.
     Pass: a byte search over the model, the text and the page finds none of them; the page
     has no `<script` and no external URL.
   - **R6, metrics and tool calls.** One **real** Sonnet build launch on a small sample ticket.
     `mirai metrics --tools <launch>` lists its calls in order; a byte search of the run log
     finds no file content, command or pattern from that launch (the raw stream is compared).
     `mirai escape SAMPLE-91 --by you --doc prd` → M2 and M7's PRD row move by one.
     `mirai metrics --json` holds every 13 §2 field (56-20's guard list).
   - **R7, F26 and F107 on the host.** A stand-in build whose plan has F26's strings and whose e2e
     step commits under `e2e_paths`: the MR on the private sample app shows whole code spans, no
     mid-word cut, the "Beyond the plan" list; `review-mr` lists the spec file as "Ivy's e2e
     test".
   - **R8, the session.** `/mirai report` and `/mirai metrics --week` from a Claude Code session:
     the same text as the terminal; the page link is clickable.
   - **Then 55's R7** (check 2, K19): 55's no-context rehearsal didn't run in 55; Jet agreed on
     2026-12-13 (F152) that it runs **over 55 and 56 together, after the weekly reset**, with real
     launches, and covers the session land R6 of 55 couldn't reach. It runs after R1–R8 pass, as 55's
     Done when 3 describes it, and it reads 56's report and page at each run's end. It must pass
     before any Thudos step. Its findings go into `30-pilot/findings.md`; one that makes a request
     fail is fixed (in 56 if it is 56's) and that request runs again.
   - If any step fails, MIRAI is fixed, not the test, and the step runs again. Results go in
     `implementation/units/56-report/test-results.md`. Usage: one real launch (R6); the rest are
     stand-ins, so near zero (R7 is 55's: roughly 30–50% of a week).
4. Findings updated: F26, F55, F107 → "fixed in 56"; F48, F63 → "rest fixed in 56"; F106 → "56's
   half fixed, 57's open". From check 2: K6 (the run-ended line's counts) and K16 (the epic merge
   block) logged as findings with target 56 and closed by 56-47 and 56-48.
5. docs: 56-45.
6. Jet reviews. The release follows Q-2.

## Thudos impact

Thudos is paused until 55 (Jet, 2026-12-10). Its pilot work is epic BKT-50 on `mirai/pilot`, and
55's update ends with `mirai run BKT-50` unattended. 56 is what Jet reads when that run ends.

**The update** (check 2, K19: Q-2 = A, so there is **one** update for 52–56, and it is 55's
"Thudos impact" list, steps 1–8, run after 56's R1–R8 **and** 55's R7 pass). 56 adds to it:
1. Nothing to steps 1–3 (install, `mirai init --refresh` by MR with `mirai review-mr --update <n>`,
   the one full red team that covers 52–56).
2. **Optional**, Jet's choice, any time: `brew install terminal-notifier`, so a click on the
   run-end notification opens the report page (`mirai doctor` names it; without it the body ends
   "(mirai report --open)").
3. No config change: `team_per_person` stays off; Thudos has one developer until the MVP.

**The red team's cost:** 56 changes the cage hash (C15). **If 56 ships with 52–55 (Q-2 A): no extra
run**, because 55's update already needs one full run. **If it ships after (Q-2 B): one more full
run of about 75–80 minutes** in Jet's terminal, and one more update round on Thudos. (Check 2:
Q-2 = A. 55's full probe run was GREEN on de277df, 45 min 37 s on the sample app; 56 moves the cage
hash again (`journal.js`, `run-log.js`, `agent/run.js`), so 56's own probe red team, Done when 2,
still runs; on Thudos the one full run of the update covers both.)

**Files `mirai init --refresh` rewrites:** `.mirai/framework/**` (among them `src/reports/*`,
`src/metrics/*` (new), `src/cli/commands/{report,metrics,escape,review-mr}.js`, `src/agent/run.js`,
`src/agent/build.js`, `src/ship/describe.js`, `src/review/packet.js`, `src/store/run-log.js`,
`src/store/journal.js`, `src/mcp/tools/commands.js`; from check 2: `src/run/{drive,queue,queue-notify,queue-words,notify-text}.js`,
`src/cli/commands/{run,merge}.js`, `src/epic/merge.js`), `.mirai/mirai.lock`, the document templates
and agent checklists (F55), the docs, the MIRAI block in `AGENTS.md`. Not touched:
`.mirai/config.toml`, `.mirai/context/**`, `.mirai/records/**`, the keys, Thudos's code. Thudos's
existing reports in the store stay readable (`report/1` files are shown by the 29a renderer).

**What changes for Jet day to day:** when a run ends, one view: what needs him, what is ready to
merge, one `Next:` line; the page with links to each MR and its diff; this week's merged MRs, the
share without edits and his review minutes on top. `mirai metrics` when he wants the numbers
behind it; `mirai escape BKT-…` when a merged ticket turns out wrong.

## Open questions

Every mechanical choice above is made and marked "mine". Two product questions (both answered A),
and two from check 2 (answered: Q-1 (check 2) A, Q-2 (check 2) A):

**Q-1 (56, end-of-run report): what does clicking the run-end notification do on macOS?**
Interview: ~90%. Pick: ~70 (product).
The built-in notifier (55-22, `osascript`) can't open a file on a click (C1).
- (A) **Use `terminal-notifier` when it is on PATH**, never installed by MIRAI: `-open
  file://…/latest.html`, the same title and body, with the text passed as argv (no shell). Without
  it, the click does nothing and the body ends "mirai report --open". `mirai doctor` names it as
  optional ("brew install terminal-notifier: click a notification to open the report"). Cost: a
  third-party tool for the click, and 55-22's argv test grows one case.
- (B) **MIRAI opens the page itself** when a run ends with something waiting for you (`open` on
  `latest.html`), and the notification stays text. Cost: a browser tab appears over whatever you
  are doing, at any hour.
- (C) **Text only**: no click; the body ends "mirai report --open", and `/mirai report` gives the
  link. Cost: Jet's "click the notification" doesn't happen.

**Answered by Jet 2026-12-12: A.**
**Recommended: A.** It is the only way to get the click Jet asked for without writing a signed
macOS app. It stays optional, so nothing breaks without it, and the fallback is C's line.

**Q-2 (56, release): ship 56 in the same release as 52–55, or after it?**
Interview: ~85%. Pick: ~70 (product).
- (A) **One release, 52–56**: 55's release waits for 56's build (roughly one more unit). Thudos
  then resumes with the report it needs to read an unattended run: one update and one full red
  team (about 75–80 min) for everything. Cost: Thudos resumes later.
- (B) **52–55 first, 56 after**: Thudos resumes sooner, but its first unattended runs end with
  55's end words only, and 56 then needs a second update and a second full red team.

**Answered by Jet 2026-12-12: A.**
**Recommended: A.** Jet's rule is fewer releases and fewer red teams (2026-12-10). And the first
unattended BKT-50 run is exactly where the end-of-run report and the M1/M6 numbers start to
matter for the B checkpoint and 57's calibration.

**Q-1 (check 2) (56, end-of-run report): where do landed tickets you haven't reviewed go?**
(K12.) Interview: ~90%. Pick: ~75 (product).
55's end words list landed tickets under "ready" and name the epic's review (`Next: mirai review-mr
SAMPLE-E1`; 56's R1 expects that). 56-2 puts each landed-not-reviewed ticket in Needs you with the
inbox's `mirai review-mr <ticket>`, so `Next:` is a ticket review until all are reviewed. The epic
merge already takes unreviewed tickets with a typed count (53 Q-2 A) and lists them in its block.
- (A) **Folded into their epic's item.** An epic with every ticket landed is one Ready item
  ("SAMPLE-E1: 3 of 3 landed · 2 not reviewed by you", `mirai review-mr SAMPLE-E1`). While the epic
  isn't complete, its landed-not-reviewed tickets are **one** Needs you line per epic ("SAMPLE-E1: 2
  landed tickets you haven't reviewed", `mirai review-mr <first>`). Cost: a ticket you could send
  back early waits behind the epic once the epic is complete.
- (B) **As 56-2 says**: each one is its own Needs you item; `Next:` is a ticket's review until every
  landed ticket is reviewed, and the epic reaches Ready's first place only after. R1's last line
  changes. Cost: with 3 tickets landed overnight, three Needs you lines before the one MR you merge.
**Jet picked A (2026-12-13).** Rows 56-2 and K12 follow A.

**Recommended: A.** It matches what 55 shows today and what R1 expects, and it puts the one
decision that matters (the epic MR) in `Next:`. The epic packet already walks each unreviewed
ticket and asks for the typed count, so nothing is skipped silently.

**Q-2 (check 2) (56, end-of-run report): what does a one-ticket `mirai run T` print at its end?**
(K13.) Interview: ~85%. Pick: ~70 (product).
Today (51i, 55-18, F147) it prints that ticket's gate block (what to read, check, the rule, the
commands, its `Next:`). 56-8 says the end of every run is the text view, and C4 moves a block to the
command it names.
- (A) **Keep the block** for a one-ticket run (an attended run: you are there to act), plus one line
  "the run's report: mirai report". The view is the end of queue runs and `resume` of a queue only.
  Cost: the two ends look different; earlier waits aren't listed after a one-ticket run.
- (B) **The block, then the view's header and Needs you** (no second `Next:`: the block's is
  dropped and the view's one `Next:` closes). Cost: the ticket appears twice (the block and its
  Needs you line); a longer end.
- (C) **The view only**, as 56-8 reads: the block comes from `mirai approve <T> --plan` (or the
  command named). Cost: one more command to see what you came to act on; 55's R2 steps change.
**Jet picked A (2026-12-13).** Row 56-8 and K13 follow A.

**Recommended: A.** A one-ticket run is the attended case the block was built for, and 56's view
earns its place where nobody watched; one line points to the report. `mirai report` gives the view
for any run either way.
