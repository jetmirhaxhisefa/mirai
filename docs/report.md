# The end-of-run report (unit 56), M1 and feedback

When a run ends, MIRAI tells you in one place what needs you, what's ready to merge, and what
happened. It's one report built from your store (no model call), shown two ways: as text in your
terminal or session, and as a page in your browser. Both come from the same data (schema
`report/2`) and list the same items in the same order.

## `mirai report`

```
mirai report                          # the last run's report, rebuilt now
mirai report r-20261114-124456-5474   # an earlier run's, by its id (mirai status names the last one)
mirai report --json                   # the data (report/2), for scripts
mirai report --open                   # writes the page again and opens it in your browser
mirai report --m1                     # the same as mirai metrics --m1 (metrics.md)
mirai report --qa                     # the same as mirai metrics --qa
```

Also `/mirai report` in your session: the same text as the terminal, and the page's link; an
earlier run's report is `/mirai report r-20261114-124456-5474` there too (unit 58h).

- **Rebuilt now.** The report is built again each time you ask, from what the store says now: a
  plan you approved after the run has left Needs you. The header ends "(as of 14:02, 11 Dec)". The
  files saved at the run's end stay as they were then: `reports/<run-id>.json` (the data), `.txt`
  (the text) and `.html` (the page), plus `reports/latest.html`, the newest page. `mirai report`
  writes the page and `latest.html` again; the `.json` and `.txt` stay as saved.
- **While a run is running**, the report shows what has happened so far and says so. Each
  notification during a queue run (a ticket that waits for you) saves this partial report first,
  and links it.
- **At any hour.** Nothing in the report depends on the time of day. "This week" is your Claude
  usage week (from its reset time), else the last 7 days.
- A run saved before unit 56 shows its old report (unit 29a's view).

## What a run's end prints

A queue run (`mirai run --all`, `mirai run E`, `mirai run T1 T2`) and its `mirai resume` end with
the report's text view. In a terminal you see the first screen (at most 40 lines: the header, Needs
you, Ready to merge, "the rest: mirai report", Next); piped, all of it. The last line is the page's
link (`the page: file:///…`).

A one-ticket run (`mirai run T`) keeps its own end (the step's block), then one line: "the run's
report: mirai report".

```
2 MRs merged via MIRAI this week (4 tickets) · 2 of 3 without edits (67%) · 1 handed back
usage: 41% of the week
run r-20261211-140200-4f2a: ended: nothing ready; 2 landed, 1 waiting (as of 14:02, 11 Dec)

Needs you
  PMT-31 waits for your plan approval · The task list sorts open tasks first
    mirai approve PMT-31 --plan

Ready to merge
  nothing ready to merge

The rest
  PMT-32: landed in epic/PMT-E1 · The task list caps titles at 120 characters
  run ended: nothing ready
  preset autonomous
  red team: green (Claude Code 2.1.341)

Next: mirai approve PMT-31 --plan
the page: file:///Users/you/Library/Application%20Support/mirai/…/reports/r-20261211-140200-4f2a.html
```

**The stop record (unit 58i).** The header's stop words come from the run's stop record, the same
one the run end and the notification use: the reason, its scope (`(run-wide)` or `(unknown)` after
the words; a ticket's stop says nothing more) and the next step. A run that paused for you ends
`paused, waits for you` with `mirai resume`; a run that waited past `run.idle_hours` ends `waiting
for you` with `mirai inbox, then mirai resume`.

## The sections

**The header** (at most 3 lines):

- the value line: MRs merged via MIRAI this week (and their tickets), how many without edits (M1),
  how many handed back; with nothing merged yet, "no MR merged via MIRAI this week yet";
- your usage this week;
- the run: its id, how it ended, and its counts (landed, MRs open, waiting, parked, skipped). A run
  stopped because a step was refused says why here, in the refusal's own words (unit 58h).

**Needs you**: everything that waits for you, by the step it blocks (a plan before QA before a land
before a park), then age, each with its one command:

| What waits | Its command |
|---|---|
| a plan | `mirai approve <T> --plan` |
| QA | `mirai approve <T> --qa` |
| a land stopped on the merge method | `mirai run <T>` (after the host setting) |
| landed tickets you haven't reviewed, in an epic not yet complete | `mirai review-mr <first ticket>` (one line per epic) |
| a park or any other wait | `mirai show <T>` |

A wait that began before this run is marked "(from before this run)". A plan that still waits under
the autonomous preset says why (the always-wait list).

**Ready to merge**: open MRs whose proofs pass, and epic MRs with every ticket landed
("3 of 3 landed"). An epic's landed tickets you haven't reviewed are part of its line ("· 2 not
reviewed by you"): `mirai review-mr <E>` reviews them with the epic. Each item shows its
`mirai-verify` state, the plans approved automatically, and the changed files Rex didn't read (a
count and up to 5 paths).

**The rest**: this run's other tickets (landed, parked, skipped and why, not started), how the run
ended and at which step, the preset, the costliest steps, usage, the judgement model, this run's
template gaps, the red team, the merge gate, and notes. A refused stop says why, the rule that
refused it (its code), and what to do:

```
run stopped: a step was refused: review of BKT-61: … (the rule: inputs-over-budget)
  what to do: mirai show BKT-61
```

**Next**: exactly one line. After a refused step, that stop's own way forward comes first, before
documents and earlier waits in Needs you (only a gate this run reached comes before it; unit 58h).
Otherwise the first Needs you command; else the command for how the run stopped
(`mirai redteam run --kept` for a stale red team; `mirai resume` after a breaker, a usage stop or
Ctrl-C; "start Docker, then mirai resume"); else the first Ready item's `mirai review-mr`; else
`mirai run --plan --all` when tickets are ready; else "nothing waits for you".

## The page

`reports/<run-id>.html` is a static page you can read without the terminal. It has no scripts,
loads nothing from the network and sends no referrer. Its only links are each MR and its diff on
your git host (https) and the ticket's plan in your store (a `file://` link). An MR on another host
is shown, not linked.

The run-ended notification links the page. On macOS through `osascript` a click does nothing, so
the line ends "(mirai report --open)". With `terminal-notifier` installed, a click opens the page
([notify.md](notify.md)).

## What is never shown

The report is built from fixed words, ticket keys, titles, counts and paths in the repo. It never
shows what an agent or a tool wrote: no agent summaries, park notes, follow-up text, commands, file
contents, `.env` values, keys or absolute paths outside the repo. A wait or a skip is shown by its
code's fixed words, never by the free text that came with it. A note that fails these checks is
left out.

## The team section

The rest of the report covers your laptop's own runs. The team section adds what you need to know
about your colleagues, read from the git host and the records committed on the integration branch.
It only reads: nothing is written to the host.

- **Epics that touch yours**: another developer's open epic (signed by their laptop's key) whose
  changed files overlap your open epics or in-flight tickets, with their owner label (from
  `mirai key publish`) and the files.
- **MRs waiting for your review**: open MRs in which the host asks you for a review.
- **Team totals this week**: MRs merged via MIRAI, tickets landed and merged, epics merged.

Each host read has a 10-second limit. If the host can't be read, the section says "team: the host
can't be read (why)", and the rest of the report is unchanged. The section never says who may
approve what.

**`team_per_person`**: by default the section shows team totals only. With
`[report] team_per_person = true` committed in the project's `.mirai/config.toml`, it adds one row
per developer (MRs merged, tickets landed). It never shows review time, usage or any other personal
number: those stay in each laptop's store. It's a project setting; set in your personal file, it is
a config error ([config.md](config.md)).

## M1, the acceptance rate

M1 is how many of MIRAI's MRs you merged as they were (D-38's value mark: at least 60%). MIRAI compares the **code**, not the commits:

| Class | When |
|---|---|
| merged as is | the MR's final head has the same code hash as MIRAI's last push |
| edited | the code hash differs: someone changed code after MIRAI's last push |
| handed back | you took the ticket back (`mirai handback`) before the merge (unit 56) |
| closed | closed without merge |
| unknown | the MR's head or merge commit can't be read; named, with why, and left out of the rate |

The code hash is the one MIRAI's proofs use (unit 25a): the change over `gate.code_paths`, taken from where each commit meets the integration branch just before the merge. So a rebase, or GitHub's "Update branch", isn't an edit, and neither is a change only to docs or records.

An epic MR counts once, with its tickets.

```
$ mirai metrics --m1
M1: 2 of 2 merged as is (100%) · 0 edited · 0 closed

SAMPLE-3     merged as is             https://github.com/…/pull/3
SAMPLE-4     merged as is             https://github.com/…/pull/4
```

Since unit 29a, `mirai ship` records an MR's final head and its merge commit when it sees the merge. For a merge recorded before, `--m1` reads the head from the host (`refs/pull/<n>/head` on GitHub, `refs/merge-requests/<n>/head` on GitLab), through the host's CLI as `ship` does; its commits go into the object store only, never a ref. Pull the integration branch first, so the merge commit is there. The report's header doesn't ask the host for an older merge: it shows `unknown` there until `--m1` has read it.

## Your review time (unit 48)

For each ticket with an MR, MIRAI keeps your active review time in `mirai review-mr` ([review-mr.md](review-mr.md), "Your review time"): the sum of your sessions until the merge, with how many there were, or "so far" while the MR isn't merged. Since unit 56 an epic's review (`mirai review-mr <E>`) and a landed ticket's are timed too. A ticket reviewed only on the host, or before unit 48, shows "incomplete", never 0 minutes. It's the measure behind the B checkpoint's pass mark (under 15 minutes per shipped ticket).

```
  - Your review time: 9 min 20 s over 2 sessions, until the merge
  - Your review time: incomplete (no review timed in mirai review-mr)
```

`mirai metrics --m1` adds each merged MR's review time to its row (`reviewed in 9 min 20 s (2 sessions)`, or `review time incomplete`); `--m1 --json` gives it as `review_time` (`seconds`, `sessions`), `null` when none was timed.

## Your feedback: `mirai log feedback`

```
mirai log feedback SAMPLE-4 --message "Kai's first plan missed the 404 case"
```

Your words on how the work with an agent went, one line, up to 2,000 characters. It goes in the ticket's journal and shows in `mirai show` (`Feedback`); the report never shows its text. It's kept as structured data (the retention rule's "kept" class) for the evaluation after the MVP.

- From your terminal it's MIRAI's line, unsigned since unit 29b: it isn't a decision. It needs a real terminal, like `approve`.
- From your session, `/mirai feedback SAMPLE-4 "…"` writes it through MIRAI's `log_event` tool, marked as your session's.
- Agents can never write it.
