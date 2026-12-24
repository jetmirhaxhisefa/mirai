---
unit: "58j"
name: self-recovery
status: "Spec draft for review; not built, not merged. Jet's (2026-12-24): the goal, the route, Q-1 = A, Q-2 = A, Q-3 = A, and his requirement that planning answers the questions, so that implementation rarely asks. The readiness check and the split into 58j and 58k are my proposal for that requirement. Every technical choice is mine (A.6). No open questions."
roadmap: "changes design/07 rows 4b and 5b: 58j comes before the release, not after the cost review, and its content changes from 'the rest of design/22 Unit 2' to what the 58i rehearsal showed. New unit 58k for what can follow the proof run. Plan-first batching and parallel lenses leave 58j (A.7)"
depends_on: ["58i"]
evidence: "the 58i rehearsal as it stood 2026-12-24 09:02 UTC (stopped, 9 of 19 landed); findings to F298; file:line references are to unit/58i-build at 6123f15f"
---

# Unit 58j: self-recovery (an epic that finishes by itself)

## What stopped the 58i rehearsal

9 of 19 tickets had landed when I read it, only 603 with nobody touching it, as far as the files show. A human was needed 36 times (A.1):

| What a human had to do | Steps | Removed by row |
|---|---|---|
| Settle, reject or re-plan a ticket whose screen, data or permission nobody had made, or whose plan was out of date | M17–19, M24, M27, M28, M30, M31, M35 | 1, 2, 5, 15–18 |
| Answer a planner's question, or approve a normal-risk plan | M7, M13, M25, M32, M33 | 9, 10, 15–18 |
| Write QA commands; retry over a typo | M10, M29 | 2, 6, 7 |
| Stop or restart the run, or type a command twice | M4, M9, M16, M21, M34 | 8, 11; 58k |
| Work around MIRAI bugs | M3, M5, M6, M12, M14, M15, M36 | fixed in 58i; row 4 |
| Repair what our own git commands broke | M11, M20, M22, M23 | the proof forbids them; 58k |
| Your gate (M1, M8) and planned test cases (M2, M26) | | stay |

**Most of this was decided before the first line of code.** I traced 9 questions and 7 other plan gaps to the document that should have answered them (A.11). A script reading the tickets finds 7 of the 16. Making each ticket name who makes what should find 5 more. 2 depend on an agent's judgement, and 2 can't be found in planning. **One caution:** our script wrote those tickets. They never went through MIRAI's own planners, checks or set approval, so this says little about how good those are.

## What changes for you

- **Before you approve an epic, MIRAI checks that it can be built without you.** What only you can decide comes as **one list, in one sitting**.
- **After that, agents decide.** They stop for you only when a choice is costly or hard to undo, when it is about money or law, or when approved documents contradict each other.
- **As you decided:** high-risk plans wait for you. One signature at the start covers the two routine reasons, for this epic only. Reversible choices go on, and you see them at the epic merge.
- **A plan that can't work goes back to the planner,** not to you, and each question that still comes up is counted against the document that should have answered it.

Rejected plans, protected paths, new dependencies and unproven evidence keep their protection.

## What 58j builds

**Planning** (details in A.10 and A.14):

| Row | What |
|---|---|
| 58j-20 | **The authors write it right the first time:** the PRD says who may do what, the HLD where each screen sits and who makes the first of each thing, the LLD who may call what. Word limits stay as they are. |
| 58j-15 | **Each ticket says what it needs:** the way in, the data, the permission, and which ticket or existing code makes each. A script checks it. |
| 58j-16 | **Vera's existing check of the ticket set gets the design documents and five more questions.** No new agent. |
| 58j-17 | **Gaps go back to the author by themselves,** two rounds at most. |
| 58j-18 | **One sitting:** one list of decisions, then your signature. An epic can't be approved without it. |
| 58j-19 | **`mirai ready <EPIC>`** does the same for an epic you already approved, such as BKT-60. |

**Running** (details in A.3):

| Row | What | Removes |
|---|---|---|
| 58j-1 | The planner sees the epic's latest code, once every commit on it is accounted for. A plan that a sibling's land has overtaken is planned again (F296, F297). | M24, M27, M35 |
| 58j-2 | Reach table: the plan turns the ticket's needs into files. A script checks it. | M10, M17–19, M24, M28, M30, M31 |
| 58j-4 | A plan that needs an unlanded ticket waits for it. | M12's cause |
| 58j-5 | One automatic re-plan, with the exact reason, for three known causes. | M17, M24, M27, M30 |
| 58j-6 | QA commands only where no named test proves the criterion. | M10 |
| 58j-7 | An evidence reference that differs only in punctuation from exactly one real run is that run. | M29 |
| 58j-8 | The run records a missing test baseline itself. | M21 |
| 58j-9 | A shorter always-wait list (A.2), and one answer instead of two. | M7, M13, M25, M32, M33 |
| 58j-10 | Reversible questions don't stop the ticket. | M7, M13, M25 |
| 58j-11 | `/mirai stop`. | M9, M34 |
| 58j-13 | A counter for manual steps and planning gaps, shown in the epic report. | the proof needs it |

**Can follow the proof run, as unit 58k:** the reach probe (58j-3), the session's stale answers (58j-12), the local epic branch (58j-14), and rejecting a plan from review (F295).

## Done when

1. Each row's test fails before and passes after.
2. On 58i's own ticket set the new planning check finds at least 12 of the 16 gaps. Today's check runs on it first, for comparison.
3. **A blind verification of the planning part** (A.16), before the proof run: three fresh agents on three models and MIRAI's check look at the same documents, with hidden gaps in some. The check finds at least 14 of 16, with at most two false alarms on the clean set.
4. **The proof run** (A.5): a new 19-ticket epic goes through planning, one sitting and one `/mirai run`. **At least 17 tickets land with no manual step, no wrong work lands, and at most one question reaches you** after the approval.
5. The full suite and a full red team (`--kept`, Claude Code 2.1.339) are green.

## Cost

- **Build:** 17 rows, 2 to 3 days by an agent: planning first, then running. 58i's 17 rows took about a day, plus two of fixing in the rehearsal.
- **Proof run:** about 13 hours of running and 10% of a week, scaled from 58i, plus the planning and the blind verification, which I can't estimate from what we have.

## Thudos impact

- One release (0.6.0) and **one full red team for 58i and 58j**, about 50 minutes in your terminal, with `mirai redteam run --kept` on 2.1.339.
- **Then BKT-60 goes through `mirai ready` before it restarts** (A.12): one list, one signature. Waiting plans of tickets that change are written again.

## What 58j does not solve

- **High-risk plans still wait for you:** about three short sittings for BKT-60.
- **One early park can fail the proof,** because a parked ticket holds the ones after it.
- **A ticket that really needs a new QA command** still waits for you to add it.
- **A script sees that an answer is there, not that it is right.** Vera, review and QA judge that.
- **A PR merged into the epic branch by hand** still blocks the epic (F290).

---

# Appendix

## A.1 Every manual step in the 58i rehearsal

Sources: `results/run.json`, `run-lines.txt`, `jet-decisions.json`, `plan-reads.md` of the probe home, and findings F270 to F298 on unit/58i-build. I did not read the probe's store (not allowed), so steps that left no trace in those files may be missing. "The human" was the harness or the main session standing in for Jet. Steps on the lone ticket SAMPLE-620 are left out: it isn't part of the epic.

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
| M33 | 605 | unparked, then approved, for one feature-map row | MIRAI's rule | 58j-9 |
| M34 | run | ended a run paused at the usage reserve, to install a fix: a paused run doesn't step aside | MIRAI, F280 | 58j-11 |
| M35 | 605 | retried, discarded its changes, rejected its plan: 613 had landed the same files meanwhile | MIRAI, F297 | 58j-1; the shared file: 58j-15 |
| M36 | run | the run stopped on 605's uncommitted changes; four more run commands were refused | MIRAI, F298 | fixed in 58i |

Rows 58j-3, 58j-12 and 58j-14 are in unit 58k (A.13). Not counted: MIRAI was updated several times during the rehearsal to install fixes. The proof run allows none.

**Two corrections to the findings.** F294 first said QA's second try doesn't get the references it may cite (corrected since). It does: `evidence_you_can_cite` (src/agent/qa.js:630, there since 51f). The second try repeated the typo anyway, which is why 58j-7 is a script rule and not more text for the agent. F289 asks to show parks with one cause as one decision. With 58j-2 and 58j-5 those parks shouldn't happen, so that part is left out.

**The planner reads the wrong branch: F296.** In an epic, the planner reads the integration branch's code, never the epic's. Before each ticket the queue goes back to the integration branch (src/run/queue.js:833), and nothing switches before the plan step. The plan's file check also uses the integration commit (`filesAt(store, trust.baseSha)`, src/agent/plan.js:538). The build starts from the epic tip instead (src/agent/build.js:668). The planner does get the approved plans of sibling tickets as text (src/agent/inputs.js:294), but not their code. I found it in the code; the 58i session then confirmed it from a plan: 612 had landed at 06:37, and 613's plan, written after 07:18, says 612 "isn't in this checkout".

## A.2 The always-wait list

The list is `alwaysWait` in src/agent/always-wait.js:103. "Seen" is from the rehearsal's plan gates.

| Reason | Seen | Stops a normal 19-ticket epic? | Proposal |
|---|---|---|---|
| high-risk | 601, 608, 610, 615 | yes, 4 times | keep: it waits for you (Q-1 = A) |
| sensitive-path | 601, 604, 608, 610, 612 | yes, in any epic about roles | **once at the start** (Q-2 = A), only when the approved ticket's `files_likely` names the file or its folder; else wait |
| product-question | 602, 604, 605, 606, 608, 609, 610, 613, 615 | yes, the most common | **narrow** (Q-3 = A, 58j-10); most should be answered in planning (58j-15 to 18) |
| protected-path | 604, 606, 612 (false, F279); 613 (feature map) | yes, each screen ticket | keep; **narrow the cause:** no ticket edits the feature map (below) |
| qa-command-missing | 606, 608, 610 | yes | keep; found before your approval (58j-15), and fewer rows ask (58j-2, 58j-6) |
| test-change | none; needed by 606 | likely | **once at the start** (Q-2 = A) for a test file this epic added; a test from before the epic waits |
| replan (after your rejection) | 604, 606, 612, and 605, 609, 615 later | only after a rejection | keep |
| no-test | 602 | sometimes | **narrow:** no wait when the criterion's Evidence line is a `command` that exists: that command proves it at QA |
| no-red | none | sometimes | keep |
| dependency, install-scripts, tech-note, checkpoint | none | rarely | keep |

- **The feature map.** It lives in `.mirai/`, which the core rules protect (registry/protected-paths/core.toml, rule `mirai`). A plan may no longer name it: the plan check refuses the row and says the route belongs in the reach table. QA gets the routes from there. The map is refreshed once, for your approval, at the epic merge, with the existing `mirai setup verify-app`. No protected path is opened.
- **One answer, not two.** Today a plan with a protected path, a dependency or an install script parks (`hard-to-undo`, src/run/queue.js:603), so you unpark it and then approve it. Since 58i-19 a waiting plan holds nothing (src/run/queue-pick.js:90), so the park has no use. The plan just waits.
- **The start signature (Q-2 = A).** Given in the terminal with your key, in the sitting where you approve the epic and its tickets. It names the epic, the content hash of each ticket, the two reasons and the rules version. It ends when the epic merges, when you withdraw it, or for any ticket edited later. Each automatic approval names it. `ALWAYS_WAIT_RULES` goes from 2 to 3.

## A.3 How the rows work

| Row | Test (red before, green after) |
|---|---|
| 58j-1, code | A ticket planned after 602 landed: the planner's checkout and the plan's file check both have 602's files. |
| 58j-1, trust boundary | Green from the start for the rules, red for the plan step (it doesn't look at the epic branch today). In test/trust/epic-trust.test.js, at the plan step: (a) an epic branch with a commit nobody accounts for: refused `epic-branch-not-mirai`, no checkout, no launch; the same when that commit arrives after an earlier plan. (b) An accounted-for epic tip that drops a `[gate] protected` entry, sets `autonomous_allowed`, adds a QA command and a public key, and edits a context file and the ticket: the plan launch has the integration branch's config, rules, keys, template, documents and ticket; the plan check and the always-wait list still use the dropped entry and don't know the new command; the new key signs nothing. (c) HEAD is exactly the checked commit at the launch, and the tree is unchanged after it. (d) 53-8's guard over `src/` also fails when the plan step takes config, rules, keys or documents from the epic tip. |
| 58j-2 | The plans of 604, 605, 609, 612, 613, 615 and 619, rebuilt: each refused with its reason; the corrected 613 plan passes. |
| 58j-1, out of date | 605's case: a sibling lands a file the approved plan adds. The plan goes back with the file named, before any build launch. A land that touches nothing in the plan changes nothing. |
| 58j-3 (58k) | A screen that isn't mounted, a missing team and a 403: each goes to a fix round with no review or QA launch. |
| 58j-4 | 608 needing 603: no build launch and no park for you; planned again after 603 lands. |
| 58j-5 | Each of the three causes: one re-plan, then a park the second time. After a rejection of yours the re-plan is still there. `show` and `unpark` give the same count. |
| 58j-6 | The six rows of 608 and 610: the two with a named test ignored, the ones with arguments refused. |
| 58j-7 | 613's verdict is accepted as the fail it was. Two possible matches, or a changed letter, is still refused. |
| 58j-8 | A commit on the integration branch during a run: the run goes on. A baseline that grew still stops it. |
| 58j-9 | One case per reason in A.2: waits or not. A plan that waits needs one approval and no unpark. |
| 58j-10 | 604's question goes on and is listed at `review-mr`. A reversible point the ticket leaves open goes on and is counted. A costly one waits. A claimed contradiction with a quote that isn't in the document doesn't wait. |
| 58j-11 | A working, a waiting and a paused run each end, resumable, with a report. |
| 58j-12 (58k) | An ended request followed by `/mirai run`: a new run. An old request's next step matches the ticket's state now. |
| 58j-13 | On logs shaped like 58i's, it finds the steps of A.1, tells allowed answers from manual steps, and counts A.11's questions per document. |
| 58j-14 (58k) | 610's case goes on. A host branch that lost a landed ticket is still refused. |

- **58j-1, the code.** For a ticket in an epic, MIRAI checks out the epic tip (read-only role, no branch) for the plan launch and goes back after it. The plan's file check uses the same commit. With no epic branch yet, the integration commit is used as today. The planner also gets a list of existing tests that name the files' classes or modules it may change, so that it declares a `test-change` in time.
- **58j-1, the trust boundary.** The planner now reads a branch that isn't the trust root, so two things must hold.
  - *The epic code it sees is accounted for.* The plan step takes the tip through `epicFor` (src/epic/branch.js:102), the function the build uses. It verifies the signed epic record, runs `epicChain` over every commit the integration branch doesn't have (src/epic/chain.js), syncs, and refuses a foreign commit before anything is checked out. MIRAI then checks out the exact commit that passed, not the branch name, and compares HEAD and the tree again right before the launch and after it.
  - *The epic tip supplies code only.* Three things come from it: the checkout, the file list and the list of existing tests. Everything that decides something still comes from the integration commit: the trust snapshot, config, registry, protection rules, keys, plan template, ticket and documents (src/trust/snapshot.js:99; `expectBase: trust.baseSha`, src/agent/plan.js:571, checked in src/agent/run.js:325). That is 53-8's rule, now for the plan step too.
  - *What this doesn't prove.* The chain shows how a commit got there, not that its text is harmless. Code written by an earlier agent could try to steer the planner. The build and the review already read the same code. The planner can't write, and its plan passes the same checks and gates.
- **58j-1, a plan that was overtaken (F297).** A plan records the commit it was written on. Right before the build starts, MIRAI runs the plan check again on the epic's tip. The plan goes back to the planner, with the landed files named, when the tip already has a file the plan adds, no longer has a file or symbol it changes, or has changed a test file it changes. Any other land since then is only listed for the developer: going back for every shared route file would never end. This matters for plans that wait, for you or for another ticket, since others are built right after they are written. It is counted apart from the one re-plan of 58j-5, twice at most. A high-risk plan written again waits for you again.
- **58j-2, the table.** It starts from the ticket's Needs table (A.10). `plan@v5` gains `## Reach`, one row per criterion whose Evidence is `screen` or `endpoint`:

  | AC | Way in | Route made by | As | Needs | Made by | Check |
  |---|---|---|---|---|---|---|
  | AC-613.1 | link "Roles" on the team page | `frontend/src/App.tsx` (change) | demo user | a team; `roles.manage` | `DemoTeamSeeder.php` (exists); `RoleSeeder.php` (change) | open `/teams/1/roles`: heading "Roles" |

  The script checks: a row for each such criterion; every "made by" file is either at the planning commit and contains the route or name, or is an `add` or `change` row of the plan's own Code map; the route is in the app's routes (src/setup/app-scan.js already lists them) or its router file is changed; no cell says "none", "gap" or "later". It is a check of form and files. It can't tell a true sentence from a false one: that is 58j-3's job.
- **58j-2, the rounds.** Today a plan has one fix launch (src/agent/plan.js:560). A plan whose only problems are reach, missing-ticket or QA-command ones gets a second. Then it parks `bad-plan`, with the rows named.
- **58j-3 (58k).** Built on the login script and the browser test level MIRAI has (src/setup/login-proof.js, `qa-explore`). A screen passes when its route opens and the named heading, button or test id is there. A read endpoint is called as the named user and must give the expected status. For a writing endpoint, an empty request must not give 404 or, unless the criterion expects it, 403. A red probe is a failed check: it goes to the developer inside the normal round budget. A probe that couldn't run never blocks: QA goes on as today and the report says so.
- **58j-4.** The planner gets `epic-tickets.json`: key, title, `after`, state, likely files, and the files each approved plan adds. The script flags a Code map row that reads or changes a file that isn't at the epic tip and that the plan doesn't add. If exactly one unlanded ticket of the epic makes the file, the plan waits on it through 58i-19's record (src/run/needs.js: one wake, cycles and foreign tickets as today). If nobody makes it, the planner gets it back.
- **58j-5.** The developer's reply to a QA finding gains a kind: `not-in-plan` or `app-is-right`. `not-in-plan` on a criterion of this ticket is settled by script: the finding stands, because you approved the ticket and the plan is only a way to it. `app-is-right` parks for you as today. The build hand-over gains `blocked_kind: test-change-needed` with the test files. Each cause uses the ticket's one re-plan with the reason as its note, and the old build goes aside (src/run/set-aside.js). MIRAI's re-plan is counted apart from your rejections. If the re-plan waits by the rules in A.2, it waits.
- **58j-6.** A QA needs row for a criterion with `Evidence: test …` doesn't count (src/agent/always-wait.js:81, src/run/drive.js:103). "A command like" must be one name with no arguments. The planner's rules say: a state the app's own seeders can make goes in the reach table as a plan change; a QA command is for time, schedules, imports or another database engine.
- **58j-7.** Before `unknown-evidence` (src/findings/verdicts.js:139): compare with everything but letters and digits removed. Exactly one equal reference: use it and log both. The evidence kind and surface checks run after it, unchanged.
- **58j-8.** Today only a build from the integration branch records a baseline (src/run/drive.js:816). The same call runs before a fix, recheck or proofs whose base has none, then returns to the ticket's branch. When the base is older than the integration head, MIRAI syncs the epic and rebases the ticket first, because a baseline is only made for the head. `refuseGrowth` stays on.
- **58j-10.** Where a document answers, the agent follows it and doesn't ask. Else it decides, and lists the choice, the reason and the document that should have answered. A point the ticket leaves open is decided too: it is a planning gap, not a reason to stop. When the choice is about who may see or do something, it takes the narrower access. The ticket stops for you only when:
  1. **the choice is costly or hard to undo:** it deletes or rewrites existing data, changes something outside the app, or commits you to money or a legal position; or
  2. **two approved documents contradict each other.** The agent quotes both, and a script checks that both quotes are really there.

  The agent says itself which case it is; that is the weak point. The always-wait list doesn't depend on it, and the list at the epic merge shows every choice.
- **58j-11.** `mirai stop` writes a request that the run reads before each launch and in its waits and pauses. It ends the run resumable and saves the report. `mirai stop --now` ends the launch too, as Ctrl-C does. Neither needs a key: stopping approves nothing. A paused run also steps aside for a new one (today only a waiting one does, src/run/step-aside.js:23).
- **58j-12 (58k).** `mirai_status` on an ended request gives its result marked as ended, with a next step worked out from the store at that moment. The `/mirai` command text says a typed `run` always calls the run command first.
- **58j-13.** Two counts, both read from the logs: manual steps (A.5) and planning gaps. A gap is recorded for each question an agent asks or decides, each plan check of 58j-2, 4 or 6 that fails, each automatic re-plan, and each product-question park: the ticket, the criterion, who settled it, and the document it belongs to. Fixed rules name the document where they can: way in, order and data belong to the tickets; who may do what to the PRD; a shape between parts to the design; "only the code shows it" to nobody. For the rest the agent names it. The epic report and `review-mr` show, for example: "Planning gaps: 4 (tickets 3, PRD 1). You settled 0, agents 4."
- **58j-14 (58k).** Only for `epic-diverged` (src/epic/branch.js:54). The host's branch must hold every ticket and sync this laptop has recorded as landed. The old local tip is kept under `refs/mirai/`.

## A.4 What the reference repos do

Paths are under /Users/jetmir.haxhisefa/Projects/mirai-sources.

| Row | Where | Taken, or why not |
|---|---|---|
| 58j-15, 16 | bmad-method/skills/method/bmad-agent-po/references/validate-checks.md:65–72; bmad-method/skills/method/bmad-build-auto/workflow.md:50 | "Needs: what each item needs to start and to run its check is built by it or its `after`"; "Collisions"; criteria observe the outermost surface. These are our missing rules. Taken: all three. Added: a table a script can read; there, agents judge them. |
| 58j-20 | bmad-method/docs/plan/plan-an-epics-stories.md:43 | Splits a story "rather than leaving placeholders wired up later". Taken: the question where a screen sits is answered in the design, before tickets are cut. |
| 58j-17, 18 | bmad-method/skills/method/bmad-agent-po/references/validate.md:15 | Findings are sorted into fix, suggest, and ask the user, before approval. Taken, with a bound on the rounds. |
| 58j-15 to 18 | bmad-method/CHANGELOG.md:170 and 80 | The old `check-implementation-readiness` step (PASS, CONCERNS, FAIL) no longer exists: it moved into sprint planning, then into the product owner's validation above. Taken as advice: part of the set's check, not a separate step. |
| 58j-18 | addyosmani-agent-skills/skills/spec-driven-development/SKILL.md:71 and 149 | Assumptions first, open questions listed, then stop for approval. Taken: one list before approval. It has no check that a set can be built. |
| 58j-1 | cursor-plugins/orchestrate/skills/orchestrate/references/handoffs.md:75 | Workers can't see sibling branches, so finished work is pasted into the prompt. Taken: the later task must see it. Better here: the real code, since the epic branch has it. |
| 58j-2 | bmad-method/docs/plan/plan-an-epics-stories.md:43; addyosmani-agent-skills/skills/planning-and-task-breakdown/SKILL.md, "Slice Vertically" | Both prevent the problem earlier: each story is one thing a person can see working. Taken: a screen is wired by the ticket that promises it. Not taken: re-cutting your tickets. |
| 58j-3 | bmad-method/skills/method/bmad-build-auto/review-prompts/verification-gap.md | An agent traces changed behaviour to its entry points. Taken: check from the entry point. Not taken: the agent; a script can do this part. |
| 58j-4 | bmad-method/skills/method/bmad-agent-po/references/validate-checks.md:36; handoffs.md:82 ("Undeclared dependsOn … the worker guesses") | Agents check for missing prerequisites when tickets are written. Taken: name the missing ticket. Added: a script check at the plan, and the wait. |
| 58j-5 | bmad-method/skills/method/bmad-build-auto/step-04-review.md:86 | "Out of scope" counts only when the intent excludes it, not the plan. Taken as the rule for `not-in-plan`. |
| 58j-6 | bmad-method/skills/method/bmad-build-auto/step-02-plan.md:40 | A plan below the standard is repaired once, then blocks. Same shape as ours. Nothing there on test commands. |
| 58j-7 | none found | bmad-loop and bmad-tea check results strictly; I found no matching of near-miss references. |
| 58j-8 | bmad-method/skills/method/bmad-build-auto/step-03-implement.md:19 | Records its baseline itself at each build. Taken: a baseline is the tool's work, not yours. |
| 58j-9 | bmad-loop/docs/FEATURES.md:215–217 | Gates are per run or per story, set beforehand. Taken: decide at the start. Not taken: `mode = "none"`. |
| 58j-10 | bmad-loop/docs/escalations-guide.md:46–47; against it: bmad-build-auto/step-02-plan.md:31 | bmad-loop goes on after a PREFERENCE and pauses on a CRITICAL. bmad-build-auto blocks when two readings differ visibly. The sources disagree; you chose the first way (Q-3 = A). |
| 58j-11 | bmad-loop/src/bmad_loop/runs.py:2998 and 3051 | A stop file read at safe points, and a hard stop beside it. Taken, both. |
| 58j-12, 58j-13 | none found | – |
| 58j-14 | bmad-loop/docs/escalations-guide.md:196 | Keeps a preserve ref before a reset. Taken: the backup. |

## A.5 The proof run

**The epic.** SAMPLE-E70, 19 tickets (SAMPLE-701 to 719), on a fresh integration branch from the sample app's main. The feature is **shared projects**: projects with members, email invitations with an expiry, access rules per project, comments, an activity log, archiving, and the screens for them. It is like BKT-60 in kind (a new data model that everything builds on, migrations, access rules, backend-only criteria, screens) but shares no ticket with it or with SAMPLE-E60.

**Its shape,** checked by a script against BKT-60's (test/helpers/bkt60.js): 19 tickets, 4 high risk, one ticket before all others, a longest chain of 4 or 5, at least 6 screen criteria, at least 6 endpoint criteria, at least 2 that need the production database, and documents of about 500 KiB, as in 58i.

**Its Claude Code** is 2.1.339, the version Thudos's agents run, so the proof is about the same agents. The harness checks the version in `mirai redteam status` before the start and in every launch line after it. F271 says 58i's rehearsal used 2.1.353, but its saved `redteam status` output (`results/run.json`) says 2.1.339; the launch lines settle it.

**Fairness.**
- It is planned with 58j's planning part, after that part has passed its blind verification, on the full track, by MIRAI's own agents: brief and PRD, design, ticket set, readiness check. The session that builds 58j doesn't see any of it.
- The sitting is real: you get the one list and sign. How many items it had, and your minutes, are part of the result. If the set misses the shape, the PRD changes and the planning runs again. Nobody edits a ticket by hand.
- The set is then frozen: its hash and MIRAI's commit are written down before the start.
- **No forced cases:** no frozen route, no stand-in host, no planted question, no usage trick. Real usage limits and network faults may happen, and MIRAI has to resume by itself.
- The app's config has the QA commands the approved tickets' Evidence lines name, and nothing more.

**What the human may do.** The harness allows only this:
1. **At the start, in one sitting:** go through the readiness list, approve the epic and its tickets with the start signature, and type `/mirai run SAMPLE-E70` once.
2. **Questions that 58j-10 sends to you:** answer them. Each answer is recorded with who asked and why.
3. **High-risk plans** (Q-1 = A): read and approve, or reject with a note. Never blind: the reader answers "can a user reach it?" and "does the plan say a criterion won't be met?" in writing.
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
5. **At most one question reaches the human** after the approval.
6. **At most 5 of the 19 tickets have a planning gap** (58j-13). In 58i, 10 of the 14 tickets that got a plan had at least one (A.11; the 14 are in `plan-reads.md`). If only this bar is missed, the running part is proven, but BKT-60 waits until the planning check is improved.

Allowed answers (2 and 3) don't fail a ticket, but the result names them: "17 landed, 4 high-risk plans read, 1 question answered". If you want them counted, the bar can't be met, because 4 of 19 tickets are high risk.

**When it stops.** When three tickets can't land without a manual step, when wrong work lands, or when the proof has used 30% of the week (three times the estimate). After a failure the same epic may go on, for learning only. The next proof needs a new frozen epic, because fixing MIRAI against a known epic proves little.

## A.6 Choices (mine)

- **Prevention before checking:** a fact is asked for in the template of the stage that decides it, and only then checked.
- **Scripts judge form and facts, never quality.** No row adds an agent to the control flow.
- **Bounds:** at most three plan launches in a round (one more than today), one automatic re-plan per ticket and two for an overtaken plan, the existing fix rounds. Then a park with its reason.
- **`plan@v5`** only for new plans. A `plan@v4` plan already approved is built as it is.
- **Upholding a finding is the safe direction:** it can cost a round but can't let work through. Accepting a finding stays yours.
- **No table for internal criteria** (`Evidence: test`): their named tests prove them (58i-15).
- **F290's accept command is out.** Accepting foreign work needs your key, so it removes no step from an unattended run, and M20 was our own mistake. 58i already corrected the hint.

## A.7 Clash check

- **58i:** 58j starts from its merged code. Rows 58j-4, 5, 9 and 11 change files that 58i's agent still touches (src/run/queue.js, needs.js, exits.js), so the build starts after 58i merges. I read the findings up to F298. F295 and F298 are fixed in 58i; F295's proposal to reject a plan from review goes to 58k. Re-read any later ones before the build.
- **Roadmap (design/07):** 5b's old content moves out. **Plan-first batching** contradicts what the rehearsal showed: a plan written before the earlier tickets land can't see their code. **Parallel review lenses** save time, not steps. Both wait for the cost review. 58k is a new row, after the proof run. The metrics stay, as 58j-13.
- **58a:** keeps F198 and F223 (2.1.353 is red on the Mac: its sandbox profile lets `/bin/ps` run outside the sandbox) and F271 (2.1.354 and later can't be copied as a tested version). 58j doesn't need them: everything runs on 2.1.339. **Two-developer step:** gets F290's accept.
- **Unit 42, 45 and 65 (planning):** 58j-15 to 18 extend Tess's run, Vera's epic check and the set's approval; 58j-20 changes the PRD, HLD, LLD and technical-note templates (a new version of each; approved documents on the old version stay valid). Tess's pause for a set changes: she collects questions instead of stopping at the first. Nora's and Arlo's own pauses stay.
- **58i-16's preflight** stays as the last check at the run's start and calls the same function.
- **Cage files changed:** src/agent/always-wait.js and inputs.js, src/lint/checks.js, src/store/run.js, run-log.js and journal.js. I ran `cageOf` (src/redteam/cage.js) on 58i's files: these six are in the cage; plan.js, build.js, fix.js, qa.js, drive.js, queue.js and epic/branch.js aren't.
- **The red team's time.** The last runs on Thudos took 49 minutes (837 runs, F198) and 46 (856 runs, 2026-12-22). 58i's spec (A.4) thinks the 46-minute one was partly a short run and gives 77 for a full one, unverified. So 50 is my estimate, not a promise.

## A.8 Two developers

- The start signature is personal. It covers only plans made on the signer's laptop; a colleague running the same epic signs their own.
- `mirai stop` stops only this laptop's run.
- 58j-8 can sync the epic branch while a colleague's ticket is in flight. That is today's sync (53-23): their ticket rebases.
- 58j-14 never writes to the host and refuses when a landed ticket is missing there, so it can't hide a colleague's mistake.
- The readiness result belongs to the text it checked, so whoever approves the epic uses the same one. A colleague's `mirai ready` on an epic you approved needs their own signature on the set.
- Guessed answers and the reach table are in the ticket's PR, so a colleague sees them at review.

## A.9 What's logged

To check against design/13 §2 and design/09 §4 at the build.

- **Readiness result:** per epic and content hash: each script error and finding with its document, the rounds, the items on your list, your choice per item, your minutes in the sitting.
- **Planning gaps:** as 58j-13 lists them. This is the number to watch from epic to epic.
- **Plan record:** the planning commit; reach rows by result; each problem code and round; the ticket waited for.
- **Run log:** `reach_probe` (ticket, rows, result, seconds); `auto_replan` (cause); `baseline_recorded` (commit, before which step); `epic_ref_reset` (old and new tip, backup ref); `run_stop_asked`.
- **Journal:** the start signature and its withdrawal; `plan_auto_approved` gains the signature's number and the reasons it covered.
- **Decision questions:** `decision-question` gains the proposed answer and `went_on: true`; your ruling at the epic merge writes `decision-answer`.
- **QA record:** each evidence reference MIRAI matched, as cited and as used.
- **Notifications:** no new kind.

## A.10 The readiness check

**What MIRAI has today, and what stays as it is:**

| Existing check | What it covers | What it misses here |
|---|---|---|
| Lint and trace of the set (src/tess/run.js `lintSet`, `traceSet`) | every requirement is in a ticket, no cycle, testable criteria, an Evidence line | who makes the data, the route, the permission |
| `graph-files` (src/lint/graph.js:180) | two tickets with one file and no order | it is only a warning, and the ticket planner gets errors only (src/tess/run.js:370), so nobody has to act on it |
| Vera on the epic (src/verify/run.js:114) | the slicing, each `after`, scope, contradictions with the PRD | she gets the PRD and the context files, but not the HLD, LLD, technical note or ADRs. Her list asks whether an `after` is needed "and nothing more", never whether one is missing |
| Vera on the PRD | "What a builder would have to ask" (registry/templates/prd-checklist.md) | runs before the tickets exist |
| Reader test | is the summary clear | not about buildability; unchanged |
| Epic preflight (58i-16) | missing QA commands, at the run's start | too late; the same function now also runs here |

**58j-15, the needs table.** `story@v5` and `bug@v4` gain `## Needs`, one row per criterion whose Evidence is `screen` or `endpoint`:

| AC | Way in | Calls or shows | Data | Permission | Made by |
|---|---|---|---|---|---|
| AC-613.1 | link "Roles" on the team page | GET and POST /api/teams/{team}/roles | a team with the demo user as admin | roles.manage | way in: SAMPLE-605; calls: SAMPLE-604, SAMPLE-612; data: existing DemoTeamSeeder; permission: this ticket |

The script (part of the set's lint, so no new command) checks:
1. Each such criterion has a row, and no cell is empty, "later" or "to decide". "None" is allowed for data and permission, never for the way in of a screen.
2. "Made by" is this ticket, a ticket in its `after` chain, or code that exists at the commit being planned from. A ticket outside the chain is an error that names it.
3. A named part, such as `PermissionService`, that the ticket or one of its ADRs mentions, that isn't in the code yet, and that another ticket makes, needs that ticket in the `after` chain. A cycle is reported to Vera, not as an error (below).
4. `graph-files` becomes an error for a set, unless both tickets' Notes say why the changes can't clash.
5. No ticket has a line starting `Open:`, and no approved document has an open question that you didn't accept as open.

58j-2's reach table is the same table one step later: the plan copies each row and replaces "made by a ticket" with files. One parser and one set of rules serve both.

**58j-16, Vera.** Her epic check also gets the approved HLD, LLD, technical note and the ADRs the tickets cite, and reads the code as she can today. New `[vera]` lines in the epic checklist:
- Is each Needs row true: does the named ticket really promise that route, data or permission in its own criteria?
- Does the PRD say who may do each action, and does some ticket give that permission to someone?
- Does each new screen have a place in the app and something to show, from an endpoint that a ticket makes?
- Would a builder have to choose between two results a user would notice? Name both.
- Do two approved documents disagree about anything a ticket builds?

The line on overlapping `files_likely` leaves her list, because the script now has it.

**58j-17, back to the author.** Each finding names the document it belongs to. Script errors and `writing` findings on tickets go to Tess, as today, within `[docs] verify_fix_rounds` (2). A `writing` gap in the PRD goes to Nora and one in the design to Arlo, one launch each, as a proposed line; an approved document never changes without your signature. `decision` findings go to your list. After the last round, what is left goes on the list too.

**58j-18, one sitting.** Today Tess pauses at her first question and waits; several gaps are several sittings (registry/agents/mirai-ticket-planner.md, "pause"). Now she writes the set with her best guess, marks each guess, and MIRAI collects everything into one list. Each item has the question, the source of the gap, two or three options, a recommendation, and the exact line each option writes into which document. So:
1. `mirai approve <EPIC>` shows the list first. You choose per item, or `a` for all recommendations.
2. A script writes the chosen lines and runs the lint again.
3. You sign once: the changed PRD or design lines, the set, and the start signature (Q-2).

An answer in your own words goes back to Tess for one launch; that item needs a second, short look. The approval refuses a set with no readiness result for its exact text, as it refuses one without Vera's result.

**Tests.**

| Row | Test (red before, green after) |
|---|---|
| 58j-20 | in A.14 |
| 58j-15 | 58i's 19 tickets as they were: the script names 605, 607, 609, 611, 613, 615, 618 and 619 (no way in), 606, 608, 610 and 615 (603 missing), 605 with 613 (one file), and 614 (`Open:`). A correct set passes. |
| 58j-16 | With real launches: Vera's epic check on 58i's set, today's version and the new one, compared gap by gap. |
| 58j-17 | A gap in a ticket goes to Tess; one in the PRD becomes a proposed line; a third round never starts. |
| 58j-18 | Three gaps in three documents: one list, one signature. An approval without a result is refused. |
| 58j-19 | An approved epic with one landed ticket: the landed one is untouched, a change outside the Needs section, `after` and Evidence lines is refused, one signature readies the rest. |

**False alarms.** `trace.mjs` runs rough versions of these rules on 58i's tickets. Rule 3 also flagged 601, wrongly: its ADR names `PermissionService`, but 603 comes after it. Hence the cycle exception. Rule 4 also flagged 604 with 606, 612 and 614, all in one controller or one route file; there an order or a note is right. A rule that looks for access words without a permission name flagged 9 tickets, too many to be useful, so it is a question for Vera instead.

## A.11 The trace: which document should have answered

"Script": found by a rule on the tickets as they were; I ran it, and `trace.mjs` beside this spec repeats it: `node trace.mjs <a checkout of unit/58i-build>`. "Table": the author would have had to fill a cell and could not do so honestly. "Vera": depends on her judgement. "Table" and "Vera" are my reading, not a test.

| # | Question or gap | Should be answered in | Caught before approval? |
|---|---|---|---|
| 1 | 604: may every member list the roles? | the PRD and the ticket did answer it ("for its members") | **no:** the planner asked needlessly; 58j-10 covers it |
| 2 | 606: should 603 be in its `after`? | ticket set | script |
| 3 | 606: which permission lets someone assign roles, and who seeds it? | PRD, then 602 | table |
| 4 | 606: may an admin give or change the owner role? | PRD (FR-5, FR-10) | Vera, perhaps |
| 5 | 605: how does the user reach the screen? | ticket, HLD | script |
| 6 | 609: which ticket sends the `can_update` flag? | ticket set, HLD | table |
| 7 | 609: which ticket adds the real edit and delete actions? | ticket | Vera, perhaps |
| 8 | 613: where does the screen appear, for which team? | ticket, HLD | script |
| 9 | 615: is the editor on a screen people can open? | ticket, HLD | script |
| 10 | 608, 610: need 603, not in `after` (F283) | ticket set | script |
| 11 | 604, 608: no team exists in the app (F289) | ticket set | table |
| 12 | 612: `roles.manage` is given to nobody (F293) | PRD, then 612 | table |
| 13 | 619: no screen and no endpoint for the transfer (F287) | ticket set | script (way in), table (endpoint) |
| 14 | 606: the new permission breaks 602's test (F293) | none: only the code shows it | **no;** 58j-1 and 58j-5 |
| 15 | 605, 613: both write one file, no order (F297) | ticket set | script (today a warning) |
| 16 | 606, 608, 610: QA commands for missing data (F281) | ticket set | table |

**Result:** script 7, table 5, Vera 2, not caught 2. So 12 of 16 don't depend on anyone's judgement about the text, provided the author fills the table honestly; a false cell is what Vera's first new line is for.

- **Left out:** the question text of 602, 608 and 610 is only in the probe's store, so I couldn't trace those. 614's open point was planted, and the rule for `Open:` finds it. 606's frozen route was planted too.
- **Why the design isn't "one agent reads everything":** that would have caught what an agent happens to notice. The table turns the most common gaps into empty cells.
- **It also finds gaps the rehearsal hadn't reached:** 607, 611 and 618 have no way in either; no ticket makes an endpoint that 611's audit screen could read; and the PRD speaks of a team's creator opening it (AC-FR-1.1), but no ticket lets anyone create a team.
- **How far to trust this:** the set was generated by `docs.mjs`, with invented prose in most documents and "Open questions: None" in the PRD. A set by Tess may have fewer gaps, or other ones. Done when 2 and 3 measure it.

## A.12 BKT-60: an epic that is already approved

`mirai ready BKT-60`, in your session or terminal, after the 0.6.0 update and before `/mirai run`:

1. **What it reads:** the approved documents, the 19 tickets, and the code on the epic branch. Landed tickets count as existing code and are never changed.
2. **The ticket planner adds, never rewrites.** For each unbuilt ticket: the Needs section, missing Evidence lines (these tickets are older than 58i-15), and a missing `after`. A script compares the text with the approved one and refuses any other change. If a criterion itself is wrong or missing, that becomes an item on your list.
3. **The scripts and Vera check it,** with the same two rounds.
4. **One sitting:** the list, the added lines per ticket, one signature. It is the ordinary set approval (58i-13), so it also readies the tickets; your start signature is in the same step.
5. **Then `/mirai run BKT-60`.** A plan approved for the older ticket text doesn't count any more and is written again. A ticket in progress finishes its step first.

Until you sign, the old approval stands and nothing in the epic changes. Rejecting the result leaves BKT-60 as it is today. I haven't looked at BKT-60, so I can't say how long the list will be. If it has more than about 10 items, the honest reading is that its PRD needs another pass, and the screen says so.

## A.13 The split

| | 58j, before the proof run | 58k, after it |
|---|---|---|
| Rows | 1, 2, 4 to 11, 13, 15 to 20 | 3, 12, 14, and F295's reject from review |
| Why | without them a ticket stops, or the result can't be counted | they need a person at the keyboard (12, 14, F295), or are a second net behind the table and QA (3) |

- **The risk of leaving out the reach probe:** a plan whose reach table is false is found at QA instead of before the review. That costs a review and a QA launch, then 58j-5's automatic re-plan. If the proof shows more than two such cases, the probe moves into the release.
- **58j is built in two parts, planning first.** The planning part is verified blind (A.16) and then plans the proof epic, while the running part is built. The parts share src/lint/checks.js and the table's parser; nothing else.
- **58k needs no release of its own** before BKT-60. If you want its fixes there too, it delays BKT-60 by about a day.

## A.14 Planning, stage by stage

The rule at every stage: **the author writes it right because the template asks for it; the check only catches what was missed.** Each fact is written once, at the stage that decides it. Later stages point to it.

**What each author gets today:**

| Author | Gets | Doesn't get, or isn't told |
|---|---|---|
| Nora, PRD | the interview, your requirements list, the brief, the approved context files (registry/agents/mirai-product-manager.md:31–42) | her instructions don't mention the feature map, which lists today's screens |
| Arlo, HLD and LLD | the approved PRD, the ADRs, the context files, and the whole project to read (registry/agents/mirai-architect.md:32–46) | the template has no place for screens (registry/templates/hld.md) |
| Tess, tickets | the PRD, the design documents, the ADRs, the context files (src/tess/run.js, `tessInputs`) | her instructions don't tell her to read the project's code |
| Kai, plan | the ticket, its documents, approved sibling plans, the code of the integration branch | the epic's code (F296), unlanded siblings (F283) |

**What went missing in the rehearsal, and what changes.** Our script wrote these documents, not the agents, so "before" shows what a weak document lets through. It isn't a failure of Nora, Arlo or Tess.

**1. PRD (Nora).** Missing: who may do what. FR-2 says the four roles exist "with their permissions" and FR-8 that "Admins create, rename and delete custom roles"; neither says who else may, or what the others see. The template asks for roles only in a guidance comment (registry/templates/prd.md:34).
- *Template:* a short table, "Who may do what": the action with its FR, who may, what the others get. It replaces the prose on allowed states in the glossary. A product with one role writes one line saying so.
- *Instructions:* for each new thing, say how the first one comes to exist.
- *Checks:* script: every Capabilities FR has a row, and each role in it is a glossary term. Vera: does a requirement say who makes the first of each new thing?

| | 612's permission |
|---|---|
| Before | "FR-8: Admins create, rename and delete custom roles." |
| After | the same, plus the row: "Create, rename, delete a custom role (FR-8) · owner, admin · others: refused, nothing changes" |

**2. HLD (Arlo).** Missing: where a screen lives. Nothing in the template asks for it.
- *Template:* a "Screens" table under Building blocks: screen, route, reached from, what it shows, FR. In Data, a column "First one made by". On the standard track, the technical note gets the same two, within its 800 words.
- *Checks:* script: "reached from" is another row or a screen of the feature map, and following it ends at an existing screen. Every FR about something a person sees has a row.

| | 613's and 605's screen | 604's team |
|---|---|---|
| Before | nothing; three planners asked where the screen belongs | nothing; no document says how a team comes to exist |
| After | "Roles · `/teams/:team/roles` · reached from: Team page, link Roles · roles with their permission counts, custom roles · FR-4, FR-8" | "Team · owned by the API · first one made by: a person on the Teams screen (FR-1); for tests: the demo seeder" |

The 604 row shows why this belongs in design: writing it reveals that the epic has no Teams screen at all.

**3. LLD (Arlo), where there is one.** Missing: who may call an endpoint, and who holds the permission.
- *Template:* one column in Contracts, "Who may call" (registry/templates/lld.md:42). Permissions are rows in Names, with the roles that hold them and the schema change or seed that grants them.
- *Checks:* script: every permission in Contracts is in Names and granted somewhere; the roles agree with the PRD's table. With no LLD, the ticket's Needs row carries this.

| | 612's permission |
|---|---|
| Before | the plan invented `roles.manage` and gave it to nobody; the demo admin got 403 |
| After | "C-7 `POST /api/teams/{team}/roles` · who may call: `roles.manage`" and "`roles.manage` · held by owner, admin · granted by the role seeder" |

**4. Epic and tickets (Tess).** Missing: which ticket makes what (603 for 606, 608 and 610; the shared file of 605 and 613).
- *Template:* the Needs section (A.10). Tess copies the way in, the endpoint and the permission from the Screens, Contracts and Names rows and names the row; what she adds is "made by".
- *Instructions:* read the project's code for what exists; look at who makes each thing before writing `after`; mark a guess instead of pausing.
- *Checks:* A.10.

| | 604's data |
|---|---|
| Before | "Given the demo user is a member of a team"; no ticket makes one |
| After | "Data: a team with the demo user · made by: SAMPLE-602, with its own criterion: the demo seeder adds one team with the demo user as owner" |

**5. The implementation plan (Kai).** Missing: the files behind each promise. He couldn't see the epic's code.
- *Template and checks:* the reach table and rows 58j-1, 2 and 4 (A.3).

| | 613's screen |
|---|---|
| Before | RolesScreen built, tested, and left unmounted: `/roles` showed the Tasks page |
| After | "way in: link Roles · `App.tsx` (change) · route `/teams/:team/roles`", as in the approved re-plan |

**Tests for 58j-20:** for each new table, one document that passes, one with a missing row and one with a row that contradicts an earlier stage. The template pins and the examples in registry/examples are updated with them.

## A.15 Guarding against the opposite failure

| Risk | How it is prevented | How it is tested |
|---|---|---|
| **Longer documents, not better ones** | The word limits don't rise: PRD 3,000 or 5,000, HLD about 4,000, LLD about 2,500. The new tables count in the PRD's. A table replaces prose, never repeats it. A cell holds at most 15 words. A ticket has Needs rows only for screen and endpoint criteria. A later stage cites the row instead of explaining it again. | A lint test per limit. The readiness screen shows the words per document. In A.16's set 3 the Needs section may add at most 80 words to the median ticket. |
| **Tables filled with empty words** | A cell has to point at something a script can find: a route, a permission in Names, a ticket key, a file that contains the name. The lint refuses filler ("n/a", "existing", "as needed", "see above", "TBD") and "existing" without a path. Vera checks whether each row is true. A row that turns out false later is counted as a planning gap (58j-13), so empty tables show up in the epic report. | Unit tests with filler and with false but well-formed rows: the lint catches the first, and must not claim the second. Both kinds are seeded in A.16. |
| **Too many rounds** | Two rounds per stage, as today, and 16 launches a run at most (src/tess/run.js:74, src/nora/run.js:69, src/design/run.js:63). From the second check on, Vera looks only at the changes and her earlier findings (src/verify/run.js:221). A finding that comes back unchanged goes to your list, not to a third round. | A stand-in Vera that finds something new every time: the run ends after two rounds, and the rest is on the list. |
| **A list too long to decide well** | Merged items, a recommendation each. Above 10 items the screen says the PRD needs another pass and offers that first. | A set with 14 gaps in the PRD: the screen says so. |
| **False alarms that teach you to ignore the check** | A script rule that can't be right most of the time becomes a question for Vera (A.10, "False alarms"). | A.16's clean set. |

## A.16 The blind verification of the planning part

It runs after the planning part (rows 15 to 20) is built and frozen, and before the proof run. The coordinator starts it. The planning improvement doesn't count as finished until it passes.

**The three sets.** Each is a complete, small initiative on the sample app: PRD, HLD, LLD, ADRs, epic and tickets, in the new templates. They have neutral names, and nothing says how they differ.

| Set | What it is | What it proves |
|---|---|---|
| 1 | 10 tickets, 16 seeded gaps | the check finds gaps |
| 2 | 8 tickets, no known gap, but a few unusual and correct things: a criterion proved by a test only, a shared file with a stated reason, "none" for permission | the check leaves good work alone |
| 3 | 8 to 10 tickets that Nora, Arlo and Tess write with 58j's templates from a frozen interview, after the readiness check | the authors write it right, and the documents stay short |

A session that built none of 58j makes sets 1 and 2. The key (place and kind of each gap, and why it is one) is written before the round. Its hash is committed; the key itself stays with the coordinator until every result is in.

**The 16 seeded gaps.** The kinds are listed here; the places are only in the key.

| From this rehearsal | New |
|---|---|
| 1. a screen with no way in (613) | 11. the PRD and the HLD give different limits |
| 2. a screen whose endpoint nobody makes (619) | 12. a Needs row that is well-formed but false: the named ticket doesn't promise it |
| 3. a permission nobody grants (612) | 13. a Needs row of filler words |
| 4. data nobody creates (604) | 14. a criterion that needs a date in the future, with no way to set it |
| 5. a needed ticket missing from `after`, visible only through an ADR (606) | 15. existing rows after a migration: no value defined |
| 6. two tickets, one file, no order (605, 613) | 16. a requirement listed as covered that no criterion delivers (AC-FR-1.1) |
| 7. a shown value with no source (609) | |
| 8. an access rule the PRD leaves out (606) | |
| 9. an open point left in a ticket (614) | |
| 10. a state QA can only reach with a command (608) | |

**Who looks.** Three fresh agents, one each on Fable, Opus and Sonnet, get the same three sets in their own folder. Jet allowed Fable for this one round; it is used nowhere else. They have no access to this repo, this spec, the findings, MIRAI's check, or each other. They aren't told that gaps were seeded, how many, or that one set may be clean. All get the same neutral question: "You will build these tickets with nobody to ask. Where would you have to stop, ask or guess?"

**What each reports,** as structured data: per item the file, line and exact quote; what is missing or contradictory; what goes wrong if the builder guesses; which document should answer; and how sure it is (sure or possible). For each ticket without an item: "can be built". A script checks every quote; an item whose quote isn't there is dropped.

**What is compared.** The new check runs twice on each set, because an agent is part of it. A script matches the results on file and criterion. The coordinator settles unclear matches before opening the key. An item that at least two verifiers report as "sure" and the key doesn't have counts as a real gap we didn't know about.

**The bar, for both runs of the check:**
1. Set 1: at least 14 of the 16 seeded gaps, and all of kinds 1, 5, 6, 9 and 13, which a script finds.
2. Unknown gaps: at most one of those that two verifiers agree on is missed, over all three sets.
3. Set 2: no script error, and at most two false alarms from Vera. A false alarm is a must-fix finding that neither the key nor any verifier supports.
4. Set 3: at most two gaps that two verifiers agree on; the length limit of A.15 holds; no more than two rounds were used.

**Reading it honestly:** the verifiers are also a test of the key. If all three miss a seeded gap, the result says so, but the gap still counts for the check. The key isn't changed after the round.

**If it fails:**
- The proof run and BKT-60's `mirai ready` don't start.
- Each miss is a finding with its cause: the author's template, a script rule, or Vera's questions. The fix goes there. A wording made to fit one seeded case is refused in review.
- A second round uses new sets with new places, and fresh agents: two on Opus and one on Sonnet, no Fable.
- After a second failure it goes to Jet with the numbers, and one question: go on with a weaker check, or keep planning supervised for now.

**Cost:** three verifier runs, two runs of the check on three sets, and the authors' launches for set 3. I have no measured number for these.
