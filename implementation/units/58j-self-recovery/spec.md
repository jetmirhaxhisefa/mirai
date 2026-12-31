---
unit: "58j"
name: self-recovery
status: "Rewritten 2026-12-24 after Jet's decision to simplify first (design/23, on docs/simplification, PR #271). Approved by Jet, 2026-12-24. It replaces the spec approved the same morning (0d101374). Jet's earlier answers stay: Q-1 A, Q-2 A, Q-3 A, planning settles the questions, the three-model check. No open questions. Build started 2026-12-24 in parallel tracks from 58i's head (Jet: faster); nothing merges before 58i."
roadmap: "design/07 rows 4b and 4c, as changed on docs/simplification. Merge PR #271 first or together with this one"
depends_on: ["58i"]
evidence: "code read at ab897ded (unit/58i-build). Rehearsal store read 2026-12-24, last journal line 17:07 UTC. Findings to F310. I ran no agent and no MIRAI command"
---

# Unit 58j: an epic that finishes by itself

## What this is

MIRAI stops too often, partly because it loses track of its own work. This unit fixes that first, then the plans, and then proves it with a new 19-ticket epic. It is steps 1 to 4 of the plan you decided today. It has 14 parts; the old version had 17.

## What changes for you

| When | What you do | Time (my estimate) |
|---|---|---|
| **Before an epic** | Three approvals: the brief with the PRD; the technical plan (HLD, LLD, ADRs); the tickets with the start, after one sitting of at most 10 decisions, each with a recommendation. | 20 to 30 minutes |
| **During the epic** | You read each high-risk plan. The proof epic has four. | about 10 minutes each |
| **Only if needed** | You're asked about: a choice that is costly or hard to undo; two approved documents that contradict each other; an unlisted package; install scripts; protected files; sign-in, permission or data changes that the ticket doesn't name; a finding the agents dispute; a ticket that is out of tries. A.3 has the full list. | rare |
| **At the end** | You review and merge the epic. You see every choice the agents made. | as today |

- **MIRAI retries passing problems once** (a host error, a branch that moved, a typo in a test reference).
- **When a build shows that the plan was wrong, MIRAI writes a new one,** at most twice per ticket.
- **A fresh agent checks every plan before it is built.** A plan that fails twice is set aside and never built. The other tickets go on.
- **You can stop a run** with `/mirai stop`.

## How it's proven

1. **A test plays thousands of random orders** of crashes, retries, approvals and rejections. It comes first, and has to find today's mistakes before we fix them.
2. **A blind check of the planning on three models** (Fable, Opus, Sonnet), one round, with hidden gaps that the builders never see.
3. **The proof: a new 19-ticket epic, no help.**
   - At least 17 tickets land without a manual step, and at most one question reaches you.
   - An independent agent reads every landed ticket against its criteria, and QA runs in the real app. **One wrong ticket landed, and the proof fails.**
   - The other two may need you. But the MVP isn't finished until all 19 have landed and passed the same reading.
   - **If it fails the first time, we don't add more.** We compare MIRAI with a very thin version on the same six tickets.

## What stays safe

No protection of the agents' closed environment changes: no network, no keys, no commits or pushes by agents, rules read only from your main branch, the secret scan. The build must show that those files are unchanged. Your signature stays on high-risk plans and on the merge. No stop that protects something goes without its cover named (A.3).

The rehearsal ran with placeholder results for the full safety test. The proof runs with a real one, about 50 minutes without you.

## Cost

- **Building and proving: about 7 days, 6 to 9 possible.** 58i took half a day to build and one and a half days of rehearsing and fixing, and it isn't merged yet. This unit is larger. Your plan said 5 to 7.
- **The proof run:** about 13 hours and 10% of a week's usage, scaled up from the rehearsal.
- **The code still grows,** by about 1,400 lines (58i added 3,079). The large deletions come after the proof, as you decided.

You can stop after each of the four parts, and what is finished stays useful.

## Decided here, so you can object

- **The list of screens stays protected.** Plans no longer touch it, so it no longer stops tickets. MIRAI updates it once, at the merge.
- **One command in, one out:** `stop` comes, `feedback` becomes part of `log`.
- **Dropped:** the script that opens each screen, the separate check for an epic you already approved, and two repair helpers. The risks are in A.7.

---

# Appendix, for the builder

"Old spec" is `git show 0d101374:implementation/units/58j-self-recovery/spec.md`. It is needed only where a row points to it. Codes, paths and lines are from ab897ded.

## A.1 Rules for the whole unit

- **MIRAI's own tries are bounded.** Per ticket: two new plans, whatever the cause. Per attempt: the normal fix rounds (2, or 3 for high risk) and one repeat per step and cause. A plan: at most three planner launches. These are constants, not settings. Your own rejections, retries and restarts don't use them up.
- **No blind retries.** Only 6 of the 38 rulings in the rehearsal would have been solved by one (report 8). So a repeat needs a cause on the closed list in 58j-T1.
- **A decision of yours wins** over any result that arrives later (F295's rule, kept).
- **One in, one out.** No new stop reason, command or config key without one going (A.6).

**Walls.** No row touches one. This check is part of the unit's tests, against 58i's merge commit:

`git diff --exit-code <58i merge> -- src/launch src/hooks src/trust src/sign src/tests/compose.js registry/protected-paths registry/roles registry/adapters`

Cage files do change (`src/agent/always-wait.js`, `src/agent/inputs.js`, `src/lint/checks.js`, `src/status/machines.js`, and in `src/store/`: `tickets.js`, `journal.js`, `run.js`, `run-log.js`). They hold state and rules about plans, not walls, but they make the red team stale. It runs in full once on the sample app before the proof, and once on Thudos with 0.6.0.

## A.2 The rows

Each row says what goes, the test that fails today, and what breaks if the row is wrong. "Fails today" is read from the code or seen in the rehearsal; the builder confirms each one red first.

### Part A: reliable state

**58j-S1. The sequence test. First, test code only.**
- *What:* the real queue, `nextStep`, unpark, wake, set-aside and store, with stub steps (as in `test/helpers/bkt60.js`) that write the same records as the real steps. A small epic of four tickets and one lone ticket, with a local bare repo as host. A seeded generator picks from: every step outcome, a crash between any two writes, approve, reject, retry, wake, rebase, restart, a moved base, a changed plan.
- *After every order:* (1) a retry leads to a launch or to a different reason; (2) no result of an older attempt is used; (3) a rejected plan never lands; (4) some ticket can run, or each one left has a named wait; (5) MIRAI never treats its own push as someone else's; (6) no ticket gets more tries than A.1 allows.
- *Size:* 200 fixed seeds in CI and 5,000 on demand. A failing seed prints its steps and becomes a fixed case.
- *Fails today, expected:* a retried lone ticket refused as `ticket-busy`, because `ownSetAside` knows only two of the set-aside words (src/epic/branch.js:188); a crash between src/agent/build.js:941 and 942 leaves `build-handed-over`; a new plan with no fix rounds (F306); `base-moved` waiting for a person (F301).
- *Is the test strong enough?* It also runs on the parents of the fixes for F274, F284, F286, F288, F292, F295, F302, F303, F305, F308 and F310. It has to find at least 8 of these 11. If not, the test is improved before S2 starts.
- *If it's wrong:* false trust in everything after it. Hence the check above.

**58j-S2. A park stores where to go on.**
- *What:* `parkTicket` writes `resume: plan | build | check` in `status.json`. Retry and wake go there. One exception: if your latest decision on the plan is a rejection, it is `plan`.
- *Replaces:* `retryTarget`'s eight tests, `parkStep` (reads the English note with a regular expression), `planStepPark`, `handedStepPark` (src/cli/commands/unpark.js:256–310). The note is read only for tickets parked by an older version.
- *Fails today:* a park whose note is worded differently is retried at the wrong step.
- *If it's wrong:* a ticket continues at the wrong step. S1's rule 1 finds it.

**58j-S3. A result belongs to an attempt.**
- *What:* `attempt` in `status.json` and in every record that decides the next step (build, needs, confirmed red tests, disputes, replaced tests, E2E, loop rounds, session). One reader returns nothing for another attempt's record; the 33 files that read the build record use it. A record without a number belongs to attempt 1.
- *One function starts a new attempt:* number + 1, old branch kept as `<branch>-attempt-<n>`, session forgotten, fix rounds start again, totals kept. It writes one journal line, `attempt_started`, with the cause and the kept branch (F309).
- *A result is applied once:* a finished hand-over of this attempt that is found with the ticket still in progress completes the move to review. That closes the crash gap.
- *Replaces:* the eight calls of `setAsideBuild` with their five words, the rename logic in `set-aside.js`, `retriedAfterBlock`, the `woken_at` comparison, the `stale` case in `judgeNeeds`, and `Math.max` over two re-plan counts.
- *Also goes:* the shadow phase machine with its replay script and tests, the `EPIC` machine, the ticket state `waiting`, the park reason `budget`. None of them decides anything. The ladder's stored place moves from `phases/<T>.json` to the attempt.
- *Fails today:* F306's case. For the older causes, S1 on the fixes' parents.
- *If it's wrong:* finished work is ignored and built again (cost), or old work is reused (wrong). S1's rule 2 covers the second. The proofs are still tied to the exact commit.

**58j-S4. One push function.**
- *What:* all 12 `pushBranch` call sites outside the red team go through one function. It writes one `pushed` line (branch, commit, what for) **before** pushing, so a crash can't lose it. If the push then fails, the line does no harm: the commit is MIRAI's either way. The proof facts in `ticketFacts` keep reading only the pushes of ship and hand-over.
- *Replaces:* the split between `pushed` and `rebased` lines (F305, F308), and `ownSetAside`. "Is this commit ours?" becomes one lookup.
- *Fails today:* the lone ticket's `ticket-busy` above.
- *If it's wrong:* MIRAI could overwrite a colleague's commit. The host's lease check stays, and a commit without a line is still refused, as today.

### Part B: fewer stops

**58j-T1. Passing problems are MIRAI's.**
- *What:* one repeat per step, cause and attempt, only for these causes:
  - the base or a ref moved before a launch: read the inputs again at the new commit, then launch;
  - a failed fetch, push or host call that MIRAI marks as passing; something busy or locked;
  - the app not starting, or QA's login failing, inside a step;
  - a step that ended with no usable output;
  - a QA reference that differs from exactly one real one only in punctuation: accepted, both are logged (F294, src/findings/verdicts.js:139).
  - A missing test baseline is recorded and the step goes on (F291, src/run/drive.js:816). `refuseGrowth` stays.
- *Replaces:* the four-level ladder and its fingerprint (`LEVELS`, `fingerprint` and `settleStop` in src/run/exits.js). In an epic it hardly works: the queue parks at the first stop, before the ladder climbs. The rehearsal had 33 queue parks and 3 climbs. There are three levels now: again, new plan (58j-T4), you.
- *Fails today:* 609's `base-moved` (F301), 613's verdict, a commit on main during a run.
- *If it's wrong:* one wasted launch.

**58j-T2. One approval, and the start signature (Q-1 A, Q-2 A).**
- *One approval:* the park `hard-to-undo` goes. A plan that waits just waits; one approval clears it (F299). It holds nothing up, since 58i.
- *The feature map:* `.mirai/**` stays protected. The plan check refuses a row that names the map; the route belongs in the plan's Reach table, and QA takes it from there. `mirai setup verify-app` refreshes the map at the epic merge.
- *The start signature:* an `autonomy_set` line with the epic, each ticket's content hash, the reasons it covers and the listed packages. It is signed with your key in the sitting. It ends at the merge, when you withdraw it, and for any ticket edited later. The verifier checks it as it checks the standing opt-in. The project's `autonomous_allowed` is still needed.
- *What it covers:* only normal-risk tickets, all checked by script:
  - *Sensitive paths:* files that `files_likely` names exactly. A folder covers only files the plan adds and that aren't at the epic tip.
  - *Migrations:* checked again on the built change, before review. One that drops, renames, truncates, updates or deletes, or changes a column's type, waits for you. So does one in a language MIRAI has no words for. Only `down()` is exempt.
  - *Changed tests:* only a file that this epic's `landed` lines show a normal-risk ticket added. Never a test from before the epic or from a high-risk ticket.
  - *Packages:* exactly the name and version listed in the sitting. The check at install stays.
- *Checks that aren't your decision:* `no-red`, `no-test` and `qa-command-missing` go back to the planner once. If the reason is still there, the plan waits for you as today. A QA command isn't needed for a criterion whose Evidence is a `test`, or a `command` that exists (F300).
- *Fails today:* 613's plan needs two signed commands for one feature-map row; a normal-risk plan with a listed permission file waits. Plus one case per limit above that has to keep waiting.
- *If it's wrong:* a sensitive change is built without your eyes. Review, QA and your merge remain. That's why every limit has a test.

**58j-T3. Agents go on with choices that can be undone (Q-3 A).**
- *What:* where a document answers, the agent follows it. Otherwise it decides, and lists the choice, the reason and the document that should have said it. For access it takes the narrower choice. It stops only when (1) the choice deletes or rewrites data, changes something outside the app, or commits money or a legal position; or (2) two approved documents contradict each other. It quotes both, and a script checks that the quotes are there.
- *Replaces:* the wait for every open question. 9 rehearsal tickets had one.
- *Fails today:* 604's question waits, though the PRD answers it.
- *If it's wrong:* a wrong guess lands on the epic branch. You see the list at the merge; in the proof an overturned guess counts as wrong work.

**58j-T4. A plan that turns out wrong is written again.**
- *What:* one counter, at most two new plans by MIRAI per ticket. Each is a new attempt, with the reason as the planner's note. Causes:
  - the developer says a true finding isn't in the plan, and the finding rests on a criterion, an ADR or a convention;
  - QA can't reach data or a screen, or gets no permission;
  - an older test has to change (the floor guard's stop, or the developer says so);
  - the developer is blocked by the plan, or a locked red test is wrong;
  - the fix rounds are used up, or don't get closer;
  - the branch no longer rebases cleanly after today's one attempt;
  - the epic moved under the plan (58j-P3).
- *Not a cause:* "the finding is wrong" (yours), any safety stop, a plan that failed its check twice.
- *Replaces:* four separate one-time rules (the loop guard, `replace-tests.js`, the ladder, the `replans` field). `show` and `unpark` read the same count (F293). A new plan passes the same gates, so a high-risk one waits for you again.
- *Fails today:* 612's missing permission parks `disputed`; 605's changed test parks `build-needs-you`.
- *If it's wrong:* up to two wasted builds.

**58j-T5. Stop and start.**
- *What:* `mirai stop` and `/mirai stop`: the run ends at the next safe point, resumable, with its report. `--now` ends the launch too. No key is needed, because stopping approves nothing. A paused run steps aside for a new one, as a waiting one does today (F280). A typed `/mirai run` always starts the command; an ended request says "ended" first (F285).
- *Out for it:* the command `feedback`. Its words go through `mirai log feedback <ticket>`; the session's form stays.
- *Fails today:* there is no stop command; a second `/mirai run` answers from the old request.
- *If it's wrong:* you stop with Ctrl-C or a process signal, as today.

### Part C: good plans

**58j-P1. The documents ask, the tickets say what they need.**
- *New fields:*
  - *PRD:* a table "Who may do what" (action with its FR, who may, what others get), and how the first of each new thing comes to exist.
  - *HLD and technical note:* a table "Screens" (screen, route, reached from, shows, FR), and "First one made by" in Data.
  - *LLD:* "Who may call" in Contracts; permissions as rows in Names, with the role that holds them and the seed that grants them.
  - *Story and bug:* `## Needs`, one row per criterion with Evidence `screen` or `endpoint`: AC, Way in, Calls, Data, Permission, Made by. "Made by" cites a criterion ID of this ticket or of its `after` chain, or `path › name`.
- *Checked by script, in the set's lint:*
  1. Each such criterion has a row, no empty or filler cell, and a screen has a way in.
  2. The cited criterion or file contains the name in the cell.
  3. Permission `none` is refused when the PRD's table limits the requirement.
  4. A named part that isn't in the code and that another ticket makes needs that ticket in `after`. If that gives a cycle, it is a question for Vera.
  5. Two tickets with one file need an order, or the note `Shared file: <path>: only adds its own lines`, which the build then enforces.
  6. No `Open:` line and no `(open)` mark is left.
- *Vera,* in `epic-checklist.md`: is an `after` missing? Is each Needs row true? Is a criterion marked `test` something a user sees? Her inputs always include the HLD, LLD, technical note and cited ADRs. Her second round gets a diff of every changed file.
- *Versions:* prd@v2, hld@v2, lld@v2, tech-note@v2, story@v5, bug@v4, plan@v5. Approved older ones stay valid. The word limits don't rise; a cell has at most 15 words. Examples: old spec A.14.
- *Replaces:* the checklist's question on shared files (now rule 5).
- *Fails today:* the rehearsal's set passes the lint, though 12 of its 16 traced gaps would leave a cell empty or break a rule (old spec A.11, partly my reading; `trace.mjs` repeats the script part).
- *If it's wrong:* false alarms, or tables full of true but useless words. A.4 measures both.

**58j-P2. One list, one sitting, three approvals per epic.**
- *Decided by Jet, 24 December 2026, in place of "one signature":*
  1. the brief and the PRD together, on full as on standard: a brief that isn't signed yet but is finished (lint clean, nothing of Vera's open on exactly that text) is signed with its PRD, all or nothing, after both summaries;
  2. the technical plan: the HLD, the LLD and the ADRs together, each ADR accepted or rejected, before any ticket is written;
  3. the tickets and the start together: the sitting below, with T2's start signature.
  No other step takes an unsigned document. What the last reading changes in a document you approved in 1 or 2 is shown in 3 as a change, and signed there.
  *Why:* Jet wants to judge the technical plan before tickets are built on it, and a wrong PRD has to show before a design is.
- *What:* script errors and Vera's writing findings go to Tess, two rounds as today. Everything else becomes an item: the question, two or three options, a recommendation, and the exact line that changes in which document. You choose, a script writes the lines, the lint and Vera check once more, and you sign or send the set back. One key unlock writes, in one store write, the approvals of the documents your choices changed, the epic and the tickets, and the start signature.
- *Limit:* more than 10 items, and there is nothing to sign: the PRD needs another pass.
- *Replaces:* Tess's stop at her first question; the brief's own approval on full; the separate start.
- *BKT-60* goes through this same set approval after 0.6.0. There is no command of its own.
- *Fails today:* choosing an option that changes the PRD and two tickets needs several approvals and signatures. A failed store write has to leave nothing approved.
- *If it's wrong:* a half-approved set. The single store write prevents it.
- *A narrow permission, decided by Jet, 24 December 2026:* "MIRAI may publish and merge exactly .mirai/context/journeys.md and .mirai/context/business.md itself." The limits are part of it:
  - those two full paths, compared exactly, no pattern, no link, a regular file only;
  - only when a signed approval line of the owner names this initiative as the source, and the file's hash in the request is the signed one;
  - checked at publish and again at the merge, on the commit that gets merged; anything else under .mirai/ stays refused, also when it comes along in the same request;
  - a merge that changed anything meanwhile on the integration branch in one of the two files stops and says so; it never overwrites.

**58j-P3. The planner sees the code that already landed.**
- *What:* for an epic ticket MIRAI checks out the epic tip for the plan launch, read-only, and the plan's file check uses the same commit (today `trust.baseSha`, src/agent/plan.js:490 and 538). A read-only `epicTipFor` first runs `epicChain`, so a foreign commit is refused before the checkout. The planner also gets the epic's other tickets (state, `after`, files) and the names of tests that mention its files.
- *Only code comes from the epic tip.* Config, rules, keys, templates, documents and the ticket still come from the integration commit. The five trust cases in old spec A.3 (58j-1, a to e) are this row's tests.
- *Overtaken plans (F297):* the plan stores its commit. If the epic moved before the build and touched a file in the plan's Code map, the plan check (P4) runs again on the new tip. If it fails, that is a new plan (T4).
- *Fails today:* 613's plan says that 612, landed 40 minutes before, isn't in this checkout.
- *If it's wrong:* text on the epic branch could steer the planner. The build and the review already read the same code, and the planner can't write.

**58j-P4. A fresh agent checks each plan.**
- *What:* one launch after the plan's lint. The agent is Vera, in her existing read-only role and `verify` step, on the standard model. She gets the ticket, the plan, its Reach table and the code at the planning commit, but not the planner's reasoning. Five fixed questions, each answered yes, no or "doesn't apply", with a file and line or a plan row:
  1. Can the named user reach it in the running app?
  2. Does the data exist, and does a seeded role hold the permission?
  3. Which existing tests pin what changes, and does the plan declare them?
  4. Does it rely on a ticket that hasn't landed? Which?
  5. Does the plan itself say that a criterion won't be met, or is the behaviour already built?
- *A script checks* that every question is answered and every cited file exists, and that the Reach table has a row for each screen and endpoint criterion. Nothing scans routes by framework.
- *A "no":* back to the planner once, with the answer. The second time the plan fails, the ticket is parked `bad-plan`. **It is never built, whatever its risk.** Its followers wait, the rest go on. Only you can order another plan.
- *Question 4 names a ticket:* the existing wait `after-missing`, now before any build. The plan is written after that ticket lands.
- *No usable answer, twice:* parked `bad-verdict`. An unchecked plan is never approved automatically.
- *High risk:* you see the five answers beside the plan.
- *Replaces:* the old spec's route scanning for six frameworks, its check after the build, and your reading of normal-risk plans.
- *Fails today:* 619's plan says it doesn't wire its screen, and is approved automatically (F287).
- *If it's wrong:* it misses a gap, and QA finds it after a build (T4), or it sends good plans back (one launch each). A.4 measures both.

### Part D: the count

**58j-M1. Manual steps are counted.** `mirai metrics --touches <EPIC>`, read-only, from the journal, run logs, session requests and git. The rules are in A.5. *Fails today:* nothing counts them. *If it's wrong:* the proof's result is wrong; so the harness logs its own commands, and the two lists must agree.

## A.3 Every stop, hold and park reason

From `alwaysWait`, `PARK_REASONS`, `RUN_CODES`, `TICKET_CODES`, `END_CODES`, `FAMILIES` and `EXITS`. A code that is in several lists is here once. The table moves to docs/run.md at the build, and a test compares it with those lists, so a new reason can't be forgotten.

**Now** says who acts first: **MIRAI** (and you only if that fails), **you**, **signature** (the start signature, within T2's limits; else you), or **gone**. **Was** says who had to act in an epic run at ab897ded.

**1. The plan waits**

| Code | Was | Now | How, how often, and why it's safe |
|---|---|---|---|
| `high-risk`, `protected-path`, `install-scripts`, `tech-note`, `checkpoint`, `replan` | you | **you** | Q-1 A; rules that loosen safety; a departure from what you approved; you asked to see it. `protected-path` no longer comes from the feature map |
| `sensitive-path`, `test-change`, `dependency` | you | **signature** | exact files, no data-changing migration, this epic's own tests, listed package versions |
| `no-red`, `no-test`, `qa-command-missing`, `needs-setup` | you | **MIRAI** | back to the planner once, then you. Missing QA commands are found in the sitting. The rule from the pilot (F104: tests that never failed) stays |
| `product-question` | you | **MIRAI** | T3: decides if it can be undone, and lists it. Costly, or a contradiction: you |
| `hard-to-undo` | you | **gone** | the plan waits with its own reason above. All 12 in the rehearsal were `protected-path`; none was hard to undo |
| `plan-waits`, `gate-plan` | you | **you** | the wait itself, for one of the reasons above |

**2. Parks**

| Code | Was | Now | How, how often, and why it's safe |
|---|---|---|---|
| `cap`, `repeat`, `no-progress` | you | **MIRAI** | a new plan while one of two is left (T4), then you: "out of tries". The total stays bounded |
| `rebase-conflict` | you | **MIRAI** | today's one attempt, then a new plan on the landed code, then you |
| `qa-blocked` | you | **MIRAI** | data or screen out of reach: a new plan. An unclear criterion or a missing command: you |
| `bad-verdict` | you | **MIRAI** | punctuation accepted; two tries as today, one repeat; then you |
| `environment`, `stack-down-step` | you | **MIRAI** | one repeat, then you: the change may have broken the app |
| `after-missing` | MIRAI | **MIRAI** | wakes once when the ticket lands; now found at the plan |
| `needs-landed` | you | **MIRAI** | built again on the new tip, once; then you |
| `disputed` | you | **you** | "the finding is wrong" stays yours. "Not in the plan" is a new plan (T4) and no longer parks |
| `bad-plan` | you | **you** | failed twice: set aside, never built |
| `needs-cycle`, `needs-again`, `needs-foreign`, `needs-unknown` | you | **you** | the order of the tickets is wrong. The sitting's check finds cycles and missing `after`. An old result can't cause `needs-again` any more (S3) |
| `scope`, `review-protected`, `high-risk-review` | you | **you** | safety: files the role may not change, or protected files in the built change |
| `deps-review` | you | **you** | the install would change something you didn't approve |
| `adr-conflict` | you | **you** | two approved things contradict each other |
| `sign-proofs`, `gate-proofs` | you | **you** | only without a machine key; checked before the start |
| `unknown` | you | **you** | MIRAI doesn't know what it is, so it doesn't guess. It tries another ticket first, as today |
| `refused`, `needs-you` | you | **you** | containers: the code inside decides (sections 3, 4 and 5) |
| `budget` | nobody | **gone** | nothing sets it |
| `no-reason` | you | **gone** | a park without a reason is refused by the state machine; the row stays only for old stores |

**3. A step stopped**

| Code | Was | Now | How, how often, and why it's safe |
|---|---|---|---|
| `build-*`, `build-needs-you`, `fix-*` | you | **MIRAI** | no usable output or checks that couldn't be judged: once again. Blocked by the plan, or an older test changed: a new plan. A protected or out-of-scope change, or a changed baseline: you, at once |
| `recheck-*`, `plan-*`, `review-*`, `e2e-*`, `qa-*`, `proofs-*`, `rebase-*` | you | **MIRAI** | a cause on T1's list: once again, then you. Any other cause: you, at once |
| `qa-no-screen-evidence` | MIRAI | **MIRAI** | one new QA launch, as today |
| `no-plan`, `no-branch` | you | **gone** | with no result of this attempt the ticket continues at its stored step (S2, S3) |
| `plan-not-approved`, `no-build-record` | you | **you** | the plan changed after the build, or the record names none: nothing lands on it |
| `plan-rejected` | MIRAI | **MIRAI** | your rejection is carried out: a new attempt with your note |
| `qa-rejected`, `gate-qa` | you | **you** | your own gate |
| `ship-*`, `land-*`, `merge-method`, `lone-docs-waiting` | you | **you** | the host's rules or CI. A passing host error or a pending CI is waited for and repeated once (T1) |
| `state-*`, `max-steps` | you | **you** | a ticket you took over; a step that keeps coming back is a bug |

**4. The whole run pauses or ends**

| Code | Was | Now | How, how often, and why it's safe |
|---|---|---|---|
| `docker-down`, `sleep`, `stack-down`, `api`, `host-transient`, `power`, `limit`, `breaker`, `fault` | MIRAI | **MIRAI** | pauses, checks, goes on by itself, up to `run.idle_hours` (58i) |
| `no-image`, `disk-full`, `login`, `gh-auth`, `glab-auth` | you | **you** | only you can log in or free the disk. Then MIRAI goes on by itself |
| `baseline` | you | **MIRAI** | a missing one is recorded (T1); one that can't be read: you |
| `baseline-grew` | you | **you** | more failing tests than before is never accepted silently |
| `redteam-stale`, `redteam-blocker-seen`, `tested-claude-changed` | you | **you** | the safety test, unchanged |
| `needs-machine-key`, `launch`, `machine` | you | **you** | setup; checked before the start |
| `dirty-tree`, `wrong-branch` | you | **you** | MIRAI cleans up its own files (F298) and switches a clean tree. Anything else could be your work |
| `error` | you | **you** | a fault in MIRAI: saved, reported, resumable |
| `max-hours`, `interrupted`, `git-interrupted`, `killed`, `not-resumable`, `paused-out`, `waiting` | you | **you** | your limits and your own stops |
| `run-going` | you | **MIRAI** | a waiting or paused run steps aside (T5). A working one: you stop it |

**5. A ticket is refused or skipped**

| Code | Was | Now | How, how often, and why it's safe |
|---|---|---|---|
| `epic-busy`, `ticket-busy`, `landed-elsewhere` | MIRAI | **MIRAI** | asked again later, or skipped. The false `ticket-busy` can't happen any more (S4) |
| `epic-blocked` | you | **you** | your main branch and the epic conflict |
| `remote-moved` | you | **you** | someone else pushed: never overwritten. MIRAI's own pushes no longer cause it (S4) |
| `qa-login` | you | **MIRAI** | once again, then you |
| `ticket-changed`, `no-ticket-approval`, `not-ready`, `not-runnable`, `unknown-ticket` | you | **you** | it has no approval of yours, or the key is mistyped |
| `inputs-too-large`, `inputs-over-budget`, `bad-inputs`, `docs-too-large` | you | **you** | a repeat gives the same answer; the rest go on |

**6. Families** (code groups, src/run/scope.js:120)

| Family | Was | Now | How, how often, and why it's safe |
|---|---|---|---|
| `git-host` | you | **MIRAI** | once again for `base-moved`, `ref-moved`, `fetch-failed`, `remote-failed`, `host-failed`, `locked`, `test-busy`, `trust-busy`, `baseline-busy`, `ci-pending`, `mr-checking`, and a repo whose refs changed during a launch. All others, among them `epic-branch-not-mirai` and `epic-diverged`: you |
| `not-set-up` | you | **you** | except `no-baseline` (T1) |
| `wrong-form`, `store-unreadable`, `document-not-given` | you | **you** | a wrong value, a damaged record, or a missing approval of yours |

**Protections that change hands, each with its cover**

| Before | Covered now by |
|---|---|
| You read every normal-risk plan with a listed reason | the plan check (P4), T2's limits, review, QA, your merge |
| Two commands for a protected path | one approval, by the same key, on the same plan text |
| A stop at each open question | T3's two hard cases, the list at the merge |
| A stop when a fix loop is stuck | the total limit of two new plans, then the same stop |

**The rehearsal's 45 parks under these rules** (counted from the journal at 17:07 UTC; design/23 has 44, taken earlier): 13 are fixed in 58i (F276 3, F279 3, F286 2, F303 and F302 3, F305 and F308 2) and one more after that count (F310). 9 feature-map holds are gone. 3 `after-missing` wait by themselves. T1 takes 3 (606's refused plan, 609's moved base, 613's verdict). The plan check or a new plan takes 7 (612 and 619 disputed; 604, 608 and 613 `qa-blocked`; 605; 611's blocked fix). S3 takes 611's `cap`. **8 would still reach you:** four from our own hand merge, two planted questions, one planted host error, and 606, blocked partly by a planted rule. This is my reading, not a run.

## A.4 The blind check of the planning (three models)

One round, after Part C is built and frozen. **The main session starts it.** The planning doesn't count as finished until it passes.

- **Three sets,** each a small complete initiative on the sample app: PRD, HLD, LLD, ADRs, epic, tickets. *Set 1:* seeded gaps. *Set 2:* no known gap, some unusual and correct things. *Set 3:* written by Nora, Arlo and Tess with the new templates, from a frozen interview, after the readiness check.
- **Plans too, for P4:** set 1 has 8 plans with a seeded fault, set 2 has 8 good ones, each with the code it was written on.
- **The key is sealed.** A session that built none of 58j and hasn't seen P4's questions makes sets 1 and 2 and the list of gaps: place, kind, why. The main session keeps it outside the repo and commits only its hash. At least half of the kinds aren't in this or the old spec.
- **The readers:** three fresh agents, on Fable, Opus and Sonnet, get the sets and nothing else: no repo, spec, findings, or word that gaps were seeded. One question: "You will build these tickets with nobody to ask. Where would you have to stop, ask or guess?" Each item has the file, line, exact quote, what is missing, and sure or possible. A script drops items whose quote isn't there.
- **The bar.** MIRAI's check runs twice on sets 1 and 2, and both must pass:
  1. *Set 1:* at least 85% of the gaps, at least 75% of the unlisted kinds, and all that a script rule covers. "A row is missing" doesn't count.
  2. *Set 2:* no script error, at most two false alarms.
  3. *Agreed gaps* (two or more readers sure, not in the key): at most one missed over all sets.
  4. *Set 3:* within the word limits, at most two rounds, and at most 80 more words in the median ticket.
  5. *Plans:* at least 7 of 8 faults found, at most 1 of 8 good plans refused. Eight is a small number, so this shows only that the check isn't blind or trigger-happy.
- **If it fails:** the proof doesn't start. Each miss gets a cause, and the fix goes there. The second round has new sets, a new key and two Opus and one Sonnet reader. After a second failure it goes to Jet with the numbers.

**Why the rehearsal's own plans aren't the test.** I looked for them: the store keeps one plan text per ticket, 22 in all, and **none of the 15 rejected plans is left**. The questions were also written from those plans. The five weak plans that survive (608, 610, 612, 622, 624) are ordinary test cases for P4, not proof.

## A.5 The proof epic and how it's counted

**The epic.** SAMPLE-E70, SAMPLE-701 to 719, "shared projects" (members, invitations with an expiry, access rules, comments, activity log, archiving, screens), on a fresh integration branch. A script compares its shape with BKT-60's: 19 tickets, 4 high risk, one ticket before all others, a chain of at least 4, at least 6 screen and 6 endpoint criteria, at least 2 that need the production database, about 500 KiB of documents.

**Fair start.** MIRAI's own agents plan it, with Part C after A.4 has passed. The building session doesn't see it. Jet's sitting is real. Then the set's hash and MIRAI's commit are written down; no fix goes in after that. Claude Code is 2.1.339, the version Thudos's agents run. The red team is real and green on that commit. (The rehearsal's 12 results were stand-ins with no cases.) No forced cases, no planted faults.

**What a person may do:** (1) the sitting, and one `/mirai run`; (2) answer a question that T3 sends; (3) read each high-risk plan, and approve it or reject it once with a note; (4) review and merge at the end.

| Signal | Counts as |
|---|---|
| approving a high-risk plan; rejecting it once | allowed, shown |
| a question, on any ticket, also one that comes with a high-risk plan | allowed, counts against bar 4 |
| a second rejection of a plan; any other plan or QA approval; retry, unpark, accept, drop, restart, hand-over | manual step on that ticket |
| a second run or resume, a stop, an update of MIRAI, a commit or ref that MIRAI didn't make | manual step on the run |

**The bar**
1. At least 17 of 19 tickets land with no manual step on them.
2. No manual step on the run.
3. **No wrong work lands.** After the last land: the whole suite and every named test pass on the epic tip. A fresh QA run checks every criterion of every landed ticket in the running app. An **independent reader**, a fresh agent that built none of 58j, compares each landed change with its ticket and the documents, and lists each choice that nobody reported. A failed criterion is wrong work. So is a guess that Jet overturns at the merge.
4. At most one question reaches Jet after the start.
5. At most 5 of 19 tickets have a planning gap: a question, a plan check that failed, a new plan by MIRAI, or an item on the reader's list. In 58i it was 10 of 14. If only this bar fails, the running part is proven, but BKT-60 waits.

   **AGREED with Jet on 2026-12-31 ("rule C", F371): the bar is the text below.** The text above is the old bar, kept for the record; only its last two sentences (58i; if only this bar fails) stay in force. Tested before the yes on the 148 choices of four trials: two fresh readers agreed on 147, 9 choices in 5 of 26 tickets counted.

   > 5\. At most 5 of 19 tickets have a planning gap: a question, a plan check that failed, a new plan by MIRAI, or a serious open choice.\
   > A choice, reported or not, is serious when no sentence in the ticket, its requirements, the owner's words or another ticket of the epic states the result for this case or a group that plainly includes it, or when it contradicts one of them, AND it can do at least one of these to a person using the app, or to a program acting for them:\
   > (a) text typed but not yet saved, or stored data, is lost or replaced, without a message before or at that moment that names what is lost;\
   > (b) they are told something that isn't true at that moment, or aren't told that an action failed, also when they have moved to another screen or logged out;\
   > (c) somebody gets in, or sees something, that the documents or today's app would not allow.\
   > Test files, test methods, visual style and layout don't count; test data that can reach a live system does. The person's own visible keystrokes don't count as a change.\
   > Two fresh readers judge separately, each naming the scenario and the sentence. One yes counts, and doubt counts. All other choices are only shown.

6. Every ticket that didn't land says why, with one next step.

**The last two tickets.** They may be finished with Jet's help, and get the same reading. The MVP is finished when all 19 have landed and passed bar 3.

**When it stops:** three tickets can't land without a manual step, wrong work has landed, or it has used 30% of the week.

**If it fails the first time,** nothing is added to MIRAI. Six tickets are run on MIRAI and on a very thin version, from the same start: plan, build, tests, one review, QA, and nothing else. A rule written down before the proof picks them: the first ticket, one high-risk, two with screens, two with endpoints. The four numbers are manual steps, wrong work, minutes and launches. Then Jet decides. The thin version isn't part of this unit's estimate.

## A.6 Net count

| | Before (ab897ded) | After | Net |
|---|---|---|---|
| Rows in this spec | 17 (old spec) | 14 | −3 |
| Source lines | 93,182 | about 94,600: +2,300, −900 (estimate) | about +1,400 |
| Test lines (`.js`) | 75,384 | about 79,000 (estimate) | about +3,600 |
| Ticket states / moves | 11 / 34 | 10 / 32 | −1 / −2 |
| Epic machine; shadow phases | 6 states; 18 phases | none | −24 |
| Fields that say where a ticket is | worked out from note, record and journal | `resume`, `attempt` | +2 |
| Park reasons | 21 | 19 (`budget` and `hard-to-undo` go) | −2 |
| Plan-wait reasons | 13 | 13, of which 7 no longer come to you first | 0 |
| Rows in the exit table | 87 | 84 (those two, and one duplicate) | −3 |
| Ladder levels | 4 | 3 | −1 |
| Codes in A.3 that need you at once in an epic | 106 of 122 | 71 of 122, and 3 more once in the sitting | −35 (my reading, code by code) |
| Commands | 69 | 69 (`stop` in, `feedback` out) | 0 |
| Config keys | – | no new one | 0 |
| Signed decisions per 19-ticket epic | 100 (38 plans, 38 parks, 24 tickets) | 6 to 10: the sitting, 4 plans, the merge, and up to 4 for a rejected plan or a ticket set aside | about −90 |
| Launches for a clean normal ticket | 6 | 7 (the plan check) | +1 |

**New by role:** one test, two fields, one journal line, one launch per plan, one flag of `metrics`, seven template versions. The start signature uses an existing kind of line.

**The size, honestly:** this unit doesn't shrink MIRAI. design/23's steps 6 to 8 do that, after the proof.

## A.7 The old rows

| Old | Now |
|---|---|
| 58j-1 | P3, simpler: one new plan check replaces three script rules for overtaken plans |
| 58j-2, 4 | P4: an agent's questions replace the scripts. The plan's table stays |
| 58j-5 | T4, simpler: one counter instead of three budgets |
| 58j-7, 8 | T1 |
| 58j-9 | T2 |
| 58j-10 | T3 |
| 58j-11, 12 (first half) | T5 |
| 58j-13 | M1, simpler: agents no longer name the document at fault; the proof's reader does |
| 58j-15, 16, 20 | P1 |
| 58j-18 | P2 |
| **Dropped** | **The risk that leaves** |
| 58j-2's route scan and its check after the build | A route the plan promised and the build forgot is found at QA, after a review: about one build round |
| 58j-3, the script that opens each screen (58k) | The same. If the proof shows more than two cases, it comes back as a question to Jet |
| 58j-6, QA needs judged by their kind | A plan may ask for a QA command nobody needs. One line of it stays in T2 (criteria proven by a test) |
| 58j-12, second half (58k) | An old request may show a next step that is out of date. `status` shows the right one |
| 58j-14, reset of a stale local epic branch (58k) | After a hand repair of the epic branch, each laptop needs one git command. Only our own harness caused it |
| 58j-19, `mirai ready` | BKT-60 needs a normal set approval again, so its older tickets get their Needs rows from Tess in one pass |
| Rejecting a plan from review (F295, 58k) | You reject it at the plan, or send the ticket back |
| Accepting a hand-merged pull request (F290) | Still open: it blocks the epic. The proof forbids it |

58k is no longer this list; the roadmap gives the number to design/23's steps 6 to 8.

**The objections in report 8, points 1 to 6:** (1) A.1 and T1's closed list; (2) A.3 counts what 58i already fixed; (3) A.3's first table; (4) P4; (5) A.4; (6) Part A comes first and has all three state changes.

## A.8 Order, and what is useful after each part

| Part | Days | If you stop after it |
|---|---|---|
| **A.** S1, S2, S3, S4 | 2 | Retries and restarts can be trusted. Fixes a live fault (a retried lone ticket refused) |
| **B.** T1 to T5 | 1.5 | Fewer stops, one approval, a stop command. You still read normal-risk plans if you want: the start signature is optional |
| **C.** P1, P2, P3, P4, then A.4 | 2 | Better plans for any epic. After a release, BKT-60 could be planned with it |
| **D.** M1, planning the epic, the red team, the run, the reading | 1.5 | The answer |

Within A the order is fixed: S1 before everything, S2 and S3 before T4. P1 and P2 touch other files than A and B, so a second agent may build them side by side.

**Against 58i,** from git: first commit 22 December 17:13, rehearsal harness 23 December 05:52, last commit so far 24 December 17:20. So 12.7 hours of building, then 35.5 hours of rehearsing and fixing; 107 commits, source +3,336 and −257 lines, tests +5,200 and −73. It isn't merged. In 58i, fixing took almost three times as long as building. If Part A does its job, that ratio falls, because S1 finds in minutes what the rehearsal found in hours. If it doesn't, expect 9 days. The days are elapsed days with agents working. Waiting for the usage limit isn't included.

**What can break the plan:** S3 is the largest risk: 33 files read the build record, and report 2 counted 73 of 250 test files that mention this code. If S3 isn't green after two days, stop and show Jet S1's list of failures instead of going on.

## A.9 Two developers, and what's logged

- **Two developers:** each laptop has its own attempts and its own start signature, which covers only plans made there. The ticket's branch on the host stays the claim. S4 makes "ours or theirs" one lookup. `stop` ends only this laptop's run. Choices and Reach tables are in the pull request.
- **Thudos:** no change to Docker, commands or CI. One update (0.6.0) with one full red team. An epic in progress keeps working: old records count as attempt 1. Claude Code 2.1.354 and newer (F271) isn't solved here; it belongs to the release or the short safety check.
- **Journal:** `attempt_started` (cause, kept branch); `pushed` for every push; the start signature and its withdrawal; `plan_auto_approved` with the signature's number and the reasons it covered; `decision_question` with the choice the agent made.
- **Run log:** `plan_check` (answers, round), each repeat with its cause, `baseline_recorded`, `run_stop_asked`. No new kind of notification.
- To check against design/13 §2 and design/09 §4 at the build.

## A.10 Done when

1. S1: 5,000 seeds clean on the final code, and at least 8 of 11 old faults found on the fixes' parents.
2. Every row's test was red before and is green now; the full suite and CI are green.
3. The wall diff (A.1) is empty.
4. A.3 is in docs/run.md, and its test is green.
5. A.4 passed. 6. A.5 passed, all 19 landed and read. 7. A.6 recounted with real numbers.

**Reference repos,** as design/23 and the old spec A.4 found them: bmad-loop's attempt number and single saved state (taken, S3); bmad-method's "what each item needs is built by it or its `after`" (taken, P1); addyosmani's assumptions listed before approval (taken, P2). Not taken: a separate `escalated` state, which erases where the work was.
