---
id: PMT-10
type: epic
template: epic@v5
track: standard
release: per-ticket
branches: epic
owner: mirai-ticket-planner
created: "2026-01-01"
upstream: [initiative-prd]
---
<!--
The epic template (MIRAI, unit 33). Replace every line below; keep the headings. mirai lint flags
any line or the id left word for word from this template.
- What it is: the page the approver reads to approve a ticket set, without opening a ticket. It
  lives beside the PRD, at <initiative>/epic-<slug>.md; its tickets are <initiative>/tickets/<key>.md,
  each with epic: <this epic's id>. On standard there is one epic per PRD; on full, several, each
  covering its own FRs, approved together.
- Two readers. "Summary for approval" is for the approver: write it LAST, from the finished
  tickets, in at most 400 words. Everything after it is for the agents.
- You write four parts: the summary, "Order", "Release" and "Not in this epic". MIRAI writes the
  other four (Tickets, Dependencies, Coverage, Design decisions) from the ticket files and the PRD:
  never type in them. After any change to a ticket, run: mirai epic render <this file>. The lint
  fails while they don't match.
- The link lines under the title: "PRD:" always. "Design:" on full, and on standard when a ticket
  names an ADR in governed_by; several links, comma-separated.
- Every FR, NFR and AC of the PRD is covered by a ticket, Failures and Unchanged behaviour
  included. A ticket builds only what its FRs and NFRs ask for, and nothing else.
- Slicing (design/01 §5): each ticket is a vertical slice with one runnable check, sized S, M or L.
  The first is a tracer bullet (the thinnest path through every layer); next comes the one you
  are least sure of. "after" lists real prerequisites only (a ticket of another epic is
  fine: this one waits until it's done).
- Caps: 20 tickets (a warning at 16) and 5 L tickets; the project may set others. Over a cap,
  split the PRD or move to the full track. Never merge, shrink or drop tickets or ACs to fit.
- No "how": no endpoints, tables, libraries or file names in the epic (files belong in a
  ticket's files_likely; the rest in the design and the plan).
- Priority and order (unit 42): every ticket has priority (high, normal or low; normal unless
  urgent) and order (the tracer bullet 1, the ticket least certain 2, …); "Decisions for you"
  lists every high one. Near-identical decisions merge into one item naming every ticket.
- "Decisions for you" holds only real choices. A statement that asks for nothing goes under "What
  changes", and a step somebody does by hand to go live under "Release".
- A new critical journey: write it under "New critical journeys" in journeys.md's own form and
  list it under "Decisions for you" with its ticket key; approving the set adds it to
  journeys.md. With none, that section keeps one line: Not applicable — <why>.
- Branches (unit 53): `branches: epic` (the default) gives the epic its own branch; MIRAI lands each
  proven ticket into it, and the approver merges the epic's one MR into the integration branch.
  `branches: direct` sends each ticket's MR to the integration branch instead: only on request,
  with an item under "Decisions for you" saying why, and never with `release: together`.
- Plain sentences of 25 words or fewer.
-->
# The outcome this ticket set delivers, in a few words

PRD: [The PRD's title](prd.md)

## Summary for approval

### The ask

<!-- done when: one sentence of at most 30 words starts with Approve, names the epic's tickets and the PRD outcome they build -->
Approve the tickets of this epic, so that the requirements of the PRD are built.

### Why

<!-- done when: two to four sentences say what the set builds and why in this order, pointing to the PRD rather than repeating it -->
What the tickets build together, and why they come in this order.

### What changes

<!-- done when: three to seven bullets group the tickets by what they deliver; each ends with its ticket keys and FRs in brackets, for example (PMT-11, PMT-12; FR-4, FR-7); failures and unchanged behaviour the approver would worry about are named; the last bullet names the release mode in one line (unit 45) -->
- What a user can do once these tickets are merged (PMT-11; FR-1)
- What the system does by itself, and what happens when it fails (PMT-12, PMT-13; FR-2, FR-3)
- How it goes live: each ticket on its own after its merge (release: per-ticket)

### Decisions for you

<!-- done when: one item per ticket that needs the approver's call, each by ticket key with a one-line reason: every risk: high ticket, every e2e: true ticket, every tdd or tests override, the release mode when it is together, and branches: direct with its reason, cited by the epic's own key; each item is a real choice, with its options and a recommendation, never a statement; or one line: None — <why nothing needs your call> -->
1. A ticket that needs your call (PMT-12): why it needs you. Options: the one, or the other. Recommendation: one of them.
2. A new critical journey, J-9 (PMT-12). Options: add it to journeys.md with this approval, or leave it out. Recommendation: add it.

### Not in this

<!-- done when: each bullet is something this set leaves out, with a short reason and its NG-n: the PRD's non-goals that a reader would expect here, and the epic's own -->
- Something the PRD leaves out, and its reason (NG-2)
- Something this epic leaves out, and its reason (NG-3)

## Order

<!-- done when: says why the tickets come in this order: the tracer bullet first, then the ticket you are least sure of, then the rest; names which tickets can run side by side -->
Why the first ticket comes first, and which ticket carries the most risk.

## Release

<!-- done when: names the release mode from the frontmatter, per-ticket (the default) or together, and why; together needs a reason and an item under "Decisions for you" -->
The release mode, per-ticket or together, and the reason for it.

## Not in this epic

<!-- done when: each bullet cites the PRD's non-goals this set leaves out (NG-n), or adds the epic's own as NG-n with a reason, numbered on from the highest NG in the PRD and its brief -->
- NG-3: Something this epic leaves out on purpose, and why.

## Tickets

<!-- generated by mirai epic render: edit the tickets, then run it again -->
<!-- end of the generated part -->

## Dependencies

<!-- generated by mirai epic render: edit the tickets, then run it again -->
<!-- end of the generated part -->

## Coverage

<!-- generated by mirai epic render: edit the tickets, then run it again -->
<!-- end of the generated part -->

## Design decisions

<!-- generated by mirai epic render: edit the tickets, then run it again -->
<!-- end of the generated part -->

## New critical journeys

<!-- done when: each journey this feature creates is a ### J-n block in journeys.md's own form (Steps, "Why critical:" with its source, "E2E test: none yet"), numbered on from journeys.md, and listed under "Decisions for you" with the ticket that builds it; with none, one line: Not applicable — <why> -->
### J-9: A journey this feature creates

Steps:

1. On **A screen**, the first action.
2. What the person sees once it worked.

Why critical: what breaks for whom when it fails (S-1).

E2E test: none yet, until the ticket that builds it writes the test
