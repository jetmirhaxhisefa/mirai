---
unit: "58i"
name: autonomy
status: "Spec for review; not built, not merged. Scope and intent are Jet's (2026-12-22, explicit yes: design/22 Unit 1 plus run mode from Unit 2; stops by scope Q-2 = A; decision style A; F241 A). Every other choice is mine and marked as such in A.1. Q-1 answered A (F239, row 58i-13)."
roadmap: "new unit after 58h, before BKT-60's remaining 18 tickets; source is design/22 (PR #263) Unit 1 + Unit 2's run mode, F240 and F241 (findings, origin/docs/f218); the rest of Unit 2 becomes 58j"
depends_on: ["55", "56b", "56c", "56d", "57", "58h"]
---

# Unit 58i: autonomy (park by scope, run mode)

## Why

BKT-60 has 18 tickets left. Today a run of it ends at the first thing that isn't on a short list: a refusal of any kind ends the whole run (`GOES_ON`, src/run/queue.js:39, lists five ticket stops; every other stop breaks the loop at queue.js:366), a run whose only blockers are plan approvals ends instead of waiting (F240), and autonomy is a standing switch, not a way of running (F241). design/22 found the cause is structural: stops are listed state by state, not classified by scope, and an unknown one ends the run.

**The outcome:** `/mirai run BKT-60` works through the 18 tickets by itself. You come back to what landed, what's parked and why, and the product questions that need you.

## What changes for you

- **`/mirai run BKT-60` is autonomous by itself.** Running an epic means autonomous (when your licence allows it); a single ticket stays supervised. High-risk plans and the rest of the always-wait list still wait for you.
- **The run doesn't end because something waits.** After you approve a plan, it goes on without a second command. It moves to the next ready ticket by itself.
- **A machine problem pauses the run, it never parks a ticket.** Docker down, usage limit or reserve, battery, Claude or GitHub login, network: the run pauses and resumes by itself when the cause clears. A stale red team says what to run, and resumes on `/mirai run` or `mirai resume`.
- **A ticket problem parks that ticket only.** Tests that won't go green, a product question, a rejected plan: that ticket parks, the tickets after it wait, the rest go on.
- **An unknown stop parks its ticket, then MIRAI tries one ticket that doesn't depend on it.** The same unknown stop again pauses the run (likely a MIRAI or machine problem); otherwise the run goes on. Scripts decide, never an agent.
- **Agents decide the small things and ask you the product ones.** Documents answer → they follow. A reversible engineering choice inside the ticket → the agent decides, logs it, and you see the list at the epic merge. A product or intent question → that ticket parks with the question. Hard to undo or protected → always parks.
- **Two plans waiting at once are one sitting.** The session shows both (for example BKT-68 and BKT-70) in one block, with one terminal command.
- **Every stop says reason, rule and next step**, in the session, the report and the notification.

## What 58i builds (rows 58i-1..58i-13)

| # | Row | Test |
|---|---|---|
| 58i-1 | **One stop record** for every stop: ticket, step, code, scope (`run` or `ticket`), reason, rule that fired, what was tried, next step, how it resumes (`auto: <cause>` or `manual: <command>`). The session's run end, `mirai report` and the notification print from it. | A table test: every row of the recovery map (src/run/exits.js) and every refusal code the run path throws has a scope and words; a stop with no reason fails. |
| 58i-2 | **One closed scope table** (src/run/scope.js): run-wide codes pause, ticket codes park (or wait at a gate), anything else is `unknown`. Replaces `GOES_ON` and the "any refusal ends the run" rule. | Each code in the table routes as listed; a new code not in the table is `unknown`. |
| 58i-3 | **Run-wide pause.** The run is `paused`, no ticket parks, the ticket keeps its step. MIRAI checks the cause (Docker, battery, GitHub login, network every 2 min; usage at its reset time, else the existing 30-min probe) and resumes by itself. Red team stale, a baseline that grew and a missing machine key say the command and resume on `mirai resume` or `/mirai run <epic>`. | Stubbed Docker down at a preflight: paused, nothing parked; Docker back: the same ticket goes on, no command. |
| 58i-4 | **Ticket park.** A ticket-scoped refusal parks that ticket with its own code (it no longer ends the run). Its `after:` chain waits; independent tickets go on. | Park BKT-72 in the 19-ticket fixture: 73, 74, 75, 77, 78 wait; 76 and 79 still land. |
| 58i-5 | **Unknown stop.** Park the ticket (reason `unknown`, the code kept), then pick one ticket outside its `after:` chain. The same code again: that ticket keeps its state and the run pauses (manual resume). Anything else: the run goes on. | Both branches, in the fixture. |
| 58i-6 | **Context from the approved commit.** Each launch gets a read-only `docs/` folder with the approved commit's documents (from git objects, never the work tree). 58h's fitter still picks the core pushed into `input/`; what it leaves out is now named with its `docs/` path, not "read it in the checkout". | The 58h-7 fixture at twice Thudos size: every left-out file of every step and lens is in `docs/`, byte-equal to the commit; a red-team case: an agent can't write `docs/` or read past it. |
| 58i-7 | **Decision style A.** Plan and build hand-overs carry `decisions` (kind 2) and `questions` (kind 3). A question parks the ticket (`product-question`). By rule: the always-wait list gains auth, permission, migration and secret paths and a ticket's `checkpoint: plan` (F241); kind 4 (protected paths, new dependencies, install scripts) parks the ticket in a run. Decisions are listed in `mirai review-mr <EPIC>` and the epic MR. | A stubbed hand-over with a question parks with that question; one with decisions lists them at `review-mr`; a plan touching a migration waits under autonomy. |
| 58i-8 | **Autonomy per run (F241 A).** `run <epic>` autonomous when licensed (`--supervised` overrides); `run <ticket>` supervised (`--autonomous` allowed); `run t1 t2 --autonomous`; `--all` needs `--autonomous`. The signed opt-in plus `autonomous_allowed` become the licence. The automatic approval names the run id. | The four forms; a lone ticket's plan waits with autonomy licensed. |
| 58i-9 | **The run stays alive (F240).** With nothing ready and only waits left, the run is `waiting` and picks up an approval or unpark within 30 s, from the terminal or `mirai inbox`. Bounded by `run.max_hours` and a new `run.idle_hours` (24); past it, it ends `waiting` with the queue kept. A run you start meanwhile sets it aside. | The fixture's BKT-61 plan waits; after its approval the run goes on to BKT-62 with no second command. |
| 58i-10 | **Approval sittings.** When two or more plans wait, the session's run status and run end show one block: each plan's ticket, risk, why it waits, its declared changes; one command, `mirai inbox` (one key unlock, as today). | BKT-68 and BKT-70 wait together: one block, one command; after the batch the run goes on. |
| 58i-11 | **Two notification kinds**, fixed templates: `MIRAI: run paused: <reason>, resumes when <cause> clears` (or `resumes on mirai resume`), and `MIRAI: parked: <ticket>, <reason>, <n> tickets wait on it`. | The templates hold keys, counts and fixed words only (docs/notify.md rules). |
| 58i-12 | **The shape test, no tokens, in CI:** the 19-ticket BKT-60 graph (4 high risk, BKT-61 gating all) through the real queue with stub steps that still fit real inputs: the 61 wait, the 68+70 sitting, a forced pause and auto-resume, a forced park with independent tickets landing, both unknown branches. | Fails on today's main; passes on the branch. |
| 58i-13 | **The set approval readies its tickets (F239, Q-1 = A).** Approving an epic and its ticket set moves every ticket in it to `ready-for-dev`; each ticket's signed content hash is checked at its run, so a ticket edited after the set approval waits for its own approval. `mirai show` no longer asks for each ticket's approval after the set's. | Approve a 3-ticket set: all three `ready-for-dev`, no per-ticket prompt; edit one: that one waits for its own approval, the others run. |
| 58i-14 | **Supervised stops become session decisions; session retry without a key, once per park.** In a supervised run (a single ticket, or `--supervised`), a ticket-scope stop is shown in the session as a decision: each cause, the agent's proposal (Ivy's per-criterion cause and proposal from a qa-blocked park, Kai's dispute, the loop guard's reason) and the options with a recommendation, built from the 58i-1 stop record. The park record stays underneath. `retry` becomes a session command with no key, once per park (a second retry of the same park is refused: "the second retry of this park needs your key: mirai unpark <T> --retry"). It grants the same fresh round budget as the keyed `--retry` and is journaled as `session_retried` (no signature, the park, the run). `--accept`, `--drop`, `--replan` and every approval keep the key. After a retry (session or keyed) the run that stays alive (58i-9) picks it up within 30 s. Docs: run.md, inbox.md, the session command list. | A supervised qa-blocked stop prints each criterion's cause and proposal and the options; a session retry works once and is refused the second time with the keyed command; `--accept` from the session is still refused; the alive run goes on after the session retry with no second command. |

| 58i-15 | **Evidence for every criterion.** Each acceptance criterion names its proof on a line under it: `- Evidence: screen | endpoint | test <name> | command <name>` (story@v4, bug@v3). The ticket lint fails a criterion with none. An internal criterion (`test …`) is proven by its named tests: MIRAI runs them before QA and hands Ivy the result; her verdict on it is settled from them, never `unclear-ac` for "no screen shows it". Tess's ticket instructions say it. | Lint refuses a criterion without evidence; a stubbed QA on an internal criterion with a passing named test passes, with a failing one FAILs, never inconclusive. |
| 58i-16 | **Epic preflight before the run.** `mirai run <epic>` and `mirai run --plan <epic>` first check every ticket not built yet, without building: plan QA needs whose command doesn't exist, criteria without evidence, plans that would wait. One list grouped by what you do. A ticket whose QA need is missing waits `needs-setup` (ticket-scope wait; dependants wait, others go on) instead of building and parking at QA. The plan gate stops (always-wait list) on a missing QA command. A QA command that only adds a command in an existing compose service doesn't make the red team stale (the key ignores a level's command, name, purpose, timeout and `qa_command`). | The 19-ticket fixture with two tickets needing a missing QA command: the preflight lists both up front; those two wait `needs-setup`, the others run; adding the command lets them run without a park. Adding a level in an existing service leaves the red-team key unchanged; a service, workdir or compose file changes it. |
| 58i-17 | **Replay of past pilot parks.** test/run/park-replay.test.js: each real pilot park on BKT-51..BKT-61 becomes a stub-agent case at its shape and must now resolve without a park, stop with a kind-3 or kind-4 reason, or stop before the build (58i-16). Past parks not reproduced are listed with why. docs/run.md says how a new pilot park becomes a case. | The replay file passes; its header lists what isn't replayed and why. |

58i-14 added by Jet's A, 2026-12-22, after BKT-61's QA park. 58i-15, 58i-16 (with its red-team key extension) and 58i-17 added by Jet's A, 2026-12-22, after the same park (6 criteria: .1 .2 .7 `unclear-ac` for internal behaviour, .3 .5 .6 `needs-command` for a MySQL migration level the plan had declared).

## Done when

1. 58i-12 fails on main and passes on the branch, in CI.
2. **Rehearsal on the sample app, one sitting.** (a) The 19-ticket BKT-60-shaped epic, Thudos-sized documents, stub agents, through the real store, git, epic branch and land, with the three forced cases (a pause and auto-resume, a park while independent tickets land, an unknown stop). (b) **Real agents on a copied Thudos-sized epic** (Jet, 2026-12-22: "test hardcore"), started with `/mirai run <epic>` in a session, end to end: a real feature on the sample app of comparable size (roles and permissions: data model, migrations, backend-only criteria, screens), 19 tickets with BKT-60's dependency graph and 4 high-risk tickets, documents of Thudos size. It includes BKT-61's real failure shapes: internal criteria proven by tests (58i-15); a ticket whose plan needs a QA command that doesn't exist (the 58i-16 preflight catches it before any build; adding it in an existing service needs no red team); a migration criterion that needs the production database engine; the forced pause and resume, a park with independent tickets landing, an unknown stop, a product question, and a supervised single-ticket stop answered in the session with a session retry (58i-14). **Pass bar:** the epic finishes with no park other than the deliberate product question and the forced cases; every stop shows its reason, rule and next step. The harness is test/probes/rehearsal58i/ (its README); the run itself is done later by the main session with Jet's token.
3. A full red team green on the Mac (58i changes the cage, see Thudos impact); full suite green on the Mac and in CI.

## Cost

- Build: about 2–3 days by an agent.
- Rehearsal: (a) no tokens; (b) the copied epic: about 120–150 real launches (15 normal tickets × about 5: plan, build, review, QA, a fix round on some; 4 high-risk × about 11: six lenses and the check; plus the forced cases and retries), 8–12 hours across a day. Expected share of the week: about 40–60%, an estimate from 58h's per-launch share, not measured. The harness stops after the first 10 launches if their measured share runs above 0.5% each, and says so before going on.
- Release **0.6.0** after your approve.

## Thudos impact

**A full red team is needed (about 80 minutes, your terminal).** 58i changes cage files, which changes the red team's `framework` key: src/launch/strict.js (the `docs/` folder), src/agent/fit.js and src/agent/inputs.js (the index), src/agent/always-wait.js (new rules), src/status/machines.js (new park reasons), src/store/run.js, src/store/global.js and src/store/run-log.js (the paused/waiting states and events). These are all in the computed cage (src/redteam/cage.js); I don't see a way to build 58i without touching them. Then `/mirai run BKT-60` once. The steps come with the release, ready to copy.

## Open questions

None. Q-1 (F239) answered A by Jet (2026-12-22): the set approval makes its tickets `ready-for-dev`; a ticket edited after it needs its own approval again. This is row 58i-13.

## Appendix

### A.1 Choices (mine)

- **Run-wide codes (pause):** `docker-down`, `sleep`, `no-image`, `disk-full`, `stack-down` at a preflight on the integration branch, `api` and `host-transient` after their retries, `login`, `gh-auth`, `power`, every `usage-*` and the weekly limit, `redteam-stale`, `baseline-grew`, `needs-machine-key`. The last three resume on a command (MIRAI can't see their fix). **Ticket codes:** gates, parks, `needs-you`, `review-protected`, `inputs-too-large`, `rebase-conflict`, `stack-down` inside a ticket's step (its own change may have broken the stack), the 58h launch refusals. `max-hours` and Ctrl-C still end the run: they are your limits.
- **The breaker pauses instead of stopping** in a queue run. Two faults in a row still mean "the machine is wrong"; now the run waits for the cause instead of ending.
- **Polling costs nothing but usage.** Docker, battery, `gh auth status` and network are local checks every 2 min. Usage waits for the known reset time; without one, the existing probe (one small launch every 30 min, src/run/pause.js:36).
- **One idle cap, `run.idle_hours` (default 24, 1–72)**, for any span with no step running (a pause or a wait). The 5-hour wait keeps `run.max_wait_minutes`. A weekly limit further away than the cap ends the run `paused-out` with `mirai resume`. Reason: a run that waits for days on a laptop is a surprise; 24 h covers a night and a working day.
- **Unknown stop, second hit:** the second ticket is not parked; it keeps its state, and resume runs its step again. Only the first stays parked (`mirai unpark --retry` stays yours: unpark is an always-human gate). Reason: the second hit says the cause is probably not that ticket.
- **design/22's "three parks with the same reason stop the run" is replaced** by your unknown-stop rule. Known ticket reasons never pause the run: each is that ticket's own.
- **No agent in the control flow.** design/22's advisory diagnosis agent at a park is not built here (58j or later).
- **The `docs/` folder** holds the approved commit's documents only (the docs root, `decisions/`, `.mirai/context/`), not code: code is in the checkout already. It sits beside `input/` in the launch folder, readable and write-denied like `input/` (src/launch/strict.js:448, 456). Research launches keep today's inputs.
- **Product questions at plan time** wait as a plan (the always-wait list gains "an open product question"); at build time a hand-over `blocked_kind: product-question` parks. Both keep dependants waiting, the rest go on. `decisions` and `questions` are at most 20 each per hand-over.
- **The idle run yields.** It holds the run lock while it waits; `mirai run <other>` asks it to step aside (a request it checks every 30 s), and it ends `waiting` with the queue kept, set aside as in 56c (F176). `/mirai run BKT-60` continues it. Reason: one run at a time (D-57) and one run state per store (src/store/run.js) stay true.
- **Sitting notifications:** one per wait, as today; the second plan's says "2 plans wait for your approval".
- **The stub sits at the step, not the launch**: a harness in test/ passes stub steps to `driveQueue` (as test/run/queue.test.js does), and the stubs still run the real input assembly. No CLI flag, no stub path in the launcher (src/agent/run.js is cage).
- **The real slice is a 5-ticket epic**, not 19: S1 high risk, gating all; S2 and S3 high risk, both after S1 (the sitting, as 68 and 70); S4 after S1 (the forced product question); S5 after S3 (lands while S4 is parked). The shape is proven by (a); (b) proves the session, the real gates and the real agents.
- **No new command.** The new `run` flags (`--autonomous`, `--supervised`) go on the session list with `run` (src/mcp/tools/commands.js:68).

### A.2 Clash check (2026-12-22)

- **58h (built):** 58i-6 builds on src/agent/fit.js; only the left-out words change (fit.js:62). 58h-4's stop fields become 58i-1's record.
- **What's built and changes:** src/run/queue.js (`GOES_ON`, `SKIP_CODES` become the scope table; `stopReasonOf` gains `waiting`, `paused-out`); src/run/pause.js (reused for the weekly limit and reserve); src/run/faults.js (the breaker pauses); src/run/autonomy.js and docs/autonomous.md (the licence); src/agent/always-wait.js (`ALWAYS_WAIT_RULES` 1 → 2); src/run/notify-text.js; src/agent/build.js and src/agent/plan.js (hand-over schemas); src/run/exits.js (a scope column). src/tickets/pick.js doesn't change: it already holds `after:` chains and lets a plan without a branch hold nothing (pick.js:26–28, queue-pick.js:91).
- **58a:** F240 and F241 move here. F239 is in 58i (Q-1 = A, row 58i-13). F236's rest, F244–F247, the battery-reading tests and F232 stay in 58a.
- **58j (next autonomy unit):** plan-first batching, parallel lenses, autonomy metrics. 58i's sitting is the reactive form; 58j writes the epic's plans up front. 58i's stop record is 58j's metrics source.
- **P01+P04:** no overlap; the polling uses the operating-system module.

### A.3 Two developers

Runs, pauses, waits and parks are per laptop. An epic run on two laptops still skips the other's ticket (`epic-busy`). Your licence is yours; a colleague's `run <epic>` is autonomous only on their licence. Decisions and questions are in the ticket's MR, so a colleague reviewing the epic sees them. Notifications go to the one who runs.

### What's logged

Checked against design/13 §2 and design/09 §4.
- **Run log:** `run_paused` (code, scope, `resumes`: auto or manual, cause words); `run_resumed` with `by: mirai` and the minutes paused; `queue_waiting` (waits, plans) and `queue_woke` (ticket, by approval or unpark); `unknown_probe` (parked ticket, tried ticket, `same` or `other`); `run_set_aside` (by run id); `run_finished` gains `stop_scope` and `stop_rule`.
- **Park line:** the park reason plus the original code, `scope` and `known`/`unknown`.
- **Decision questions** (design/13 §2): a product question writes the existing `decision-question` event with its `decision_type`; your answer at unpark writes `decision-answer`.
- **Build and plan records:** `decisions` (choice, why, reversible), at most 20.
- **Launch record:** `docs` (file count, bytes).
- **Notifications:** `notified` lines with the events `paused` and `parked`.

### A.4 Build notes (choices made in the build)

- **Scope routing is for queue runs only.** A run fed by the pick source (an epic, `--all`, a resume of one) settles each stop by scope.js. A fixed list of named tickets keeps 52's rule (a ticket's stop ends its part; the breaker ends the run). Why: the spec's fixture and Thudos's runs are queue runs; a named list is a person at the keyboard.
- **Waiting is on from the CLI.** `driveQueue` takes `idleWait` (false by default); `mirai run` passes true. Why: library callers and old tests keep their end-on-nothing-ready shape.
- **Manual pauses end the run.** A manual pause (stale red team, baseline that grew, no machine key, the second unknown hit) writes `run_paused` and ends the run `stopped`, reason `paused-out` (or the older reason, such as `redteam-stale`, where one exists), `stop_code` kept. `mirai resume` goes on as today. Why: a resume needs your signed move in a terminal; a process parked for hours on a manual pause holds the run lock for nothing.
- **Usage caps pause.** A usage cap before a ticket pauses the run and is checked again every 30 minutes; past `run.idle_hours` it ends `paused-out` with `stop_code` usage-reserve (so `mirai resume --over-reserve` still applies).
- **The idle cap counts per span.** `run.idle_hours` (1–72, default 24; project or personal repo) bounds each pause or wait span with no step running, inside `run.max_hours`.
- **Unknown preflight reds pause for you.** A preflight problem that is not a known run-wide cause pauses manual ("mirai doctor, then mirai resume"). Why: a preflight is about the machine, never one ticket.
- **Step-aside is same-repository only.** A run you start asks the waiting run (via a file in the store) and waits up to 45 s for it to end. A run in another repository never sees it. Why: the run lock is per repository.
- **The wake-up mark is the store's seq counter.** The waiting run sleeps 30 s at a time and re-picks only when the store's seq moved past its own writes. Why: every approval, unpark and status write takes a seq; no file watcher needed.
- **The licence is `autonomyOf`.** The three conditions in autonomous.md stay the licence (the personal line `mirai autonomous on` writes is part of it). A run's mode is in its `run_started` line (`preset`); the plan step reads it from the run log. `mirai plan` outside a run is supervised.
- **Field names.** The run log reserves `by` (`script`), so `run_resumed` has `who: mirai`, `queue_woke` has `woke_by`, `run_set_aside` has `set_aside_by`.
- **The set approval writes one approval line per ticket** (with `set: <epic>`) in the same signed write as the epic's, and moves tickets with no status to `ready-for-dev`. The per-ticket content hash is the existing check, so an edited ticket waits for its own approval (routeOf: `ticket-changed` → wait).
- **Kind 4 parks in any queue run.** A plan gate whose always-wait codes include protected-path, dependency or install-scripts parks the ticket `hard-to-undo` in a queue run (supervised or autonomous). Why: those plans need you in either mode; parking keeps the queue moving.
- **Sensitive paths are matched by name.** Folder or file names: auth, login, session(s), permission(s), acl, rbac, role(s), polic(y|ies), migration(s), migrate, secret(s), credential(s), .env. Only Code map rows that change (not `read`).
- **Plan decisions live beside the plan** (`plan-decisions.json` with the plan's hash), so an open question only holds the plan it came with.
- **The blind hunter gets no docs/.** It sees the diff only, on purpose (its lens text says so); every other launch gets docs/.
- **docs/ holds the docs root, the ADR folder and .mirai/context** at the integration commit, from git objects. Caps: 2000 files, 16 MiB, 1 MiB a file; links and `.env*` never. It lives at `input/files/docs/`, inside the read-only input folder the agent already reads (no new `--add-dir`). A left-out file outside docs/ (a sibling plan in the store, a changed file) keeps the fitter's words.
- **The 58h-7 fixture gained six 700 KiB ADRs** so the fitter really leaves files out at twice Thudos size; before, nothing was left out and the check would hold vacuously.
- **Session retry is a new command, `mirai retry <T>`** (and `/mirai retry` in the session), not a flag on unpark. Why: `unpark` is a gate (a key); a separate quick command keeps the gate list unchanged. **"Once per park"** means: no `session_retried` line with the same park reason since the last human-signed status write or restart on the ticket. A second one refuses with the keyed command. Parks that change what a person signed (`deps-review`, `sign-proofs`) always need the key.
- **The decision text comes from the park record** (`src/run/park-decision.js`): its cause per item, Ivy's or Rex's proposal, and the options (session retry, `--accept`, `--drop`, `--replan`) with the recommended one first. It prints at a supervised run's end only (autonomous runs keep the report).
- **Evidence is a sub-line, not a column** (`- Evidence: …` under each AC). Why: the smallest change to the ticket format; the lint reads it with the AC parser it already has. It is required from story@v4 and bug@v3 (template versions bumped), so the pilot's existing tickets still lint.
- **An internal criterion is settled from its tests after Ivy** (`settleInternal`): MIRAI runs the named tests first (`proven_by` in qa.json), Ivy sees the result, and her verdict on that criterion is replaced by the tests' result. Why: Ivy can still look, but "inconclusive: no screen" can no longer park a ticket whose tests prove it.
- **`needs-setup` is a needs-you stop on the build step** in `nextStep`, so scope.js routes it to a ticket wait with no new route. The queue picks such tickets (so the wait is recorded and woken); the wake mark adds the integration branch's tip to the store seq, and `queue_woke.woke_by` gains `setup`.
- **"Declared test data missing" is not checked.** No ticket or plan field declares test data today; the preflight checks QA commands, evidence and plans that would wait. A field is a later unit's choice.
- **The red-team key ignores a level's `command`, `name`, `purpose`, `timeout_minutes` and `qa_command`** (`testingKey` in src/redteam/key.js), and counts each distinct remaining level shape once. Checked first: the container cases pick targets by service and replace the command with the attack script; the QA cases compare level names dynamically; no case reads a command's content. The `bundles` part didn't need a change in the test (adding a level with an existing service leaves both parts the same).
- **Park replay covers six pilot shapes** (F130, BKT-61's two causes, F242/F231, F127, F112); the file's header lists what isn't replayed and why (F63/F171 and F174 have their own tests from 56b–56d; F65/F68/F178 are the app's environment; F160 parks by design).
- **The rehearsal harness (Done when 2b) is a plan and a seed list only**, under test/probes/rehearsal58i/ (README and a ticket-graph file). The full harness reuses 58h's scripts and is finished by the session that runs it. No launches here.

## Q-1 (answered: A, Jet 2026-12-22)

**Should the set approval of an epic make its tickets ready (F239), in 58i?**

- A. Yes, in 58i: approving the epic and its ticket set moves every ticket to `ready-for-dev` (each ticket's content hash is already signed, so a later edit still needs a new approval). A ticket not yet approved otherwise stops an autonomous epic run.
- B. No, keep it in 58a; approve BKT-60's remaining tickets one by one (or by batch in the inbox) before the run.

Recommended: A. design/22 counts it as one of run mode's three changes, and if BKT-60's tickets aren't approved yet, 18 key prompts stand between `/mirai run BKT-60` and the outcome. It is small (src/documents/position.js:100) and changes no gate's signature.
