# Epic checklist

For whoever writes the epic. Each line is a yes / no question about the epic and its tickets as written;
the lint has already checked their shape. A fresh agent then reads the whole set with the code and says
where a builder would go wrong (unit 58j): it doesn't see this list.

## The summary for approval

- Could the approver approve the set from the summary alone: what gets built, in what order, and
  what to decide, without opening a ticket?
- Does each "What changes" bullet group tickets by what they deliver, ending with the ticket keys
  and the FRs, rather than listing tickets one by one?
- Do the summary and the tickets say the same thing: no promise in the summary that no ticket
  holds?

## The slicing

- Is each ticket a vertical slice: does it touch each layer it needs, with one runnable check?
- Can one agent session plan and finish each ticket, with a diff reviewed in about 15 minutes?
- Is the first ticket a tracer bullet, and does the ticket the team is least sure of come next?
- Is every `after` entry a real prerequisite, and nothing more?
- Does each `Evidence: screen` or `endpoint` criterion have its data: made with what has landed
  before it, or seeded by its ticket in test installations only? And is no fixed calendar date
  written as "today" for a screen?
- Where two lanes would touch the same boundary, is the interface and its stub its own early
  ticket?

## Nothing cut to fit

- Was any work merged, shrunk or dropped to stay under the caps? Name it. Over a cap, the PRD is
  split or the work moves to the full track.
- Does each ticket deliver every AC it lists in `covers_ac` in full, with no "for now",
  "placeholder" or "wired later"? Those are a second ticket.
- Are the failure paths their own ACs in the tickets, not folded into a happy path?
- When the feature replaces mocked or invented data, is each mock this feature replaces
  answered: removed by which ticket, or kept and why? A mock with no answer (a sample list, its
  legend, a dev mock left beside the real data) is a must-fix (unit 56, F55).

## What the set must not add (P3, unit 32)

- Does every ticket's work trace to its FRs and NFRs, and nothing else? Name any ticket work no
  FR or NFR asks for: a report, a log, a setting, a screen.
- Does a ticket record data for a metric only when a BR in the brief asks for it? A change log or
  a report nobody asked for is scope creep.
- Is a question a builder would have to ask about what is built, or who may do what, sent back to
  the PRD rather than settled by a guess in a ticket?

## Order, release and decisions

- Does "Order" explain why the tickets come in this order, and which can run side by side?
- Do a ticket's tests need a change to the compose files, the env file, a Dockerfile or
  `.mirai/config.toml`? Tests run on the integration branch's, so no ticket can bring it: name it under
  "Decisions for you" as the owner's step on the integration branch before the start.
- Is the release mode right: `per-ticket` unless the epic must go live as one piece, and then
  with its reason?
- Is `risk: high` set on every ticket that touches a risk path, and `e2e: true` only on a ticket
  that creates or changes a critical journey? A critical journey is one listed in the project's
  feature map (setup, design/01 §10); with no list yet, only the PRD's main user journey counts,
  and the choice is named under "Decisions for you".
- Does each "Decisions for you" item give the approver a real choice, with a one-line reason?
- Are near-identical items in "Decisions for you" merged into one that names every ticket it
  covers (unit 42), rather than repeated per ticket?
- Is `priority: high` proposed only where it is urgent (an urgent bug, a deadline the PRD
  names), and is each high ticket listed under "Decisions for you"?
- Is an NFR proved by an end-to-end test only through a critical journey? Otherwise the ticket
  that delivers it names a unit, an integration or a load test in its `verify`.
- Does each ticket that delivers an NFR cite it (NFR-n in `covers_fr`), so the coverage counts
  it?
- Where two tickets list the same file in `files_likely` with no `after` between them, is one
  made to wait, or is there a stated reason the two changes can't clash?
- Does each line in a section the project added to the PRD (Data privacy, a security
  sign-off) become an AC on the ticket that does the work, or, when nobody could test it, an item
  under "Decisions for you"?

## Words and scope

- Is the epic free of the "how" (endpoints, tables, libraries, file names), which belongs in the
  design, the plan and each ticket's `files_likely`?
- Are the epic's own non-goals the things a reader would otherwise expect, such as a refactor
  sweep left out on purpose?
- Is anything left from the template: a guidance line, a placeholder, the sample id?

## Branches (unit 53)

- With `branches: direct`, does "Decisions for you" say why the tickets go straight to the
  integration branch instead of the epic branch (the default)?
