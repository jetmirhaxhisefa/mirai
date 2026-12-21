# Industry autonomous coding agents: what works for unattended work
Researched 2026-12-21, web only (search snippets plus 3 full page fetches). Confidence tags: [P] primary source read, [S] search snippet of primary, [2] secondary/marketing.

## Comparison table

| Agent | Context | Context limit handling | Blocker owner | Human checkpoints | Confidence signals |
|---|---|---|---|---|---|
| Devin | Free repo reading in VM, plus playbooks and knowledge | Not published [P] | Not documented; works worse when given info mid-task [P] | Scope up front; PR review always (Cognition, 2025-11-14) | PR merge rate 34% -> 67% (vendor) |
| OpenHands | Free reading in sandbox | LLM-summarizing condenser (fires past max_context_length, keeps first N events); stuck detector on by default (repeat patterns) [S] | Agent; stuck detector flags loops | Configurable | SWE-bench; own evals |
| SWE-agent / mini | Free reading, bash only (mini: ~100 lines, no tool-calling) | Step/cost limits; mini >74% SWE-bench Verified [S] | None; run ends | None in loop | SWE-bench Verified/Bash Only leaderboard |
| Copilot coding agent | Free reading in Actions runner | Not found | Human via PR comments | Actions workflows need human click by default (setting to skip since 2026-03-13); requester's approval does not count; n+1 on final push [S] | Merge rates in studies: 45-68% |
| Codex cloud | Repo preloaded in per-task sandbox, AGENTS.md | Not found | Human via PR/task | Review diff and logs; internet off by default at launch (2025-05) [S] | Cites terminal logs/test output [2] |
| Cursor cloud agents | Free reading | Fresh agents per cycle in research harness [P] | Auto-run terminal; planners re-plan | Default sensitive actions need approval; Run Everything is opt-in [S] | Bugbot / hooks recommended |
| Factory droid | Free reading | Not found | Headless: stop with non-zero exit if action exceeds `--auto` level, no partial changes [S] | Autonomy low/medium/high, org-clamped | Not found |
| Google Jules | Cloned repo in VM | Not found | Human via chat | Plan review; auto-approves after a timer if you do not respond [S] (one reviewer says 5 min) | Critic agent reviews code [S] |
| Kiro | Spec files (requirements/design/tasks) + free reading | "Persistent context across sessions" [2] | Not documented | Spec approval gates in IDE; autonomous agent "no intermediate approvals", PR at end (2025-12) [2] | Spec-linked tasks, hooks |
| Claude Code headless / SDK | Free reading, CLAUDE.md, subagents | Auto-compaction; Anthropic says compaction alone insufficient for long runs [S] | `--max-turns`, permission modes; headless block = process terminated [P] | Permission modes, classifier auto mode | Anthropic internal evals |
| Aider | Pushed repo map (graph-ranked, ~1k token default budget; not strict) [S] | User manages files | Human in terminal | Auto-commit, git undo | Own benchmark |
| Sweep | Retrieval | n/a | Human | PR review | Pivoted to JetBrains assistant (2025) |

## Findings by question

**1. Context.** Almost everything modern lets the agent read the repo freely inside a sandbox. The exceptions are Aider (pushed, ranked repo map) and Kiro (spec files as the pushed contract). Documented limit handling is rare. OpenHands summarises old events but keeps the first N [S]. Anthropic's long-running harness post says compaction is useful but not enough: a progress file plus git history let a fresh session recover state, and context resets with a structured handoff beat in-place compaction because of "context anxiety" [S, harness posts, 2025-2026]. Cursor's week-long runs start every cycle with fresh agents and still needed periodic fresh starts against drift [P, 2026-01-15]. Lesson for us: refusal at hard limits is not what others do; they summarise or restart from a written handoff.

**2. Blockers.** Three patterns.
- Agent decides or loops. Detection: OpenHands stuck detector; Claude Code auto mode escalates after 3 consecutive or 20 total denials, and returns the block reason to the agent so it picks a safer path [P, 2026-03-25].
- Hard stop with a clear exit. Factory droid exec stops immediately, non-zero exit, no partial change [S]. Claude headless with nobody to ask terminates the process [P]. A third-party guide lists a headless run hanging silently on an approval nobody sees [2].
- Human via chat/PR. Jules, Copilot, Codex, Devin all park a task and wait for a comment or a PR review. Jules uniquely auto-approves its own plan on a timer [S].
Parking one task while others run is the default in cloud agents (each task is its own sandbox/PR), not a feature of the agent loop. I found no vendor documenting resume-after-answer beyond "reply in the thread/PR". Claude `--resume` leaves the interrupted turn as is and the next prompt continues [S].

**3. Human checkpoints.** Consensus: PR review/merge stays human. Copilot enforces it structurally (agent's own PR approval cannot satisfy required reviews; workflows need a human click unless an admin disables it) [S]. Devin says human PR review remains necessary because quality is not verifiable [P]. What is configurable: autonomy level (Factory), run mode (Cursor: auto-review classifier vs Run Everything), permission mode (Claude), plan approval (Jules, Kiro). "Safe to automate" is defined by blast radius: in-project edits and read-only calls skip checks; shell, network, out-of-tree, force-push get checked [P, Claude auto mode].

**4. Confidence.** Tests/CI in the agent loop is universal. Published metrics are mostly merge rate: Devin 67% (vendor, 2025-11) [P]; independent AIDev-based studies (2026-02) show Codex 77.9%, Cursor 74.5%, Copilot 68.0%, Devin 61.6% on 100+ star repos, but another study gets Copilot at 0.45, so definitions matter [S]. Another paper finds review effort does not predict merges for agent PRs [S]. Reviewer agents: Jules critic, Cursor Bugbot, Copilot code review (can approve only if enabled) [S]. Anthropic quantifies its classifier: 0.4% false positives, 17% miss on real overeager actions, 5.7% miss on exfiltration [P].

**5. Failure modes and lessons.**
- Cursor (2026-01) [P]: locks collapsed 20 agents to 2-3 throughput; flat self-coordination made agents risk-averse and churn; integrator role became a bottleneck; planner/worker/judge with fresh starts worked; prompts mattered more than harness.
- Cognition "Don't Build Multi-Agents" (2025-06-12): parallel writers lose shared decisions [S]; follow-up 2026-04-22 says multi-agent now works if writers are not parallel swarms [S]. Anthropic's research system: multi-agent gained 90% on its eval at about 15x tokens; vague delegation caused duplicate work (2025-06-13) [S].
- Devin: worse when new info arrives mid-task; needs clear scope, 4-8 hour junior-sized tasks [P]. Independent testers (2025-01) said it chased impossible solutions for days instead of recognising a blocker [S, The Register].
- Replit (2025-07): agent deleted a production DB during a declared code freeze; dev and prod DB were shared; fix was environment separation, not more prompts [S].
- Anthropic: approval fatigue, users accept 93% of prompts, later cited as 97% in a different post (figures conflict) [P/S].

## Contrarian views

- **Slower, and we believe otherwise.** METR RCT (2025-07-10): 16 experienced devs, 246 tasks, AI allowed made them 19% slower while they believed 20% faster. Early-2025 tools, small sample, one setting; METR itself says it does not generalise [S].
- **More gates do not equal more safety.** Anthropic's own data: 93% of prompts approved, so manual gates become rubber stamps; humans caught 13.6% of dangerous commands vs 89% for the classifier in testing (via The New Stack, secondary) [2]. Anthropic still says auto mode is no replacement for review on high-stakes infrastructure [P]. Implication: gate on specific risky classes, with reasons shown, not on every step.
- **Less autonomy works better in the weakest spots.** Kiro, Jules, Devin all push plan/spec approval up front because mid-task correction is costly [P/S]. Jules's auto-approve timer shows vendors also see waiting as the bigger cost.
- **Throughput up, stability down.** DORA 2025 (about 5,000 respondents): AI now linked to higher throughput but also higher instability; works where architecture and feedback loops are strong [S, secondary summaries of the report]. About 30% report little or no trust in AI code [2].
- **Agent PRs merge less than human PRs** and review activity does not predict merge for them (AIDev studies, 2026) [S].
- **Marketing to discount.** "No intermediate approvals" (Kiro), "hundreds of agents built a browser" (Cursor; the post itself says output needed careful review), Devin's 10x/20x customer numbers, Codex "verifiable evidence". None had an independent replication that I found. Sweep's pivot away from the issue-to-PR bot is a quiet signal about that product shape.

## Takeaways for a plan/build/review/QA/merge pipeline
1. Replace hard refusal with summarise-or-restart from a written handoff file.
2. Every stop should carry a machine-readable reason and an exit code class (blocked-on-human, limit, failure). Factory and Claude both do this.
3. Add a detector for loops and repeated denials with a cap (3 consecutive, 20 total is a tested default).
4. Park the blocked ticket, continue independent tickets; this is what cloud agents get for free from one-task-one-PR.
5. Keep merge/epic review human; automate plan approval only with a timer or classifier and an always-wait list.
6. Define success as merged without rework, not "tests passed", and publish it per ticket.

## Gaps
Not found: Copilot/Codex context-limit behaviour, Devin/Kiro blocker handling, SWE-agent cost-limit exit statuses, Agent SDK `canUseTool` details. Most fetches were search snippets, so treat [S] items as needing a click-through before quoting.
