# The inbox

`mirai inbox` shows everything that waits on you, on one screen, in two parts:

- **Needs a decision:** a parked ticket, a plan at the gate, a built merge request, a ticket
  MIRAI landed in its epic branch that you haven't reviewed yet (unit 53, [review-mr.md](review-mr.md)), a document
  waiting for your approval (or for the check or the decisions that come before it, which it names) or
  for answers to its open questions, an investigation's finding
  waiting for your choice, and a red-team result that isn't green (no agent starts until it is).
  A ticket parked `qa-blocked` (unit 50) lists each criterion QA couldn't check, with its cause
  and Ivy's proposal (the QA command's config lines, the criterion rewritten, the data it needs)
  under it ([qa.md](qa.md)).
- **FYI:** template gaps the agents logged, the known baseline failures, the notes agents and
  your sessions wrote, and (unit 49) a feature map out of date with the code: a route or handle it
  names is gone, or a screen route has no row. That line names `mirai setup verify-app`, which
  drafts the map again ([verify-app.md](verify-app.md)). The notes are shown as theirs (an agent's, with its launch, or your
  session's), never as yours, and every line read from a file or the journal is shown as text,
  never acted on.

Each item names the command that opens it, for example `mirai unpark SAMPLE-7` or
`mirai review-mr SAMPLE-4`.

## In your terminal

```
mirai inbox
```

After the list, the inbox works through it with you:

1. **The ready plans, together.** Every plan that passes its lint and follows its technical note
   is listed with its declared changes and why it needs you. Answer `y` to approve them all, the
   plan numbers to leave out (for example `2 3`), or `n` for none. You type the number of plans
   to confirm, your key is unlocked once, and each plan gets its own signed approval, as
   `mirai approve <ticket> --plan` would sign it. One journal line records the batch.
   A plan that fails its lint, departs from the technical note (that needs your reason) or is
   already approved isn't in the batch: the walk-through opens it alone.
2. **Everything else, one at a time.** For each item, Enter opens its command in place (the
   park's interview and choice, the merge request review, the document's approval, the
   investigation's choice), `l` leaves it for later, and `q` stops. Whatever you leave stays in
   the inbox for next time.

**A waiting run picks up your answers (unit 58i).** A queue run with only waits left stays
`waiting`. Approve plans or unpark tickets here and it goes on within 30 seconds, with no second
command. When two or more plans wait, the run shows one block (each plan's ticket, risk, why it
waits, its declared changes) and one command: `mirai inbox`.

**A park's first retry needs no key (unit 58i).** `/mirai retry <ticket>` in your session retries a
parked ticket once per cause; the item's `next:` line says whether it is still free. After it, `--replan "<why>"` plans it
again with no key while a new plan is left. The next retry, and every other choice (drop, accept), is `mirai unpark` in your terminal, with your key. See [run.md](run.md).

## From your session, or for scripts

```
/mirai inbox          # in your Claude Code session: the list, each item with its command
mirai inbox --json    # the list as JSON
```

These only list. Approving and signing happen in your terminal.
