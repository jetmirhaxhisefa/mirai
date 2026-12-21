# Autonomy in reference frameworks — evidence report

Local copies: `/Users/jetmir.haxhisefa/Projects/mirai-sources/` (bmad-loop f580868, 2026-12-03; bmad-method v7.2.0; bmad-tea v4.10.3; addyosmani-agent-skills 0.6.19; cursor-plugins a19705b, which contains **pstack**, `ralph-loop` and `orchestrate`). Upstream: github.com/bmad-code-org/bmad-loop, github.com/cursor/plugins/tree/main/pstack. Paths below are relative to that root.

**What "code" means here.** Only bmad-loop (Python, ~100 modules) and orchestrate (a TypeScript CLI) enforce behaviour in code. bmad-method, bmad-tea, addyosmani and pstack are prompt and skill text, so what they "do" is what the model is told to do.

## 1. Context: pushed bundle or the agent reads for itself?

| Framework | Mechanism (evidence) | Size/file limits |
|---|---|---|
| bmad-loop | The prompt is a one-line slash command plus a path, e.g. `/bmad-build-auto <spec_file> — …` (`src/bmad_loop/engine.py` `_generic_dev_prompt` ~L10184, `_review_prompt` L9237). The agent reads the spec and repo itself. | **No input-context cap.** The only byte caps (`artifact_publication.py` L87-88, 5 MiB/file, 10 MiB payload) apply to *publishing gitignored deliverables*. They give a named `PublicationSizeError` with measured and limit bytes. Token budgets are `session_budget_mode = "warn"` by default (`policy.py` L203: off/warn/enforce). |
| bmad-method build-auto | Review lenses get **paths, never content**: "a launch prompt never carries diff text" (`skills/method/bmad-build-auto/step-04-review.md`). Each lens sees a deliberately different input set (§4). | None. |
| addyosmani | The guidance is to pick files ("Selective Include") and to compact early (`skills/context-engineering/SKILL.md` L157-240). The user is the orchestrator. | Advisory only. |
| pstack | "Every brief stands alone" (`pstack/skills/swarm/SKILL.md`). The principle "Size phases and cap scope. Limit files per phase" (`principle-guard-the-context-window`) is advice to the agent. | Advisory only. |
| orchestrate | Workers clone the repo. Context passes up through `handoffs/*.md`. A `cap-hit`/`oom` failure means "retry with smaller scope" (`orchestrate/skills/orchestrate/references/handoffs.md` L61-67). | Reactive, not a pre-check. |

**Finding:** none of these refuses to launch an agent because its input bundle is too big. Everyone hands over pointers and lets the agent pull what it needs. Where a size limit exists (orchestrate), hitting it is a *failure class with a retry strategy*, not a silent stop.

## 2. How autonomous mode is switched on, and what still needs a human

| Framework | Switch | Still needs a human |
|---|---|---|
| bmad-loop | Standing setting `[gates] mode = none \| per-epic (default) \| per-story-spec-approval` in `.bmad-loop/policy.toml` (`gates.py` L247-252). Each story can also set `spec_checkpoint`/`done_checkpoint`. | A CRITICAL escalation, an epic boundary under `per-epic` (in tickets mode the epic-boundary pause *cannot* be skipped: `docs/tickets-guide.md` L59), hitl/unrefined tickets, operator actions (DNS, API keys), and one-time CLI trust and hook prompts (`README.md` "One-time setup"). |
| bmad-method build-auto | It is a separate skill: "without human interaction" (`SKILL.md`). Step rules: "do not ask questions or wait for approval". | It halts as `blocked` on an intent gap or after more than 5 bad_plan loops (`step-04-review.md` L107). |
| pstack | Per run, in plain language: "im going to bed" is a session override, and "don't ask me before committing" pre-answers permissions (`docs/guide/07-overnight.md`). | Irreversible actions, product or preference calls, real dead ends (`principle-never-block-on-the-human`, `playbooks/autonomous-run.md` step 4). It never bypasses a forge-enforced approval (`autopilot-full.md` step 6). |
| addyosmani | **No autonomous mode.** "The user IS the orchestrator… an LLM lifecycle orchestrator would… skip the human checkpoints" (`references/orchestration-patterns.md` pattern 4). | Everything between steps. |
| ralph-loop | Per run: a state file plus a Stop hook that feeds the same prompt back until `max_iterations` or a `<promise>` tag (`ralph-loop/hooks/stop-hook.sh`). | Nothing. It is a blind loop. |

## 3. Blockers during an unattended run

**bmad-loop has the most developed model.** It sorts each stop into one of four kinds (`docs/escalations-guide.md`):

| Kind | Effect on the run | Human told via | Resume |
|---|---|---|---|
| Out of budget ("plateau": `max_dev_attempts` 2, `max_review_cycles` 3) | The story is **deferred and the run continues**. Under worktree isolation its branch is kept. | Desktop notice "story deferred" | `resolve --reverify` |
| Operator action needed | The story commits what an agent can do, lists `operator_actions:`, parks at `awaiting-operator`. **The run continues**, and dependants are held. | Notice + `confirm --list` | `bmad-loop confirm <key>` |
| PREFERENCE escalation | Journaled; the run continues. | Journal | — |
| CRITICAL escalation / env fault / usage limit | **The run pauses** (env faults are not charged as an attempt). | Desktop notice + `.bmad-loop/runs/<id>/ATTENTION` file with a **typed reason prefix** (`parked:`, `no work produced:`, `usage limit:`, `hook channel silent:`…). It is capped at 2000 characters, with the full reason in `journal.jsonl` (`gates.py` L16-35). | `bmad-loop resolve <run-id>` (an interactive agent fixes the spec and re-drives) or `resume` |

- A verify failure "feeds a fix session the output" (`README.md` "How a story flows").
- An escalated story is skipped on `resume` while the rest of the queue runs.

**The gap they admit.** In tickets mode, a hitl, unrefined or plan-checkpoint ticket **halts the whole run**, even when 10+ independent tickets wait behind it. The open issue [#1096](https://github.com/bmad-code-org/bmad-loop/issues/1096) proposes `on_halt = "skip"` and holds only the ticket's dependants. Its wording: "'not this ticket yet' rather than 'stop everything'". That is MIRAI's symptom almost word for word.

**Other frameworks:**
- **pstack:** the agent decides alone, and a plateau means pivot, not stop. It surfaces only a "genuine dead end". To stop deliberately, the `pause-safely` playbook commits a work-in-progress checkpoint and writes a resume note. A `/loop 1h` audit probes every agent "by its side effects, because status text… can hide a stuck child" (`autopilot-full.md` step 6).
- **orchestrate:** `Status: blocked` is "a single task's dead end; the planner retries, repairs, or clarifies and the tree keeps moving". A Slack Andon reaction (`:rotating_light:`) stops the whole tree. Retry strategy depends on the error class; after 2 retries it abandons the task and replans around it (`handoffs.md` L15-67).

## 4. Review

| Framework | Passes / agents | Inputs | How verdicts combine |
|---|---|---|---|
| bmad-method build-auto (used by bmad-loop) | *quick*: 1 lens. *thorough*: 4 parallel context-free lenses (`customize.toml` L86-170). | **Each lens sees something different.** Blind Hunter: diff only. Edge-Case Hunter: diff, and the plan only after its own tracing. Verification-Gap: intent + diff. Intent-Alignment: verbatim intent + diff. Quick lens: plan + `context:` files + AGENTS/CLAUDE.md. | The **orchestrating session re-verifies every finding** at file:line and ignores reviewer severity. Verdicts: high/medium/low/false/maybe-false. Each finding is routed to intent_gap (halt, save a patch, revert) > bad_plan (revert, amend the plan, re-derive) > patch > defer. Every finding is logged in `## Review Triage Log`. |
| bmad-loop | An optional 2nd fresh session, possibly another CLI or model (`[adapter.review]`), up to `max_review_cycles` 3. | The spec path. | Plain-Python checks (spec status, baseline, non-empty diff, board, `[verify]` commands) before commit. |
| bmad-tea plugin | Six TEA sessions; trace, NFR and test-review gates run before commit. | — | **Advisory by default.** `*_blocking = true` escalates instead of committing (`bmad-loop/docs/tea-plugin-guide.md` L1-9, L106-118). |
| addyosmani `/ship` | 3 parallel personas (code-reviewer, security-auditor, test-engineer). | The same diff, different lenses. | The main agent merges them into GO/NO-GO. Critical security findings become blockers (`commands/ship.toml`). |
| pstack autopilot | 1 owner agent + a "swarm of fresh verifiers" that never wrote the code. A full swarm runs only at the code-ready head; a rebase or minor fix gets 1 verifier. | Exact SHAs, method. | PASS/ISSUES/BLOCKED. "Block only for a problem you can show". **Green CI alone never authorizes a merge.** Loosening a gate needs a verifier's proof + a root countersign. |

## 5. What drives the loop

- **bmad-loop:** deterministic Python ("No LLM in the control loop", `README.md`, `machine.py`, `engine.py`). Completion counts only on a hook event or session death, "never on model prose". Stall detection: `dev_stall_grace_s` 600, up to 6 nudges, then the session is declared stalled (`policy.py` L138-168).
- **orchestrate:** a script with a JSON state reconciles `plan.json` and the handoffs. An LLM planner decides the next tasks. Its stated reason: "Long-running agent loops drift" (`SKILL.md`).
- **pstack:** LLM-orchestrated playbooks plus Cursor `/loop`; no enforcement code.
- **ralph-loop:** a Stop hook.
- **addyosmani:** the human runs the slash commands.

## 6. What makes them trust an autonomous decision

- **bmad-loop:** on-disk checks + the user's own test commands + fresh-context review on another model; bounded retries; a journal.
- **build-auto:** every reviewer finding is re-verified, and false findings need a written refutation.
- **pstack:** a checkable finish predicate ("a duration is not a finish condition"), a decision log (`decisions.tsv`), and a morning audit by a reviewer from a **different model family** that ends with an "Attention" section. Its precondition: "Make the loop autonomous only after all four hold": done by hand once, the right tools, every stage can stop the line, transcripts read.
- **orchestrate:** a verification-strength ladder (`live-ui-verified` > `unit-test-verified` > `type-check-only`; `verifier-blocked` does not count as verified).
- No framework uses statistical human sampling or published accuracy metrics.

## 7. Failure modes they document (bmad-loop issues and changelog)

- [#1106](https://github.com/bmad-code-org/bmad-loop/issues/1106): `trigger=recommended` reads a flag that only the review step writes. If that step never ran, a high-risk ticket reaches `done` with **zero review**, silently. The self-authored "review needed?" signal is the weak point.
- [#1110](https://github.com/bmad-code-org/bmad-loop/issues/1110): the orchestrator prompt forbids a write the skill requires, so every review halts "blocked". This is a contract drift between orchestrator and skill.
- [#1111](https://github.com/bmad-code-org/bmad-loop/issues/1111): a halted review is misclassified and hangs until an external stop.
- [#1109](https://github.com/bmad-code-org/bmad-loop/issues/1109): a usage-limit wrap-up turn is read as completion, so the attempt is charged.
- [#727](https://github.com/bmad-code-org/bmad-loop/issues/727) / [#470](https://github.com/bmad-code-org/bmad-loop/issues/470) / [#680](https://github.com/bmad-code-org/bmad-loop/issues/680): a session waiting on a permission prompt is recorded as crashed; stall detection never arms; a session idle inside a tool call goes unseen.
- [#1096](https://github.com/bmad-code-org/bmad-loop/issues/1096): one hitl ticket stops an overnight queue.
- pstack (`07-overnight.md`): "creative goal reinterpretation", relaxing the predicate, agents that "stall silently".

## Takeaways for MIRAI (observations, not a recommendation)

1. **The 32-file / 4 MiB launch refusal has no counterpart in any of these frameworks.** All of them pass paths and let agents read. Where a limit exists, hitting it is a named error class with a retry strategy, not a silent stop.
2. **The common pattern for ticket-level problems is "park the ticket, hold its dependants, continue the rest".** Run-wide stops are kept for real contradictions, env faults and usage limits. bmad-loop's own users are pushing it further in that direction (#1096).
3. **Every pause carries a typed reason prefix + a named recovery command.** Reasons go to a notice and a file; the full text goes to the journal.
4. **In review, each lens's inputs are kept small and disjoint, and one central agent re-verifies every finding.** The input set is not "every document to every reviewer".
5. **Their recurring bugs are signal-layer bugs (missed stalls, misread completions, self-reported flags), not judgment bugs.** The deterministic shell is where they spend their effort.
