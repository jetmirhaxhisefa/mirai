# 42b build notes (working file; delete before the PR is approved)

Blueprint: 65b's commits (`git show 05e4894 3505bf7 e96e190 5c31f94 cb04f1d de6da1a 260eee4 d146e63`).

## Design calls made in the build (mechanical, within the spec)

- `done` stays a *derived* state (machines.js): for an investigation it is derived from a signed
  `investigation_done` journal fact (choice 1's approval, or choice 2's new ticket approved), not
  from a merge. `in-review → dropped` is a new human-only move (choice 3).
- The web launch reuses `mirai-design-research` under the `research` template, with the ticket
  file as its only input (item = the ticket key).
- The code launch: new agent `mirai-investigation` (persona Arlo's research persona), role
  `investigation` (read-only), step `investigation` (standard), template `investigation`:
  read-only base + Write (finding.md only, hook writeOnly), Bash denied, web tools denied,
  mcp `{ tests: base's, log: [] }` (no trace, no lint), field `investigation: { minutes }`.
  Registry key on the agent: `cage = "investigation"` (only that agent may have it).

## Progress

- done: 1 (3bba09a), 2 (3c23687), 3+4 (e39ae82: run + journal + states, T2). Branch pushed.
- the code launch learns its output path from `output.json` (prepareLaunch makes scratch first).
- `documentsAt` exported from src/agent/inputs.js (planInputs finds only story/bug).

## Commit plan

1. template + hook + agent/role/step/models row + S4 floor + trust-root templates list + T3
2. finding lint (investigation template_version 2, sources: web/code/test) + T4
3. src/investigate/run.js (web launch, code launch, write into ticket, commit) + T2
4. machines + derive (done from investigation_done; in-review → dropped) + T5
5. CLI `mirai investigate` (+ `--decide`, 4 choices), `mirai run`/`plan` routing,
   investigationRefusal removed, session list (21f), adapters + T1, T6
6. status + report lines, models + T7
7. red team cases-investigation.js + caseIndex fix + guard test
8. docs (tickets, run, agents, documents, model-tiers) + T8
9. probes test/probes/investigation-probes.js (P1–P3); runner tests + red team (P4)
