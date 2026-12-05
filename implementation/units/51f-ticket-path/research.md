# Research: the rehearsal's failures in the reference repos (2026-12-05)

From targeted searches of the copies in `~/Projects/mirai-sources/` (commits in
`research/SOURCES.md`), not a full read: "nothing found" means not found by that search.

| Failure | What the repos do |
|---|---|
| Another feature's requirement IDs | BMAD checks a ticket's `covers` against one container's IDs (`bmad-method/skills/method/bmod-method/scripts/tickets.py`); TEA halts on duplicate IDs (`bmad-tea-trace/steps-c/step-01-load-context.md`) |
| Deferred work flagged as a departure | BMAD's plan names later tickets' work under **Never**, with the ref (`bmad-build/step-02-plan.md`) |
| A retry losing evidence | bmad-loop writes the failure reason to a file the repair prompt points to (`engine.py`); pstack gives a fresh retry the prior report and branch (`poteto-mode/SKILL.md`) |
| A rule learned only by refusal | bmad-loop injects its rules into every dev prompt |
| An assumed ticket path | BMAD asks a script for the paths (`tickets.py find`) |
| "QA hasn't run" after a pass | pstack drops an empty Verification section and re-checks verdicts match the patch; nothing assembles it from records |
| A stale checkout after a host merge | nothing found |

## Proposals (Jet decides; none is built beyond what unit 51f already patched)

1. Small: one retry rule for every refused verdict (reason, prior evidence, kept tree). Done for QA
   only; the review's retry has not been checked.
2. Small: each gate's mechanical rules go into the agent's first prompt from the same source the
   gate enforces. Done for QA's surface rule only.
3. New feature: a structured "left to ticket X" record that the plan accepts and the later ticket
   must take up. Today it is prompt text.
