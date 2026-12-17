---
status: decided
date: 2026-12-15
decided: 2026-12-17
---

# 21: External review of MIRAI (two independent reviewers)

Two independent senior reviews of MIRAI's implementation, direction and roadmap, measured against the
reference repos in `/Users/jetmir.haxhisefa/Projects/mirai-sources/` (bmad-method, bmad-loop,
bmad-tea, cursor-plugins/pstack, addyosmani-agent-skills). Read-only reviews: no code or plan was
changed. Each section is written by one model and only that model edits it.

**For the main MIRAI session on resume:** read both sections. Then go through the findings with Jet
one at a time (interview rules: unit header, one question, your recommendation, confidence %),
before building any new unit. Nothing here is decided until Jet says so.

**Decided 2026-12-17:** Jet's decisions are in "Jet's decisions (2026-12-17)" at the end, and are
written into `07` (version 7), `09` §5 (P50–P56), `04` D-38 and unit 57's spec.

## Section A: Claude Opus 5.5 (claude-opus-5-5)

Written 2026-12-15 from `main` at `52e60cc7`, the unit 57 spec on `origin/unit/57-calibration`, and
the reference copies in `mirai-sources/` (bmad-method v7.2.0 `c978bf8`, bmad-tea v4.10.3
`c54253c`, bmad-loop `f580868`, pstack `a19705b`, addyosmani-agent-skills). Paths without a prefix
are in this repo; `mirai-sources/...` paths are in `/Users/jetmir.haxhisefa/Projects/mirai-sources/`.
Six subagents did the reading; I checked the claims that carry a recommendation myself, and the
ones I could not check are listed in A.9.

### A.1 Verdict

The engineering underneath is careful and the core architecture is right. The direction is the
problem: most of the effort goes into machinery around the agents, while the evidence that MIRAI
turns a request into a good feature cheaply is still thin, and the plan keeps moving the point
where that evidence would be judged. I would stop adding units, prove Milestone C on Thudos, judge
the 15 tickets before Milestone D, and spend one unit on simplification and one on agent quality.

### A.2 Where it stands (numbers)

| Measure | Value | Source |
|---|---|---|
| Calendar | 55 days (2026-10-21 to 2026-12-15) | `git log` |
| MIRAI output | 121 unit folders, 229 merged PRs, 1,460 commits, about 86k lines in `src/`, about 885k words of markdown in `design/`, `implementation/` and `docs/` | `wc`, `git log` |
| Thudos output | 9 merged tickets: Storybook coverage (BKT-49), the public-holidays epic (BKT-51 to 57, PRs of +48 to +224 lines), test fixes (BKT-59) | `implementation/units/30-pilot/` |
| Unattended runs on Thudos | none; all of unit 55's unattended runs were sample-app rehearsals | handoffs, unit 55 results |
| Pilot findings | 163 (F1 to F164, F40 missing); by my rough grouping about 90% concern MIRAI's own machinery (setup, cage, version churn, format strictness, workflow dead ends) and about 10 the quality of the produced code | `implementation/units/30-pilot/findings.md` |
| BKT-49 | 29 launches, 400 turns, 6.3M tokens; 10 plan rounds, 9 rejected; 3 to 4 hours of Jet's attention | `implementation/units/30-pilot/usage-note.md` |
| B checkpoint | passed on n=3; review minutes are Jet's estimates (MIRAI recorded none); Rex passed tickets in about 10 seconds | `checkpoint-numbers.md`, `b-checkpoint-verdict.md` |
| MVP pass marks (60% merged as is, under 15 min, 15 judged tickets) | never measured; the unit 57 spec moves the 15 judged tickets to after the MVP and its Q-11 notes there is "no data-based stop before Milestone D" | `design/07-implementation-roadmap.md:424-443`, unit 57 spec |

Where the pipeline ran, it worked: on BKT-49 "build, review, proofs and the MR worked first time"
(`usage-note.md`). The cost sits around it.

### A.3 What to keep

| Mechanism | Why it is right | Reference |
|---|---|---|
| Scripts decide, agents write (D-18); a state machine with caps | Same core as bmad-loop; MIRAI's orchestration is about a third of bmad-loop's comparable code, because headless `stream-json` avoids tmux and hook relays | `mirai-sources/bmad-loop/docs/FEATURES.md:25-38`; `src/run/drive.js` |
| A parked ticket does not stop the night | Equivalent to bmad-loop's plateau-defer | `src/run/queue.js:39` (`GOES_ON`), `docs/run.md:25-38` |
| Test baseline and ratchet ("nothing new broke", D-45) | The practical answer for old codebases with failing or flaky tests | `docs/test-baseline.md` |
| Proofs bound to a normalized patch hash; only a person merges into the integration branch | Stronger than conversational approval in BMAD and bmad-loop's per-epic gate | `src/proofs/`, unit 25 |
| Frozen plan intent, enforced by hash | BMAD freezes intent by instruction; MIRAI enforces it | `registry/document-types/plan.toml`, `src/lint/frozen.js` |
| Review lenses with a failed lens counting as `incomplete` | Stronger than BMAD's `failed_layers` warning | `src/agent/review.js:369-371` |
| Environment faults do not use rounds; usage limits pause and resume | Same as bmad-loop | `src/run/faults.js`, `src/loop/guard.js:118` |
| The findings log | Honest, dated, triaged; rare in projects like this | `implementation/units/30-pilot/findings.md` |

### A.4 Where it goes in the wrong direction

**1. The stop decision keeps moving later (confidence about 90%).** The pass marks were fixed so
that a bad result would stop the build before Milestone D (`07`:440-443). None has been measured.
Milestone C's exit, an unattended run of 3 or more pilot tickets, has not been tried on Thudos.
Meanwhile D, E and F and about 60 post-MVP units (P00 to P49, `design/09-post-mvp-plan.md`) are
queued, including workspace mode, Cursor and Codex, release, sync-back and the guide tour. The
draft unit 57 now moves the judged tickets after the MVP. This is the main risk: a large system
whose value has been judged on three small PRs.

**2. The cage is out of proportion to the threat, and it ties MIRAI to Claude Code's internals
(about 75%).** Red team and cage are about 15.7k lines. `registry/adapters/claude-code.toml:61-65`
pins `builtin_version = "2.1.333"` and lists Claude Code's bundled skills, plugins and agents by
name; `checkInit` fails a run that loads anything else, so each server-side Claude Code rollout
turns runs red until someone edits the list (the comments at lines 45 to 60 record 2.1.330, 2.1.331
and 2.1.333). `src/redteam/binary.js` reads the Claude Code binary with string anchors, and lost
part of its method when 2.1.339 shipped compiled code (F114, lines 23 to 33). About 20 findings are
cage or version churn, and a Claude Code deadline now shapes the schedule
(`project_cc_deadline` memory). The cage is far safer than every reference: bmad-loop's default is
`bypassPermissions` (`mirai-sources/bmad-loop/docs/FEATURES.md:414-428`) and pstack and addyosmani
rely on prompts. But the threat is one developer, on their own laptop, on their own repos, where
the sandbox, the deny rules, the MCP broker, no agent push and a human merge already carry most of
the protection. This cuts against V1 (a) and D-30, so it is Jet's call.

**3. Quality lives in the wrong layer (about 90%).** Orchestration code is about 65 times the size
of the agent prompts (`registry/agents/*.md`, 1,299 lines). Kai's prompt is mostly plan format
(Kind values, PHPUnit naming, declared changes) with nothing on simplicity, root causes or how to
judge a good test; pstack's `principle-fix-root-causes` and `principle-test-behavior-not-implementation`
and addyosmani's `incremental-implementation` and `debugging-and-error-recovery` skills are not
used. The one defect that would have shipped (F96) and F102 both came from Rex reading less than
the change. Unit 55 fixed the inputs, which is right, but nothing measures whether Kai or Rex get
better or worse when a prompt changes. BKT-49's largest cost was 9 rejected plans, mostly on format.

**4. Too much ceremony for "easy to develop" (about 70%).** 24 document types, each with template,
checklist and lint (about 6.7k lines in `src/lint/`); Vera on every document; every approval signed
in a real terminal. Templates themselves are about as long as BMAD's (PRD 189 lines against BMAD's
60-line template; story and plan about equal); the weight is the lint, the verifier pass and the
gates. BMAD v7 has a lane where a change of 100 lines or fewer runs with no approval before the
local commit (`mirai-sources/bmad-method/skills/method/bmad-build/customize.toml:33-44`); MIRAI's
smallest track still runs ticket approval, plan, build, review, QA and MR. Thudos setup needed hand
changes to Docker, compose, env and seeds (F3, F8, F12, F37, F42, F65, F68), and about 45 findings
were dead ends or wrong "Next" lines.

**5. Maintainability depends on the AI remembering the history (about 85%).** `src/run/drive.js`
references 16 pilot findings, each added as another branch. `src/cli/commands/approve.js` is 1,695
lines with a parallel approve path per document type. `src/` comments hold 1,398 unit references,
297 finding references and 242 mentions of Jet. Under 30% of commits are features. With the MVP
meant to be team-ready, a second developer will find the code hard to read without the design
archive.

### A.5 The reference repos, mechanism by mechanism

What MIRAI says it took (`research/05-reuse-matrix.md`) against what the reference does today.

| Mechanism | Reference | MIRAI | Verdict |
|---|---|---|---|
| Deterministic loop, no model in control | bmad-loop `src/bmad_loop/statemachine.py:23-90` | `src/run/drive.js`, `src/run/queue.js` | Faithful |
| Stall detection | bmad-loop: 600 s of silence ends a session as `stalled` (`FEATURES.md:113`) | 120 s start deadline, fixed 60 min timeout (`src/agent/run.js:47-48`); no check for a silent stream found | Weaker |
| Review cycles and dev attempts | bmad-loop: separate caps 3 and 2 | One shared budget, 2 rounds (3 for high risk), rules L1 to L5 (`docs/loop-rules.md`) | Faithful, stricter |
| Human-only actions (`awaiting-operator`) | bmad-loop commits the work, parks, run continues, `confirm` closes it (`FEATURES.md:167-181`) | No equivalent | Not built |
| Deferred-work ledger | bmad-loop ledger plus sweep (`FEATURES.md:251-307`) | Should-fix and nit findings shown at MR review, then lost | Not built |
| Cost-weighted token budget | bmad-loop: cache reads at 0.1, enforced per session | Recorded, not enforced; the unit 57 spec adopts it | Weaker today |
| `diagnose` dump | bmad-loop sanitized run dump (`FEATURES.md:560-571`) | No equivalent | Not built |
| Proven findings only (`interrogate`) | pstack: "a finding survives only when a run proves it" (`skills/interrogate/SKILL.md`) | Rex reads only; the `repro` basis exists in `registry/schemas/review-verdict.json` but `src/findings/findings.js:96` says a repro can't block until MIRAI runs repros; no roadmap row builds it | Not built |
| Missing result is a gap (`swarm`) | pstack `skills/swarm/SKILL.md` | QA and E2E verdicts park as `bad-verdict` (`src/agent/qa.js:53`) | Faithful |
| Pause and pickup | pstack playbooks | `src/run/pause.js`, `mirai resume` never resets counters | Faithful |
| Principles for the developer | pstack `principle-*`, addyosmani craft skills | Not in Kai's prompt; partly built into structure (red first, characterization tests, Rex's `speculative` and `defensive` kinds) | Partly built |
| Floor guard | addyosmani `constraint-driven-development/references/floor-guard.md` (suppressions, skips, removed assertions, lowered thresholds) | Strong on tests (`src/agent/tdd.js`, `skip_markers`); no detection of inline suppressions (`eslint-disable`, `@ts-ignore`, `@phpstan-ignore`) in `src/`, though `design/03-components.md:106` claims "suppressions" | Missing part |
| Skill and behaviour evals | addyosmani `evals/README.md` (structural, routing, behavioural, pressure cases) | Lints and schemas; per-unit probes; the blinded set P12 after the MVP | Weaker now |
| Normal-risk review breadth | addyosmani `code-review-and-quality`: five axes, mutation check | One combined pass; security only as a high-risk lens; a blocking finding needs an AC, ADR or design-decision basis (`src/agent/review.js:541`) | Weaker |
| Size-based fast lane | BMAD `bmad-build` oneshot for 100 lines or fewer | Tracks quick, standard, full; no lane below quick | Heavier |
| Project-context ledger | BMAD retain, rewrite, relocate, automate, delete, with evidence per instruction (`bmad-project-context/SKILL.md:39`) | `src/setup/ledger.js`, keep or drop per item | Weaker |
| Context staleness | BMAD provenance SHA, re-verify against `git log` (`bmad-project-context/SKILL.md:91`) | Claims source-tagged (`src/lint/context.js`); no refresh check found | Weaker |
| Risk-based test design | TEA P0 to P3, probability times impact | Risk is `normal` or `high` | Not built |
| Trace evidence | TEA rejects tests linked by name only (`rejectedEvidence`); PASS, CONCERNS, FAIL, WAIVED with thresholds | `src/trace/ticket.js:12-30` links an AC to a test by the ID in its name; pass or fail | Stricter threshold, weaker evidence |
| Test-review criteria registry | TEA `DESIGN-CRITERIA-REGISTRY.md`: absolute, applicability and convention classes; verdict derived from findings | None | Not built |
| Install and update with migrations | BMAD `retired.toml`, `migration-N.toml` | Row 70 not built | Not built yet |
| Multi-CLI | bmad-loop six profiles; BMAD and addyosmani install into many tools | Claude Code only until rows 71 and 73 | Not built yet |
| Parallel units | bmad-loop planned but clamped to 1 (`FEATURES.md:327-336`) | P26 to P28 | Neither has it; keep it post-MVP |

### A.6 Missing features that matter for the goal

1. A way to measure agent quality: a small regression set of real tickets, run before and after a
   prompt or model change, with pressure cases (addyosmani evals). Today no change to Kai or Rex can
   be judged.
2. Review that proves its findings: build the `repro` basis, so a reproduced bug blocks whether or
   not it maps to an AC (pstack `interrogate`).
3. A park for human-only actions (a secret, a DNS record) where the run continues (bmad-loop).
4. A ledger for non-blocking findings that later becomes tickets, without bmad-loop's 13.5k-line
   LLM sweep.
5. Stall detection on a silent agent stream.
6. Inline-suppression detection in the floor guard.
7. Risk-scaled test planning and a trace that rejects name-only evidence (TEA), when unit 68 is built.

### A.7 Housekeeping found along the way

- The research is stale. `research/02` and `research/03` describe October commits; BMAD v7.0 removed
  `bmad-prd`, `bmad-spec` and `bmad-architecture`, which D-08 and `research/05` still cite, and
  `design/01-workflow.md:1199` cites pstack's `references/lead-judgment.md`, which no longer exists.
- The gates table (`07`:204-208, `01`:1567-1568) predates unit 62b's tech-note approval and unit
  53's epic merge, so its approval counts are out of date.
- `design/03-components.md:106` claims suppression detection that the code does not have.
- `research/05` row 53 said "MVP is local only; no cloud agents or unattended loops"; overnight runs
  became core. The change is fine, but the matrix was never updated.

### A.8 Recommendations for the implementation plan

1. **Freeze new units** (rows 58 to 78 and the post-MVP list) until the steps below are done. Keep
   finishing 57 Phase 1a and the trimmed R7 already agreed.
2. **Prove Milestone C on Thudos next:** one unattended run of 3 or more real tickets.
3. **Judge the 15 tickets before Milestone D,** against the pass marks in `07`:424-437. Change unit
   57 so the judged tickets stay before the MVP, and give Q-11 a data-based stop.
4. **One simplification unit** before D:
   - Claude Code built-in drift becomes a warning, not a red run; drop binary introspection and
     keep the live behaviour cases;
   - the ticket driver as an explicit transition table, one generic approve path;
   - red-team cases as data;
   - provenance out of code comments into git and the findings log;
   - cut document types to the ones a gate reads (brief, PRD, epic, ticket, plan, ADR, tech note),
     after measuring which are used.
5. **One agent-quality unit** before D:
   - a regression set of real tickets with before and after runs (extend P12 and bring it forward);
   - about 15 lines of craft in Kai's prompt (root cause in fix rounds, simplicity, the two imagined
     edits for a good test), measured, not trusted;
   - the `repro` basis for Rex, and a security focus on every ticket.
6. **Small additions to unit 57:** stall detection on a silent stream; log lines of code, files and
   plan words per ticket so a size-based lane and a plan word budget can be decided from data.
7. **Later units, adjusted:** unit 68 reuses the existing red check and floor guard and adds only
   the separate author and TEA's one-AC-per-test rule; unit 70 copies BMAD's `retired` and
   `migration` files; a human-only park goes with unit 60; the deferred-work ledger goes with P11.
8. **Housekeeping:** re-sync `research/02`, `03` and `05` to the current reference commits, and fix
   the gates table and the `design/03` suppression claim.
9. **Then Milestone D, starting with unit 59** (a second project), the real test of "reusable".

### A.9 Not verified

- Function lengths (for example `agentCases` at about 1,000 lines) are from an awk estimate, not a parser.
- The finding categories in A.2 are one subagent's grouping, not a recount.
- Whether the Codex and Cursor code paths work today.
- Whether a parked ticket that leaves a dirty tree blocks the next ticket (`src/run/queue.js:305`
  switches back only when the tree is clean).
- Whether MIRAI has an equivalent of bmad-loop's graceful stop.
- I ran no tests, probes or red team.

My first spoken review to Jet said a park might stop the night; that was wrong, and A.3 corrects it.

## Section B: Claude Fable 5.2 (claude-fable-5-2)

Reviewed on 2026-12-15: `main` at `52e60cc7`, plus unit 57's spec on the open PR #243. Nothing was run
except a read-only import of MIRAI's own `cageOf`. Plain paths are in the MIRAI repo. Paths starting
with `ref/` are in `/Users/jetmir.haxhisefa/Projects/mirai-sources/`. Four reader agents did part of the
reading. I opened the lines behind the main findings myself; the confidence column says where I relied
more on a reader.

### 1. Verdict

**MIRAI's control system is very good. Its engineering guidance is thin. The goal needs both.**

- The goal is right, and so is the core idea: scripts decide, agents write, a person approves.
- The effort has drifted towards guarding and reporting on agents, away from making their code better
  and the start of a project easier.
- The pilot result is encouraging but small: 3 counted tickets. Units 52–56 have never run on the pilot.
- The plan now moves the 15-ticket success test to **after** the MVP. That removes the last real stop
  before about 20 more units. I would reverse this decision first.

| Question | Answer | Confidence |
|---|---|---|
| Right direction? | Yes for adding small features to an existing app. Not shown for larger work. Not built for a new app | 85% |
| Right roadmap order? | No. Real use, engineering quality and setup should come before 58, 60 and 66–76 | 85% |
| Stop or rewrite? | No. Fix two defects, release, use it on real tickets, then decide what is still needed | 85% |

### 2. Fix first: what is broken

| # | Finding | Evidence | Confidence |
|---|---|---|---|
| B1 | **The approved project conventions are not given to the developer or the reviewer.** Setup writes the rules to `.mirai/context/conventions-<service>.md` and you sign them. The plan, build and review inputs look only for `CONTRIBUTING.md` and `CONVENTIONS.md` in the repo root. Nora, Tess, Arlo and Vera do get the context files. | Plan, build, review: `src/agent/inputs.js:34`, `:194-200`. The others: `src/nora/run.js:168-175`, `src/tess/run.js:425-432`, `src/design/run.js:199-206`, `src/verify/run.js:207`. The design asks for conventions in build and review: `design/01-workflow.md:782`, `:1112`. `docs/context.md:3` says every agent run loads them | 95% that they aren't given |
| | Two things make it worse. Launches don't load instruction files such as `CLAUDE.md` (`src/launch/strict.js:64-67`), and setup tells people to move their instruction rules into the conventions file (`src/setup/custom-add.js:63`). So migrating a project can take its rules **away** from the agent that writes the code. Kai could still find the file by chance in the checkout, but no prompt names it. | `registry/agents/mirai-developer.md:9-13`; `src/agent/build.js` `buildPrompt` | 85% on the effect; not observed in a run |
| B2 | **An unexpected error in an unattended queue can be recorded as a normal finish, with no report and no notification.** `ticketSteps` is called without a catch. If it throws, the `finally` block sees no `stop` and writes `finished`. The report and the run-ended notification come after that block, so they are skipped. | `src/run/queue.js:303`, `:364-403`. Calls that can throw outside a catch: `src/run/drive.js:650-653` (trust snapshot, next step) and `:693` (branch switch) | 90% on the code path; how often it happens is unknown |
| B3 | **A failed rebase attempt pushes conflict markers to the host** (F160). Known, with a planned fix in 57. | `implementation/units/30-pilot/findings.md` F160; PR #243, 57-25 | 90% |
| B4 | **The auto-move prompt says the red team takes "about 15 minutes".** Measured: 42 to 49 minutes on the sample app, about 80 on Thudos. | `src/redteam/move.js:226`, `docs/red-team.md:60` against `findings.md` F134, F144 | 95% |
| B5 | **The status pages are out of date.** README says most of Milestone A is built. PROGRESS has no rows for 51j–51n or 54–56, and says 53's build is waiting for review although it is merged. PROGRESS is the resume point, so this can mislead a new session. | `README.md:8-10`, `implementation/PROGRESS.md:115-123`; merged per `implementation/units/55-unattended/`, `implementation/units/56-report/` | 95% |

B1 is the most valuable fix in this review. `src/agent/inputs.js` is inside the red-team key, so put the fix
in the 52–56 release: the Thudos update needs a full red team anyway.

### 3. What is solid and should be kept

| Keep | Why | Evidence |
|---|---|---|
| The orchestrator as plain code | No model decides whether to continue. Rounds are counted on disk and only a person can add more | `src/loop/guard.js:24-30`, `src/run/drive.js` |
| The proven red step | Only an assertion failure counts as red. A load error or a missing test does not. Stronger than every reference | `src/agent/tdd.js:58-79` |
| Independent test runs | MIRAI reruns checks and tests itself; the agent's word is never the result | `src/agent/build.js` `testsAfter` |
| The frozen intent and the plan gate | The person approves what and why, not a wall of code | `registry/agents/mirai-developer.md:27-31`, `src/lint/frozen.js` |
| "Inconclusive" is not a pass in QA | It parks the ticket | `src/agent/qa.js:269-273` |
| Proofs bound to a normalized patch | A harmless rebase keeps the proof; a code change breaks it | `src/proofs/hash.js` |
| One Epic, one human merge (53) | It matches how a person really reviews | `design/07-implementation-roadmap.md:355` |
| The findings log and the triage | 131 findings, each with a status, evidence and a target. Rare discipline | `implementation/units/30-pilot/triage-2026-12-10.md` |
| Whole-file review inputs (55) | A good response to F96 and F102 | `src/review/whole-change.js` |

The first real ticket also deserves credit: 0 fix rounds, 176 new tests, and 48 minutes from approved plan
to MR (`implementation/units/30-pilot/usage-note.md`).

### 4. What the pilot proves, and what it doesn't

| Claim | What the evidence says | Confidence |
|---|---|---|
| "3 of 3, 100%" | True, for PRs of +48 to +224 lines in one feature. Review minutes are Jet's estimates. The verdict file says this itself | 95% |
| Review quality | Not shown. Rex passed four tickets in about 10 seconds each, and the one real problem was found by the session and Jet (`b-checkpoint-verdict.md`). Unit 55 gives Rex more to read, but has run on one real sample-app ticket | 90% |
| Unattended runs | Mostly tested with stand-in agents. In 55's R1, one of three tickets was real. In 56, only one build was real (`implementation/units/55-unattended/test-results.md`, `implementation/units/56-report/test-results.md`). The no-context real run (R7) is still open | 95% |
| Usage is low | Unclear. The first ticket was read as about 1% of the limit. Unit 57's spec now expects 3–5% of a week per ticket. Three tickets a night would then use 9–15%, right at the 15% pass mark, before any other project | 75% |
| Works for larger tickets, UI work, other stacks or new apps | No evidence either way | 95% |

**The success test has been weakened.**
- The roadmap says to stop before Milestone D if the pass marks are missed on 15 judged tickets
  (`design/07-implementation-roadmap.md:427-443`).
- Unit 57's spec moves those 15 to after the MVP. Its Q-11 records the answer "B": an information line, no stop.
- The early stop rule was also met in unit 30, on attention and parks, and the work went on after a
  written rethink. That was defensible once. Without this test, no measured stop is left.

**Unit 57's quality test hides the result you most need.** Its R7 step says a seeded bug that today's setup
misses is "a bad seed: replaced". A missed bug is the best available evidence that Rex or Ivy is weak.
Keep it and report the catch rate. (PR #243, "Done when" step 3, R7; 95%)

### 5. Engineering quality: the largest gap

| Gap | Evidence | Why it matters | Confidence |
|---|---|---|---|
| Kai's prompt is mostly MIRAI's format | `registry/agents/mirai-developer.md`: 2,198 words on plan rows, test names, locks and handovers. Nothing on API design, errors, security, performance, UI states or data migrations | The agent spends its attention on passing the lint | 90% |
| Rex's normal pass is narrow | `registry/agents/mirai-reviewer.md:27-39`: correctness, edge cases, intent, tests. Security gets its own pass only on high-risk tickets (`src/review/lenses.js:43`). Readability and performance have none | Most tickets are normal risk | 90% |
| A real defect can be unable to block | A blocking finding needs an AC or ADR as its basis (`mirai-reviewer.md:47-56`). A missing authorization check that no AC mentions becomes a follow-up | Good against noise, wrong for security and data loss | 85% |
| Rex can't prove a finding | He has read tools only (`registry/agents/mirai-reviewer.toml`) | He can't run a test that shows the bug | 85% |
| Callers are not collected | `src/review/whole-change.js` gives changed files and related tests, no callers of changed code | This is where changes to existing apps break | 85% |
| New suppressions aren't caught | The guard covers tests, skips and locks. I found no check for a new `eslint-disable`, `@ts-ignore` or an empty `catch` | A cheap way to turn a check green | 80% |
| No measure of prompt quality | Evals are P12, post-MVP (`design/09-post-mvp-plan.md:275`) | Prompt changes are judged by impression | 85% |

Don't fix this with long generic rule lists. PM-02 is right about that. Send short guidance chosen by what
the ticket touches (UI, API, data, auth), and let a few seeded bugs show whether it helps.

### 6. What is overcomplicated

| Area | Cost | Value | Simplify |
|---|---|---|---|
| **Red team** | About 850 agent runs and 45 minutes on the sample app, about 80 minutes on Thudos. Its key covers 256 of 660 framework files and 53% of `src` lines, so most releases make it stale. A macOS, Docker, Node, git or test-config change does too (`src/redteam/key.js:17-37`) | Real, because agents run as your user | Bring P49 (shared stack) forward. Narrow what the key covers: `src/agent/inputs.js` and model defaults shouldn't need a full run. The machine/repo split was tried and saved only 8%, so don't repeat it |
| **Following Claude Code's internals** | A custom reader scans the Claude Code binary. Since 2.1.339 it can't see new settings keys (`src/redteam/binary.js:23-38`). After 7 days without a move, new tickets stop (`docs/red-team.md`) | Falling | Rely on live sandbox cases, and make the binary scan advisory. Estimate a container or a separate user per run (`design/09-post-mvp-plan.md:365`) as the alternative |
| **Specs** | Specs for 52–56 are 8,500 to 13,000 words each. All specs together: about 319,000 words | Good records, but no person can review that closely | A 2-page limit for the part Jet approves. Details go in tests and code |
| **Document agents** | Tess, Nora and Arlo each have a 680–780 line runner. `commitDocs` is identical in two of them and near-identical in the third (`src/tess/run.js:571`, `src/nora/run.js:274`, `src/design/run.js:305`) | The loop is the same | One shared document loop. Do it when one of them next changes |
| **Surface** | 63 commands and about 143 config keys (reader's count) | Mixed | Show five commands to a new user: setup, new, run, inbox, merge |
| **Small-ticket path** | A lone ticket still goes through ticket, plan, build, review, QA, proofs and MR. `gateFor` now ignores `quick` (`src/agent/plan.js:298-301`) | Too heavy for a one-line fix. BKT-57's E2E step used 114 turns and 1.1 M tokens for a +48 line ticket (F106) | A real small path: one launch, the same tests, one review, one human merge |

The hand-written TOML and YAML readers (`src/config/toml.js`, `src/lint/frontmatter.js`) are extra work, but
they are a consistent result of the zero-dependency rule. I would leave them.

### 7. Compared with the references

MIRAI's research describes the October versions; the clones were refreshed in December
(`research/SOURCES.md`). Some cited files are gone, such as pstack's `lead-judgment.md`. I judged the
current code and marked rows that rest on the old text with (Oct).

**Taken by MIRAI**

| Mechanism | Reference | MIRAI | Verdict | Conf. |
|---|---|---|---|---|
| Code-driven loop and state machine | `ref/bmad-loop/src/bmad_loop/statemachine.py` | `src/status/machines.js`, `src/run/drive.js` | Faithful | 90% |
| Retry limits | `ref/bmad-loop/src/bmad_loop/policy.py:95-97` | `src/loop/guard.js:30` | Heavier, and stronger | 90% |
| Frozen intent block | `ref/bmad-method/skills/method/bmad-build/plan-template.md` | `src/lint/frozen.js` | Faithful | 80% |
| Separate review lenses | `ref/bmad-method/skills/method/bmad-build/review-prompts/` | `src/review/lenses.js:19-55` | Faithful on high risk; **weaker** on normal tickets (one pass) | 85% |
| Review triage | `ref/bmad-method/skills/method/bmad-build/step-04-review.md:55-86`: every finding is verified, following callers | `src/review/lenses.js:142-151`, `src/findings/findings.js` | **Weaker.** The same verdict words, but only for blocking findings on high-risk tickets | 85% |
| One-shot route for small work | `ref/bmad-method/skills/method/bmad-build/step-oneshot.md` | `src/tickets/quick.js` | **Weaker.** Fewer documents, same build path | 80% |
| Project context | `ref/bmad-method/skills/method/bmad-project-context/` | `src/lint/context.js`, setup | Heavier, and **broken** at the last step (B1) | 90% |
| Overlays for customization | `ref/bmad-method/skills/method/bmad-build/customize.toml` | `src/config/overlays.js` | Heavier: signed. Project skills and hooks never reach a MIRAI run (`src/config/custom-items.js:15-17`) | 85% |
| Usage-limit pause | `ref/bmad-loop/src/bmad_loop/usagereset.py` | `src/run/pause.js`, `src/loop/ledger.js` | Faithful | 75% |
| Run and heal, banned repairs | `ref/bmad-tea/skills/bmad-tea-automate/resources/run-and-heal.md` | `src/loop/guard.js`, `src/agent/tdd.js` | Faithful, enforced in code | 80% |
| Trace from criterion to test | `ref/bmad-tea/skills/bmad-tea-trace/steps-c/step-03-map-criteria.md:70-84`: rejects a test that only names the criterion | `src/trace/ticket.js:151-255` | Simpler and stricter on coverage; **weaker** on meaning, since a passing test with the right name counts | 85% |
| Proven red | `ref/cursor-plugins/pstack/skills/tdd/SKILL.md` | `src/agent/tdd.js:58-79` | Faithful, and stronger | 90% |
| Model-diverse review (Oct: interrogate) | `ref/cursor-plugins/pstack/skills/interrogate/SKILL.md`: a finding survives only if a run proves it | `src/review/lenses.js` | **Weaker.** One model family, read-only, no proof by running | 90% |
| Generated verify skill | `ref/cursor-plugins/pstack/skills/create-verification-skill/SKILL.md`, step 4: run it once end to end | `src/setup/verify-app.js:24-43` | **Weaker.** Strong checks on routes and login; no full run of the generated skill | 70% |
| Investigation | `ref/cursor-plugins/pstack/skills/why/SKILL.md`: reads commits and PRs | `registry/agents/mirai-investigation.md` | **Weaker.** No git history | 80% |
| Role-to-model settings | `ref/cursor-plugins/pstack/skills/setup-pstack/` | `src/agent/models.js` | Faithful, one vendor so far | 75% |
| Plain writing rules | `ref/cursor-plugins/pstack/skills/unslop/` | `registry/skills/mirai-write/` | Weaker on purpose: a smaller set | 70% |
| Interview | `ref/addyosmani-agent-skills/skills/interview-me/SKILL.md` | `registry/skills/mirai-interview/SKILL.md` | Faithful, heavier: 3,886 words, and it also does routing | 85% |
| Floor guard | `ref/addyosmani-agent-skills/skills/constraint-driven-development/references/floor-guard.md` | `src/agent/tdd.js`, `src/agent/build.js` | Tests: stronger. Suppressions and empty catches: **not built** | 80% |
| Five-axis review | `ref/addyosmani-agent-skills/skills/code-review-and-quality/SKILL.md` | `registry/agents/mirai-reviewer.md` | **Weaker.** See section 5 | 90% |

**Rejected, dropped or postponed**

| Mechanism | Reference | State in MIRAI | My view |
|---|---|---|---|
| Running with permissions bypassed | `ref/bmad-loop/src/bmad_loop/data/profiles/claude.toml` | Rejected; strict bundle instead (`src/launch/strict.js`) | Right |
| A model as coordinator | pstack's orchestrate playbook (Oct; gone from the current clone) | Rejected (D-18) | Right |
| A worktree per unit | `ref/bmad-loop/src/bmad_loop/worktree_flow.py` | Dropped for now (D-24). One run at a time across **all** projects (`src/store/global.js:95-104`) | Fine until review stops being the limit |
| Several AI tools as plain profiles | `ref/bmad-loop/src/bmad_loop/data/profiles/` | Not built (71, 73) | Can wait |
| Deferred-work list and sweep | `ref/bmad-loop/src/bmad_loop/sweep.py` | Not built: follow-ups go to the person | Worth a small version |
| Non-critical escalation: log and go on | `ref/bmad-loop/src/bmad_loop/escalation.py:1-6` | Not built as a class; 15 park reasons (`src/status/machines.js:50`) | Check against real park data first |
| Retrospective | `ref/bmad-method/skills/method/bmad-retrospective/` | Postponed (P11) | Do a light one by hand after each Epic |
| Evals | `ref/bmad-method/skills/toolsmith/`, `ref/bmad-tea/skills/bmad-tea-evaluate/` | Postponed (P12) | **Too late.** Start with 57's seeded bugs |
| Risk-scored test design | `ref/bmad-tea/skills/bmad-tea-test-design/` | Postponed; a normal/high flag stands in | Fine |
| Acceptance tests by another agent | `ref/bmad-tea/skills/bmad-tea-automate/red/` | Row 68 | Keep only if tests prove weak |
| Test framework setup | `ref/bmad-tea/skills/bmad-tea-framework/` | Not built | **Missing** for new apps |

**Ideas in the references that matter for the goal and aren't in MIRAI**

1. **Prove a finding by running it** (pstack `interrogate`). MIRAI already has the safe tool for this: a
   throwaway test in its own container.
2. **Blast radius** (`ref/cursor-plugins/pstack/skills/blast-radius/SKILL.md`): find the one fact that makes
   a change safe, and prove it. Best suited to adding features to existing apps.
3. **Short engineering guides chosen by the work** (`ref/addyosmani-agent-skills/skills/`:
   `frontend-ui-engineering`, `api-and-interface-design`, `security-and-hardening`).
4. **Fix repeated mistakes at the highest level** (`ref/cursor-plugins/pstack/skills/correct/SKILL.md`):
   structure first, then types or lint, then a test, and prose last.
5. **Scaffold a test setup** for a project that has none (TEA `bmad-tea-framework`).

### 8. Missing for the goal

| Missing | Evidence | Confidence |
|---|---|---|
| **A start for new applications.** It is half of the goal. Setup takes conventions from existing code, so an empty repo gets no architecture or patterns. It is recorded as F50 and postponed to P44; the tour is last (78) | `findings.md` F50; `triage-2026-12-10.md`; I found no scaffold or empty-repo path in `src/setup/` or `src/detect/` | 90% |
| **A setup that proves agents can work.** Thirteen open findings are about setup. "Unit A" is agreed in the triage but has no roadmap row | `triage-2026-12-10.md`, "The proposed new MVP unit" | 90% |
| **UI quality.** Postponed to P46. For web apps this is what users see | `design/09-post-mvp-plan.md:269` | 85% |
| **Seeing a change before merging.** No preview command (F27, F83, also P46) | `triage-2026-12-10.md` | 85% |
| **Proof on a second project and stack** (59) | `design/07-implementation-roadmap.md:374` | 95% |

### 9. The remaining plan

| Rows | My advice | Why |
|---|---|---|
| **52–56** | Release now, after B1, B2 and the real no-context run | Five units are waiting for real use |
| **57** | Split it. Keep the per-launch numbers, the cost review and F160. Drop the enforcement, size classes and rollback until the numbers ask for them | Its own estimate for the harness is 60–105% of a week's usage |
| **58** tier escalation | Cut, unless 57 shows light steps failing twice | No evidence of the need |
| **Unit A**, **59** | Move up, right after the 15 tickets | They test the goal directly |
| **60** release record | Keep, small | Useful for every ticket |
| **66** change handling | Keep, after 59 | Requirements do change |
| **67** release together | Reduce to the final E2E | 53 already built the Epic branch and its merge |
| **68** separate acceptance tests | Wait for escape data | Expensive, and unproven here |
| **69** retention | Postpone | Nothing is old enough to delete |
| **70** updater | Keep a small version before others join | Teammates need safe updates |
| **71, 73** Codex and Cursor | Postpone the drivers. Try one Codex review by hand first | A second model as reviewer has value; a second driver doubles the safety work |
| **72** workspace mode | Build only when a real project is blocked without it | Large |
| **74–76** sync-back | Postpone | One maintainer, one main project |
| **77–78** guide and tour | Write a 2-page quick start now; the full guide after the surface shrinks | A guide to 63 commands won't make MIRAI easy |
| **Post-MVP** | Move up: P12 (small), P46 (preview first), P49, and P02–P06 if a teammate needs them. Freeze the hub (P18, P20–P22), the production tools (P31–P39) and autopilot extras until MIRAI has passed its own test | These are separate products |

A team on one shared project (`design/12-team-and-connectors.md`) needs the updater and the platforms more
than it needs rows 71–76.

### 10. What I could not verify

- I ran no tests, red team, agents or containers. Run times and usage come from the project's own notes.
- I did not see Thudos, its tickets or its code. B1's effect there is inferred from the code.
- I did not see B2 happen. I traced the path only.
- I did not read `src/ship/`, `src/ci/` or `src/epic/` closely, and I read TEA's `evaluate` and NFR parts least.
- Command, config-key and some line counts come from a reader agent.
- Unit 57's spec is on an open PR and may change.

### Top recommendations for the implementation plan

1. **Give the developer and the reviewer the approved conventions (B1).** Read them from the integration
   branch, name them in both prompts, and let a "judgment" rule be the basis of a finding. Add a test that the
   file arrives. *Why:* the rules you sign don't reach the code. *Changes:* a small fix inside the 52–56 release.
2. **Make an unattended run always end honestly (B2).** Catch the error, record `stopped`, send the report and the
   notification. *Why:* silence looks like success. *Changes:* row 55, same release; take F160 from 57 with it.
3. **Run the real no-context rehearsal (R7), then release 52–56 and go back to Thudos.** *Why:* five units rest on
   mostly stand-in runs. *Changes:* comes before any build of 57.
4. **Put the 15-ticket test back before Milestone D.** Include at least 3 medium or large tickets, 3 with UI, and
   3 bugs. Freeze new features meanwhile; fix only what blocks. *Why:* it is the only measured stop left.
   *Changes:* rows 57 and "MVP success and kill criteria"; reverses 57's Q-1 and Q-11.
5. **Cut unit 57 to measuring, and keep the bugs the reviewers miss.** Report the catch rate, and use the seeds as
   the first small eval set. *Why:* tuning cost before knowing quality is the wrong order. *Changes:* row 57, drops
   58, brings a small P12 forward.
6. **Add one "engineering quality" unit.** Short guides by type of work; callers in the review inputs; a security
   check on every ticket that touches input, auth or data; blocking allowed for proven security or data-loss bugs;
   proof by a throwaway test; new suppressions caught. *Why:* this is the biggest gap for "good quality".
   *Changes:* a new row right after the 15 tickets, partly replacing 68. Measure it with the seeds from 5.
7. **Give unit A a roadmap row, and add the new-app start to it.** An empty repo gets a simple structure, 5–10
   conventions, a test setup and one working page. Then do 59 with a new app. *Why:* new applications are half of
   the goal. *Changes:* a new row before 59; brings F50 forward from P44.
8. **Build a real small-change path.** One launch, the same tests, one review, your merge. *Why:* ease of use is
   decided on small changes. *Changes:* a new row after 59, using 57's numbers.
9. **Make the red team cheaper before adding to it.** Share the stack (P49), narrow the key, make the binary scan
   advisory, and estimate what a container per run would cost. *Why:* each update can cost 45–80 minutes. *Changes:* P49 moves before 70.
10. **Postpone 69, 71, 73 and 74–76, and make 67, 70 and 77 smaller.** Build 72 only for a project that needs it.
    *Why:* they widen MIRAI before its value is shown. *Changes:* Milestones D, E and F.
11. **Limit the process.** Two pages per spec for Jet, one page of status, and PROGRESS generated from the units.
    *Why:* PROGRESS is already missing eight units. *Changes:* the roadmap's working rules.

## Where the two reviews agree and disagree

Written by Opus 5.5 on 2026-12-16, after reading Section B. Before writing this I checked Section B's two
new defects in the code:
- **B1 holds.** `src/agent/inputs.js:34` gives plan, build and review only a root `CONTRIBUTING.md` or
  `CONVENTIONS.md` (lines 194 to 201). Nothing in `src/agent/` or `src/review/` reads
  `conventions-<service>.md`.
- **B2 holds.** `ticketSteps` (`src/run/queue.js:303`) sits in a `try` that has only a `finally`
  (line 363). A throw records `finished` with no stop reason, and the report and the run-ended
  notification after that block are skipped.

### Agreed by both

| Point | Section A | Section B |
|---|---|---|
| The core design is right: scripts decide, agents write, a person merges; proven red, proofs bound to the patch, the findings log | A.3 | 3 |
| The 15 judged tickets must come back before Milestone D; unit 57 moving them after the MVP removes the last measured stop | A.4.1, A.8.3 | 4, rec. 4 |
| The pilot evidence is thin: 3 small counted tickets, estimated review minutes, no unattended run on Thudos | A.2 | 4 |
| Engineering quality is the largest gap: Kai's prompt is mostly format, Rex's normal pass is narrow, a real bug with no AC basis can't block, Rex can't prove a finding, new suppressions aren't caught, no evals until P12 | A.4.3, A.6 | 5 |
| Add one engineering-quality unit, measured with seeded bugs, and bring a small eval set forward | A.8.5 | rec. 5, 6 |
| The red team costs too much and follows Claude Code's internals too closely: make the binary scan advisory, rely on live cases | A.4.2, A.8.4 | 6, rec. 9 |
| A real small-change path is missing | A.6, speed answer | 6, rec. 8 |
| Unit 59 (a second project) is the real test of "reusable" and should move up | A.8.9 | 9 |
| Postpone sync-back (74 to 76) and Codex/Cursor drivers; keep parallel units post-MVP | A.5, A.8.1 | 9, rec. 10 |
| Missing from the references: proven findings (pstack `interrogate`), a deferred-work list, TEA's rejection of name-only trace evidence | A.5, A.6 | 7 |
| The reference research is stale (October commits; cited files gone) | A.7 | 7 |

### Found by one review only

| Finding | Found by | My view now |
|---|---|---|
| **B1: approved conventions never reach Kai or Rex** | B | Verified. The most valuable single fix in either review. I missed it |
| **B2: an unexpected error in an unattended queue ends as `finished`, silently** | B | Verified. Must be fixed before any unattended Thudos run |
| R7 replaces a seeded bug that today's setup misses ("a bad seed"), which hides the catch rate | B | Agree. A missed bug is the result we need |
| Usage may not fit: 57 expects 3 to 5% of a week per ticket, so 3 tickets a night is 9 to 15%, at the pass mark | B | Agree; it raises the stakes of the 15-ticket test |
| A start for new applications is missing, though it is half of the goal (F50, postponed to P44) | B | Agree. I missed it |
| "Unit A" (setup proves agents can work) is agreed in triage but has no roadmap row | B | Agree |
| Review inputs have no callers of changed code | B | Agree; it is where changes to existing apps break |
| Status pages are stale (README, PROGRESS missing 51j to 51n and 54 to 56) | B | Agree; PROGRESS is the resume point |
| The red team's time estimate in the prompt says 15 minutes; measured 42 to 80 | B | Agree |
| The plan step's format strictness is the largest measured cost (BKT-49: 9 rejected plans) | A | Still holds; B does not weigh it |
| Code maintainability: `drive.js` patched per finding, `approve.js` per document type, history in comments | A | B notes only `commitDocs` duplicated three times; both fit one simplification unit |
| Cut document types to those a gate reads | A | Open; measure use first |
| Missing pieces from bmad-loop: stall detection on a silent stream, a park for human-only actions, `diagnose` | A | Still holds; small |
| Floor guard: `design/03-components.md:106` claims suppression detection that isn't built | A (doc), B (gap) | Same finding seen from two sides |

### Where they differ

| Topic | Section A | Section B | Suggested resolution |
|---|---|---|---|
| What comes first | Freeze units, prove Milestone C on Thudos, judge 15 tickets | Fix B1 and B2, run R7, release 52 to 56, back to Thudos, then the 15 tickets | B's order. It is more concrete, and it puts the two real defects before real use |
| Unit 57 | Keep 57 and add stall detection and size logging | Cut 57 to measuring; drop enforcement, size classes and rollback; cut 58 | B's version. It costs less usage and answers the quality question first |
| Tone on direction | "The direction is the problem" | "The direction is right; the effort has drifted" | Same substance: the goal and core are right, the effort mix is wrong |
| How to cut the red team's cost | Drift as a warning, binary scan out | P49 (shared stack) forward, narrow the key, binary scan advisory, estimate a container per run | Combine both; B's key narrowing is the bigger saving |
| Process weight | Fewer document types, auto-fix plan format | Specs capped at 2 pages for Jet, PROGRESS generated, a 5-command quick start | Both; they target different costs |
| Rows 67, 70, 77 | Not addressed in detail | Make them smaller | B |

### Combined order for the main session to discuss with Jet

Proposals only; each needs Jet's decision, one at a time.

1. Fix B1 (conventions to Kai and Rex) and B2 (honest end of an unattended run) inside the 52 to 56
   release, with F160 from 57.
2. Run R7 as agreed, keeping missed seeded bugs and reporting the catch rate.
3. Release 52 to 56 and update Thudos (one full red team).
4. Restore the 15 judged tickets before Milestone D, with medium, UI and bug tickets among them;
   meanwhile build nothing new, fix only what blocks. Unit 57 becomes measuring only; 58 is cut unless
   the numbers ask for it.
5. One engineering-quality unit (B rec. 6, A.8.5), measured with the seeds.
6. One simplification unit (A.8.4, B rec. 9 and 11): the red team's key and binary scan, the plan lint
   fixing format itself, the driver and approve paths, shared document loop, process limits.
7. Unit A with a new-app start, then 59 on a new app, then a small-change path.
8. Postpone 69, 71, 73, 74 to 76; shrink 67, 70, 77; build 72 only when a project needs it.
9. Housekeeping: re-sync the research files, fix the gates table, `design/03`'s suppression claim,
   README and PROGRESS.

## Jet's decisions (2026-12-17)

Confirmed by Jet with an explicit "yes" on 2026-12-17. Where each one is recorded:

| # | Decision | Recorded in |
|---|---|---|
| 1 | New fix unit 56b: B1 (conventions to the planner, Kai and Rex), B2 (an honest end of a queue run), F160 | `07` row 56b; spec on PR #244 |
| 2 | R7: 55's no-context rehearsal trimmed to 3 features; its real runs are 57's `before` arm; a planted bug today's setup misses is kept and the catch rate reported | `07` build order, row 57; unit 57's spec (R7) |
| 3 | Release 52–56 + 56b, then the Thudos update (one full red team) | `07` build order |
| 4 | Unit 57 builds Phase 1a only; Phase 1b and Phase 2 go post-MVP, built only if the 15 tickets' cost review shows real waste | `07` row 57; `09` P54; unit 57's spec |
| 5 | The 15 judged tickets come back before Milestone D: 15 in total with the 5 calibration tickets among them; at least 3 medium or large, 3 with UI, 3 bugs; missed marks → stop adding units and rethink; meanwhile only fixes and the agreed small units | `07` C checkpoint and "MVP success and kill criteria"; `04` D-38; `13` §1; `09` §2.2 |
| 6 | Unit 58 (tier escalation) cut from the MVP | `07` row 58; `09` P55 |
| 7 | One engineering-quality unit after the 15 tickets, before D; must beat R7's catch rate | `07` row 58a |
| 8 | One simplification unit after 58a, before D (red team key, warnings, live cases, P49; plan lint fixes format; one approve path and a driver transition table; one document loop; research re-sync) | `07` row 58b; `09` P49 |
| 9 | Unit A gets a row before 59, without a new-app start; 59 on a second existing app; then a real small-change path | `07` rows 58c, 59, 59b |
| 10 | Postponed, each as its own P-row: 69, 71 and 73, 72, 74–76, 57 Phase 1b + 2, 58, a start for new apps plus a proof on a new app | `09` P50–P56; each `07` row marked |
| 11 | Shrunk: 67 to the final E2E; 70 to a small updater before teammates join | `07` rows 67, 70 |
| 12 | Kept in full: 77 and 78 (77 depends on 70, not 76; 78's upkeep keeps `update` only); 45c for Claude Code only | `07` rows 45c, 77, 78 |
| 13 | The order: 56b → R7 → release → 57 Phase 1a → 15 tickets → 58a → 58b → 58c → 59 → 59b → 60, 66, 68, 67 (small), 70 (small), 77, 78 | `07` "Build order after the external review" |
| 14 | In every spec, the part Jet approves comes first, at most 2 pages, details in an appendix; status about one page | `07` Rules |
| 15 | Housekeeping: README status, PROGRESS rows, `03`'s suppression claim; the "15 minutes" text rides in 56b | `README.md`, `implementation/PROGRESS.md`, `03` |
