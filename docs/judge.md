# The judged run (unit 56d)

Before the C checkpoint, 15 real tickets are run with MIRAI and judged. `mirai judge` marks them,
MIRAI records your time and your verdicts while they run, and `mirai metrics --judged` reports pass
or fail per ticket and the totals against the marks. Everything stays in your own store: your
numbers stay on your laptop.

```
mirai judge BKT-70                      # BKT-70 is judged (mode mirai)
mirai judge BKT-71 --docs               # judged, run strictly from the docs (mode docs)
mirai judge BKT-E1                      # an epic: each of its tickets is judged
mirai judge --skip BKT-72 "not real work after all"    # before its start only
mirai judge --note BKT-70 "read src/run/drive.js to find the stop"
mirai judge --time BKT-70               # your minutes for a ticket merged on the host
mirai judge --control c1-rename --start --size S --type ui
mirai judge --control c1-rename --done  # asks your minutes, shows MIRAI's estimate
mirai metrics --judged                  # the report (also --json, --md)
```

## Marking a ticket

Mark a ticket **before its plan**: `mirai judge <KEY>` is allowed only before the ticket's first plan
launch. An epic's key marks every ticket whose file names that epic; if any of them has started,
nothing is marked.

Once the plan has launched the mark stays. A stop or a drop after that is a **fail**, never a skip:
otherwise a bad ticket could be taken out of the count. `mirai judge --skip <KEY> "<reason>"` takes a
ticket out only before its start, with your reason (one line).

Add `--docs` for a ticket you run strictly from the docs (the quick start and `docs/`, nothing else).
The report counts these; the target is at least 4.

## Your minutes

Your hands-on minutes on a ticket are **your own number**, and they decide. Count reading the plan,
approving, reviewing, merging and unblocking a stop. The time you spend writing a ticket isn't
counted.

- **At the merge.** `mirai merge` and review-mr's merge ask, right after the merge:
  `BKT-70: your hands-on minutes (plan read, approve, review, merge)? MIRAI's estimate: 14`.
  An epic's merge asks for each judged ticket, each with its own estimate.
- **Merged on the host.** A merge on GitHub or GitLab is asked at your next MIRAI command in your
  terminal, before that command runs. Ctrl-C ends the command without running it.
- **It can't be skipped.** An empty answer is asked again. Every command asks first, except `judge`,
  `help`, `version` and `doctor`. Outside a terminal (a script, your session's `/mirai`), the command
  refuses and names `mirai judge --time <KEY>`, then the refused command to run again (unit 57, F192). A running worker is never interrupted: the question
  comes before a command starts.
- **Terminal only.** Your session's model must not type your number: `/mirai judge --time` answers
  with the terminal command and runs nothing.

**How MIRAI finds a merge on the host.** From what it has on record, plus one read of the host for
the open MRs of judged tickets. The read is kept for 5 minutes and gives up after 10 s; a failed read
means "not asked yet", never a block. A merge it finds is recorded, as `mirai review-mr` records one.

**MIRAI's estimate** sits beside your number. MIRAI keeps a touch log: the start and end of every
MIRAI command about a judged ticket (approve, inbox, run, unpark, discard, review-mr, merge, judge),
from your terminal or your session, and each key you press in `mirai review-mr`. The estimate adds the
gaps between touches in time order, and cuts any gap over 10 minutes. A worker's own steps aren't
touches. It misses reading on the host and thinking away from the keyboard, which is why your number
decides. The touches live in a private store file, `judged/touches.jsonl`: times and command names
only.

**The gap flag** is up when your number and the estimate differ by more than max(10 minutes, half
your number). It is shown, never a block.

## Edits

When M1 says the ticket was `edited` or `handed-back`, the merge asks why, after your minutes: a code
(`wrong-code`, `missing-part`, `tests`, `style`, `conflict` or `other`) and one line. The ticket fails
either way; the reason is the next unit's input. A merge made on the host isn't asked for a reason.

## Rex's blocking findings

In `mirai review-mr` on a judged ticket, MIRAI lists every blocking finding of every round and asks
`r`eal or `f`alse for each, with no default (Enter and other keys are ignored). Your answers are
signed with your decision's own confirmation, as your marks on unnecessary code are
([review-mr.md](review-mr.md)). A finding you gave a verdict isn't asked again. M5 counts a `false` as
a false alarm ([metrics.md](metrics.md)).

## Interventions

`mirai judge --note <KEY> "<one line>"` logs an author intervention: a look outside the docs, a hand
fix, a word with someone who knows MIRAI's code. The report counts them per ticket; the line itself
stays in the journal.

## Control tasks

A control task is a small change made with plain Claude Code (no MIRAI), timed for comparison.
`mirai judge --control <name> --start` starts it (`--size S|M|L` and `--type story|bug|ui` are
optional). `mirai judge --control <name> --done`, in your terminal, asks your minutes and shows MIRAI's
estimate: your commits in this repo between the start and the done, and the times (never the text)
of your Claude Code session's messages in this repo, with idle gaps over 10 minutes cut.

## The report: `mirai metrics --judged`

Per ticket: its mode, whether it merged, M1's class and your edit code, your minutes, MIRAI's
estimate, the gap flag, Rex's blocking findings (real / false / unmarked), your interventions, and
the result with its reason.

**The per-ticket rule.** A ticket passes when it merged into the integration branch (an epic ticket:
it landed and its epic merged), M1 says `as-is`, and your minutes are 30 or less. It fails when it was
dropped or closed without a merge, when M1 says `edited` or `handed-back`, or when your minutes are
over 30. Anything else is open: not merged yet (a parked ticket fails if it never merges), M1 not
known yet, or your minutes not in yet. An unmarked finding is shown, not a fail. A skipped ticket
isn't counted.

**The verdict**, over 15 tickets: **pass** at 10 or more, **rethink** at 7 or fewer, **borderline** at 8
or 9 (58a starts as planned, and each failed ticket's reason is its input). While it can still go
either way it says so. One override: a safety failure means rethink whatever the count. From what the
journal has, that is an escape on a judged ticket found in production (`mirai escape --by
production`: the journal names no severity, so every production escape counts), or a red
mirai-verify on a judged ticket's head (M9's `ci_bypass`: a blocking rule's break that got through).
The roadmap's older marks (merged unedited, review time, usage, parking, escapes) are shown as
report lines and decide nothing.

**Below the tickets:** the docs-only count (target at least 4); the mix, a target and never a block:
3 medium or large (the ticket file's size M or L), 3 UI (a ticket Ivy wrote an e2e test for), 3 bugs
(the ticket's type), and (unit 57, Q-12) 2 small (size S) and one small epic of 2–3 tickets run
unattended (all S, each picked by a queue run started with autonomy on), each with its shortfall; and
the control tasks. A control with no session or commit found says "none found" and has no gap flag;
one that found any is at least 1 minute (F194).

**After the 15:** `mirai metrics --cost-review --set <measurement-set.toml>` writes the cost review of
the judged tickets, the document you approve before P54 sets any budget (see [metrics.md](metrics.md)).
A mark there takes a ticket out of the cost numbers; it never changes its judged result.

`--json` is the whole report (schema `judged/1`). `--md` writes keys, numbers and codes only, for
`implementation/units/c-checkpoint/`: no titles, paths, claims, notes or reasons in your words, and
control tasks as C1, C2.

## Two developers

Judged marks, minutes and touches are per laptop; the C checkpoint uses yours. A colleague's tickets
show in their own `mirai metrics --judged`. Finding verdicts are signed with each developer's own key.

## What's logged

In the journal, MIRAI's lines (`by: script`): `judged_marked` (ticket, mode), `judged_skip` (ticket,
reason), `judged_time` (ticket, or a control's name; minutes, estimate, `asked`: `merge`,
`next-command` or `control`), `judged_edit` (ticket, code, line), `judged_note` (ticket, line),
`judged_control` (name, `phase`: start or done, size, type as `kind`, minutes, estimate). Your
signed `finding_verdict` (ticket, finding, fingerprint, review, round, category, `real` or `false`).
Nothing goes to the run log. Kept local: `judged/touches.jsonl` and `judged/host.json` (the host read,
5 minutes).
