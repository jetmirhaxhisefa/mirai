---
unit: "51k"
name: test-only-tickets
status: "Jet chose option A 2026-12-07; 2026-12-08 Jet: \"make sure 51k is a real fix; test it in the sample app before Thudos\" (go to build). Not merged."
roadmap: none (fixes from the pilot; findings F108, F109, F110, F111, F112)
depends_on: ["23", "30c", "51i"]
---

# Unit 51k: a ticket that changes only tests can be planned and built

## Why

BKT-59 (make older tests clock-proof, deadline 2027-01-01) changes only tests. Three plans in a row
failed on the pilot: one hit the red lock (F99), one failed the plan lint twice and parked (F110), and
one passed the lint but put 5 red tests and a helper into the same existing test file again (F111),
although Jet's note said not to. A stronger note can't fix it, because MIRAI's own rules outrank the note:

- `renderNotes` tells Kai: "where a note and the approved ticket disagree, follow the ticket";
- `tdd: auto` says new or changed code gets a red row, so a helper in the test file pulls Kai to red;
- the plan lint only **warns** (the gate block's Watch line) when red tests go into a file the code
  step also edits; it passed a Code map that lists the same file four times.

The bar: a test-only ticket gets a plan the lint accepts on the first try, it builds without the red
lock, and no stop points at a step that repeats the failure.

## What the code does today (read 2026-12-07)

- Plan lint: `src/lint/checks.js` (the Code map, Test list and Declared changes rules, lines ~280-420).
  Kinds red/after/characterization/e2e; `after: <reason>` lets an after row skip red; `test-change`
  declares an existing test file whose lines change. Nothing compares red rows' files with Code map
  rows that put symbols in that file; nothing refuses a path listed twice.
- Gate block: `src/run/gate-block.js` `planChecks` prints the Watch warning (F99), advice only.
- Kai's rules: `registry/agents/mirai-developer.md` (plan step). Nothing describes a ticket with no
  production code.
- Notes: `src/agent/review-notes.js` + `src/agent/plan.js` (review-notes.md, "follow the ticket").
- Next after a discard: `src/cli/commands/discard.js` rewrites the build record as `outcome: 'discarded'`
  and drops `floor`, so `ticketNext`'s red-lock way (`src/cli/next.js:87`) no longer fires and
  `mirai status` says `mirai run` (F109).
- `mirai session-server install` always prints `CONFIG_HINT` (`src/cli/commands/session-server.js:32`)
  (F108).

Reference repos (mirai-sources): no repo has a test-only ticket shape. addyosmani-agent-skills'
TDD skill stays quiet on a change with no behaviour change (`tdd-stays-quiet-on-refactor`): red
first is for behaviour, not for reshaping tests. That supports `after` for test-only work.

## Scope and decisions

Each decision is mine unless marked; change any at review.

### 1. The plan lint refuses the red-lock shape (F99, F111)

| Decision | Trade-off |
|---|---|
| New lint `plan-red-lock`: a red row's test file may not also carry Code map symbols (`add` or `change` rows naming symbols in that file, such as a helper or a stub) | Refuses some plans that would have worked if every edit went into red; a support file is always possible |
| The hint names the way: "helpers and stubs go in a support file (for example under the tests' support folder); edits of existing tests in this file go in the red step, declared as test-change" | |
| A path listed more than once in the Code map is refused (`plan-table`, "list each file once; its Symbols cell names all its symbols") | |
| The gate block's Watch line stays for what the lint can't see (a declared test-change in a red file) | |

### 2. A test-only ticket has a shape (F110)

| Decision | Trade-off |
|---|---|
| A plan whose Code map names only test files (by the project's test classification, the floor guard's) is test-only: every row may be `after: test-only` with a real level; the `tdd: auto` "new code needs a red row" rule doesn't apply to symbols in test or support files | A test-only plan has no red check; the ticket's `verify` and the review are the proof |
| Kai's rules (`mirai-developer.md`) describe it: rows `after: test-only`, the project's level, a `test-change` row per existing test file edited, helpers in a support file, each file once in the Code map | Model behaviour, backed by the lint in section 1 |
| The lint's message for an unknown level (`none`) adds: "for a ticket with no production code, use `after: test-only` on a real level" | |
| The plan gate's Check says "Test-only: no production code; no red check; the proof is the ticket's verify and the review" | |

### 3. Your note is visible and binding enough (F110, F111)

| Decision | Trade-off |
|---|---|
| review-notes.md and the prompt say: a note that says **how** to plan (shape, files, kinds) holds; only a note that contradicts the ticket's **what** (its ACs, values) yields to the ticket | Still model behaviour; section 1's lint is the hard stop |
| The plan gate block shows your latest note ("Your note: …") above Check, so you see whether the plan follows it | One more line |
| When the stop that sent the ticket back suggested a note (the red lock), `mirai approve <t> --plan`'s reason prompt shows it as the suggested line | |

### 4. The Next line after a discard (F109)

| Decision | Trade-off |
|---|---|
| `mirai discard` keeps the red-lock fact in the build record (`discarded_from: { outcome, red_lock: true }`); `ticketNext` and `mirai status` name `mirai approve <t> --plan` while the plan is unchanged since that stop | |

### 5. The install hint (F108)

| Decision | Trade-off |
|---|---|
| `CONFIG_HINT` prints only when the install registered in one config; with two or more it says "registered in every Claude Code config MIRAI knows for this project" | |

### 6. A ticket waiting at a gate doesn't block the others (F112)

| Decision | Trade-off |
|---|---|
| A run stopped at a human gate (the plan or QA waiting for your approval) no longer blocks `mirai run <other ticket>`: the waiting ticket keeps its state, and `mirai run <it>` continues it after your approval, as today | A gate-stopped run is no longer "open" for the run-open check; other stops (needs-you, a crash, a limit) still are |
| When another run is open, the refusal names which kind and the one command that matters | |

Not done: F98 (51j, still to propose), F101 (interview first), a ticket-level `tdd` override without
a new ticket approval (would touch the ticket's signed hash), the other open findings.

## What's logged

Checked against design/13 §2 and design/09 §4: no MVP field changes. The lint's new codes
(`plan-red-lock`) land in the existing `plan_lint` problems; `discard`'s build record gains
`discarded_from`.

## Tests

Unit tests per decision: the lint on BKT-59's three real plan shapes (red + helper in one file:
refused; duplicate path: refused; all `after: test-only` with test-change: accepted); a normal feature
plan with red tests in a new file: unchanged; test-only detection by the classification; the gate
block's note and test-only lines; the reject prompt's suggested line; discard then `ticketNext` and
`status`; the install hint with one and two configs. The full suite and the red team.

## Done when

1. The suite and the red team are green.
2. **A sample-app rehearsal, before any Thudos step** (Jet, 2026-12-08): a test-only ticket shaped
   like BKT-59 (an existing test file whose older tests must change, plus a shared helper) goes from
   plan to MR with the real agents, **no hand edits and no reject or unpark**. If a plan is still wrong,
   MIRAI is fixed (lint, rules), not the ticket, and the rehearsal runs again.
3. BKT-59's three real plan shapes go through the lint: the red-lock shape and the duplicate path are
   refused with a hint that names the way; the test-only shape is accepted.
4. Jet reviews; then release 0.4.6 with the update steps, and BKT-59 is re-planned
   (`mirai approve BKT-59 --plan`, r) and runs to its MR on the pilot.
