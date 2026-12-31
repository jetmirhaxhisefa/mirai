# Tickets

How MIRAI's tickets are planned, typed and picked (unit 42). The epic, its generated tables and
the graph lint are in [documents.md](documents.md), "Epics and ticket sets"; how a ticket is built
is in [agents.md](agents.md).

## Who writes them

Tess (`mirai-ticket-planner`) writes tickets, under her own role `ticket-planner` (read-write,
step `tickets`, the standard tier by default: `models.steps.tickets`).

- **A set, from an approved PRD:** `mirai tickets <initiative>` (in your session
  `/mirai tickets <initiative>`). She starts only while the PRD is approved as it is now. On the
  `full` track she will start from the approved design once units 62–65 write it; until then, from
  the PRD. Her first launch writes the epic and every ticket; MIRAI renders the epic, lints the set
  and runs Vera on it between her launches ([documents.md](documents.md), "From request to
  approval").
- **One ticket by hand:** `/mirai ticket "<one line>"` in your session: at most 3 questions, then
  `mirai tickets <name> --one` writes one lone story or bug ([documents.md](documents.md), "One
  ticket by hand").
- **A lone ticket fixed:** `mirai tickets fix <KEY>` (in your session `/mirai ticket fix <KEY>`):
  Tess takes an existing lone story or bug, yours or hers, with Vera's must-fix findings on it as
  it is now (`findings.md`), and changes only what they name, never its scope or intent. Then MIRAI
  lints it and Vera checks it again, with her usual rounds and the 16-launch cap. She writes only
  that one file and doesn't pause; a `tess_run` line (mode `fix`) records it. Refused for a ticket
  of an epic (fix it through the epic's set) and for one with no result of Vera's yet (`mirai
  verify <file>` first).
- **Your answer to an open point:** `mirai tickets fix <KEY> --answer "<text>"` (in your session
  `/mirai ticket fix <KEY> "<answer>"`). A lone ticket's Notes may hold "Open: …" points, each saying
  how to settle it. Your answer reaches Tess as data (`answer.md`, fenced); she settles the point it
  answers, changing only that, and MIRAI lints it and Vera checks it again. It works on a ticket Vera
  passed too; an empty answer is refused.
- **Her ticket keys:** `<tickets.key_prefix>-<n>`, numbered on from the highest key under the docs
  root ([config.md](config.md)). With no prefix set she doesn't start, and says how to set it.

How she cuts follows design/01 §5 and §7: vertical slices, the first a tracer bullet through every
layer and the next the one she's least sure of; "split, never shrink"; one repo per ticket; sizes
S, M and L within the caps; `e2e: true` only on a ticket that creates or changes a critical journey;
`tdd` and `tests` only as a proposal for you.

## From approved documents to an approved set

Unit 45 joins the steps from your approved documents to an approved, merged ticket set.

**The documents each track needs** (`[tickets.inputs]`, [config.md](config.md)):

| Track | Tess cuts from | Until the type exists |
|---|---|---|
| `quick` | nothing: one ticket by hand | |
| `standard` | the approved PRD and the technical note | the note is required from unit 64 (Arlo) on; until then a missing one is a warning, and an approved one is her input |
| `full` | the approved PRD, HLD, ADRs and LLD | no HLD or LLD yet (units 62, 63): she cuts from the PRD and the ADRs |

Since unit 65 the design comes first: after the PRD's approval the next step is the architect's
([design.md](design.md)), and Tess's comes after the design's approval (the note's on
`standard`; on `full` the set's one signature at its sitting). After a change to an approved design
(`mirai design <initiative> --change`), the tickets citing a changed ADR (`governed_by`) or LLD item
(`uses`) that aren't built yet come back to her: her next run re-cuts them with the change as her
notes (`design-change.md`); built ones are flagged in `mirai show` for you.

`mirai tickets <initiative>` refuses while a needed document of a type MIRAI has isn't approved as
it is now, naming it and its approval command. A type not built yet is skipped, and her run line
says so (`inputs: not built yet, so not needed: no HLD yet (unit 62)`).

**The technical note** (unit 62b, `standard`): how the feature is built, on one page, approved
after the PRD and before the set ([documents.md](documents.md), "The technical note"). With an
approved note, Tess cuts the tickets along its components and coverage; Kai's plans cite its
decisions; Rex checks the code against them. Until Arlo (unit 64) writes notes, one is optional:

```
tickets: no technical note yet: not required until unit 64; with one approved, the tickets follow it
```

**The next step.** An approval in your terminal only signs: it asks nothing more and starts no agent.
It ends with the one next step, for your Claude session. When the track's list is complete:

```
Next: in your Claude session: /mirai tickets due-dates
(or in a terminal: mirai tickets due-dates)
```

While something is missing, the screen says what the tickets still need, and the next step is that
document.

**Your decisions first** (unit 58j). When only you can settle something, Tess finishes the set anyway
and lists it: the question, two or three options, one recommended, and the exact lines each option
changes. You settle it in your Claude session, and sign in your terminal:

1. `/mirai tickets --decisions <initiative>`: one question at a time, each option tried against the lint before. MIRAI records each answer
   (`mirai tickets <initiative> --decide Q-1 --pick 2`, or `recommended` when you leave it to MIRAI).
2. `/mirai tickets <initiative>`: MIRAI writes the lines, the lint runs and a fresh agent reads the
   result once, which can take half an hour. With no decisions, her own run ends with that reading.
3. `mirai approve <epic-id> --file …`: right before the question, the screen shows each answer in words
   with the lines it took out (-) and wrote (+), and a mark when it isn't the recommendation or you left it to MIRAI. One signature covers the answers, the changed documents,
   the epic and its tickets. `s` goes back to your session with nothing signed; record the answer again,
   and MIRAI takes the written lines back out first.

**Small cases don't reach you.** Each item has a kind. Scope, audience, money or legal, data loss, a
conflict, something hard to change, and anything unclear are yours ("Does deleting a list delete its tasks
too?"). For a usual number or a small edge case ("How many seconds before a save counts as failed?") MIRAI
takes Tess's recommended option and writes it in the same way. Before that, Vera types each one too,
without seeing Tess's kind: what she doesn't call small, or doesn't answer, is yours. The approval lists each, with
the lines it changed, as chosen by MIRAI, before you sign. To take another option, record it as in step 1, then do step 2 again.

An answer you gave stands when Tess goes over the set again: you are asked again only when the question's
options or its place changed. When Tess dropped a question whose answer was never written in, the approval says so.

Until you sign, an answer is only a draft: an edit to the set's documents outside her runs voids it, and nothing
counts it as your decision. Without a session, the
commands of steps 1 and 2 work in a terminal too.
MIRAI writes only on a branch of yours with nothing else uncommitted, and commits only those documents.
An answer that can't be written in (the lint refuses it, or two change the same line) is open again: answer
it again, or, when no other option is right, `/mirai tickets <initiative>` has Tess change the options. A
document changed after your choices were written is refused at the signature.
More than 10 decisions for you, and there is nothing to sign: the PRD needs another pass.

**The set's screen.** `mirai approve <epic-id> --file …/epic-<slug>.md` shows the epic, Vera's and
the reader test's results, the release mode with Tess's reason, and one line per ticket:

```
release: per-ticket (Tess (mirai-ticket-planner): each ticket goes live on its own once you merge it.)
the tickets (key, type, priority, order, size, blocks, title):
  SAMPLE-51    Story         normal  order 1   M  blocks SAMPLE-52, SAMPLE-53, SAMPLE-56   A task can carry a due date
  …
accepted as is / edited / rejected, or go through the tickets and the release mode? [a/e/r/t]
```

`a`, `e` or `r` decide the set as it is. `t` goes through it:

| Key | For each ticket | What happens |
|---|---|---|
| Enter or `k` | keep it | nothing (the default) |
| `d` | drop it, with a one-line reason | MIRAI removes its file, renders the epic again, lints and traces the set, and shows the screen again. A drop that leaves an FR, NFR or AC uncovered is shown and undone. Dropping a ticket another one comes after (`after`) is refused, naming both: change that one instead. Vera's result still stands while the set covers what it covered. |
| `c` | change it: merge (`m`), split (`s`) or another change (`c`), with your note | nothing is signed; your notes go to `ticket-notes.md`, which MIRAI commits on your branch with any ticket you dropped, and the screen ends with `/mirai tickets <initiative>`. Tess's next run takes them (its step is `notes`, a new cycle for Vera), Vera checks the new set, and you approve it. |

Then the release mode: Enter keeps it, `s` switches it (`per-ticket` ↔ `together`) and asks why.
When everything is kept you sign once: one line over the epic and every ticket, with the release
mode (`release_mode`, and `release_reason` when you switched it) and the tickets you dropped.

Every drop and change is a signed `ticket_decision` line in the journal, with your reason, the
epic and the screen's round. `mirai show <initiative>` lists them, and the release mode the set
was signed with (design/13 §2, "Ticket decisions").

**After your signature** MIRAI publishes the initiative and merges its docs MR (38's `mirai docs
merge`), the only merge it ever makes: documents only. When the host still holds it (checks
running, a required review), it says what for, and `mirai docs merge <initiative>` tries again. A
tracker publish comes with the tracker connectors (none is built yet).

**The quick track.** `/mirai-new` with a `quick` answer → one ticket by hand → your approval of the
ticket (the lint, Vera, your signature) → MIRAI's build → your merge of its code MR. Its plan gate
is `auto` for a normal-risk ticket (a high-risk one, protected paths, new dependencies or changed
tests still need you); until MIRAI can sign an automatic approval (unit 55) the plan still waits
for you, and says why.

## Approving a lone ticket

Every story or bug with no epic needs Vera's result for it as it is now before you approve it
(`mirai verify <file>`), whoever wrote it; a ticket of an epic is checked and approved with its
epic. One that links its interview is linted as at approval too.

- **Tess's own** (a `tess_run` line of MIRAI's names it): her must-fix findings go back to her
  within the rounds, as for any document.
- **Yours** (no `tess_run` names it): right after Vera's first check you may **approve anyway**
  with must-fix findings open; the screen shows each one, and the signed line records her result.
  Or `mirai tickets fix <KEY>` first.

## Acceptance criteria a reviewer can test

The lint fails an AC nobody could test (`ac-untestable`). Each AC is "Given … when … then …", or a
plain sentence whose outcome can be observed. Its outcome (the "then" part) names no vague word
without a number: `fast`, `reliable`, `reliably`, `properly`, `correctly`, `as expected`,
`appropriately`, `smoothly`, `seamlessly`, `quickly` and the writing rules' other vague words. The
fix is to say what the reviewer sees: a value, a screen, a record, a log line.

```text
AC-SAMPLE-55.1: reminders are sent reliably                                  fails
AC-SAMPLE-55.1: Given a task due tomorrow, when the reminder job runs at
  18:00, then one email is sent to the assignee                             passes
AC-SAMPLE-60.1: the log entries in GCP use the structure in ADR-12          passes (system-facing)
```

## Priority and order

Two things, kept apart (Jet's decision 5):

- **`priority`:** `high`, `normal` (the default) or `low`, on every ticket. Tess proposes it (an
  urgent bug is `high`); you set it at approval. Every `high` ticket is listed under the epic's
  "Decisions for you", or the epic lint fails.
- **`order`:** within an epic, Tess numbers the tickets: the tracer bullet `1`, then the one she's
  least sure of, then the rest.

The epic's ticket table (generated) shows each ticket's type, size, risk, priority, order and how
many tickets it **blocks**: every ticket whose `after` chain reaches it.

## The run's pick

Among the ready tickets (approved, not done, every `after` ticket done), the run takes:

1. the one that blocks the most other tickets, counted through the whole `after` chain (done ones
   no longer count);
2. then the highest priority;
3. then the epic's order;
4. then the earliest approval.

So a ticket three others wait for goes first, and an urgent bug that blocks nothing goes before
every other ticket that blocks nothing. `mirai show <initiative>` lists the ready tickets in this
order. The night run (unit 55) takes them the same way.

**In an epic with `branches: epic`** (unit 53), these rules hold too:

- **One ticket in flight per epic.** A ticket is ready only when no other ticket of its epic is in
  flight (in progress, in review, built and not landed yet, or waiting). A parked sibling holds
  nobody, unless a ticket names it in `after`. Tickets of different epics don't hold each other.
- **An `after` sibling counts once it's landed** (`integrated`) in the same epic branch, not only
  once it's `done`. The next ticket starts from the epic tip that holds it.
- **A blocked epic waits** (an epic sync that conflicts, [run.md](run.md), "The epic sync"): none
  of its tickets is picked until you resolve it; other epics go on.
- **Another laptop:** a sibling in flight on another machine (its branch is on the host, not
  landed) holds the start too: "BKT-51 is in progress on another machine (…): BKT-52 waits".

## Which branch a ticket's MR goes to (unit 53)

An epic's frontmatter names its flow:

```yaml
branches: epic      # the default when the field is absent
```

- **`epic`:** the epic gets its own branch (`epic/<EPIC>`, by `[git] epic_branch_pattern`). Each
  ticket's MR targets it, and MIRAI lands each proven ticket there. Your gate is one MR per epic,
  from the epic branch to the integration branch ([run.md](run.md), "An epic's tickets";
  [review-mr.md](review-mr.md), "An epic").
- **`direct`:** each ticket's MR goes straight to the integration branch, and you merge each one.
  Only on request (for a complicated feature where rolling back one small change is safer), so it
  needs an item under the epic's "Decisions for you" with the reason, or the epic lint fails. The item
  cites your answer in the interview (its Q-n or your words) and says that an unattended run stops at
  each ticket until you merge it: Tess has to fix an item without them, `mirai lint` warns.
- **A lone ticket** (no `epic`, such as a bug) is always direct.

The lint also fails `release: together` with `branches: direct` (a together release goes live
from the epic branch), and a `branches` value changed after the epic's first ticket started: the
epic branch record fixed the flow then.

**Stacking a lone ticket** on another lone ticket's open MR is post-MVP (P48). Until then, a lone
ticket whose `after` ticket has an open MR waits until that MR is merged. Inside an epic, the epic
branch does what stacking was for.

## Ticket types

Each project names its own ticket types, as its tracker does (`[[tickets.types]]`,
[config.md](config.md)). With none, MIRAI's three apply: Story, Bug and Investigation.

```toml
[[tickets.types]]
name = "Task"
description = "Work to build: code and tests."
runs_as = "change"

[[tickets.types]]
name = "Spike"
description = "A question to answer before we build."
runs_as = "investigation"
tracker_type = "Spike"

[[tickets.types]]
name = "Tech Debt"
description = "Clean-up that changes no behaviour."
runs_as = "change"
template = "tech-debt"
```

- **The description is what Tess reads** to choose a ticket's type: say what the type is for and
  when to use it. A ticket names its type in `ticket_type`.
- **Every type runs as one of MIRAI's behaviours:** `change` (a story: code and tests), `bug` (a bug:
  a test that reproduces it first) or `investigation` (research and a written finding, no code
  merge). A type can't invent a new way to run: a new behaviour is a MIRAI change, never a setting.
  The lint fails a ticket whose type runs as another document type than its own.
- **The config check refuses** a type with no description, an unknown `runs_as`, and two types
  with one name, naming the problem.
- **A type's own template:** `.mirai/custom/ticket-types/<name>.toml`
  (`kind = "ticket-type-overlay"`, `schema_version = 1`, `name`, `base = "story"` or `"bug"`) with
  `<name>.md` beside it. It is checked like a replacement template: it must keep every protected
  section and field of its base type. You approve it like any overlay (`mirai approve --file
  .mirai/custom/ticket-types/<name>.toml`); until then MIRAI's template is used.

## Running an investigation

An investigation is a ticket whose work is a question answered, not code merged: the Investigation
type, or any type with `runs_as = "investigation"`, such as Spike (unit 42b). Its run fills
"Looked at", "Finding", "Next steps" and "Sources"; then you choose what the answer leads to.

```
mirai investigate PMT-14            # one investigation, by hand
mirai run PMT-14                    # the same, when the run picks it
mirai investigate PMT-14 --decide   # read the finding, then choose
```

**When it runs.** `mirai run` takes an investigation in the normal pick order, at night too, and
runs it instead of a plan and a build. `mirai investigate <KEY>` starts one by hand. `mirai plan`
on one says to use `mirai investigate`. Either refuses a ticket that isn't an investigation, isn't
`ready-for-dev`, or a dirty work tree, naming the reason. MIRAI commits the finding on your current
branch, so start from a branch of your own, not the integration branch.

**Two launches, so no launch holds both your code and the web.** A search query can carry a line
of code out of the cage, so the run splits in two:

1. **The web launch**, only when the ticket says `web: true` (Tess sets it when a question needs
   current outside sources; you can too). It is Arlo's research run (unit 65b) in its own cage: it
   sees only the approved ticket, never the repo. It writes `tickets/<KEY>-research.md` beside the
   ticket, with 65b's caps, fetch gate and lint.
2. **The code launch**, always. It reads your code at the run's commit, runs the project's tests
   through `run_tests`, and reads `research.md` as data when there is one. It has no shell and no
   web tool, and writes only `finding.md`.

The cages are in [agents.md](agents.md), "The investigation run".

**Every claim cites a source.** The lint checks the finding before you see it: a code quote must
be in that file at the run's commit, a test run must exist with that result, a web quote must be
in what that fetch returned. A claim with no source, a finding with no sources, or a section left
"Not applicable" fails. A finding that fails gets one fix round; after that the run fails and the
ticket goes back to `ready-for-dev`, with the reason in the journal.

**What you see.** A finding that passes is written into the ticket (its Question and criteria
never change) and committed. The ticket moves `ready-for-dev → in-progress → in-review`, and waits
for your choice. `mirai status` lists it, with the first sentence of its Finding:

```
investigations waiting for your choice:
  PMT-14  The Starter plan sends up to 3,000 emails a day.
          choose: mirai investigate PMT-14 --decide
```

The run's report (`mirai report`) has the same line under "Investigations", or why the run failed.

### The four choices

`mirai investigate <KEY> --decide` (in your session `/mirai investigate <KEY> --decide`) shows the
question, the finding and its sources, then asks what it leads to. Your choice is a signed
journal line (`investigation_choice`).

1. **Make it a document.** Vera checks the finding against the ticket's criteria, with her usual
   fix rounds. You approve it (`mirai approve`, yours only), and it's published in the docs merge
   request. The ticket ends `done`.
2. **Make a ticket.** You pick one of the project's types that runs as `change` or `bug`; Tess
   writes one lone ticket from the finding, and Vera checks it as any lone ticket. Each ticket
   links the other. The investigation ends `done` when you approve the new ticket.
3. **Do nothing.** The finding stays in the ticket, marked "Not reviewed: closed without a
   follow-up", and is committed with the docs. The ticket ends `dropped`.
4. **Talk it through.** A conversation about the finding in your session, one question at a time,
   with a recommendation. Its log is added to the ticket's Notes; then you pick one of 1–3. In a
   plain terminal, this choice prints the session command to use and changes nothing.

An investigation's `done` comes from your approval, not from a merge: it has no merge request.

## New critical journeys

When a feature creates a critical journey, Tess writes it under the epic's "New critical
journeys", in `journeys.md`'s own form, and lists it under "Decisions for you" with the ticket that
builds it. Approving the set adds it to `.mirai/context/journeys.md` and approves `journeys.md` as
it then is, in the same step: a second signed line. With no `journeys.md` yet, the approval makes
it (unit 58j). A journey that cites this PRD gets its source row the same way (F367): the row that is
there, or the next free `S-n`, shown on the screen and signed with the blocks. MIRAI publishes and merges it with the set's documents.

## Finishing a ticket by hand: `taken-over`

Unit 46 (J-1). `mirai handover <KEY>` gives you a ticket's branch from `in-progress`, `in-review`,
`blocked` or `built`; the ticket moves to **`taken-over`** (signed), out of MIRAI's queue. While its
MR is open, `taken-over` stands. Merged on the host, it shows `done`, "finished by hand, no MIRAI
proofs", once `mirai inbox` or `mirai show <KEY>` has asked the host and seen the merge
(`mirai status` stays offline). `mirai handback <KEY> --kai` moves it back to `in-progress` (the developer does the rest),
`--rex-only` to `in-review` (the reviewer only); you can also drop it (`mirai drop`). How both
work, and what the push check does meanwhile: [handover.md](handover.md).
