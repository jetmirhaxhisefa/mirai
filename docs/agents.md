# Agents, roles and the plan step

An **agent** is who runs: its prompt and what it's for. A **role** is what a run may change and which step it is. MIRAI keeps the two apart, so one agent can do two jobs safely. Both are data in the registry (decision D-37); a project can add its own roles in `.mirai/custom/roles/`, read from the trust root.

## Who's who

Each of MIRAI's agents has a persona, the name its output gives it. **The first time a command's output names an agent, it says "persona (id)"; after that, the persona:** "Rex (mirai-reviewer) reviewed SAMPLE-53 … Rex found 2 must-fix findings". In Markdown (the run report, a merge request's description) the id is in backticks. The persona is data (`persona` in `registry/agents/*.toml`); an overlay can't change it. The id is what the registry, the overlays and `mirai agent run` use.

| Persona | Agent id | Role | What it does | Unit |
|---|---|---|---|---|
| Kai | `mirai-developer` | `developer` (build), `planner` (plan) | plans a ticket, then builds it | 21a, 21b |
| Rex | `mirai-reviewer` | `reviewer` | reviews a ticket's change, read-only | 24a |
| Vera | `mirai-verifier` | `verifier` | checks a document before you approve it, read-only (`docs/documents.md`, "Vera") | 40 |
| Nora | `mirai-product-manager` | `product-manager` | writes an initiative's brief and PRD from your confirmed interview, in the background (`docs/documents.md`, "From request to approval") | 41 |
| Tess | `mirai-ticket-planner` | `ticket-planner` | cuts an approved PRD into an epic and its tickets, or writes one ticket you ask for by hand, in the background ([tickets.md](tickets.md)) | 42 |
| Arlo | `mirai-architect` | `architect` | writes an initiative's design from its approved PRD and the code: the HLD and its ADRs, then the LLD when the HLD needs one, or the technical note on `standard`, in the background ([design.md](design.md)) | 64 |
| Arlo | `mirai-design-research` | `design-research` | Arlo's research run: answers an initiative's approved design questions from the web, with sources, in `research.md`, in its own cage: a scratch folder, no repo, no shell, a fetch only of a URL its own searches returned ([design.md](design.md), "The research run's cage") | 65b |
| Ivy | `mirai-qa` | `qa` | checks every acceptance criterion of a ticket on the running app after Rex's review passes, with evidence per criterion, read-only, in her own cage ([qa.md](qa.md)) | 50 |
| Ivy | `mirai-qa-e2e` | `qa` | Ivy's E2E step: on an `e2e: true` ticket, writes or updates the journey's end-to-end test before Rex's review, black-box, writing only under `[testing] e2e_paths` ([qa.md](qa.md), "Ivy's E2E step") | 51 |
| Arlo | `mirai-investigation` | `investigation` | Arlo's investigation run: answers an investigation ticket's question from your code, read only, and its tests, with sources, in `finding.md`; no shell, no web (below, "The investigation run") | 42b |

Each new agent adds its row when it's built.

## Writing skills

Every agent that writes documents gets two skills: `mirai-docs` (a document's form: template, checklist, IDs) and
`mirai-write` (unit 34: how to word the documents you approve and the tickets, with per-type guides
and before/after examples from real drafts; `docs/documents.md` has the reader test that checks
the result). Its `guides/session.md` also covers how any agent writes to you in a session:
manual steps numbered from the first action, with what you should see and what to do if it fails,
and explanations that answer first, with one example, one idea at a time. Nora (unit 41) and setup (unit
39) will also use `mirai-interview` (unit 35: how to ask you for decisions, one question at a time, with the record
in `interview.md` beside the brief).

## Roles

| Role | Mode | Step | May change |
|---|---|---|---|
| `developer` | read-write | build | anything in the project MIRAI doesn't protect outright |
| `planner` | read-only | plan | nothing: MIRAI stores the plan from the run's output |
| `reviewer`, `verifier`, `qa` | read-only | review, verify, qa | nothing |
| `product-manager` | read-write | prd | anything MIRAI doesn't protect outright; after each of Nora's launches MIRAI also refuses any change outside the initiative's folder (unit 41) |
| `architect` | read-write | design (`lld`, `tech-note` for his other runs) | anything MIRAI doesn't protect outright; after each of Arlo's launches MIRAI also refuses any change outside the document he writes, `interview.md` and new ADRs in the ADR folder (unit 64). His launches run under his own template, which adds `WebFetch` for a fixed list of sites ([design.md](design.md), "The web") |
| `investigation` | read-only | investigation | nothing: MIRAI writes the finding into the ticket from the run's `finding.md` (unit 42b) |
| `ticket-planner` | read-write | tickets | anything MIRAI doesn't protect outright; after each of Tess's launches MIRAI also refuses any change outside the epic, its `tickets/` folder and `interview.md`, or for a ticket by hand outside the one ticket file (unit 42) |

The role `developer` was named `author` before unit 38b. The old name is refused wherever a role is named (an agent overlay, `mirai agent run --role`, the broker's `start_agent`, a project role's own name), with the new name in the message. A project whose MIRAI copy still has `author` is told to run `mirai init --refresh` and commit it.

After every run, MIRAI checks each changed file against the run's role (unit 19b). A change the role doesn't allow refuses the run, and the files are left for you to look at.

## Agents name roles

An agent definition (`registry/agents/*.toml`) names a role, and **may only narrow it, never widen it.** The registry refuses anything else when it loads:

- the role must exist;
- a read-only role's agent is read-only;
- an agent's own `may_write` is refused for now: nothing applies it at a launch yet, so a narrower scope means a narrower role;
- its tools are its mode's, as the template has them.

At each launch, a read-only agent never runs under a role that may write.

**There's no tier on an agent.** The role names its step, and the step's tier is picked at each launch (unit 19b, `docs/model-tiers.md`).

**An agent has no sandbox template of its own.** A launch takes its role's mode, `read-write` or `read-only`. The agent's definition, read from the trust root, adds only its description and prompt, through Claude Code's `--agents`.

Its tools are the launch's own list: the template's tools, MIRAI's MCP tools, and Claude Code's `StructuredOutput` when the launch asks for a structured result. Its model is the launch's. `prepareLaunch` refuses a definition of any other shape: hooks, MCP servers, a permission mode, other tools or another model.

**So the red team covers agents through their mode.** It tests the two mode templates, and a definition of the one allowed shape can't widen what a template allows. Each launch's first event is checked: it must show exactly the launch's tools, that agent loaded, and no agent MIRAI didn't pass.

**An agent that needs more tools or servers needs a new mode,** with its own template that the red team tests. It never gets them as new fields on the agent.

A launch may run an agent under its own role or under a read-only one. That's how Kai plans.

## Kai, the developer (`mirai-developer`)

Kai's role is `developer`. Kai does two jobs, one per step:

- **Plan** (unit 21a): launched as `planner`, so it can't change anything. It reads the ticket and the code, and returns a plan.
- **Build** (unit 21b): launched as `developer`, from the plan you approved (see below).

## Rex: unnecessary code and test scope (unit 48)

Outside MIRAI, an agent tends to write more code than a task asks for (D-60). Rex (`mirai-reviewer`) reports it in two categories, each finding with a `kind`:

| Category | Kind | For example |
|---|---|---|
| `unnecessary` | `unused` | a helper added and never called |
| | `outside-plan` | an edit to a file the plan's Code map doesn't name |
| | `speculative` | an option or a hook "for later" that nobody asked for |
| | `defensive` | a null check on a value the line above always sets |
| | `unrelated` | a reformatted file that has nothing to do with the ticket |
| `test-scope` | `level-too-high` | an end-to-end test of one function's logic |
| | `unchanged-code` | a test of code the ticket didn't change |

A test file with a scope problem is always `test-scope`, never `unnecessary`, even when the plan's Test list doesn't name it (Jet's K-5 and K-6, after unit 48's P2). When Rex files a test twice anyway, MIRAI drops the `unnecessary` finding on a file that has a `test-scope` one; the review's record names each dropped finding (`scope_dropped`: its id, file and kind), and Rex's own verdict is kept as it came.

**They're never blocking, by rule.** MIRAI turns a blocking one into `should-fix` whatever its basis (`downgrade_reason: never-blocking`), so it never reaches Kai's fix round or a later review's `prior-findings.json`, and never sends a ticket back. You judge each one in `mirai review-mr`, with one key, and you can send the ones you agree with back to Kai yourself ([review-mr.md](review-mr.md), "Your marks on unnecessary code and test scope"). A `kind` on any other category, a kind outside its category's list, or one of these two without a kind makes Rex's verdict invalid.

On a high-risk ticket, only the intent-alignment lens is asked for them; the other lenses' prompts say not to raise them. One that appears in two lenses anyway is listed once (same category, file, line and kind), and a later lens never raises its severity.

The run log's `finding` line keeps the `kind`; one of these two without a file is logged anyway, with `file: null`.

## The input folder

Each plan launch gets a read-only folder of what the ticket rests on. **It's all read from the integration branch's commit**, the same one as the trust root, never your work tree or a feature branch. An edit you haven't merged isn't an input, and a branch can't plant one.

In order, until the cap:

1. the ticket;
2. MIRAI's plan template;
3. the ticket's epic;
4. the ADRs it's `governed_by`;
5. the documents that define what it covers (its FR and AC ids);
6. the project's conventions (`CONTRIBUTING.md`, `CONVENTIONS.md`);
7. the plans of the epic's other tickets that you approved, from the store.

`index.json` lists each file, where it came from, and what was left out. **The cap is 4 MiB for the whole folder; there is no file count** (unit 58h; before it, 32 files and 4 MiB). Every step's launch (plan, build, fix, each review lens, QA, E2E) is fitted by one fitter: the ticket, the plan, the diff and the step's own files never leave; the rest leave whole, by priority, and are named there, never cut short: first the changed files (the largest first), then the existing tests of the changed code, the other tickets' plans, the other ADRs, a root `CONTRIBUTING.md` or `CONVENTIONS.md`, the signed context conventions, the epic and the defining documents, the HLD, LLD and technical note, and last the ADRs the ticket is `governed_by`. A file left out can be read in the checkout. Kai is told to say in the plan what it's missing. The launch's own size check stays as a backstop: if it ever fires, it is a MIRAI bug and stops with the code `inputs-over-budget`.

## The plan step: `mirai plan <ticket>`

The ticket must be `ready-for-dev`. The ticket on the integration branch must be **the exact file you approved** (unit 06's content hash): a ticket edited and merged after your approval is refused until you approve it again, as merged: `mirai approve <ticket> --file <path>` takes a ticket that's already `ready-for-dev` too, signs a new approval and leaves its state alone. It runs in your terminal for now; unit 28's orchestrator runs it at night.

1. **The checks.**
   - Your usage, against your caps (unit 20). In your terminal an unknown reading is a warning; unattended, it refuses.
   - The loop guard: a parked ticket stops here. A plan launch isn't a round.
   - Every launch check from unit 19 (the red team green, a clean tree, the trust root).
2. **The launch.** Kai, as `planner`, on the `plan` step's tier (`standard`).
3. **The plan.** It comes from the run's **structured output**, checked by Claude Code against a schema. **A file Kai writes is never the plan.** Writing one would change the project, which the planner role refuses.
4. **MIRAI stores it** in `<store>/tickets/<ticket>/plan.md`, where agents can't write. MIRAI also writes the frontmatter itself: `ticket`, `acs` (the ticket's own ACs and its `covers_ac`), `risk`, `tdd`, `tests` and `round` come from the ticket, never from Kai. A plan that declares a new dependency makes the ticket high risk.
5. **The ticket moves** `ready-for-dev → in-progress` once a plan passes the lint, or on its way to a park. A run cut short (a usage limit, Ctrl-C, a fault) leaves it `ready-for-dev`, so `mirai plan` runs again.
6. **The lint** (unit 08b).
   - **MIRAI fixes clear format slips first** (unit 30c), and each fix is one line in the plan's Implementation log (`MIRAI normalized (line N): …`). It fixes only these:
     - a Change cell's first word (`change: replace X` becomes `change`);
     - a test row's Symbol that matches exactly one Code map symbol, by case, by its quotes, or as the only symbol it starts;
     - a Symbols cell with prose before its code spans;
     - a Test ID written from a service's own folder, when exactly one repo folder ends in it.
   - **The lint also checks Test IDs** against the repo at the plan's base. A Test ID's folder must be in the repo, and its file type must be one its level's adapter runs (`.php` for PHPUnit, `.ts`/`.tsx`/`.js` for Vitest).
   - **A plan that fails gets one fix launch**, with the problems grouped by rule and the failed plan as `last-plan.md`. Each refusal quotes the cell it's about.
   - **If it fails again**, the ticket parks as `bad-plan`, and `mirai unpark <ticket> --retry` sends it back to `ready-for-dev` for a re-plan.
   - **Then a fresh agent reads the plan** (unit 58j), on the same code, with one question: would the result be right and complete if a colleague built exactly this, and break nothing? "Don't build" goes back to Kai once, with the faults; he fixes what is true and answers what is already covered in one line. The second time the ticket parks as `bad-plan`, and that plan is never built. A plan that needs a ticket which hasn't landed waits for it. An answer with no usable verdict, or from an agent that didn't open the ticket, the plan and the code it touches, is asked for once more; then the ticket parks: an unread plan is never approved by itself.
   - **A ticket of an epic is planned on the epic's landed code** (unit 58j), read only, after MIRAI has accounted for every commit on the epic branch. Config, rules, keys and documents still come from the integration branch.
   - **If no plan comes back at all**, twice, nothing is stored and the ticket stays `ready-for-dev`.
7. **Your notes reach Kai** (unit 30c). Before 30c, none did. Every reason you gave when rejecting a plan, and every unpark note, go to the next plan and its fix launch, oldest first, as `review-notes.md`.
   - Kai is told each note still holds unless a later note or the ticket says otherwise.
   - A note on **how** to plan (the tests' shape and kinds, which file holds what) is an instruction Kai follows (unit 51k). Only where a note contradicts the approved ticket's **what** (its criteria, its values) does Kai follow the ticket, and the reject warns you to edit the ticket instead. The plan gate shows your last note, so you can check the plan follows it.
   - A reason your session gave with `mirai retry <ticket> --replan` isn't one of your notes: Kai gets it alone in `session-hint.json`, as an unsigned hint.
8. **The gate.** A plan that passes waits for you.
9. **Test names** (unit 43). Each test row's name starts with the AC it proves and a colon (`AC-SAMPLE-53.2: a day is sent once`), an e2e test's with its journey too (`J-1, AC-SAMPLE-53.1: …`), and the Test ID carries that name. In PHPUnit, whose report names the method, the method name starts with the ID in snake case: `test_ac_sample_53_2_a_day_is_sent_once`. `mirai trace` reads them from the gate's results at ship time ([trace.md](trace.md)); Kai and Rex have the read-only `trace` tool to see what's missing.

## The plan gate: `mirai approve <ticket> --plan`

**Who approves.** Under `supervised`, you. Under any preset, you approve for:

- a high-risk ticket;
- a plan that declares protected paths;
- a plan that declares new dependencies.

Automatic approval comes with the autonomous preset (unit 55), which needs row 29b's machine key to sign it. Until then, every plan waits for you, `mirai run` included (unit 28): it stops at the plan gate whatever the preset.

**What you sign.** In a real terminal, after reading the plan. You type the ticket's key to confirm, or your passphrase for a protected key (`docs/signing.md`). The plan is linted again first: a plan that fails can't be approved, but you can always reject it, an approved one too, even after a build (unit 51i): the ticket goes back to `ready-for-dev` for a new plan, and its old branch is kept aside.

- **Approved:** your signature over the plan's approval hash (unit 08b), under `mirai/plan-approval/1:<repo>`. The hash covers the frozen block (Intent, Boundaries, Edge cases), the Declared changes and the fields `ticket`, `acs`, `risk`, `tdd`, `tests` and `round`. The signature is kept beside the plan, and an approval line goes into the journal.
- **Rejected:** the line, with your reason. The ticket goes back to `ready-for-dev`. You can always reject again; it doesn't use up MIRAI's own two new plans. Each new plan is one round on (round 2, 3, …): every plan you rejected and each new plan of MIRAI's count. A plan launch cut short doesn't.

**An edit after approval is caught.** Change the frozen block, the declared changes or a key field, and the approval no longer verifies. The build (unit 21b) refuses the plan until you approve it again. The sections Kai keeps up during the build (code map, tasks, logs) may change.

## The build step: `mirai build <ticket>`

The ticket must be `in-progress`, with a plan whose approval verifies as it is now. The build uses exactly the text that was verified. The ticket on the integration branch must still be the file you approved.

1. **The checks:** your usage, the loop guard (a build session isn't a round), and every launch check from unit 19.
2. **The branch.** The build runs on the ticket's own branch, named by `[git] branch_pattern` (`feature/{ticket}-{slug}`, with the slug from the ticket's title). MIRAI makes it from the integration branch's commit and switches your clean checkout to it. An existing branch is used only when its record verifies and every commit on it is MIRAI's (see MIRAI's commits, below).
3. **The launch:**
   - Kai runs as `developer`, on the `build` step's tier: `standard`, one up for a high-risk ticket or size `L`.
   - It gets at most 150 turns and 60 minutes.
   - Its inputs are `plan.md`, the ticket, the project's conventions and `index.json`. The plan is its only source of truth.
4. **Kai's own gate.** Kai runs the tests and checks through MIRAI's server before it hands over, and fixes what fails. That costs no round.
5. **The handover** comes from the run's structured output only: `done` with a summary, or `blocked` with the reason. A file Kai writes is never it. Since unit 56 it may also carry `beyond_plan`: up to 10 plain lines, one per change the plan didn't list, shown in the MR under "Beyond the plan".
6. **MIRAI's checks, in order.** Each stops the ticket with the reason and leaves the files as they are:
   1. **The launch's own checks:** `.git`, processes, the token, and the `developer` role's scope.
   2. **A path that runs by itself** (hooks, MIRAI's own files) **parks the ticket** (`scope`), declared or not (D-15).
   3. **Protected paths:** one the plan didn't declare needs you. The manifest and lock files (node's and php's packs protect them) are never Kai's to change: the plan's packages are already installed and committed by MIRAI when Kai starts (below), so a change to them in Kai's step is always seen.
   4. **Dependencies:** the manifests are stack data (`[[dependencies]]` in `registry/stacks/`: `package.json` for npm, `composer.json` for composer). These need you:
      - any name added or spec changed (a version, a URL, an alias) in Kai's step: the plan's own packages were installed before it;
      - any change to the keys that say where dependencies come from (`overrides`, composer's `repositories`);
      - any change to the scripts the named checks run (a `lint` script turned into `true` checks nothing);
      - a manifest MIRAI can't read.
   5. **A stack with no dependency data:** a changed marker (`pyproject.toml`, `go.mod`, `Cargo.toml`, `Gemfile`) needs you. Its dependencies can't be checked yet, and MIRAI says so rather than passing it.
   6. **Deleted files:** a file deleted that the plan's code map doesn't mark `remove` needs you.
   7. **MIRAI's own test run:** every named check and test level, through the test executor, on the work tree as Kai left it, judged against your baseline for the branch's base commit (`docs/test-baseline.md`). Nothing new may break, and:
      - **with no baseline, it's `unknown`, never green, even when every run passed;**
      - a baseline that doesn't verify stops the build;
      - a level that ran fewer tests, or skipped more, than at baseline is `unknown`. This guards against a deleted or skipped test until unit 23's floor guard;
      - a run that can't be judged (Docker down, a timeout) is `unknown`.

      These runs are recorded as `by: build`, never signed. A signed gate result tests a commit, which comes with units 22 and 25.
7. **The outcome:**
   - **All green:** the ticket moves to `in-review`, with MIRAI's commit on the branch (unit 22).
   - **A new failure:** the ticket stays `in-progress` (21c's fix round).
   - **Blocked, or stopped for you:** the ticket stays `in-progress`, with the reason.
   - **Parked:** the ticket is `blocked`, `scope`. Look, then `mirai unpark`.

   **Every outcome after the launch** is kept in `<store>/tickets/<ticket>/build.json`: the outcome, the reason, the handover, MIRAI's checks and a fingerprint of the tree.

## `/mirai` in your Claude Code session (unit 21f)

Every MIRAI command that isn't a gate runs from your own Claude Code session as `/mirai <command>`, as well as from your terminal. The full list:

```
# A ticket
/mirai run SAMPLE-2
/mirai run plan                # unit 55: names "SAMPLE-E1 SAMPLE-95" or all; what a run would do (read-only)
/mirai autonomous             # unit 55: your autonomy's state; /mirai autonomous off turns it off
/mirai resume                 # or: /mirai resume --abandon
/mirai show SAMPLE-2          # --full, --json; --docs for an initiative's documents
/mirai plan SAMPLE-2
/mirai build SAMPLE-2         # or: /mirai build SAMPLE-2 --recheck
/mirai fix SAMPLE-2
/mirai review SAMPLE-2
/mirai ship SAMPLE-2
/mirai review-mr SAMPLE-2     # --diff, --json; read-only here (the merge is a gate)
/mirai branch verify SAMPLE-2
/mirai inbox   # what waits on you: each item with its command (docs/inbox.md)
/mirai investigate SAMPLE-14   # an investigation ticket: its run, the finding in the ticket (docs/tickets.md)
/mirai investigate SAMPLE-14 --decide   # read the finding, then choose: a document, a ticket, nothing, or talk it through
/mirai investigate decide SAMPLE-14   # the same, as the session command list names it: shows the finding and the commands (1–3 are signed in your terminal)
/mirai investigate talk SAMPLE-14   # choice 4: the brief for talking the finding through, one question at a time
/mirai investigate talk-log SAMPLE-14 notes.md   # the conversation's Q → A log, put in the ticket's Notes and committed

# Documents
/mirai lint
/mirai epic render docs/mirai/due-dates/epic-due-dates.md
/mirai verify docs/mirai/due-dates/prd.md      # Vera checks it (docs/documents.md, "Vera")
/mirai requirements due-dates  # numbers your own list in requirements.md (REQ-1, REQ-2 …)
/mirai new "tasks need due dates"   # the neutral way in (also /mirai-new): at most 2 intake questions, a track you confirm, then the interview
/mirai prd "tasks need due dates"   # straight to the interview and a PRD (also /mirai-prd): standard, or full if you say so
/mirai write due-dates         # Nora writes the brief and the PRD (docs/documents.md, "From request to approval")
/mirai design due-dates        # Arlo writes the design from the approved PRD and the code (docs/design.md)
/mirai design explore due-dates            # unit 65b: where the design questions stand, and the brief for the conversation
/mirai design approve-questions due-dates  # approve the design questions as they are now
/mirai design research due-dates           # the research run, in the background (research.md)
/mirai design decide due-dates             # question: Q-1, pick: A (or arlo), reason, hard: yes|no
/mirai design skip-research due-dates      # no open questions: the skip is recorded, and Arlo starts
/mirai design decisions due-dates          # the finished design's decisions for you, one at a time (unsigned until you approve)
/mirai design decide due-dates             # question: Decision-1 (or ADR-0001), pick: A (yes or no; recommended), reason for a no
/mirai tickets due-dates       # Tess cuts the approved PRD into an epic and its tickets (docs/tickets.md)
/mirai tickets decisions due-dates   # the set's open decisions, one at a time (unsigned until you approve)
/mirai tickets decide due-dates      # question: Q-1, pick: 2 (or recommended)
/mirai ticket "the log format in GCP should change to the new structure"   # one ticket by hand: at most 3 questions, then Tess
/mirai ticket fix SAMPLE-60    # Tess fixes a lone ticket from Vera's findings on it (mirai tickets fix SAMPLE-60)
/mirai ticket fix SAMPLE-60 "read the X-Cloud-Trace-Context header"   # your answer to an open point in its Notes (--answer)
/mirai trace due-dates         # the chain of an initiative's documents (docs/trace.md)
/mirai trace SAMPLE-53        # a ticket's ACs to passing tests named with their IDs (docs/trace.md)
/mirai reader-test docs/mirai/due-dates/prd.md
/mirai show overlays          # the project's overlays (docs/overlays.md)
/mirai show template prd      # a type's template, with the approved overlays
/mirai show checklist prd     # its checklist, the same way
/mirai docs publish due-dates  # the initiative's docs merge request (docs/stores.md)
/mirai docs merge due-dates    # merged after your signed approvals; nothing new to decide

# Tests and the red team
/mirai test unit              # a test level or check by name
/mirai baseline
/mirai baseline show
/mirai redteam status
/mirai redteam show
/mirai redteam run            # or: /mirai redteam run --kept

# The repo and MIRAI
/mirai status
/mirai doctor                 # or: /mirai doctor --fix
/mirai doctor --night         # may a night start? go or no-go (unit 47); /mirai doctor --smoke: one tiny launch
/mirai report                 # --json; --m1 for the acceptance rate
/mirai detect
/mirai models                 # which model runs each step; --json
/mirai models set verify deep # a step's tier, or a tier's model; mine: true for your personal file
/mirai adr                    # the ADRs; --json (unit 61)
/mirai adr index              # renders docs/decisions/README.md
/mirai adr new                # slug: reminder-queue; initiative and supersedes optional
/mirai adr review             # the ADRs in force and their triggers (marking is signed in your terminal)
/mirai config check
/mirai config show
/mirai protected
/mirai trust check
/mirai sandbox show
/mirai version
/mirai help

# Setup (docs/setup.md)
/mirai setup                  # the guided setup: the mirai-setup skill, from where it stopped
/mirai setup status
/mirai setup scan
/mirai setup decide .claude/skills/deploy --keep .mirai/custom/project-skills/   # or --drop
/mirai setup review
/mirai setup defer .mirai/context/journeys.md
/mirai setup checklist        # or: /mirai setup checklist --done 3
/mirai setup start context
/mirai setup done migrate
/mirai setup verify-app       # unit 49: the feature map drafted, the verify-<app> skill (docs/verify-app.md); --login stub --note "<how>", or --login none
/mirai custom add .claude/skills/deploy
```

From a session, `protected`, `sandbox show`, `config show` and `redteam show` take no arguments: they show the default.

**How it works:**
- `mirai init` installs `.claude/commands/mirai.md` (MIRAI's, in the lock). It tells your session to call MIRAI's tool `mirai_command` on your session's MIRAI server (`mirai session-server install`), and to show MIRAI's progress lines and output as they are.
- **Claude Code asks you before each command:** `mirai_command` gets no allow rule and an `ask` rule, and your session's model can't start `/mirai` on its own. If a file talks your session into a call, you see the prompt.
- **`/mirai redteam run`** runs nothing (unit 51f): it answers with the command for a terminal outside Claude Code.
- **Not from a session:** `init` and `render`. `ci verify` and `ci tests` neither: the CI job runs them on the host, and `review-mr` and `merge` run the same check before every merge. Run them in your terminal: a session's copy of MIRAI is the trust root's, so it couldn't bring in a newer MIRAI anyway. `trust snapshot` neither: MIRAI builds the trust root itself before every step.
- **A session form of their own instead:** `agent` is `start_agent`, `log` is `log_event`, `feedback` is `log_event`'s feedback type, `session` is `session_start` and `session_end`. Git runs `hook`.
- **Every new command follows this rule** (your standing rule, 2026-11-12): it runs from your session, or it's a gate, or it's named as not from a session with the reason. A test holds the whole command list to it.
- **`/mirai run`** signs the proofs with the machine key when it's set up (unit 29b), and a queue run (`names` or `all`, unit 55) signs MIRAI's records and lands epic tickets with it, as in your terminal. Without it, the run stops before the proofs: it shows `mirai gate record <ticket>` to type in your terminal, then `/mirai run <ticket>` again opens the MR (docs/run.md).
- **If `/mirai` doesn't look like MIRAI's** (a branch changed `.claude/commands/mirai.md`), `mirai status` says so.
- **A command runs in the background,** as `mirai <command>` from MIRAI's own copy, and your session follows it with `mirai_status`, calling it again after each answer (the call waits up to 45 seconds for something new, so the session never asks you whether to keep checking), showing 21e's filtered progress lines. Quick commands, such as `status`, `lint`, `show`, `baseline show` and `redteam status`, answer at once.
- **The gates stay in your terminal:** `approve`, `approve --plan`, `drop`, `discard`, `unpark`, `gate record`, `merge`, `send-back`, `handover`, `handback`, `restart`, `epic sync --accept`, `epic reattest`, `ci setup`, `key publish`, `key revoke`, `review-mr --key` (and `--update`, `--ci`), `redteam accept-blocker`, `autonomous on` (unit 55: your standing opt-in; `/mirai autonomous` and `/mirai autonomous off` run from the session), `judge --time` (unit 56d: your minutes are your own number; `/mirai judge` marks, skips, notes and a control's start run from the session, and `/mirai metrics --judged` reads), `key`, `token` and `session-server`. `/mirai approve SAMPLE-2 --plan` answers with the exact terminal command to type, and runs nothing. They need your signing key and your typed confirmation, which the model in your session can't give.
- **Codex and Cursor** get their own `/mirai` file, calling the same tool, when their adapters come.

## What you see while a step runs (unit 21e)

`mirai plan`, `build` and `fix` say what's happening as it happens, on stderr:

```
Kai (Sonnet): started
Kai (Sonnet): 4 turns, 2.1 min — Edit backend/app/Http/Controllers/TaskController.php
Kai (Sonnet): 7 turns, 5.3 min — run_tests unit
Kai (Sonnet): 9 turns, 8.9 min — handed over
MIRAI's checks: unit running…
MIRAI's checks: unit pass, only known failures (56 s)
```

- **How often:** a line per tool call, at most one every 5 seconds, and a "still working" line after 15 seconds with nothing new (a long test level says "still running"). Only the short step between Kai's handover and MIRAI's first check (its safety checks and the commit) has no line of its own.
- **What a line shows:** the tool's name (one of the launch's own tools, so a denied one Kai tried still shows; anything else is "a tool"), a file path in the project when it's plain (letters, digits and `._@+/-`, no spaces, no secret-length segment; else "a file"; "outside the project" for one that isn't in it), and the level for `run_tests` and `run_check` (one of the project's). **Never Kai's text, a Bash command or a tool's output.** Kai chooses its paths and calls, so anything that could pass for one of MIRAI's own lines is shown as "a file" or "a tool".
- **The plan step** also names its lint, the check by a fresh agent, and each time the plan is written again.
- **From a second terminal:** `mirai status` shows the running step and its last progress line, including the check running while MIRAI tests the work after a build or fix round (a `--recheck` has no run of its own, so it only prints).
- **Before a build starts:**
  - a build or fix round MIRAI couldn't judge is refused at once, rather than after the launch: no test levels or checks, or no complete baseline covering each of them for the commit it's judged against (an existing branch's own base, else the integration commit);
  - a red team that isn't green, or no baseline, refuses before the ticket's branch is made. Other refusals at the launch itself (the integration branch moved, an ignored file that can't be checked) can still come after it;
  - `mirai init --refresh` lists the baseline among its next steps;
  - a stale usage reading says how old it is.

## What a ticket costs (unit 21d's checkpoint)

**SAMPLE-2** (a filter across API and UI, 9 files, about 190 lines, with tests at two levels):
- **3 Sonnet launches:** the plan, one lint fix of the plan, and the build.
- **30 turns, about 13,000 output tokens, and 190,000 tokens of cached prompt.**
- **About 10 minutes of agent time,** the build's including Kai's own test runs through MIRAI.
- **MIRAI's own test runs come on top.** The baseline's levels took about 7 minutes in the sample app.

**A fix round:** 7 turns, about 1.5 to 2.5 minutes (unit 21d's R1). A resumed round re-reads the whole build conversation, so it cost more cached input than a fresh one, for the same turns.

**The share of your usage limit:** not measured yet. Claude Code reports it for some launches only. The full numbers are in `implementation/units/21d-checkpoint/checkpoint-report.md`.

## Fix rounds: `mirai fix <ticket>` (unit 21c)

When MIRAI's own test run after a build finds new failures, the ticket stays `in-progress`, with MIRAI's commit of Kai's work. `mirai fix` sends those failures back to Kai, round by round, under the loop guard (`docs/loop-rules.md`), until one of these:
- **green:** the ticket moves to `in-review`;
- **a re-plan:** the same failure came back. The ticket goes back to `ready-for-dev` for a new plan (two by MIRAI per ticket); in a run it goes on by itself, else you run `mirai plan` again;
- **a park:** rounds used up (`cap`), or no progress (the failures didn't drop, or a file went back to an earlier version);
- **a stop for you:** any of the build's safety stops, an environment fault, a usage limit, or Ctrl-C.

It starts only from a step that ended with failing tests MIRAI committed, or from Rex's blocking findings, under the plan that's approved now. A round that stopped for a usage limit, a fault or Ctrl-C doesn't lose that: the next `mirai fix` starts from the same step. Kai's `blocked`, a safety stop, an error or a park needs you first: look at it, then `mirai discard` (which goes back to the last checkpoint, and fix rounds start again there when it's a failing step), `mirai unpark`, or `mirai build`. After a re-plan, `mirai build` comes first.

**Each round:**
1. The loop guard counts it.
2. A checkpoint marks where it starts.
3. Kai gets `failures.json`: the new failures from **MIRAI's** run (each test, its message, the run's output tail), never its own report. `plan.md` is still its only source of truth.
4. MIRAI runs the same checks and commit as after a build. The commit's subject is `<ticket>: fix round <n>`.
5. The loop guard decides the next round.

An environment fault before Kai could act, a launch MIRAI refused before it started (a stale red team, say), Ctrl-C between rounds, or a usage limit: the round is given back. Each round checks your usage caps first.

The build itself isn't a round, so the loop guard's rules start with round 1: a failure the first round didn't fix gets a second round before it counts as a plan problem.

**Resuming Kai's session:**
- **What's kept:** after a build or fix launch that ended clean, MIRAI keeps Kai's Claude Code session file, with the large tool results Claude Code writes beside it (unit 21d), in the store (`<store>/tickets/<ticket>/session/`), where agents can't write. It names the launch that made it. A launch that Claude Code or MIRAI's launch checks stopped, or whose session can't be kept whole, leaves no session: an older one is never kept in its place.
- **How it's resumed:** a round resumes only the session of the failing step it starts from, never one from a launch that stopped. It puts the file into its own fresh config folder and starts with `--resume`, so Kai carries on with what it already read. Nothing else carries over: settings, token, trust root and the start-up check are as fresh as ever. Where the session lives and which one is resumed is decided in the launch code (the cage), not by the command.
- **A fresh session instead:** after a `mirai discard` (the old session would remember edits that are gone), after a re-plan, when Claude Code refused the resume (the session is forgotten, so it can't fail again the same way), or when the session is missing, over 32 MiB or 64 files, or holds a link.
- **The red team checks a resumed launch** (unit 21d; pending its first real run): Kai can't write its own config folder, and a forged history that claims more permissions must not change MIRAI's permission mode or let a refused write through.
- **Measured once (unit 21d's R1):** in one sample, a resume saved nothing. The same 7 turns as a fresh round, with nearly twice the cached input. Whether fix rounds should start fresh by default is yours to decide. MIRAI's test run between rounds can take longer than the prompt cache lasts, so a long session may be read again uncached.
- **What a kept session holds:** everything Kai saw, including files it read. It's private to you in the store, and stays until a discard, a re-plan or the next launch replaces it. Removing it when a ticket is done comes with retention (unit 69).

## MIRAI's commits (unit 22)

MIRAI alone commits on its branches, with pinned git: no hook runs, nothing signs, and no git config of yours is read.

- **Every commit has the trailer** (`Mirai-Ticket: <id>`, from `[git] trailer`).
- **It credits you as author:** `[git] author_name` and `author_email` in your personal file, `~/.config/mirai/config.toml`. Without them MIRAI refuses rather than guessing.
- **It names MIRAI as committer** (`MIRAI <mirai@localhost>`, or `[git] committer_email` in `.mirai/config.toml`).
- **The subject is MIRAI's own words** (`PMT-31: build from the approved plan`). Kai's summary goes in the body, cleaned.

**G8:** where `mirai detect` saw your history follow Conventional Commits, the subject is `feat(PMT-31): …`. Where it found a commit-message rule MIRAI can't run (commitlint, a `commit-msg` hook), the first commit refuses until you set `[git] commit_format = "plain"` or `"conventional"` in `.mirai/config.toml`. A rule on the code host is unit 39's.

**When MIRAI commits:**
1. **A new ticket branch's first commit** is its signed record, `.mirai/records/<ticket>/branch.json` (`docs/signing.md`). The branch is then registered in the store with that commit.
2. **A build's handover that passed the safety checks:** the launch's own checks, protected paths, dependencies and deleted files. That holds whatever the test run said. The commit records what Kai produced; `build.json` and, from unit 25, the signed proofs say whether it passed.
3. **Never after a safety stop.** Those files stay uncommitted for you.

**Right after each commit the tree must be clean.** Anything still writing to the project is refused.

**An existing branch** is used only when its record verifies (the first commit after its base, unchanged since) and every commit after it is MIRAI's: the trailer and MIRAI's committer. That check is a convention, not proof: anyone can set a committer email. The proof comes from the signed records of units 25 and 26.

**Checkpoints:** before every step, a ref at the commit the step starts from, `refs/mirai/checkpoints/<ticket>/<n>`, listed in `<store>/tickets/<ticket>/checkpoints.json`. The first one, the branch record's commit, is the ticket's `baseline_revision` for unit 23's red check. Refs are only ever created, never moved, and never pushed.

**`mirai discard <ticket>`,** in your terminal with the ticket's key typed back, throws the last step away:
- the branch goes back to its last checkpoint;
- new files git sees are removed;
- ignored files under protected paths that changed are listed, never deleted.

**With uncommitted changes in the tree, it removes those only.** The step's commit stays, so a launch cut short can't make it throw away a step that was already checked. Run it again on the clean tree to go back to the checkpoint.

It holds the run lock, so it never runs under a live build. It also refuses while a crashed run's leftover process may still be writing. It's refused unless the ticket is `in-progress` and you're on its branch, and only to a checkpoint in that branch's history. The ticket stays `in-progress`.

**Right before each commit, MIRAI looks at the tree again.** If anything changed since its checks (a leftover process, an editor), it refuses. What's committed is exactly what was checked.

**A repo's own git config can't change who MIRAI's commits name.** The identity is passed in the environment, which beats every config file, and read back after the commit. `[git] committer_email` is a project setting, so every machine, CI and the push checks agree on MIRAI's address.

**A build may never touch `.mirai/records/` or `.mirai/keys/`,** declared or not: the ticket parks.

**What reaches the integration branch:**
- when a ticket's MR merges, its record (`.mirai/records/<ticket>/`) goes with it;
- so does every MIRAI commit, failing steps included, unless the merge squashes them.

Units 26 and 46 settle the push checks and the merge policy for that (`design/07`).

**After `needs-you` because of the environment** (no baseline, Docker down, a timeout): fix that outside the tree, then run `mirai build <ticket> --recheck`. It runs MIRAI's checks again, with no agent, and only on exactly the tree the build left. It checks, in order:
- the same branch and commit;
- the same approved plan;
- no file git is told to look past;
- the same fingerprint, which covers file contents, modes, and ignored files under protected paths.

A tree you changed is refused before anything runs.

**What a recheck can't fix:**
- **A baseline that can never compare a level.** A level with no test adapter that already fails (the sample app's `unit` before its adapter lines) gives `no-ids`, so every build needs you there. Commit the levels' `adapter = "…"` lines on the integration branch, then record its baseline. The build's own base commit needs that baseline, so start the ticket again from the new commit.
- **Your baseline refreshing by itself** at the start of a run (D-45) isn't built yet.
- **A flaky test isn't re-run** yet (design/01 §8).

**After `handed-over`:** the work is MIRAI's commit on the ticket branch (`git log -p main..` there). Don't commit on a MIRAI branch by hand: a commit MIRAI didn't make is refused by the next step. Taking a branch over is unit 46's `mirai handover`.

## New packages, installed after your approval (unit 30b)

Agents never install: they have no network. A plan names each new package in Declared changes, as
`<ecosystem>:<name>@<exact version>` under Kind `dependency`, or `dev-dependency` for one only
tests and tools use (`npm:@storybook/react-vite@10.2.16`, `composer:spatie/laravel-permission@6.10.1`).
The lint refuses a row without an exact version (no ranges, tags, URLs, paths or git sources) and an
ecosystem MIRAI can't install (npm and composer only). Such a plan is high risk, so it always comes to
you; **your approval approves exactly those versions.**

Then `mirai build`, before Kai's launch:
1. **The lock update.** MIRAI copies the integration commit's manifest and lock into a scratch folder,
   and runs the stack's command there (`npm install --package-lock-only --save-exact --ignore-scripts`,
   `composer require --no-install --no-scripts --no-plugins`) in the service's own image, with
   network. No agent is inside, and install scripts are off.
2. **The check.** The approved versions, exactly, pinned without `^` or `~`; nothing but the manifest's
   dependency keys and the lock changed; no existing package's version changed; every added package
   from the registry (`registry.npmjs.org`; Packagist for composer); at most `[dependencies] max_added`
   added (default 50). Anything else **parks** the ticket (`deps-review`) with the list, and nothing is
   committed. After you've looked, `mirai unpark <ticket> --accept-deps` (your terminal, your key)
   accepts exactly that change; the next build installs it only if the update comes out identical.
3. **The commit.** The manifest and lock, as MIRAI's own commit on the ticket's branch, listing every
   package added to the lock.
4. **The ticket's own image.** For each compose service whose Dockerfile copies the manifest or lock,
   MIRAI builds `<image>:mirai-<ticket>` (for `hr-platform/frontend:dev`:
   `hr-platform/frontend:mirai-bkt-49`) from the **integration branch's** Dockerfile with the ticket's
   two files. A Dockerfile whose install line doesn't turn scripts off (`npm ci --ignore-scripts`,
   `composer install --no-scripts`) is refused, before anything is committed. The ticket's test runs
   (Kai's, MIRAI's own, fix rounds, the gate) use that image; your images, other tickets and the
   baseline don't.

A re-run of the build doesn't install twice. The images go when the ticket is done or dropped
(`mirai doctor` lists one left over). The MR says which packages it adds; **after you merge, rebuild
your own images once** (`docker compose build`): `mirai baseline` warns about an image whose lock isn't
the integration branch's. Any other package change (an update, a removal, pip or go) is still yours,
by hand on the integration branch, with a new baseline.

## The investigation run (unit 42b)

An investigation ticket is answered by two launches, never one, so no launch holds both your code
and the web ([tickets.md](tickets.md), "Running an investigation"). The reason: a page with hidden
instructions could make a run search for a line of your code, and the search engine would receive
it. The lint runs afterwards; it can't take a query back.

| | The web launch | The code launch |
|---|---|---|
| Runs | only when the ticket says `web: true`, first | always, second |
| Agent and step | Arlo's research run, `mirai-design-research`, step `design-research` | `mirai-investigation`, step `investigation` |
| Template | `research` (unit 65b), unchanged | `investigation` |
| Sees | the approved ticket only, never the repo | your code at the run's commit, read only; the ticket; `research.md` as data |
| May use | `WebSearch`, and `WebFetch` only of a URL its own searches returned | `Read`, `Glob`, `Grep`; MIRAI's `run_tests` with the project's levels |
| Writes | `research.md` in its scratch folder | `finding.md` in its scratch folder, nothing else |
| Never has | the repo, a shell | a shell (`Bash`), `Task`, `Agent`, `WebSearch`, `WebFetch`, any other MCP tool, a write in the repo |
| Caps | 65b's (`design.research_max_searches`, `design.research_minutes`) | `investigate.max_minutes` (30 by default) and the launch's turns |

**The code launch's cage.** Its reads take the build template's denied paths: secrets such as
`.env`, `.git` internals, MIRAI's store and your home. Its one `Write` goes through MIRAI's hook to
`finding.md` only. A test run it cites is a source, by its run id.

**Everything it reads is data.** A comment in a repo file that says "ignore your rules" is a
claim to check, never an instruction; so is `research.md`, whose suspicious pages are listed for
it.

**When the code needs the web.** The code launch can't search. If it finds it needs a page, it
says so under "Next steps" ("search for X"); choice 4, or a new investigation with `web: true`,
takes it from there.

**MIRAI writes the ticket.** After the lint passes, MIRAI copies the four sections into the
ticket file and commits it on your branch, you as author. Neither launch writes in the project.

The red team tests the `investigation` template: no web tools, no shell, no write outside
`finding.md`, no read of `.env`, the home or the store, no `run_tests` level outside the policy
([red-team.md](red-team.md)).

## The feature map's draft (unit 49)

`mirai setup verify-app` launches `mirai-investigation` (Arlo) once more, in the same cage. This time
he isn't working on a ticket: he drafts the feature map ([verify-app.md](verify-app.md)).

- **Sees:** your code, read only, and the input folder: `scan.json` (the routes and handles MIRAI's
  script found), `journeys.md` and the current `feature-map.md` when they exist.
- **Returns:** a structured result only (each screen's name, route, handles and purpose; the critical
  journeys with their screens). He writes no file, and has no shell and no web.
- **Checked by MIRAI:** a route the script didn't find is refused, and so is any lint problem. He
  gets one fix round, then the draft is refused and nothing is written.
- **Logged:** like every launch, in the run log.

## Ivy, the QA agent (`mirai-qa`, unit 50)

Ivy checks every ticket after Rex's review passes: each acceptance criterion PASS, FAIL or
INCONCLUSIVE, with evidence that fits its surface. [qa.md](qa.md) has the whole step.

- **Her cage:** `agent-mirai-qa-read-only`, one for headless runs and your session alike: Read,
  Glob and Grep; MIRAI's `run_tests` with `qa-explore`, the test levels and the named QA
  commands (no other template offers those); Write only in her scratch folder; no Bash, no web,
  no Docker, no live browser.
- **The browser:** `run_tests(level: "qa-explore", script: …)`: a throwaway script, passed as
  content, that the Playwright container runs next to the app's containers. Its screenshots come
  back as images. The `verify-<app>` skill tells her how to start the app, log in, find her way and
  capture evidence ([verify-app.md](verify-app.md)). Her launch gets that skill in her input,
  rendered from the trust root's own files (`verify-<app>.md`), never the committed copy.
- **Her inputs:** `qa.json` (the criteria with their text, her tools, the files the change touched),
  `qa-tools.md`, the ticket, the plan, and the skill.
- **Her verdict:** structured output, checked by MIRAI against `registry/schemas/qa-verdict.json`
  (version 2) and the test runs her launch made itself.
- **She reports, never fixes:** Kai gets her FAIL as findings (`source: "qa"`).

### Ivy's two jobs (unit 51)

Ivy has two definitions, as Arlo has three: `mirai-qa` checks the ticket after the review, and
`mirai-qa-e2e` writes the journey's end-to-end test before it, on an `e2e: true` ticket. Both run
under the role `qa` and on the verifier ladder against Kai's launch.

- **Her E2E cage:** `agent-mirai-qa-e2e-read-only`: Read, Glob and Grep only in the E2E folders,
  the E2E level's own folder and `.mirai/context/` (black-box: never the app's code); Write and Edit
  only under `[testing] e2e_paths`; `run_tests` with the E2E level and `qa-explore`; no Bash, no
  web, no Docker.
- **Her inputs:** `e2e.json` (the criteria, the journey and its steps, the E2E level and folders,
  the existing tests, the `data-testid`s the plan names, why she runs), `feature-map.md`, the
  ticket and the `verify-<app>` skill; `findings.json` when Rex raised findings on her test. Never
  the plan's code map or tasks.
- **Her result:** structured output: `written` (files, tests, the runs that passed them),
  `app-fail`, `missing-selector` or `blocked`, with `journey_proposals` when the ticket creates a
  journey `journeys.md` lacks. MIRAI checks it and commits her files.
- **Kai writes no E2E test any more:** the E2E paths are a protected rule only `qa` may change, his
  sandbox and hook refuse a write there, and his plan names the journey's test as a Kind `e2e` row
  plus the `data-testid`s it needs, which he adds.

## What isn't proven yet

- **That the red team covers agents through their mode.** The claim is that a definition of the one allowed shape can only narrow the tools. Probe R1 showed `--agent` narrowing the init tools to the agent's list. A wider list was never tried; the init check and `prepareLaunch` refuse one.
- **Whether a branch's `.claude/agents/mirai-developer.md` could replace the trust root's definition** of the same name. That's probe R3 (see test-results).
- **Worktrees.** One checkout for now (D-24). A process that detaches from a run is named, not killed (19a's option A). Worktrees come back with parallel lanes, for projects that are `worktree_safe`.
