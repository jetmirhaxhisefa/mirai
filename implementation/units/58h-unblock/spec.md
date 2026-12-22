---
unit: "58h"
name: unblock
status: "Spec for review; not built, not merged. Scope is Jet's (B2, 2026-12-22: unblock BKT-61 in 1–3 days, then pause BKT-60 until Unit 1). Every other choice is mine and marked as such. No open questions."
roadmap: new fix unit before the rest of BKT-60; source is F242 (findings, PR #260) and design/22 (PR #263), seam 1 only
depends_on: ["55", "56c", "56d", "57"]
---

# Unit 58h: unblock BKT-61

## Why

BKT-61's review stopped twice at the same point: Rex's second lens (edge-cases) was refused before it launched, and the run said only "a step was refused" (F242).

**The cause, now found in the code (~90%):**
1. The ticket's documents are fitted to 31 of the 32 input files a launch may take (`planInputs`, src/agent/inputs.js:338).
2. The review then adds its own files on top: `review.diff`, `review-files.json`, and sometimes 3 more (src/agent/review.js:395–413). Its fitting only shrinks the *changed files* (`slots` goes negative and is clamped to 0); it never takes away a document.
3. So every lens that gets "all the inputs" has 33–36 files, and the launch check refuses it (src/launch/strict.js:1049). The blind hunter passed because it gets the diff only.

The sample app never hit this because its tickets have about 10 documents. Thudos's have 29 + 7 ADRs + 10 context files.

## What changes for you

- **BKT-61 finishes.** Its review runs all lenses; nothing has to be redone (the code is committed on its branch).
- **A refused step says why**, in the session and in `mirai report`, with the rule that refused it and the way forward.
- **No launch is ever refused for size.** A ticket with many documents gets the most relevant ones; the rest are named in `index.json` as "left out", and the agent can ask for one.
- **`mirai report <run id>`** works, as docs/report.md already says.
- **The run's own next step comes first.** The 4 old document approvals in the inbox no longer push it aside (F236's part).

## What 58h builds (rows 58h-1..58h-7)

| # | Row |
|---|---|
| 58h-1 | One input fitter for every launch: documents, step files and changed files share one budget. Required files (ticket, plan, the diff) are never left out; the rest leave by name, lowest priority first. |
| 58h-2 | The 32-file count goes (F231, Jet). The 4 MiB byte budget stays, but the fitter keeps every launch under it, so the launch check never fires on size. The check stays as a backstop that, if hit, is a MIRAI bug with its own stop code. |
| 58h-3 | Every lens gets its own fitted folder (edge-cases, security, intent, tests, conventions), not "all". |
| 58h-4 | A refused stop keeps `why` and the refusing rule's code in the run record; the session's run end and `mirai report` print both, with a `Next:`. |
| 58h-5 | `mirai report <run id>`. |
| 58h-6 | The stop's own way forward is printed before the inbox's waiting documents. |
| 58h-7 | Test: a Thudos-sized fixture, built twice as large (60 documents, 14 ADRs, 20 context files, 50 changed files), assembles inputs for every step and every lens with no agent and no tokens, in CI. It fails on today's main (the BKT-61 reproduction) and passes after. |

## Done when

1. The 58h-7 test fails on main and passes on the branch, in CI.
2. **Rehearsal** on the sample app, real agents: a high-risk ticket in an epic whose documents are copied to Thudos's size runs plan → build → all review lenses → QA → merged into the epic branch, started with `/mirai run <epic>` in a session. Then a forced refusal shows its reason in the session and in `mirai report <run id>`.
3. Full suite green on the Mac and in CI.

## Cost

- Build: about half a day by an agent.
- Rehearsal: about 1–2 hours of real-agent usage.
- Release **0.5.1** after your approve. 58h doesn't touch the cage (sandbox, permissions, red-team cases), so I expect no new red team; if `mirai update` asks for one, it's the 80-minute run.

## Thudos impact

After the release, in the Thudos session: update MIRAI, then `/mirai run BKT-61`. BKT-61 resumes at the review. The rest of BKT-60 stays paused until Unit 1 (B2). The steps come with the release, ready to copy.

## Open questions

None. The scope is B2. The choices in A.1 are mine; tell me if one is wrong.

## Appendix

### A.1 Choices (mine)

- **Priority when files must leave:** ticket, plan, diff, review files (never leave) → ADRs the ticket names → HLD/LLD → the epic → context files → other ADRs → changed files whole, largest first. The order follows what the reviewer is asked to check.
- **Unit 1's "read-only folder" is not in 58h.** It changes how every agent gets context and needs its own red-team pass. 58h fits the pushed bundle so nothing is refused; Unit 1 replaces it.
- **No new stop classes here.** The failure-class list and park-by-default are Unit 1 (design/22, seam 3).

### A.2 Clash check (2026-12-22)

- **P01+P04 (#262):** touches src/proofs and platform paths, not inputs or the review; no overlap.
- **58a (findings F198–F243):** F231 and F242's four fixes move here from 58a. F232 (epic size ask) stays in 58a.
- **Unit 1 (autonomy):** replaces 58h-1's pushed bundle later; 58h-4's stop record is the first piece of its stop record.

### A.3 Two developers

Input fitting is per launch and per laptop; nothing is shared. A colleague's run on Linux uses the same fitter.

### What's logged

Checked against design/13 §2 and design/09 §4.
- **Run record:** a refused stop keeps `why` and `code` (it already had `why`; the report dropped it).
- **Launch record:** `left_out` (name, reason, bytes) per launch, as `index.json` already names them.
- No new journal events.
