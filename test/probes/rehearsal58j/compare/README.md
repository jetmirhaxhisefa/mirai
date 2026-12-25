# The comparison, only if the proof fails

A.5: six tickets are built twice from the same commit, once by MIRAI and once by a very thin version,
and four numbers are compared: manual steps, wrong work, minutes, launches. Then Jet decides. Nothing is
added to MIRAI before that.

**Which six.** `pickSix` (shape.mjs), written before the proof: the first ticket, one high-risk, two that
prove the API, two with screens, each the earliest whose `after` is picked already. The sitting writes the
result into freeze.json (`compare`). When it is null, this folder's six are used: a small feature of their
own (SAMPLE-801 to 806: two high-risk, screens, endpoints, ownership, a scheduled job). The tickets and the
epic pass today's lint. `prd.md` is only their shared requirement text and doesn't pass as a PRD, so each
ticket is approved by itself, as in the 58i rehearsal.

**The same for both:** the start commit, the ticket texts and requirements, Claude Code 2.1.339, the models,
an empty machine, the stand-in's rules and answer sheet, the reader (`quality/reader.md`) and `quality.mjs`'s
judgement. The reader isn't told which version built what. MIRAI runs first in one home, the thin version in
another; never side by side.

**The thin version** (not built here; the spec leaves it out of the unit's estimate): for each ticket in
`after` order one planner launch, one builder launch in Claude Code's own sandbox with no network and no
token, the project's tests, one reviewer, one QA on the running app, and one fix round for whatever they
found. Then the next ticket. No lint, gates, records, parks or retries. A ticket that still fails is left,
and that is its result. It needs a home and an app copy of its own, and it never pushes.
