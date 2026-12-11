# Running a ticket: `mirai run`, `mirai resume`, `mirai show`

`mirai run <ticket>` takes one ticket from wherever it is to its merge request (MR). It stops only where you're needed (unit 28). Each step is the same command you'd type yourself (`plan`, `build`, `fix`, `review`, `gate record`, `ship`); the run only chains them.

```
mirai run SAMPLE-1             # plans, then stops: "approve the plan: mirai approve SAMPLE-1 --plan"
mirai approve SAMPLE-1 --plan  # yours, in a terminal
mirai run SAMPLE-1             # build → tests → fix rounds → review → QA → proofs → MR
```

The next step is read from the ticket every time, never remembered. So running `mirai run SAMPLE-1` again after any stop, or a crash, is the same command.

## The order

| The ticket | What the run does |
|---|---|
| `ready-for-dev` (also after a rejected plan or a re-plan) | plans, then stops at the plan gate |
| `in-progress`, its plan waiting for you | stops: `mirai approve <ticket> --plan` |
| `in-progress`, plan approved, no build yet | records the baseline if `main` moved, then builds (with red rows: red, MIRAI's red check, then green; see [tdd.md](tdd.md)) |
| `in-progress` after failing checks or review changes | fix rounds |
| `in-review`, no passed review of this code | Rex reviews |
| `in-review`, review passed, no QA pass of this code | Ivy's QA ([qa.md](qa.md)): a pass goes on; a FAIL goes back to Kai's fix round; an inconclusive criterion or the app down parks |
| `in-review`, QA passed, `gates.qa = "human"` | stops: `mirai approve <ticket> --qa` |
| `in-review`, review and QA passed | signs the proofs, or stops (your session, with no machine key) |
| `in-review`, proofs valid at the head | ships: pushes and opens the MR |
| `built` (an MR with valid proofs at its head) | nothing: prints the MR |
| `blocked` | stops with the parking note and `mirai unpark <ticket> --retry` |
| `draft`, `dropped`, `done`, `waiting` | refused, with why |
| merged into the integration branch (`mr_merged`, unit 51i) | nothing: "done, merged as <commit>", exit 0; `Next:` names the next ticket |

**An investigation** (a ticket that runs as `investigation`, unit 42b) has no plan, build or MR.
`ready-for-dev`, the run investigates it, as `mirai investigate <ticket>` does: the web launch when
the ticket says `web: true`, then the code launch, then the finding written into the ticket and
committed on your current branch. It then stops at `in-review`, waiting for your choice:
`mirai investigate <ticket> --decide`. `mirai plan` on one says to use `mirai investigate`. See
[tickets.md](tickets.md), "Running an investigation".

**Where it starts:** on the integration branch with a clean tree, or on the ticket's own branch. The build step makes the ticket's branch, named by `[git] branch_pattern` (default `feature/{ticket}-{slug}`). After the MR, the run goes back to the integration branch. After any other stop, it stays where it is, and says which branch you're on.

**Every plan waits for you.** There's no automatic approval until the autonomous preset (unit 55, with row 29b's machine key), whatever `[gates] plan` says.

**New packages (unit 30b):** a plan that declares packages installs them right after your plan
approval, before the build: one MIRAI commit with the manifest and lock, and the ticket's own image
(`<image>:mirai-<ticket>`), named in the run's output. A big or odd install parks the ticket
(`deps-review`). See `docs/agents.md`.

## Where it stops

Each stop says what to do, and ends with one `Next:` line naming the exact command, in your
session's form and your terminal's where both exist (unit 51f; gates are the terminal's only):

```
Next: in your session: /mirai run SAMPLE-1 · in your terminal: mirai run SAMPLE-1
```

Ticket commands (`plan`, `build`, `fix`, `review`, `ship`, `show`, `approve`, …) end with it too,
from the ticket's state, and so does a refusal that names a command. The stops:

- **Before it starts** (unit 47): `mirai run` and `mirai resume` first run doctor's night checks, without its smoke launch (about 2 seconds, no launch). A red one, such as a stale red team or a run already holding the run lock, stops the run before it takes the lock, with doctor's fix (exit 4). See [doctor.md](doctor.md), "Before every run".
- **A gate:** the plan approval; the QA pass when `gates.qa` is `"human"` (`mirai approve <ticket> --qa`); or, from your session with no machine key, the proofs.
- **A park** (the loop guard, a bad plan): the reason, then `mirai unpark <ticket> --retry` (a disputed finding: `--accept <finding-id>`).
- **Needs you:** a protected path, a step MIRAI couldn't judge, a failing gate.
- **The baseline:** a new known failure on the integration branch (`baseline-grew`) or an incomplete baseline. A test that was flaky before and passed first time is carried over, not new.
- **The breaker:** `loop.breaker` environment faults in a row (2 by default, unit 52). A single fault waits 60 seconds, checks again (Docker, the login, the disk) and runs the step again; the stop names the fault's code and its fix in one line, and `mirai resume` goes on. See "Environment faults" below.
- **A mistyped ticket key** (unit 52, F131): a key MIRAI has no status for is refused before anything starts ("BKT-95 isn't a ticket MIRAI knows"), with the keys it does know; no run is started, so none is left stopped.
- **The battery** (unit 52): under 20% on battery, the run stops before the next step (`power`); plug in, then `mirai resume`.
- **A usage limit** it can't wait out (below), or Ctrl-C.
- **A Claude Code move that waited too long** (unit 18h): a new ticket (no agent launch yet) doesn't start once a newer one has waited more than 7 days, while a ticket in flight goes on (unit 51n: no per-ticket pin); the line names what to read or run (see [red-team.md](red-team.md)). Before that, a ticket's start may run the red team on the newer one first, with your consent (`[claude_code] move = "auto"`), and the run's last lines say what's waiting.

The exit code: 0 for the MR, 5 for a gate or a stop for you, 4 for a park or a refusal (such as no `origin` remote, or a closed MR), 130 for Ctrl-C.

## Usage limits

Before the first launch, if your usage reading is older than `usage.stale_hours` (12), one Haiku launch with no tools reads it.

At a **5-hour limit**, the run waits for the reset and continues by itself:

```
paused: usage limit until 14:05 (in 2 h 10 min). Ctrl-C stops; mirai resume continues later
```

The cut launch doesn't use up a round. A **weekly limit** stops the run. Your settings:

| Setting | Where | What | Default |
|---|---|---|---|
| `run.on_limit` | project or personal | `"wait"` or `"stop"` at the 5-hour limit | `"wait"` |
| `run.max_wait_minutes` | project or personal | the longest wait; past it, the run stops | 300 |
| `run.stop_by` | project or personal | a clock time ("06:30") after which a wait stops instead | none |
| `usage.stale_hours` | your global file | how old a usage reading may be | 12 |
| `usage.night_max`, `week_max`, `reserve` | your global file | how much MIRAI may use, and leaves for you | 15 / 60 / 40 |
| `loop.rounds`, `rounds_high_risk` | project | fix rounds per ticket | 2 / 3 |
| `loop.breaker` | project | environment faults in a row before the run stops | 2 |

Your Mac doesn't sleep during a run: MIRAI runs `caffeinate -i -w <its pid>`, which ends with the run. You never type `caffeinate` yourself (unit 52): `mirai run`, `mirai resume`, `mirai redteam run` and `mirai baseline` all keep the Mac awake.

## Environment faults (unit 52)

A fault of the machine, not of the code: it never parks a ticket and never uses a round. Each has a
code, and its fix is one line:

| Code | What | Fix |
|---|---|---|
| `docker-down` | Docker doesn't answer | start Docker Desktop; then `mirai resume` |
| `stack-down` | the app's containers won't start | the service and its last log lines, then `docker compose logs <service>`; fix it, commit, `mirai resume` |
| `no-image` | a test image isn't built | `docker compose build <service>`; then `mirai resume` |
| `disk-full` | Docker's disk or yours is full | `docker system prune` (the space it frees is named); then `mirai resume` |
| `api` | Claude's API failed (429, 5xx, overloaded, a connection lost mid-reply) | wait; `mirai resume` |
| `login` | the login token was refused | `mirai login`; then `mirai resume` |
| `launch`, `machine` | a launch or a machine check failed | the error's own line; then `mirai resume` |
| `sleep` | the Mac slept and Docker didn't come back | start Docker Desktop; then `mirai resume` |

- **One fault:** the run waits 60 seconds (in 30-second steps, so Ctrl-C works), checks again and runs the step again. A good step resets the count; `loop.breaker` faults in a row (2) stop the run.
- **Claude's API:** it waits longer, 1, 4 and then 15 minutes (±20%), never past `run.stop_by`. A launch the API cut short after the agent worked keeps its round, and its edits are saved as a patch in the store (`tickets/<T>/cut-short/<launch>.patch`, named by `mirai show`), so the tree is clean for the next try; a launch that changed nothing gives its round back.
- **Several tickets** (`mirai run A B C`): a fault in one ticket's preflight counts toward the breaker and the run goes on to the next; the stop lists the tickets not started, as they were.
- **Sleep:** after the Mac wakes, the run waits up to 3 minutes for Docker, notes the gap in the run log (`wake_gap`) and goes on; if Docker doesn't come back, it stops with `sleep`.
- **On battery:** the run starts with a note ("on battery (64%): …"); under 20% it doesn't start, or stops before the next step.
- **A newer or older copy:** when the `mirai` on your PATH and the project's copy differ, the run prints one note saying which to update (`mirai --version` shows both).

## From your session

`/mirai run SAMPLE-1`, `/mirai resume` and `/mirai show SAMPLE-1` work in your Claude Code session too. From the session, the run stops before the proofs, unless the machine key is set up (`mirai key new --machine`, unit 29b). Without it, your key signs them in your terminal only. The stop says:

```
in your terminal: mirai gate record SAMPLE-1; then /mirai run SAMPLE-1
```

`/mirai gate record` from the session prints that command and runs nothing, as every gate does.

## `mirai resume`

Continues your last run. It first says what was in progress, what's parked and what waits for you. A run whose process is gone (a crash, a restart) is taken over: its agent is ended if it's still there. Then the same ticket goes on from where it is. **Round counters and budgets are never reset.**

- After a crash with uncommitted changes in the tree, the run stops and names `mirai discard <ticket>` (your typed confirmation): the half-finished step goes back to its checkpoint, then `mirai resume`.
- Moving the run from stopped to running is yours: signed from your terminal, or, from your session, confirmed by the request the store holds. The journal's `run_resumed` line says which.
- `mirai resume --abandon` gives the run up. While a stopped run is open, `mirai run` of another ticket says to resume it or give it up.
- **A run stopped only at an approval doesn't block** (unit 51k, pilot F112): when its ticket waits at the plan gate or the QA gate, `mirai run <another ticket>` goes ahead. The waiting ticket keeps its state; after your approval, `mirai run <it>` continues it.

## `mirai status`: every ticket, by initiative, and the next one (unit 51i)

`mirai status` (or `/mirai status`) lists the tickets grouped by initiative, each group with how
many are done, lone tickets last under "No initiative". `--initiatives` prints only the groups.
It ends with one line:

```text
Next ticket: BKT-55 (ready, blocks 2): mirai run BKT-55
```

In order: a stopped run (it blocks every other run unless it waits at an approval: `mirai resume`, or `--abandon`); a ticket in
flight (`in-progress`, `in-review`, `built`, `blocked`), with its own next command; the first ready
ticket in the run's pick order; else the first draft whose `after` tickets are done, with its
approval command (an epic's approval doesn't approve its tickets one by one).

**A lone ticket not on the integration branch yet (unit 51j).** A ready lone ticket whose file
isn't on your integration branch can't run (the plan reads it from there), so its next command is
`mirai docs publish <KEY>`, then `mirai docs merge <KEY>` ([documents.md](documents.md), "To the
integration branch"); `mirai run`'s refusal names the same two.

## Gate stops: one block (unit 51i)

A run stopped at the plan gate (or the QA gate) prints one block: what it is, what to read (a link
you can click), what to check (from the plan: the test rows and criteria, the files it may change,
a red test in a file the code also edits, no red test at all, a test-only plan, a departure), when
to approve, the commands one per line with what you should see, and what happens next. Since unit
51k it also shows your last note on the ticket's plans (a rejection's or an unpark's line), so you
can see whether the plan follows it. When you reject, MIRAI says the next plan reads your line as
its instructions, and after a red-lock stop it suggests the line (Enter takes it).

After a build stopped by the red lock and then discarded, `Next:` and `mirai status` name
`mirai approve <ticket> --plan` (a re-plan), not `mirai run`, while the plan is the one that build
used (unit 51k, pilot F109).

`mirai drop <ticket>` (unit 51i) works on an `in-progress` ticket too; it gives up a
stopped run of that ticket, and leaves its branch.

## `mirai show <ticket>`

The ticket's page, from MIRAI's store; nothing of it is committed, and showing it writes nothing:

```
PMT-31: Renaming a team hides its members          built · MR https://…/pull/7
  branch feature/PMT-31-… at 3f2a91c · proofs valid at head · normal risk

Plan       round 1, approved by you 2026-11-12 10:41 (k-eea7…)
Build      handed-over 2026-11-12 10:58 · tests: unit pass, feature pass
Review 1   PASS · 1 follow-up
MR         open https://…/pull/7
Rounds     0 of 2 used · re-plans 0 of 1 · no parks
Usage      41 turns · 1.2 M tokens · 19 min
Parked     —
Feedback   —
QA         not yet (unit 51)
```

A plan parked `bad-plan` lists its lint problems under `Parked`: the first 5, or all of them, with their hints, with `--full`. So you can judge the plan, and `--full` prints it whole. `mirai unpark <ticket> --retry` sends it back to `ready-for-dev`, and your note goes to the re-plan.

Every park names the command that moves it on (unit 30c):

| Park | Next command |
|---|---|
| `deps-review` | `--accept-deps` |
| `disputed` | `--retry` or `--accept <finding-id>` |
| `bad-plan` | `--retry`, back to a re-plan |
| the loop guard's (`cap`, `repeat`, `no-progress`) | `mirai drop`, until unit 46 grants rounds |
| every other park | `--retry` |

The `Rounds` line counts parks by reason.

**Line endings** (unit 30c): an agent's editor writes LF. So a CRLF file it changed is given its CRLF back before MIRAI's checks, and the commit names it. A file with mixed endings is left as it is and named.

`--full` adds every finding's text, the plan and the parking note whole; `--json` is for scripts.

`Feedback` lists your feedback on the ticket (`mirai feedback`, unit 29a).

## The run's report

When a run ends, MIRAI saves its report in the store (`reports/<run-id>.md` and `.json`): each ticket the run touched with its whole path so far, its usage and limit share, the MR and the red team's state. Each investigation the run ran, at night too, has a line under "Investigations": its key, the first sentence of its answer (or why it failed), and the command to choose what it leads to:

```
- PMT-14: The Starter plan sends up to 3,000 emails a day. Choose what it leads to: mirai investigate PMT-14 --decide
```
 `mirai report` prints the last one; see `docs/report.md`.
