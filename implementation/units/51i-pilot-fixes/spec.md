---
unit: "51i"
name: pilot-fixes
status: "approved by Jet 2026-12-07; built (section 5 moved out); waiting for review. Not merged."
roadmap: none (fixes from the pilot; findings F81, F92, F95, F98, F99, F100; Jet's question on a ticket list, 2026-12-07)
depends_on: ["21a", "28", "30c", "51f", "51h", "15b"]
---

# Unit 51i: no dead ends and clear steps after the pilot's epic

## Why

The pilot's epic merged with no hand edits and short reviews (B checkpoint verdict, PR #194). What
cost the owner time was the way between: a ticket stuck at the red lock with no visible way out
(BKT-59), a `Next:` line pointing at a merged ticket, a session server left on old code after an
update, and gate messages that run everything together. The bar: at every stop MIRAI names one
working next step, in order, and no stop needs the dev session to find the way.

## What the code does today (read 2026-12-07)

- `mirai approve <t> --plan`, answered `r`, moves an `in-progress` ticket back to `ready-for-dev`
  for its one re-plan (`src/cli/commands/approve.js`), **with or without a build**. So BKT-59 had a
  way out; `docs/tdd.md` ("reject the plan … until the build"), the stop's `Next:` (`discard`, then
  `run`) and the session all said otherwise.
- `mirai drop` is allowed only from `draft`, `ready-for-dev` and `built` (`src/status/machines.js`);
  Jet's `mirai drop BKT-59` on an `in-progress` ticket was refused (F100's "dropped" didn't happen).
- After `mirai merge`, the ticket is `done` in MIRAI's records, but `nextStep` throws for `done`
  and `ticketNext` falls back to `mirai run <t>` (F81).
- `mirai init --refresh` already lists `mirai session-server install`, but registers in the default
  Claude Code config only; the pilot session uses `CLAUDE_CONFIG_DIR=~/.claude-private`, so its
  server stayed on 0.4.2 (F92). Nothing tells the running session.
- `mirai status` lists every ticket's state; nothing names the next one (Jet's question).
- A lone ticket's file must be on the integration branch before `run` (D-54), but no MIRAI command
  puts it there: `docs merge` wants an epic and a brief (F98). The pilot session opened PR #9 by hand.

## Scope and decisions

Each decision is mine unless marked; change any at review.

### 1. Out of a red-lock dead end (F99, F100)

| Decision | Trade-off |
|---|---|
| A build stopped by the red lock ends with a block naming both ways: (a) a fix the lock allows (whitespace, or a blocking finding naming the file), (b) **a re-plan**: `mirai discard <t>` if work is uncommitted, then `mirai approve <t> --plan`, answer `r` with your note | The re-plan uses the ticket's one re-plan |
| The rejection note goes to the planner as today (unit 30c); the stop suggests a note when the locked file holds a stub or old tests the green half changed ("put shared helpers in a support file; do all edits of existing tests in the red step") | The note is advice; the plan gate is where you check it |
| The planner's rules say the same, so a first plan avoids it | Model behaviour, not a lint |
| `mirai drop` is also allowed from `in-progress` (a signed move; a parked ticket already has `mirai unpark`'s drop choice); it ends a stopped run of that ticket and says what it did | A dropped ticket's branch stays, as today |
| `docs/tdd.md` and `docs/run.md` say the plan can be rejected after a build | |

### 2. A merged ticket says it's done (F81)

| Decision | Trade-off |
|---|---|
| `nextStep` returns `done` for a `done` ticket, and every `Next:` for it names the next ticket's step (section 4), or nothing | |
| `mirai run <t>` on a done ticket says "done, merged as <commit>" and exits 0 | |
| After `mirai merge`, MIRAI switches the checkout to the integration branch and fast-forwards when the tree is clean (F82's part that applies here) | Otherwise it prints the two git commands |

### 3. The session server never runs old code silently (F92)

| Decision | Trade-off |
|---|---|
| `mirai session-server install` registers in every Claude Code config where MIRAI's server is already registered for this folder (the default and each `CLAUDE_CONFIG_DIR` it finds recorded in MIRAI's store), and names each | A config MIRAI never saw still needs `CLAUDE_CONFIG_DIR=… mirai session-server install` once |
| `mirai init --refresh` runs that install itself after its commit check, or says why it can't | |
| The session server, at each `/mirai` call, compares its trust root with the integration branch's; when behind it refuses with the update steps (install, then restart the session) | One check per call |

### 4. One block at every gate, and the next ticket (F95, Jet's question)

| Decision | Trade-off |
|---|---|
| Every gate stop (ticket, plan, QA, merge) prints one fixed block: **What this is** / **Read** (a clickable `file://` link, F84) / **Check** (from the plan: ACs covered, test rows, Code map files, anything marked departure) / **Approve if** / **Commands**, each in its own line with the line you should see / **Then** | Longer output; the old one-line `Next:` stays last, for the session |
| `mirai status` ends with `Next ticket: <KEY> (<why>): <command>`, from the run's pick order and the states; a ticket stuck in `in-progress` with a stopped run is named first | |
| `mirai status` groups tickets by initiative (lone tickets under "No initiative"), each initiative with its documents' step and how many tickets are done (Jet, 2026-12-07); `mirai status --initiatives` lists only the initiatives | A longer list; `--json` keeps its shape and adds `initiative` per ticket |
| An epic's approval says that each ticket still needs its own approval, and names the first one's command (F94) | |

### 5. A lone ticket reaches the integration branch (F98): moved out

Moved to its own unit (51j, to propose) during the build, 2026-12-07: the docs merge decides which
signed approval covers each file it lets onto the integration branch, and a lone ticket's interview
is bound today by a brief that a lone ticket doesn't have. Changing that rule is a trust change,
not a message fix. BKT-59's file is already on the pilot's integration branch (PRs #8 and #9), so
this unit doesn't need it.

Not done: F98 (section 5), F101 (a workflow for work found in review: interview first), F79, F82 beyond the merge,
F83–F85, F87–F91, F96/F102 (the reviewer's depth), F104, F106, F107.

## What's logged

Checked against design/13 §2 and design/09 §4: no MVP field changes. New: the run-log line
`session_server_behind` (registered base, integration base); `drop` from `in-progress` writes the
existing `ticket_status` move with `from: "in-progress"`.

## Tests

Unit tests per decision (approve-reject after a build; drop from in-progress ends the stopped run;
`nextStep`/`ticketNext` for done; install in two configs; the server's behind check; the gate block
text; `status`'s next ticket). A sample-app rehearsal: a ticket
built into the red lock, then re-planned through the block's steps, merged, and the next `Next:`.

## Done when

The suite and the red team are green, the rehearsal passes, Jet reviews; then release 0.4.5 with
update steps (new terminal, `mirai --version`, `init --refresh`, restart the session), and BKT-59
runs on the pilot.
