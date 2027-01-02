# The loop rules

When an agent's work is checked and sent back, MIRAI follows fixed rules to decide whether to try again. An AI never decides whether to go on (decision D-18). From unit 21 on, every fix loop for code and documents uses them.

## Rounds

- **One budget per ticket,** shared by checks, review and QA: **2 rounds**, or **3 for high-risk work** (`[loop] rounds`, `rounds_high_risk`).
- **A round is the fix launch that sends work back,** whatever triggered it: failed checks, review findings or QA. **The developer's own session doesn't use one:** it runs the checks and tests itself before handing over, and fixes what fails.
- **A launch stopped before the agent could act** (Claude Code never started properly, the login token was refused) **or by a usage limit gives its round back.** A fault found in what the agent did (too many files to check, a process left behind) keeps it, and so does a crash, so neither can buy more rounds.
- **When the rounds are used, the ticket parks.** Only you can give it more: each grant needs your signed move for that ticket (unpark retry, or a grant after an MR, D-07), one grant per move, kept with its note. `mirai unpark <ticket>` grants them on a retry (unit 46): 1 round when every question of the park interview got a clear answer, else the ticket's normal rounds; you confirm with Enter or type 1 to 10. See [unpark.md](unpark.md).

**QA (unit 50):** a QA FAIL sends the ticket back to the developer with Ivy's findings, and that fix launch is a round from the same budget; then Rex reviews it, and QA checks every criterion again. Ivy's own launch isn't a round, and neither is a QA run that parks: an inconclusive criterion (`qa-blocked`), the app down or stopped answering (`environment`), or her verdict refused twice (`bad-verdict`). Out of rounds, the fix after a QA FAIL parks `cap`, as any other. See [qa.md](qa.md).

**Ivy's E2E step (unit 51):** on an `e2e: true` ticket (her written test stands for the plan it was written for: after a re-plan her step runs again, why `plan-changed`, unit 57), after Kai's checks and before Rex's review. Her launch isn't a round. Her `app-fail` or `missing-selector` result sends Kai a finding (`source: "qa"`), and that fix launch is a round from the same budget; after it, the checks, then her step again, then the review. Rex's findings (and, since unit 57, F180, a `mirai send-back`'s) are split by file: one under `[testing] e2e_paths` goes to Ivy, every other to Kai, in one round counted once (Kai's fix launch first when he has findings, then the checks, then Ivy's step, then the review; with only hers, no Kai launch, and the round is still counted). A failure of the E2E level alone at Kai's checks doesn't stop his handover on an `e2e: true` ticket (J-1, the recommended "A", waiting for Jet): Ivy's step updates the test. See [qa.md](qa.md).

**In practice (unit 21c):** `mirai fix` runs the rounds. A round's failures are MIRAI's own test run's new failures, against your baseline. The loop guard reads those as test-failure signatures (by level and test) for L4 and L5, and the files the round changed for churn. The build isn't a round, so L4 and L5 start from round 1. A launch MIRAI refused before Claude Code started gives its round back, like an environment fault. Anything that fails after it started keeps the round. Review findings join from unit 24.

## Findings

- **L1:** only a blocking finding with a basis MIRAI can check (an AC, an ADR, a rule, a repro) sends work back.
- **L2:** from round 2, a new finding counts only if it's blocking and about a file the last fix changed (by file; design/01 says by line). A finding from an earlier round always counts.
- **L3:** a finding the developer disputes goes to your inbox, not the count (unit 24). In an
  autonomous run a fresh agent decides it first, once per finding (F382): it stands, it is dropped, or
  it is yours. Never an agent's to drop: security, data loss, permissions, secrets or money (in the
  judge's own reading); what would leave or change a requirement; what QA called high or critical; a reviewer's
  finding of another category than correctness, edge-case, intent or tests; one on a high-risk ticket. Yours too: an unsure judge; a
  finding of the end-to-end test; the same place disputed again. The journal says
  `dispute_judged`, `decided_by: agent`.
- **L4:** the same problem in a later round is a plan problem, **including one that wasn't fixed:** "still open next round" is a repeat, so a fix that misses one problem sends the ticket back to planning (your decision in unit 20). That's the same finding by file, symbol and basis, never line numbers, or the same test failure with times and paths taken out. The ticket goes back to planning, at most twice per ticket for all of MIRAI's reasons together (the journal's `attempt_started` lines, [run.md](run.md)); the progress count starts again after it; then the next repeat parks it.
- **L5:** the number of open blocking problems must drop every round. A round that found none isn't one to compare with: when QA or a conflict then changes the code and the next review finds something, that starts a new count (58j). A file going back to an earlier version is churn. Either parks the ticket; in a run, MIRAI plans it again while one of its two new plans is left (58j).

## Counters

They're kept in the store, `<store>/loop/<ticket>.json`, changed under a lock, and written **before** each launch. A launch that crashed counts as having happened. **A resume never resets them:** a restart can't grant new rounds. A counters file MIRAI can't read, or one that's been edited into nonsense, refuses the next launch; it's never reset by guessing.

**A document's books (unit 44).** A brief's or PRD's fix loop runs inside the writer's run, and only its books are kept: `<store>/loop/docs/<id>@v<n>.json`, one per document version (`prd.md` is `@v1`, `prd.v2.draft.md` `@v2`, so a new version gets fresh rounds; a ticket key can't hold `@`, so the two never share a file). They count the rounds each check used (`verify`, `reader_test`): a round is counted when a check runs on a new text after a result with open must-fix findings the writer settles (writing, and small choices), so a result holding only questions for you uses none; the choices made for you, which the approval screen lists; the decision questions asked and answered, with your dismissals; the answer runs after the rounds-out step (never a round); and the cost, in the budget fields above. There's no L2, L4 or L5 for documents: the caps are `[docs] verify_fix_rounds` and `reader_fix_rounds`. Your new answers in the interview start a new cycle of rounds; the answer run after the rounds-out step continues the cycle it ran out in. A books file MIRAI can't read refuses, never resets.

## Budgets

Per ticket and per night, MIRAI records turns, tokens (cached input apart), minutes, the dollar estimate and your usage. **Turns, tokens and minutes have no caps until P54** (unit 57's budgets, built after the MVP): they're recorded, not enforced. Unit 57's Phase 1a measures them (`mirai metrics --cost-review`, see [metrics.md](metrics.md)); P54 sets the caps from the numbers you approve there.

## Your usage (D-57)

Claude Code has reported, in each run's stream seen so far, how much of your weekly limit you've used (`utilization`) and when it resets. MIRAI keeps those readings in `~/Library/Application Support/mirai/global/`, from every project. **A launch's share** is the change across its own stream, or from the last reading before it if that was under 30 minutes old when the launch started, in the same week; otherwise it's unknown, never a day of other use booked as the launch's. A share still includes whatever else used your subscription at the same time. The reading comes once per stream, after the first answer (probed), so the end of a launch is booked to the next one; across a night they add up.

**Before every ticket** MIRAI checks your caps in `~/.config/mirai/config.toml`:

| Cap | Default | Checked against |
|---|---|---|
| `night_max` | 15 | MIRAI's measured use in the last 12 hours, all runs and projects, plus the next ticket |
| `week_max` | 60 | MIRAI's measured use this week, plus the next ticket |
| `reserve` | 40 | what's left of your week by the latest reading, whatever used it, your own work included, minus the next ticket |
| `ticket_estimate` | 2 | the next ticket's likely share, until a run has measured one |

It stops **before** a ticket that could cross a cap, and says which cap and the numbers.

- **What it can't tell, it refuses in an unattended run** and warns about in your terminal: no reading yet, a reading out of date (older than 12 hours, or its week has reset), or caps in a file it can't read. Readings come only from launches, so an out-of-date one needs a tiny launch to refresh it before the night's first ticket (your decision in unit 20; unit 28 makes it).
- **A usage limit** (the stream ends on a window Claude Code `rejected`) on a run that didn't finish, other than by running out of turns, is that run's outcome, `usage-limit`, with the window and when it resets in the log. A warning (`allowed_warning`) isn't a limit. In `mirai run` (unit 28) a 5-hour limit pauses the run until the reset, then the same step runs again (`run.on_limit`, `run.max_wait_minutes`, `run.stop_by`); a weekly limit stops it for `mirai resume` (docs/run.md).

The reading is undocumented, so a Claude Code update could change it. `mirai agent run` says when a run had none.

## Parking

A parked ticket goes to `blocked` with its reason (`cap`, `repeat`, `no-progress`, `budget`, `environment`, `scope`, …) and a short note naming the evidence. **Two environment faults in a row** (unit 52; was three) stop the run with one message instead of parking every ticket (`[loop] breaker`). `mirai run` counts them across its launches (unit 28): a single fault waits 60 seconds, checks again and runs the step again; a good step resets the count. An environment fault never parks a ticket and never uses a round (see [run.md](run.md), "Environment faults").

**`qa-blocked`** (unit 50): QA couldn't check a criterion: a named QA command is missing, the criterion is too vague, or the test data can't be reached. No round is used. `mirai inbox` shows each criterion's cause and Ivy's proposal; once you've acted on it, `mirai unpark <ticket> --retry` sends the ticket back to `in-review`, where QA runs again ([qa.md](qa.md)).

**`qa-blocked` from the E2E step** (unit 51) has a cause of its own: `no-e2e-level` (an `e2e: true` ticket on a project with no E2E level or `[testing] e2e_paths`: add them, or make the ticket `e2e: false`), or `e2e-flag` (on a ticket that isn't `e2e: true`, only the E2E level failed and Kai stopped because the journey changed on purpose: set `e2e: true` and approve the ticket). Then `mirai unpark <ticket> --retry`.

**A scope refusal** (unit 19b) parks the ticket and names its evidence file. Resetting the tree to the checkpoint is unit 22's; until then the files stay for you.
