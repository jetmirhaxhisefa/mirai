---
unit: "56"
name: report
status: "Spec for review; not built, not merged. Who sees what (Q-1 C), one model with two views (Q-2 C), the week's numbers first (Q-3 B), own numbers only with a team-totals section (Q-4 C), the folded findings and the scope are Jet's decisions of 2026-12-11 (the unit's brief). Every other choice is mine and marked as such. Two product questions are open (Q-1, Q-2 below)."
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
| C1 | **55-22's macOS notifier can't open anything on a click.** `osascript -e 'display notification …'` shows a notification owned by Script Editor; a click opens Script Editor, never a file. Jet's Q-2 C says the page is "opened by clicking unit 55's notification". | **Open: Q-1** (what a click does). Whichever answer: `notify()` takes an optional `open` (a `file://` URL to the report page that MIRAI builds from the store path). It is never shown in the text, so 55-24's text rule holds. The body's last words are always "mirai report --open", so the page can be reached with no click at all. | **55, text only.** 55-22: "`notify({ title, body }, platform)`" → "`notify({ title, body, open }, platform)` (`open`: an optional `file://` URL of 56's report page, never part of the shown text; how a click uses it is 56's Q-1)". |
| C2 | **55-24 sends the run-end notification "when the run ends"**, but the page it should open is written at the end of the run too. | Order at a run's end (mine): `run_finished`, then 56's model and views are saved (56-5), then the notification goes out. If the report fails, `report_failed` is logged and the notification still goes, without `open`. | **55, text only.** 55-24, after "one notification when the run ends (any reason)": add "(sent after 56's report is saved; a report failure never holds it back)". |
| C3 | **55's wait notification fires mid-run**, and `runReportData` refuses a run that is still going (`src/reports/run-report.js:64`, `run-going`). | The model can be built for a running run (`partial: true`). A wait notification saves a partial page first ("the run is still going: as of …") and opens that. `mirai report` on a running run prints the partial view and doesn't refuse (mine) | No |
| C4 | **55-42's end words** are "one line per ticket … and each waiting item's block (55-25). The full morning report is 56's." Q-2 C orders things differently: needs-you, ready to merge, the rest, then one `Next:` line. 55's full blocks for several waits would bury the rest. | A queue run's end words **are** 56's text view of that run (56-8). Each waiting item gets one line with its reason and its one command; the block (55-25) is printed by the command it names (`mirai approve … --plan`, `review-mr`, …). 55's facts (stop reason, effective preset, per-ticket outcome) all stay in the view. | **55, text only.** 55-42's requirement becomes: "**End words** of a queue run are 56's text view of the run's report (needs you, ready to merge, the rest, one `Next:` line), carrying this run's facts: each ticket's outcome (landed, MR open, waits for you + why, parked + reason, skipped + why, not started), the stop reason and the effective preset. A waiting item shows one line and its command; the command prints its block (55-25)." 55's "Moved out" line "**Morning report and metrics** (56)" → "**End-of-run report and metrics** (56)"; C17's "row 56 (morning report)" → "row 56 (end-of-run report)". |
| C5 | **53's epic review times nothing.** `review-mr <EPIC>` uses no review clock (`src/cli/commands/review-mr.js:49-70`). The landed-ticket ok logs only `answered_after_s`, the time from opening the packet to answering (:99), not active time. So M6 for an epic MR, the MR a developer actually merges under 53, would always be "incomplete". | 56 runs unit 48's clock (`reviewClock`, `logReviewTime`) in both 53 paths. An epic MR's review time is its own `review_time` sessions (`item: <EPIC>`) plus its landed tickets' sessions (56-12). `answered_after_s` stays as the timeline upper bound. | **53 code, changed in 56** (53's spec unchanged) |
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
| `review-mr`'s "not in the plan's Code map" flag | **29d**, 48 | `src/review/packet.js:155` | **Changed** (F107, 56-37) |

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
| 56-2 | **Section order and contents** (Jet): **Needs you**: every inbox item (plans, QA, parks, a `needs-you` land, tickets landed but not reviewed, an epic sync to accept), plus this run's waits, ordered by the step they block (a plan before QA before a park), then age. **Ready to merge**: open MRs whose proofs pass at the head, and epic MRs with every ticket landed ("3 of 3"), each with its `mirai-verify` state (54-27's last `ci_checked`) and automatic plan approvals marked (55-21). **The rest**: this run's other tickets (landed into an epic, parked earlier and still parked, skipped and why, not started), the stop reason, usage, the judgement model, template gaps, the red team | Same file: an item in each place; a waiting plan from an earlier run is in Needs you; a landed-not-reviewed ticket is in Needs you, not Ready |
| 56-3 | **Exactly one `Next:` line** (Jet): the first Needs you item's command; else the first Ready item's `mirai review-mr <X>`; else `mirai run --plan --all` when tickets are ready; else "Next: nothing waits for you". Never two commands, never a wait without its reason | Same file: one case per branch; a grep over both rendered views finds exactly one `Next:` |
| 56-4 | **The header**: at most three lines (C17), the week's numbers then this run's one-line outcome ("run r-…: ended, nothing ready; 3 landed, 1 waits for you"). With no MR merged this week: "no MR merged via MIRAI this week yet" instead of the rates (never 0% from an empty set) | Same file: the line count; the empty week's words |
| 56-5 | **Saved when a run ends** (C2): `<store>/reports/<run-id>.json` (the model), `.txt` (the text view), `.html` (the page), each written atomically, `0600` in the private reports folder; `latest.html` is replaced by the newest page. A failure logs `report_failed` (`why`, ≤ 200 chars) and never changes the run's outcome. Written after `run_finished` and before 55's notification | `test/reports/save.test.js`: the files and their modes; a failing renderer → `report_failed`, the run's state unchanged; `test/run/queue.test.js`: the order `run_finished`, `report_saved`, `notified` |
| 56-6 | **Both views from one model; they never disagree** (Jet): `renderText(model)` and `renderHtml(model)` are pure and take only the model. A parity test renders both from one model and checks the same item ids, in the same order, in the same sections, with the same numbers and the same `Next:` line. Neither renderer reads the store | `test/reports/parity.test.js`: 5 seeded models (empty week, partial run, epic, two developers, every section full) → equal sequences; a grep guard: `src/reports/views/*.js` imports nothing from `src/store/` |
| 56-7 | **`mirai report [<run-id>] [--json] [--open]`**: the text view of the last run (or the named one), rebuilt now (C12); `--json` prints the model; `--open` rewrites the page and opens it with the system's opener (`src/os`: macOS `open`; `xdg-open` on Ubuntu and `wslview` on WSL are built and unit-tested, live in 0b). On a running run: the partial view (C3). `report --m1` and `report --qa` stay as aliases of `metrics --m1` and `metrics --qa` (same function, same output) | `test/cli/report.test.js`: each form; `--open` calls the opener once with the page's path (stand-in); the aliases print byte-equal output |
| 56-8 | **The end of every run** prints the text view (C4): `mirai run` for one ticket, a queue run, `resume`. The view stops at the first screen when stdout is a terminal: the header, Needs you, Ready, then "the rest: mirai report" if it doesn't fit in 40 lines (mine) | `test/run/end-words.test.js` (55's file): a queue run's end is the text view; the fold |
| 56-9 | **`/mirai report`** in the session prints the same text view and the page's `file://` link (clickable, F84). `/mirai report --json`, `--m1`, `--qa` as today. `/mirai metrics …` and `/mirai escape …` are added to the session list (not gates). Opening a browser from the session is not offered (mine: the link is one click) | `test/mcp/commands.test.js`: the argv for each; the link line |

### 2. The week's numbers (Jet, Q-3 B)

| # | Requirement | Done when |
|---|---|---|
| 56-10 | **M1 and the value line** (PM2-4; C6, C7): **MRs merged via MIRAI this week** counts the MRs you merged into the integration branch through MIRAI (ticket, direct and epic MRs; `mr_merged` with `target: 'integration'`, an epic counted once) with the tickets in them. **M1** is per ticket: `as-is`, `edited`, `handed-back`, `closed`, `unknown` (named, left out of the rate). `handed-back` and `edited` count as not merged as is (mine: both needed a person's code). The line: "6 MRs merged via MIRAI this week (9 tickets) · 7 of 9 without edits (78%) · 1 handed back". A land is never a merge | `test/reports/m1.test.js`: an epic of 3 merged as is → 3 `as-is`, one MR; an accepted conflict touching ticket B's file → B `edited`, A and C `as-is`; a handed-back ticket → `handed-back`, not in the as-is count; a land with no epic merge → not counted |
| 56-11 | **M6, your review minutes per MR** (PM2-5, PM3-5): your active time from unit 48's clock (C5 adds the epic paths), summed per merged MR (an epic MR: its own sessions plus its tickets'). The MR timeline (opened → merged, and 53's `answered_after_s`) is shown beside it as an upper bound, labelled as such. An MR with no timed session is "incomplete", never 0, and is left out of the average with a count ("2 of 6 not timed") | `test/reports/review-time.test.js`: an epic MR with 2 epic sessions and 3 ticket sessions → their sum; an untimed MR → incomplete; the upper bound from the timeline |
| 56-12 | **M6 for 53's paths** (C5): `review-mr <EPIC>` and the landed-ticket ok/send-back run `reviewClock` and write `review_time` (`item` = the epic or ticket key) when the packet closes, as 48 does for a ticket MR | `test/cli/review-mr.test.js`: an epic packet answered `l` after 90 s of keys → one `review_time` line for the epic; a landed ticket's ok → one for the ticket |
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
| 56-20 | **The other raw fields** (13 §2, row 56): `unnecessary` findings per ticket and `kind` with your agree or disagree; dispute causes and rulings; ticket decisions with reasons (counts and reason codes; the one-line reasons stay in the journal); decision questions by type and answer type; the store kind per ticket (`store_kind`: `repo` or `local` from `docs.store`, an external tracker's name reserved for the connectors); M9 bypasses from `ci_bypass` (54-44); automatic plan approvals per ticket (55-16); the judgement model per PRD, design and high-risk review step with its family flag (C10); per step, turns, tokens, minutes, limit share (F106) | `test/cli/metrics.test.js`: **every field above is present in `--json` for the seeded run** (row 56's done line), a guard test lists them against design/13 §2's table |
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
| 56-36 | **F26, the MR description**: `oneLine` is replaced by a cut that keeps code spans whole, cuts at a word boundary, ends a cut sentence with "…" and a pointer ("full text: the plan, `mirai show <T>`"); "Why" is labelled "From the ticket as approved on <date>" so a stale ticket line reads as the ticket's; a **"Beyond the plan"** list: the files changed outside the Code map (the same function as `review-mr`'s flag, 56-37's exemption applied) and, when Kai's handover has them, its `beyond_plan` lines (a new optional handover field, "changes you made that the plan didn't list, one line each", ≤ 10 lines of ≤ 200 chars, plain) | `test/ship/describe.test.js`: F26's own strings (`` `(@storybook/addon-docs,` ``, "MemoryRouter, Toolt") → spans whole, no mid-word cut; a file outside the Code map → listed; `beyond_plan` → listed; `test/agent/build.test.js`: the schema takes `beyond_plan` |
| 56-37 | **F107, Ivy's e2e file**: in `review-mr` and the MR description, a file under `[testing] e2e_paths` on a ticket with an `e2e` row, committed by the ticket's e2e step, is listed as "Ivy's e2e test", not "not in the plan's Code map". The build checks which record names the e2e step's commits; failing that, any file under `e2e_paths` on a ticket with an `e2e` row (mine) | `test/review/packet.test.js`: BKT-57's shape (`frontend/e2e/holidays.spec.ts`) → "Ivy's e2e test"; the same file on a ticket with no `e2e` row → still flagged |
| 56-38 | **F106's 56 half**: 56-24 | 56-24's test |
| 56-39 | **F55, mock data**: when a feature replaces mocked or invented data, (1) Nora's interview asks "what mock data stays, and who removes it?" (the interview skill's question list); (2) Tess's ticket checklist adds "each mock this feature replaces: removed by which ticket, or kept and why"; (3) Vera's checklist for the PRD, technical note and tickets flags a missing answer as a finding; (4) a document that passed Vera without it and is caught later is a Vera miss with a `template_gap` for that template (56-19), which the report lists (56-22) | `test/registry/templates.test.js`: the three texts present; `test/agent/verify.test.js` (stand-in): a PRD replacing a mock with no answer → Vera's finding; the gap counted in `metrics` |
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
| 56-45 | `docs/report.md` (rewritten: the sections, the header, the page, `--open`, what is never shown, the team section, `team_per_person`), `docs/metrics.md` (new: each metric's definition and data, the raw fields, `--tools`, `escape`), `docs/config.md` (`[report] team_per_person`), `docs/review-mr.md` (Ivy's e2e file, the epic review time); design: "morning report" → "end-of-run report" in roadmap row 56, design/01, D-58 and design/14 §3; roadmap row 56's done line names `report/2` and `metrics/1` | The docs test that every command has its reference passes with `metrics` and `escape` |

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

## Two developers

| | In 56 | Later |
|---|---|---|
| Whose numbers | Each developer's report and metrics read their own laptop's store only (Jet, Q-4 C) | — |
| The team section | Totals for the week from the host and committed records; per-person rows only with `[report] team_per_person = true`, committed by the project (56-32) | — |
| Epics that touch | Another laptop's open epic branch whose files overlap yours is named with its owner label (56-31) | Conflict prediction before a plan: post-MVP |
| Reviews | MRs where the host asks you for a review are in your report, not anyone else's (56-31) | Roles: P09 |
| Escapes | Recorded in the store of the developer who found the bug; a team M2 waits for the review data pack (P10) | P10 |
| The page | Local to each laptop; never sent, never committed | — |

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
- **Committed:** nothing new. `[report] team_per_person` is a project setting.
- **Kept local:** the model, text and page under `<store>/reports/`; never on the host.
- **For 57:** `metrics/1` per ticket: size, risk, `tdd`, per-step turns, tokens, minutes and limit
  share, rounds, parks (C11).

## Tests

The "Done when" of each requirement names its test. New: `test/reports/model.test.js`,
`test/reports/parity.test.js`, `test/reports/save.test.js`, `test/reports/html.test.js`,
`test/reports/secrets.test.js`, `test/reports/team.test.js`, `test/reports/review-time.test.js`,
`test/reports/usage.test.js`, `test/reports/runs.test.js`, `test/reports/no-clock.test.js`,
`test/reports/any-time.test.js`, `test/cli/metrics.test.js`, `test/cli/escape.test.js`. Touched:
`test/cli/report.test.js`, `test/reports/m1.test.js`, `test/cli/review-mr.test.js`,
`test/run/queue.test.js`, `test/run/end-words.test.js`, `test/agent/run.test.js`,
`test/agent/build.test.js`, `test/ship/describe.test.js`, `test/review/packet.test.js`,
`test/registry/templates.test.js`, `test/agent/verify.test.js`, `test/mcp/commands.test.js`,
`test/config/load.test.js`, `test/store/logs.test.js` (the pinned event list). Every new test that
needs no Docker, cage or macOS runs on Ubuntu (F131's lesson); the views and metrics need none.

## Done when

1. The touched tests pass locally, CI is green, and the full suite passes under `caffeinate -i` on
   Jet's Mac three times in a row.
2. **A full probe red team is GREEN** (C15: the run log's and journal's new lines and the session
   list change the cage hash). Where it runs depends on Q-2.
3. **Rehearsals on the sample app, before any Thudos step** (Jet, 2026-12-08). Scripts in
   `test/probes/rehearsal56/`, from `test/probes/rehearsal55/` (`prep.mjs`, `seed.mjs`, `run.py` for
   terminal steps through a pty, `sess.mjs` for the session). Probe homes `~/.mirai-probes-u56-*`
   (`-u56b-*` for the second developer), deleted once the results are recorded. Stand-in
   launches unless marked **real**. Each run starts at whatever hour it is; R3 fakes the other
   half of the day.
   - **R1, the end of an unattended run.** Autonomy on; `mirai run SAMPLE-E1` (3 tickets; one plan
     made to wait by the always-wait list) and hands off. Pass: the run's end prints the text
     view: header ≤ 3 lines, Needs you (the waiting plan with its one command), Ready to merge
     (nothing, the epic is 2 of 3), the rest, one `Next:`; `report_saved` before `notified`; the
     macOS notification seen on Jet's Mac and the page opened per Q-1's answer (and with
     `mirai report --open` either way); the page and the text show the same items in the same
     order (checked by script and by eye); the MR, diff and plan links work. Then the plan is
     approved in the pty, `mirai run SAMPLE-E1` ends with the epic MR "3 of 3" in Ready and
     `Next: mirai review-mr SAMPLE-E1`.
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
   - If any step fails, MIRAI is fixed, not the test, and the step runs again. Results go in
     `implementation/units/56-report/test-results.md`. Usage: one real launch (R6); the rest are
     stand-ins, so near zero.
4. Findings updated: F26, F55, F107 → "fixed in 56"; F48, F63 → "rest fixed in 56"; F106 → "56's
   half fixed, 57's open".
5. docs: 56-45.
6. Jet reviews. The release follows Q-2.

## Thudos impact

Thudos is paused until 55 (Jet, 2026-12-10). Its pilot work is epic BKT-50 on `mirai/pilot`, and
55's update ends with `mirai run BKT-50` unattended. 56 is what Jet reads when that run ends.

**The update** (after R1–R8 pass), in this order:
1. `npm install -g` the release, close and reopen the terminal, `mirai --version`.
2. `mirai init --refresh` on `mirai/pilot` (by MR, 54-13; Jet's typed key).
3. **One full `mirai redteam run --kept`, about 75–80 minutes**, in Jet's terminal, unless Q-2 = A
   (then it is the same run as 55's step 3, with no extra cost).
4. Nothing else: no config change is needed (`team_per_person` stays off; Thudos has one
   developer until the MVP).

**The red team's cost:** 56 changes the cage hash (C15). **If 56 ships with 52–55 (Q-2 A): no extra
run**, because 55's update already needs one full run. **If it ships after (Q-2 B): one more full
run of about 75–80 minutes** in Jet's terminal, and one more update round on Thudos.

**Files `mirai init --refresh` rewrites:** `.mirai/framework/**` (among them `src/reports/*`,
`src/metrics/*` (new), `src/cli/commands/{report,metrics,escape,review-mr}.js`, `src/agent/run.js`,
`src/agent/build.js`, `src/ship/describe.js`, `src/review/packet.js`, `src/store/run-log.js`,
`src/store/journal.js`, `src/mcp/tools/commands.js`), `.mirai/mirai.lock`, the document templates
and agent checklists (F55), the docs, the MIRAI block in `AGENTS.md`. Not touched:
`.mirai/config.toml`, `.mirai/context/**`, `.mirai/records/**`, the keys, Thudos's code. Thudos's
existing reports in the store stay readable (`report/1` files are shown by the 29a renderer).

**What changes for Jet day to day:** when a run ends, one view: what needs him, what is ready to
merge, one `Next:` line; the page with links to each MR and its diff; this week's merged MRs, the
share without edits and his review minutes on top. `mirai metrics` when he wants the numbers
behind it; `mirai escape BKT-…` when a merged ticket turns out wrong.

## Open questions

Every mechanical choice above is made and marked "mine". Two product questions:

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
