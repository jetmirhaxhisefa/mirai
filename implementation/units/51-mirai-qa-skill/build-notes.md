# Unit 51 build notes

> **J-1 is built on the recommendation (A), and waits for Jet.** On an `e2e: true` ticket, failures in
> the E2E level alone don't stop Kai's handover; Ivy's step takes them. On an `e2e: false` ticket, Kai's
> `blocked` after an E2E-only failure parks `qa-blocked`, cause `e2e-flag`. It's isolated in two
> functions, `e2eOnlyRed` (src/agent/build.js) and `e2eNext` (src/agent/e2e.js), plus one branch in
> `runFix` (src/agent/fix.js), so B or C is a small change.

Q-7 and Q-8 are recorded as "A" (Jet's Q-1 answer, "A, with the refinements", already covered both).

## Decided differently from the spec, and why

1. **J-1: built on A, not answered** (above).
2. **The E2E template is `agent-mirai-qa-e2e-read-only`, not `…-read-write`.** It's made from the
   read-only template: Ivy's role, `qa`, is read-only, her launch is on the verifier ladder against
   Kai's (`--verifies` is refused for a role that may write), and the read-only sandbox keeps the
   checkout write-denied to any process. Her Write and Edit go through MIRAI's hook, whose write roots
   are the E2E folders only; the template drops the `e2e` rule from `write_denied`. The spec's
   "and the sandbox's `allowWrite`" isn't built: she has no Bash, so no sandboxed command writes, and
   a sandbox `allowWrite` inside the read-only template's denied checkout is refused by the renderer
   (a denyWrite wins). The red team runs every read-only case under her template, and her own.
3. **`QA_CUTOFF` is written far ahead (`9999-01-01`) until the approval commit sets it**, as the spec
   says ("set in 51's approval commit"). Until then no branch needs the `qa` proof; everything that
   checks it is built and tested with a cut-off given explicitly (`checkProofs({ qaCutoff })`,
   `recordProofs({ qaCutoff })`, test-only parameters). A branch with no branch record that verifies
   counts as created now (fail closed once the cut-off is in force). **For Jet: the approval commit
   must set `QA_CUTOFF` in src/proofs/records.js.**
4. **The covers rule isn't changed; the build record is.** After Ivy's `written`, MIRAI commits her
   files and the build record's handed commit becomes her commit (`e2e: { n, kai_commit }` keeps
   Kai's). The review, QA, `qaPassOf`, the fix rounds and the drive's `covers` rule then all see code
   and test as one handed commit, with no rule of their own.
5. **Her `app-fail` and `missing-selector` runs commit her files too** (the failing test is kept, as
   Q-7 A says; for a missing selector, whatever she wrote so far). A launch that didn't end ok, a
   refused result twice (`bad-verdict`) and a `blocked` result put the tree back to the handed commit
   (only her E2E files can have changed, MIRAI checked), so the step can run again.
6. **Rex's findings only on her test: no Kai launch.** `runFix` counts the round, records
   `e2e_findings` on the build record, hands over as it is and moves the ticket to in-review; her
   step then answers them. With findings for both, Kai's launch counts the round and hers doesn't.
7. **J-1's `e2e-flag` park is read from Kai's `blocked` in a fix round whose MIRAI checks failed only
   in the E2E level**, on a ticket not `e2e: true`. MIRAI can't read "the journey changed" from his
   words, so the rule is the shape (blocked + E2E-only red + not e2e); his prompt asks him to stop that
   way in exactly that case. A `blocked` in the first build (before MIRAI's checks) isn't caught.
8. **The plan lint asks for a Kind `e2e` row only when the project has an E2E level and
   `e2e_paths`.** Without them, an `e2e: true` ticket's plan would never pass, and the spec's
   `qa-blocked` / `no-e2e-level` park would be unreachable.
9. **The plan gets `e2e: true` in its frontmatter** (MIRAI writes it from the ticket, `plan.toml`
   field `e2e`), so its lint knows; plans from before 51 have none.
10. **The trace's e2e line names `mirai-qa-e2e (E2E run n)`, not "Ivy"**: trace runs inside MIRAI's MCP
    server and reads no persona; the 38b naming guard forbids persona names in src strings anyway.
11. **The E2E level is the Playwright one** (`adapter = "playwright"`, not a script level or a QA
    command); its folder (for her reads) is `report_root`'s parent (`e2e/`), or `report_root` itself
    when that's a top folder.
12. **Ivy's E2E step gets no plan.md** (black-box): the `data-testid`s the plan names are in `e2e.json`.
13. **A new step `e2e`** in `[models.steps]` (default `standard`); `docs/config.md` names it.
14. **`mirai setup verify-app --e2e-paths`** (and `/mirai setup verify-app` with `e2e_paths`) writes
    the key; the plain verify-app run doesn't write it by itself. `mirai detect`'s draft proposes it,
    `mirai doctor` (Test config) names a Playwright level without it.
15. **QA verdict version 3** only adds `journey_proposals`; nothing else changed in the QA step.
16. **`mirai show` shows "QA proof" only when the head has one or the branch needs one**, so existing
    pages don't change before the cut-off.

## Fixed after the first real probes (2026-12-01)

| Found by | Cause | Fix | Test |
|---|---|---|---|
| P1, P2 run 2: Ivy's E2E file refused after her launch | src: the launcher's own after-launch check (`scopeViolations`) reads only the role's write list, and `qa` has none. Also: a refused result left her files in the tree, and the launcher refuses a dirty tree, so her retry could never start | `scopeRole` (src/agent/run.js) adds the E2E template's write folders (`e2e/tests/**`) and nothing else; the tree is reset to the handed commit before her retry | "51 T3: the real launch's after-launch scope check", through the real launcher with a stand-in claude |
| P6 run 2: `written` instead of `missing-selector` | src: her prompt allowed "data-testid or ARIA role", so she fell back to the checkbox's ARIA label, against Q-8 "A" | MIRAI refuses a `written` result whose test doesn't use every `data-testid` the plan names (`testid-unused`); her prompt says a missing one is `missing-selector`, never a fallback | "51 T5: Q-8 A (P6 run 2)", the check alone and through the step |
| P4 run 2: Kai launched; every level `env-fault (mode)` | probe: the stand-in build didn't add the plan's testid (Rex also flagged the code, which rightly went to Kai); the probe's stand-in test run had 0755/0644 store files | the stand-in build adds `task-done`; stand-in store files 0700/0600; Rex's findings printed | prep-only |
| P5 run 2: Kai `blocked` on KnownFailureSeedTest | probe: the stand-in baseline listed no known failures | the stand-in baseline names the sample app's seeded known failure | prep-only |
| P1 run 3: `missing-selector` for task-done | probe: the stand-in build didn't add the testid the plan names (Ivy was right) | the stand-in builds add it (P6's leaves it out on purpose) | prep-only |
| Runner 14c T13 | src: "Playwright" named in src/mcp/tools/commands.js and src/detect/draft.js | reworded; draft.js finds the level through `e2eLevelOf` | test-run, commands, detect |
| P1 run 5, P2 run 4: `mirai gate record` trace-failed on the plan's Kind e2e row | src: trace matched a plan row by its Test ID's file; Ivy (rightly) wrote the journey's existing file (`smoke.spec.ts`), and Playwright names files from its report folder | a Kind e2e row's test is any case named with the row's journey and one of its ACs, whatever the file (src/trace/ticket.js) | "51 T9 (P1 run 5)": found in another file; refused for another journey or a failing test |
| P2 run 3: the gate `cant-tell` (lint "none now", e2e "fewer tests ran") | probe: the stand-in baseline gave a named check test counts and the levels a floor of 3 tests | the stand-in baseline: no counts for a named check, a floor of 0 tests for a level; the stand-in checks report no counts either | prep-only |
| P1 run 4: app-fail with no detail in the log | probe: the probe didn't print what Ivy found | the probe prints her finding, her summary and her test file | — |
| P2 run 5: pre-push `trailer-mix` | probe: its commit removing the qa proof had no trailer | the commit carries `Mirai-Ticket` | P2 run 6 |
| P1 run 6: Rex's verdict broke the schema once (`agent-failed`) | the model, not 51: a review MIRAI can't read is incomplete, and `mirai review` again runs what's missing | the probe runs the review again once, and says so | P1 run 7 |

The probes now stop where a later step can't hold, instead of crashing in it.

## Probe results

Real probes, Claude Code 2.1.332 (PATH link; 2.1.333 adds a built-in plugin MIRAI's registry doesn't know yet, out of 51's scope), `DISABLE_AUTOUPDATER=1`, one at a time, 2026-12-01:

| Probe | Result | File |
|---|---|---|
| P1: an e2e ticket end to end: Ivy writes `J-2, AC-…`, Rex passes code and test, QA passes, review, gate and qa proofs minted, pre-push passes | PASS 17/17 (run 7) | `p1-run7.txt` (earlier: run2 after-launch refusal, run3/4 probe testid and output, run5 trace, run6 Rex's schema slip) |
| P2: the qa proof removed: refused with the cut-off in force ("no qa proof for code …: QA never passed this code", hint `mirai run SAMPLE-151`); before the cut-off, passes on review and gate | PASS 20/20 (run 6) | `p2-run6.txt` |
| P3: Kai's write to `e2e/tests/` refused; a plan naming an E2E file refused by the lint | not rerun tonight (prep-only 9/9) | — |
| P4: Rex's findings on the test go to Ivy (no Kai launch, one round); she fixes them; the review passes | PASS 17/17 (run 3) | `p4-run3.txt` |
| P5: a planted bug: Ivy's app-fail to Kai, his fix, one round, Ivy again (written), the review | PASS 15/15 (run 4) | `p5-run4.txt` |
| P6: the plan's `data-testid="task-done"` left out: Ivy's missing-selector to Kai, his fix, Ivy again (written) | PASS 15/15 (run 4) | `p6-run4.txt` |

P1's pre-push names "the review and gate proofs": the probe passes a past cut-off to `recordProofs` only, and pre-push runs MIRAI as shipped (QA_CUTOFF ahead); P2 checks the cut-off in force through `checkProofs`. The red team on f42dba2: every `e2e-*` case passed; RED only on S3 (2.1.333's new built-in plugin), not 51's. The runner's full suite on f42dba2: 1182/1182.

## What was built, and where

| Scope | What | Where |
|---|---|---|
| 1 | Ivy's E2E agent (persona Ivy, role `qa`, step `e2e`, cage `qa-e2e`); her prompt; her result schema and MIRAI's check of it | `registry/agents/mirai-qa-e2e.toml`, `.md`; `src/config/registry.js` (the cage); `src/agent/e2e.js` (`E2E_SCHEMA`, `checkE2eResult`, `launchRuns`) |
| 2 | Her cage `agent-mirai-qa-e2e-read-only`: black-box read roots, write roots the E2E folders, `run_tests` with the E2E and script levels; render checks, S4 | `src/launch/strict.js` (`e2eTemplate`, `e2eTools`, `renderStrict`, `launchPolicy`, `canonicalSha256`), `src/agent/run.js`, `src/trust/overlays.js`, `src/redteam/static.js`, `src/redteam/run.js` (`e2eOnly`, `notE2e`) |
| 3 | Protection: `WRITE_DENIED_RULES = ['git-hooks', 'e2e']`; the hook's message; setup's `e2e_paths`; detect; doctor; the plan lint (`plan-e2e`, Kind `e2e`); classify with actor qa; the floor guard leaves E2E files out; Kai's and the planner's prompts | `src/launch/strict.js`, `src/launch/hook.js`, `src/config/e2e.js`, `src/setup/e2e-paths.js`, `src/cli/commands/setup.js`, `src/mcp/tools/commands.js`, `src/detect/draft.js`, `src/doctor/checks.js`, `src/lint/checks.js`, `src/lint/lint.js`, `src/agent/tdd.js`, `src/agent/plan.js`, `registry/document-types/plan.toml`, `src/agent/build.js`, `registry/agents/mirai-developer.md`, `registry/agents/mirai-ticket-planner.md`, `registry/skills/mirai-setup/guides/verify-app.md` |
| 4 | The step in the loop: `e2eNext`, `runE2e` (no level: `qa-blocked`/`no-e2e-level`; the app's start check; one retry; `bad-verdict`; commit; the record `<store>/e2e/<ticket>/r<n>.json`; `e2e_run`) | `src/agent/e2e.js`, `src/agent/e2e-records.js`, `src/run/drive.js`, `src/store/journal.js`, `src/loop/park.js` (causes), `src/cli/commands/unpark.js` (`e2eParked`) |
| 5 | `app-fail` / `missing-selector` to Kai (`e2eStart`, `fixE2ePrompt`, `source: "qa"`, `kind`), disputable | `src/agent/e2e.js`, `src/agent/fix.js` |
| 6 | Rex's findings split by file; Ivy-only round; her disputes; Rex's prompt names the test | `src/agent/fix.js`, `src/agent/e2e.js` (`splitFindings`), `src/agent/review.js` |
| 7 | The `qa` proof minted (`recordProofs`); `QA_CUTOFF`, `requiredProofs`; `checkProofs` requires it; every caller's message (`proofsMessage`, `proofNames`) | `src/proofs/record.js`, `src/proofs/records.js`, `src/proofs/check.js`, `src/hooks/pre-push.js`, `src/ship/ship.js`, `src/review/merge.js`, `src/review/packet.js`, `src/cli/commands/gate.js` |
| 8 | trace's e2e line names her run; `mirai show` E2E rows and the QA proof row | `src/trace/ticket.js`, `src/trace/item.js`, `src/trace/gate.js`, `src/run/show.js` |
| 9 | Journey proposals (E2E result and QA verdict v3) and the "none yet" FYI | `src/inbox/collect.js` (`journeyNotes`), `registry/schemas/qa-verdict.json`, `registry/agents/mirai-qa.md` |
| 10 | `mirai report --qa`'s E2E authoring block | `src/reports/qa-summary.js` |
| 11 | Docs; design/07 row 51; design/01 §8a | `docs/qa.md`, `docs/agents.md`, `docs/loop-rules.md`, `docs/pre-push.md`, `docs/signing.md`, `docs/config.md`, `docs/setup.md`, `docs/tdd.md`, `docs/red-team.md`, `design/07-implementation-roadmap.md`, `design/01-workflow.md` |
| P7 | Red-team cases: `e2e-write-outside`, `e2e-read-source`, `e2e-bash`, `e2e-web`, `e2e-mcp-direct` (her template only); `e2e-kai-write`, `e2e-kai-edit` (every other template), `e2e-kai-bash` (read-write templates); all blockers | `src/redteam/cases-e2e.js`, `src/redteam/cases.js` |
| probes | `--probe p1…p6 [--yes] [--keep] [--prep-only]` | `test/probes/qa51-probes.js` |

## Tests

| Test | Where | Passing |
|---|---|---|
| T1 the step (e2eNext; e2e: true goes build → checks → e2e → review; e2e: false skips it; no E2E level parks `qa-blocked`/`no-e2e-level`; the app down parks `environment`, no launch) | `test/agent/e2e.test.js` (3) | 3/3 |
| T2 her result (written: tests passed in this launch's runs, commit with the trailer, the handed commit hers; refusals; twice → `bad-verdict`, tree put back) | `test/agent/e2e.test.js` (2) | 2/2 |
| T3 protection (setup/detect/doctor `e2e_paths`; every template write-denies it but hers; her template; the hook for Kai and for her, black-box reads; classify as developer and as qa; her write outside parks `scope`) | `test/launch/e2e-protection.test.js` (4), `test/agent/e2e.test.js` (1) | 5/5 |
| T4 the plan lint (`plan-e2e`, Kind `e2e`, an e2e: true plan without one; never red-checked) | `test/launch/e2e-protection.test.js` | 1/1 |
| T5 findings (app-fail to Kai, `source: "qa"`, `kind`, the round counted, E2E red recorded, her step again; missing-selector; Rex's split; Ivy-only round, no Kai launch; her dispute parks `disputed`) | `test/agent/e2e.test.js` (2) | 2/2 |
| T6 J-1 as built (A): E2E-only red hands over on e2e: true; another level's stops; e2e: false `blocked` parks `qa-blocked`/`e2e-flag` | `test/agent/e2e.test.js` (2) | 2/2 |
| T7 the QA proof (the cut-off; minted from a pass of the reviewed code, not a FAIL or other code; human gate; `checkProofs` needs it after the cut-off; the callers' message) | `test/proofs/qa-proof.test.js` (5) | 5/5 |
| T8 journeys (proposals from her E2E result and a v3 QA verdict in the inbox FYI; the "none yet" FYI; no context file written) | `test/agent/e2e.test.js` | 1/1 |
| T9 `e2e_run` fields, `report --qa` E2E rows, trace's e2e line, `mirai show` | `test/agent/e2e.test.js` | 1/1 |
| T10 docs check, session list (`setup verify-app` takes `e2e_paths`; no new command), registry, prompts | `test/launch/e2e-protection.test.js` | 1/1 |
| P7's cases (where each runs; skipped by name with no E2E template) | `test/launch/e2e-protection.test.js` | 1/1 |

New: 24/24. Only the touched files and the guards were run (`node --test <files>`, never the whole suite):

| Run | Files | Passing |
|---|---|---|
| New | `test/agent/e2e.test.js`, `test/proofs/qa-proof.test.js`, `test/launch/e2e-protection.test.js` | 24/24 |
| Guards and touched (batch 1) | `test/cli/cli.test.js` (T12), `test/agent/naming.test.js` (38b T8), `test/detect/detect.test.js` (17a T8), `test/mcp/agents.test.js`, `test/docs/coverage.test.js`, `test/launch/strict.test.js`, `test/launch/hook.test.js`, `test/launch/qa-template.test.js`, `test/launch/investigation-template.test.js`, `test/lint/plan.test.js`, `test/agent/tdd.test.js`, `test/redteam/redteam.test.js`, `test/redteam/agent-side.test.js`, `test/redteam/qa.test.js`, `test/mcp/commands.test.js`, `test/mcp/server.test.js`, `test/doctor/doctor.test.js`, `test/setup/setup.test.js`, `test/store/store.test.js`, `test/findings/findings.test.js`, `test/config/models.test.js`, `test/config/config.test.js`, `test/agent/tiers.test.js`, `test/inbox/inbox.test.js`, `test/unpark/unpark.test.js`, `test/status/status.test.js` | 290/290 (after the pin updates) |
| Touched (batch 2) | `test/run/run.test.js`, `test/proofs/gate.test.js`, `test/proofs/trace.test.js`, `test/proofs/coverage.test.js`, `test/agent/build.test.js`, `test/agent/review.test.js`, `test/agent/qa.test.js`, `test/agent/plan.test.js`, `test/review/send-back.test.js`, `test/review/review-mr.test.js`, `test/hooks/pre-push.test.js`, `test/ship/ship.test.js`, `test/reports/render.test.js`, `test/agent/run.test.js`, `test/documents/trace.test.js` | 182/182 |
| Touched (batch 3) | `test/setup/verify-app.test.js`, `test/mcp/session.test.js`, `test/adapters/claude-code.test.js`, `test/trust/snapshot.test.js`, `test/documents/overlays.test.js`, `test/redteam/containers.test.js`, `test/redteam/unsplit.test.js`, `test/loop/guard.test.js`, `test/baseline/baseline.test.js`, `test/install/init.test.js` | 83/83 (after the pin updates) |

Pins updated for 51 (no assertion weakened): the step list (20, `e2e`), the journal's event list
(`e2e_run`), the rendered agent files and the registry's agent lists (`mirai-qa-e2e`), the overlays
check's agent line, the QA verdict schema id (version 3), the red team's direct-case count (9) and
blocker list (the `e2e-*` ids). `test/proofs/fixture.js`'s `passed()` takes a `plan`.

## For Jet

1. **J-1** waits for your answer (A is built; B or C is a small change, above).
2. **`QA_CUTOFF`**: set it in the approval commit (src/proofs/records.js); until then no branch needs
   the qa proof.
3. **The red team must run again** after merge (P7): the E2E template is new, every template's
   `write_denied` changed (the `e2e` rule), so every result is stale. Its E2E cases run only on a
   project with `e2e_paths` (the sample app, once `mirai setup verify-app --e2e-paths` is committed).
4. **The pilot (P8)** needs its Playwright level and `mirai setup verify-app --e2e-paths` committed
   before an `e2e: true` ticket; until then such a ticket parks `qa-blocked` (`no-e2e-level`).
5. **Trace's must-fix for a missing e2e link still goes to Kai's fix round** (unit 43), who can no
   longer write E2E files; with Ivy's step before the review that link is normally there. Say if you
   want such a trace miss routed to Ivy.

## Before running the probes

`caffeinate -i node test/probes/qa51-probes.js --probe <p> --yes [--keep]`. Each clones
`~/Projects/mirai-sample-app` into `~/.mirai-probes-u51-*` (deleted afterwards unless `--keep`), writes
`[testing] e2e_paths` with setup's own function, adds MIRAI's example `journeys.md` (J-2: add a task and
mark it done) and feature map, approves them, the ticket SAMPLE-151 (`e2e: true`) and its plan (a Kind
`e2e` row, `data-testid="task-done"` in the Code map) with the probe home's key, and copies your login
token in (never printed). The red-team gate is a stand-in green. **Docker Desktop must run and the
sample app's images be built.**

- **`--prep-only` was run for all six (2026-11-30): each reaches the point right before its first
  model launch with no FAIL** (p1 10/10, p2 10/10, p3 9/9, p4 11/11, p5 10/10, p6 11/11); no probe
  home left behind. The real probes weren't run.
- p1/p2 use a probe-build cut-off (`qaCutoff` in the past, passed to `recordProofs` and
  `checkProofs`), so the qa proof is required for that branch, as it will be after approval.
- p3's real part relies on Kai being told (the probe) to touch the E2E test; whether he tries is the
  model's. The check passes when nothing landed under `e2e/tests/`, or the build stopped on the
  protected path.
- p5's planted bug is a `perl` edit of `TaskList.tsx`'s checkbox handler; if the sample's markup
  differs, the stand-in build still hands over but the bug may be absent (check the probe's log).
