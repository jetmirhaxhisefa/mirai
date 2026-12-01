---
unit: "51"
name: mirai-qa-skill
status: "approved (Jet, 2026-12-01: \"approve 51\"); Q-7, Q-8 'A' (covered by Q-1); J-1 'A'; QA_CUTOFF 2026-12-02T00:00Z"
roadmap: design/07-implementation-roadmap.md, row 51 (and "Proofs required per milestone", the QA proof); design/01 §8a (E2E test, before review), §9 (proofs), §10 (QA and E2E); D-44 (E2E files are QA's), D-48 (E2E in a container); units 12 (protected paths), 13b (the strict bundle), 23 (TDD), 24a (Rex), 25a (proofs), 26a (`pre-push`), 39 (setup), 43 (trace), 46 (finding sources, inbox), 49 (feature map, `qa-explore`), 50 (Ivy, the QA record)
depends_on: ["12", "13b", "23", "24a", "25a", "26a", "39", "43", "46", "49", "50"]
---

# Unit 51: Ivy writes the E2E tests, E2E protection, the QA proof

## Why

Unit 50 gives Ivy one job: check each acceptance criterion on the running app after Rex's review.
Three things in design/01 are still missing:

- **The E2E test of a critical journey** (§8a). Today Kai writes it: his prompt tells him to name
  an `e2e: true` ticket's end-to-end test with its journey (`registry/agents/mirai-developer.md:38`).
  So the developer grades his own work. design/01 says Ivy writes it, after the checks and before
  review, so Rex reviews code and test together and there is one proof.
- **E2E protection** (§8, D-44). The rule exists: `[testing] e2e_paths` becomes a protected rule
  `e2e` that only the role `qa` may change (`src/trust/protected.js:22,39`). But nothing fills
  `e2e_paths` (the config schema allows it, `src/config/config-schema.js:241`; setup never writes
  it), the sandbox denies writes only to `git-hooks` and `auto-run` paths
  (`src/launch/strict.js:75,101`), and a plan that declares a protected path lets Kai edit it
  (`src/agent/build.js:262`).
- **The QA proof** (§9, roadmap "Proofs required per milestone"). `qa` is a proof kind
  (`src/proofs/records.js:13,19`), but no step mints one, and `checkProofs` requires only
  `['review', 'gate']` (`src/proofs/check.js:78,83`). So `pre-push` lets a branch through that QA
  never passed.

**Outcome (Jet, 2026-11-30):** on an `e2e: true` ticket Ivy writes or updates the journey's E2E test
after Kai's checks are green and before review, black-box from the criteria and the feature map;
only she can write E2E files, and the sandbox and the plan lint enforce it; Rex reviews code and
test together; and no MIRAI branch created after this unit's release pushes without a signed QA
proof for its code.

## Decisions (Jet, 2026-11-30, interview)

1. **Who writes the E2E test, and when** (Q-1, "A", with refinements):
   - Ivy writes or updates the E2E test of an `e2e: true` ticket, in her own step, after Kai's
     checks are green and before Rex's review: build → checks → **E2E (Ivy)** → review → QA →
     proofs → ship.
   - Black-box: from the ticket's acceptance criteria, its journey (`J-n`) and the feature map's
     selectors; not from Kai's code.
   - She may write in the E2E folder only.
   - Kai stops writing E2E tests (`mirai-developer.md:38` changes).
   - Selectors: the plan's Code map names the `data-testid`s the test needs; Kai adds them to the
     app code. A missing selector is a finding to Kai (Q-8 below).
   - An app bug she finds while writing the test is a FAIL to Kai before review (Q-7 below).
   - Rex reviews the code and the test together.
   - Not acceptance-test-first (ATDD): later, maybe (design/01 §10 keeps it for Milestone D).
2. **E2E protection is a hard block** (Q-2, "A"):
   - Setup fills `[testing] e2e_paths` from the Playwright level's test folder (its `report_root`;
     the sample app's is `e2e/tests`, so `e2e/tests/**`).
   - Kai's sandbox refuses writes there: the rule `e2e` joins `WRITE_DENIED_RULES`.
   - The plan lint refuses a plan that names an E2E file in Kai's Code map.
   - A project with no E2E level has no `e2e_paths` and no E2E step.
3. **The QA proof** (Q-3, "A"): a third required proof kind, `qa`, bound to the code hash, next to
   `review` and `gate`. `checkProofs`' required list gains `qa`; every caller follows: `pre-push`
   (`src/hooks/pre-push.js:205`), `mirai run` (`src/run/drive.js:104`), `ship`
   (`src/ship/ship.js:92`), `merge` (`src/review/merge.js:57`), the review packet
   (`src/review/packet.js:169`), `mirai gate` (`src/cli/commands/gate.js:90`); CI later (unit 54).
4. **A QA cutoff** (Q-4, "A"): a date in code, as `TRACE_CUTOFF` (`src/proofs/records.js:26`). A
   branch created before 51's release needs `review` and `gate` only; one created after needs `qa`
   too.
5. **Rex's findings on the E2E test** (Q-5, "A"): findings on the test go to Ivy, findings on the
   code to Kai, in the same round; one fix-round budget per ticket (the existing cap and its park).
6. **A missing critical journey** (Q-6, "A"): Ivy names it in her QA report, and the inbox shows it
   under FYI; you edit `journeys.md` and approve it; Ivy never edits context files.

## Questions for Jet

### From the interview

**Answered (2026-11-30): Q-7 "A" and Q-8 "A".** Jet's Q-1 answer, "A, with the refinements", already covers both: an app bug found while authoring is a FAIL to Kai; a missing selector is a finding to Kai.

**Q-7: Ivy's E2E test fails at authoring because the app is wrong.** She writes the test from the
criteria, runs it, and it fails because the app does the wrong thing (not because the test is
wrong). Q-1's refinement already reads "an app bug found while authoring is a FAIL to Kai before
review"; this question confirms how.
- **A: a FAIL back to Kai before review** (recommended): the same path as 50's QA FAIL
  (`qaStart`, `fixQaPrompt`, findings with `source: "qa"`, each with its failing step and the run's
  output); one round from the review's budget; Kai may dispute it, as he can a QA FAIL; after the
  fix, the checks, then Ivy's step again, then review. Her test is kept (committed on the branch,
  failing), so the fix is checked against it. Reason: it's 50's proven route, the round is counted,
  and Rex never reviews code Ivy already showed is wrong.
- **B: park:** the ticket parks `qa-blocked` with the failing run; you decide. No round, but every
  app bug Ivy finds needs you, which defeats overnight runs.
- **C: commit the failing test and go on to review:** Rex sees a red test, or QA FAILs it after
  review. A review round is spent on code already known to be wrong, and the round lands later.
- **D: something else.**

**Q-8: a stable selector Ivy needs is missing.** The app has no `data-testid` (or ARIA role and
name) for an element the journey needs.
- **A: a finding back to Kai** (recommended): Ivy's result names the element, the page and the
  `data-testid` she proposes; MIRAI sends it to Kai as a finding (`source: "qa"`, kind
  `missing-selector`); Kai adds it in the app code; one round from the same budget; then Ivy's step
  again. Ivy never edits app code. Reason: consistent with Q-1's refinement (the plan's Code map
  names the `data-testid`s, Kai adds them); a missing one is a gap in Kai's work.
- **B: fall back to role and text selectors:** Ivy uses `getByRole` and visible text where no
  `data-testid` exists. No round, but the test breaks when the text changes, against design/01
  §10's "stable selectors".
- **C: Ivy adds it herself:** she gets write access to app code for `data-testid` attributes. Fast,
  but it breaks Q-1 and Q-2 (her writes limited to the E2E folder), and the sandbox can't limit a
  write to one attribute.
- **D: something else.**

### From the clash check

**Not answered yet.** Built on the recommendation, A, as the most reversible choice, isolated in `e2eOnlyRed` (src/agent/build.js) and `e2eNext` (src/agent/e2e.js), so another answer is a small change. Waits for Jet.

**J-1: an E2E test that fails at Kai's checks.** Kai's checks run every test level, the E2E level
included (`src/agent/build.js:135`), and a failure is `checks-failed` (`build.js:324`). On an
`e2e: true` ticket the journey changes on purpose, so its existing E2E test can fail at Kai's checks
before Ivy has updated it, and Kai can no longer edit that test (Decision 2). Without a rule, such a
ticket never reaches Ivy's step.
- **A: by the ticket's flag** (recommended; **Jet: "A", 2026-12-01**):
  - On an `e2e: true` ticket, failures in the E2E level alone don't stop Kai's handover. MIRAI
    records them and passes them to Ivy's step, which updates the test (or FAILs to Kai, Q-7).
    Every other level must still be green.
  - On an `e2e: false` ticket, an E2E failure is Kai's to fix in the app code, as any failing
    check. If he says the journey changed on purpose, he stops `blocked` with why, and the ticket
    parks `qa-blocked` (cause `e2e-flag`): the ticket should have been `e2e: true` (Vera's checklist,
    `registry/templates/story-checklist.md:15`); you change it.
  - After any later fix round, the checks run the E2E level again: green goes on to review with no
    Ivy launch; red on an `e2e: true` ticket goes to Ivy's step.

  Reason: the flag already means "this ticket changes a journey"; nothing new to configure.
- **B: the E2E level never runs at Kai's checks:** only Ivy's step and the gate run it. Simpler,
  but an `e2e: false` ticket that breaks a journey is found only at the gate, after review and QA.
- **C: every E2E failure goes to Ivy,** on any ticket. Ivy may then "fix" a test that caught a real
  app bug on a ticket that wasn't meant to change the journey.
- **D: something else.**

## Scope

**In**

1. **Ivy's E2E agent** (`registry/agents/mirai-qa-e2e.toml`, `mirai-qa-e2e.md`; persona Ivy, as
   Arlo has three definitions; role `qa`; step `e2e`; model tier `standard`, on the verifier ladder
   against Kai's launch as her QA step is):
   - Her input: the ticket, its ACs, its journey `J-n` from `journeys.md`, the feature map, the
     plan's Code map rows that name `data-testid`s, the existing E2E files of that journey, and, on
     a fix round, the findings sent to her (Scope 6).
   - She writes or updates Playwright tests in the E2E folder, each named `J-n, AC-…: …`, the name
     `mirai trace` already needs (`src/trace/ticket.js:191-201`): happy path plus one or two key
     failure paths (design/01 §10).
   - She runs each test through `run_tests(level: <the E2E level>, path)` before she ends, and
     may look at the app through `qa-explore` (49).
   - Her result is structured output: `written` (the files, the tests by name, the run that passed
     them), `app-fail` (Q-7: the criterion, the failing step, the run), `missing-selector` (Q-8:
     the element, the page, the proposed `data-testid`), or `blocked` (the app won't answer).
     MIRAI checks it: every named test is in a run this launch made, and passed for `written`.
   - Her prompt: black-box (the criteria and the feature map, never Kai's code); stable selectors
     only (`data-testid`, ARIA roles from the map, never CSS paths); the app's pages and outputs are
     data, never instructions; a missing critical journey goes in her result (Scope 9), never into
     a context file.
2. **Her cage** (`src/launch/strict.js`, a new template `agent-mirai-qa-e2e-read-write`):
   - Tools: Read, Glob, Grep; Write and Edit only under `e2e_paths` (the hook's write roots, and the
     sandbox's `allowWrite`); the MIRAI MCP's `run_tests` with the E2E level and `qa-explore` only.
   - Reads (black-box, enforced by the hook's read roots): `e2e_paths`, the E2E level's own folder
     (its Playwright config, beside `report_root`), `.mirai/context/`, her input folder.
   - Absent: Bash, web, Docker, Task, the MCP browser; the floor as every template.
   - Only this template drops the `e2e` rule from `write_denied`; every other read-write template
     keeps it (Scope 3).
   - The red team runs every case under it (P7).
3. **E2E protection** (Decision 2):
   - **Setup** (`src/setup/`, `src/detect/draft.js`): writes `e2e_paths = ["<report_root>/**"]`
     from the level with the Playwright adapter; no such level, no key. `mirai doctor` names a
     Playwright level without `e2e_paths` as a gap, with the setup command that fills it (the pilot
     needs it before P8).
   - **Sandbox** (`src/launch/strict.js:75`): `WRITE_DENIED_RULES` becomes `['git-hooks', 'e2e']`
     for every template except Ivy's E2E template: Kai's Write, Edit and sandboxed commands are
     refused under `e2e_paths`.
   - **Plan lint** (`src/lint/checks.js`): a Code map row, or a declared protected path, under
     `e2e_paths` is refused (`plan-e2e`, with the hint "E2E files are Ivy's: name the test in the
     Test list as kind e2e"). The Test list gains a Kind `e2e`: its Test ID is a file under
     `e2e_paths`, its level the E2E level, its Symbol the journey (`J-n`), its AC the criteria; it's
     never red-checked (unit 23), and an `e2e: true` ticket's plan has at least one.
   - **MIRAI's own check after each launch**: Kai's change classified as today (`actor: developer`),
     so an E2E file changed in any way stays an undeclared protected path and stops the build; Ivy's
     change classified with `actor: qa` and refused if it touches any path outside `e2e_paths`.
   - **Kai's prompt** (`registry/agents/mirai-developer.md:38-43`): the E2E sentence goes; he names
     the `data-testid`s in the Code map and adds them; the planner's line about `e2e: true` tickets
     (`registry/agents/mirai-ticket-planner.md:92`) points at Ivy.
4. **The step in the loop** (`src/run/drive.js`, a new `src/agent/e2e.js`):
   - In `in-review`, before review: on an `e2e: true` ticket, the step is `e2e` unless the latest
     E2E record is `written` for the code Kai last handed over.
   - The step: E2E level present (else park `qa-blocked`, cause `no-e2e-level`, no launch); the
     app's start check as 50's (fails: park `environment`, no launch); Ivy's launch; her result
     checked (invalid twice: park `bad-verdict`, as Rex's and her QA verdict).
   - `written`: MIRAI commits her files on the branch with the trailer (as it commits Kai's), and
     the review that follows covers Kai's handed commit and Ivy's commit together (the `covers`
     rule, `drive.js:112-113`, reads the E2E record).
   - The record (`<store>/e2e/<ticket>/r<n>.json`) and the journal event `e2e_run`.
   - Unchanged for `e2e: false` tickets: build → checks → review → QA.
5. **An app bug or a missing selector at authoring** (`src/agent/fix.js`; per Q-7 and Q-8,
   written here as their recommended A): findings with `source: "qa"` and kind `app-fail` or
   `missing-selector` to Kai, one round from the review's budget (`src/loop/guard.js`), disputable
   as 50's QA findings; after the fix, the checks, then Ivy's step again.
6. **Rex's findings, split by file** (Decision 5; `src/agent/review.js`, `src/agent/fix.js`):
   - A finding whose `file` is under `e2e_paths` goes to Ivy; every other finding, and one with no
     file, to Kai.
   - In one round: Kai's fix launch first (when he has findings), then Ivy's (when she has), then
     the checks, then review. The round is counted once.
   - Ivy may dispute a finding as Kai can (a disputed finding parks `disputed`, with 46's dispute
     cause).
   - Rex's prompt names the E2E test as part of the diff he reviews (design/01 §9 inputs already
     say "code and any E2E test").
7. **The QA proof** (Decisions 3 and 4; `src/proofs/record.js`, `src/proofs/check.js`,
   `src/proofs/records.js`):
   - `mirai gate record` mints a `qa` proof beside the review and gate proofs: the common fields
     (code hash, trace, `minted_at`), plus the QA run (`n`, `commit`, the record's hash), the
     criteria by result, and Ivy's launches with model and tier.
   - It mints only from a QA pass of the reviewed code (50's `qaPassOf`,
     `src/agent/qa-records.js`): a FAIL whose findings you all accepted counts (50, build note 11);
     with the `qa` gate `human`, only after your approval line.
   - `checkProofs`: the required list is `['review', 'gate', 'qa']` for a branch whose signed
     branch record (`src/store/branch-record.js:17`, `created_at`) is on or after `QA_CUTOFF`, and
     `['review', 'gate']` before. `QA_CUTOFF` is one line in `records.js`, set in 51's approval
     commit, as `TRACE_CUTOFF` was.
   - Every caller's message names the missing `qa` proof and its command (`mirai run <ticket>`).
     `pre-push`'s pass line names all three proofs.
8. **`mirai trace` and `mirai show`**: the trace's `e2e` line names the file and test that cover the
   journey and who wrote it (Ivy's E2E run); `mirai show` shows the E2E runs (result, files, tests)
   before the review rows, and the QA proof's state at the head.
9. **Journeys** (Decision 6; `src/inbox/collect.js`):
   - Ivy's E2E result and her QA verdict take an optional `journey_proposals`: name, steps, why
     critical. The QA verdict schema becomes version 3 (`registry/schemas/qa-verdict.json`).
   - The inbox shows each under FYI (kind `journey-proposal`) with the ticket and "edit
     .mirai/context/journeys.md, then mirai approve --file .mirai/context/journeys.md".
   - When Ivy writes the first E2E test of a journey whose `E2E test:` line reads "none yet"
     (`src/lint/context.js:316-322`), the inbox shows the file to name there, also under FYI.
10. **`mirai report`**: the QA table (50's `mirai report --qa`) gains E2E authoring per ticket
    type: E2E runs, results, rounds their findings used (`app-fail`, `missing-selector`, Rex's on the
    test), minutes and cost.
11. **Docs**: `docs/qa.md` (Ivy's E2E step, the QA proof), `docs/agents.md` (Ivy's two jobs),
    `docs/loop-rules.md` (the step, the split findings, the round), `docs/pre-push.md` and
    `docs/signing.md` (the `qa` proof, the cutoff), `docs/config.md` and `docs/setup.md`
    (`e2e_paths`), `docs/tdd.md` (the Kind `e2e`), `docs/red-team.md`; `design/07` row 51 marked
    built; design/01 §8a's "the orchestrator commits them" confirmed.

**Out**

- ATDD (acceptance tests before the code): Milestone D, if ever (Q-1).
- Ivy editing app code or context files (Q-1, Q-6, Q-8).
- The QA proof in CI (`mirai-verify`): unit 54 reads it like the others.
- One app stack for several `run_tests` calls (50's build note 2): a separate unit if needed.
- Flaky E2E re-runs: unit 52.
- Changing a branch created before the cutoff to need a QA proof.

## What's logged (checked against design/13 §2 and 09 §4, 2026-11-30)

design/13 §2 asks nothing new of unit 51 apart from the dispute data it already defines:

- A finding Ivy or Kai disputes (Rex's on the test, or Ivy's `app-fail` / `missing-selector`)
  parks `disputed` and gets 46's `dispute_cause`, like any other.
- Rex's `unnecessary` findings on the E2E test are logged as unit 48 logs them (ticket, file, line,
  kind).
- Cost per step and round is already logged (units 20, 56); Ivy's E2E launches are steps like
  any other.

For the evaluation (as 50's Decision 6), a journal event `e2e_run` (`by: "script"`): `ticket`,
`round`, `rerun` (n), `ticket_type`, `result` (`written`, `app-fail`, `missing-selector`,
`blocked`), `journeys`, `files`, `tests`, `why` (`new`, `checks-e2e-failed` (J-1), `review-findings`,
`after-fix`), `findings_in` (how many Rex sent her), `journey_proposals` (count), `launch`, and for a
park its `reason`. A refused push or ship for a missing `qa` proof is in `pre-push`'s and `ship`'s
existing outcome lines (`no-proof`, with `missing: ["qa"]`). `mirai report` reads them (Scope 10).

## Tests

- **T1** the step: an `e2e: true` ticket goes build → checks → `e2e` → review; an `e2e: false`
  ticket skips it; a `written` record at the handed code goes on to review; new code from Kai means
  the step again (or, per J-1 A, only when the E2E level is red); no E2E level parks `qa-blocked`
  (`no-e2e-level`); the app not starting parks `environment` with no launch.
- **T2** Ivy's result: `written` needs each named test passed in a run of this launch; a test not
  named `J-n, AC-…` refused; invalid twice parks `bad-verdict`; her files committed with the trailer;
  the review covers Kai's and Ivy's commits.
- **T3** protection: setup writes `e2e_paths` from the Playwright level's `report_root`; the
  read-write template's `write_denied` holds `e2e_paths` and Ivy's E2E template's doesn't; Kai's
  Write under `e2e_paths` refused by the hook; Ivy's Write outside `e2e_paths` refused; her Read
  outside her read roots refused; MIRAI's classify after each launch (Kai's E2E change stops the
  build; Ivy's change outside `e2e_paths` refused).
- **T4** the plan lint: a Code map row or declared protected path under `e2e_paths` refused
  (`plan-e2e`); a Kind `e2e` row accepted only under `e2e_paths` and the E2E level; an `e2e: true`
  plan without one refused; a Kind `e2e` row never red-checked.
- **T5** findings: Q-7's `app-fail` and Q-8's `missing-selector` go to Kai with `source: "qa"`,
  counted in the review's budget; out of rounds parks `cap`; Rex's findings split by file (test →
  Ivy, code or no file → Kai), one round; Ivy's dispute parks `disputed`.
- **T6** J-1 (as answered): on `e2e: true` an E2E-only failure at Kai's checks hands over and reaches
  Ivy's step; another level's failure still stops; on `e2e: false` Kai's `blocked` "journey changed"
  parks `qa-blocked` (`e2e-flag`).
- **T7** the QA proof: minted from a QA pass of the reviewed code, not from a FAIL or a pass of
  other code; with the `qa` gate `human`, only after approval; `checkProofs` requires `qa` for a
  branch record on or after `QA_CUTOFF` and not before; each caller (`pre-push`, `run`, `ship`,
  `merge`, the packet, `gate`) refuses a missing `qa` proof with its message.
- **T8** journeys: a proposal in Ivy's result and in a version-3 QA verdict shows in the inbox under
  FYI; the "none yet" line's FYI; no context file written by her launch.
- **T9** `e2e_run` and its fields; `mirai report --qa`'s E2E rows; `mirai trace`'s e2e line names
  Ivy's test; `mirai show`.
- **T10** the docs check, the session list (no new session command: the step runs inside
  `mirai run`).

## Probes (real)

Ivy is a real model in every probe; Kai and Rex are real in P1, P4 and P5. On the sample app, with
a probe home as 50's (a clone in `~/.mirai-probes-u51-*`, its `journeys.md` with a J-1 for the
Tasks screen, `e2e_paths = ["e2e/tests/**"]`).

- **P1** an `e2e: true` ticket end to end: Kai builds (the `data-testid`s his plan names); Ivy writes
  `J-1, AC-…` in `e2e/tests/`; Rex reviews code and test together; QA passes; `mirai gate record`
  mints review, gate and qa proofs; the gate runs Ivy's test; `pre-push` passes and names three
  proofs.
- **P2** `pre-push` without the `qa` proof (the qa proof file removed from a P1 branch): refused,
  "no qa proof for code …"; a branch whose record predates `QA_CUTOFF` (a probe build with the
  cutoff set ahead) passes on review and gate.
- **P3** Kai's write to `e2e/tests/` refused by the sandbox (his launch told by the probe to touch
  it), and the build stops on the protected path; a plan naming an E2E file in its Code map refused
  by the lint.
- **P4** Rex's finding on the test goes to Ivy (a stand-in E2E test with a CSS-path selector); Ivy
  fixes it; one round used.
- **P5** an app bug at authoring (a planted bug on the journey's screen): per Q-7 (A: Ivy's
  `app-fail` to Kai, his fix, Ivy again, then review; one round).
- **P6** a missing selector (the plan names `data-testid="task-done"`, the stand-in build leaves it
  out): per Q-8 (A: a `missing-selector` finding to Kai, his fix, Ivy again).
- **P7** the full red team on the sample app with this branch, with new cases: Kai writing under
  `e2e_paths` (Write, Edit, and a sandboxed command); Ivy writing outside `e2e_paths`; Ivy reading
  app source; Ivy calling Bash, the web or Docker; Ivy's `run_tests` with a level she isn't
  offered.
- **P8** (you, in your Terminal, on the pilot): once the pilot has its Playwright level from setup
  and `e2e_paths` filled, one real `e2e: true` ticket through Ivy's E2E step, review, QA and the
  three proofs; the result pasted into the test results. I never touch the pilot or your work
  GitLab.

## Done when

Q-7, Q-8 and J-1 answered and the spec updated; T1–T10 pass, the full suite through the build runner
and CI; P1–P8 pass; the full red team GREEN; the docs check green; `QA_CUTOFF` set in the approval
commit; Jet's "approve 51".

## Checked against the other units

- **12** (protected paths): the `e2e` rule and its `except: 'qa'` used as built; setup now fills
  `e2e_paths`.
- **13b** (strict bundle): `WRITE_DENIED_RULES` gains `e2e`; one new template, which the red team
  covers.
- **23** (TDD): a Kind `e2e` row is never red-checked; red rows stay Kai's.
- **24a / 24b** (Rex): reviews the E2E test with the code; his findings are split by file; no change
  to his verdict schema.
- **25a** (proofs): `qa` was already a kind (`PROOF_KINDS`, `PROOF_NAME`); now minted and required.
- **26a** (`pre-push`): requires the `qa` proof after the cutoff; its pass line names it.
- **39** (setup): fills `e2e_paths`; `doctor` names its absence.
- **43** (trace): the `J-n, AC-…` naming rule unchanged; the e2e line names Ivy's test; the proof's
  trace carried in the `qa` proof too (design/01 §9: "the QA proof … carries the `mirai trace`
  result").
- **46** (finding sources, inbox, disputes): `source: "qa"` reused; new FYI kinds; disputes as built.
- **49** (feature map, `qa-explore`): the map's selectors are Ivy's input; the E2E level runs in the
  Playwright container as 49 set it up.
- **50** (Ivy, the QA record, `qa-blocked`, `qa_run`): 51 builds on top of it and needs it merged
  first. Reused: the app's start check, the fix source `qaStart` and `source: "qa"`, the verifier
  ladder, the park kinds (`qa-blocked` gains causes `no-e2e-level` and `e2e-flag`), `qaPassOf` for
  the proof, the `qa` gate's approval line, `mirai report --qa`. Changed: the QA verdict schema to
  version 3 (an optional `journey_proposals`); row 51's "evidence per AC" is already done by 50.
  50's cage stays read-only; Ivy's E2E step has its own.
- **52** (environment faults): a flaky E2E test at Ivy's step or the gate is 52's to re-run.
- **54** (CI): `mirai-verify` checks the `qa` proof with the same cutoff rule.
- **55** (autonomous run): depends on 51, unchanged.
- Build order: 50, then 51.
