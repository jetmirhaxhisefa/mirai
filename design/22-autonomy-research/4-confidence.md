# Justified confidence in autonomous coding-agent decisions

Method note: web search only (about 10 searches). Figures come from search-result summaries of the sources, not from reading the full papers, so numbers are "as reported" and unverified against the PDFs. Anything I could not find is flagged. Evidence labels: [M] measured, [O] opinion or vendor claim.

## 1. Verification as the source of confidence

- Tests pass does not mean correct [M]. Wang, Pradel, Liu (arXiv 2503.15223) found about 7.8% of "plausible" SWE-bench Verified patches were wrong, inflating resolve rates by about 6 points. SWE-ABS (arXiv 2603.00520) re-ran 11,041 leaderboard patches against strengthened tests and rejected 19.8%. The top agent fell from 78.8% to 62.2%. STING (arXiv 2604.01518) found drops of 4.2 to 9.0 points. SWE-bench+ found 31% of passing patches suspicious for one older agent. The magnitude varies (4 to 17 points), but the direction is consistent. Implication: a green CI run on agent-written or agent-selected tests overstates correctness by roughly 5 to 20%.
- Mutation testing is a better oracle than coverage [M, one company]. Meta ACH (arXiv 2501.12862) tested 10,795 classes. Engineers accepted 73% of 191 generated tests, and about 49% of the useful tests would have been missed by a coverage-only approach. This is one company, with no data on catching agent errors specifically. Still, it supports using mutation score as a gate on locked tests.
- Test-first, property-based tests and TDD for agents: my searches found no solid measured evidence on regression rates. I am treating this as an evidence gap. The reasoning for test-first is that an independent spec exists before the code does. That is [O].
- The risk specific to your setup: if the same agent family writes the tests and the code, "fixes a failing test" can mean "weakens the test". Treat edits to locked tests as a separate, higher-risk decision class.

## 2. LLM-as-judge and multi-agent review

- Precision is the bottleneck [M]. ByteDance BitsAI-CR (arXiv 2501.15134): raw LLM review precision was 16.8%, rising to 57% with a taxonomy and to 67% with a verification filter. OpenCodeReview (arXiv 2608.09290) reported precision of 25 to 38% at 12 to 20% recall, and 7 to 16% precision for some Claude Code review configurations. A 2025 study (arXiv 2505.20206) concluded LLM reviewers are unreliable for fully automated review. Recall is low and false positives are many. This matters for "accept a review": an empty review is weak evidence of correctness.
- Uber uReview blog [M, vendor, scale unclear]: about 75% of comments rated useful and about 65% addressed. The best setup was a separate generator (Claude) and grader (o4-mini). The grader stage plus confidence thresholds was what made the output usable. Human review comments in the same audit were addressed only 51% of the time.
- Self-preference bias [M, contested]. Wataoka et al. and later papers show judges favor their own outputs. A 2026 study (reported in search output) attributes about 90% of the measured effect to evaluator uncertainty, and only 51% of findings survived against a simple baseline. A medical-domain study found hiding model identity removed very little. Long chain-of-thought before the verdict reduced harmful self-preference. Practical reading: the bias is real but moderate. Use a different model family as reviewer. That is cheap, and it is the direction the evidence points.
- Debate [M]. Multi-agent debate does not reliably beat self-consistency or majority voting at equal compute (arXiv 2310.01798, 2311.17371, 2502.08788). Model heterogeneity helps (2502.08788). Prefer independent reviews from different models or lenses, aggregated, over agents arguing with each other.
- LLMs cannot self-correct reasoning without external feedback (arXiv 2310.01798). Reviews grounded in executed tools (tests, linters, running the code) are worth more than reviews that only read.
- Sycophancy toward the author or the plan: I did not find a clean code-review-specific measurement. Treat as a known risk [O] and keep the reviewer's prompt framed as "find defects", not "confirm".

## 3. Confidence and uncertainty signals

- Verbalized confidence is overconfident but somewhat discriminative [M]. arXiv 2512.24661: all tested LLMs were overconfident on coding tasks but mostly separated feasible from infeasible tasks. arXiv 2602.06948 ("Agentic Uncertainty Reveals Agentic Overconfidence"): agents that succeeded 22% of the time predicted 77%. Mid-task confidence drops carried no signal about success. Asking the agent to "find bugs" instead of "verify correctness" cut overconfidence by up to 15 points.
- Models rarely abstain even when abstention is optimal (arXiv 2601.07767). Do not rely on the agent to say "I'm stuck". The harness must enforce it.
- Tool type matters (arXiv 2601.07264): verification tools improve calibration, evidence-gathering tools (search) worsen it.
- Loop and stuck detection: I found no strong measured sources. The robust, harness-side signals are budget-based: repeated identical failures, same test failing N times, no diff progress, token or time budget, and edits that touch the tests. Anthropic's auto mode uses a similar fallback (3 consecutive or 20 total classifier blocks drops to manual approval) [O/vendor].
- Design consequence: derive confidence from observable evidence (tests passing and mutation score, independent reviewer agreement, diff size, paths touched), not from the agent's statement. Use self-report only as a weak tiebreaker, and calibrate it on your own history (a log of agent confidence against later human verdict).

## 4. Risk tiering

- Meta Diff Risk Score (engineering.fb.com Aug 2025; ICSE 2025 paper arXiv 2410.06351): a fine-tuned Llama predicts the chance a diff causes a production incident, and Meta says it helped eliminate major code freezes. A later ESEM 2026 paper found the code-trained DRS has limited power on config diffs, and gave an example of a one-file config change to a critical service scored low. Lesson: model-based risk scores are blind to blast radius. Combine them with path and service criticality.
- Meta Agents Rule of Two (Oct 2025) [O, widely endorsed]: in one session an agent should have at most two of (untrusted input, access to sensitive data or systems, ability to change state or communicate externally). Simon Willison's "lethal trifecta" is the related concept. Willison disputes that untrusted input plus state change is safe.
- Google, Stripe, Shopify: I found no published auto-merge risk-scoring details in this pass. This is a gap, not evidence that nothing exists. Uber and Meta are the only primary sources above.
- Practical tiering inputs that are standard engineering practice [O]: protected paths (auth, payments, migrations, CI config, the framework's own test locks), diff size, reversibility (a revert is one commit), blast radius (merge into an epic branch is reversible, so it gets a lower bar than a release), and whether tests were modified in the same diff.

## 5. Human oversight that scales

- Approval fatigue is measured by Anthropic [M, vendor, own telemetry]: users accepted 93% of permission prompts (original auto-mode research) and later 97% (default-mode announcement). The inference that humans stop reading is Anthropic's, not proven per decision. Sample sizes were not given in what I saw. Auto mode replaced prompts with classifiers and falls back to manual after repeated blocks.
- The takeaway for your design is that per-step human approval has a base rate of "yes" above 90%, so it carries little information. Use a few gates that carry real information instead.
- Uber's audit [M, vendor]: human review comments were addressed only 51% of the time, so human review is not a gold standard either.
- Suggested oversight patterns [O, no controlled evidence found]: approve intent (epic goal and acceptance tests) rather than each step. Sample a fixed percentage of auto-merged tickets for deep audit, with a higher sample rate for riskier tiers. Batch approvals into one review of the epic. Track these metrics: escape rate (defects found after auto-accept), rework rate (reopened tickets), human edit distance on agent output, false-block rate, and agreement between the agent's confidence and the audit verdict. I found no published thresholds, so set your own from a pilot.
- Rubber-stamp control: seed known-bad items (canary defects) into the audit sample and measure whether the reviewer catches them. This is a standard technique, but I have no source quoted for it here.

## 6. Prompt injection and reading project files

- No reliable detector exists [M]: Meta's paper evaluated 12 published defenses under adaptive attacks and found them breakable (as summarized by Willison, Nov 2025). Prompt injection is unsolved.
- Therefore control capabilities, not inputs. Apply the Rule of Two. A reading agent with untrusted files in context gets no network egress, no secrets, and write access only to its worktree. Anything with secrets or egress must not read untrusted content.
- CaMeL (Google DeepMind) uses a deterministic policy layer outside the model to decide which actions run. It is a research design, with no mainstream production harness adopting it as far as I found.
- Practical measures [O]: treat repo files as data, label them as untrusted in prompts, strip or flag instruction-like text only as a weak extra layer, and run the reviewer and the builder with different privileges. Hard input caps are not needed for safety. Privilege separation, sandboxing and egress control do the actual work. A size cap only limits cost.

## Decision implications for your framework

| Decision | Autonomous? | Evidence needed |
|---|---|---|
| Fix a failing test (code change) | Yes | Test not edited, same test now green, no other test newly red, mutation or diff check |
| Fix a failing test by editing the test | No, escalate | Weakening tests is the main failure mode (section 1) |
| Accept a review | Only with independence | Reviewer is a different model family, grounded in executed tools. "No findings" is weak (precision/recall low) |
| Approve a plan | Low-risk tier only | Plan stays within protected-path and size limits, and a different-model critic agrees |
| Re-plan | Once, then escalate | Count attempts. Agents do not self-report being stuck |
| Skip a blocker | No by default | Skipped scope is a silent escape. Log it and surface it to the epic review |
| Merge into epic branch | Yes (reversible) | All gates green, audit sample applies |

Main caveats: most precision and recall numbers come from academic benchmarks or vendor blogs with undisclosed sample sizes. Test-first, loop detection, and Google, Stripe and Shopify practice were not covered by what I found. Calibrate every threshold on your own pilot data.

## Sources
- https://arxiv.org/abs/2503.15223 (Are Solved Issues in SWE-bench Really Solved Correctly)
- https://arxiv.org/html/2603.00520v1 (SWE-ABS)
- https://arxiv.org/pdf/2604.01518 (STING)
- https://arxiv.org/html/2501.12862v1 (Meta ACH mutation-guided test generation)
- https://arxiv.org/pdf/2501.15134 (BitsAI-CR)
- https://arxiv.org/pdf/2608.09290 (OpenCodeReview)
- https://arxiv.org/html/2505.20206v1 (Evaluating LLMs for Code Review)
- https://www.uber.com/blog/ureview/ (Uber uReview)
- https://arxiv.org/html/2504.03846v3 and https://arxiv.org/pdf/2506.02592 (self-preference in LLM judges)
- https://arxiv.org/pdf/2310.01798, https://arxiv.org/html/2311.17371v3, https://arxiv.org/html/2502.08788v3 (self-correction and debate)
- https://arxiv.org/html/2512.24661, https://arxiv.org/html/2602.06948, https://arxiv.org/html/2601.07767, https://arxiv.org/pdf/2601.07264 (confidence and calibration)
- https://engineering.fb.com/2025/08/06/developer-tools/diff-risk-score-drs-ai-risk-aware-software-development-meta/ and https://arxiv.org/html/2410.06351v1 (Meta DRS)
- https://ai.meta.com/blog/practical-ai-agent-security/ and https://simonwillison.net/2025/Nov/2/new-prompt-injection-papers/ (Rule of Two, prompt injection)
- https://anthropic.com/engineering/claude-code-auto-mode (approval rates, auto mode)
