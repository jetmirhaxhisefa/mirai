# Metrics and escapes (unit 56)

`mirai metrics` prints MIRAI's metrics (design/00's M1–M9) and the raw fields behind them, per
ticket. `mirai escape` records a bug found after a ticket passed review and QA. Both read and write
only your own store: your numbers stay on your laptop.

## `mirai metrics`

```
mirai metrics                         # everything so far (the same as --all)
mirai metrics --week                  # this subscription week
mirai metrics --since 2026-12-01      # from that date until now
mirai metrics --json                  # the metrics/1 JSON, for scripts
mirai metrics --m1                    # M1 per ticket: merged as is, edited, handed back, closed
mirai metrics --qa                    # every QA run so far, per ticket type (M8's raw part)
mirai metrics --tools 20261210100000-0000000a   # one launch's tool calls, in order
mirai metrics --tools PMT-31          # every launch of a ticket, one block each
mirai metrics --judged                # unit 56d: the judged run, pass or fail per ticket (also --json, --md)
```

Also `/mirai metrics` in your Claude Code session: it only reads.

**The window.** `--week` is your subscription's weekly window: the usage ledger's latest weekly
reading says when the window resets, and the week is the 7 × 24 hours before that reset. Without a
reading it is the last 168 hours. It is never a calendar week, and no time of day changes it: a run
that ends at 14:00 and one that ends at 03:00 count the same. `--since` takes a date and counts from
its start, in your local time. A ticket counts in the window when its MR was merged in it (M1, M6),
or its launches ran in it (M3, M4), or any of its journal lines was written in it.

**The text.** One block per metric: its definition, then the counts it rests on, so a rate is never
shown without its numbers. Nothing is marked good or bad: the pass marks are set later (D-38, unit
57), and the JSON keeps an empty slot for them (`marks: null`).

`--m1` and `--qa` are the same views as `mirai report --m1` and `mirai report --qa` ([report.md](report.md)).

**`--judged`** (unit 56d) is the judged run of the C checkpoint: per judged ticket its mode, whether
it merged, M1's class and your edit code, your minutes beside MIRAI's estimate, the gap flag, Rex's
blocking findings (real / false / unmarked), your interventions, and pass, fail or open with the
reason; then the totals against the marks (pass at 10 of 15, rethink at 7 or fewer, borderline at 8
or 9), the docs-only count, the mix and the control tasks. It reads M1 with the host, as `--m1` does,
and takes no window. `--json` is schema `judged/1`; `--md` holds keys, numbers and codes only. The
rules, and how your minutes are asked: [judge.md](judge.md).

## The metrics

| Metric | Definition | What it counts, and from where |
|---|---|---|
| M1 | Human acceptance rate: how often output is approved without changes | Per ticket whose MR you merged into the integration branch: `as-is`, `edited`, `handed-back`, `closed`, `unknown` (named, left out of the rate). The rate is as-is of merged; `edited` and `handed-back` both count as not merged as is. An epic's tickets are judged by their land (`landed.code_hash`) and the epic branch up to the epic merge; the epic is one MR. A land into an epic branch is never a merge. |
| M2 | Escape rate: bugs found after a PASS | `escape` lines (`mirai escape`, below) per merged ticket, by who found them: QA, you, production. |
| M3 | Loop rate: average rounds and share of tickets parked | Per ticket with launches: rounds used (the loop counters) of the cap (`loop.rounds`), re-plans, the share parked at least once, and parks by reason. |
| M4 | Cost per finished ticket: spend per ticket, by size and risk | Per ticket: the sum of its launches' share of your weekly limit (measured), turns, tokens and minutes, also per step; by risk. A launch whose share is unknown makes the ticket "incomplete": counted and named, never read as 0. |
| M5 | Reviewer precision: share of blocking findings that were real | Rex's blocking findings (the run log's `finding` lines). A finding is judged when you marked it (or gave it a verdict), a park ruling ruled on it, it was fixed, or the high-risk check found it false; it was real unless you marked it `disagree`, a ruling said `reviewer-wrong`, or it was found false. Unit 56d: your verdict in `mirai review-mr` on a judged ticket (`finding_verdict`, signed) decides when there is one: `false` is a false alarm, `real` is real. The unmarked are counted apart ("1 of 5 unmarked"). |
| M6 | Human review time: minutes you spend per merged MR | Your active time in `mirai review-mr` (idle gaps cut), per merged MR; an epic MR is its own sessions plus its tickets'. An MR with no timed session is "not timed", left out of the average and counted. The MR's timeline (opened to merged) is shown beside it as an upper bound. |
| M7 | Verifier recall: documents Vera passed, and how many had a problem later | Per document type: the documents approved with Vera's result, and of them how many had a problem caught after her pass, from any of four sources: your rejection after her pass (`verifier_miss`), a `template_gap` of that type, a document at fault named in a park ruling, and `mirai escape --doc`. A document is counted once, whatever its sources. |
| M8 | Acceptance-criteria evidence coverage | The raw part is `mirai metrics --qa`; the computed share waits for the review data pack. |
| M9 | Gate bypasses | `ci_bypass` lines: a red mirai-verify on a MIRAI-scoped MR's head, by rule. |

**Template gaps** are listed by template and section, with counts; the messages are in `mirai log`.

**Documents** (your time in the document stages): per approved brief, PRD, technical note and
ticket set, the time from Vera's pass (the writer's last finished run before your approval) to your
approval, as an upper bound (else the approval screen's own time), the rounds (your rejections
before it) and the decision questions asked on it.

## The raw fields (`--json`)

`mirai metrics --json` is schema `metrics/1`: `window`, `tickets[]`, `metrics` (`m1` … `m9`),
`template_gaps`, `documents` and `marks: null`. Each ticket row carries every field design/13 §2
asks the MVP to log, and the sizes unit 57 reads:

| design/13 §2 row | Fields in each ticket row |
|---|---|
| Unnecessary code | `unnecessary`: per `kind`, the count and your agree, disagree and unmarked |
| Ticket decisions | `ticket_decisions`: per decision (drop, merge, split, change), the count; the one-line reasons stay in the journal |
| Park cause | `parks` (by reason), `dispute_causes`, `rulings` (by choice), `park_findings` (open findings: count, lines changed since round 1, a test could decide, by ruling, documents at fault by type) |
| Vera's misses | `escapes` (who found each, the document type at fault); per type in `metrics.m7` |
| Agent tool calls | `tool_calls`: per launch, its id and how many calls (the calls themselves: `--tools`) |
| Decision questions | `decision_questions`: per decision type and your answer type; per document in `documents` |
| Store kind | `store_kind`: `repo` or `local` (`docs.store`) |
| Cost | `steps` (per step: launches, turns, tokens, minutes, limit share, incomplete), `usage` (the ticket's sums), `rounds` (used, re-plans) |

And: `size` (files and lines changed, acceptance criteria, Code map rows), `risk`, `tdd` (`on` when
a red check confirmed the plan's red rows, else `off`), `ci_bypass`, `plan_auto_approved` (count,
whether the plan's approval now is the automatic one, the key ids it acted for), `review` (the
files Rex didn't read, `unread`, and those not given, `not_given`, as counts), `queue_skips` (per
code), `judgement` (a high-risk review's tier and model, with a note when the model is outside the
tier it ran on), `m1` (the ticket's class) and `review_time`. A part that can't be read is `null`,
never a guess.

No view holds file content, a command, a note or an agent's text: keys, counts, fixed words,
reason codes and relative paths only.

## `--tools`: each agent tool call

Every launch writes one run-log line, `agent_tools`, with its tool calls in the order they were
made: the tool and its target (a path in the project, a test level or check name, or nothing),
a subagent's calls marked. Never a command, a search pattern, file content, a URL or the agent's
text. The line is kept with the run log, not pruned with the raw streams.

```
mirai metrics --tools 20261210100000-0000000a
launch 20261210100000-0000000a (PMT-31): 5 calls
   1 Read app/Team.php
   2 Grep
   3 Bash
   4 Edit app/Team.php
   5 run_tests unit
```

A launch from before unit 56 has only the counts per tool, in `mirai report`.

## `mirai escape`

```
mirai escape PMT-31 --by you
mirai escape PMT-31 --by production --doc prd --note "totals rounded twice"
mirai escape --list
```

Records a bug found after the ticket passed: `--by qa`, `you` or `production`. `--doc` names the
document at fault by its type (`prd`, `tech-note`, `story`, …: the registry's document types); it
is the only link from a build-time problem back to a document, and it counts in M7. `--note` is one
line, at most 200 characters, stored plain (line breaks become spaces) in the journal only: no view
shows it (`mirai log` does).

A ticket that never passed review and QA (no merge, no land, no MR at a head with checked proofs)
is refused: a bug found while it is built is a finding, not an escape.

It is MIRAI's journal line `escape`, not a decision of yours, so it is no gate: `/mirai escape` in
your session records it too (`source: session`). From a pipe or an agent it is refused. `--list`
only reads.

Escapes are kept in the store of the developer who found the bug; a team M2 waits for the review
data pack.
