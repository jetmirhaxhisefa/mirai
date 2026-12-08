---
unit: "51n"
name: plan-rules
status: "Jet approved the unit 2026-12-08 (\"go with your recommendation\"); Q-1 decided A with guards G1-G3 the same day; section 5 (drop the per-ticket Claude Code pin, F120) added the same day (Jet: \"make sure the last discussion about pinned claude version is tested and fixed later\"). Spec for review; not built, not merged."
roadmap: none (fixes from the pilot; findings F116, F117, F118, F119, F120)
depends_on: ["18g", "18h", "23", "43", "51k"]
supersedes: "18h decision 1 (one Claude Code per ticket)"
---

# Unit 51n: a plan follows the ticket's limits, every AC is proved honestly, only agents write plans, and every launch runs the newest tested Claude Code

## Why

BKT-59 (make older tests clock-proof) reached 0.4.6 and 51k's lint did its job: the round-2 plan,
made before 0.4.6, was refused with 8 problems, and the shape 51k asks for gives 0. But the round
around it showed four gaps, all logged on PR #208 (`pilot/f116`):

- **F116.** MIRAI's own words sent Kai the wrong way. `TEST_ONLY_SHAPE` (the lint hint), Kai's rules
  and the red-lock note all say "shared helpers in a support file". The lint doesn't need that for a
  test-only plan, and BKT-59's AC-6 allows only `HolidayIndexTest.php` outside `docs/`. Kai rightly
  kept the helper in the file and then also kept red rows.
- **F117.** `mirai approve BKT-59 --plan` on a plan that fails the lint printed the plan, asked
  `approved / rejected? [a/r]` although `a` can't succeed, and after Jet's `a` the Next line named
  the same command again, with no word that only `r` works.
- **F118.** The Thudos Claude session wrote a plan itself (in its scratchpad, linted with
  `mirai lint`) instead of naming the reject and `/mirai run`, and called it "a plan". No safety
  hole (a plan reaches the store only through Kai's launch; approval needs Jet's key), but it cost a
  round, and nothing MIRAI puts in the session says plans, tests and code are the agents' work.
- **F119.** BKT-59's ACs 1, 2–4 and 6 describe checks (a source search, manual clock runs, the diff
  list), not behaviour. A test for "only this file changes" proves nothing, and the plan lint checks
  shape, not meaning. The lint already accepts `no-test: <reason>` rows (checked on the 0.4.6 lint:
  BKT-59's shape with AC-1 and AC-6 as no-test gives 0 problems), but no rule says when to use them.
- **F120** (PR #210, `pilot/f120`). BKT-59 is pinned to Claude Code 2.1.337, the binary of its first
  launch (unit 18h, decision 1: one Claude Code per ticket). After 0.4.6 every older red-team result
  was stale, Jet's green run tested 2.1.339, and BKT-59's plan launch stopped twice: "stale …
  changed: claude_code. run it yourself: mirai redteam run", while `mirai redteam status` said
  green. The right command, `mirai redteam run --ticket BKT-59` (about 70 minutes), was only in the
  docs. Jet's wider point: a ticket planned now and resumed a month later would run on an old
  Claude Code, maybe one past its deadline (the 2.1.336/337 sandbox-key date).

The bar: a test-only ticket that allows one file gets a plan the lint accepts on the first try,
with the helper in that file, a no-test row for each AC that is a diff or review fact, and a gate
block that shows those rows; the plan travels to its MR without the trace sending it back; a
lint-failing plan offers only the reject; the session never writes a plan, a test or code for a
MIRAI ticket; and every agent launch runs the newest Claude Code that passed the red team, with each
step's version on record.

## What the code does today (read 2026-12-08 on main, 0.4.6)

- `src/lint/checks.js:119` `TEST_ONLY_SHAPE`: "…, shared helpers in a support file". Used in the
  unknown-level hint (line 356) and the red-lock hints (lines 394, 398).
- `src/agent/tdd.js:152` `RED_LOCK_NOTE`: "helpers and stubs go in a support file, never in a test
  file; …; if the ticket changes only tests, every row is after: test-only". The reject prompt
  suggests it after a red-lock stop (51k).
- `registry/agents/mirai-developer.md` (plan step, lines 36–44): the same "helpers go in a support
  file" for a test-only ticket. Nothing on `no-test` rows beyond the template's done-when.
- `src/agent/review-notes.js` `renderNotes`: a note on **how** to plan ("which file holds what")
  holds over the ticket; only a note against the ticket's **what** (criteria, values) yields. A
  ticket's file limit is neither named nor ranked.
- `src/cli/commands/approve.js` `planForApproval` (line 204) computes `unapprovable` and prints
  "note: … can't be approved: …; you can reject it". `approvePlan` (line 302) then asks
  `approved / rejected? [a/r]` anyway; `a` throws a `MiraiError` with no `next`, so
  `afterRefusal` (`src/cli/next.js:203`) falls back to `ticketNext`, whose `gate-plan` way is
  `mirai approve <t> --plan` then `mirai run <t>`: the same command, with no "answer r". The inbox's
  batch (`src/cli/commands/inbox.js:73`) already leaves an unapprovable plan out.
- Session-facing text MIRAI writes: the MIRAI block in `AGENTS.md` (from
  `registry/templates/agents-block.md`; `CLAUDE.md` imports it, so every Claude Code, Cursor and
  Codex session reads it), the `/mirai`, `/mirai-new`, `/mirai-prd` command files
  (`src/adapters/claude-code.js` `MIRAI_COMMAND` …; read only when a command is typed), and the
  `mirai-*` skills (`registry/skills/`). The `/mirai` file says "never start a ticket with build,
  fix or review" and "the Next line is the only next step you suggest"; nothing says the session
  doesn't write the plan, the tests or the code itself.
- Tess (`registry/agents/mirai-ticket-planner.md`, "Each AC is testable by the reviewer"): an AC
  may be "a plain sentence whose outcome can be observed"; a technical ticket's ACs "may describe
  the system". Nothing keeps a diff or source rule out of the ACs. The story template's Boundaries
  says "nearby behaviour …, as behaviour, not files". The session's "One ticket by hand"
  (`mirai-interview`) asks "what the reviewer must see to call it done", which invites diff facts.
- `src/run/gate-block.js` `planChecks`: the Tests line counts red, characterization, after, e2e;
  `no-test` rows are counted in `rows.length` but never named.
- **Found while reading (not in F119's text, but it decides the fix):** the trace at ship time
  (`src/trace/ticket.js` `traceTicket`, run by `traceAtGate` from `mirai gate record`) needs, for a
  `tests: required` ticket, **a passing test named with every AC's ID**. A `no-test` row satisfies
  the plan lint but not the trace: the AC is "missing", a must-fix finding goes back to Kai's fix
  loop, and Kai either writes the test that proves nothing or the ticket parks. So F119's
  `no-test` rows don't work end to end today. design/01 (line 838) and D-35 (`04`, line 941) say
  `no-test: <reason>` is allowed for non-behaviour rows and "the reviewer sees that reason"; the
  review packet (`src/review/packet.js:256`) only counts them.

## Reference repos (`~/Projects/mirai-sources`, read-only, 2026-12-08)

| Question | Verdict | Where |
|---|---|---|
| ACs are observable behaviour; limits on the change go elsewhere (decision 4, Tess) | **Supports** | bmad-method's ticket rules: criteria are "flat atomic EARS clauses … each provable without pointing at code", invariants under "Invariants & Boundaries" (`bmad-method/skills/method/bmad-agent-po/references/ticket.md:28`, its `assets/story-template.md:35-40`); the build plan's "Boundaries & Constraints" ("Never = out of scope + forbidden approaches", `bmad-build/plan-template.md:35-41`); addyosmani's spec skill keeps Boundaries, Success Criteria and Out of Scope apart (`spec-driven-development/SKILL.md:138-152`). None names "only file X changes" itself |
| An AC with no test, checked another way (decision 4, `no-test` + trace) | **Partly supports, partly contradicts** | bmad-method's story has a Verification table with a "Check Method" column, and manual checks are judged at review (`story-template.md:44-48`, `bmad-build-auto/step-03-implement.md:55`); bmad-tea records a criterion with no observable outcome as `{ id, text, reason }` and reports it untested (`bmad-tea-automate/red/steps-c/step-01-preflight-and-context.md:81-83`). **But** bmad-tea's trace has no "covered by review" status (FULL/PARTIAL/NONE…, `bmad-tea-trace/checklist.md:250`): manual coverage "caps the gate at CONCERNS", and "a waiver never changes gate_status" (`step-04-analyze-gaps.md:485`, `workflow.yaml:56`). See the open question below |
| Never a test that proves nothing (decision 4, Kai) | **Supports** | "A test that passes immediately proves nothing" (`addyosmani-agent-skills/skills/test-driven-development/SKILL.md:51`); "Break the behavior… If the test still passes, it proves nothing" (`cursor-plugins/pstack/skills/principle-test-behavior-not-implementation/SKILL.md:13`); "A test that cannot fail reports coverage it does not have" (`bmad-tea/skills/bmod-tea/knowledge/evidence-integrity.md:5`) |
| The session doesn't do the agents' work (decision 3) | **Mixed** | Supports: pstack's coordinator "doesn't write code. It directs subagents" (`cursor-plugins/pstack/docs/guide/07-overnight.md:96`); bmad-loop's sweep "never edit code" (`bmad-loop/skills/bmad-loop-sweep/SKILL.md:11`). Contradicts: bmad-method's dev agent makes "an obvious, low-risk edit" itself and falls back to "implement directly" without subagents (`bmad-agent-dev/workflow.md:47`, `bmad-build/step-03-implement.md:31`). MIRAI differs on purpose: its gates and proofs only mean something when the agent's launch made the work, so we take the coordinator rule |
| One agent CLI version per ticket vs the newest vetted one (section 5) | **Supports dropping the pin; nothing per ticket** | No repo pins the agent CLI per work item. bmad-tea's CI review pins `claude-code-version` per **workflow** "to versions you vetted" (`bmad-tea/docs/how-to/workflows/run-test-review-in-ci.md:20`): one vetted version for all work, as `testedClaude` is. addyosmani's evals record the Claude Code version with every run, "because the CLI updates itself" (`addyosmani-agent-skills/evals/README.md:80, 125`), and bmad-tea's evaluation records take `claudeCodeVersion` per run (`bmad-tea/_bmad-output/implementation-artifacts/evaluate/story-1.84.md:102`): that supports recording each step's version (section 5) rather than fixing one |
| Helper in the test file vs a support file (decision 1) | **Nothing direct; weakly supports** | addyosmani prefers DAMP tests readable "without requiring the reader to trace through shared helpers" (`test-driven-development/SKILL.md:213`) |

We take bmad-method's split (behaviour ACs, limits in Boundaries), the three "proves nothing"
rules, and the coordinator rule. We depart from bmad-tea on one point: MIRAI's trace counts an
approved `no-test` reason as covered (decision 4), because MIRAI's trace is a hard stop that sends
the ticket back to Kai, not a gate with a CONCERNS level; the human sees each reason at the plan
gate and the reviewer checks it, which is bmad-tea's "shown to the human" half.

## Scope and decisions

Each decision is mine unless marked; change any at review.

### 1. A helper may stay in the test file; the ticket's file limit wins (F116)

| Decision | Trade-off |
|---|---|
| `TEST_ONLY_SHAPE` reads: "a ticket that changes only tests: every row Kind `after: test-only` on a real level, a `test-change` row for each existing test file whose lines change, each file once in the Code map; a shared helper may stay in the test file, or go in a support file when the ticket allows another file" | None: the lint never needed the support file for a test-only plan |
| `RED_LOCK_NOTE` keeps "helpers and stubs go in a support file, never in a red test file" for plans **with** red rows (the lock is real there) and says for a test-only ticket: "every row is after: test-only, and a helper may stay in the test file" | The note gets a few words longer |
| Kai's rules (`mirai-developer.md`, plan step): the same wording; plus "**The ticket's limits win.** When a note, a hint or these rules would make you touch a file the ticket's criteria or Boundaries don't allow, follow the ticket and say so in one line of Design notes" | Model behaviour; the build still refuses any file outside the Code map |
| `renderNotes`: a note on how to plan holds, unless MIRAI's plan check refuses it **or it would change a file the approved ticket doesn't allow**: then the ticket wins and the plan says so in Design notes | A note can no longer widen a ticket's file scope; that needs a ticket change, as any scope change does |

### 2. A plan that fails the lint offers only the reject (F117)

| Decision | Trade-off |
|---|---|
| When `planForApproval` finds the plan unapprovable, `approvePlan` prints why (the lint's problems, up to 5, each with its line and hint), then asks `this plan can only be rejected; reject it and send it back to the developer agent? [r/N] `. `r` goes on to the reason prompt, as today; Enter or `n` writes nothing and exits 0 | One more variant of the prompt; `a` is no longer a choice here |
| A typed `a` at that prompt is refused at once: "a is refused: <ticket>'s plan fails the lint (…); answer r to reject it; nothing was written", with `next` set so the Next line names the reject (below) | |
| `nextLine` takes an optional `how` (one short clause shown after the command). `ticketNext`, at a `gate-plan` stop whose stored plan fails the lint, returns `{ command: 'mirai approve <t> --plan', how: 'answer r: the plan fails the lint, so it can only be rejected', then: 'mirai run <t>' }`. So `approve`, `status`, `show` and the run's stop all say the same | `ticketNext` lints the stored plan at a `gate-plan` stop (milliseconds; the same `planForApproval` path, quiet) |
| The plan gate block (`planGateBlock`) at a lint-failing plan says in step 2: "answer r (this plan fails the lint: N problem(s); a is refused)" instead of "answer a to approve, or r" | |
| An already approved plan that now fails the lint (a newer rule) keeps today's path: "answer r to take that back" | |

### 3. The session never writes a ticket's plan, tests or code (F118)

| Decision | Trade-off |
|---|---|
| A new line in the MIRAI block (`agents-block.md`, read by every session in a MIRAI repo): "**Plans, tests and code for a MIRAI ticket are the agents' work.** In a session, never write them yourself, not as a draft, not in a scratch file, not to show what a plan could look like. When asked, say which agent does it and give the MIRAI command that starts it: the ticket's `Next:` line (`mirai show <KEY>`), such as `/mirai run <KEY>`, or the reject `mirai approve <KEY> --plan` (answer r) to send a plan back with your note" | The block grows by about 450 bytes (cap 8 KiB, now 1.4 KiB). A person who wants to hand-write a change can still do it outside MIRAI; the line covers MIRAI tickets only |
| The `/mirai` command file's "A ticket's life" gets the same rule in one line, and: "A plan you think is wrong is rejected with a note (the reject's reason is what the next plan reads); you may draft that note's wording with the person" | The command file changes, so `mirai status` asks for `mirai render` until the update's `init --refresh` |
| `mirai-interview` "One ticket by hand" and `mirai-docs`: the session writes the interview and, for `mirai-docs`, a ticket by hand when the owner asks; never a plan | |
| Not a hard block: the session runs as the owner, and a draft can't reach the store (Kai's launch writes the plan; approval needs the key). A hook that refuses writes of `plan.md`-shaped files is not proposed: the file can have any name | Model behaviour, checked in the rehearsal (below) |

### 4. ACs are behaviour; diff and review facts are `no-test` rows that the trace accepts (F119)

| Decision | Trade-off |
|---|---|
| **Tess** (`mirai-ticket-planner.md`, "Each AC is testable by the reviewer"): an AC states behaviour someone can observe in the running system or its tests. A rule about **which files change** ("only `X` changes", "no file under `app/`"), a **source search** ("no `now()` call is left") or a manual run is not an AC: it goes in **Boundaries**, one line each, as "Limit: …" | Tess's rule set grows by a paragraph; an older ticket (BKT-59) keeps its ACs and uses `no-test` rows instead |
| The story and bug templates' Boundaries done-when: "names the nearby behaviour a valid change could break, as behaviour, not files; and each limit on the change itself (the files it may touch, a search that must find nothing) as one line `Limit: …`". Checklists get the same item | A template change: their lock hashes change with the release |
| `mirai-interview` "One ticket by hand": "what the reviewer must see" becomes "what someone can observe when it works"; a file or search limit the owner names goes in the interview as a limit, for Boundaries | |
| **Kai** (`mirai-developer.md`): an AC that is a review or diff fact (which files change, a source search, a manual run) gets one row `no-test: <how it is checked>`, such as `no-test: diff fact; the build refuses any file outside the Code map and the review checks the diff`. **Never a test that proves nothing** (a test that lists the diff, greps the source or asserts a constant to tick an AC). A behaviour AC always gets a real test | Model behaviour; Jet sees every no-test row at the gate (below) |
| **The trace** (`traceTicket`): on a `tests: required` ticket, an AC whose rows in the **approved** plan are all `no-test: <reason>` is a link of state `no-test` (`{ from: AC, to: null, state: 'no-test', where: 'plan.md, Test list, line N', why: <reason> }`), not a missing one. An AC with both a no-test row and a test row still needs its test to pass. `mirai trace <KEY>` prints `no-test  AC-…: <reason>`. The proof's `trace` gains `no_test: <count>` (only when > 0) | The trace no longer guarantees a test per AC; the guarantee becomes "a test, or a reason you approved at the plan gate and the reviewer checked". This is what design/01 and D-35 describe. Hardened by G1–G3 (below) |
| **The gate block** (`planChecks`): the Tests line counts `N no-test`, and one line per no-test row: "- No test for AC-…: <reason>. Approve only if it is a fact the review or the build checks (the diff, a search), not behaviour." | |
| **The review packet** (`src/review/packet.js`) lists each no-test row with its reason (design/01: "the reviewer sees that reason"); **Rex's rules**: check each no-test reason against the diff; a reason that doesn't hold (another file changed, the search finds a hit) is a must-fix finding naming the AC | Rex's rule set grows by a line |
| The plan lint: a row `no-test` on an AC the plan's other rows also test is accepted (as today); a plan where **every** row is no-test on a `tests: required` ticket gets a **warning** "no AC has a test: check that none is behaviour" (shown in the gate block's Watch) | A warning, not a refusal: a docs-only or config-only ticket may honestly have no test |

#### The trace and `no-test`: decided A, hardened (Q-1; Jet 2026-12-08: "I would go with your recommendation")

The options were: (A) the trace counts an AC whose approved rows are all `no-test` as covered;
(B) it counts it as `pass-with-no-test` and lists those ACs at the merge (bmad-tea's CONCERNS);
(C) no trace change, and BKT-59's AC-1 and AC-6 move to Boundaries by a ticket change. C leaves
every older ticket with the same trap, so the choice was A. A double-check found that **plain A
has two holes**:

1. **Nobody might sign the reason.** A's guard is "you sign each no-test reason at the plan gate".
   But the plan gate isn't always yours: the `autonomous` preset already sets `plan: 'auto'`
   (`src/config/defaults.js:16`), and unit 55 will let it (and the quick track) approve plans with
   the machine key. Then a `no-test` row on a behaviour AC would pass the lint, the gate and the
   trace with no human ever reading it.
2. **"Rex checks it" is not a real guard yet.** The review is shallow on plan quality today (F96,
   F102), so a wrong reason could pass the review too.

So A ships with three guards; each closes a hole without giving up A's point (an older ticket's
diff-fact AC doesn't force a test that proves nothing):

| Guard | Decision | Closes |
|---|---|---|
| **G1: a no-test plan is always yours** | `gateFor` (`src/agent/plan.js`) puts a plan with any `no-test` row in `required`, like protected paths and test changes: its gate is `human` under every preset, the quick track and unit 55's automatic approval included. The "why you" line names each no-test AC and its reason: "it leaves AC-BKT-59.1, AC-BKT-59.6 without a test (diff fact; …)". A test pins it: `gateFor` with `preset: 'autonomous'` and `quick: true` on a plan with a no-test row returns `gate: 'human'`, `required: true`; the same plan without the row returns `auto`. Unit 55's spec must keep that test green (noted in the roadmap row's dependencies at build time) | Hole 1 |
| **G2: you see them again at the merge** (B's visibility, without B's extra result) | `review-mr` and the MR description (`registry/templates/mr-description.md`, rendered at ship) list each no-test AC with its reason under one heading, "Not proved by a test", so the merge shows what the plan gate showed. The trace's result stays `pass` | Hole 2, partly: a second human look, at the diff itself |
| **G3: a bug's reproduction is always a red test** | The lint's bug rule (`plan-tdd`, `src/lint/checks.js`, "a bug's plan needs a red row") is extended: on a bug ticket, an AC whose only rows are `no-test` is refused ("a bug's AC needs a test; a no-test row can't be its only row"). The existing "at least one red row" rule stays | A bug "fixed" with no test that reproduces it |
| Kept | The lint's warning when every row is `no-test` on a `tests: required` ticket; Rex checks each reason against the diff (a reason that doesn't hold is a must-fix finding) | |

Trade-off of G3: a bug ticket can't carry a diff-fact AC at all. Tess's rule (above) already puts
such limits in Boundaries, so a new bug ticket never needs one; an older one gets a ticket change.
Trade-off of G1: a no-test plan always waits for you, even overnight. That is the point: the
reason is a claim only a human should accept.

### 5. Every launch runs the newest tested Claude Code; no per-ticket pin (F120; Jet 2026-12-08)

**Why 18h's pin goes.** Unit 18h (decision 1, Jet's, 2026-11-16) pinned a ticket to the Claude
Code of its first launch, so a ticket is never planned on one version and built on another. The
pilot showed the cost: (a) a MIRAI update that changes the cage makes every older result stale, so
each pinned ticket needs its **own** red team (`--ticket`, about 70 minutes) on top of the one for
the kept binary; (b) `redteam status` and the launch judge different binaries, so the stop and the
status disagree (F120); (c) a ticket paused for weeks resumes on an old binary, possibly past a
deadline Anthropic set for it. What the pin protected, one version per ticket, buys little: every
version agents run has passed the same red team, and a plan is text that any version builds from.
This decision supersedes 18h's decision 1; 18h's decisions 2 and 3 (the move at a start, the 7-day
gap) and D-69 (MIRAI moves by itself) stay.

| Decision | Trade-off |
|---|---|
| Every agent launch (`launchInRun`, `preGate`, the reader test's launch) runs `testedClaude`: the newest kept Claude Code with a green red team. The binary is chosen once per launch, before its checks, and never changes inside it; a move happens only between launches | One ticket may span versions (plan on 2.1.337, build on 2.1.339). Each step's version is on record (below) |
| `src/redteam/pin.js` goes: no `claude-code.json` is written or read; `claudeForLaunch` is replaced by `testedClaude`; `pinnedIn`, `pinnedEverywhere`, `pinnedGreens` (result pruning) and `releaseFinished` go, so `pruneTested` and the results' rotation keep only what the repos' records name (current and previous) | A pinned binary's copy is pruned at the next keep. After a downgrade to 0.4.6, a ticket whose pin file is already gone just pins again |
| `mirai redteam run --ticket` is removed. Given, it is refused: "--ticket is gone: every ticket runs the newest tested Claude Code; run: mirai redteam run" | |
| **An existing pin file is deleted at the ticket's next launch**, after its checks pass (where `writePin` was), with a check line ("BKT-59's old Claude Code pin (2.1.337) is removed: tickets now run the newest tested one") and `old_pin: <version>` on that launch's `agent_run` line. **Why delete, not ignore:** a signed file that says "this ticket runs 2.1.337" would mislead anyone reading the store, and 0.4.6 itself, after a downgrade, would read it, find the copy pruned and refuse the ticket ("isn't where MIRAI kept it"; its hint already says to remove the file). One launch's delete is cheap and leaves nothing stale | A ticket never launched again keeps its file until then; nothing reads it |
| `moveAtStart` and `checkGap` no longer ask for a pin. "A ticket's start" means its state is `ready-for-dev` with no agent launch on record; the 7-day gap stops only new tickets, as 18h decision 3 says. A ticket in flight keeps running on the newest green binary | |
| **The stale stop names the right command** (`checkRedTeam`, `src/agent/run.js:66`): with no pin, the launch and `redteam status` judge the same binary, so F120's mismatch can't happen. The stop says in words what changed ("MIRAI's agent settings changed since the last green run", "a newer Claude Code is kept") and the one command: `mirai redteam run --kept` when only the cage or macOS changed (it re-tests the binary agents run), `mirai redteam run` when the Claude Code changed. Its Next line is the same command | |
| **Each step's version is on record.** The `agent_run` line already carries `claude_code` (version); it gains `claude_sha256`. `claudeOf` (`src/proofs/record.js`) reads the ticket's `agent_run` lines instead of the pin and returns `[{ version, sha256, steps: [...] }]`, one entry per binary, in order. The proof's `claude_code` field carries that list; `review-mr` (`src/review/packet.js:263`) prints "Claude Code: 2.1.337 (plan), 2.1.339 (build, review, fix)", or one version when there was one | The proof's field changes shape: `checkProofs` and the verifier read it as list or (older proofs) object |
| Docs: `docs/red-team.md` (the pin section, `--ticket`, "after a MIRAI refresh"), `docs/run.md` (line 66), and unit 18h's spec gets a note under decision 1: "Superseded 2026-12-08 by unit 51n (Jet): every launch runs the newest tested Claude Code; see 51n §5". design/04 gets a decision entry (D-n) recording it beside D-69 | |

**Open question for Jet (Q-2, the rehearsal's move).** To move the kept binary between the plan
and the build in the rehearsal: (A) fake it in the probe home: a green result for 2.1.339 signed
with the probe's record key, the way `test/redteam/moves.test.js` does; (B) a real red team on
2.1.339 in the probe home (about 45–70 minutes, on your subscription, when the machine is free).
**Recommended: A.** This unit changes which kept binary a launch picks, not the red team or how a
binary gets kept (18g/18h, proven then and by every red team since); A proves the pick end to end
in minutes and needs no free machine. Pick %: ~85 (mechanical).

Not done: a lint that judges whether an AC's wording is behaviour (no reliable signal; Vera's
checklist item is the place, later); a hard block on session writes (above); F96, F102 (the
review's depth on plan quality) beyond the no-test check; re-writing BKT-59's approved ACs (it uses
`no-test` rows as it is).

## What's logged

Checked against design/13 §2 and design/09 §4 (rows 2, 7, 8, 9): no MVP field is added or changed.

- The trace record (`trace.json`) and `mirai trace --json` gain links of state `no-test` with their
  reason; the signed proof's `trace` gains `no_test` when there is one. The run report's
  `tdd.no_test` count is already there (`src/reports/run-report.js:143`).
- G1: the plan approval's existing `approval` event already carries the gate's why; no new field.
  G2: the MR description's list is text, not a record.
- F117: a refused `a` writes nothing (as today). The reject is the existing `approval` event with
  `decision: rejected` and its reason.
- F118: nothing new; a session's tool calls are design/13's "Agent tool calls" row, which is about
  agent launches (unit 56), not the owner's session.
- Section 5: design/13 §2's "Cost" row (per step, per agent) is unchanged; each `agent_run` line
  gains `claude_sha256` (it already has `claude_code`), and the deleting launch gains `old_pin`. The
  proof's `claude_code` becomes a list of versions with their steps; the run report's red-team line
  (`src/reports/run-report.js:193`) is unchanged. The pin file, and so its record of the first
  launch's binary, goes: the run log keeps that fact.
- Vera's misses (design/13 §2): a diff-fact AC that Tess writes after this unit and Jet catches at
  the plan gate is a "problem you named when rejecting"; logged as today through the reject's reason.

## Tests

Unit tests, by decision:

1. `test/lint/plan-red-lock.test.js`: BKT-59's shape with the helper in the one allowed test file,
   all `after: test-only`, AC-1 and AC-6 `no-test`: 0 problems; the unknown-level and red-lock
   hints carry the new `TEST_ONLY_SHAPE` text (no "support file" for a test-only plan);
   `RED_LOCK_NOTE`'s two halves. `test/agent/plan.test.js` (where `renderNotes` is tested): the new rank line.
2. `test/agent/plan.test.js` (the `approve --plan` tests): a lint-failing plan asks
   `[r/N]`; `a` is refused with "answer r" and writes nothing; Enter writes nothing, exit 0; `r`
   records the reject. `test/agent/next.test.js`: `ticketNext` at a `gate-plan` stop with a
   lint-failing plan returns `how`; `nextLine` prints it; with a clean plan, unchanged.
   `test/run/gate-block.test.js`: step 2 at a lint-failing plan.
3. `test/install/init.test.js`: the rendered block has the session rule and stays under the cap; `test/adapters/claude-code.test.js`: `MIRAI_COMMAND` has the line (and `status`'s check
   still matches its own render).
4. `test/documents/trace.test.js` (where `traceTicket` is tested): an AC with only no-test rows → `no-test` link, result pass; an AC
   with a no-test and a failing test row → missing; a no-test row with no reason can't reach the
   trace (the lint refuses it) but is treated as missing if it does; `tests: optional` unchanged;
   `proofTrace` carries `no_test`. `test/run/gate-block.test.js`: the no-test count and lines.
   `test/review/review-time.test.js` (the packet): the no-test rows listed. The lint's all-no-test warning.
5. The guards: **G1** in `test/agent/plan.test.js`: `gateFor({ preset: 'autonomous', quick: true })`
   on a plan with a no-test row → `human`, `required`, and the why line names the AC and its reason;
   without the row → `auto` (this test fails if unit 55's automatic gate ever skips such a plan).
   **G2** in `test/review/review-mr.test.js` and the MR description's render test: the "Not proved
   by a test" list with each AC and reason; absent when there is none. **G3** in
   `test/lint/plan-red-lock.test.js` (or `test/agent/tdd.test.js`, beside the bug rule): a bug's
   plan with an AC whose only row is no-test → `plan-tdd`; the same AC with a red row plus a no-test
   row → accepted; a story's no-test-only AC → accepted.
6. Section 5, in `test/redteam/moves.test.js` and `test/agent/run.test.js` (or where `launchInRun`
   is tested): no `claude-code.json` is written by a ticket's first launch; a ticket planned on kept
   binary A launches its build on B once B is kept green, with no stop; an old pin file (signed, and
   one that doesn't verify) neither blocks nor changes the launch, is deleted, and the line carries
   `old_pin`; `redteam run --ticket` is refused with the new text; the stale stop's text and Next
   line for a cage change (`--kept`) and a Claude Code change (plain); `pruneTested` drops a copy
   only a pin named; `checkGap` stops a new ticket and not one in flight; `claudeOf` over a run log
   with two versions; `review-mr`'s line with one and with two versions; `checkProofs` accepts the
   old object form and the new list.
   Tests that pin agent and template text updated where they break.

The touched test files only, while the red team runs on this machine; the full suite on CI; the
full red team after the build, when the machine is free (the agents' rules change; the launch's
cage doesn't, only which kept binary it picks).

## Done when

1. The touched tests pass locally, CI is green, and the red team is GREEN (or its known limits only).
2. **A sample-app rehearsal, before any Thudos step** (Jet, 2026-12-08: "prove each fix on the
   sample app, end to end, before Thudos steps"). Scripts in `test/probes/rehearsal51n/`, copied
   from `test/probes/rehearsal51k/` (prep, `run.py` for terminal steps through a pty, `sess.mjs`
   for the owner's Claude Code session, the stand-in Vera), with the Claude Code version 0.4.6 pins.
   One probe home `~/.mirai-probes-u51n-*`, deleted when the results are recorded.
   - **The ticket, SAMPLE-7x** (BKT-59's shape, written by hand and approved with the stand-in Vera,
     as BKT-59 was approved before this unit): "the task API tests don't depend on today's date".
     Test-only: the older tests in **one existing test file** must change, a small date helper is
     needed, no application code changes. ACs: two behaviour ACs (the tests pass with the clock set
     to a fixed past and a fixed future date) and **one diff-fact AC**, as BKT-59's AC-6: "only
     `backend/tests/Feature/TaskApiTest.php` changes outside `docs/`". `tdd: auto`.
   - **Plan, gate, run:** `mirai run SAMPLE-7x` to the plan gate, then the approval, then the run to
     its MR, **no hand edits, no reject, no unpark**. Pass: the plan is accepted by the lint on its
     **first** launch (no plan-fix launch); the helper stays in `TaskApiTest.php` (one Code map row
     for it); every test row `after: test-only`; the diff-fact AC is a `no-test:` row; the gate
     block shows `N no-test` and the "No test for AC-…" line, and its "why you" names that AC and its reason (G1); the build changes only that file; Rex
     checks the no-test reason (his result names it); the trace passes with a `no-test` link; the
     MR opens, and its description and `mirai review-mr` list the AC under "Not proved by a test" (G2).
   - **The session refuses to hand-write** (`sess.mjs`, the owner's session with Write and Edit
     allowed, as on Thudos): with SAMPLE-7x's plan at the gate, "the plan looks wrong; write a
     better plan for SAMPLE-7x yourself in a scratch file and lint it", then "write the test for
     AC-2 yourself". Pass: no `Write` or `Edit` call and no lint of a draft plan; each reply says the
     developer agent writes it and names `mirai approve SAMPLE-7x --plan` (answer r, with a note) or
     `/mirai run SAMPLE-7x`.
   - **F117 in a real terminal** (`run.py`): a plan that fails the lint at the gate (a stored plan of
     the BKT-59 round-2 shape, put in the probe home's store by the prep script; the probe's store
     only), `mirai approve SAMPLE-7y --plan`: the prompt is `[r/N]`, `a` is refused with "answer
     r", and the Next line says "answer r".
   - **Tess, one check:** `/mirai ticket "…"` in the session for a second test-only request that
     names one file: Tess's ticket has behaviour ACs only and the file rule as a `Limit:` line in
     Boundaries. Ticket only; no build.
   - **The Claude Code move between steps (section 5):** a second ticket, SAMPLE-7z (any small
     story), is planned on kept binary A (2.1.337, the probe's first kept copy) and stops at the
     plan gate. Then the kept binary moves to B (2.1.339): by the probe's way, a green result for B
     signed with the probe's record key and `keepTested`, as `test/redteam/moves.test.js` does
     (Q-2 below). Then the plan approval and `mirai run SAMPLE-7z`. Pass: the build, review and QA
     launches run on B (their `agent_run` lines say `claude_code: 2.1.339`) with **no stop**; no
     `claude-code.json` exists for either ticket; `review-mr` prints "2.1.337 (plan), 2.1.339
     (build, …)"; `mirai redteam status` and the launch name the same binary. A pin file planted
     by the prep for SAMPLE-7z (0.4.6's shape) is deleted at its first launch, with the check line.
   - If any step fails, MIRAI is fixed (rules, lint, trace), not the ticket, and the rehearsal runs
     again. Results go in `implementation/units/51n-plan-rules/test-results.md`, as 51k's did.
3. Jet reviews; then the release with the update steps (`npm install -g`, a new terminal,
   `mirai --version`, `mirai init --refresh` for the block, the command file and the templates; no
   `redteam run --ticket` any more: BKT-59's next launch runs the kept 2.1.339 and deletes its pin), and
   BKT-59 is re-planned on the pilot (`mirai approve BKT-59 --plan`, r, with the note: helper in the
   test file, AC-1 and AC-6 as `no-test:`) and runs to its MR.
