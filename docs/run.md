# Running a ticket: `mirai run`, `mirai resume`, `mirai show`

`mirai run <ticket>` takes one ticket from wherever it is to its merge request (MR). It stops only where you're needed (unit 28). Each step is the same command you'd type yourself (`plan`, `build`, `fix`, `review`, `gate record`, `ship`); the run only chains them.

```
mirai run SAMPLE-1             # plans, then stops: "approve the plan: mirai approve SAMPLE-1 --plan"
mirai approve SAMPLE-1 --plan  # yours, in a terminal
mirai run SAMPLE-1             # build → tests → fix rounds → review → QA → proofs → MR
```

The next step is read from the ticket every time, never remembered. So running `mirai run SAMPLE-1` again after any stop, or a crash, is the same command.

## A queue: epics, several tickets, or `--all` (unit 55)

```
mirai run --plan SAMPLE-E1      # what a run would do; starts nothing, writes nothing
mirai run SAMPLE-E1             # the epic's tickets, in the pick order
mirai run SAMPLE-E1 SAMPLE-95   # E1's tickets, then SAMPLE-95
mirai run --all --autonomous    # every ready ticket of the project (--all needs --autonomous)
```

**Supervised or autonomous, per run (unit 58i).** Autonomy is a licence: your signed opt-in plus the
project's `autonomous_allowed` ([autonomous.md](autonomous.md)). Each run then picks its mode:

| Form | Mode |
|---|---|
| `mirai run <epic>` | autonomous when you hold the licence; `--supervised` makes it supervised |
| `mirai run <ticket>` | supervised; `--autonomous` makes it autonomous |
| `mirai run t1 t2 --autonomous` | autonomous (without the flag: supervised) |
| `mirai run --all --autonomous` | `--all` needs `--autonomous` (or `--plan`) |

`--autonomous` without the licence refuses the run with what is missing. `--autonomous` and
`--supervised` together refuse it. `mirai plan <ticket>` outside a run is supervised. An automatic
approval names the run that made it.

One ticket alone runs as above. Anything else is a **queue run**: exactly the named items, in the order named (an epic's tickets in its pick order: `after`, priority, `order`, approval date). `--all` takes every ready ticket, epics and lone tickets; a tie goes to the epic of the ticket that ended last, so an epic reaches its MR sooner. A name that is neither a ticket nor an epic refuses the run before anything starts.

- **It re-picks.** After each ticket ends, the run asks for the next ready one. An epic's next ticket becomes ready when the one before it lands, in the same run. A ticket runs at most once per run unless it moved on and is ready again.
- **A ticket that needs you waits; the run moves on.** A plan waiting for your approval, a QA gate, a park or a land that needs you stops that ticket, and the next one runs. A waiting plan doesn't hold its epic: its siblings that don't come `after` it still run.
- **Every stop has a scope (unit 58i).** One closed table (`src/run/scope.js`) says what a stop is. See "A queue run's stops: pause, park, wait" below.
- **Skips.** A ticket another laptop has in flight (`epic-busy`, `ticket-busy`), an epic blocked by a sync conflict (`epic-blocked`), or, after the host refused merge commits once, another epic's ticket (`merge-method`), is skipped with the words, and asked again after each ticket that ends. A ticket another laptop already built and landed (its MIRAI commits are on the epic branch or the integration branch, and this laptop has no branch of it) is skipped once, `landed-elsewhere`, and not asked again: `mirai drop <ticket>` takes it off this laptop.
- **Tickets you haven't approved yet** are named before the first launch: "approve them now or the run skips them".

### When a queue stops

| Reason | What |
|---|---|
| `nothing-ready` | nothing left to take (the normal end) |
| `usage-reserve`, `usage-week-max`, `usage-night-max` | the next ticket would pass your usage caps (checked before each ticket) |
| `waiting` | only waits were left, and nothing changed for `run.idle_hours` (unit 58i); the queue is kept |
| `paused-out` | a pause for you: a stale red team, a baseline that grew, no machine key, a usage cap past its window, the breaker, or the same unknown stop twice (unit 58i). `stop_code` keeps the cause; `mirai resume` goes on |
| `breaker` | `loop.breaker` environment faults in a row (a list of named tickets; a queue pauses: `paused-out`) |
| `max-hours` | `run.max_hours` hours since the run started (checked between steps, never inside a launch) |
| `redteam-stale` | a launch was refused: the red team is stale for the current versions. `mirai redteam run --kept` in your terminal, then `mirai resume` |
| `error` | the config, the store or its journal, trust, a key or the disk is broken, or MIRAI itself failed between tickets. The run stops at once and no ticket parks: `mirai doctor`, then `mirai resume` |
| `interrupted`, `limit`, `refused`, `fault`, `power` | Ctrl-C, a weekly limit, a refusal, a fault the breaker stopped on, battery |

### A queue run's stops: pause, park, wait (unit 58i)

A queue run (an epic, several tickets, `--all`) settles each stop by its scope:

| Scope | What happens | Examples |
|---|---|---|
| **run** | The run **pauses**. No ticket parks; the ticket keeps its step. MIRAI checks the cause and goes on by itself. | Docker down, battery, the host's login, the network (checked every 2 min); a usage window (checked at its reset, else every 30 min) |
| **run, manual** | The run pauses and ends `paused-out` with the command. Nothing parks. | a stale red team (`mirai redteam run --kept`), a baseline that grew, no machine key |
| **ticket** | The ticket **parks** with its own code. Its `after:` chain waits; the other tickets go on. | inputs too large, a bad plan, a refusal about the ticket, a product question |
| **gate** | The ticket **waits** for you; the run goes on. | a plan approval, QA, the proofs |
| **unknown** | The ticket parks (`unknown`, the code kept). MIRAI tries one ticket outside its `after:` chain. The same code again: that ticket keeps its state and the run pauses for you. Anything else: the run goes on. | a code no table knows; an unexpected error in a ticket's step (`unexpected-error`; its text and stack are kept in the store only, `tickets/<ticket>/crash.txt`) |

A list of named tickets (`mirai run t1 t2`) keeps the older rule: a ticket that stops ends its own
part, and the breaker ends the run.

**The run stays alive.** With nothing ready and only waits left, the run is `waiting`. It picks up
an approval or an unpark within 30 seconds, from your terminal or `mirai inbox`, and goes on with no
second command. It is bounded by `run.max_hours` and `run.idle_hours` (1 to 72, 24 by default): past
it, the run ends `waiting` and the queue is kept. A run you start meanwhile asks the waiting run to
step aside (same repository only), and it ends within 30 seconds. A paused run does the same (58j).

**`mirai stop` ends a run (unit 58j),** from your terminal or as `/mirai stop` in your session, with no
key: stopping approves nothing. The run ends after the step it is at (within 30 seconds when it waits
or is paused), as Ctrl-C in its terminal would: `interrupted`, with its report, and `mirai resume`
continues it. A start that is still recording its baseline ends at once: there is no run yet. `mirai stop --now` ends the agent that is working too; its step runs again after the
resume.

**Plans wait together.** When two or more plans wait, the session's run status and run end show one
block: each plan's ticket, risk, why it waits and its declared changes, then one command, `mirai
inbox` (one key unlock).

The run log has the record: `run_paused`, `run_resumed`, `queue_park`, `queue_waiting`,
`queue_woke`, `unknown_probe`, `run_set_aside`; `run_finished` gains `stop_scope`, `stop_rule` and
`stop_next`. `mirai report` prints the same record.

Each queue run ends with its report's text view (unit 56, [report.md](report.md)): the header, what needs you (one line and its command each; tickets that already waited before the run started are listed too, marked "from before this run"), what's ready to merge, the rest, one `Next:` line and the page's link. The run log's `run_finished` line has `stop_reason`.

### Before a queue starts

`mirai run` of a queue checks the whole queue first, before the run lock: every name exists; with autonomy on, or an epic in the queue, the machine key is on this laptop and on the integration branch; then `mirai doctor --unattended` (the strict bundle, the red team, the merge gate, Docker, the other night checks, the host's merge method when the queue may take an epic ticket, then one smoke launch). A red item refuses the start with its fix. Once the checks pass and before the smoke launch, MIRAI records the integration branch's baseline when its commit has none or an incomplete one (unit 58j: every docs merge makes a new commit), from whichever branch you are on, with a clean tree; new known failures, or a level that still can't be judged, refuse the start. So do failures with no earlier baseline to compare with: MIRAI never signs the first ones as known; look at them, then `mirai baseline`. Meanwhile the checkout is on no branch, and then back where it was; after a kill, the next run puts it back, or stops when it holds commits of yours that no branch has. Ctrl-C, or `mirai stop`, ends the recording and the start: nothing is signed. 52's per-ticket preflight still runs before each ticket.

### Any time

Nothing decides by the time of day: a run at 14:00 and one at 03:00 do the same. `run.max_hours` (1 to 72, a duration from the run's start) is the only time limit; `run.stop_by` is gone (a config error that names `run.max_hours`).

### Who answers a wait

A plan waiting on your laptop is approved on your laptop: plans and approvals live in each laptop's store. `mirai status` on a colleague's laptop says nothing of your waits. Who may approve whose plan is not in the MVP (P09).

Automatic plan approval: [autonomous.md](autonomous.md). Notifications when a run ends or a ticket waits: [notify.md](notify.md).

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
| `in-review`, proofs valid at the head | ships: pushes and opens the MR (an epic ticket's MR targets its epic branch, unit 53) |
| `built` (an MR with valid proofs at its head) | a direct or lone ticket: nothing, prints the MR. An epic ticket: MIRAI lands it in the epic branch, or rebases it first when the epic tip moved (below, "An epic's tickets") |
| `integrated` (landed in its epic branch) | nothing: the epic's MR is yours (`mirai review-mr <EPIC>`) |
| `blocked` | stops with the parking note and `mirai unpark <ticket> --retry` |
| `draft`, `dropped`, `done`, `waiting` | refused, with why |
| merged into the integration branch (`mr_merged`, unit 51i) | nothing: "done, merged as <commit>", exit 0; `Next:` names the next ticket |

**An investigation** (a ticket that runs as `investigation`, unit 42b) has no plan, build or MR.
`ready-for-dev`, the run investigates it, as `mirai investigate <ticket>` does: the web launch when
the ticket says `web: true`, then the code launch, then the finding written into the ticket and
committed on your current branch. It then stops at `in-review`, waiting for your choice:
`mirai investigate <ticket> --decide`. `mirai plan` on one says to use `mirai investigate`. See
[tickets.md](tickets.md), "Running an investigation".

**Where it starts:** on the integration branch, or on the ticket's own branch. MIRAI goes there itself (unit 53, F82); you never type `git switch` or `git pull` before a run. Before `mirai run`, `mirai resume` and each ticket of a queue:

- a ticket in flight goes to its own branch (a switch only; nothing is fetched);
- any other ticket starts on the integration branch: MIRAI fetches it from `origin` (and, for an epic ticket, its epic branch) through the host's credential helper, as `mirai merge` does, switches to it, and fast-forwards it when it is behind. One note says so: `switched from feature-x to mirai/pilot and brought it up to date (3 new commits)`.
- the start itself (an epic's too) first brings an integration branch that is behind `origin`'s up to date, as after MIRAI merged your documents on the host (`note: brought mirai/pilot up to date (2 new commits)`): a fast-forward only, never a force or a merge commit (unit 58j).
- **Nothing moves** when the tree has changes (`3 uncommitted changes: modified: backend/…/HolidayController.php, untracked: x.txt (and 1 more): commit or stash them, then run it again`), when your integration branch has commits the host's doesn't (`push them: git push origin mirai/pilot`), or when both moved on (`bring them together first`, with both counts).
- **The host out of reach:** the local refs are used, with a note, unless they disagree with `origin/<integration>`; then the run is refused.

The build step makes the ticket's branch, named by `[git] branch_pattern` (default `feature/{ticket}-{slug}`). After the MR, the run goes back to the integration branch. After any other stop, it stays where it is, and says which branch you're on.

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
from the ticket's state (a document's approval puts the session's command on the line, and the
terminal's under it), and so does a refusal that names a command. The stops:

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

### A park in a supervised run is a decision (unit 58i)

In a supervised run (one ticket, or `--supervised`), a parked ticket ends with a decision, not
"parked, run two commands". It lists each cause with the agent's proposal (Ivy's cause and proposal
for each QA criterion, Kai's reason for a dispute, the loop guard's reason), then the options and
MIRAI's recommendation:

```
SAMPLE-61 needs a decision (parked: qa-blocked)
  the causes (2):
    AC-SAMPLE-61.3: needs-command; proposal: add a QA command for the MySQL migration level (Ivy (mirai-qa))
    AC-SAMPLE-61.5: needs-command; proposal: the same command
  the options:
    retry: /mirai retry SAMPLE-61 in your session, or mirai retry SAMPLE-61 (no key, once for this cause)
    re-plan: /mirai retry SAMPLE-61 --replan "<why>" in your session, or mirai retry SAMPLE-61 --replan "<why>" (no key, one of MIRAI's 2 new plans per ticket)
    drop: mirai unpark SAMPLE-61 --drop (your key)
  MIRAI recommends: first settle what QA couldn't run (AC-SAMPLE-61.3: add a QA command for the MySQL migration level; AC-SAMPLE-61.5: the same command); then retry, because a retry before that stops the same way
```

The park is still recorded, so nothing is lost if the session closes.

**Retry with no key, once per cause.** `/mirai retry <ticket>` in your session (or `mirai retry
<ticket>`) does what `mirai unpark <ticket> --retry` does, with no key and no interview. It sends the
ticket back to the same place, grants the same fresh rounds, and keeps the disputed findings.
It writes a `session_retried` journal line with no signature: the park and its cause, MIRAI's
build, the move and the run. The same cause (the step and its detailed code) again on the same MIRAI needs
your key: "the second retry of this park needs your key: mirai unpark <ticket> --retry". Another cause, or
a changed MIRAI, gives one more; at most 3 between two signed moves of yours.
`--accept`, `--drop`, `mirai unpark --replan`, `--accept-deps`, a `sign-proofs` park and every approval keep your key.
A run that is waiting picks the retried ticket up within 30 seconds, with no second `/mirai run`.

**Another plan with no key.** `/mirai retry <ticket> --replan "<why>"` plans the ticket again when the same work
can't pass but other work can: a `cap`, `repeat`, `no-progress`, `rebase-conflict`, `bad-plan`, `bad-verdict` or
`qa-blocked` park, and a dispute where the developer says the plan has no room and each finding rests on a criterion, an ADR
or a convention. It takes one of MIRAI's two new plans per
ticket and one of the 3 moves above. The old plan and work are kept, and the new plan meets every gate; if you ever approved a plan of the ticket, it waits for you. The reason is one
line, at most 300 characters: an unsigned hint only the planner gets (`session-hint.json`), which can't change the ticket or
a gate; it isn't in the journal, and it ends with a later retry or signature of yours. The agent that checks the plan is told
that the request was unsigned, and gets the plan before it. Changes left uncommitted on the ticket's branch come first: commit or stash them. A park
names this once the retry brought the same stop back.

**Likely MIRAI's own check.** A fixed check (the E2E result's, the QA verdict's, the search for a named test,
the trace, the plan's lint) that refuses the same thing the same way again after a retry parks the ticket with
that said: the rule, what it refused and what ran, kept in the store (`tickets/<ticket>/own-check.json`). The
work doesn't pass, and the other tickets go on. Your session still has its one retry; the same refusal after it waits for another plan, a changed MIRAI or your key.

### Whose stop it is, and the same stop twice (unit 56d)

Every stop ends with one line naming the exact command that clears it, from one table, the
recovery map (`src/run/exits.js`):

```
  yours: mirai unpark SAMPLE-70 --retry, or mirai unpark SAMPLE-70 --drop
```

A refusal with no row of its own shows its own hint. A plain `mirai show` is never the way out: it
only looks.

**Passing problems are MIRAI's (unit 58j).** Before a step stops for you, MIRAI runs it once more by
itself when the cause is on this closed list (`src/run/again.js`):

- the base or a ref moved, or the repo's refs changed during a launch;
- a fetch, push or host call failed in a passing way, or something was busy or locked (MIRAI waits a
  minute first);
- the app didn't start, or QA's login failed;
- an agent ended with nothing usable (an error, its time limit, a verdict that doesn't pass the check);
- MIRAI's checks couldn't be judged: the checks run again on the same tree, with no launch;
- the final gate failed on tests or checks that ran, and on nothing else (a run that was refused or can't be
  judged is yours at once): the whole gate runs again on the same commit. The run log
  names the tests (`step_again`), and says so when the second try passed (`gate_flaky`: a flaky test);
- the integration branch's commit has no test baseline: MIRAI records it and goes on.

One more try per step, cause and attempt of the ticket, each a `step_again` line in the run log.
A line of yours on the ticket (such as `mirai unpark --retry`) starts the count again. The second
time, and for every other cause, the stop is yours at once.

**A plan that turns out wrong is written again (unit 58j).** MIRAI plans a ticket again by itself, at
most twice per ticket (`src/run/new-plan.js`), when:

- the developer says he can't build the plan, or that an older test has to change for it;
- the developer agrees with a finding and says the plan has no room for the fix, and the finding
  rests on a criterion, an ADR or a convention;
- QA couldn't check any open criterion because its data, its screen or a permission is out of reach;
- a locked red test is wrong, the same problem came back, the fix rounds are used up or don't get
  closer;
- the branch no longer rebases cleanly after its one attempt.

Each new plan is a new attempt: the old branch is kept as `<branch>-attempt-<n>`, the planner reads
the reason, and the plan goes through the same gates (a high-risk one waits for you again).
`mirai show` says how many of the two are used. After that the ticket is yours, as it is at once for
"the finding is wrong", every safety stop, and a plan that failed its own check twice. Your own
rejections, `mirai unpark --replan` and `mirai restart --replan` are never counted or refused.

## An epic's tickets: the epic branch and the land (unit 53)

Which flow a ticket takes comes from its epic's `branches` field ([tickets.md](tickets.md), "Which branch a ticket's MR goes to"):

- **`epic`** (the default): the epic gets its own branch. Its tickets run one after another, each from the latest epic branch. MIRAI merges each proven ticket into the epic branch itself (the **land**). Your gate is one MR per epic, from the epic branch to the integration branch, which only you merge ([review-mr.md](review-mr.md), "An epic").
- **`direct`**, and every lone ticket (a bug with no epic): each ticket's MR goes to the integration branch, and you merge it, as above.

### The epic branch

When the epic's first ticket starts, MIRAI makes the epic branch, named by `[git] epic_branch_pattern` (default `epic/{epic}`, such as `epic/BKT-50`). It starts at the integration branch's commit, with a signed epic branch record as its first commit (`.mirai/records/<EPIC>/epic-branch.json`: the epic, the branch, the commit it started from, the flow, when). MIRAI registers it and pushes it at once, so ticket MRs can target it. The record fixes the flow: changing `branches` after that is a lint error.

Tickets of the epic merged into the integration branch before unit 53 stay `done`. The branch starts from the integration commit that holds them.

Each ticket's branch starts at the host's latest epic tip. Its branch record names that tip as its parent. The ticket's checks, review diff and proofs cover its own change from that parent only. The baseline stays the integration branch's.

### The land

After `ship` opens the ticket's MR, the run goes on to the land. MIRAI merges only when all of these hold at one head, its last push (also the MR's head on the host and the local branch's head):

1. `mirai gate check` passes at that head, against the host's epic tip;
2. the gate proof ran on exactly that code, from that tip;
3. the review and QA proofs are passes of the same code;
4. the host says the MR is open and mergeable, and CI on the head hasn't failed and isn't running (a project with no CI: the land says `CI none`);
5. the ticket leaves MIRAI's own files alone: `.mirai/keys/**`, `.mirai/framework/**`, `.mirai/mirai.lock` and any `auto-run` path. A `protected` path the approved plan declared (such as `package.json`) lands, and the epic MR lists it under "Protected paths changed";
6. the machine key is on this Mac, committed on the integration branch and not revoked.

Then, in order: a `landed` journal line signed with the machine key (`by: 'machine'`, never your key: [signing.md](signing.md)); the host's merge, pinned to that head, with a merge commit (never a squash); `mr_merged` with `target: 'epic'`; the ticket is `integrated`; its branch is deleted on the host; your local epic branch is fast-forwarded. MIRAI opens or updates the epic MR, and the run goes on to the next ticket of the queue.

Anything else, and nothing is merged: the run stops for you, naming the condition that failed and why. The ticket stays built.

- **CI still running:** MIRAI checks again every 60 seconds, up to `[land] ci_wait_minutes` (20 by default, [config.md](config.md)), then stops for you with the pending checks.
- **CI failed:** it stops for you at once, with the failing checks. A check the ticket's own gate passed and CI failed is worth your eyes.
- **No machine key:** an epic ticket is refused before anything starts: `landing into epic/BKT-50 needs the machine key: mirai key new --machine, then commit its .machine.pub on mirai/pilot and push it`. MIRAI never lands with your key instead.

### A moved base: a rebase, and one attempt at a conflict

The epic tip moves when another ticket lands, an epic sync merges, a fix round lands, or someone commits on it. When the host's epic tip isn't the ticket's recorded parent, or the host says the MR can't be merged, MIRAI (never an agent) moves the ticket onto the latest tip:

- **Clean:** the ticket's branch record is made again on the new tip, its own commits are replayed on top, and the branch is pushed with `--force-with-lease`, naming MIRAI's last push. The checks run again. Rex's review stands when the change is the same patch (git's patch id), else Rex reviews again. **QA always runs again**, because the app under the ticket changed. Then the land, as above.
- **A conflict: one attempt.** MIRAI applies the ticket's change on the new tip with a three-way merge, commits it with the conflict markers in it, and gives Kai **one** launch to resolve them so the plan's intent holds. Then the checks, Rex's full review and Ivy's QA. Any failure (Kai's handover not green, a red check, a blocking finding, a QA FAIL) parks the ticket `rebase-conflict`, naming the step and the files. In a run MIRAI then plans the ticket again on the landed code while one of its two new plans is left; after that it is yours. There are no further fix rounds inside the attempt; a launch that ends with nothing usable is tried once more, as everywhere. The head before is kept locally as `refs/mirai/pre-rebase/<ticket>/<n>`. The attempt gets its own round (`rebase_grant` in the journal), so a ticket at its round cap still gets it.

The same rebase runs when a ticket is picked up again and its base moved: below, "`mirai resume`".

### The integration branch moved: the epic sync

**MIRAI merges the integration branch into the epic branch, and never rebases the epic branch.** A rebase would rewrite the commits your landed ticket MRs point to. A merge only adds.

Before each ticket of the epic starts, and when `mirai review-mr <EPIC>` opens, MIRAI checks whether the host's integration branch has commits the epic branch doesn't. If so, it merges them in: a merge commit by MIRAI's committer, with the trailers `Mirai-Epic: <EPIC>` and `Mirai-Sync: <integration sha>`; a machine-signed `epic_synced` journal line; a push with the lease set to the epic tip it read. No agent is involved; the next ticket's checks run on the synced tree, or, with no next ticket, `mirai review-mr <EPIC>` runs them once on the epic tip. MIRAI never merges on top of a commit it can't account for (the epic chain): the sync then says so and does nothing. `mirai epic sync <EPIC>` does the same by hand, in your terminal, from a script or as `/mirai epic sync` in your session.

**A sync conflict blocks the epic** (`sync-conflict`). MIRAI doesn't try to resolve it. The epic's next tickets wait, and other epics go on. Your way out:

```
git switch epic/BKT-50 && git merge mirai/pilot   # resolve, commit, push
mirai epic sync BKT-50 --accept                   # yours: a real terminal, your typed key
```

`--accept` checks the epic tip is a merge of the epic's last tip and an integration commit, and signs your approval of it (`epic_unblocked`). It also commits your decision on the epic branch, by itself on top of your merge, and pushes it: `.mirai/records/<EPIC>/accept-<n>.json`, signed with your key (never the machine key), naming the merge commit and the epic and integration tips it joined. CI and other laptops read the acceptance from the branch. Anything else is refused.

### The epic chain

Every commit on the epic branch that the integration branch doesn't have must be one MIRAI can account for: the epic branch record, a landed ticket's commits and the host's merge commit for that land (its tree exactly git's own merge of the two), a clean sync merge, or a merge you accepted (with its accept record). Anything else is **foreign**: the next land refuses, and `mirai review-mr <EPIC>` can't merge, naming the commit. Take it out (revert it) on the epic branch, or accept a sync you made. A land is checked from the repo alone (its signed proofs, starting exactly at the tip it merged onto), so a land made on another laptop verifies here too.

### Two laptops on one epic

Several people may run MIRAI on one project, each on their own laptop, against one host:

- **Nothing MIRAI pushes to the epic branch is forced.** A land is the host's merge pinned to the proven head, and MIRAI reads the host's epic tip again right before it. A tip another laptop moved is a moved base (a rebase, above), never an overwrite. A sync is a fast-forward push with a lease.
- **A ticket's branch is pushed right after its record commit,** so its start is on the host (since unit 55, a lone or direct ticket's too: another laptop that finds that branch on the host skips the ticket as `ticket-busy`). Before a ticket of an epic starts, MIRAI reads the host's branches (one `git ls-remote --heads`). A sibling's ticket branch there that isn't landed in the epic branch, and that this laptop doesn't have in flight itself, holds the start: `BKT-51 is in progress on another machine (feature/BKT-51-… is on the host, not landed in epic/BKT-50): BKT-52 waits` (`epic-busy`). A sibling parked on the other laptop looks the same from here, so it holds the start too.
- **Each laptop has its own machine key.** Commit each one's `.machine.pub` on the integration branch; every committed machine key verifies.

### Any time, not only at night

Nothing here reads the clock. Landing, the conflict attempt, the epic sync and the epic MR work the same in any run, at any hour. `[run]` settings limit usage, never whether an epic can finish.

## Before the run: the epic preflight (unit 58i)

`mirai run <epic>` and `mirai run --plan <epic>` first check every ticket not built yet. Nothing is
built for this. You get one list, grouped by what you do:

```
before the run (19 tickets not built yet, checked):
add these QA commands (.mirai/config.toml, [[testing.levels]] with qa_command = true; in an existing compose service no red team is needed):
  qa-mysql-migrate (BKT-66, BKT-76)
  BKT-66 and BKT-76 wait (needs-setup) until then; the others run
approve these plans (mirai inbox):
  BKT-61: high-risk
fix these criteria (an Evidence line each: screen, endpoint, test <name> or command <name>):
  BKT-70: AC-BKT-70.2
```

A ticket whose plan needs a QA command that doesn't exist is not built. It waits `needs-setup`.
That is a wait for one ticket: its dependants wait too, the others go on. Commit the command on the
integration branch and the waiting run picks it up within 30 seconds. No unpark is needed.

A QA command in an existing compose service doesn't make the red team stale. The red team checks
the service, its workdir, how it runs, its env and the compose files. It never checks a command's
content, name, purpose or timeout. A new service, workdir, env or compose file still needs one.

The plan gate also stops on a missing QA command (the always-wait list, docs/autonomous.md).

## Evidence for every criterion (unit 58i)

Each acceptance criterion names its proof on a line under it:

```
- AC-BKT-61.1: A role grants its permissions
  - Then the permission check allows it
  - Evidence: test unit:RoleGrantsPermissionTest
```

The kinds: `screen`, `endpoint`, `test <level:name>`, `command <name>`. The ticket lint refuses a
criterion without one (story@v4 and bug@v3; older tickets keep passing). For `test …`, MIRAI runs
the named tests before QA and hands Ivy the result. A pass passes the criterion, a failure fails it.
It is never "unclear" because no screen shows it.

## A pilot park becomes a replay case (unit 58i)

Every pilot park is a test: `test/run/park-replay.test.js`. When a new one happens:

1. Write its finding in `implementation/units/30-pilot/findings.md`.
2. Add a case at the same shape (the 19-ticket fixture in `test/helpers/bkt60.js`, stub agents).
   Name the finding in the case's title.
3. The case must show one of three ends: no park; a stop with a product question or an
   always-wait reason at the plan gate; or a stop before the build (the epic preflight).
4. If no stub can reach it (the app's own environment), list it in the file's header with why.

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
| `run.max_hours` | project or personal | hours from the run's start (1 to 72); a wait that would end after it stops the run instead, and the run ends between steps once it passes | none |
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
| `offline` | no internet: Claude's API can't be reached | nothing in an epic run: it waits and goes on by itself; else `mirai resume` |
| `login` | the login token was refused | `mirai login`; then `mirai resume` |
| `launch`, `machine` | a launch or a machine check failed | the error's own line; then `mirai resume` |
| `sleep` | the Mac slept and Docker didn't come back | start Docker Desktop; then `mirai resume` |

- **One fault:** the run waits 60 seconds (in 30-second steps, so Ctrl-C works), checks again and runs the step again. A good step resets the count; `loop.breaker` faults in a row (2) stop the run.
- **Claude's API:** it waits longer, 1, 4 and then 15 minutes (±20%), never past `run.max_hours`. With no internet, an epic run pauses at the second fault, checks the network every 2 minutes and goes on by itself. A launch the API cut short after the agent worked keeps its round (one cut by a lost connection never does), and its edits are saved as a patch in the store (`tickets/<T>/cut-short/<launch>.patch`, named by `mirai show`), so the tree is clean for the next try; a launch that changed nothing gives its round back.
- **Several tickets** (`mirai run A B C`): a fault in one ticket's preflight counts toward the breaker and the run goes on to the next; the stop lists the tickets not started, as they were.
- **Sleep:** after the Mac wakes, the run waits up to 3 minutes for Docker, notes the gap in the run log (`wake_gap`) and goes on; if Docker doesn't come back, it stops with `sleep`.
- **On battery:** the run starts with a note ("on battery (64%): …"); under 20% it doesn't start, or stops before the next step.
- **A newer or older copy:** when the `mirai` on your PATH and the project's copy differ, the run prints one note saying which to update (`mirai --version` shows both).

## From your session

`/mirai run SAMPLE-1`, `/mirai resume` and `/mirai show SAMPLE-1` work in your Claude Code session too, and so do the queue forms (`/mirai run` with `names` or `all`) and `/mirai run plan` (quick, read-only). From the session, the run stops before the proofs, unless the machine key is set up (`mirai key new --machine`, unit 29b). Without it, your key signs them in your terminal only. The stop says:

```
in your terminal: mirai gate record SAMPLE-1; then /mirai run SAMPLE-1
```

`/mirai gate record` from the session prints that command and runs nothing, as every gate does.

## `mirai resume`

Continues your last run. It first says what was in progress, what's parked and what waits for you. A run whose process is gone (a crash, a restart) is taken over: its agent is ended if it's still there. Then the same ticket goes on from where it is. **Round counters and budgets are never reset.**

- After a crash with uncommitted changes in the tree, the run stops and names `mirai discard <ticket>` (your typed confirmation): the half-finished step goes back to its checkpoint, then `mirai resume`.
- **Every run end goes back to the integration branch** when the tree is clean (unit 56c, F172): a park, a stop or a blocked step too, not only a finished ticket. `mirai run <it>` switches back to its branch, and `mirai discard <it>` does too. A step that ends `blocked` leaves no uncommitted work: it is kept as a patch in the store, as for a launch cut short.
- **What `mirai discard` lists** (unit 56c, F173): before you type the key, every file: those of the commits that go, every uncommitted change, every new file it removes, and every new file it keeps. A new file the plan doesn't name (its Code map, declared changes or test rows) is kept; `--also <path>` removes it too (repeatable).
- Moving the run from stopped to running is yours: signed from your terminal, or, from your session, confirmed by the request the store holds. The journal's `run_resumed` line says which.
- **A stopped queue** (unit 55) continues the same queue (its names, or `--all`), re-picking from the start of the list, with the breaker at 0 and `run.max_hours` counted again from the resume.
- `mirai resume --abandon` gives the run up.
- **Another ticket's stopped run doesn't block** (unit 56c, F176; your decision Q-2 = A): `mirai run <another ticket>` starts and says "SAMPLE-64's run stopped for you and still waits: mirai run SAMPLE-64 continues it". The stopped run is set aside (never resumed); its ticket keeps its state, its branch and its place under "needs you", and `mirai run <it>` goes on from its state with a fresh breaker (`mirai run <its names>` for a queue run). `mirai resume` after the new run names the same command.
- **A run stopped only at an approval doesn't block** (unit 51k, pilot F112): when its ticket waits at the plan gate or the QA gate, `mirai run <another ticket>` goes ahead. The waiting ticket keeps its state; after your approval, `mirai run <it>` continues it.
- **A base that moved meanwhile** (unit 53, F79): a ticket picked up again (`mirai resume`, a new `mirai run`, or after `mirai unpark <ticket> --retry`) whose base moved is rebased onto the latest one before its next step, as in "A moved base" above. Its base is the epic tip for an epic ticket, or the integration branch for a direct one. So commits made meanwhile, such as test data you added, reach the ticket.

## `mirai restart`: a ticket from a clean branch (unit 53)

```
mirai restart SAMPLE-1             # the approved plan stands
mirai restart SAMPLE-1 --replan    # the plan goes back too: a new one is written
mirai restart SAMPLE-1 --note "the branch went the wrong way"
```

Yours: a real terminal and your typed key (`/mirai restart` answers with the command). For a ticket `in-progress`, `blocked` or `built` (MR open, not landed):

- the old branch is renamed locally to `<branch>-attempt-<n>`, kept and never pushed;
- an open MR is closed with a comment: "restarted from a clean branch; the next MR replaces this one";
- without `--replan`, a new branch is made at once from the latest base (the epic tip, or the integration branch), and the approved plan stands; with `--replan`, the ticket goes back to `ready-for-dev` under the one re-plan rule;
- one fresh round budget is granted and logged, as `mirai unpark --retry` does;
- your signed `ticket_restarted` journal line records it, with your signed move where the state changes.

Then `mirai run <ticket>`. Refused for a ticket landed in its epic branch (send it back instead: `mirai review-mr <ticket>`, then `s`) and for one that's `done`.

## `mirai status`: every ticket, by initiative, and the next one (unit 51i)

`mirai status` (or `/mirai status`) lists the tickets grouped by initiative, each group with how
many are done, lone tickets last under "No initiative". `--initiatives` prints only the groups.
It ends with one line:

```text
Next ticket: BKT-55 (ready, blocks 2): mirai run BKT-55
```

In order: a stopped run (since unit 56c it blocks no other run: "its run stopped for you and still waits", with `mirai run <it>`; at an approval it names the approval; since unit 53 `status` reads it as `mirai run` does, so a stopped run of a ticket MIRAI doesn't know says "the next mirai run gives it up"); a ticket in
flight (`in-progress`, `in-review`, `built`, `blocked`), with its own next command; the first ready
ticket in the run's pick order; else the first draft whose `after` tickets are done, with its
approval command (an epic's approval doesn't approve its tickets one by one).

**A lone ticket not on the integration branch yet (unit 51j).** A ready lone ticket whose file
isn't on your integration branch can't run as it is (the plan reads it from there). Since 56d-11
`mirai run <KEY>` lands its docs on the integration branch itself first, so its Next, the approval's
Next and the hint all name `mirai run <KEY>` (unit 57, F181, F190); `mirai docs publish <KEY>`, then
`mirai docs merge <KEY>`, still work by hand ([documents.md](documents.md), "To the integration
branch"). `mirai inbox` lists a lone ticket `/mirai ticket` wrote and Vera passed that isn't approved
yet, with its approve command. Interview and ticket files are never written or pushed by hand: a
commit of them ahead of the remote is refused naming `/mirai docs publish <KEY>`, never a git push.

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

## A passing host fault (unit 56c, F175)

GitHub or GitLab sometimes fails a call for a moment (an HTTP 5xx, or GitHub's "GraphQL: Something
went wrong"). MIRAI tries a read, an MR's find, create or edit once more after 15 s; before it
creates an MR again, it looks for one the first try made. A merge is never tried again. Each second
try is a `host_retry` line in the run log. When it fails twice, the error (`host-transient`) names
the branch and the exact `gh pr create` (or `glab mr create`) to run by hand, its body in a private
copy in the store; `mirai docs publish` or `mirai run` then finds that MR.

## `mirai show <ticket>`

The ticket's page, from MIRAI's store; nothing of it is committed, and showing it writes nothing:

```
PMT-31: Renaming a team hides its members          built · MR https://…/pull/7
  branch feature/PMT-31-… at 3f2a91c · proofs valid at head · normal risk

Plan       round 1, approved by you 2026-11-12 10:41 (k-eea7…)
Build      handed-over 2026-11-12 10:58 · tests: unit pass, feature pass
Review 1   PASS · 1 follow-up
MR         open https://…/pull/7
Rounds     0 of 2 used · new plans by MIRAI 0 of 2 · no parks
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

`Feedback` lists your feedback on the ticket (`mirai log feedback`, unit 29a).

## The run's report

When a run ends, MIRAI saves its report in the store (unit 56): `reports/<run-id>.json` (the data, `report/2`), `.txt` (the text) and `.html` (a static page), and `reports/latest.html`. A queue run and its `mirai resume` print the text (Needs you, Ready to merge, the rest, one `Next:` line) and the page's link; a one-ticket run prints its step's block, then "the run's report: mirai report". During a queue run, each notification saves the report so far and links it. `mirai report` rebuilds it from the store now; `mirai report --open` opens the page. See [report.md](report.md).
