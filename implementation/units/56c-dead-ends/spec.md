---
unit: "56c"
name: dead-ends
status: "Spec for review; not built, not merged. Scope is Jet's decision of 2026-12-17: F171–F176 from R7, nothing more. F171's automatic re-plan is Jet's Q-1 = A, F176's set-aside is Jet's Q-2 = A (2026-12-17). Every other choice is mine and marked as such. One question is open (Q-2, F176)."
roadmap: fix unit inside the 52–56 release, after R7 and before the release (findings F171–F176; R7's two open pass conditions, F152 and F164)
depends_on: ["52", "53", "55", "56", "56b"]
---

# Unit 56c: R7's dead ends

## Why

R7 (2026-12-17) took three features through MIRAI with no context. None of them merged, and
each stopped at a dead end that only a person with MIRAI's code in mind could get past:

- **F171.** SAMPLE-62's red-locked test was wrong (it matched two inputs). The code step can't
  change a locked test, and a discard kept it, so the build blocked twice on the same test.
- **F172, F173.** The blocked build left its work uncommitted in the one checkout, which refused
  the next request. The discard that cleared it also deleted another request's untracked file,
  and its block didn't show that before the key was typed.
- **F174.** SAMPLE-64 (e2e) passed review and QA, but its rebuild changed nothing and recorded
  `commit: null`, so no QA proof could be minted. Separately, Ivy wrote the e2e test in another
  file and journey than the plan named.
- **F175.** A passing GitHub fault failed `gh pr create` five times. MIRAI said only "check the
  host and your login".
- **F176.** SAMPLE-64's stopped run refused every other `mirai run`, even an unrelated bug fix.

So F152 (a land through the session's worker) and F164 ("Ivy's e2e test" in `review-mr`) are still
not seen live. 56c ships in the 52–56 + 56b release, under that release's one red team.

## Scope

| # | What | Where |
|---|---|---|
| 56c-1 | **F171, the report.** Kai may hand over `blocked` with `blocked_kind: red-test-wrong` and the files (green half or fix round). MIRAI accepts it only for files under a confirmed red lock; else it is a plain `blocked` | `src/agent/build.js`, `fix.js`, `mirai-developer.md` |
| 56c-2 | **F171, the re-plan** (Jet Q-1 A). With the ticket's one re-plan unused, MIRAI re-plans by itself: the work saved (56c-6), the branch set aside as 55-53 does, `ready-for-dev` with new reason `red-test-wrong`; the plan launch gets the old test and Kai's reason | `src/status/machines.js`, `src/agent/plan.js`, `src/run/drive.js` |
| 56c-3 | **F171, only those files.** The new plan may differ from the approved one only in the named files' test rows (same ACs or more, same kinds); else lint error `replace-tests`, park `bad-plan`. Red-checked again from a clean branch. **The normal gate:** auto under the autonomous preset unless 55's always-wait list holds | `src/lint/checks.js`, `src/agent/plan.js` |
| 56c-4 | **F171, Rex checks strictness.** The review gets the old test. A new test that checks less for the same ACs is a **blocking** finding (basis: the AC) | `src/agent/review.js`, `mirai-reviewer.md` |
| 56c-5 | **F171, recorded and named.** A `test_replaced` journal line; `mirai show`, `review-mr`, the MR body and the run report say "test replaced on SAMPLE-62: `<file>`, reason: …". A **second** wrong test (or the re-plan already used) parks `bad-plan` | `src/review/packet.js`, `src/ship/describe.js`, `src/reports/model.js`, `src/run/show.js` |
| 56c-6 | **F172.** A build or fix round that ends `blocked` keeps its work as a cut-short patch (52-14) and leaves the tree clean; the run then returns to the integration branch (single-ticket runs too, not only the queue) | `src/agent/cut-short.js`, `build.js`, `fix.js`, `src/run/drive.js` |
| 56c-7 | **F173.** `mirai discard` lists **every** file that goes away before the key. It removes only untracked files the ticket's plan names; others are kept and listed. `--also <path>` removes a named one | `src/cli/commands/discard.js`, `src/store/git.js` |
| 56c-8 | **F174, no-change rebuild.** A hand-over with nothing to commit records the checked head as its commit. One helper, `handedCommit` (`commit ?? head`), for every reader, `qaPassOf` among them | `build.js`, `qa-records.js`, `drive.js`, `e2e.js` |
| 56c-9 | **F174, Ivy's file.** Ivy gets the plan's e2e row (file, journey, ACs; still no Code map) and writes there. A wrong journey is a retry inside her step; a wrong file under the right journey is accepted and noted; Rex's or the trace's miss goes to her next E2E round, never to Kai, never a block | `src/agent/e2e.js`, `fix.js`, `drive.js` |
| 56c-10 | **F175.** On an HTTP 5xx or GitHub's "GraphQL: Something went wrong", MR create, edit and read calls retry once after 15 s (an MR the first try made is found first). A second failure names the branch and the exact `gh pr create` / `glab mr create`. Merges are never retried | `src/ship/host.js`, `gitlab.js` |
| 56c-11 | **F176** (Q-2). Another ticket's stopped run no longer refuses `mirai run <T>`: the run starts and says "SAMPLE-64's run stopped for you and still waits: mirai run SAMPLE-64 continues it". The stopped ticket keeps its state and its place under "needs you" | `src/run/drive.js`, `src/store/run.js`, `src/tickets/overview.js`, `resume.js` |
| 56c-12 | **Text.** F171–F176 target 56c; F152, F164 close once seen live. `docs/run.md`, `docs/tdd.md`, `docs/qa.md`; roadmap "Build order" gains 56c. No new command (`discard --also` is terminal-only, as `discard`) | text only |

Mechanics of each row: A.2.

**Not in 56c:** any change to what the red lock allows outside 56c-3, a second automatic
re-plan, retries of merges or pushes, more than one stopped run kept resumable (Q-2 B), and every
other open finding (F167–F169).

## Done when

1. The new and touched tests pass (A.4), CI is green, and the full suite passes under
   `caffeinate -i` on Jet's Mac three times in a row.
2. **The rehearsal (A.5),** on the sample app, from `test/probes/rehearsal-r7/` and `rehearsal56/`,
   using no more than **10% of a week**:
   - **R1**, SAMPLE-62's shape: started from the session and run by its worker after the session
     closes. A wrong locked test is re-planned automatically, both epic tickets land, and the epic
     MR is ready. This shows **F152**.
   - **R2**, SAMPLE-64's shape: an e2e ticket whose rebuild changes nothing still reaches
     `review-mr`, which lists "Ivy's e2e test". This shows **F164**.
   - **R3**, with stand-ins and near-zero usage: F172, F173, F175, F176, and F171's park cases.
   - Both R1 and R2 tickets must land **with no hand edit**.
3. Findings F171–F176 are marked "fixed in 56c". F152 and F164 are closed, with the evidence.
4. Then the 52–56 + 56b + 56c release with its **one** full probe red team (56c changes cage files;
   A.6). 56c runs no red team of its own.

## Thudos impact

- **No extra red team.** 56c changes cage files (`src/agent/tdd.js`, `qa-records.js`,
  `src/ship/host.js`, `gitlab.js`, `src/store/journal.js`, `run.js`, `git.js`,
  `src/status/machines.js`, `src/lint/checks.js`). It rides in the release whose Thudos update
  already runs one full red team (55's "Thudos impact", steps 1–8).
- **Before the first Thudos ticket after the update:** no step.
- **What changes for Jet:**
  - A BKT ticket whose own red test is wrong re-plans once by itself. Under supervision the plan
    waits for him, as any plan does, and the MR says "test replaced".
  - A blocked ticket no longer holds the checkout or other runs.
  - `mirai discard` shows every file before the key.
  - A GitHub hiccup at PR creation is retried, then names the exact command.

## Open question

**Q-2 (56c-11): what happens to a stopped run when another ticket's run starts?** Pick: ~70
(product). (A) **Set aside:** the new run starts. The stopped ticket goes on with
`mirai run <it>`, from its state, as `resume` would, but `mirai resume` no longer reaches that run.
(B) **Several stopped runs kept**, and `mirai resume <ticket>` picks one. That needs a list in the
run state, more words in status and the session, and two-laptop rules. **Recommended: A.** It is
the smallest change that removes the dead end, and the ticket's state already decides its next
step. Details in A.7.

**Answer (Jet, 2026-12-17): A.** Set aside; B is out of scope.

---

## Appendix

### A.1 Evidence (main c2b18e61)

| Item | Where |
|---|---|
| F171: the lock and today's way on | `src/agent/tdd.js:155` (`RED_LOCK_WAY`: re-plan by your rejection), `:156` (`redLocked`), `:167-211` (`floorGuard`; the lock from the red commit, `:198-208`). A blocked handover is recorded and returned with no further step (`src/agent/build.js:707-711`). `afterStep('build')` goes on only for `handed-over` and `checks-failed` (`src/run/drive.js:235`) |
| F171: re-plans that exist | By your rejection: `src/cli/commands/approve.js:352-396` (`replans: Math.min(1, …)`, `:381`). By script: Rex's `bad-plan` (`src/agent/review.js:659-666`) and the trace's (`src/trace/gate.js:84-85`). One re-plan per ticket, any reason (`src/status/machines.js:52-55`, the move at `:74`). 55-53's clean branch for a re-plan: `src/agent/plan.js:467-476` (`setAsideBranch`, `setAsideConfirmedRed`) |
| F171: the always-wait list | `src/agent/always-wait.js:85-98`. `replan` fires only on `ctx.rejected` (your rejection) |
| F172 | A blocked build returns before the checks and the commit (`build.js:707-711`), so the tree stays dirty. `checkStart` refuses a dirty tree (`drive.js:268-272`). 52-14's cut-short patch: `src/agent/cut-short.js:17-37`, used today only for `env-fault` (`build.js:692-699`). The switch back runs only for `finished` in `driveTicket` (`drive.js:480-484`) and for a clean tree in the queue (`src/run/queue.js:312-315`) |
| F173 | `src/cli/commands/discard.js:96-100`: the block shows one change ("such as …"). `resetTo` runs `git clean -d --force -- .` (`src/store/git.js:600-606`), which removes every untracked file |
| F174 (a) | `commitStep` returns `null` on a clean tree (`src/agent/commit.js:94`). The record gets `commit: checked.commit ?? null` (`build.js:756`). `qaPassOf` compares `last.commit ?? null` with QA's commit (`src/agent/qa-records.js:54-55`). `drive.js:146`, `e2e.js:344` and `e2e.js:376` read `commit` alone too. `review.js:210, 331`, `qa.js:120, 396` and `e2e.js:319, 431` already read `commit ?? head` |
| F174 (b) | Ivy's inputs leave the plan out (`e2e.js:526-528`). The check is `checkE2eResult` (`e2e.js:201-250`; journey naming at `:232-235`) with a second try on problems (`:588-604`). The trace matches a Kind e2e row by its journey and AC, whatever the file (`src/trace/ticket.js:238-241`) |
| F175 | `failed()` gives every host error the same hint (`src/ship/host.js:166`). `openMr` makes one try (`:227-233`). Every caller runs `findMr` before `openMr` (`src/store/connectors/publish.js:241-248`, `src/ship/ship.js:165`, `src/epic/mr.js:117`, `src/sign/publish.js:51`, `src/ci/setup.js:186`) |
| F176 | `drive.js:380-381` (`run-open`), `:298-311` (`blockingStoppedRun`: only a run at a gate is let through). `startRun` already gives up a stopped run that a new run starts over (`src/store/run.js:111-131`). `src/tickets/overview.js:82`: "blocks every other run" |
| Cage | Computed with `cageOf` on c2b18e61: in the cage are `src/agent/tdd.js`, `qa-records.js`, `always-wait.js`, `src/ship/host.js`, `gitlab.js`, `src/store/{journal,run,git,run-log}.js`, `src/status/machines.js`, `src/lint/checks.js`, `src/trace/ticket.js`. Outside it are `src/agent/{build,fix,plan,review,e2e,cut-short}.js`, `src/run/*`, `src/cli/commands/*` and the `registry/agents/*.md` prompts |

### A.2 Row mechanics and choices (mine)

**Row mechanics** (what the build does; the scope table is the summary):

- **56c-1.** The handover schema (`handoverSchema`, `build.js:64`) gains `blocked_kind`
  (`red-test-wrong` | `other`) and `wrong_tests` (`file`, `why`; at most 5). Accepted when this
  build's red check confirmed red and every file is in `red.files`. Kai's green and fix prompts
  name the option; `RED_LOCK_WAY` stays for the parked case.
- **56c-2.** Order: 56c-6's patch; `setAsideBranch` and `setAsideConfirmedRed` (as
  `plan.js:471-476`); the script move `in-progress → ready-for-dev` with reason `red-test-wrong`
  (added to `REPLAN_REASONS`), `replans: 1`, the note; `forgetSession`. `runBuild` returns outcome
  `replan`, which `afterStep('build')` treats as "go on" (as `fix` and `review` already do). The
  plan launch gets `replace-tests.json`: the files, Kai's reasons and the old test text from the
  set-aside branch.
- **56c-3.** The check compares the new plan with the last approved one: every Code map row,
  declared change, frozen field and non-test row byte-equal; a test row whose Test ID was in a
  named file may change file and name, keeps its ACs (or adds some) and its kind. The gate is
  `gateFor` plus `alwaysWait`, as for any plan; `ctx.rejected` is false (not your rejection).
- **56c-4.** `replaced-tests/<path>` (the old file at its red commit) and `replaced.json` in the
  review's input folder and `index.json`. 51f's unlock lets Kai's fix round change the one file a
  blocking finding names.
- **56c-5.** "The re-plan already used" covers your rejection, Rex's `bad-plan` and the trace's.
  The park's note: "the red test is wrong again (`<file>`): <reason>"; `mirai unpark` offers
  re-plan, retry or drop, as for any `bad-plan`.
- **56c-6.** `saveCutShort` with `cause: blocked`. `driveTicket`'s `finally` switches to the
  integration branch for every end with a clean tree (today only `finished`, `drive.js:480-484`).
  `mirai discard` switches to the ticket's branch itself when the tree is clean.
- **56c-7.** The block lists the files of the commits that go away, every uncommitted change and
  every untracked file to remove, then "kept: …". "Named by the plan" = Code map paths, declared
  changes and test-row files. `resetTo` gets the list of paths to clean instead of `-- .`.
- **56c-8.** `commit` = the checked head and `unchanged: true` in `build.json`. `handedCommit(last)`
  replaces the inline reads; `qa-records.js:54`, `drive.js:146` and `e2e.js:344, 376` move from
  `commit` alone to it.
- **56c-9.** `e2e.json` gains `planned` (the plan's Kind e2e rows: file, journey, ACs). A test
  under another journey is a `checkE2eResult` problem (her retry in the step, `e2e.js:588-604`); a
  different file under the right journey is kept, with `planned_file_differs` in the record.
  Rex's findings on her test use `e2e_findings` (existing); a trace miss of a Kind e2e row makes
  `e2eNext` return `why: trace-e2e`, not Kai's fix round.
- **56c-10.** Covers `openMr`, `updateMr`, `findMr` and GET `api` reads on GitHub and GitLab. The
  error code is `host-transient`. Its hint gives the same MIRAI command again, or the host command
  with `--body-file` pointing at a copy kept private in the store. Callers already run `findMr`
  first, so a hand-opened MR is picked up.
- **56c-11.** The old run gets `set_aside_by: <new run id>`; the new `run_started` line carries
  `set_aside`. `blockingStoppedRun` no longer refuses. `overview.js:82` and `mirai resume` on a
  set-aside run name `mirai run <its ticket>` (or `<its names>` for a queue run).

**Choices:**


- **What counts as "the test is wrong" (56c-1).** Kai's own claim, accepted only for files under the
  red lock of a confirmed red. Rex's strictness check (56c-4) is the guard against a convenient
  claim. MIRAI doesn't try to judge the test itself.
- **A clean branch (56c-2).** This is the same rule 55-53 applies to your rejection: the old branch,
  with its locked test, is set aside as `<branch>-replan-<n>`. So the replaced test is never on the
  new branch, and no `test-change` row is needed. The always-wait list then sees the same plan it
  saw before, except for the replaced test rows. That is why the normal gate (Jet's Q-1 A) can
  approve automatically without a special case. The old text reaches Kai (`replace-tests.json`)
  and Rex (`replaced-tests/`) from the set-aside branch.
- **"Only the old test files" (56c-3).** This is checked as a difference between the two plans,
  not as a file rule. Every Code map row, declared change, frozen field and non-test row stays
  byte-equal. A replaced row keeps its ACs (or adds some) and its kind. A plan that also "fixes"
  code rows is refused, so the re-plan can't widen the ticket.
- **The second time (56c-5).** It parks `bad-plan`, a reason that already exists and isn't a
  dispute reason, so 13 §2 asks for no `dispute_cause`. `RED_LOCK_WAY`'s hint stays for the parked
  case.
- **The patch, not a commit (56c-6).** A blocked step's work never goes on the branch, where it
  would count as "already built" (F150) or be read by the next plan. The patch is in the store
  and `mirai show` names it, as for a cut-short launch.
- **What discard removes (56c-7).** "Named by the plan" is the only rule that can be checked
  without timestamps. Kai's untracked helper outside the plan is kept and listed, and `--also`
  removes it. A step cut short by a crash is the only way such files remain after 56c-6.
- **15 s and one retry (56c-10).** One retry covers a passing fault like F175's (the next try
  worked) and adds at most 15 s to a real outage. Reads and create/edit are safe to repeat because
  `findMr` comes first. A merge is not.
- **F176's set-aside (56c-11, Q-2 A).** The run state has one slot today (`startRun`), and a
  single-ticket run's next step comes from the ticket's state (`nextStep`), so `mirai run <T>`
  equals `resume` except for the run id and the breaker count. A set-aside queue run says
  `mirai run <its names>` instead.

### A.3 Clash check vs 57 (2026-12-17)

Against `implementation/units/57-calibration/spec.md` (Phase 1a: 57-10..57-14, 57-16..57-18,
57-24, 57-30) and 56b's spec.

| # | Overlap | Result in 56c | 57 needs |
|---|---|---|---|
| K1 | **Order.** 57's decisions table: "56b → R7 → release 52–56 + 56b …". | 56c goes between R7 and the release, in the same release | Text: "56b → R7 → **56c** → release 52–56 + 56b + 56c …" (proposed; not edited here) |
| K2 | **Exclusion (57-11, Q-5 A).** "a discard or a re-plan" is listed as "check: MIRAI's fault?". | The automatic re-plan has its own reason code (`red-test-wrong`) and a `test_replaced` line, so it is visible and never silent | 57-12 (1) names `red-test-wrong` re-plans in the check list (proposed) |
| K3 | **M3's re-plan count** (`src/metrics/metrics.js:134, 142`: plan launches with step `replan`). | 56c's re-plan uses the same plan path as a rejection's, so it counts. 56c doesn't touch `src/metrics/` | None |
| K4 | **The `before` arm's baseline** ("caught 4 of 4", run on bcf1699, before 56c). | 56c changes Rex's inputs only when a test was replaced, and Ivy's only on e2e tickets. None of the 4 seeds is e2e or has a replaced test (`test/probes/calibration57/`). So the baseline holds for an `after` arm on 56c's release. 56c doesn't touch `calibration57/` or `measurement-set.toml`, so the seed hash `5c5596e7…b533` stays | 57-17 records the MIRAI version per arm (proposed: one line) |
| K5 | **Waste rule (c) (57-13):** repeated launches of a step. | A re-plan adds plan and build launches, which 57 should count as waste. F175's retries are host calls, not launches | None |
| K6 | **Shared files.** 57 Phase 1a: `src/metrics/*`, `src/cli/commands/metrics.js`, `test/calibration/*`, `test/cli/metrics.test.js`. | No file in common. 56c merges first anyway | None |
| K7 | **Cage.** 57 Phase 1a "changes no cage file (its test proves it)". | 56c changes cage files but ships in the earlier release. 57's test compares only its own diff | None. P02/P03's `cage-unchanged` test (#241) must merge main after 56c, as after 56b |
| K8 | **Measurement set.** R7's SAMPLE-62/64 would be `sample-app` rows. | 56c's rehearsal tickets are rehearsals with stand-ins; none goes into `measurement-set.toml` | None |

No conflict needs a fix in 56c. Three text changes are proposed for 57 (K1, K2, K4).

### A.4 Tests

- `test/agent/build.test.js`:
  - a green half blocked with `red-test-wrong` on a locked file gives outcome `replan`, the branch
    set aside, `ready-for-dev` with reason `red-test-wrong`, and a `test_replaced` line;
  - a named file that isn't locked gives a plain `blocked`;
  - with the re-plan already used, it parks `bad-plan`;
  - a no-change hand-over records `commit` = head, `unchanged: true`.
- `test/agent/build.test.js` (fix-round case, where `runFix` is tested today): the same report from a fix round re-plans.
- `test/lint/plan.test.js` (`replace-tests`):
  - only the named file's rows changed passes;
  - a code row changed, an AC dropped or a kind changed is each refused.
- `test/agent/plan.test.js`:
  - the gate after the re-plan is `auto` under autonomy and waits under supervised;
  - `replan` (your rejection) isn't among the reasons;
  - `replace-tests.json` is in the inputs.
- `test/agent/review.test.js`: `replaced-tests/<path>` and `replaced.json` are in the review's
  inputs, and the prompt names them.
- `test/agent/qa-records.test.js` (new): a no-change rebuild after QA still finds QA's pass;
  `handedCommit` is used by every reader (a grep guard over `src/`).
- `test/run/run.test.js` (where `driveTicket` is tested):
  - build, then a no-change rebuild, then QA, proofs and ship (stand-ins) reach `opened`;
  - a blocked build leaves a clean tree on the integration branch and the patch named;
  - another ticket's stopped run doesn't refuse `mirai run`, the start note names it, and
    `mirai run <it>` continues it.
- `test/agent/e2e.test.js`:
  - `planned` is in `e2e.json` with no Code map;
  - a wrong journey is a retry problem;
  - a wrong file under the right journey is accepted with `planned_file_differs`;
  - a trace miss of a Kind e2e row gives `why: trace-e2e`.
- `test/cli/cli.test.js` (discard's cases live there today):
  - the block lists every file;
  - an untracked file outside the plan is kept;
  - `--also` removes it;
  - a clean tree on the integration branch switches to the ticket's branch.
- `test/ship/host.test.js` (stand-in gh and glab):
  - one 5xx or GraphQL error gives one retry and a success;
  - two give `host-transient` with the branch and the command;
  - an MR made by the first try is found and not opened twice;
  - a merge isn't retried.
- `test/store/logs.test.js`: `test_replaced`, `host_retry`, `cut_short.cause`, `run_started.set_aside`.
- `test/review/review-mr.test.js`, `test/reports/model.test.js`: the "test replaced" line.

### A.5 The rehearsal

Scripts are in `test/probes/rehearsal56c/`:
- from `rehearsal-r7/`: `prep.mjs --kind r7 --host github`, `token.mjs`, `ghlogin.mjs`,
  `session.mjs`, `term.py`, `refresh.mjs`, `untoken.mjs`;
- from `rehearsal56/`: `steps.mjs` and the stand-in `gh` for R3.

Probe homes are `~/.mirai-probes-r56c-*`, deleted once the results are recorded. Everything runs
under `caffeinate -i` and goes to `implementation/units/56c-dead-ends/test-results.md`. If a step
fails, MIRAI is fixed, not the test, and the step runs again.

- **R1, F171 + F152** (real GitHub sample app, autonomy on, epic of 2, rename and delete):
  - Setup: the tickets are seeded already approved (no document phase). SAMPLE-62's red half is a
    **stand-in** that writes R7's wrong test (`getByRole('textbox')` in `App.rename.test.tsx`).
    Every other launch is **real**. `/mirai run SAMPLE-E…` is started in a session, and the
    session is closed 5 s later.
  - Pass:
    - 62's green half reports `red-test-wrong`;
    - the `test_replaced` line is written, and the re-plan, its red check, Rex's `replaced-tests/`
      and QA all run in the worker;
    - 62 and 63 land, and the epic PR is ready;
    - `review-mr SAMPLE-E…` names "test replaced on SAMPLE-62";
    - no hand edit, no discard.
  - If real Kai blocks for another reason, that is a prompt finding: fix it and run again.
- **R2, F174 + F164** (real; lone ticket, `e2e: true`, log-out button):
  - Setup: after the first build, a stand-in Rex rules `replan` once. Then a **stand-in** rebuild
    hands over with nothing to commit. Kai's plans, Ivy, real Rex and QA are real.
  - Pass:
    - `build.json` has `commit` = head and `unchanged: true`;
    - Ivy's test is in the plan's file and journey;
    - the QA proof is minted and the PR opens;
    - `review-mr` lists "Ivy's e2e test".
- **R3, stand-ins** (stand-in host; usage near zero):
  - (a) F172: a blocked build with 2 changed files and 1 new file leaves the tree clean on the
    integration branch, and `mirai tickets --one` then goes on.
  - (b) F173: an untracked `docs/mirai/other/interview.md` survives `mirai discard`, which lists
    every file, and `--also` removes a named file.
  - (c) F176: SAMPLE-A is stopped `needs-you`. `mirai run SAMPLE-B` starts and names A, then
    `mirai run SAMPLE-A` continues it, and `mirai resume` names the command.
  - (d) F175: one GraphQL error at `pr create` opens the PR after the retry. Two give the branch
    and the command, and running that command and then `mirai docs publish` uses the PR.
  - (e) F171: a second wrong test parks `bad-plan`. A first one after your rejection parks at
    once. Under supervision, the re-plan waits at `gate-plan`.
- **Usage:** about 20 real launches (R1 about 13, R2 about 7), against R7's 47 launches at an
  estimated 12–18%. That is about 5–8% of a week, under the 10% cap. If R1 or R2 needs a second
  try, stop and report before passing 10%.

### A.6 Files `mirai init --refresh` rewrites

Under `.mirai/framework/`, plus `.mirai/mirai.lock`:
- `src/agent/{build,fix,plan,review,e2e,cut-short,tdd,qa-records}.js`;
- `src/run/{drive,show}.js`;
- `src/store/{run,git,journal,run-log}.js`;
- `src/status/machines.js`, `src/lint/checks.js`;
- `src/ship/{host,gitlab,describe}.js`;
- `src/cli/commands/{discard,resume}.js`;
- `src/tickets/overview.js`, `src/review/packet.js`, `src/reports/model.js`;
- `registry/agents/mirai-{developer,reviewer}.md`;
- the docs.

It doesn't touch `.mirai/config.toml`, `.mirai/context/**` or `.mirai/records/**`.

### A.7 Q-2 in full

**Q-2 (56c-11, F176): a stopped run, then another ticket's run.**
Interview: n/a (from the brief's "a stopped run blocks only its own tickets"). Pick: ~70 (product).
- (A) **Set aside.** The new run starts. The stopped run is marked `set_aside_by: <new run id>` (it
  is never resumed by `mirai resume`). Its ticket keeps its state, its branch, its host claim (55-35)
  and its place under "needs you" in `mirai status`, the report and the end words. `mirai run <it>`
  goes on from its state, with a fresh breaker. A set-aside queue run says `mirai run <its names>`.
  - Cost: the old run's id and breaker count end there, and its report stays as it was.
- (B) **Several stopped runs.** The run state keeps a list, and `mirai resume [<ticket>]` picks
  one.
  - Cost: a schema change to the run state (a cage file), more words in `status` and the session's
    `/mirai resume`, and a rule for two stopped runs that hold the same epic.
- **Recommended: A.** It removes the dead end with the least new state, and the "still waits" line
  keeps the stopped ticket in view.

### Two developers

- **F171.** The re-plan happens on the laptop that ran the build: its store, its plan and its
  approval. The automatic approval is that developer's own opt-in (55-32). The set-aside branch
  and the ticket's host claim follow 55-53 and 55-35 unchanged, so the other laptop still sees the
  ticket busy.
- **F176.** It only concerns this laptop's run state. Another laptop's runs were never blocked by it.
- **F173.** It is local. F175 and F174 behave the same on every laptop.
- **The final two-developer rehearsal** stays at the end of the MVP (Jet). R3 needs no second home.

### What's logged

Checked against design/13 §2 and design/09 §4. 56c owns no 13 §2 row and adds no MVP field.
- **Park cause.** A second wrong test is `bad-plan`, an existing reason and not a dispute reason,
  so it has no `dispute_cause`. **Cost.** The re-plan's launches are logged as any launch, and M3
  counts the re-plan (K3).
- **Journal:**
  - `test_replaced` (`by: 'script'`, signed with the record signer): `ticket`, `files` (at most 5
    repo paths), `kept_as` (the set-aside branch), `reason` (Kai's words, at most 300 characters,
    no URL). It goes in `EVENT_TYPES`.
  - The status move `in-progress → ready-for-dev` gains the reason `red-test-wrong`.
  - The discard's `note` line gives counts (removed, kept), not names.
- **Run log:**
  - `cut_short` gains `cause` (`env-fault` | `blocked`);
  - new `host_retry`: `what` (`mr-create`, `mr-update`, `mr-find`, `api-read`), `status` (`5xx`,
    `graphql`), `ok`. No URL and no host text.
  - `run_started` gains `set_aside` (the run id it set aside).
- **Build record:** `blocked_kind`, `wrong_tests`, `unchanged`.
- **E2E record:** `planned`, `planned_file_differs`.
- **Notifications:** no new event. The words are fixed, and no file name or reason goes in them
  (55-24).
