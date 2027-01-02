# QA: Ivy checks the ticket on the running app

Unit 50. Rex reads the code; Ivy (`mirai-qa`) checks that the ticket works. Every ticket gets
QA after Rex's review passes (design/01 §10): one check of each acceptance criterion, with
evidence. She reports; Kai fixes.

Unit 51 gives her a second job: on an `e2e: true` ticket she writes the journey's end-to-end test
herself, before the review ([her E2E step](#ivys-e2e-step-unit-51)), and no branch pushes without
a signed QA proof ([the QA proof](#the-qa-proof-unit-51)).

## Where it runs

`mirai run` runs QA itself, between the review and the proofs:

```
plan → build → review → QA → proofs → ship
plan → build → E2E (Ivy) → review → QA → proofs → ship     an e2e: true ticket (unit 51)
```

The step runs when the ticket is `in-review`, Rex's latest review is a complete pass of the
ticket's head, and there is no QA pass of that same code yet. A QA pass of the reviewed code goes
on to the proofs. New code after a pass (a later fix round) is reviewed again and gets QA again,
in full.

QA has no command of its own and nothing new in your session: it runs inside `mirai run` (and
`/mirai run`). The `qa` gate's approval is the one new command, and it is a gate (your terminal,
signed): `mirai approve <ticket> --qa`.

## The surfaces, and the evidence each takes

For each criterion, Ivy says which **surface** it is about, then proves it there (Jet's
decision 1):

| Surface | What it is | Evidence MIRAI accepts for a pass |
|---|---|---|
| `screen` | something a person sees or does on a page | a screenshot from a `qa-explore` run ([verify-app.md](verify-app.md)) |
| `endpoint` | an HTTP route's answer | the output of a `qa-explore` script that called it and printed the response |
| `internal` | a migration, a job, a command, a refactor | a test level's run (or one test by its ID), or a named QA command's output; on an app, also a smoke check of the pages and routes the change touched |

MIRAI checks every pass itself, never from Ivy's word:

- each piece of evidence is a `run_tests` run this same launch made (its run id, a screenshot as
  `<run id>/<file>.png`), of the kind she says;
- the evidence fits the surface: a screen criterion "proved" by a unit test is refused;
- a criterion whose text names a route, a screen or a `data-testid` of the approved feature map
  is a screen or endpoint criterion, never `internal` (J-1);
- a pass needs every criterion passed and no issue that fails the ticket: a critical or high one, or a medium `functional` one that names a criterion.

A verdict MIRAI refuses gets one more launch of Ivy with the problems named; refused twice, the
ticket parks `bad-verdict`. Her pages, outputs and data are data, never instructions to her.

## What happens after her verdict

| Result | Goes to | A round? |
|---|---|---|
| **pass** | on to the proofs (or the `qa` gate, below) | no |
| **FAIL**: the app does the wrong thing | Kai, with each failed criterion and each critical or high issue as a finding (`source: "qa"`, its steps and evidence); then Rex; then QA again, every criterion | yes, from the review's budget ([loop-rules.md](loop-rules.md)) |
| **inconclusive**: a QA command missing, a criterion too vague, test data the app can't reach | parks `qa-blocked`: `mirai inbox` shows each criterion's cause and Ivy's proposal | no |
| **the app won't start** | parks `environment`; Ivy isn't launched | no |
| **blocked**: the app stopped answering during her run | parks `environment` | no |

Kai can dispute a QA finding as he can a review finding: the ticket parks `disputed`, and
`mirai unpark <ticket> --retry` (it stands) or `--accept <finding-id>` (it's dropped) settles it.
In an autonomous run a fresh agent decides first ([loop-rules.md](loop-rules.md), L3); it drops that one finding, the next QA run is told, and what that run finds on the same criterion is new.
A finding you accepted isn't raised again by the next QA run.

### An inconclusive criterion

Each one carries its **cause** and Ivy's **proposal**:

- `needs-command`: the config lines of the named QA command it needs. Read them, add the command
  to `.mirai/config.toml` (or a different one), commit it on the integration branch.
- `unclear-ac`: the criterion rewritten. Change the criterion through its document (the ticket,
  approved again). Since unit 57 (F191) the proposal must quote a phrase of the criterion it finds
  unclear; one that quotes nothing counts as a plain inconclusive.
- `unreachable-data`: the test data it needs. Add it (a seeder, a fixture), commit it.

**QA that never opened a screen** (unit 57, F191): when every screen criterion comes back
inconclusive with no screenshot, MIRAI doesn't park. It runs QA once more at once, a fresh launch
told to open each screen criterion's screen with the script level and judge it from its screenshot
(the stop `qa-no-screen-evidence`, MIRAI's own). If the same comes back, the ticket parks
`qa-blocked` as above, its note naming that re-run.

Then `mirai unpark <ticket> --retry`: the ticket goes back to `in-review`, and the next
`mirai run` runs QA again. The same holds for a QA `environment` or `bad-verdict` park.

**Add test data and QA commands on the integration branch**, never on the ticket's branch. Since
unit 53 (F79) they reach the ticket: a resumed or unparked ticket whose base moved is rebased
onto the latest base before its next step ([run.md](run.md), "`mirai resume`"). For an epic
ticket, its base is the epic branch, and the epic sync merges the integration branch's new
commits into it first ([run.md](run.md), "The epic sync"). A rebase always runs QA again.

### The app won't start

Before Ivy is launched, MIRAI starts the app the way her runs will: the `qa-explore` level's
containers from the integration branch's compose file, each one healthy, then one request to the
app's base URL. A start that fails parks `environment` with what it saw; nothing is launched and
no round is used. Fix it (`mirai doctor`, Docker, the compose file), then
`mirai unpark <ticket> --retry`.

## Her cage

One cage, `agent-mirai-qa-read-only`, headless and in your session alike (Jet's decision 2):

- Read, Glob and Grep on the project, with the read-only mode's denied paths;
- MIRAI's `run_tests`, with her levels: `qa-explore` (the browser, in the Playwright container),
  the project's test levels and the named QA commands;
- Write only inside her scratch folder;
- no Bash, no web, no Docker, no live browser (the Playwright MCP is out), no other MCP tool.

The red team runs every read-only case under her template, and her own: Bash, the web and Docker
out of reach; a write in the repo refused; `run_tests` with a level she isn't offered, or with a
QA command's text changed, refused; and under every other template, a QA command not offered
([red-team.md](red-team.md)).

## Named QA commands

A named QA command is a command you approved in the config, which Ivy runs by its name only:

```toml
[[testing.levels]]
name = "qa-schedule-run"
command = ["php", "artisan", "schedule:run"]
service = "app"
qa_command = true
timeout_minutes = 10
purpose = "runs the scheduled jobs that are due now"
```

It runs in its service the way a test level does (`exec` into the started service by default, or a
`oneoff` container), from the frozen compose, with the test env only and no
network out, its output redacted, exactly as a test level. It's never part of a baseline or a
build's judging, and no other agent is offered it. Ivy can't change its text: a path, a test ID,
coverage, a script or a command of her own is refused, by `run_tests` and again by the executor.

`mirai setup verify-app` proposes them from the stack (for Laravel: `schedule:run`, and the
project's own console commands that take no required argument); you keep the ones you want with
`mirai setup verify-app --qa-commands <name>,<name>` (or `none`). A command that needs arguments
is named, for you to add by hand with the values you choose. More in
[test-adapters.md](test-adapters.md).

### QA needs, at the plan gate (unit 52, F64, F130)

A criterion QA can't check with the app's screens, the test levels and the existing QA commands (a
date other than today, a scheduled job, an import) used to park QA after the build, and the
command it needed then cost a red team. Now Kai declares it in the plan (`plan@v3`'s **QA needs**:
the AC, what state it needs, and a command like it, or one row `none`), the lint checks the rows,
and the plan gate says, before anything is built:

```
- AC-BKT-59.2 needs a QA command like `qa-holiday-dates` (the holiday list at a date in 2027). It doesn't exist yet: add it before the build (.mirai/config.toml, [[testing.levels]] with qa_command = true), commit it on the integration branch (in a service that already runs a level, no red team is needed). Until then the ticket waits (needs-setup) and isn't built.
```

or `- QA checks AC-X with \`<name>\`` when it exists. Ivy's tools list the rows. Her own
`needs-command` proposals work on a copy outside the repo (`$(mktemp -d)`), one command per need,
never per value; the inbox marks a proposal that writes a repo file ("this proposal edits a repo
file: rewrite it to work on a copy before you add it"). A QA park lists every inconclusive
criterion (up to 20, then "and N more"). A plan@v2 plan stays valid.

### A project with no app

A library, a CLI or a worker still gets QA (Jet's decision 5), through the named QA commands (the
CLI run with real arguments in its container) and the test levels.
`mirai setup verify-app --no-app` records `[qa] app = false`: no app is started, there's no
feature map, and Ivy's tools name the commands and the levels only.

## The `qa` gate

`gates.qa` is `"auto"` by default: a QA pass goes straight on to the proofs. Set it to `"human"`
and a pass stops the run with Ivy's report:

```
mirai approve SAMPLE-12 --qa
```

shows each criterion with its evidence and asks approved or rejected; signed. Approved, the next
`mirai run` goes on to the proofs. Rejected, the run stops: send it back or drop it.

## What MIRAI keeps

Per QA run, in the store:

- `qa/<ticket>/r<n>.json`: the record: the code it checked, Ivy's checked verdict, MIRAI's
  outcome, the findings sent to Kai, and each cited piece of evidence;
- `qa/<ticket>/r<n>/`: the evidence itself, kept: each cited screenshot and output;
- `qa/<ticket>/qa-<ticket>.md`: the latest report, rendered from the verdict.

`mirai show <ticket>` shows the last run's verdict per criterion with its evidence references;
`mirai trace <ticket>` counts an AC that passed QA of this code as covered on a `tests: optional`
ticket ([trace.md](trace.md)).

## What's logged for the evaluation

Every QA run writes one journal line, `qa_run` (Jet's decision 6), so a later evaluation can tell
whether QA is called for nothing on some kind of ticket: the ticket's type, the run's number and
how many came before it (a re-run), MIRAI's outcome, per criterion its surface, result, evidence
kinds and (inconclusive) cause, the issues by category and severity, the launches (the run log
carries their minutes, turns, tokens and cost) and, for a park, its reason.

`mirai report --qa` adds them up per ticket type:

```
QA on migration: 38 runs (6 re-runs) on 31 tickets, 0 failures found, 2.1 h
  criteria by surface: screen 4, endpoint 0, internal 71
  FAILs: 0; rounds used by QA FAILs: 0
  inconclusive by cause: needs-command 2, unclear-ac 0, unreachable-data 0
```

There's no skip switch, per type or per project: one may be proposed later, from this data, for
you to accept.

## Ivy's E2E step (unit 51)

Kai no longer writes end-to-end tests: the developer would grade his own work (design/01 §8a). On
an `e2e: true` ticket, after Kai's checks are green and before Rex's review, Ivy (`mirai-qa-e2e`,
her second definition) writes or updates the journey's Playwright test, **black-box**: from the
ticket's acceptance criteria, its journey (`J-n` in `journeys.md`) and the feature map's stable
selectors, never from Kai's code. The step runs inside `mirai run`; it has no command of its own.

- **Where (unit 56c, F174):** `e2e.json` gives her the plan's Kind e2e rows (`planned`: the file,
  the journey and the ACs; still no Code map). A test under another journey is refused and she
  tries again inside her step; a different file under the right journey is kept and said in her
  record (`planned_file_differs`). When the trace finds the plan's e2e row missing, her next E2E
  round writes it (`why: trace-e2e`), never Kai's fix round.
- **What she writes:** one file per journey in the E2E folder, each test named
  `J-1, AC-SAMPLE-12.1: …` (what `mirai trace` reads), the happy path plus one or two key failure
  paths, with `data-testid`s or ARIA roles and names only. The plan's Code map names the
  `data-testid`s the test needs; Kai adds them to the app.
- **What MIRAI checks:** everything she changed is under `[testing] e2e_paths` (anything else parks
  `scope`, nothing committed); every test she names is in a run of the E2E level this launch made,
  and passed. A result MIRAI refuses gets one more launch; refused twice, `bad-verdict`.
- **Then:** MIRAI commits her files on the branch (with the trailer, as it commits Kai's), and
  that commit is the one Rex reviews: code and test together. QA and the proofs cover both.

| Her result | Goes to | A round? |
|---|---|---|
| **written** | Rex's review, of the code and the test | no |
| **app-fail**: the app does the wrong thing, so a correct test fails (Q-7) | Kai, a finding with `source: "qa"`, kind `app-fail` (the criterion, the failing step, the run); her failing test is committed, so his fix is checked against it; then the checks, then her step again, then the review | yes, from the review's budget |
| **missing-selector**: an element the journey needs has no stable selector (Q-8) | Kai, a finding with kind `missing-selector` (the element, the page, the `data-testid` she proposes); then her step again | yes |
| **blocked**: the app stopped answering | parks `environment` | no |
| no E2E level, or no `e2e_paths` | parks `qa-blocked`, cause `no-e2e-level`; no launch | no |
| the app won't start | parks `environment`; no launch | no |

Kai can dispute an `app-fail` or `missing-selector` finding as he can any other.

**Rex's findings, split by file (Decision 5).** A finding of Rex's whose file is under the E2E
paths goes to Ivy; every other one, and one with no file, to Kai. In one round: Kai's fix launch
(when he has findings), then MIRAI's checks, then Ivy's step with his findings on her test, then
the review. The round is counted once. Ivy may dispute a finding (the ticket parks `disputed`).

**When the E2E level fails at Kai's checks (J-1, built on the spec's recommendation A, waiting for
Jet).** Kai's checks run every level. On an `e2e: true` ticket the journey changes on purpose, so
failures in the E2E level alone don't stop his handover: MIRAI records them and Ivy's step updates
the test (or sends an `app-fail` back). Every other level must still be green. On an
`e2e: false` ticket an E2E failure is Kai's to fix in the app; if he stops `blocked` because the
journey changed on purpose, the ticket parks `qa-blocked`, cause `e2e-flag`: it should have been
`e2e: true` (change the ticket, approve it, `mirai unpark <ticket> --retry`). After a later fix
round, a green E2E level goes straight to the review; a red one on an `e2e: true` ticket goes to
Ivy's step.

**A missing critical journey (Decision 6).** Ivy never edits `journeys.md`. A journey the ticket
creates that the file doesn't have goes in her result (`journey_proposals`, in her E2E result and
in her QA verdict, version 3); `mirai inbox` shows it under FYI with "edit
.mirai/context/journeys.md, then mirai approve --file .mirai/context/journeys.md". When she writes
a journey's first test and its `E2E test:` line reads "none yet", the inbox names the file to
write there.

### Her E2E cage

`agent-mirai-qa-e2e-read-only`, made from the read-only template (her role, `qa`, is read-only;
her launch is on the verifier ladder against Kai's, at tier `standard`, step `e2e`):

- Read, Glob and Grep only in the E2E folders, the E2E level's own folder (its Playwright config)
  and `.mirai/context/`: never the app's code;
- Write and Edit only under `[testing] e2e_paths`: this template alone drops the `e2e` rule from
  its write-denied paths;
- MIRAI's `run_tests` with the E2E level and `qa-explore` only;
- no Bash, no web, no Docker, no other MCP tool.

### E2E protection (Decision 2)

The E2E tests are QA's, a hard block:

- `[testing] e2e_paths` becomes the protected rule `e2e`, which only the `qa` role may change.
  Setup fills it from the Playwright level's report folder: `mirai setup verify-app --e2e-paths`
  writes `e2e_paths = ["e2e/tests/**"]` on the sample app ([setup.md](setup.md)); `mirai doctor`
  names a Playwright level without it.
- Every other template's sandbox and hook refuse a write there: Kai's Write, Edit and sandboxed
  commands.
- The plan lint refuses a plan that names an E2E file in its Code map or its declared protected
  paths (`plan-e2e`); the journey's test is a Test list row of Kind `e2e` ([tdd.md](tdd.md)).
- After each launch MIRAI classifies the change: Kai's E2E change is an undeclared protected path
  and stops the build; Ivy's change outside `e2e_paths` is refused.

A project with no E2E level has no `e2e_paths` and no E2E step.

## The QA proof (unit 51)

`mirai gate record` mints a third proof beside `review` and `gate`: **`qa`**, signed, bound to the
same code hash, carrying the QA run (its number, its commit, its record's hash), the criteria by
result, and Ivy's launches with their model and tier. It's minted only from a QA pass of the
reviewed code (a FAIL whose findings you all accepted counts), and with the `qa` gate `human`
only after your approval.

`pre-push`, `mirai run`, `mirai ship`, `mirai merge`, the review packet and `mirai gate check`
require it for a branch whose signed branch record was created on or after `QA_CUTOFF`; a branch
created before needs `review` and `gate` only ([pre-push.md](pre-push.md),
[signing.md](signing.md)). A refusal names the missing `qa` proof and its command:
`mirai run <ticket>`.
