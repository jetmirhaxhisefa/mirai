# 3 — Orchestration patterns for long unattended agent pipelines

Labels: **[WS]** = well supported (2+ independent primary sources agree). **[SP]** = speculative (one source, or my own inference).

## 1. Orchestrator styles

| Style | Reliability over long runs | Where it breaks |
|---|---|---|
| Deterministic state machine (code owns control flow) | Predictable, replayable, testable. Anthropic: "workflows offer predictability and consistency" for well-defined tasks [A1]. 12-factor: "Own your control flow" [H]. Temporal: "Workflow code owns ordering and coordination", activities do the work [T2]. | Every unknown case becomes a hard stop unless the code has a branch for it. |
| LLM orchestrator | Handles new situations. Anthropic's research system lets the lead agent plan and create subagents [A3]. | "Agents are stateful and errors compound" [A3]. MAST finds most multi-agent failures come from system design (spec issues, inter-agent misalignment, weak verification), not the model itself [M]. |
| Hybrid (code owns the phases, gates and persistence; agents own the work inside a phase and their own recovery) | What Anthropic actually ships: "deterministic safeguards like retry logic and regular checkpoints" plus "letting the agent know when a tool is failing and letting it adapt" [A3]. Long-running harness: code sets up the init step, a progress file and git; agents work one feature at a time [A4]. Planner → generator → evaluator, joined by files [A5]. | Needs a clear contract for when the agent decides and when code decides. |

**Recommendation [WS]:** keep the deterministic outer machine (phases, merge gates, persistence), but give each phase a recovery budget inside the agent before the outer machine sees a failure. Anthropic [A1, A3], 12-factor [H] and Temporal [T2] all land on this split.

**Corollary [WS within Anthropic, SP elsewhere]:** "Every component in a harness encodes an assumption about what the model can't do on its own." Anthropic removed context resets, sprints and per-sprint evaluation as models got better [A5]. Review every gate against the current model.

## 2. Failure handling

**Classify before routing [WS].** Temporal splits retryable from non-retryable failures. It also separates *execution failure* (crash, timeout, bad output) from *structurally valid but unaccepted* results (round limit reached): "Accepted and unresolved results must not be treated as equivalent" [T1, T2]. A retry policy "cannot say 'this scan is still useful if A–D succeed but E fails'". That join policy belongs to the application [T2]. Pydantic AI's Temporal integration marks UsageLimitExceeded and UnexpectedModelBehavior as non-retryable [T3]. **An input cap being exceeded is a non-retryable *policy* failure for that one item. It is not a run failure.**

Routing ladder, from cheapest to most expensive:

1. **Transient errors (network, rate limit):** retry with backoff and a cap [WS: T1, A3].
2. **Tool or validation error:** feed a short summary of the error back to the *same* agent and let it fix itself. 12-factor Factor 9: "add it to the context window and try again", with a counter of about 3 consecutive errors that resets on success [H]. CrewAI guardrails do the same: the error goes back to the agent, up to `guardrail_max_retries` (default 3) [C]. Anthropic: telling the agent the tool is failing "works surprisingly well" [A3]. [WS]
3. **Separate evaluator or fixer:** Anthropic found that "tuning a standalone evaluator to be skeptical" is far easier than making a generator critique itself. A failed criterion sends specific feedback back to the generator [A5]. MetaGPT's executable feedback (run and debug the code) raised MBPP by 5.4 points [MG]. [WS]
4. **Re-plan:** when the spec or the locked test is wrong. Supported by Anthropic's planner role [A5]; the trigger rules are [SP].
5. **Park the item and continue the queue:** Temporal's partial-failure model keeps finished work and marks the rest unresolved [T2]. Taskmaster's "ready" count leaves out blocked and deferred tasks [TM]. Kiro runs independent tasks in dependency waves [K]. **Nobody publishes this for 15–20 ticket coding epics, so park-and-continue for coding epics is [SP] by analogy. The pattern underneath it is [WS].**
6. **Circuit breaker:** stop when N items fail with the *same* reason code, or the budget runs out. Ralph's `--max-iterations` [R2] and Anthropic's "stopping conditions (such as a maximum number of iterations)" [A1] are per-loop caps. A cross-item breaker is [SP].
7. **Escalate to a human:** "Hitting some consecutive-error-threshold might be a great place to escalate to a human" [H]. OpenAI's guide gives two triggers: a failure threshold is exceeded, or the action is high-risk or irreversible [O2, read via secondary summaries]. [WS]

**What travels with a failure [WS: H, T2, A5; exact schema SP]:** item id, phase, reason code (from a closed list), retryable flag, attempt count, short error text, pointers to evidence (log path, commit SHA, test output), what was already tried, and the next action proposed. Temporal adds a warning: the non-retryable flag is lost if the error gets re-wrapped [T1]. Classification has to survive every layer.

## 3. Human-in-the-loop

- **Pause state durably, resume by id [WS].** In LangGraph, `interrupt()` saves state through the checkpointer and waits until it gets `Command(resume=…)`, keyed by `thread_id`. Several pending interrupts can be resumed at once with a map from interrupt id to answer [L1]. 12-factor Factor 6 says Launch/Pause/Resume should be simple APIs, and Factor 7 says the agent contacts humans through a tool call [H]. AutoGen's `HandoffTermination` pauses for user input when a handoff happens [AG].
- **Pause one branch, not the whole run:** LangGraph's official docs confirm that parallel interrupts can be pending together. I found *no* official confirmation that sibling branches keep running while one waits, and a forum post says the whole graph stops [L1, L2]. To get per-item pauses, **model each ticket as its own thread or workflow**: one Temporal workflow or LangGraph thread per ticket, plus a parent epic. That way one waiting gate parks only its ticket. [SP as applied, but the per-workflow isolation underneath is WS in Temporal.]
- **Resume semantics:** a LangGraph node *re-runs from the start* on resume, so side effects before `interrupt()` must be idempotent [L1]. Temporal: an external write "can still run twice", so use stable business keys [T2]. [WS]
- **Batch the questions:** the multi-interrupt resume map [L1] supports it technically. The UX claim that one morning report beats many pings is [SP]. Anthropic and OpenAI only say to pause "at checkpoints or when encountering blockers" [A1] and to gate high-risk actions [O2].

## 4. Context delivery and security

- **Hybrid wins [WS].** Anthropic: "the most effective agents might employ a hybrid strategy". In Claude Code, CLAUDE.md is loaded up front and glob/grep load the rest just in time [A2]. Subagents return a distilled summary of 1–2k tokens [A2, A3]. The agent writes notes and progress files outside its context [A2, A4].
- **Compaction or reset instead of hard caps [WS].** Compaction trades recall for precision. Clearing old tool results is the lightest form [A2]. Resets give a clean slate but need a good handoff file [A5]. Anthropic saves the plan to memory because context past 200k gets truncated [A3]. None of these sources puts a hard *input-size* cap on a phase. Their answer to size is summarise, store outside, and hand off.
- **Security without hard caps [WS].** Willison's lethal trifecta: private data + untrusted content + a way to send data out = exfiltration risk [W]. Break one leg. Anthropic's sandbox uses filesystem isolation (writes only in the working directory) plus a network proxy with an allowlist. It cut permission prompts by 84%, and "both are needed" [S]. Willison: give agents only non-production credentials with spending limits [W]. Other options: read-only snapshots and trusted-commit inputs (pin the inputs to a SHA the human approved), plus tool guardrails on each call (OpenAI tool input/output guardrails [O1]). A size cap is a weak proxy for trust. **Trust should follow where the input came from (an approved commit, a sandbox boundary), not how many bytes it is** [SP as a direct claim; built from W, S, O1].

## 5. Observability: stops that explain themselves

- "Adding full production tracing let us diagnose why agents failed" [A3]. [WS]
- Claude Code hooks carry the reason by design. `permissionDecision: "deny"` comes with a `permissionDecisionReason` shown to Claude. `continue:false` comes with `stopReason`. Stop hooks block with `decision:"block"` plus a `reason` [CC]. OpenAI tripwire exceptions carry a `guardrail_result` that names the guardrail that tripped [O1]. **Pattern [WS]: every block or stop is a typed event with a reason field. A stop without a reason is a bug.**
- Recommended stop record [SP schema]: `{run_id, item_id, phase, gate, reason_code, retryable, scope: item|epic|run, evidence[], next_action, resume_cmd}`. Write one line to a run log and show the same line to the human.

## 6. Anti-patterns (cited)

| Anti-pattern | Evidence | Support |
|---|---|---|
| All-or-nothing stop on one item | Temporal: partial results must be kept and the join policy made explicit [T2]. Anthropic built systems that "resume from where the agent was" instead of restarting [A3]. | WS |
| Silent or reasonless stops | Tracing was needed to fix failures [A3]. Hooks and guardrails always carry reasons [CC, O1]. Re-wrapping errors loses their class [T1]. | WS |
| Treating every failure as retryable, or none as retryable | Temporal: use non-retryable "sparingly", only when retrying is guaranteed futile [T1]. | WS |
| No iteration or budget cap | Ralph's max-iterations is the safety valve [R2]. Anthropic's stopping conditions [A1]. Cost worries in coverage [R1]. | WS |
| Self-grading | Generators "praise their own work" [A5]. MAST lists incomplete or incorrect verification as a top category [M]. | WS |
| Gates that encode stale model limits | "Every component… encodes an assumption" [A5]. | WS (one company, several posts) |
| Too many hard gates | Inferred from [A1] "simplest solution… only increase complexity when needed" and [A5]. I found no quantitative study. | SP |
| Running guardrails in parallel when side effects matter | OpenAI: in parallel mode the agent "may have already… executed tools before being cancelled" [O1]. | WS (one vendor, documented) |

## Sources
- [A1] https://www.anthropic.com/engineering/building-effective-agents
- [A2] https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
- [A3] https://www.anthropic.com/engineering/multi-agent-research-system
- [A4] https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents
- [A5] https://www.anthropic.com/engineering/harness-design-long-running-apps
- [S] https://www.anthropic.com/engineering/claude-code-sandboxing
- [CC] https://code.claude.com/docs/en/hooks
- [H] https://github.com/humanlayer/12-factor-agents (factor-09-compact-errors.md)
- [T1] https://docs.temporal.io/best-practices/error-handling
- [T2] https://temporal.io/blog/durable-execution-means-deciding-what-survives-failure
- [T3] https://pydantic.dev/docs/ai/integrations/durable_execution/temporal/
- [L1] https://docs.langchain.com/oss/python/langgraph/interrupts
- [L2] https://forum.langchain.com/t/how-to-partially-stop-the-langgraph-workflow/4239
- [O1] https://openai.github.io/openai-agents-python/guardrails/
- [O2] https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf (escalation wording read via secondary summaries)
- [AG] https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/tutorial/termination.html
- [C] https://docs.crewai.com/en/concepts/tasks
- [M] https://arxiv.org/abs/2503.13657 (MAST)
- [MG] https://arxiv.org/abs/2308.00352 (MetaGPT)
- [R1] https://www.thoughtworks.com/en-us/radar/techniques/ralph-loop
- [R2] https://claude.com/plugins/ralph-loop ; https://deepwiki.com/anthropics/claude-code/4.5-ralph-wiggum-plugin
- [TM] https://unpkg.com/task-master-ai@0.43.0/CHANGELOG.md ; [K] https://kiro.dev/docs/specs/
- [W] https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/

Gaps: ChatDev, AG2's newer APIs and spec-kit failure handling were not researched in depth. Spec-kit has no blocked or deferred task state.
