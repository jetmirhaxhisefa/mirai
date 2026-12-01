# QA: Ivy checks the ticket on the running app

Unit 50. Rex reads the code; Ivy (`mirai-qa`) checks that the ticket works. Every ticket gets
QA after Rex's review passes (design/01 §10): one check of each acceptance criterion, with
evidence. She reports; Kai fixes.

## Where it runs

`mirai run` runs QA itself, between the review and the proofs:

```
plan → build → review → QA → proofs → ship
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
- a pass needs every criterion passed and no critical or high issue.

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
A finding you accepted isn't raised again by the next QA run.

### An inconclusive criterion

Each one carries its **cause** and Ivy's **proposal**:

- `needs-command`: the config lines of the named QA command it needs. Read them, add the command
  to `.mirai/config.toml` (or a different one), commit it on the integration branch.
- `unclear-ac`: the criterion rewritten. Change the criterion through its document (the ticket,
  approved again).
- `unreachable-data`: the test data it needs. Add it (a seeder, a fixture), commit it.

Then `mirai unpark <ticket> --retry`: the ticket goes back to `in-review`, and the next
`mirai run` runs QA again. The same holds for a QA `environment` or `bad-verdict` park.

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

Not here yet: writing end-to-end tests before review, E2E protection and the QA proof that
`pre-push` requires (unit 51).
