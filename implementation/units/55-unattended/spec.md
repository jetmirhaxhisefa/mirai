---
unit: "55"
name: unattended
status: "Spec for review; not built, not merged. The command, the queue's targets and stops, automatic plan approval under the autonomous preset with its always-wait list (Q-1 C), notifications (Q-3 C+), autonomy as a personal setting the project allows (Q-4 B), the start refusals, the folded findings and the final no-context rehearsal are Jet's decisions of 2026-12-11 (the unit's brief). Every other choice is mine and marked as such. One product question is open (Q-1 below)."
roadmap: row 55 (design/07; D6; from 18a), with findings F14, F95 (rest), F96, F102, F104 (triage of 2026-12-10, PR #221); unit 52's handed-on queue command (52's Q-1 A); unit 47's `doctor --night` ("unit 55's night runner calls it")
depends_on: ["18a", "28", "29b", "45", "47", "51i", "51n", "51o", "52", "53", "54"]
---

# Unit 55: unattended runs, the autonomous preset

## Why

Today `mirai run` takes one ticket, and every plan waits for Jet's typed approval. With unit 53,
MIRAI lands proven tickets into an epic branch by itself, so an epic can be built end to end
without Jet in the room, but only if someone starts each ticket and approves each plan. 55 puts
a command on 52's queue and lets a developer who opted in have MIRAI approve the plans that need
no human eye:

- `mirai run <EPIC> [<EPIC>|<TICKET> …]` runs exactly what is named; `mirai run --all` runs every
  ready ticket of the project (epics and lone tickets, by priority); `mirai run --plan` shows the
  list and the order and starts nothing. Also `/mirai run …` in the session.
- It stops when nothing is ready, at the usage reserve, or when 52's breaker trips. A ticket that
  needs a person waits and the run moves on.
- Under the autonomous preset (a personal setting the project allows), a plan that hits nothing
  on the always-wait list is approved automatically, recorded under that developer.
- When the run ends or a ticket waits for a person, a desktop notification says so; an optional
  phone push carries the same one line.

The bar (Jet's success lines): a 3-ticket epic runs unattended to a ready epic MR; a plan on the
always-wait list waits while the rest goes on; the run refuses to start on any missing safety
item; two developers, one autonomous and one supervised, work one epic without stepping on each
other; and an agent with no context, playing a new developer, takes several feature requests
through MIRAI from interview to merge on the sample app.

> **Any time, not only at night** (Jet, 2026-12-11). Nothing in 55 reads the clock to decide
> anything. An unattended run behaves the same at 14:00 and at 03:00; 55-40 tests exactly that.
> The one clock rule MIRAI had, `run.stop_by` (a time of day), is replaced by a duration (C6).

## Clash check (2026-12-11; done before writing)

Compared against: unit 52 (merged on `main`, 000fcb8: `src/run/queue.js`, the breaker in
`src/run/faults.js` and `src/loop/guard.js`, `stayAwake`, `src/run/pause.js`, the usage caps in
`src/loop/ledger.js`); unit 53's spec on `main` and its build (`/Users/jetmir.haxhisefa/Projects/mirai-53-build`,
branch `unit/53-build`, 0a9cffb, not merged: `src/epic/branch.js` (`epicFor`, `busyElsewhere`,
`pushStart`), `src/tickets/pick.js` (`IN_FLIGHT`, `runPick`), `src/run/queue.js`,
`src/sign/signer.js`); unit 54's spec on `main` plus its pending fixes
(`/Users/jetmir.haxhisefa/Projects/mirai-54-fix`, branch `unit/54-spec-fixes`, 4cd1d9a, PR #229: C5 machine key = records
only, `mirai ci verify`, 54-24's states, 54-26, 54-51 host errors); roadmap rows 55–58 and
Milestone C (`design/07`); `design/09` §4, P17, P47, P48, PM-40; `design/13` §2; the code paths
cited below.

| # | What clashes | How 55 resolves it | Changes 53 / 54? |
|---|---|---|---|
| C1 | **54 C5: "the machine key counts for records only, never for a decision"** (`verifySigned(…, { decision: true })` refuses a machine key, `src/sign/sign.js:64`). A plan approval is a decision (`verifyPlanApproval`, `src/lint/frozen.js:91-92`), and Q-1 C has MIRAI sign automatic approvals with the laptop's machine key. | The decision stays a person's: **the developer's standing opt-in** (`mirai autonomous on`, typed key, a signed `autonomy_set` journal line, `decision: true`). An automatic approval is a **record** of that decision being applied to one plan: signed by the machine key (`decision: false`), carrying the opt-in line's hash and its human key id. It verifies only when the opt-in verifies with a listed, non-revoked human key, is still the latest and `on`, the project still allows autonomy, and the always-wait rules, re-run on the plan's text, still find nothing (55-14). No code path accepts a machine signature where `decision: true` is asked. | **54, text only** (PR #229 or 54's build): C5's sentence becomes "…never for a decision; an automatic plan approval (55) is a machine-signed record that verifies only with its human opt-in"; 54-30's test list adds "an automatic plan approval: passes with its opt-in by A or B, fails with an opt-in by C or by a revoked key". Plan approvals stay in the store (not committed), so `verifyMr` is unchanged. |
| C2 | **52's `driveQueue` takes a fixed list** (`src/run/queue.js:55`); an epic's next ticket only becomes ready after the one before lands (53-10), so a list made at the start would stall. | 55 adds a ticket source: `driveQueue({ next })` asks for the next ticket after each one ends (55-3). The fixed-list form stays for 52's tests. | No |
| C3 | **53's queue ends the whole run on a refusal**: `epic-busy` (a sibling in flight on another laptop), `epic-blocked` (sync conflict) and `needs-machine-key` are thrown in the per-ticket start (`unit/53-build` `src/run/queue.js`, the `machineKeyMissing` and `prepareCheckout` lines; `src/epic/branch.js:101-113`). Jet: a ticket that can't go on waits, the run moves on. | `epic-busy`, `epic-blocked` and 55's `ticket-busy` (C12) **skip** the ticket and the queue goes on (55-4). The machine key is checked for every epic ticket in the queue **before** the run starts (55-6), so `needs-machine-key` never ends a run halfway. | **53 code, changed in 55** (53's spec unchanged): the queue's catch treats those three codes as skips |
| C4 | **53-10 (Jet: one at a time per epic)**: a ticket waiting at the plan gate is `in-progress`, which `IN_FLIGHT` counts (`unit/53-build` `src/tickets/pick.js:30, 38`), so one always-wait plan holds its whole epic. On another laptop the same ticket holds nothing (it has no branch on the host until its build starts, 53-41). | **Open: Q-1.** Recommended: a ticket that waits at the plan gate and has no branch yet holds nothing, on this laptop as on the others. | **53 code, if Q-1 = B** (in 55): `runPick`'s busy set leaves out a ticket whose plan waits and that has no branch |
| C5 | **What "merge-gate mode known" means.** Row 55 needs it; 54-26 says "`advisory` and `enforced` both pass for 55; `not set up` and `unknown` are yellow". 54-24 (PR #229) adds `waiting for the default branch`, which is Thudos's state until the MVP merge (54 Q-3 B). Read literally, Thudos could never run unattended. | Known = `enforced`, `advisory`, `waiting for the default branch` or `not set up` (each has a defined final gate: `review-mr`'s local `mirai ci verify`, 54-3). Only `unknown` (the host can't be read) refuses the start (55-7). Jet's rule "never require a paid plan" holds: none of the four needs one. | **54, text only**: 54-26's sentence becomes "`unknown` is red for an unattended start (55-7); the other states pass" |
| C6 | **`run.stop_by`** (unit 28, kept by 52-13, 52-15): "a clock time ("06:30") after which a wait stops" (`src/run/pause.js:59`, `src/run/drive.js:469, 665`, `src/config/config-schema.js:452`). It is a time-of-day rule. | Replaced (mine) by **`run.max_hours`**: hours counted from the run's start (default none). Every place that read `stop_by` reads the run's deadline `started_at + max_hours`. A file that still sets `run.stop_by` gets a config error naming the replacement. | No (52 is merged; 55 changes its code) |
| C7 | **The quick track's automatic plan gate** (unit 45; `gateFor`'s `quick ? 'auto'`, `src/agent/plan.js:195`; `src/tickets/quick.js:4`: "nothing signs an `auto` plan approval yet (unit 55's signer)"). Q-1 C: automatic approval **only** under the autonomous preset. | A quick-track plan is approved automatically only when the developer's autonomy is on (55-12); otherwise it waits for you as today. `design/02` "Gates by track" says so in the build PR. | No |
| C8 | **`preset = "autonomous"` is a project setting today** (`src/config/config-schema.js:157`, `src/config/load.js:118`). Q-4 B makes autonomy per developer. | A project file holds `autonomous_allowed = true` (default false), never `preset = "autonomous"` or `gates.plan = "auto"`: both become a config error naming the fix. The effective preset is computed per developer (55-11). | No |
| C9 | **52's queue reads `config0.preset`** for the run's record (`src/run/queue.js:78`); the run report's schema has `preset` (`src/reports/render.js:195`). | The run records the **effective** preset (`autonomous` only when 55-11 says on), so 56's report reads the truth. | No |
| C10 | **54-28: the land waits for `mirai-verify`**, and 54-51 makes a host error "decided locally". In an unattended run nobody answers a `needs-you`. | Unchanged: a land that stops `needs-you` (CI red or pending past `[land] ci_wait_minutes`) is a ticket that waits for a person; the queue goes on (52's `GOES_ON`) and the notification names it (55-24). | No |
| C11 | **Session runs "stop before the proofs"** (`src/mcp/tools/commands.js:58-61`, unit 28's note: the proofs were signed with your key). Since 29b and 53's `loadRecordSigner` (`unit/53-build` `src/sign/signer.js:29-45`) the machine key signs records. | `/mirai run …` uses the machine key for records like the terminal, and an unattended queue started from the session reaches the land (55-30 tests it). The note in `commands.js` is corrected. | No |
| C12 | **Two laptops running `--all`** can pick the same **lone** ticket: 53-41's host check (`busyElsewhere`) covers epic tickets only. | A lone or direct ticket's branch is pushed at its start too (53-41's `pushStart`, extended), and before a build starts MIRAI reads the host: a branch of that ticket this laptop didn't make → skip `ticket-busy` (55-35). A plan made on both laptops before either build starts is the accepted waste (one plan launch). | **53 code, changed in 55**: `pushStart` and the host read also for direct tickets |
| C13 | **53-40: "`[run]` night settings (unit 55) only limit usage".** | 55 has no night setting. The usage caps' `night_max` is a rolling 12-hour window (`src/loop/ledger.js:111`), not a clock window; its name stays (renaming a user's setting costs more than it gives), and `docs/config.md` says "any 12 hours". `mirai doctor --night` gains the alias `--unattended`. | No |
| C14 | **18a / row 55: "park cleanly when the red-team result goes stale mid-night".** 52 ends the run on a stale red team at the next ticket's preflight (a refusal), and 51n launches the newest green Claude Code version. | A stale red team is a machine fact, not the ticket's fault: the ticket stops at the step boundary as a **resumable** stop (not a ticket park, which would need `unpark`), the run ends with reason `redteam-stale`, and the notification says the one command (55-9). | No |
| C15 | **F95: "the same block for every gate (ticket, plan, QA, merge)"**; 51i built the plan and QA blocks (`src/run/gate-block.js`). | 55 adds the ticket-approval and merge blocks with the same parts (55-27, 55-28), and the plan block says why a plan waits under the autonomous preset. | No |
| C16 | **Row 55's exit: "an unattended run of 3 small pilot tickets ends in MRs".** With 53 the tickets land and end in one epic MR. | The exit becomes: "ends in landed tickets and a ready epic MR" (on the sample app first, then on Thudos). The build PR updates row 55 and Milestone C's row. | No |
| C17 | **Row 56** (end-of-run report; 56 clash C4, 2026-12-12) reads the run's lines; **row 57** writes measured budgets and tiers "into the presets"; **row 58** escalates tiers. | 56 gets every run-level line it needs from 55 (55's "What's logged": stop reason, automatic approvals, waits, notifications). 57: presets now carry only the gates (autonomy is personal), so 57's measured defaults go into the framework defaults, the same for both presets; row 57's text is updated in the build PR. 58: no clash. | No |

**Changes 53 and 54 must take:** 54 two sentences (C1, C5), text only, in PR #229 or 54's
build. 53's spec nothing; three small code changes to 53's queue, pick and start are made in 55
(C3, C4 if Q-1 = B, C12), after 53 is merged.

## What is built already (verified 2026-12-11 on `main`, 000fcb8, and `unit/53-build`, 0a9cffb)

These are **not** rebuilt; 55 builds on them.

| Part | Done in | Where (verified) |
|---|---|---|
| A run of several tickets under one run id and one breaker; gates, parks and `needs-you` go on; the rest ends the run; untouched tickets stay as they were | **52** | `src/run/queue.js:31` (`GOES_ON`), `:55` (`driveQueue`), `:168` (`resetBreaker`, "for row 55") |
| Environment faults, the breaker, waits and rechecks; battery and sleep stops; `caffeinate` | **52**, 28 | `src/run/faults.js`, `src/run/drive.js:469` (`faultContext`), `src/platform/power.js`, `src/platform/wake.js` |
| Usage caps before each ticket: `night_max` (rolling 12 h), `week_max`, `reserve` | **20**, 28, 51o | `src/loop/ledger.js:97-127` (`usageCheck`), defaults `src/config/defaults.js:68` |
| `doctor --night`: the night checks, then one smoke launch; go or no-go | **47** | `src/doctor/night.js` (`doctorNight`), `src/doctor/checks.js:64` (`NIGHT_CHECKS`: strict, redteam, merge-gate, usage, key, docker-disk, …) |
| The strict bundle: no MCP server but MIRAI's, no web tool | **14**, 50 | `src/launch/strict.js:132, 241`; doctor's `strict` check `src/doctor/checks.js:275` |
| Who approves a plan: high risk, protected paths, new dependencies, changed tests, a tech-note departure, a no-test row all need you; the preset decides the rest | **21**, 23, 45, 51n, 62b | `src/agent/plan.js:175-198` (`gateFor`) |
| The plan approval verified as your decision | **21**, 29b | `src/agent/plan.js:92` (`planApproval`), `src/lint/frozen.js:91` |
| Presets `supervised` and `autonomous` (plan `auto` in the latter) | **03b** | `src/config/defaults.js:15-18` |
| The machine key and the record signer that prefers it | **29b**, 53 | `src/sign/keys.js`; `unit/53-build` `src/sign/signer.js:29-56` |
| Epic flow, one at a time per epic, the land, the host check for a sibling on another laptop | **53** | `unit/53-build`: `src/tickets/pick.js:30-48`, `src/epic/branch.js:97-170`, `src/run/land.js` |
| The plan and QA gate blocks (F95, part) | **51i**, 51o | `src/run/gate-block.js` |
| The test-first rows (`red`, `after`, `characterization`, `e2e`, no-test) and their counts | **23**, 51n | `src/agent/tdd.js:25, 236` |
| Install-script rules per manifest (`package.json` `scripts`, …): high risk, always parks | **21b** | `src/trust/protected.js:16, 40, 177, 201-215` |
| What Rex read, per review launch | **48** | `src/review/packet.js:61` (`launchDepth`), `:279` |
| Rex's inputs: the whole diff, the changed files' list, the delta, prior findings | **24**, 24b | `src/agent/review.js:340-385` |
| The OS module (macOS only in the MVP) | **30a** | `src/os/index.js` |
| `/mirai run` from the session | **21f**, 28 | `src/mcp/tools/commands.js:61` |

## Reference repos (`~/Projects/mirai-sources`, read-only, 2026-12-11)

| Question | Verdict | Where |
|---|---|---|
| Desktop notifications from an unattended loop | **Supports** 55-22: `osascript` on macOS, `notify-send` on Linux, a WinRT toast through PowerShell on Windows; untrusted text passed through **environment variables**, never interpolated into the script; the toast uses PowerShell's registered AppUserModelID or it is dropped silently | `bmad-loop/src/bmad_loop/gates.py:104-130`; `policy.py:1668-1669` (`[notify] desktop = true`, best effort) |
| A preview of what a run will do | **Supports** `--plan`: `run --dry-run` lists the children in build order and the one built first | `bmad-loop/docs/FEATURES.md:29, 55` |
| Gates that pause an unattended run | **Supports, with a difference**: bmad-loop pauses the whole run at a gate; MIRAI parks that ticket and goes on (F112, 52) | `bmad-loop/docs/FEATURES.md:215` |
| Auto-approving agent plans | No reference auto-approves a plan with a signed record; pstack's owner approves by hand. Nothing to adopt | — |

## Scope and decisions

Each requirement has a number (55-1 …) and a "Done when" with its test. Decisions are mine unless
marked "Jet".

### 1. The command and the queue (Jet)

| # | Requirement | Done when |
|---|---|---|
| 55-1 | **`mirai run <NAME> [<NAME> …]`** (Jet): each name is an epic key or a ticket key. **One ticket** alone runs as today (`driveTicket`). Anything else (an epic, or two or more names) is a **queue run**: exactly the named items, in the order named; an epic's tickets in 53's pick order. A name that is neither → refused before anything starts, as 52 does for tickets (F131) | `test/cli/run.test.js`: one ticket → `driveTicket`; an epic → the queue with its tickets; `E1 T5` → E1's tickets, then T5; a mistyped name → refused, nothing written |
| 55-2 | **`mirai run --all`** (Jet): every ready ticket of the project, epics and lone tickets, in the run's pick order (blocks count, priority, `order`, approval date: `runPick`). Ties go to the epic of the ticket that ended last (mine: an epic reaches its MR sooner). Ready = `ready-for-dev`, plus a ticket whose plan you approved since it waited, plus one you unparked with `--retry`. Never a parked ticket, a ticket waiting at a gate without your answer, or one another laptop holds | `test/run/queue.test.js`: a seeded project with two epics and two lone tickets → the order; a parked one and a gate-waiting one left out; an approved one taken |
| 55-3 | **A queue that re-picks** (C2): `driveQueue({ next })`, where `next(done)` returns the next ticket or null, asked after each ticket ends. For named items it is the first named item with a ready ticket; for `--all` the pick. A ticket is taken at most once per run unless it moved on and is ready again (an epic sibling after a land) | Same file: an epic A, B (B after A): A lands, then B is picked in the same run; a stand-in that re-offers a ticket that already ran and didn't move → not run twice |
| 55-4 | **Skip and go on** (C3, C12): a start refused with `epic-busy`, `epic-blocked` or `ticket-busy` marks the ticket `skipped` (with the words) and the queue asks for the next. Every other refusal still ends the run (52) | Same file: a sibling in flight elsewhere (stand-in host) → that epic's ticket skipped, a lone ticket runs; `checkStart`'s other refusals → the run ends as in 52 |
| 55-5 | **When it stops** (Jet): (1) **nothing ready**: `next` returns null (outcome `finished`, reason `nothing-ready`); (2) **the usage reserve**: the per-ticket usage check (`usageCheck`, unattended) refuses with cap `reserve`, `week_max` or `night_max` (reason `usage-<cap>`); (3) **the breaker** (52; reason `breaker`); (4) the stops 52 already has (Ctrl-C, battery, sleep, a weekly limit, a refusal); (5) `run.max_hours` reached (C6; reason `max-hours`), checked between steps, never inside a launch. No ticket count cap (mine: the reserve is the cap) | Same file: one case per reason; each writes `run_finished` with `stop_reason` |
| 55-6 | **Checked for the whole queue before the start** (mine): every named key exists; every epic ticket the queue may take finds the machine key on this laptop and on the integration branch (53-16), else refused at once naming `mirai key publish` (54-55); the project allows autonomy or not (said, not refused: a supervised queue is allowed, its plans wait) | Same file: no machine key + an epic named → refused before the run lock, nothing started |
| 55-7 | **`mirai run --plan [<NAME> …] [--all]`** (Jet): prints what a run with the same names would do and starts nothing: the tickets in order, each with its flow (epic, lone), its state, its plan gate as far as known ("automatic", "waits for you: high risk", "plan not made yet: automatic unless the always-wait list finds something"), what it waits on (`after`, a sibling, another laptop: one `git ls-remote`, read-only); **tickets you haven't approved yet, named, with "approve them now or the run skips them"** (Jet, 2026-12-11; the same line opens `mirai run` itself, before the first launch); the preflight's items as `doctor --night` sees them **without the smoke launch**; the stop rules with today's numbers ("usage 31% used, reserve 40%: about 6 tickets at the 5% estimate"); autonomy on or off and why. No write to the store or the host, no launch | `test/cli/run-plan.test.js`: the output for a seeded project; the store's bytes and the stand-in host's refs unchanged; no launch |
| 55-8 | **`mirai resume`** of a stopped queue continues the same queue (same names or `--all`) with the breaker reset (`resetBreaker`, 52), re-picking from the start of the list | `test/run/queue.test.js`: a queue stopped by the breaker → `resume` → the breaker at 0, the next ready ticket runs |

### 2. The start refusals, and a red team that goes stale mid-run (Jet; row 55, 18a)

| # | Requirement | Done when |
|---|---|---|
| 55-9 | **The preflight** of a queue run is `doctorNight` (47) once at the start, and 52's per-ticket preflight before each ticket. It refuses the start, with each item's words and its one fix, unless: (1) the **strict bundle** is active: the strict templates match their hashes **and** the resolved launch bundle lists no MCP server but `mirai` and no web or browser tool (a browser MCP in the user's Claude Code config is reported by name; it is never passed to a launch, and doctor says so); (2) the **red team** is green for the current versions; (3) the **merge-gate mode** is known (C5); (4) **Docker is up** (the red-team key matches only with Docker's version and socket, 18a); (5) the other night checks (login, trust root, usage, run lock, hook, key, baseline, disk). The smoke launch runs only when every check passes (47) | `test/run/preflight.test.js` (stand-ins): each item red → refused, the words, no run lock taken, no launch; all green → one smoke launch, then the first ticket |
| 55-10 | **The red team goes stale mid-run** (18a, C14): when a ticket's next launch is refused because no green Claude Code version remains, or MIRAI, macOS or Docker changed the key, the ticket stops at that step boundary (its state, branch and rounds kept; nothing half-written), the run ends with reason `redteam-stale` (or `docker-down` through 52's fault path when Docker went away), and the notification and end words say "the red team is stale (changed: claude_code): mirai redteam run --kept in your terminal, then mirai resume". It is not a ticket park | `test/run/queue.test.js`: the red-team stand-in flips to stale after ticket 1 → ticket 2 stopped before its next launch, resumable, the reason, the line; after a green stand-in, `resume` goes on from that step |

### 3. Autonomy: a personal setting the project allows (Jet, Q-4 B)

| # | Requirement | Done when |
|---|---|---|
| 55-11 | **Autonomy is on** for a developer in a project when all three hold (Jet): (1) the project allows it: `autonomous_allowed = true` in `.mirai/config.toml`, read from the integration branch's commit (the trust root; a protected path; default false); (2) the developer's personal setting is on: `[autonomy] on = true` in `~/.config/mirai/config.toml` (the cage denies that folder, `src/launch/strict.js:430`); (3) the latest `autonomy_set` line in this project's journal is `on` and verifies as a decision with a listed, non-revoked human key on the integration branch. Otherwise it is off and says which of the three is missing. `autonomyOf({ store, env, trust })` is the only place that answers | `test/run/autonomy.test.js`: each of the 8 combinations → on only when all three; a revoked opt-in key → off, "your opt-in was signed by a revoked key: mirai autonomous on again" |
| 55-12 | **`mirai autonomous on`** (your terminal, typed key, as an approval): writes `[autonomy] on = true` in the personal config (keeping the file's other lines) and a signed human `autonomy_set` line (`on: true`, `repo_id`, your key id). Refused when the project doesn't allow it, naming the setting. **`mirai autonomous off`** clears both; it needs no key (it only takes autonomy away) and works from the session. **`mirai autonomous`** prints the state and why. As `/mirai autonomous` in the session: status and `off` run; `on` answers with the terminal command (a gate, D-34) | `test/cli/autonomous.test.js`: on → the file line and the signed line; on in a project that doesn't allow it → refused; off → both cleared, no key asked; the session's `on` → the terminal command, nothing written |
| 55-13 | **The project setting** (C8): `autonomous_allowed` (boolean) is a project key only (refused in personal files). `preset = "autonomous"` in a project file and `gates.plan = "auto"` in any file are config errors: "autonomy is personal: set autonomous_allowed = true in .mirai/config.toml; each developer runs mirai autonomous on". `preset = "supervised"` and `gates.plan = "human"` stay valid (the latter turns automatic approval off for the project like `autonomous_allowed = false`) | `test/config/load.test.js`: each case |
| 55-14 | **The effective preset** is `autonomous` when 55-11 says on, else `supervised`; the run records it (C9), the end words and `mirai status` show it ("autonomous (yours; the project allows it)") | `test/run/queue.test.js`: `run_started.preset`; `test/cli/status.test.js`: the line |

### 4. Automatic plan approval (Jet, Q-1 C)

| # | Requirement | Done when |
|---|---|---|
| 55-15 | **When** (Jet): after a plan passes the lint, `gateFor` (with the effective preset, C7: the quick track's `auto` also needs autonomy on) says `auto`, and nothing on the always-wait list (55-17) holds, MIRAI approves it at once and the ticket goes on to its build in the same run. Otherwise it waits (55-18) | `test/agent/plan.test.js`: autonomy on, a clean plan → approved, no `gate-plan` stop; autonomy off → `gate-plan`; a quick ticket with autonomy off → waits (C7) |
| 55-16 | **The record** (C1): the approval file has today's fields (`kind: 'plan'`, `ticket`, `approval_hash`) plus `by: 'auto'`, `on_behalf_of` (the human key id of the opt-in), `opt_in` (the `autonomy_set` line's `seq` and SHA-256), `rules` (the always-wait rule set's version), signed with **this laptop's machine key** (`decision: false`). A signed `plan_auto_approved` journal line (`by: 'machine'`, 53-15's form) with the same fields. `verifyPlanApproval` accepts it only when: the machine key is listed and not revoked; the opt-in line exists, verifies with a human key as a decision, is still the latest `autonomy_set` and `on`; the project still allows autonomy; and the always-wait rules re-run on the plan's text find nothing. So `mirai autonomous off`, a revoked opt-in key or `autonomous_allowed = false` turns every not-yet-built automatic approval back into a wait (mine: an opt-out means "ask me from now on") | `test/lint/frozen.test.js`: a valid automatic approval passes; with `decision: true` asked anywhere it is refused (C1's guard); opt-in missing, not latest, off, signed by a machine key, by a revoked key → refused, each with its reason; a high-risk plan carrying an automatic approval → refused; a guard test: the only writer of `by: 'auto'` is `autoApprovePlan` and it refuses when `autonomyOf` is off |
| 55-17 | **The always-wait list** (Jet): the plan waits for its developer, whatever the preset, when it is **high risk**; declares **protected paths**; declares **new dependencies**; **changes existing tests**; departs from the technical note; has a no-test row (all from `gateFor` today); plus (55-19) it changes a manifest's install **`scripts`** or another always-stop key (**F14**); plus (55-20) it has **no `red` row** (**F104**); plus (mine) it is a **re-plan after your rejection** (you already asked to see this ticket's plan). The list is one function, `alwaysWait(text, ctx)`, versioned (`rules`), used by the gate, the verifier and `--plan` | `test/agent/plan.test.js`: one plan per item → waits, its reason in `why`; a plan hitting none → auto |
| 55-18 | **A plan that waits** stops that ticket at `gate-plan` ("waits for your plan approval") and the queue moves on (Jet; `GOES_ON`). The gate block (51i) starts with "Under your autonomous preset this plan still waits for you because: <reasons>". The notification names the ticket (55-24) | `test/run/queue.test.js`: an always-wait plan → that ticket at `gate-plan`, the next ticket runs; the block's first line |
| 55-19 | **F14, the install scripts** (Jet): a Code map row whose file is a manifest named by the install-script rules (`protectionRules().scripts`, `src/trust/protected.js:40`) and whose Symbol or Change names an always-stop key (`scripts`, `postinstall`, … per rule), or a `change` row to such a manifest with no Symbol, is on the always-wait list with the hand step: "the build stops for you at this change (21b). Add the scripts yourself on <integration> first, then reject for a re-plan; or approve, and answer the build's stop". The plan lint gives the same as a warning under any preset; the plan template's Code map note says so to Kai | `test/agent/plan.test.js`: `frontend/package.json` row naming `scripts` → waits, the hand step; a `dependencies`-only row → the dependency rule, not this one; `test/lint/plan.test.js`: the warning |
| 55-20 | **F104, nothing seen failing** (Jet): a plan with no `red` row (every test row `after`, `characterization` or `e2e`, or `tdd: after`) waits under every preset. Its gate block and `review-mr` say "nothing in this plan is seen failing first: its tests lock in behaviour that may already exist (F104); check that the ticket isn't already built" and count the rows (`rowCounts`). A project with `tdd: after` therefore gets no automatic approvals: `mirai autonomous on` and `--plan` say so (mine: the risk F104 found is the same whatever the setting). The break-it check stays P45 | `test/agent/plan.test.js`: three `after` rows → waits with the words; one `red` row → auto; `test/cli/review-mr.test.js`: the line for a built ticket whose plan had no red row; `test/cli/autonomous.test.js`: `tdd: after` → the note |
| 55-21 | **Where an automatic approval shows**: `mirai show <T>`, `review-mr <T>` and the ticket's MR body say "plan approved automatically for <label> (standing opt-in of 2026-12-11, key k-…) at <time>"; the epic MR's ticket row (53-29) marks it `auto`. A person reviewing the MR sees that no one read the plan | `test/cli/review-mr.test.js`, `test/ship/epic-mr.test.js`: the line and the mark |

### 5. Notifications (Jet, Q-3 C+)

| # | Requirement | Done when |
|---|---|---|
| 55-22 | **Desktop**, in `src/os` (`notify({ title, body, open }, platform)`; `open` is an optional `file://` link to 56's report page, never part of the shown text. A click opens it through `terminal-notifier -open <link>` (title and body as argv, no shell) when `terminal-notifier` is on PATH; MIRAI never installs it, and `mirai doctor` names it as optional. Without it the click does nothing and the body ends "mirai report --open" (56 clash C1, 2026-12-12)), sent by the orchestrator only, never from a launch. macOS: `osascript -e 'display notification (system attribute "MIRAI_NOTIFY_BODY") with title (system attribute "MIRAI_NOTIFY_TITLE")'` with the text in those two environment variables (bmad-loop's rule: no text inside the script). Ubuntu: `notify-send -- <title> <body>` as argv. Windows through WSL: `powershell.exe -NoProfile -NonInteractive -Command <fixed WinRT toast script>` reading the text from `$env:`, passed through `WSLENV=MIRAI_NOTIFY_TITLE/u:MIRAI_NOTIFY_BODY/u`, with PowerShell's registered AppUserModelID. macOS runs live; Ubuntu and WSL are built and unit-tested here, run live in post-MVP 0b (PM-40 keeps the MVP macOS-only). A notifier that is missing or fails is logged and never stops a run. `[notify] desktop = true` by default (personal config) | `test/os/notify.test.js`: per platform the exact argv and env (with `terminal-notifier` on PATH: its argv with `-open`, the link never in the text; 56 clash C1), a title with quotes, `$(…)`, a newline and AppleScript/PowerShell syntax stays data (it is in the env, not the command); a failing notifier → `notify_failed` line, the run goes on; live on Jet's Mac in R1 |
| 55-23 | **Phone push**, optional, **off by default**: `[notify] phone = "https://ntfy.sh/<topic>"` (any `https` URL that takes a plain-text POST, ntfy's form) in the personal config only (refused in project files: the topic name is its password). Sent by Node's `https` from the orchestrator with a 10 s timeout, the same one line as the desktop's body, nothing else (no headers carrying data, no attachments). `mirai notify test` sends one "MIRAI: test" to each channel | `test/os/notify.test.js` (stand-in server): one POST, the body exactly the line; `http://` refused at config load; a project file with `[notify]` → config error; `test/cli/notify.test.js` |
| 55-24 | **When and what** (Jet): one notification when the run ends (any reason; sent after 56's report is saved, and a report failure never holds it back (56 clash C2, 2026-12-12)) and one when a ticket waits for a person (`gate-plan`, `gate-qa`, `needs-you`, a park; not a skip, which isn't the person's to act on). The text is built from a fixed template with **ticket and epic keys (checked against the key pattern), counts and stop-reason words only**; never code, file paths, branch names, MR titles, agent output or secrets. Examples: "MIRAI: run ended: nothing ready. 3 landed, SAMPLE-94 waits for your plan approval"; "MIRAI: SAMPLE-94 waits for your plan approval (high risk)"; "MIRAI: run stopped: red team stale. mirai redteam run --kept, then mirai resume" | `test/run/notify-text.test.js`: each event's line; a ticket title, a path and an agent message seeded into the inputs → absent from the line; a key that fails the pattern → "a ticket" |

### 6. The gate blocks that were left (F95's rest; Jet)

| # | Requirement | Done when |
|---|---|---|
| 55-25 | **One block for every gate**, with 51i's parts in order: what this is; what to read (a clickable link, F84); what to check (from the files); the rule (approve if …, else …); each terminal command in its own block with the line you should see; what happens next. No model writes any line | `test/run/gate-block.test.js`: the four blocks share the parts, in order |
| 55-26 | (plan, QA: 51i) unchanged but for 55-18's first line and 55-20's line | — |
| 55-27 | **The ticket-approval block** (`mirai tickets` / `approve <initiative> --tickets`): what this is (Tess's tickets for <initiative>, n tickets in m epics); what to read (the tickets folder, the epic files); what to check (each AC testable, the `after` order, the epics' `branches` flow, tickets that look already built, F104's upstream cause); the rule; the commands (`mirai approve <initiative> --tickets`, with the drop/merge/split reasons it asks, 45); what's next ("then: mirai run --plan <EPIC> to see the run") | `test/run/gate-block.test.js`: the block for a seeded initiative |
| 55-28 | **The merge block** (`review-mr` and `merge`, ticket, direct and epic): what this is; what to read (the MR link, `mirai review-mr <X> --diff`); what to check (the proofs at the head, `mirai-verify` (54-27), files Rex didn't read (55-31), automatic plan approvals (55-21), tickets you haven't reviewed (53 Q-2), protected paths changed); the rule; the commands; what's next (the checkout on the integration branch, the epic done) | `test/cli/review-mr.test.js`: the block for a ticket and an epic |

### 7. A review that read the whole change (F96, F102; Jet)

| # | Requirement | Done when |
|---|---|---|
| 55-29 | **Rex gets every changed file** (F102): the review's input folder gains `changed/<path>` with each changed file's content at the head (text files only; a deleted file is named, not copied), and `index.json` lists each with "a file this change touches: read it whole". The budget: the changed files come first after the diff; when they don't fit, the largest are left out by name and the review record says which (`not_given`) | `test/agent/review.test.js`: a 3-file change → three files under `changed/`, listed in the index; an over-budget file → named in `not_given` |
| 55-30 | **The tests of the changed code** (F96): `related-tests.json` and their content under `related/`: (1) test files in the diff (whole, 55-29); (2) existing test files under the project's test paths whose name matches a changed source file's (`Foo` → `FooTest.php`, `foo.test.ts`, `test_foo.py`, `foo_spec.rb`); (3) test files that mention a changed file's module name or a changed route (one `git grep -l` per name over the test paths, at the head). At most 20 files and a quarter of the input budget, (1) first; each entry says why it was picked. Rex's prompt: "read related/: existing tests of the code you review; a change can make an old test wrong (a date window, a limit, a default)" | Same file: an F96-shaped change (a controller with a year rule, its old tests on fixed years in another file) → that test file in `related/` with "mentions HolidayController"; the cap |
| 55-31 | **What wasn't read** (F102): after the review, its changed files are compared with what Rex read (`launchDepth`). An unread changed file gets **one** short follow-up launch (the same model, only those files and the diff's hunks for them: "read these; any blocking finding?"), at most once per review (mine: bounded cost; a second miss is shown, not chased). Still unread → `unread` in the review record; `review-mr`, the merge block and the epic MR's row say "Rex didn't read: <files>". It never blocks a land by itself | `test/agent/review.test.js` (stand-in launches): Rex reads 2 of 3 → one follow-up with that file; it reads it → `unread: []`; it doesn't → `unread: [path]`; `test/cli/review-mr.test.js`: the line |

### 8. Two developers on one project (Jet: the MVP is team-ready)

| # | Requirement | Done when |
|---|---|---|
| 55-32 | **Autonomy is per developer** (Jet): developer A's opt-in never approves B's plans; plans live in each laptop's store, and an automatic approval names A's human key (55-16). B, supervised, sees B's plans wait as today | `test/run/autonomy.test.js`: two stores, A on, B off: A's plan auto, B's waits; A's opt-in line copied into B's journal → refused (another key's line in B's store doesn't make B's autonomy) |
| 55-33 | **One epic, two laptops**: 53-41 holds (one ticket of an epic in flight at a time across laptops); a skipped `epic-busy` ticket is retried by the same run when it asks `next` again after its other tickets (mine: once per ticket that ends, so a run that has other work rechecks; a run with nothing else ends `nothing-ready` and says "SAMPLE-92 waits for the other laptop's SAMPLE-91") | `test/run/queue.test.js`: busy → skipped → the other ticket ends → busy cleared (stand-in host) → taken |
| 55-34 | **The merge stays a person's** (53-30, 54-27): no queue run merges anything into the integration branch; P47 stays post-MVP. A guard test: nothing reachable from `driveQueue` calls the epic merge or `mergeMr` with the integration branch as base | `test/run/queue.test.js`: the guard |
| 55-35 | **A lone ticket is claimed on the host** (C12): its branch is pushed right after its record commit (53-41's `pushStart`, now for direct tickets too; a plain push, never forced); before its build starts, a branch of that ticket on the host that this laptop didn't push → skip `ticket-busy` "SAMPLE-97 is in progress on another machine (<branch>): skipped". `--plan` shows it | `test/run/queue.test.js`: a stand-in host with the other laptop's branch → skipped; this laptop's own pushed start → not busy |
| 55-36 | **Who answers a wait**: a plan waiting on A's laptop is approved on A's laptop (its store); `mirai status` on B says nothing of it (not B's). Roles (who may approve whose plan) stay in 56–58's sections, then P09 | `docs/run.md` says so |

### 9. No time-of-day rule (Jet)

| # | Requirement | Done when |
|---|---|---|
| 55-37 | **`run.stop_by` replaced** (C6): `run.max_hours` (a number, 1–72, project or personal-repo file; default none) ends the run between steps once `now - started_at` passes it; 52's waits (API backoff, unknown reset probing, a 5-hour reset) stop at once when they would end after that deadline, as they did for `stop_by`. A file with `run.stop_by` → config error "run.stop_by (a time of day) is gone: use run.max_hours (hours from the run's start)". `docs/run.md` updated | `test/run/pause.test.js`, `test/run/run.test.js`: 52's `stop_by` cases rewritten with `max_hours`; `test/config/load.test.js`: the error |
| 55-38 | **No clock read decides anything** in `src/run/`, `src/agent/plan.js`, `src/os/notify*`, `src/doctor/night.js`: a grep test finds no `getHours`, `toLocaleTimeString` used in a condition, hour literal compared with a time, or `nextClock` (deleted with `stop_by`). Times shown in words stay | `test/run/no-clock.test.js` |
| 55-39 | (53-40, 54-46) unchanged | — |
| 55-40 | **14:00 and 03:00 behave the same** (Jet): the 3-ticket epic queue of 55-3 run with stand-ins twice, the clock set to 14:00 and to 03:00 local: the same events in the same order, the same automatic approvals, the same notifications' text, the same end | `test/run/any-time.test.js` |

### 10. The session, docs and small items

| # | Requirement | Done when |
|---|---|---|
| 55-41 | **`/mirai run`** takes the same forms (names, `--all`, `--plan`) through the detached worker (21f); `/mirai run --plan` is quick (read-only); `/mirai autonomous` per 55-12; `/mirai notify test`. A queue started from the session signs records with the machine key and lands (C11); `commands.js`'s note corrected | `test/mcp/commands.test.js`: the argv for each form; `test/run/session-queue.test.js` (stand-ins): a session-started queue reaches a land |
| 55-42 | **End words** of a queue run are 56's text view of the run's report (needs you, ready to merge, the rest, one `Next:` line), carrying this run's facts: each ticket's outcome (landed, MR open, waits for you + why, parked + reason, skipped + why, not started), the stop reason and the effective preset. A waiting item shows one line and its command; the command prints its block (55-25) (56 clash C4, 2026-12-12) | `test/run/end-words.test.js` |
| 55-43 | **docs**: `docs/run.md` (queue, `--plan`, stops, `max_hours`, two laptops), `docs/autonomous.md` (new: the three conditions, the always-wait list, how to read an automatic approval, how to turn it off), `docs/notify.md` (new), `docs/config.md` (`autonomous_allowed`, `[autonomy]`, `[notify]`, `run.max_hours`), `docs/review-mr.md` (unread files, automatic approvals), `docs/doctor.md` (`--unattended`); design/01 §6 and §8, design/02 "Gates by track" (C7), D-34's note; roadmap rows 55, 57 and Milestone C (C16, C17) | The docs test that every command has its reference (77) passes with `autonomous` and `notify` |

### Moved out and not done

- **End-of-run report and metrics** (56; 56 clash C4, 2026-12-12), **auto-merge into the integration branch** (P47),
  **lone-ticket stacking** (P48), **Slack** (P17), **live Ubuntu and Windows notifications**
  (0b) (Jet).
- **Parallel tickets on one laptop**: one checkout runs one ticket at a time (D2), as 53 says.
- **The break-it check** for plans with no red row: P45 (triage).
- **Committing plan approvals** for CI or teammates: not in 55 (mine); the MR body says who or
  what approved (55-21).
- No folded finding is dropped.

## Two developers

What a second developer on one project gets from 55, and what still waits:

| | In 55 | Later |
|---|---|---|
| Autonomy | Each developer's own opt-in (`mirai autonomous on`, their key); the project allows it once (`autonomous_allowed`, a protected path, Jet's commit) | Roles (who may approve whose plan): 56–58, P09 |
| One epic, both laptops | 53-41's host check holds one ticket at a time; a busy ticket is skipped and retried, the run goes on (55-4, 55-33) | The final two-developer epic rehearsal: end of the MVP (Jet) |
| A lone ticket both runs want | Claimed on the host at its start; the other laptop skips it (55-35); at worst one plan launch is spent twice | — |
| A plan waiting for a person | Waits on the laptop that made it; only that developer's terminal approves it (55-36) | Shared approvals across laptops: P09 |
| Merges | Each developer merges through `review-mr` with their key (54-30); no queue run merges into the integration branch (55-34) | P47 |
| Notifications | Each developer's own config; nothing about another's run | — |

R4 simulates the second developer with a second probe home, key and machine key, never a second
person.

## What's logged

Checked against design/13 §2 and design/09 §4 (rows 2, 7, 8, 9): no MVP field is added or
removed. A plan waiting under the autonomous preset is a gate stop, not a park, so **park cause**
gains no reason; `ticket decisions`, `decision questions` and `store kind` are untouched; the
**agent tool calls** stay 56's (55's follow-up review launch (55-31) is a launch like any other).

- **Journal, new lines:**
  - `autonomy_set` (`by: 'human'`, signed, a decision): `on`, `repo_id`, `key_id`.
  - `plan_auto_approved` (`by: 'machine'`, signed): `ticket`, `approval_hash`, `on_behalf_of`,
    `opt_in` (`seq`, `sha256`), `rules`.
  - `notified` (script): `event` (`run-ended`, `waits`), `channel` (`desktop`, `phone`), `ok`,
    `ticket` (when one). `notify_failed` (script): `channel`, `why` (≤ 200 chars, no URL).
- **Run log:** `queue_started` (`names` or `all`, `preset` (effective), `autonomy` (`on`/`off` and
  the missing condition)); `queue_pick` (`ticket`, `why`: the pick's words); `queue_skip`
  (`ticket`, `code`); `run_finished` gains `stop_reason` (`nothing-ready`, `usage-<cap>`,
  `breaker`, `max-hours`, `redteam-stale`, `interrupted`, `limit`, `refused`) and the counts
  `auto_approved`, `waits`, `skipped`.
- **Review record:** `changed_given`, `not_given`, `related_tests` (path, why), `unread`.
- **For 56's end-of-run report** (56 clash C4, 2026-12-12)**:** landed, waiting with reasons, parked, skipped, the stop reason,
  automatic approvals per developer and the notifications sent all come from these lines.

## Tests

The "Done when" of each requirement names its test. New: `test/run/queue.test.js` (extended
from 52's), `test/run/preflight.test.js`, `test/run/autonomy.test.js`, `test/run/notify-text.test.js`,
`test/run/no-clock.test.js`, `test/run/any-time.test.js`, `test/run/session-queue.test.js`,
`test/run/end-words.test.js`, `test/os/notify.test.js`, `test/cli/autonomous.test.js`,
`test/cli/run-plan.test.js`, `test/cli/notify.test.js`. Touched: `test/cli/run.test.js`,
`test/agent/plan.test.js`, `test/agent/review.test.js`, `test/lint/frozen.test.js`,
`test/lint/plan.test.js`, `test/config/load.test.js`, `test/run/pause.test.js`,
`test/run/run.test.js`, `test/run/gate-block.test.js`, `test/cli/review-mr.test.js`,
`test/cli/status.test.js`, `test/ship/epic-mr.test.js`, `test/mcp/commands.test.js`,
`test/store/logs.test.js` (the pinned event list). Every new test that needs no Docker, cage or
macOS runs on Ubuntu (F131's lesson); `test/os/notify.test.js` checks each platform's argv on any
system.

## Done when

1. The touched tests pass locally, CI is green, and the full suite passes under `caffeinate -i` on
   Jet's Mac three times in a row.
2. **A full probe red team is GREEN** if the cage hash changes (likely: `src/agent/review.js`'s
   inputs and the journal's new lines). It rides in the one full run the 52–56 update needs (56 clash C15, 2026-12-12)
   anyway (Thudos impact).
3. **Rehearsals on the sample app, before any Thudos step** (Jet, 2026-12-08). Scripts in
   `test/probes/rehearsal55/`, from `test/probes/rehearsal53/` (`prep.mjs`, `seed.mjs`, `run.py`
   for terminal steps through a pty, `sess.mjs` for the session). Probe homes
   `~/.mirai-probes-u55-*` (`-u55b-*` for the second developer), deleted once the results are
   recorded. Stand-in launches unless marked **real**. Each run is started once at whatever hour
   it is; R1 is also run with the clock faked to the other half of the day (55-40).
   - **R1, a 3-ticket epic, unattended.** Autonomy on (probe key, `autonomous_allowed = true`
     committed on the probe's `main`). `mirai run SAMPLE-E1`, then hands off. Pass: three plans
     approved automatically (`plan_auto_approved` lines that verify), built, reviewed, landed;
     the epic MR ready "(3 of 3 tickets)"; `run_finished` with `nothing-ready`; one macOS
     notification (seen on Jet's Mac, the line recorded); `main` unchanged. -93 **real** (Kai, Rex,
     Ivy; Sonnet), so the review's `changed/`, `related/` and `unread` are seen on a real launch.
   - **R2, an always-wait plan waits while the rest goes on.** `mirai run --all` over SAMPLE-E2
     (one high-risk ticket, one plan with only `after` rows (F104), one plan changing
     `package.json` `scripts` (F14)) and two lone tickets. Pass: the three wait at `gate-plan`,
     each block's first line names its reason; the lone tickets run and their MRs open; one
     notification per wait and one at the end; `mirai approve SAMPLE-… --plan` in the pty, then
     `mirai run --all` again builds it.
   - **R3, start refusals.** Each alone, then put back: the red team stale (a probe red-team key
     change); Docker stopped; a browser MCP server added to the probe's Claude Code config; the
     merge gate `unknown` (the stand-in host unreachable); no machine key with an epic named.
     Pass: refused before the run lock with its words and one fix; nothing in the store changed;
     no launch. `mirai run --plan` shows each red item without refusing.
   - **R4, two developers.** Two probe homes and work trees on one shared bare remote: A
     autonomous, B supervised, one epic SAMPLE-E3 (3 tickets) and two lone tickets, both running
     `mirai run --all` at once. Pass: never two tickets of E3 in flight; a busy one skipped and
     taken later; no lone ticket built twice (`ticket-busy` seen); A's plans auto, B's wait on B;
     every land verifies with its own laptop's machine key; no force push, no lost commit.
   - **R5, the red team goes stale mid-run.** After ticket 1 of a 3-ticket queue, the probe's
     Claude Code version key changes. Pass: ticket 2 stopped before its next launch, resumable;
     `redteam-stale`; the notification's line; after a green probe red team, `mirai resume`
     goes on.
   - **R6, the session.** `/mirai run --plan SAMPLE-E4`, then `/mirai run SAMPLE-E4` from a
     Claude Code session, the session closed. Pass: the run goes on in the worker and lands;
     `/mirai autonomous on` answers with the terminal command.
   - **R7, the final rehearsal: a new developer, no context** (Jet's extra, required). An agent
     started with **no context** (no MIRAI docs, no repo history, only "you are a product owner
     of this sample app; write 3 to 4 feature requests that differ in size and kind, as a
     product owner would": expected shapes such as a new page, a change to an endpoint with old
     tests, a data change, a small bug) writes them into
     `implementation/units/55-unattended/rehearsal-requests.md` before anyone reads them. A
     second fresh Claude Code session on `jetmirhaxhisefa/mirai-sample-app` plays the
     developer: it gets only `docs/guide/` and `mirai --help`, takes each request through MIRAI
     as a real developer would (`/mirai` interview → documents → tickets → epics → `mirai run
     --all` unattended with autonomy on → `review-mr` → merge), answering gates in the terminal
     through the pty scripts with the probe key. **Real launches throughout.** Pass: every
     request ends merged into the sample app's `main`, or at a stop whose block names one
     command and whose reason is real (a gate, a park with a cause); no dead end, no manual
     `git` step, no question the developer couldn't answer from what MIRAI showed. Every problem
     found goes into `implementation/units/30-pilot/findings.md` with a status and a target unit
     (findings triage rule); any that make a request fail are fixed in 55 and that request is run
     again. **It must pass before any Thudos manual step.** Usage: real documents and about 8–12
     real tickets; expected roughly 30–50% of a week's usage, so it runs as an unattended batch
     and waits out limits (overnight-batch rule, any hour).
   - If any step fails, MIRAI is fixed, not the test or the transcript, and the step runs again.
     Results go in `implementation/units/55-unattended/test-results.md`.
4. Findings updated: F14, F95, F96, F102, F104 → "fixed in 55"; R7's findings logged.
5. docs: 55-43.
6. Jet reviews. The release that carries 52–56 ships after 56 (56 clash C15, 2026-12-12; Jet, 2026-12-10: no release per
   unit).

## Thudos impact

Thudos is paused until 55 (Jet, 2026-12-10); 55 is where it resumes. Thudos's pilot work is
epic BKT-50 on the integration branch `mirai/pilot`. Read-only facts checked today: the org is on
GitHub Free (54 C14); `mirai/pilot` has no `.github/` folder (54).

**The update (52–56 in one release; 56 clash C15, 2026-12-12), in this order, after R7 and 56's rehearsals passed:**
1. `npm install -g` the release, close and reopen the terminal, `mirai --version`.
2. `mirai init --refresh` on `mirai/pilot` (by MR, 54-13; Jet's typed key).
3. **One full `mirai redteam run --kept`, about 75–80 minutes**, in Jet's terminal; it covers 52–56 (56 clash C15, 2026-12-12).
4. The machine key, if Thudos has none: `mirai key new --machine`, `mirai key publish` (54-55),
   Jet merges the key MR (53 needs it anyway).
5. The ruleset check 53 named (`gh api repos/…/rulesets`, read-only).
6. `mirai ci setup` on `mirai/pilot` (54 Q-3 B; by MR; runs nothing until the MVP merge).
7. `autonomous_allowed = true` in Thudos's `.mirai/config.toml`, committed on `mirai/pilot` by
   Jet (a protected path), then `mirai autonomous on` in Jet's terminal.
8. `mirai doctor --unattended`, then `mirai run --plan BKT-50`, then `mirai run BKT-50`.

**The red team's cost: no extra run.** 55 likely changes the cage hash (Rex's inputs, the
journal's new lines). 52 already makes the update need one full run (step 3); 53's, 54's and 55's
changes ride in it, and so do 56's (56 clash C15, 2026-12-12): the one full run covers 52–56. Only if 55 or 56 shipped alone would it cost a second full
run of the same length; the plan is one release.

**Files `mirai init --refresh` rewrites:** `.mirai/framework/**` (among them `src/run/*`,
`src/agent/plan.js`, `src/agent/review.js`, `src/lint/frozen.js`, `src/config/*`, `src/os/*`,
`src/doctor/*`, `src/review/*`, `src/mcp/tools/commands.js`), `.mirai/mirai.lock`, the docs, the
MIRAI block in `AGENTS.md`, the plan template's Code map note (55-19). Not touched:
`.mirai/config.toml` (Jet adds `autonomous_allowed` himself, step 7), `.mirai/context/**`,
`.mirai/records/**`, the keys, Thudos's code. If Thudos's config says `preset = "autonomous"` or
sets `run.stop_by`, the config error names the one-line fix (55-13, 55-37); a read-only check
before step 2 says which.

**What changes for Jet day to day:** `/mirai run BKT-50` (or `--all`) and walk away; a
notification when it ends or a plan waits, with the reason; plans that are high risk, touch
protected paths, dependencies, tests or install scripts, or have no red row still come to him,
each with its block; `review-mr` says which changed files Rex didn't read and which plans were
approved automatically.

## Open questions

Every mechanical choice above is made and marked "mine". One product question:

**Q-1 (55, unattended runs) — does a ticket waiting for your plan approval hold the rest of its epic?**
Interview: ~90%. Pick: ~65 (product).
- (A) **Yes, as 53-10 is built**: while one ticket of an epic waits at the plan gate, the epic's
  other tickets wait too. The plan you approve was made against the epic as it is. Cost: one
  always-wait plan stops its whole epic for the rest of the run. And it holds only on this
  laptop: another developer's laptop can't see a waiting plan (no branch yet) and starts the
  sibling anyway.
- (B) **No**: a ticket waiting at the plan gate with no branch yet holds nothing, here as on other
  laptops; siblings without an `after` on it go on and land. When you approve it, its build
  starts from the latest epic tip, and the build's inputs name the Code map files that changed
  on the epic since the plan was made, so Kai builds against what is there; a clash is 53's
  moved-base path (one attempt, then a park). `after` still holds.
**Answered by Jet 2026-12-11: B.**
**Recommended: B.** The always-wait list will stop roughly one plan in three on a real epic (high
risk, tests, dependencies), and under (A) each one stalls the epic until you wake. (B) is also
what two laptops already do (53-41), so one laptop and two behave the same. The cost is a plan
made a few lands earlier; 53's rebase, review and QA after a moved base already cover that.
