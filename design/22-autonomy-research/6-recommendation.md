# 6 — Recommendation: MIRAI autonomy and the BKT-60 blocker

2026-12-21. Based on reports 1–5 plus my own checks of `/Users/jetmir.haxhisefa/Projects/mirai/src` (`launch/strict.js`, `agent/inputs.js`, `agent/review.js`, `review/lenses.js`, `run/queue.js`).

## 1. Verdict on the core design

**The core is sound. Four seams are structurally wrong, and they explain most of the stops.** This is not "a few bugs", and it is not "start over".

**Keep (well supported):**

- **Code owns the pipeline, agents own the work inside a step.** Anthropic, Temporal, 12-factor and bmad-loop ("no LLM in the control loop") all land here (reports 1, 3).
- **Inputs from an approved commit, strict sandbox, signed gates.** No reliable prompt-injection detector exists (report 4), so limiting what an agent can reach is the right defence. None of the reference frameworks has a trust model at all; this is MIRAI's real advantage.
- **Test-first, separate review lenses with a verify pass, human epic merge.** MIRAI's lenses are already close to bmad-method's (blind hunter gets the diff only; findings are re-checked). Every vendor keeps the final merge human.

**Structurally wrong:**

1. **Context is a pushed bundle with a hard size cap that refuses the launch.** `INPUT_LIMITS = 32 files, 4 MiB` (`src/launch/strict.js:63`, enforced at lines 1049–1057 as `bad-inputs`). Four of six lenses take `inputs: (all) => all` (`src/review/lenses.js`). No reference framework and no vendor refuses a launch on input size (reports 1, 2, 3). The cap is not what makes MIRAI safe: the input text already comes from the trusted commit. The cap only limits cost, and it does so by stopping.
2. **Autonomy is a switch on one gate, not a way of running.** It skips plan approval and nothing else. A run ends when tickets wait (F240), each ticket needs its own approval (F239), and any refusal ends the whole run (`GOES_ON` in `src/run/queue.js:39` lists only five ticket-scoped stops).
3. **Failures are listed state by state, not classified.** Anything not on a list becomes a run stop, often with its reason lost on the way up (F242). About 100 of 236 findings are missing or misleading information; about 28 are dead ends (report 5, approximate counts).
4. **Checks were proven at toy size.** Rehearsals pass on a small app; every size-dependent limit is first met on the real project.

**Where the reports are weak or disagree:**

- Report 2 is mostly search snippets and vendor numbers (merge rates 45–78% depending on definition). Use it for direction only.
- Report 4's figures were not checked against the papers. The direction (green tests overstate correctness; LLM review has low precision) is consistent across sources.
- "Park one ticket, continue the rest" is unproven for 19-ticket coding epics (report 3 says so). It is confirmed in bmad-loop's code, and bmad-loop's users are asking for more of it (issue #1096).
- Report 5 calls the small retry caps (2 review rounds, 1 re-plan) structural. Report 4's evidence says the opposite: agents do not notice they are stuck, so small caps on judgment loops are right. My reading: **keep caps on retries, remove caps on inputs, and make every cap end in a ticket park, never a run stop.**
- "Nobody else caps inputs" is partly because nobody else defends inputs. Copy their delivery, not their trust model.
- **The cause of the BKT-61 refusal is "very likely", not proven.** Confirm it before building on it.

## 2. Target design

**Context and trust.** Trust comes from where the text came from and what the agent can reach, never from how many bytes it is.

- Each step gets a small core set (ticket, plan, diff) plus a read-only folder of the approved commit's documents with an index. The agent opens what it needs.
- Each lens gets only what its job needs: edge-cases gets diff, plan and related code, not every document.
- Size becomes a budget, not a wall. Over budget: rank, leave out whole files, name them in the index (this logic already exists in `src/agent/inputs.js:333–345`). Drop the file-count limit; it measures nothing.
- Only if the core set alone is too large: a ticket-level stop that names the sizes and says "split this ticket".

**Failure classes and the recovery ladder.** One closed list, one record per stop: ticket, step, reason code, class, scope, evidence, what was tried, next action, resume command. A stop without a reason fails MIRAI's own tests.

| Class | Example | Who acts |
|---|---|---|
| Passing fault | network, rate limit | MIRAI retries with a wait |
| Agent can fix | test or lint error | the error goes back to the same agent, up to 3 times |
| Needs a fresh look | repeated same failure | a fresh agent, then one re-plan |
| Limit or policy | retry cap, input too large | park the ticket, hold its dependants |
| Human decision | high-risk plan, locked-test edit | park the ticket, hold its dependants |
| Environment | Docker, login, disk, usage window | pause the run, resume by itself when it clears |
| Trust | stale red team, moved trust root | stop the run |

The default for an unknown failure is **park the ticket with its reason**, not end the run.

**Per ticket or per run.** Per ticket: everything about that ticket's content. Per run: environment, usage, trust, and one breaker: three tickets parked with the same reason code means MIRAI has a bug, so stop.

**Who resolves blockers.** In order: MIRAI's code, the same agent, a fresh agent, one re-plan, then the human. No LLM decides the pipeline's flow. At a park, a read-only agent may write a diagnosis and a proposed action into the stop record; it advises, it does not act. The human gets one attention list in the session (and a notification), answers all waiting items in one sitting, and the run picks them up without being restarted.

**What autonomy means.** A per-run mode: "work this epic until every ticket is merged, parked or waiting on me; never end because one ticket waits; give me one report." Human decisions move to the front: approving the ticket set makes the tickets ready; plans are written for the whole epic first, the ones that must wait are approved in one batch, then build, review, QA and merge run unattended. Vendors push approval up front for the same reason (report 2). Risk: an early plan can go stale once earlier tickets are built, so re-check a plan against the code at build start.

**Review.** Keep lenses and the verify pass. Change three things: inputs per lens; run lenses in parallel (they are independent and read-only, so this is free speed); reviews that run tests count more than reviews that only read. A reviewer from another model family is the best-supported improvement (report 4) but is post-MVP.

**Human gates to keep.** Brief/PRD/design/ticket set; high-risk plans (batched); edits to locked tests; new dependencies; protected paths; budget beyond a cap; epic merge; production. Remove: per-ticket ready approval. Per-step approvals carry little information (above 90% "yes", Anthropic's own telemetry, vendor data).

**Confidence.** Built from evidence, never from the agent's own statement (agents that succeed 22% of the time predict 77%, report 4, as reported): tests untouched and green, verified findings, diff size, paths touched. Measured per ticket: merged without a human edit, hands-on minutes, human touches, stops by reason code and scope, stops without a reason (target zero), defects found at epic review.

## 3. Path from today

**(a) Next 1–3 days: unblock BKT-60.**

1. Run input assembly for BKT-61 pass 2 without launching, and print file count and bytes. This confirms or kills the diagnosis.
2. Make the refusal keep its reason up to the session (the message exists at `strict.js:1049`; it is lost above).
3. Give each lens its own inputs and turn overflow into "leave out and name", not "refuse". Remove the file-count limit.
4. Run the same dry assembly for all 19 tickets and every step, to find the next wall before the run does.
5. Resume BKT-61 from review; the build is kept.

This is the first slice of the target design, not a hack. Raising 32 to 64 alone would be safe but would return on the next large ticket.

**(b) Order of the larger changes** (two bundled units, no release mid-ticket):

- Unit 1: stop record with reasons everywhere; context delivery; unknown failures park the ticket; same-reason breaker.
- Unit 2: run mode (58a's three changes: set approval readies tickets, run waits and resumes, per-run flag), plan-first batching, parallel lenses, the metrics above.

**(c) Rehearse at real size.**

- A generated epic with Thudos's shape: 19 tickets, a dependency chain, high-risk tickets, the same number and size of documents, times two.
- A no-token mode that runs all pipeline code up to each launch with a stub agent. It is cheap enough to run in CI.
- One test per limit in report 5's table: at twice Thudos size, the result must be a ticket-level stop with a reason.
- After every pilot finding, the fixture grows to cover that shape.

**(d) Measure and decide.** Keep the checkpoint: 15 judged tickets, pass at 10, rethink at 7. BKT-60 supplies them. Add an early trigger: if the first 5 tickets after Unit 1 produce more than 2 stops whose class is not on the list, stop and rethink then.

## 4. Options

| Option | What | Trade-off |
|---|---|---|
| A. Patch and continue | Raise the cap, fix F239–F242 in 58a as planned | Fastest this week. The same class returns at the next ticket shape; the finding rate has not fallen in 242 rows. |
| **B. Fix the four seams, keep the rest (my pick)** | Section 3. Step (a) now; Unit 1 before more tickets; Unit 2 before the multi-developer step | Roughly 2–3 weeks of work, my estimate, uncertain. Keeps the trust model and everything built. |
| C. Replace the engine | Move to a bmad-loop-style loop with free reading | Loses provenance and signed gates. bmad-loop has its own open bugs of the same kind (#1096, #1106: a high-risk ticket done with zero review). Only if the checkpoint lands at 7 or below. |

Inside B, Jet must choose: **B1** unblock now and build Unit 1 while BKT-61/62 run, or **B2** pause the epic until Unit 1 is in. I pick **B2 for everything after BKT-61**: BKT-61 gives the proof, then Unit 1, then the other 18 tickets become the checkpoint on the fixed design rather than on the old one.

## 5. Confidence

| Recommendation | Confidence | What would change my mind |
|---|---|---|
| Core is sound; four seams are wrong | 80% | Checkpoint at 7/15 or below after Unit 1 |
| The input cap is the BKT-61 cause | 75% | The dry assembly shows under 32 files and 4 MiB |
| Replace the hard cap with per-lens inputs and a budget | 85% | Review quality drops when files are left out (measure it on BKT-61) |
| Unknown failure parks the ticket; run-wide stops only for environment, usage, trust | 80% | Parked tickets hide a shared cause; the breaker is the guard |
| Plan the whole epic first, approve in one batch | 60% | Early plans go stale often enough that re-plans cost more than the waits saved |
| No LLM in control flow; advisory diagnosis only | 75% | Park diagnoses prove right more than about 80% of the time over 20+ parks; then let it act on the low-risk classes |
| Real-size dry rehearsal catches this class | 70% | It catches size and state walls, not agent-quality misses; those still need real tickets |
| Option B over A and C | 75% | Jet's deadline for the multi-developer step is under two weeks; then A now and B straight after |
