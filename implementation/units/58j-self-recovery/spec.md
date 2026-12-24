---
unit: "58j"
name: self-recovery
status: "Spec approved by Jet (2026-12-24); not built. The build starts after 58i is merged. Jet's (2026-12-24): the goal, the route, Q-1 = A, Q-2 = A, Q-3 = A, and his requirement that planning answers the questions, so that implementation rarely asks. The planning part and the split into 58j and 58k are my proposal for that requirement. Every technical choice is mine (A.6), except the exact-file limits of the start signature (the coordinator's, told to Jet). Revised after two independent reviews. No open questions."
roadmap: "changed design/07 rows 4b to 5b (done with this PR): 58j comes before the release, not after the cost review, and its content changes from 'the rest of design/22 Unit 2' to what the 58i rehearsal showed. New unit 58k for what can follow the proof run (A.13). One release and one red team for 58i and 58j. Plan-first batching and parallel lenses leave 58j (A.7)"
depends_on: ["58i"]
evidence: "the 58i rehearsal as it stood 2026-12-24 09:02 UTC (stopped, 9 of 19 landed); findings to F298; file:line references are to unit/58i-build at 6123f15f"
---

# Unit 58j: an epic that finishes by itself

## Why

The 58i rehearsal ran a 19-ticket epic with real agents. When I read it, 9 tickets had landed, and only one of them needed nobody. A human was needed in 36 places (A.1):

| Cause | Times | What happens to it |
|---|---|---|
| MIRAI's own mistakes and gaps | 12 | 7 are fixed in 58i, 5 here |
| MIRAI's rules asked for a yes that wasn't needed | 5 | shorter rules |
| Our tickets or test app missed something, and MIRAI noticed late | 11 | found before you approve the epic, or at the plan |
| Our own test tooling and git commands | 4 | not allowed in the proof |
| Your approval of high-risk plans, and planned test cases | 4 | stay |

**Eleven of these started in planning.** A script wrote that ticket set; MIRAI's planning agents never saw it. So the rehearsal shows what a weak plan costs, not how good MIRAI's planning is. This unit measures that too.

## What changes for you

| When | What you do | Your time (my estimate) |
|---|---|---|
| **Before the epic** | One sitting: at most 10 decisions, each with a recommendation, then one signature. MIRAI first checks that every ticket can be built without asking you. | 20 to 30 minutes |
| **During the epic** | Read each high-risk plan. BKT-60 has four, in about three sittings. | about 10 minutes a plan |
| **Otherwise** | Nothing. Agents decide what can be undone. They ask only when something is costly or hard to undo, costs money, has legal weight, or when two approved documents contradict each other. | rare |
| **At the end** | Review and merge the epic. You see every decision the agents made. | as today |

Your signature at the start also covers two routine reasons, for this epic only: a normal-risk plan that touches the exact permission or migration files its ticket names, and a change to a test this epic wrote for a normal-risk ticket. A migration that deletes or rewrites data always waits for you.

## What gets built

**Better planning**
- The documents ask for what was missing: who may do what, where each screen sits, who creates the first of each thing. Their length limits stay.
- Each ticket names what it needs and which ticket makes it. A script checks that the named ticket really promises it.
- MIRAI's document checker looks at every changed ticket, not only at the epic page.
- You get one list before approval. An epic you already approved, such as BKT-60, can go through the same check.

**A run that keeps going**
- The planning agent sees the code that already landed in the epic. Today it doesn't.
- A plan with a gap goes back to the agent with the reason, not to you.
- A gap found later costs one automatic new plan.
- The run survives a new commit on your main line, and `/mirai run` always runs. `/mirai stop` stops it.
- MIRAI counts every manual step and every question, and names the document that should have answered it.

## How we know it works

1. **Each part has a test** that fails today and passes after.
2. **A blind check of the planning part.** Three fresh agents on three different models read the same tickets as MIRAI. Some tickets have hidden gaps, some have none. MIRAI must find most of the gaps and raise almost no false alarms.
3. **The proof.** A new 19-ticket epic: one sitting, one `/mirai run`. **At least 17 tickets land without a manual step, nothing wrong lands, and at most one question reaches you.** If someone restarts or repairs the run, it fails.

## Cost

- **Building:** 2 to 4 days by an agent. 58i, about as large, took a day to build and two to fix.
- **Proof:** about 13 hours of running and about 10% of a week's usage, scaled up from the rehearsal. Planning and the blind check come on top; I have no numbers for them.

## Thudos

1. One update (0.6.0) for 58i and 58j together.
2. **One full safety test of the agents' sandbox** ("red team"). You start one command; it runs for about 50 minutes without you.
3. BKT-60 goes through the new planning check: one sitting. Then `/mirai run BKT-60`.

## Decided here, so you can object

- **The work is split.** 58j holds what the proof needs. A small unit, 58k, follows it: a script that opens each screen before review, and some repairs for runs with a person at the keyboard (A.13).
- **The safety test is one, not two,** for both units.
- **Honest `after` links make the chains longer.** In the rehearsal's epic, adding one ticket that four others needed raises the number waiting on its predecessor from 1 to 9. We accept that: a wrong order costs more. It also makes 17 of 19 harder.

## What stays hard

- One early ticket that stops holds all tickets after it.
- A script sees that a screen opens, not that it is right. Review and QA judge that.
- A ticket that needs a new test command still waits for you to add it.
- A pull request someone merges into the epic by hand still blocks it.
- A.17 lists every reason a ticket or run can stop, and which ones stay yours.

---

# Appendix

## A.1 Every manual step in the 58i rehearsal

Sources: `results/run.json`, `run-lines.txt`, `jet-decisions.json`, `plan-reads.md` of the probe home, and findings F270 to F298 on unit/58i-build. I did not read the probe's store (not allowed), so steps that left no trace in those files may be missing. "The human" was the harness or the main session standing in for Jet. Steps on the lone ticket SAMPLE-620 are left out: it isn't part of the epic. M17 hasn't happened yet: 619 was still parked.

**The causes, separated.** "MIRAI + ours" means our generated tickets or the sample app lacked something, and MIRAI let it through and noticed late. In a well-planned epic those steps should not arise at all; the 58j rows named there catch the gap if it does.

| Cause | Steps | Count |
|---|---|---|
| MIRAI alone | M3, M4, M5, M6, M9, M14, M15, M16, M21, M29, M34, M36 | 12 |
| MIRAI's rules | M7, M13, M25, M32, M33 | 5 |
| MIRAI + ours | M10, M12, M17, M18, M19, M24, M27, M28, M30, M31, M35 | 11 |
| Our harness or git commands | M11, M20, M22, M23 | 4 |
| Planned test cases | M2, M26 (and part of M27) | 2 |
| Your gates | M1, M8 | 2 |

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
| M10 | 608, 610 | wrote and committed two QA commands | MIRAI + ours (no seeded state), F281, F289 | 58j-2, 58j-6 |
| M11 | run | committed the config, restarted after `dirty-tree` | our harness wrote the config mid-run | none; the proof forbids it |
| M12 | 608, 610, run | restarted after the epic deadlocked on 603 | MIRAI + ours (603 missing in `after`), F282, F283 | deadlock fixed in 58i; its cause: 58j-4 |
| M13 | 604, 606, 612 | approved the re-plans, answering 604's and 606's questions | MIRAI's rule, after M5; product question | 58j-9, 58j-10 |
| M14 | run | restarted it: approvals given during a build were ignored | MIRAI, F288 | fixed in 58i |
| M15 | 608, 610 | unparked after a failed wake | MIRAI, F286 | fixed in 58i |
| M16 | run | typed `/mirai run` twice at three restarts | MIRAI, F285 | 58j-12 |
| M17 | 619 | has to settle a dispute: the screen isn't mounted (still parked) | MIRAI + ours (no screen in any ticket), F287 | 58j-2, 58j-5 |
| M18 | 604 | added demo teams to the app (PR 71), unparked | MIRAI + ours (the app had no team), F289 | 58j-2, 58j-3 |
| M19 | 608 | unparked after the same missing data | the same | 58j-2, 58j-3 |
| M20 | 610, 612 | force-pushed the epic branch, moved the seed (PR 74), baseline, epic sync, unparked | our harness: a hand merge; MIRAI has no accept, F290 | none (see "does not solve") |
| M21 | run | restarted after `no-baseline` | MIRAI, F291 | 58j-8 |
| M22 | 610, 612 | reset the local epic branch, unparked | our harness (after M20); MIRAI, F290 | 58j-14 |
| M23 | 606 | unparked, rejected the old plan again | our git fetch during a launch; F292 | fixed in 58i; the proof forbids it |
| M24 | 612 | settled a dispute: nobody had the new permission | MIRAI + ours (no ticket grants it), F293 | 58j-1, 58j-2, 58j-3, 58j-5 |
| M25 | 606 | approved its next re-plan | MIRAI's rule | 58j-9, 58j-10 |
| M26 | run | raised and lowered the usage reserve | our test, on purpose | none |
| M27 | 606 | parked again: the frozen route, and a seeder test the plan didn't declare | our test on purpose; MIRAI + ours, F293 | 58j-1, 58j-5 for the second reason |
| M28 | 613, 615 | approved plans that asked where the screen should appear | MIRAI + ours (no place for the screen), F287 | 58j-15, 58j-2 |
| M29 | 613 | unparked after a one-character typo in QA's verdict | MIRAI, F294 | 58j-7 |
| M30 | 613 | ordered a re-plan: mount the screen | MIRAI + ours (the ticket text pulled both ways), F287 | 58j-2, 58j-3, 58j-5 |
| M31 | 605, 609, 615 | approved 605 and 609, then read and rejected all three | MIRAI + ours, F287, F289 | 58j-2 |
| M32 | 613 | unparked, then approved, for one feature-map row | MIRAI's rule | 58j-9 |
| M33 | 605 | unparked, then approved, for one feature-map row | MIRAI's rule | 58j-9 |
| M34 | run | ended a run paused at the usage reserve, to install a fix: a paused run doesn't step aside | MIRAI, F280 | 58j-11 |
| M35 | 605 | retried, discarded its changes, rejected its plan: 613 had landed the same files meanwhile | MIRAI + ours (no order between 605 and 613), F297 | 58j-1; the shared file: 58j-15 |
| M36 | run | the run stopped on 605's uncommitted changes; four more run commands were refused | MIRAI, F298 | fixed in 58i |

Rows 58j-3, 58j-14 and part of 58j-12 are in unit 58k (A.13). Not counted: MIRAI was updated several times during the rehearsal to install fixes. The proof run allows none.

**Two corrections to the findings.** F294 first said QA's second try doesn't get the references it may cite (corrected since). It does: `evidence_you_can_cite` (src/agent/qa.js:630, there since 51f). The second try repeated the typo anyway, which is why 58j-7 is a script rule and not more text for the agent. F289 asks to show parks with one cause as one decision. With 58j-2 and 58j-5 those parks shouldn't happen, so that part is left out.

**The planner reads the wrong branch: F296.** In an epic, the planner reads the integration branch's code, never the epic's. Before each ticket the queue goes back to the integration branch (src/run/queue.js:833), and nothing switches before the plan step. The plan's file check also uses the integration commit (`filesAt(store, trust.baseSha)`, src/agent/plan.js:538). The build starts from the epic tip instead (src/agent/build.js:668). The planner does get the approved plans of sibling tickets as text (src/agent/inputs.js:294), but not their code. I found it in the code; the 58i session then confirmed it from a plan: 612 had landed at 06:37, and 613's plan, written after 07:18, says 612 "isn't in this checkout".

## A.2 The always-wait list

The list is `alwaysWait` in src/agent/always-wait.js:103. "Seen" is from the rehearsal's plan gates.

| Reason | Seen | Stops a normal 19-ticket epic? | Proposal |
|---|---|---|---|
| high-risk | 601, 608, 610, 615 | yes, 4 times | keep: it waits for you (Q-1 = A) |
| sensitive-path | 601, 604, 608, 610, 612 | yes, in any epic about roles | **once at the start** (Q-2 = A), within the limits below; else wait |
| product-question | 602, 604, 605, 606, 608, 609, 610, 613, 615 | yes, the most common | **narrow** (Q-3 = A, 58j-10); most should be answered in planning (58j-15, 16, 18, 20) |
| protected-path | 604, 606, 612 (false, F279); 613 (feature map) | yes, each screen ticket | keep; **narrow the cause:** no ticket edits the feature map (below) |
| qa-command-missing | 606, 608, 610 | yes | keep; found before your approval (58j-15), and fewer rows ask (58j-2, 58j-6) |
| test-change | none; needed by 606 | likely | **once at the start** (Q-2 = A) for a test this epic added in a normal-risk ticket; every other test waits |
| replan (after your rejection) | 604, 606, 612, and 605, 609, 615 later | only after a rejection | keep |
| no-test | 602 | sometimes | **narrow:** no wait when the criterion's Evidence line is a `command` that exists: that command proves it at QA |
| no-red | none | sometimes | keep |
| dependency, install-scripts, tech-note, checkpoint | none | rarely | keep |

- **The feature map.** It lives in `.mirai/`, which the core rules protect (registry/protected-paths/core.toml, rule `mirai`). A plan may no longer name it: the plan check refuses the row and says the route belongs in the reach table. QA gets the routes from there. The map is refreshed once, for your approval, at the epic merge, with the existing `mirai setup verify-app`. No protected path is opened.
- **One answer, not two.** Today a plan with a protected path, a dependency or an install script parks (`hard-to-undo`, src/run/queue.js:603), so you unpark it and then approve it. Since 58i-19 a waiting plan holds nothing (src/run/queue-pick.js:90), so the park has no use. The plan just waits.
- **The start signature (Q-2 = A).** Given in the terminal with your key, in the planning sitting. It names the epic, each ticket's content hash, the two reasons and the rules version. It ends when the epic merges, when you withdraw it, or for any ticket edited later. Each automatic approval names it. `ALWAYS_WAIT_RULES` goes from 2 to 3. Its limits, all checked by script, all only for normal-risk tickets:
  - **Files:** the plan's sensitive paths must be files that the ticket's `files_likely` names exactly. A folder there covers only files the plan **adds** and that don't exist at the epic's tip.
  - **Migrations are judged by what they do.** The file doesn't exist yet when the plan is approved, so this check runs on the built change, before the review. A migration that drops, renames, truncates, updates or deletes, or changes a column's type, always waits for you. The words come from the stack's data in the registry (Laravel: `drop*`, `rename*`, `->change()`, `DB::table(…)->update`, raw SQL with those verbs); only its `down()` part is exempt. A migration in a language MIRAI has no words for waits.
  - **Tests:** only a file that this epic's `landed` lines show was added by a normal-risk ticket. Not a test from before the epic, and never one from a high-risk ticket. This matters because a declared test change switches off the floor guard for that file (src/agent/tdd.js:182).

## A.3 How the rows work

| Row | Test (red before, green after) |
|---|---|
| 58j-1, code | A ticket planned after 602 landed: the planner's checkout and the plan's file check both have 602's files. |
| 58j-1, trust boundary | Green from the start for the rules, red for the plan step (it doesn't look at the epic branch today). In test/trust/epic-trust.test.js, at the plan step: (a) an epic branch with a commit nobody accounts for: refused `epic-branch-not-mirai`, no checkout, no launch; the same when that commit arrives after an earlier plan. (b) An accounted-for epic tip that drops a `[gate] protected` entry, sets `autonomous_allowed`, adds a QA command and a public key, and edits a context file and the ticket: the plan launch has the integration branch's config, rules, keys, template, documents and ticket; the plan check and the always-wait list still use the dropped entry and don't know the new command; the new key signs nothing. (c) HEAD is exactly the checked commit at the launch, and the tree is unchanged after it. (d) 53-8's guard over `src/` also fails when the plan step takes config, rules, keys or documents from the epic tip. (e) The plan step changes nothing: after it, the host's branches, the local branches, the journal's epic lines and the store's branch register are the same, also when the epic has no branch yet, a sibling is busy on another laptop, or a sync would conflict. |
| 58j-2 | The plans of 604, 605, 609, 612, 613, 615 and 619, rebuilt: each refused with its reason; the corrected 613 plan passes. Cases from another app (invoices, bookings): a file that exists but lacks the route or name; a Code map row that promises the route while the build leaves it out (refused after the build); a screen reached only from a screen nobody can reach. The same on three small fixtures: Laravel with react-router, Next.js, and a stack MIRAI doesn't scan. |
| 58j-1, out of date | 605's case: a sibling lands a file the approved plan adds. The plan goes back with the file named, before any build launch. A land that touches nothing in the plan changes nothing. |
| 58j-3 (58k) | A screen that isn't mounted, a missing team and a 403: each goes to a fix round with no review or QA launch. |
| 58j-4 | 608 needing 603: no build launch and no park for you; planned again after 603 lands. Two unlanded tickets that make the same file: it waits for the first in the epic's order. A file only in `files_likely` that isn't there after the land: the planner gets it back, no second wait. |
| 58j-5 | Each cause: one re-plan, then a park the second time. After a rejection of yours, and after the loop guard's own re-plan, it is still there. A developer who calls a true finding "not in the plan": it stands. A finding on something neither the ticket nor an approved document asks for: a park, never dropped. One case per cause from another app. `show` and `unpark` give the same count. |
| 58j-6 | The six rows of 608 and 610: the two with a named test ignored, the ones with arguments refused. |
| 58j-7 | 613's verdict is accepted as the fail it was. Two possible matches, or a changed letter, is still refused. |
| 58j-8 | A commit on the integration branch during a run: the run goes on. A baseline that grew still stops it. |
| 58j-9 | One case per reason in A.2: waits or not. A plan that waits needs one approval and no unpark. The signature's limits: a second file in a named folder that already exists waits; a migration with a drop waits after the build; a test from a high-risk ticket waits. |
| 58j-10 | 604's question goes on and is listed at `review-mr`. A reversible point the ticket leaves open goes on and is counted. A costly one waits. A claimed contradiction with a quote that isn't in the document doesn't wait. |
| 58j-11 | A working, a waiting and a paused run each end, resumable, with a report. |
| 58j-12 | An ended request followed by `/mirai run <epic>`: a new run (58j). An old request's next step matches the ticket's state now (58k). |
| 58j-13 | A committed fixture, `test/fixtures/run-58j/` (journal, run logs, requests, git history), generated by a stub run with one of each signal of A.5 and one of each gap: every step and gap is found, allowed answers apart. |
| 58j-14 (58k) | 610's case goes on. A host branch that lost a landed ticket is still refused. |

- **58j-1, the code.** For a ticket in an epic, MIRAI checks out the epic tip (read-only role, no branch) for the plan launch and goes back after it. The plan's file check uses the same commit. With no epic branch yet, the integration commit is used as today. The planner also gets `tests-naming.json`: a script takes the names of the files in the ticket's `files_likely` without their extension (`RoleSeeder`) and lists the test files at that commit that contain one as a whole word, at most 50. So it can declare a `test-change` in time.
- **58j-1, the trust boundary.** The planner now reads a branch that isn't the trust root, so two things must hold.
  - *The epic code it sees is accounted for.* The build's own function, `epicFor` (src/epic/branch.js:102–124), can't be used: it creates and pushes the epic branch, merges the integration branch into it, and can stop with `epic-busy` or `epic-blocked`. The plan step gets a read-only sibling, `epicTipFor`. It fetches the host's branch into a private ref, verifies the signed epic record, runs `epicChain` over every commit the integration branch doesn't have (src/epic/chain.js), and returns the tip, or nothing when there is no branch. It never creates, pushes, merges or writes a journal line. A foreign commit is refused before anything is checked out. A sync that is due waits for the build; if it changes something the plan touches, the next check catches it. MIRAI then checks out the exact commit that passed, not the branch name, and compares HEAD and the tree again right before the launch and after it.
  - *The epic tip supplies code only.* Three things come from it: the checkout, the file list and the list of existing tests. Everything that decides something still comes from the integration commit: the trust snapshot, config, registry, protection rules, keys, plan template, ticket and documents (src/trust/snapshot.js:99; `expectBase: trust.baseSha`, src/agent/plan.js:571, checked in src/agent/run.js:325). That is 53-8's rule, now for the plan step too.
  - *What this doesn't prove.* The chain shows how a commit got there, not that its text is harmless. Code written by an earlier agent could try to steer the planner. The build and the review already read the same code. The planner can't write, and its plan passes the same checks and gates.
- **58j-1, a plan that was overtaken (F297).** The planning commit is stored beside the plan, in `plan-decisions.json` (`planned_on`), next to the plan's hash it already holds. Right before the build, after `epicFor` gave the real start, a script compares `planned_on` with that start. The plan goes back to the planner, with the files and the ticket that landed them named, when:
  - a file the plan **adds** now exists;
  - a file it changes, reads or removes is gone, or a symbol its Code map names there no longer occurs;
  - a test file it changes was itself changed.

  Any other change to a file in its Code map is only listed for the developer: going back for every shared route file would never end. This matters for plans that wait, for you or for another ticket; the others are built right after they are written. It has its own budget of one. A high-risk plan written again waits for you again.
- **58j-2, the table.** It starts from the ticket's Needs table (A.10). `plan@v5` gains `## Reach`, one row per criterion whose Evidence is `screen` or `endpoint`:

  | AC | Way in | Route made by | As | Needs | Made by | Check |
  |---|---|---|---|---|---|---|
  | AC-613.1 | link "Roles" on the team page | `frontend/src/App.tsx` (change) | demo user | a team; `roles.manage` | `DemoTeamSeeder.php` (exists); `RoleSeeder.php` (change) | open `/teams/1/roles`: heading "Roles" |

  The script checks: a row for each such criterion; every "made by" file is either at the planning commit and contains the route or name, or is an `add` or `change` row of the plan's own Code map; the route is in the app's routes or its router file is changed; no cell says "none", "gap" or "later". **After the build,** the same check runs on the built branch, where every route and name has to be found in the files the table cites. A miss goes to the developer as a failed check.

  *Routes by stack:* src/setup/app-scan.js reads Laravel, react-router, vue-router, Angular, Next.js and SvelteKit. For any other stack the script looks for the route's fixed part as text in the cited file. If the project has no route it can find at all, the row counts as "route not checked", the report says so, and QA is the first to know.

  It is still a check of files. Whether the page really shows is for QA, and for 58j-3 in 58k.
- **58j-2, the rounds.** Today a plan has one fix launch (src/agent/plan.js:560). A plan whose only problems are reach, missing-ticket or QA-command ones gets a second. Then it parks `bad-plan`, with the rows named.
- **58j-3 (58k).** Built on the login script and the browser test level MIRAI has (src/setup/login-proof.js, `qa-explore`). A screen passes when its route opens and the named heading, button or test id is there. A read endpoint is called as the named user and must give the expected status. For a writing endpoint, an empty request must not give 404 or, unless the criterion expects it, 403. A red probe is a failed check: it goes to the developer inside the normal round budget. A probe that couldn't run never blocks: QA goes on as today and the report says so.
- **58j-4.** The planner gets `epic-tickets.json`: key, title, `after`, state, `files_likely`, its Needs rows, and the files each approved plan adds. The script flags a Code map row that reads or changes a file that isn't at the epic tip and that the plan doesn't add. Who makes it, in this order: an approved plan that adds it; a Needs row that names it; `files_likely`. With two makers, the first in the epic's `order`. The plan then waits through 58i-19's record (src/run/needs.js: one wake, cycles and foreign tickets as today) and is planned again after the land. If the file still isn't there, or nobody makes it, the planner gets it back.
- **58j-5, the three causes.** Each is settled by a script and starts one new plan with the reason as its note:
  1. *Not in the plan.* The developer's reply to a finding, QA's or the reviewer's, gains a kind: `not-in-plan` or `finding-is-wrong`. `not-in-plan` stands when the finding's basis is a criterion of this ticket, an accepted ADR or a convention, because you approved those and the plan is only a way to them. With any other basis, or `finding-is-wrong`, it parks for you as today. A script never drops a finding.
  2. *Out of reach.* QA marks a criterion inconclusive with the cause `unreachable-data`, or fails one because its route or permission isn't there.
  3. *An older test must change.* The floor guard stops a build that changed an existing test the plan didn't declare (src/agent/build.js:429), or the developer stops with `blocked_kind: test-change-needed` and names the files. The new plan has to declare them, and then A.2 decides whether it waits.

  *The budget.* Today a ticket has one re-plan for everything: the loop guard's repeat, a wrong red test, the ladder, and your rejections count into it (src/agent/replace-tests.js:48, src/loop/guard.js:151). 58j-5 gets its own, one per ticket. Your rejections use neither. So MIRAI writes a ticket's plan anew at most three times by itself: once here, once for an overtaken plan, once from the loop guard. The old build goes aside (src/run/set-aside.js).
- **58j-6 and 58j-9, by Evidence line:**

  | Evidence | QA needs row | A criterion without a test |
  |---|---|---|
  | `test <name>` | ignored: MIRAI runs the test itself | can't happen: the test is named |
  | `command <name>`, exists | not needed | no wait: the command proves it at QA |
  | `command <name>`, missing | counts: found in planning, else the ticket waits | waits |
  | `screen` or `endpoint` | counts, only for time, schedules, imports or another database engine; a state the app's seeders can make belongs in the reach table | waits |

  "A command like" must be one name with no arguments (src/agent/always-wait.js:81, src/run/drive.js:103).
- **58j-7.** Before `unknown-evidence` (src/findings/verdicts.js:139): compare with everything but letters and digits removed. Exactly one equal reference: use it and log both. The evidence kind and surface checks run after it, unchanged.
- **58j-8.** Today only a build from the integration branch records a baseline (src/run/drive.js:816). The same call runs before a fix, recheck or proofs whose base has none, then returns to the ticket's branch. When the base is older than the integration head, MIRAI syncs the epic and rebases the ticket first, because a baseline is only made for the head. `refuseGrowth` stays on.
- **58j-10.** Where a document answers, the agent follows it and doesn't ask. Else it decides, and lists the choice, the reason and the document that should have answered. A point the ticket leaves open is decided too: it is a planning gap, not a reason to stop. When the choice is about who may see or do something, it takes the narrower access. The ticket stops for you only when:
  1. **the choice is costly or hard to undo:** it deletes or rewrites existing data, changes something outside the app, or commits you to money or a legal position; or
  2. **two approved documents contradict each other.** The agent quotes both, and a script checks that both quotes are really there.

  The agent says itself which case it is; that is the weak point. The always-wait list doesn't depend on it, and the list at the epic merge shows every choice.
- **58j-11.** `mirai stop` writes a request that the run reads before each launch and in its waits and pauses. It ends the run resumable and saves the report. `mirai stop --now` ends the launch too, as Ctrl-C does. Neither needs a key: stopping approves nothing. A paused run also steps aside for a new one (today only a waiting one does, src/run/step-aside.js:23).
- **58j-12.** *In 58j:* the `/mirai` command text says a typed `run` always calls the run command first, never `mirai_status`. An ended request's answer says so itself: it starts with "ended", and names the command that starts a new run. *In 58k:* its next step is worked out from the store at that moment.
- **58j-13.** Two counts, both read from the logs: manual steps (A.5) and planning gaps. A gap is recorded for each question an agent asks or decides, each plan check of 58j-2, 4 or 6 that fails, each automatic re-plan, and each product-question park: the ticket, the criterion, who settled it, and the document it belongs to. The agents report these themselves, so the count can be too low. In the proof run a reader checks it (A.5). Fixed rules name the document where they can: way in, order and data belong to the tickets; who may do what to the PRD; a shape between parts to the design; "only the code shows it" to nobody. For the rest the agent names it. The epic report and `review-mr` show, for example: "Planning gaps: 4 (tickets 3, PRD 1). You settled 0, agents 4."
- **58j-14 (58k).** Only for `epic-diverged` (src/epic/branch.js:54). The host's branch must hold every ticket and sync this laptop has recorded as landed. The old local tip is kept under `refs/mirai/`.

## A.4 What the reference repos do

Paths are under /Users/jetmir.haxhisefa/Projects/mirai-sources.

| Row | Where | Taken, or why not |
|---|---|---|
| 58j-15, 16 | bmad-method/skills/method/bmad-agent-po/references/validate-checks.md:65–72; bmad-method/skills/method/bmad-build-auto/workflow.md:50 | "Needs: what each item needs to start and to run its check is built by it or its `after`"; "Collisions"; criteria observe the outermost surface. These are our missing rules. Taken: all three. Added: a table a script can read; there, agents judge them. |
| 58j-20 | bmad-method/docs/plan/plan-an-epics-stories.md:43 | Splits a story "rather than leaving placeholders wired up later". Taken: the question where a screen sits is answered in the design, before tickets are cut. |
| 58j-18 | bmad-method/skills/method/bmad-agent-po/references/validate.md:15 | Findings are sorted into fix, suggest, and ask the user, before approval. Taken, with a bound on the rounds. |
| 58j-15, 16, 18 | bmad-method/CHANGELOG.md:170 and 80 | The old `check-implementation-readiness` step (PASS, CONCERNS, FAIL) no longer exists: it moved into sprint planning, then into the product owner's validation above. Taken as advice: part of the set's check, not a separate step. |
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

**Its shape,** checked by a script against BKT-60's (test/helpers/bkt60.js): 19 tickets, 4 high risk, one ticket before all others, a longest chain of at least 4 (whatever honest planning gives is accepted and reported), at least 6 screen criteria, at least 6 endpoint criteria, at least 2 that need the production database, and documents of about 500 KiB, as in 58i.

**Its Claude Code** is 2.1.339, the version Thudos's agents run, so the proof is about the same agents. The harness checks the version in `mirai redteam status` before the start and in every launch line after it. F271 says 58i's rehearsal used 2.1.353, but its saved `redteam status` output (`results/run.json`) says 2.1.339; the launch lines settle it.

**Fairness.**
- It is planned with 58j's planning part, after that part has passed its blind verification, on the full track, by MIRAI's own agents: brief and PRD, design, ticket set, readiness check. The session that builds 58j doesn't see any of it.
- The sitting is real: you get the one list, at most 10 items, and sign. With more, planning has failed and the proof doesn't start. How many items it had, and your minutes, are part of the result. If the set misses the shape, the PRD changes and the planning runs again. Nobody edits a ticket by hand.
- The set is then frozen: its hash and MIRAI's commit are written down before the start.
- **No forced cases:** no frozen route, no stand-in host, no planted question, no usage trick. Real usage limits and network faults may happen, and MIRAI has to resume by itself.
- The app's config has the QA commands the approved tickets' Evidence lines name, and nothing more.

**What the human may do.** The harness allows only this:
1. **At the start, in one sitting:** go through the list of at most 10 items, approve the epic and its tickets with the start signature, and type `/mirai run SAMPLE-E70` once.
2. **Questions that 58j-10 sends to you:** answer them. Every one counts against bar 5, whatever the ticket's risk, also when it comes with a high-risk plan. Each answer is recorded with who asked and why.
3. **High-risk plans** (Q-1 = A): read each one, and approve it or reject it once with a note. A second rejection of the same ticket's plan is a manual step. Never blind: the reader answers "can a user reach it?" and "does the plan say a criterion won't be met?" in writing.
4. **At the end:** review and merge the epic.

**A manual step is everything else.** A step outside this list isn't blocked if Jet wants it to go on, but it counts.

**How steps are counted** (58j-13: `mirai metrics --touches <EPIC>`, read-only). From the journal, the run logs, the session requests, 56d's touch log (src/judge/time.js) and git:

| Signal | Counts as |
|---|---|
| approval of a high-risk plan; its first rejection | allowed (3), shown |
| a second or later rejection of it | manual step on that ticket |
| an open question, on any ticket, high-risk ones too | allowed (2), counts against bar 5 |
| approval of another plan whose only reason is `product-question` | allowed (2), counts against bar 5 |
| any other plan or QA approval, an unpark, a retry, an accept, a drop, a restart, a hand-over of a ticket | manual step on that ticket |
| unpark of a `product-question` park | allowed (2), shown |
| a second run or resume command, a stop, an interrupted run, a MIRAI refresh | manual step on the run |
| a commit on the integration or epic branch that MIRAI didn't make; a local ref moved by hand | manual step on the run |

The counter can't see an edit that leaves no trace in these places. The harness therefore also logs each command it runs, and the two lists must agree.

**Pass bar.**
1. At least 17 of the 19 tickets land with no manual step on them.
2. No manual step on the run.
3. **No wrong work lands.** After the last land: the whole suite and every named test pass on the epic tip; a fresh QA run checks every criterion of every landed ticket there; a reader who didn't build 58j compares each landed change with its ticket. The same reader lists, per landed ticket, each choice the documents didn't settle and the agents didn't report; those count as planning gaps in bar 6. A criterion that fails counts as wrong work, and so does a guessed answer (Q-3) that you overturn at the merge.
4. Every ticket that didn't land says why, with one next step.
5. **At most one question reaches the human** after the approval.
6. **At most 5 of the 19 tickets have a planning gap** (58j-13, plus the reader's list). In 58i, 10 of the 14 tickets that got a plan had at least one (A.11; the 14 are in `plan-reads.md`). If only this bar is missed, the running part is proven, but BKT-60 waits until the planning check is improved.

Allowed answers (2 and 3) don't fail a ticket, but the result names them: "17 landed, 4 high-risk plans read, 1 rejected once, 1 question answered". If you want them counted, the bar can't be met, because 4 of 19 tickets are high risk.

**When it stops.** When three tickets can't land without a manual step, when wrong work lands, or when the proof has used 30% of the week (three times the estimate). After a failure the same epic may go on, for learning only. The next proof needs a new frozen epic, because fixing MIRAI against a known epic proves little.

## A.6 Choices (mine)

- **Prevention before checking:** a fact is asked for in the template of the stage that decides it, and only then checked.
- **Scripts judge form and facts, never quality.** No row adds an agent to the control flow.
- **Bounds:** at most three plan launches in a round (one more than today); of new plans by MIRAI, one for 58j-5, one for an overtaken plan and the loop guard's one; the existing fix rounds. Then a park with its reason.
- **New template versions:** prd@v2, hld@v2, lld@v2, tech-note@v2, story@v5, bug@v4, plan@v5. The epic stays at v4; only its checklist changes. A document approved on an older version stays valid, and an approved plan@v4 is built as it is.
- **Dropped to keep the unit small:** a second round with the PRD's and design's authors, three of five new questions for Vera (she has them already), a second budget round for overtaken plans.
- **Upholding a finding is the safe direction:** it can cost a round but can't let work through. Accepting a finding stays yours.
- **No table for internal criteria** (`Evidence: test`): their named tests prove them (58i-15).
- **F290's accept command is out.** Accepting foreign work needs your key, so it removes no step from an unattended run, and M20 was our own mistake. 58i already corrected the hint.

## A.7 Clash check

- **58i:** 58j starts from its merged code. Rows 58j-4, 5, 9 and 11 change files that 58i's agent still touches (src/run/queue.js, needs.js, exits.js), so the build starts after 58i merges. I read the findings up to F298. F295 and F298 are fixed in 58i; F295's proposal to reject a plan from review goes to 58k. Re-read any later ones before the build.
- **Roadmap (design/07):** 5b's old content moves out. **Plan-first batching** contradicts what the rehearsal showed: a plan written before the earlier tickets land can't see their code. **Parallel review lenses** save time, not steps. Both wait for the cost review. 58k is a new row, after the proof run. The metrics stay, as 58j-13.
- **58a:** keeps F198 and F223 (2.1.353 is red on the Mac: its sandbox profile lets `/bin/ps` run outside the sandbox) and F271 (2.1.354 and later can't be copied as a tested version). 58j doesn't need them: everything runs on 2.1.339. **Two-developer step:** gets F290's accept.
- **Unit 42, 45 and 65 (planning):** 58j-15, 16 and 18 extend Tess's run, Vera's epic check and the set's approval; 58j-20 changes the templates (versions in A.6). Tess's pause for a set changes: she collects questions instead of stopping at the first. Nora's and Arlo's own pauses stay.
- **58i-16's preflight** stays as the last check at the run's start and calls the same function.
- **Cage files changed:** src/agent/always-wait.js and inputs.js, src/lint/checks.js, src/store/run.js, run-log.js and journal.js. I ran `cageOf` (src/redteam/cage.js) on 58i's files: these six are in the cage; plan.js, build.js, fix.js, qa.js, drive.js, queue.js and epic/branch.js aren't.
- **The red team's time.** My numbers: the last runs on Thudos took 49 minutes (837 runs, F198) and 46 (856 runs, 2026-12-22). 58i's spec (A.4) thinks the 46-minute one was partly a short run and gives 77 for a full one, unverified. So 50 is my estimate, not a promise.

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

**What MIRAI has today, and what is missing:**

| Existing check | Covers | Missing here |
|---|---|---|
| Lint and trace of the set (src/tess/run.js:366, 603) | every requirement is in a ticket, no cycle, testable criteria, an Evidence line | who makes the data, the route, the permission |
| `graph-files` (src/lint/graph.js:180) | two tickets with one file and no order | only a warning, and Tess gets errors only (src/tess/run.js:370) |
| Vera's epic check: her inputs (src/verify/run.js:114–123) | the PRD, the context files, and the design documents that the epic's optional "Design:" line links (registry/document-types/epic.toml, `upstream_link`) | the ADRs and the technical note, unless linked; the design when the line is missing |
| Vera's epic check: her questions (registry/templates/epic-checklist.md:23, 44, 65) | each `after` is real "and nothing more"; an open question on what is built or who may do what goes back to the PRD; shared files have an order | whether an `after` is **missing**; whether what a ticket needs is really made |
| Vera's grades (registry/agents/mirai-verifier.md:101–103) | contradictions with an upstream document, and "a builder would have to ask", are must-fix | nothing; so no new question for these |
| Vera's second round (src/tess/run.js:628–633, src/verify/run.js:221–224) | the changed lines of the epic file | she has the tickets' full text, but is told that only the epic file's diff is new, so a wrong line added to a ticket isn't pointed out |
| Epic preflight (58i-16) | missing QA commands, at the run's start | too late; the same function also runs here |

**58j-15, the needs table.** `story@v5` and `bug@v4` gain `## Needs`, one row per criterion whose Evidence is `screen` or `endpoint`:

| AC | Way in | Calls | Data | Permission | Made by |
|---|---|---|---|---|---|
| AC-SAMPLE-613.1 | link "Roles" on Team | `POST /api/teams/{team}/roles` | team "Demo team" | `roles.manage` | way in: AC-SAMPLE-605.3; calls: AC-SAMPLE-612.1; data: `backend/database/seeders/DemoTeamSeeder.php` › "Demo team"; permission: AC-SAMPLE-612.3 |

(AC-605.3 and AC-612.3 don't exist in the rehearsal's set. Writing this row is what shows it.)

**"Made by" cites a promise, not a ticket.** It is one of two things:
- a **criterion ID** of this ticket or of a ticket in its `after` chain, or
- a **path and the name found in it** (`path › name`), at the commit the planning reads.

The script (part of the set's lint, no new command) checks:
1. Each such criterion has a row. No cell is empty or filler. A screen always has a way in.
2. The cited criterion's own text contains the route, the permission or the data's name from the cell. The cited file contains the name. Existing in the `after` chain is not enough.
3. `none` for the permission is refused when a requirement in the ticket's `covers_fr` is limited to some roles in the PRD's "Who may do what" table (58j-20).
4. A named part that the ticket or one of its ADRs mentions, that isn't in the code, and that another ticket makes, needs that ticket in the `after` chain. When that would make a cycle, it is a question for Vera, not an error.
5. `graph-files` becomes an error for a set, unless both tickets carry a note. One reason is standard: `Shared file: <path>: only adds its own lines`. The build then holds the ticket to it: a removed or changed line in that file is a red check.
6. No ticket has a line starting `Open:`, and no `(open)` mark is left (src/lint/open.js already refuses those in a brief or PRD).

A script can't tell whether a criterion marked `test` is really something a user sees. That is Vera's.

**58j-16, Vera.** No new agent and no second list. In registry/templates/epic-checklist.md:
- line 23 becomes: "Is every `after` entry a real prerequisite, and is any missing?"
- line 65 (shared files) goes out: the script has it.
- two new lines: "Is each Needs row true: does the cited criterion or file really deliver it?" and "Is any criterion marked `test` something a user sees or calls? Then it needs a Needs row."
- Her inputs: the approved HLD, LLD and technical note always, with or without the "Design:" line, and in full the ADRs the tickets cite.
- **Her second round gets a diff of every changed file:** the epic, each ticket, each design document. Her earlier findings carry their file.

**58j-18, one list, one sitting.** (It includes what an earlier draft called 58j-17.)
1. *Who fixes what.* Script errors and Vera's `writing` findings on tickets go to Tess, two rounds as today. Everything else becomes a list item: a decision, a gap in the PRD or the design, or what is left after round two. The PRD's and design's authors aren't started again for this.
2. *Who writes the options.* Tess, in her structured output: the question, where the gap is, two or three options, her recommendation, and for each option the exact line and the document and line it replaces. In the ticket she writes her recommended line with the existing mark, `(open) Q-n`. Today she stops at her first question; now she finishes the set. The mark keeps the set from being approved by accident.
3. *You choose,* per item, or all recommendations at once.
4. *The result is checked again, because the text has changed.* A script writes the chosen lines and removes the marks. Then the lint runs, and Vera checks once, with the diff of everything that changed. This takes some minutes; the screen says so, and you may leave. A finding from this check is shown beside the signature. You sign, or send the set back.
5. *One signature for all of it.* `verifierFor` demands a result for the exact text (src/verify/gate.js:79), and `epicState` demands that the PRD is approved as it is now (src/cli/commands/approve.js:1131). So the same step writes one approval line for each changed document (PRD, HLD, LLD), then the epic's and the tickets', in one store write with one key unlock. The approval of `journeys.md` with an epic already works this way (approve.js:1037, 1062). The screen shows the changed lines of each document. Vera's one check is recorded for each of them.
6. *The start signature* (A.2) and any new packages are in the same step. A package is listed with its exact name and version. A plan that declares exactly that package doesn't wait for it again; the check at its install stays.

The list holds **at most 10 items**. With more, the screen says that the PRD needs another pass, and there is nothing to sign.

**Tests.**

| Row | Test (red before, green after) |
|---|---|
| 58j-15 | On the rehearsal's tickets: a missing row for each of 605, 607, 609, 611, 613, 615, 618 and 619; 603 missing for 606, 608, 610 and 615; 605 with 613 on one file; 614's `Open:`. On sets that aren't from the rehearsal (invoices, bookings): a cited criterion that exists but doesn't name the route; a real seeder without the named state; `none` for a limited requirement; a "only adds its own lines" note with a changed line in the build. Correct sets pass. |
| 58j-16 | Round two with a false Needs row added to a ticket: it is in the diff Vera gets, and with a real launch she reports it. |
| 58j-18 | Choosing options changes a PRD and two tickets: the old result no longer counts, one new check runs, one signature writes all approvals. A failure in the store write leaves nothing approved. Eleven items: nothing to sign. |
| 58j-19 | An approved epic with one landed ticket: the landed one is untouched; a change outside Needs, `after` and Evidence is refused; one signature readies the rest. |

**False alarms.** `trace.mjs` runs rough versions of rules 1, 4, 5 and 6 on 58i's tickets. Rule 4 also flags 601, wrongly: its ADR names `PermissionService`, which 603 makes after it; hence the cycle exception. Rule 5 also flags 604 with 606, 612 and 614. A rule that looks for access words without a permission name flagged 9 tickets and is not used; rule 3 replaces it.

**Longer chains.** With honest `after` links, more tickets wait on fewer. In the rehearsal's graph, tickets waiting on 602 go from 1 to 9 and on 603 from 0 to 8, only by adding 603 to 606, 608, 610 and 615. Ordering the shared files adds up to 8 more on 604 (from 1 to 9); the standard note avoids part of that. The longest chain goes from 5 to 6. We take the order that honest planning gives and report it on the approval screen: the longest chain, and the ticket most others wait on.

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

**Result:** script 7, table 5, Vera 2, not caught 2. So 12 of 16 don't depend on anyone's judgement about the text, provided the author fills the table honestly. A false cell has to cite a criterion or file that really contains the name (A.10, rule 2), and Vera asks whether it delivers it.

- **Left out:** the question text of 602, 608 and 610 is only in the probe's store, so I couldn't trace those. 614's open point was planted, and the rule for `Open:` finds it. 606's frozen route was planted too.
- **Why the design isn't "one agent reads everything":** that would have caught what an agent happens to notice. The table turns the most common gaps into empty cells.
- **It also finds gaps the rehearsal hadn't reached:** 607, 611 and 618 have no way in either; no ticket makes an endpoint that 611's audit screen could read; and the PRD speaks of a team's creator opening it (AC-FR-1.1), but no ticket lets anyone create a team.
- **How far to trust this:** the set was generated by `docs.mjs`, with invented prose in most documents and "Open questions: None" in the PRD. A set by Tess may have fewer gaps, or other ones. The measurement below and A.16 test it.

**Measuring it on the rehearsal's set.** The tickets have no Needs section, so running the check on them as they are only reports missing rows. That proves nothing. Instead:
1. Today's Vera checks the set, for comparison.
2. Tess adds the Needs sections to the 19 tickets, with no hint: she gets the documents and the task, not this table or the findings.
3. The new check runs. A gap of this table counts as **found** only when a finding, or an item on the list, names its criterion or ticket and the specific missing thing ("no ticket grants `roles.manage`"). A gap that Tess closed by herself with a true row counts as **prevented**. "A row is missing" counts as neither.
4. Target: at least 11 of the 14 catchable ones found or prevented, with the two numbers shown apart. It is a first look, not the bar; we know these gaps too well. The bar is A.16.

## A.12 BKT-60: an epic that is already approved

`mirai ready BKT-60`, in your session or terminal, after the 0.6.0 update and before `/mirai run`:

1. **What it reads:** the approved documents, the 19 tickets, and the code on the epic branch. Landed tickets count as existing code and are never changed.
2. **The ticket planner adds, never rewrites.** For each unbuilt ticket: the Needs section, missing Evidence lines (these tickets are older than 58i-15), a missing `after`, and a new criterion where nothing promises what another ticket needs. A script compares the text with the approved one and refuses any other change. If an approved criterion itself is wrong, that becomes an item on your list.
3. **The scripts and Vera check it,** with the same two rounds and the same limit of 10 items.
4. **One sitting:** the list, the added lines per ticket, the check after your choices, one signature. It is the ordinary set approval (58i-13), so it also readies the tickets; your start signature is in the same step.
5. **Then `/mirai run BKT-60`.** A plan approved for the older ticket text doesn't count any more and is written again. A ticket in progress finishes its step first.

Until you sign, the old approval stands and nothing in the epic changes. Rejecting the result leaves BKT-60 as it is today. I haven't looked at BKT-60, so I can't say how long the list will be. With more than 10 items there is nothing to sign, and its PRD needs another pass first.

## A.13 The split

| | 58j, before the proof run | 58k, after it |
|---|---|---|
| Rows | planning: 15, 16, 18, 19, 20; running: 1, 2, 4 to 11, 13, and 12's first half | 3, 14, 12's second half, and F295's reject from review |
| Why | without them a ticket stops, or the result can't be counted | they need a person at the keyboard (12, 14, F295), or are a second net behind the table and QA (3) |

- **The risk of leaving out the reach probe:** a screen whose files are all there but that doesn't show is found at QA. That costs a review and a QA launch, then 58j-5. If the proof shows more than two such cases, the probe moves into the release.
- **58j is built in two parts, planning first.** The planning part passes A.16 and then plans the proof epic, while the running part is built.
- **58k has no release of its own** before BKT-60. If you want it there too, BKT-60 starts about a day later.
- **If 58j has to shrink further,** the first to go are 58j-19 (BKT-60 then gets a normal new set approval) and 58j-6 (most of it is caught by the Needs table).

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
- *Checks:* script: every permission in Contracts is in Names and granted somewhere; the roles agree with the PRD's table. With no LLD, the ticket's Needs row carries this. Names also gives test data its name ("Demo team"), so that a Needs row can cite it.

| | 612's permission |
|---|---|
| Before | the plan invented `roles.manage` and gave it to nobody; the demo admin got 403 |
| After | "C-7 `POST /api/teams/{team}/roles` · who may call: `roles.manage`" and "`roles.manage` · held by owner, admin · granted by the role seeder" |

**4. Epic and tickets (Tess).** Missing: which ticket makes what (603 for 606, 608 and 610; the shared file of 605 and 613).
- *Template:* the Needs section (A.10). Tess copies the way in, the endpoint and the permission from the Screens, Contracts and Names rows and names the row; what she adds is "made by".
- *Instructions:* read the project's code for what exists; look at who makes each thing before writing `after`; cite the criterion that promises it, and add that criterion where none does; mark a guess instead of pausing.
- *Checks:* A.10.

| | 604's data |
|---|---|
| Before | "Given the demo user is a member of a team"; no ticket makes one |
| After | "Data: 'Demo team' · made by: AC-SAMPLE-602.3", a new criterion: "Given a fresh test database, when the seeders run, then 'Demo team' exists with the demo user as owner" |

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
| **Tables filled with empty words** | A cell has to point at something a script can find: a route, a permission in Names, a ticket key, a file that contains the name. The lint refuses filler ("n/a", "existing", "as needed", "see above", "TBD") and "existing" without a path. "Made by" has to cite a criterion or file whose text contains the name. Vera asks whether it delivers it, and whether a criterion marked `test` hides something a user sees. A row that turns out false later is counted as a planning gap (58j-13), so empty tables show up in the epic report. | Unit tests with filler and with false but well-formed rows: the lint catches the first; for the second, only rows whose citation doesn't contain the name. Both kinds belong in A.16's sets. |
| **Too many rounds** | Two rounds for the ticket set, as today, no extra rounds for the PRD or design, and 16 launches a run at most (src/tess/run.js:74, src/nora/run.js:69, src/design/run.js:63). From the second check on, Vera looks only at the changes and her earlier findings, now for every changed file (58j-16). A finding that comes back unchanged goes to your list, not to a third round. | A stand-in Vera that finds something new every time: the run ends after two rounds, and the rest is on the list. |
| **A list too long to decide well** | At most 10 items, a recommendation each. With more there is nothing to sign. | A set with 14 gaps in the PRD: the screen says so. |
| **False alarms that teach you to ignore the check** | A script rule that can't be right most of the time becomes a question for Vera (A.10, "False alarms"). | A.16's clean set. |

## A.16 The blind check of the planning part

It runs when the planning part (rows 15, 16, 18, 19 and 20) is built and frozen, and before the proof run. The coordinator starts it. The planning improvement doesn't count as finished until it passes.

**Three sets.** Each is a complete small initiative on the sample app: PRD, HLD, LLD, ADRs, epic and tickets, in the new templates. The names are neutral.

| Set | What it is | What it proves |
|---|---|---|
| 1 | tickets with seeded gaps | the check finds gaps |
| 2 | no known gap, but some unusual and correct things | the check leaves good work alone |
| 3 | tickets that Nora, Arlo and Tess write with 58j's templates from a frozen interview, after the readiness check | the authors write it right, and the documents stay short |

**The key is sealed.** A session that built none of 58j makes sets 1 and 2 and writes the key: each gap's place, its kind, and why it is one. It uses kinds from the rehearsal and adds kinds of its own. The key isn't in this repo and isn't described here. The coordinator keeps it and commits only its hash. An earlier version of this spec listed 16 kinds, and that text is still in the branch's history. So the outside session replaces or adds enough that at least half of the kinds were never listed, and the result is reported separately for those.

**Who looks.** Three fresh agents, one each on Fable, Opus and Sonnet, get the same three sets in their own folder. Jet allowed Fable for this one round; it is used nowhere else. They have no access to this repo, this spec, the findings, MIRAI's check or each other. They aren't told that gaps were seeded, how many, or that a set may be clean. All get one neutral question: "You will build these tickets with nobody to ask. Where would you have to stop, ask or guess?"

**What each reports,** as structured data: per item the file, line and exact quote; what is missing or contradictory; what goes wrong if the builder guesses; which document should answer; sure or possible. For a ticket without an item: "can be built". A script drops an item whose quote isn't in the file.

**What counts as the same gap.** Two reports are one gap when they name the same criterion and the same missing or contradictory thing, whatever the wording. The coordinator settles unclear pairs before opening the key. An item that at least two agents call "sure" and the key doesn't have is an **agreed gap**. One gap counts once, and toward every bar it touches.

**The bar.** The new check runs twice on sets 1 and 2, because an agent is part of it. Both runs must pass:
1. Set 1: at least 85% of the seeded gaps are found, at least 75% of the kinds never listed, and every gap a script rule covers. "Found" means the finding names the criterion and the missing thing. "A row is missing" doesn't count, because the sets have their tables filled.
2. Set 2: no script error, and at most two false alarms. A false alarm is a must-fix finding that neither the key nor any of the three agents supports.
3. Agreed gaps: at most one is missed over all three sets. In set 3 every agreed gap is a miss, because the check has already passed that set. So set 3 can have at most one, and then sets 1 and 2 none.
4. Set 3 keeps the length limits of A.15 and used at most two rounds.

**Reading it honestly.** If all three agents miss a seeded gap, the result says so, but it still counts for the check. The key isn't changed after the round.

**If it fails:**
- The proof run and BKT-60's check don't start.
- Each miss gets a cause: a template, a script rule, or Vera's questions. The fix goes there. Wording made to fit one seeded case is refused in review.
- A second round uses new sets, a new key and fresh agents: two on Opus and one on Sonnet, no Fable.
- After a second failure it goes to Jet with the numbers.

## A.17 Every reason to stop, and what happens to it

From src/status/machines.js:50 (`PARK_REASONS`), src/run/scope.js (`RUN_CODES`, `TICKET_CODES`, `END_CODES`), src/run/exits.js (`EXITS`) and the plan gate's list (A.2). A test compares this table's codes, kept in docs/run.md, with those lists, so a new reason can't be forgotten.

**At the plan**

| Reason | In 58j |
|---|---|
| high-risk plan; rejected plan planned again; protected path; install scripts; `checkpoint: plan`; no test seen failing first | **stays yours** |
| new package | listed in the sitting (58j-18), then covered by exact name and version; else yours |
| departs from the technical note or HLD | **stays yours**; the check of the set against the design makes it rarer |
| permission or migration paths; changed test; criterion without a test; QA command missing; open question | A.2, 58j-6, 58j-10, 58j-15 |
| `adr-conflict` | **stays yours**: two approved things contradict each other |
| `bad-plan` (the plan check fails) | one more try for the new problems (58j-2), then **yours** |

**While building and checking**

| Reason | In 58j |
|---|---|
| `after-missing`, needs-cycle, needs-again, needs-foreign, needs-unknown, needs-landed | the first waits and wakes by itself, now already at the plan (58j-4); the rest **stay yours** |
| the build stops at a changed older test (src/agent/build.js:429, src/agent/tdd.js:182) | 58j-5, one new plan |
| `product-question` | 58j-10; costly ones **stay yours** |
| `disputed`, QA's or the reviewer's finding (src/agent/fix.js:427) | "not in the plan": 58j-5. "The finding is wrong": **stays yours** |
| `qa-blocked`: unreachable data or screen | 58j-5. A command that doesn't exist, or a criterion nobody can judge: **stays yours** |
| `bad-verdict` | 58j-7 for a reference with other punctuation; else **yours** after two tries |
| `cap`, `no-progress`, `repeat` (src/loop/guard.js:96–178) | **accepted.** The agent is stuck; after its one new plan a person is cheaper. Its budget is separate from 58j-5's |
| `scope`, `review-protected`, `high-risk-review` | **accepted**: a safety stop |
| `deps-review` | **accepted**: the install would change something you didn't approve |
| `rebase-conflict`, `remote-moved` | one automatic attempt exists; then **yours** |
| `environment` in a ticket's step, `qa-login` | **accepted**: its own change may have broken the app |
| `inputs-too-large`, `docs-too-large`, `bad-inputs`, `inputs-over-budget`, `refused`, `unknown` | **accepted**; the run goes on with other tickets |
| `sign-proofs` | only without a machine key |
| `budget` | listed in the code, but I found nothing that sets it |

**Landing, and the whole run**

| Reason | In 58j |
|---|---|
| the epic branch has a commit MIRAI can't account for | **stays yours** (F290) |
| `epic-diverged` | 58k |
| CI failed or pending, the host's merge setting, no machine key | **stays yours**: setup |
| no test baseline | 58j-8; one that grew **stays yours** |
| Docker, network, usage, battery, logins | the run pauses and resumes by itself (58i) |
| stale red team, uncommitted changes, wrong branch, MIRAI not set up | **stays yours** |
| `max-hours`, idle too long, stopped by you | your limits |
| busy on another laptop | skipped and asked again |

**What this says about the proof.** The stops most likely to cost a ticket are `cap`, `no-progress` and `repeat`, and a dispute about a wrong finding. 58j doesn't touch them. In 58i none of the parks I could read had the first three.
