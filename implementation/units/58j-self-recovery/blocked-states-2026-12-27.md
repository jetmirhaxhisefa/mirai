# Blocked states: what MIRAI's session can solve, against the reference repos (2026-12-27)

A read-only study by an agent, for Jet's question "is there always a way out for the MIRAI session?". Code read at c701203b. **Jet's yes on 2026-12-27: 1 to 4 are built (cf1665e9, in #275); 5 is built and in its second security check.**

**Answer: no.** Passing faults are covered (one more try by MIRAI, up to 2 new plans, one keyless `retry` per park reason).
The real dead ends are one kind: a fixed check of MIRAI's own refuses valid work (F348, F349, F350), or MIRAI's code throws
(F351, the whole run stops). No key gets past that; it takes a change of MIRAI's code.

**The reference repos:** none has an unattended supervisor that clears a serious stop; bmad-loop's resolve step needs a human. Ideas worth
taking: bmad-loop defers a ticket whose budget is spent so the run goes on, and keeps a crash's traceback; orchestrate drops a
ticket after 2 retries and plans around it. Not taken: bmad-loop's `--adopt-branch` and bmad-tea's waived gate (they skip checks).

**Proposals, smallest first**
1. A park names the retry that is still free, and the missing command or test. About 40 lines, text only.
2. The session's retry counts per cause and per MIRAI build, at most 3 per ticket between the owner's signatures.
3. The same refusal by a fixed check on the retry is marked "likely MIRAI's own check", with a small bundle; no more retries; the epic goes on.
4. An unexpected error inside a ticket's step parks that ticket, not the run; the same error on the next ticket still stops it. Reverses 56b-3/56b-4: Jet's decision.
5. A keyless re-plan from the session with a one-line reason (the largest; needs a red-team case).

**Stays the owner's:** plan, QA and proofs approvals, accept, drop, discard, protected paths, product questions, baseline growth, keys, the red team's verdict (F352).
