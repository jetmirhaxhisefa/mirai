---
id: PMT-1-plan
type: plan
template: plan@v5
ticket: PMT-1
acs: [AC-PMT-1.1]
risk: normal
tdd: auto
tests: required
round: 1
---
<!--
The plan template (MIRAI). The developer agent fills it for one ticket; the orchestrator keeps
it in the store. mirai lint flags any line left word for word from this template.
- Frontmatter: acs lists every AC the plan must prove, the ticket's own and its covers_ac;
  tdd and tests are the ticket's effective values; round counts plan rounds.
- Your approval signs the frozen block (Intent, Boundaries, Edge cases), the Declared changes
  rows and the fields ticket, acs, risk, tdd, tests and round: an edit to any of them needs a
  new approval. The frozen block wins over anything written below it.
- Inside the frozen block, write only what should show: no HTML comments. Keep the two markers,
  with the end marker right before the next section.
  - Intent: one or two sentences each for the problem and the approach: what, not how.
  - Boundaries: "always" holds the rules every change keeps; "never" holds what is out of scope
    or forbidden.
  - Edge cases: one row per meaningful input or state, each with its expected result and its
    error handling.
- A new dependency in Declared changes makes the ticket high risk: set risk: high. Name its exact
  version; MIRAI installs it after your approval, before the build (unit 30b).
- Aim for about 900 to 1,600 tokens: boundaries and examples, not step-by-step instructions.
-->
# The plan for this ticket

<!-- frozen:start -->
## Intent

**Problem:** what is broken or missing, and why it matters.

**Approach:** what will change, at a high level.

## Boundaries

- Always: a rule every change keeps.
- Never: something out of scope or forbidden.

## Edge cases

| Case | Input or state | Expected | On error |
|---|---|---|---|
| The main path | the usual input | the usual result | no error expected |
<!-- frozen:end -->

## Code map

<!-- done when: every file the work touches or reads, with the functions or methods involved and how each changes: add, change, remove or read. A row that changes a manifest's install scripts (package.json scripts such as postinstall, or another always-stop key) makes the plan wait for the person whatever the preset, and the build stops at it: name the key in Symbols -->
| Path | Symbols | Change |
|---|---|---|
| `src/example.js` | `exampleFunction` | change |

## Reach

<!-- done when: one row per criterion of the ticket with Evidence screen or endpoint: how a person gets there from a screen that exists, its route, the user it is checked as, the data and permission that takes, and every file that makes each of these (in backticks: the router, the menu, the seeder), there already or added by a Code map row. A row you can't fill is a gap in the plan, never a note. With no such criterion, delete this section -->
| AC | Way in | Route | As | Needs | Made by |
|---|---|---|---|---|---|
| AC-PMT-1.1 | link "Things" in the main menu | `/things` | the demo user | none | `src/menu.js`, `src/routes.js` |

## Tasks

<!-- done when: one task per file where it can be, each with what to do and why -->
- [ ] `src/example.js`: what to do there, and why.

## Test list

<!-- done when: every AC in acs has a row; each row names the lowest level that really proves it, its Test ID: the test file's path from the repo root, never from the level's folder (frontend/src/test/x.test.ts, not src/test/x.test.ts; MIRAI gives the runner its own path), optionally ::<test name>, and its kind: red (fails first, by its check: a stub for each new symbol first; not with tdd: after), after (not with tdd: first; with tdd: auto, a new or changed symbol's after row reads "after: <why not red>"), or characterization (passes at baseline; its Symbol is one the Code map marks change). Without a test, the level is no-test: <reason>, with no Test ID or kind. One row per edge case where it can be. -->
| Test | Test ID | Symbol | AC | Level | Kind |
|---|---|---|---|---|---|
| exampleFunction keeps today's results | `tests/example.test.js` | `exampleFunction` | AC-PMT-1.1 | unit | characterization |

## QA needs

<!-- done when: one row per AC that QA can't check with the app's screens, the test levels and the existing QA commands (a date or time other than today, a scheduled job, an import, a state only a command makes): its AC, what state it needs, and a command like it, named, written to work on a copy outside the repo (copy what it changes to $(mktemp -d), run it there); or one row "none" -->
| AC | Needs | A command like |
|---|---|---|
| none | | |

## Declared changes

<!-- done when: every protected path the ticket touches (one exact file path each, no patterns), every new package it needs (Kind dependency, or dev-dependency for one only tests and tools use; Item <ecosystem>:<name>@<exact version>, such as npm:left-pad@1.3.0; npm and composer only; MIRAI installs exactly it once you approve) and every existing test file whose lines change or go (test-change, one exact path; adding new tests to a file isn't a change), each with why; or one row "none" -->
| Kind | Item | Why |
|---|---|---|
| none | | |

## Verification

<!-- done when: the commands that show the work is done, each with its expected result -->
- `npm test`: every test passes.

## Design notes

Not applicable — replace this line with the reasoning behind a non-obvious approach, or say why there is none.

## Technical note

<!-- done when: with tech-note.md in your inputs, one line "Relies on: D-1, D-3" naming the note's decisions this plan builds on, and one line "Departs from D-n: <why>" for each it goes against; with no technical note, delete this section -->
Relies on: D-1, the decision of the technical note this plan builds on.

## Implementation log

<!-- Append only, during the build: decisions, files touched, surprises. Empty at plan time. -->

## Change log

<!-- Append only, during review rounds: what a finding changed in this plan. Empty at plan time. -->

## Review triage log

<!-- Append only, on every review pass: each finding and what was done with it. Empty at plan time. -->
