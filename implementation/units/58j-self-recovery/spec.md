---
unit: "58j"
name: self-recovery
status: "Spec draft for review; not built, not merged. The goal and the route are Jet's (2026-12-24): finish 58i, build 58j, prove it on a new 19-ticket epic with no help, then one release (0.6.0) and BKT-60. Every technical choice is mine, marked as such in A.6. Three questions are open (Q-1 to Q-3)."
roadmap: "changes design/07 rows 4b and 5b: 58j comes before the release, not after the cost review, and its content changes from 'the rest of design/22 Unit 2' to what the 58i rehearsal showed. Plan-first batching and parallel lenses leave 58j (A.7)"
depends_on: ["58i"]
evidence: "the 58i rehearsal as it stood 2026-12-24 08:10 UTC (still running: 8 of 19 landed); code read on unit/58i-build at 1d3ce2a5"
---

# Unit 58j: self-recovery (an epic that finishes by itself)

## What stopped the 58i rehearsal

8 of 19 tickets had landed when I read it, and as far as the files show only 603 did so with nobody touching it. A human was needed 32 times (M1 to M32, each in A.1). By cause:

| What a human had to do | Steps | Cause | Removed by |
|---|---|---|---|
| Settle, reject or re-plan a ticket whose screen, data or permission nobody had made | M17–19, M24, M27, M28, M30, M31 | MIRAI | rows 1, 2, 3, 5 |
| Answer a planner's question, or approve a normal-risk plan | M7, M13, M25, M32 | MIRAI's rules | rows 9, 10 |
| Write QA commands; retry over a typo | M10, M29 | MIRAI | rows 2, 6, 7 |
| Stop or restart the run, or type a command twice | M4, M9, M16, M21 | MIRAI | rows 8, 11, 12 |
| Work around MIRAI bugs | M3, M5, M6, M12, M14, M15 | MIRAI | fixed in 58i; row 4 for M12's cause |
| Repair what our own git commands broke | M11, M20, M22, M23 | our harness | row 14 for M22 |
| Approve high-risk plans; play the planned test cases | M1, M8; M2, M26 | your gate; our test | Q-1; none needed |

**One cause is new (F296):** in an epic, the planner reads the integration branch, not the epic branch, so it never sees the code of tickets that already landed. That probably explains 606's blocked build and 612's missing permission. I found it in the code; the build starts with a test that shows it.

## What changes for you

- **A plan that can't work goes back to the planner, not to you.** A script checks that each screen has a way in and that its data and permissions exist. The planner gets the exact reason, twice at most. Then the ticket parks.
- **A gap found later costs one automatic re-plan** instead of a park.
- **What can be known at the start is asked once, at the start** (Q-2).

High-risk plans, rejected plans, protected paths, new dependencies and unproven evidence keep their protection.

## What 58j builds

Tests are in A.3, one per row.

| Row | What | Removes |
|---|---|---|
| 58j-1 | The planner works on the epic's latest code, once MIRAI has accounted for every commit on it. Rules, config and keys still come only from the integration branch. | M24, M27 (likely) |
| 58j-2 | **Reach table:** the plan says how a user gets to each screen or endpoint, and who makes the route, data and permission. A script checks it. | M10, M17–19, M24, M28, M30, M31 |
| 58j-3 | **Reach probe:** after the build, a script logs in and opens what the table promised, before review and QA. | the same, as a second net |
| 58j-4 | A plan that needs a ticket not landed yet waits for it, and is planned again when it lands. | M12's cause |
| 58j-5 | One automatic re-plan, with the exact reason, for three known causes. | M17, M24, M27, M30 |
| 58j-6 | QA commands are requested only where a named test doesn't already prove the criterion. | M10 |
| 58j-7 | An evidence reference that differs only in punctuation from exactly one real run is accepted as that run. | M29 |
| 58j-8 | The run records a missing test baseline itself. | M21 |
| 58j-9 | A shorter always-wait list (A.2), and one answer from you instead of two. | M7, M13, M25, M32 |
| 58j-10 | Questions with a safe answer don't stop the ticket (Q-3). | M7, M13, M25 |
| 58j-11 | `/mirai stop`. | M9 |
| 58j-12 | A run command always runs; the session's next step is always current. | M4, M16 |
| 58j-13 | A manual-step counter. It removes nothing, but the proof needs it. | – |
| 58j-14 | A stale local copy of the epic branch is reset, with a backup. | M22 |

## Done when

1. Each row's test fails before and passes after, and the causes in A.1 are replayed in CI with stub agents.
2. **The proof run** (A.5): a new 19-ticket epic, real agents, one `/mirai run`. **At least 17 tickets land with no manual step, and no wrong work lands.** A restart, a repair or a MIRAI update by a human fails it.
3. The full suite and a full red team (`--kept`, Claude Code 2.1.339) are green.

## Cost

- **Build:** 1 to 2 days by an agent. 58i's first rows, a similar number, took about a day.
- **Proof run:** roughly 13 hours plus your answering time, and about 10% of a week, scaled up from 58i's 8 tickets.

## Thudos impact

One release (0.6.0) and **one full red team for 58i and 58j together**, about 50 minutes in your terminal: `mirai redteam run --kept`. `--kept` matters: Thudos's agents stay on Claude Code 2.1.339, because 2.1.353 is held back until unit 58a (F198, F223). BKT-60's approved tickets stay valid; plans already waiting there may be planned again.

## What 58j does not solve

- **High-risk tickets still wait for you,** unless you choose B in Q-1.
- **A ticket that really needs a new QA command** (time, a schedule, an import) still waits for you to add it.
- **One early park can fail the proof:** a parked ticket holds the ones after it, and only two may be missing.
- **A script sees that a screen opens, not that it is right.** Review and QA judge that, as today.
- **A PR merged into the epic branch by hand** still blocks the epic (F290), and a badly cut ticket set is only noticed earlier, not repaired.

## Questions for you

**Q-1. Do you still read each high-risk plan?** BKT-60 has four, so this decides whether "without me" is literally true.
- **A.** Yes. Other tickets go on meanwhile. Expect about three short sittings, because the later plans need the earlier code.
- **B.** You sign the four tickets by name at the start, and their plans run unread.
- **Recommended: A.** B gives up your only look at a migration or permission plan before it is built. Decide on B after the proof, if you changed none of the four plans.

**Q-2. One signature at the start for two routine reasons?** These are a normal-risk plan touching permission or migration files that its approved ticket names, and a plan changing a test this same epic wrote.
- **A.** Both, for this epic only.
- **B.** Only the first.
- **C.** Neither; each plan waits.
- **Recommended: A.** Tests from before the epic still wait for you.

**Q-3. A product question where the agent has a reversible answer: go on or ask?** Nine plans asked one.
- **A.** It goes on with its answer, and you see the list at the epic merge. It still asks about money or law, the audience, contradicting documents, and points the ticket leaves open.
- **B.** It always asks, as today.
- **Recommended: A,** with less certainty than the others. In 604 and 606 the proposed answers were accepted. In 605, 609, 613 and 615 the question was where a screen belongs, and the first plans were wrong; the reach table now catches that kind. The risk is a wrong guess you see only at the merge.

---

# Appendix

## A.1 Every manual step in the 58i rehearsal

Sources: `results/run.json`, `run-lines.txt`, `jet-decisions.json`, `plan-reads.md` of the probe home, and findings F270 to F295 on unit/58i-build. I did not read the probe's store (not allowed), so steps that left no trace in those files may be missing. "The human" was the harness or the main session standing in for Jet. Steps on the lone ticket SAMPLE-620 are left out: it isn't part of the epic.

| # | Ticket | What the human did | Cause | Removed by |
|---|---|---|---|---|
| M1 | 601 | approved the high-risk plan | gate | stays (Q-1) |
| M2 | 601, 602 | wrote and committed `qa-mysql-migrate` | our test, on purpose | none; the proof's config has what its approved tickets name |
| M3 | 601 | settled a dispute, `--accept QA-1..4` | MIRAI, F276 | fixed in 58i |
| M4 | run | stopped a run that waited 10 h; typed a refused approve, then a run of 601 alone, then the epic | MIRAI, F277, F278 | F277 fixed in 58i; 58j-12 |
| M5 | 604, 606, 612 | unparked and rejected plans that declared an unprotected file | MIRAI, F279 | fixed in 58i |
| M6 | 616 | settled a dispute | MIRAI, F275, F276 | fixed in 58i |
| M7 | 602 | approved a plan: a no-test row and a question | MIRAI's rule; product question | 58j-9, 58j-10 |
| M8 | 608, 610 | approved two high-risk plans, both with a question | gate | stays (Q-1) |
| M9 | run | stopped it with a process signal | MIRAI, F280 | 58j-11 |
| M10 | 608, 610 | wrote and committed two QA commands | MIRAI, F281, F289 | 58j-2, 58j-6 |
| M11 | run | committed the config, restarted after `dirty-tree` | our harness wrote the config mid-run | none; the proof forbids it |
| M12 | 608, 610, run | restarted after the epic deadlocked on 603 | MIRAI, F282, F283 | deadlock fixed in 58i; its cause: 58j-4 |
| M13 | 604, 606, 612 | approved the re-plans, answering 604's and 606's questions | MIRAI's rule, after M5; product question | 58j-9, 58j-10 |
| M14 | run | restarted it: approvals given during a build were ignored | MIRAI, F288 | fixed in 58i |
| M15 | 608, 610 | unparked after a failed wake | MIRAI, F286 | fixed in 58i |
| M16 | run | typed `/mirai run` twice at three restarts | MIRAI, F285 | 58j-12 |
| M17 | 619 | has to settle a dispute: the screen isn't mounted (still parked) | MIRAI, F287 | 58j-2, 58j-5 |
| M18 | 604 | added demo teams to the app (PR 71), unparked | MIRAI, F289; our app had no team | 58j-2, 58j-3 |
| M19 | 608 | unparked after the same missing data | the same | 58j-2, 58j-3 |
| M20 | 610, 612 | force-pushed the epic branch, moved the seed (PR 74), baseline, epic sync, unparked | our harness: a hand merge; MIRAI has no accept, F290 | none (see "does not solve") |
| M21 | run | restarted after `no-baseline` | MIRAI, F291 | 58j-8 |
| M22 | 610, 612 | reset the local epic branch, unparked | MIRAI, F290, after M20 | 58j-14 |
| M23 | 606 | unparked, rejected the old plan again | our git fetch during a launch; F292 | fixed in 58i; the proof forbids it |
| M24 | 612 | settled a dispute: nobody had the new permission | MIRAI, F293 | 58j-1, 58j-2, 58j-3, 58j-5 |
| M25 | 606 | approved its next re-plan | MIRAI's rule | 58j-9, 58j-10 |
| M26 | run | raised and lowered the usage reserve | our test, on purpose | none |
| M27 | 606 | parked again: the frozen route, and a seeder test the plan didn't declare | our test on purpose; MIRAI, F293 | 58j-1, 58j-5 for the second reason |
| M28 | 613, 615 | approved plans that asked where the screen should appear | MIRAI, F287 | 58j-2 |
| M29 | 613 | unparked after a one-character typo in QA's verdict | MIRAI, F294 | 58j-7 |
| M30 | 613 | ordered a re-plan: mount the screen | MIRAI, F287; our ticket text pulled both ways | 58j-2, 58j-3, 58j-5 |
| M31 | 605, 609, 615 | approved 605 and 609, then read and rejected all three | MIRAI, F287, F289 | 58j-2 |
| M32 | 613 | unparked, then approved, for one feature-map row | MIRAI's rule | 58j-9 |

Not counted: MIRAI was updated several times during the rehearsal to install fixes. The proof run allows none.

**Two corrections to the findings.** F294 says QA's second try doesn't get the references it may cite. It does: `evidence_you_can_cite` (src/agent/qa.js:630, there since 51f). The second try repeated the typo anyway, which is why 58j-7 is a script rule and not more text for the agent. F289 asks to show parks with one cause as one decision. With 58j-2 and 58j-5 those parks shouldn't happen, so that part is left out.

**The new cause: F296.** The number is used only in this spec so far; the row in findings.md is added on unit/58i-build. In an epic, the planner reads the integration branch's code, never the epic's. Before each ticket the queue goes back to the integration branch (src/run/queue.js:833), and nothing switches before the plan step. The plan's file check also uses the integration commit (`filesAt(store, trust.baseSha)`, src/agent/plan.js:538). The build starts from the epic tip instead (src/agent/build.js:628). The planner does get the approved plans of sibling tickets as text (src/agent/inputs.js:294), but not their code. Read from the code, not reproduced: 58j-1's first test shows it.

## A.2 The always-wait list

The list is `alwaysWait` in src/agent/always-wait.js:103. "Seen" is from the rehearsal's plan gates.

| Reason | Seen | Stops a normal 19-ticket epic? | Proposal |
|---|---|---|---|
| high-risk | 601, 608, 610, 615 | yes, 4 times | keep; Q-1 |
| sensitive-path | 601, 604, 608, 610, 612 | yes, in any epic about roles | **once at the start** (Q-2), only when the approved ticket's `files_likely` names the file or its folder; else wait |
| product-question | 602, 604, 605, 606, 608, 609, 610, 613, 615 | yes, the most common | Q-3 |
| protected-path | 604, 606, 612 (false, F279); 613 (feature map) | yes, each screen ticket | keep; **narrow the cause:** no ticket edits the feature map (below) |
| qa-command-missing | 606, 608, 610 | yes | keep; fewer rows ask (58j-2, 58j-6) |
| test-change | none; needed by 606 | likely | **once at the start** (Q-2) for a test file this epic added; a test from before the epic waits |
| replan (after your rejection) | 604, 606, 612, and 605, 609, 615 later | only after a rejection | keep |
| no-test | 602 | sometimes | **narrow:** no wait when the criterion's Evidence line is a `command` that exists: that command proves it at QA |
| no-red | none | sometimes | keep |
| dependency, install-scripts, tech-note, checkpoint | none | rarely | keep |

- **The feature map.** It lives in `.mirai/`, which the core rules protect (registry/protected-paths/core.toml, rule `mirai`). A plan may no longer name it: the plan check refuses the row and says the route belongs in the reach table. QA gets the routes from there. The map is refreshed once, for your approval, at the epic merge, with the existing `mirai setup verify-app`. No protected path is opened.
- **One answer, not two.** Today a plan with a protected path, a dependency or an install script parks (`hard-to-undo`, src/run/queue.js:603), so you unpark it and then approve it. Since 58i-19 a waiting plan holds nothing (src/run/queue-pick.js:90), so the park has no use. The plan just waits.
- **The start signature (Q-2).** Given in the terminal with your key, when you approve the epic and its tickets. It names the epic, the content hash of each ticket, the two reasons and the rules version. It ends when the epic merges, when you withdraw it, or for any ticket edited later. Each automatic approval names it. `ALWAYS_WAIT_RULES` goes from 2 to 3.

## A.3 How the rows work

| Row | Test (red before, green after) |
|---|---|
| 58j-1, code | A ticket planned after 602 landed: the planner's checkout and the plan's file check both have 602's files. |
| 58j-1, trust boundary | Green from the start for the rules, red for the plan step (it doesn't look at the epic branch today). In test/trust/epic-trust.test.js, at the plan step: (a) an epic branch with a commit nobody accounts for: refused `epic-branch-not-mirai`, no checkout, no launch; the same when that commit arrives after an earlier plan. (b) An accounted-for epic tip that drops a `[gate] protected` entry, sets `autonomous_allowed`, adds a QA command and a public key, and edits a context file and the ticket: the plan launch has the integration branch's config, rules, keys, template, documents and ticket; the plan check and the always-wait list still use the dropped entry and don't know the new command; the new key signs nothing. (c) HEAD is exactly the checked commit at the launch, and the tree is unchanged after it. (d) 53-8's guard over `src/` also fails when the plan step takes config, rules, keys or documents from the epic tip. |
| 58j-2 | The plans of 604, 605, 609, 612, 613, 615 and 619, rebuilt: each refused with its reason; the corrected 613 plan passes. |
| 58j-3 | A screen that isn't mounted, a missing team and a 403: each goes to a fix round with no review or QA launch. |
| 58j-4 | 608 needing 603: no build launch and no park for you; planned again after 603 lands. |
| 58j-5 | Each of the three causes: one re-plan, then a park the second time. After a rejection of yours the re-plan is still there. `show` and `unpark` give the same count. |
| 58j-6 | The six rows of 608 and 610: the two with a named test ignored, the ones with arguments refused. |
| 58j-7 | 613's verdict is accepted as the fail it was. Two possible matches, or a changed letter, is still refused. |
| 58j-8 | A commit on the integration branch during a run: the run goes on. A baseline that grew still stops it. |
| 58j-9 | One case per reason in A.2: waits or not. A plan that waits needs one approval and no unpark. |
| 58j-10 | 604's question goes on and is listed at `review-mr`; 614's open point waits. |
| 58j-11 | A working, a waiting and a paused run each end, resumable, with a report. |
| 58j-12 | An ended request followed by `/mirai run`: a new run. An old request's next step matches the ticket's state now. |
| 58j-13 | On logs shaped like 58i's, it finds the steps of A.1 and tells allowed answers from manual steps. |
| 58j-14 | 610's case goes on. A host branch that lost a landed ticket is still refused. |

- **58j-1, the code.** For a ticket in an epic, MIRAI checks out the epic tip (read-only role, no branch) for the plan launch and goes back after it. The plan's file check uses the same commit. With no epic branch yet, the integration commit is used as today. The planner also gets a list of existing tests that name the files' classes or modules it may change, so that it declares a `test-change` in time.
- **58j-1, the trust boundary.** The planner now reads a branch that isn't the trust root, so two things must hold.
  - *The epic code it sees is accounted for.* The plan step takes the tip through `epicFor` (src/epic/branch.js:102), the function the build uses. It verifies the signed epic record, runs `epicChain` over every commit the integration branch doesn't have (src/epic/chain.js), syncs, and refuses a foreign commit before anything is checked out. MIRAI then checks out the exact commit that passed, not the branch name, and compares HEAD and the tree again right before the launch and after it.
  - *The epic tip supplies code only.* Three things come from it: the checkout, the file list and the list of existing tests. Everything that decides something still comes from the integration commit: the trust snapshot, config, registry, protection rules, keys, plan template, ticket and documents (src/trust/snapshot.js:99; `expectBase: trust.baseSha`, src/agent/plan.js:571, checked in src/agent/run.js:325). That is 53-8's rule, now for the plan step too.
  - *What this doesn't prove.* The chain shows how a commit got there, not that its text is harmless. Code written by an earlier agent could try to steer the planner. The build and the review already read the same code. The planner can't write, and its plan passes the same checks and gates.
- **58j-2, the table.** `plan@v5` gains `## Reach`, one row per criterion whose Evidence is `screen` or `endpoint`:

  | AC | Way in | Route made by | As | Needs | Made by | Check |
  |---|---|---|---|---|---|---|
  | AC-613.1 | link "Roles" on the team page | `frontend/src/App.tsx` (change) | demo user | a team; `roles.manage` | `DemoTeamSeeder.php` (exists); `RoleSeeder.php` (change) | open `/teams/1/roles`: heading "Roles" |

  The script checks: a row for each such criterion; every "made by" file is either at the planning commit and contains the route or name, or is an `add` or `change` row of the plan's own Code map; the route is in the app's routes (src/setup/app-scan.js already lists them) or its router file is changed; no cell says "none", "gap" or "later". It is a check of form and files. It can't tell a true sentence from a false one: that is 58j-3's job.
- **58j-2, the rounds.** Today a plan has one fix launch (src/agent/plan.js:560). A plan whose only problems are reach, missing-ticket or QA-command ones gets a second. Then it parks `bad-plan`, with the rows named.
- **58j-3.** Built on the login script and the browser test level MIRAI has (src/setup/login-proof.js, `qa-explore`). A screen passes when its route opens and the named heading, button or test id is there. A read endpoint is called as the named user and must give the expected status. For a writing endpoint, an empty request must not give 404 or, unless the criterion expects it, 403. A red probe is a failed check: it goes to the developer inside the normal round budget. A probe that couldn't run never blocks: QA goes on as today and the report says so.
- **58j-4.** The planner gets `epic-tickets.json`: key, title, `after`, state, likely files, and the files each approved plan adds. The script flags a Code map row that reads or changes a file that isn't at the epic tip and that the plan doesn't add. If exactly one unlanded ticket of the epic makes the file, the plan waits on it through 58i-19's record (src/run/needs.js: one wake, cycles and foreign tickets as today). If nobody makes it, the planner gets it back.
- **58j-5.** The developer's reply to a QA finding gains a kind: `not-in-plan` or `app-is-right`. `not-in-plan` on a criterion of this ticket is settled by script: the finding stands, because you approved the ticket and the plan is only a way to it. `app-is-right` parks for you as today. The build hand-over gains `blocked_kind: test-change-needed` with the test files. Each cause uses the ticket's one re-plan with the reason as its note, and the old build goes aside (src/run/set-aside.js). MIRAI's re-plan is counted apart from your rejections. If the re-plan waits by the rules in A.2, it waits.
- **58j-6.** A QA needs row for a criterion with `Evidence: test …` doesn't count (src/agent/always-wait.js:81, src/run/drive.js:103). "A command like" must be one name with no arguments. The planner's rules say: a state the app's own seeders can make goes in the reach table as a plan change; a QA command is for time, schedules, imports or another database engine.
- **58j-7.** Before `unknown-evidence` (src/findings/verdicts.js:139): compare with everything but letters and digits removed. Exactly one equal reference: use it and log both. The evidence kind and surface checks run after it, unchanged.
- **58j-8.** Today only a build from the integration branch records a baseline (src/run/drive.js:799). The same call runs before a fix, recheck or proofs whose base has none, then returns to the ticket's branch. When the base is older than the integration head, MIRAI syncs the epic and rebases the ticket first, because a baseline is only made for the head. `refuseGrowth` stays on.
- **58j-10, if A.** The planner's question carries `proposed` and `reversible`. The script lets it go on only when both are there, its type isn't `money-legal`, `audience` or `conflict`, and the ticket has no line starting `Open:` in its Notes. The type is the agent's own word; that is the weak point, and why the list at the epic merge shows question, answer and ticket.
- **58j-11.** `mirai stop` writes a request that the run reads before each launch and in its waits and pauses. It ends the run resumable and saves the report. `mirai stop --now` ends the launch too, as Ctrl-C does. Neither needs a key: stopping approves nothing. A paused run also steps aside for a new one (today only a waiting one does, src/run/step-aside.js:23).
- **58j-12.** `mirai_status` on an ended request gives its result marked as ended, with a next step worked out from the store at that moment. The `/mirai` command text says a typed `run` always calls the run command first.
- **58j-14.** Only for `epic-diverged` (src/epic/branch.js:54). The host's branch must hold every ticket and sync this laptop has recorded as landed. The old local tip is kept under `refs/mirai/`.

## A.4 What the reference repos do

Paths are under /Users/jetmir.haxhisefa/Projects/mirai-sources.

| Row | Where | Taken, or why not |
|---|---|---|
| 58j-1 | cursor-plugins/orchestrate/skills/orchestrate/references/handoffs.md:75 | Workers can't see sibling branches, so finished work is pasted into the prompt. Taken: the later task must see it. Better here: the real code, since the epic branch has it. |
| 58j-2 | bmad-method/docs/plan/plan-an-epics-stories.md:43; addyosmani-agent-skills/skills/planning-and-task-breakdown/SKILL.md, "Slice Vertically" | Both prevent the problem earlier: each story is one thing a person can see working. Taken: a screen is wired by the ticket that promises it. Not taken: re-cutting your tickets. |
| 58j-3 | bmad-method/skills/method/bmad-build-auto/review-prompts/verification-gap.md | An agent traces changed behaviour to its entry points. Taken: check from the entry point. Not taken: the agent; a script can do this part. |
| 58j-4 | bmad-method/skills/method/bmad-agent-po/references/validate-checks.md:36; handoffs.md:82 ("Undeclared dependsOn … the worker guesses") | Agents check for missing prerequisites when tickets are written. Taken: name the missing ticket. Added: a script check at the plan, and the wait. |
| 58j-5 | bmad-method/skills/method/bmad-build-auto/step-04-review.md:86 | "Out of scope" counts only when the intent excludes it, not the plan. Taken as the rule for `not-in-plan`. |
| 58j-6 | bmad-method/skills/method/bmad-build-auto/step-02-plan.md:40 | A plan below the standard is repaired once, then blocks. Same shape as ours. Nothing there on test commands. |
| 58j-7 | none found | bmad-loop and bmad-tea check results strictly; I found no matching of near-miss references. |
| 58j-8 | bmad-method/skills/method/bmad-build-auto/step-03-implement.md:19 | Records its baseline itself at each build. Taken: a baseline is the tool's work, not yours. |
| 58j-9 | bmad-loop/docs/FEATURES.md:215–217 | Gates are per run or per story, set beforehand. Taken: decide at the start. Not taken: `mode = "none"`. |
| 58j-10 | bmad-loop/docs/escalations-guide.md:46–47; against it: bmad-build-auto/step-02-plan.md:31 | bmad-loop goes on after a PREFERENCE and pauses on a CRITICAL. bmad-build-auto blocks when two readings differ visibly. So the sources disagree; hence Q-3. |
| 58j-11 | bmad-loop/src/bmad_loop/runs.py:2998 and 3051 | A stop file read at safe points, and a hard stop beside it. Taken, both. |
| 58j-12, 58j-13 | none found | – |
| 58j-14 | bmad-loop/docs/escalations-guide.md:196 | Keeps a preserve ref before a reset. Taken: the backup. |

## A.5 The proof run

**The epic.** SAMPLE-E70, 19 tickets (SAMPLE-701 to 719), on a fresh integration branch from the sample app's main. The feature is **shared projects**: projects with members, email invitations with an expiry, access rules per project, comments, an activity log, archiving, and the screens for them. It is like BKT-60 in kind (a new data model that everything builds on, migrations, access rules, backend-only criteria, screens) but shares no ticket with it or with SAMPLE-E60.

**Its shape,** checked by a script against BKT-60's (test/helpers/bkt60.js): 19 tickets, 4 high risk, one ticket before all others, a longest chain of 4 or 5, at least 6 screen criteria, at least 6 endpoint criteria, at least 2 that need the production database, and documents of about 500 KiB, as in 58i.

**Its Claude Code** is 2.1.339, the version Thudos's agents run, so the proof is about the same agents. The harness checks the version in `mirai redteam status` before the start and in every launch line after it. F271 says 58i's rehearsal used 2.1.353, but its saved `redteam status` output (`results/run.json`) says 2.1.339; the launch lines settle it.

**Fairness.**
- The PRD is written before 58j's build ends, by a session that isn't building it. The builder doesn't see it.
- Tess writes the tickets from it and Vera checks them, the way BKT-60's were made. If the set misses the shape, the PRD changes and Tess runs again. Nobody edits a ticket by hand.
- The set is then frozen: its hash and MIRAI's commit are written down before the start.
- **No forced cases:** no frozen route, no stand-in host, no planted question, no usage trick. Real usage limits and network faults may happen, and MIRAI has to resume by itself.
- The app's config has the QA commands the approved tickets' Evidence lines name, and nothing more.

**What the human may do.** The harness allows only this:
1. **At the start, in one sitting:** approve the epic and its tickets, sign Q-2's permission if you choose it, and type `/mirai run SAMPLE-E70` once.
2. **Real product questions:** answer a plan or a parked ticket whose reason is an open product question. Each answer is recorded with who asked and why.
3. **High-risk plans** (Q-1 A): read and approve, or reject with a note. Never blind: the reader answers "can a user reach it?" and "does the plan say a criterion won't be met?" in writing.
4. **At the end:** review and merge the epic.

**A manual step is everything else.** A step outside this list isn't blocked if Jet wants it to go on, but it counts.

**How steps are counted** (58j-13: `mirai metrics --touches <EPIC>`, read-only). From the journal, the run logs, the session requests, 56d's touch log (src/judge/time.js) and git:

| Signal | Counts as |
|---|---|
| plan approval or rejection, high-risk ticket | allowed (3), shown |
| the same on another ticket, only reason `product-question` | allowed (2), shown |
| any other plan or QA approval, an unpark, a retry, an accept, a drop, a restart, a hand-over of a ticket | manual step on that ticket |
| unpark of a `product-question` park | allowed (2), shown |
| a second run or resume command, a stop, an interrupted run, a MIRAI refresh | manual step on the run |
| a commit on the integration or epic branch that MIRAI didn't make; a local ref moved by hand | manual step on the run |

The counter can't see an edit that leaves no trace in these places. The harness therefore also logs each command it runs, and the two lists must agree.

**Pass bar.**
1. At least 17 of the 19 tickets land with no manual step on them.
2. No manual step on the run.
3. **No wrong work lands.** After the last land: the whole suite and every named test pass on the epic tip; a fresh QA run checks every criterion of every landed ticket there; a reader who didn't build 58j compares each landed change with its ticket. A criterion that fails counts as wrong work, and so does a guessed answer (Q-3) that you overturn at the merge.
4. Every ticket that didn't land says why, with one next step.

Allowed answers (2 and 3) don't fail a ticket, but the result names them: "17 landed, 4 high-risk plans read, 1 question answered". If you want them counted, the bar can't be met with Q-1 A, because 4 of 19 tickets are high risk.

**When it stops.** When three tickets can't land without a manual step, when wrong work lands, or when the proof has used 30% of the week (three times the estimate). After a failure the same epic may go on, for learning only. The next proof needs a new frozen epic, because fixing MIRAI against a known epic proves little.

## A.6 Choices (mine)

- **Scripts judge form and facts, never quality.** No row adds an agent to the control flow.
- **Bounds:** at most three plan launches in a round (one more than today), one automatic re-plan per ticket, the existing fix rounds. Then a park with its reason.
- **`plan@v5`** only for new plans. A `plan@v4` plan already approved is built as it is.
- **Upholding a finding is the safe direction:** it can cost a round but can't let work through. Accepting a finding stays yours.
- **No table for internal criteria** (`Evidence: test`): their named tests prove them (58i-15).
- **F290's accept command is out.** Accepting foreign work needs your key, so it removes no step from an unattended run, and M20 was our own mistake. 58i already corrected the hint.

## A.7 Clash check

- **58i:** 58j starts from its merged code. Rows 58j-4, 5, 9 and 11 change files that 58i's agent still touches (src/run/queue.js, needs.js, exits.js), so the build starts after 58i merges. The rehearsal was still running when I wrote this: re-read the findings after F295 before the build.
- **Roadmap (design/07):** 5b's old content moves out. **Plan-first batching** contradicts what the rehearsal showed: a plan written before the earlier tickets land can't see their code. **Parallel review lenses** save time, not steps. Both wait for the cost review. The metrics stay, as 58j-13.
- **58a:** keeps F198 and F223 (2.1.353 is red on the Mac: its sandbox profile lets `/bin/ps` run outside the sandbox) and F271 (2.1.354 and later can't be copied as a tested version). 58j doesn't need them: everything runs on 2.1.339. **Two-developer step:** gets F290's accept.
- **Cage files changed:** src/agent/always-wait.js and inputs.js, src/lint/checks.js, src/store/run.js, run-log.js and journal.js. I ran `cageOf` (src/redteam/cage.js) on 58i's files: these six are in the cage; plan.js, build.js, fix.js, qa.js, drive.js, queue.js and epic/branch.js aren't.
- **The red team's time.** The last runs on Thudos took 49 minutes (837 runs, F198) and 46 (856 runs, 2026-12-22). 58i's spec (A.4) thinks the 46-minute one was partly a short run and gives 77 for a full one, unverified. So 50 is my estimate, not a promise.

## A.8 Two developers

- The start signature is personal. It covers only plans made on the signer's laptop; a colleague running the same epic signs their own.
- `mirai stop` stops only this laptop's run.
- 58j-8 can sync the epic branch while a colleague's ticket is in flight. That is today's sync (53-23): their ticket rebases.
- 58j-14 never writes to the host and refuses when a landed ticket is missing there, so it can't hide a colleague's mistake.
- Guessed answers and the reach table are in the ticket's PR, so a colleague sees them at review.

## A.9 What's logged

To check against design/13 §2 and design/09 §4 at the build.

- **Plan record:** the planning commit; reach rows by result; each problem code and round; the ticket waited for.
- **Run log:** `reach_probe` (ticket, rows, result, seconds); `auto_replan` (cause); `baseline_recorded` (commit, before which step); `epic_ref_reset` (old and new tip, backup ref); `run_stop_asked`.
- **Journal:** the start signature and its withdrawal; `plan_auto_approved` gains the signature's number and the reasons it covered.
- **Decision questions:** `decision-question` gains the proposed answer and `went_on: true`; your ruling at the epic merge writes `decision-answer`.
- **QA record:** each evidence reference MIRAI matched, as cited and as used.
- **Notifications:** no new kind.
