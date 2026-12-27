---
unit: "56b"
name: fixes
status: "Spec for review; not built, not merged. Scope is Jet's decision of 2026-12-17 (external review, item 1, option A): B1, B2 and F160 (moved from 57's 57-25), nothing more. Every other choice is mine and marked as such. Q-1 = A and Q-2 = B (Jet, 2026-12-17); no question is open."
roadmap: fix unit inside the 52–56 release, before the trimmed R7 (design/21-external-review.md B1, B2, B3; findings F160)
depends_on: ["52", "53", "54", "55", "56"]
---

# Unit 56b: conventions to Kai and Rex, an honest end of a queue run, F160

## Why

- **B1.** The rules Jet signs at setup (`.mirai/context/conventions-<service>.md`) never reach the
  agents that plan, write and review the code. Their input folder holds only a root
  `CONTRIBUTING.md` or `CONVENTIONS.md`. Setup also tells people to move their `CLAUDE.md` rules
  into the conventions file, so today a migrated project **loses** its rules for Kai and Rex.
- **B2.** An unexpected error inside an unattended queue run is recorded as `finished`, with no
  report and no notification. Silence looks like success.
- **F160.** A rebase's conflict attempt pushes a commit with conflict markers to the host before
  the ticket parks. Another laptop, or a reviewer, sees broken code on the branch.

All three ship in the 52–56 release, which already needs one full red team.

## Scope

| # | What | Where |
|---|---|---|
| 56b-1 | **B1, read.** Plan, build, fix and review launches get every `conventions-<service>.md` on the integration branch's commit (the same commit as the other inputs), as `context-conventions-<service>.md`. Being on that commit is what counts: a human merged it there, and no signed approval in the local store is needed (Q-2 B). A file that fails the context lint is left out and named in `index.json` with its first error. All services, sorted, up to **128 KiB together** (Q-1); past it, left out whole and named. Placed before the root files, which stay as today | `src/agent/inputs.js` |
| 56b-2 | **B1, prompts.** Kai's plan, build and fix prompts and Rex's prompt name the files. Kai follows them, and says in the handover which rule he couldn't follow and why. Rex checks the change against them. A broken rule is a `should-fix` finding, category `convention`, quoting the rule. It is never `blocking` (see "Not in 56b"). The blind hunter lens still gets only the diff | `registry/agents/mirai-developer.md`, `mirai-reviewer.md`; `planPrompt`, `buildPrompt`, `fixPrompt`, `reviewPrompt` |
| 56b-3 | **B2, the net.** The queue's loop gets a `catch`. Any throw ends the run `stopped`, with stop reason `error` and stop code `unexpected-error`. The error's own code is kept when it is a plain word, plus where it happened. No message or stack goes into a log. The end-of-run report is saved and the run-ended notification is sent, as for any stop. The ticket keeps its state, and `mirai resume` continues it | `src/run/queue.js` |
| 56b-4 | **B2, the named sites.** In `ticketSteps`, the trust snapshot, config, keys and next-step read and the branch switch are caught, and each becomes the same `error` stop with `where` set to `next-step` or `branch-switch`. So a one-ticket `mirai run` ends honestly too | `src/run/drive.js` |
| 56b-5 | **B2, the words.** Stop reason `error` is added to the run log's schema, to the one stop-words table ("run stopped: an unexpected error") with its next command (`mirai show <ticket>`, then `mirai resume`), and to the report model | `src/store/run-log.js`, `src/run/notify-text.js`, `src/reports/model.js` |
| 56b-6 | **F160.** The conflict attempt commits locally and **doesn't push**. The host keeps MIRAI's pre-rebase push. When the attempt passes, ship or handover pushes the resolved head under the lease rule they already have. A failed attempt parks `rebase-conflict` as today, and the host has no marker commit. The clean rebase still pushes | `src/run/rebase.js` |
| 56b-7 | **Specs and docs.** 53-21 gets one sentence; 57 drops F160 (both done in this PR). F160's target becomes 56b. `docs/context.md` names the launches that read the files. The `custom-add` hint stays as it is: after 56b-1 it is safe | text only |

**Changed 2026-12-27 (F351, Jet).** In a queue run an unexpected error in one ticket's step no longer ends
the run: it parks that ticket (`unknown`), and the same error on the next ticket pauses the run. A broken
config, store, trust, key or disk, and a throw between tickets, still end it as 56b-3 and 56b-4 say. The
error's text and stack are kept in the store only (`tickets/<ticket>/crash.txt`).

**Not in 56b:** a judgment rule as the basis of a **blocking** finding. Rex's bases are ids that
MIRAI checks (`AC-…`, an ADR, a `D-n`, `C-n` or `S-n`), and convention bullets have no id. Giving
them ids, a lint rule and MIRAI's check is not trivial, so it belongs to the later
engineering-quality unit. 56b-2's `should-fix` finding is only a line in the prompt.

## Done when

1. The new and touched tests pass (appendix A.4), CI is green, and the full suite passes under
   `caffeinate -i` on Jet's Mac three times in a row.
2. **Rehearsals on the sample app with stand-in launches**, scripts in `test/probes/rehearsal56b/`
   (copied from `rehearsal56/`: `prep.mjs`, `seed.mjs`, `run.py`, `steps.mjs`, `ghapi.mjs`). Probe
   homes are `~/.mirai-probes-r56b-*`; 56 used `-u56b-*` for its second developer. Delete them once
   the results are recorded.
   - **R1, B1.** `conventions-web.md` is merged into the integration branch, and
     `conventions-api.md` is only on a feature branch that is checked out in the work tree. One
     ticket runs plan, build, review and one fix round. Each stand-in copies the `index.json` it
     gets. Pass: every one lists `context-conventions-web.md` from the integration commit, and
     none has `conventions-api.md`. Once that branch merges, the next launch gets it too.
   - **R2, B2.** A two-ticket queue, unattended. Each of three injected faults stops the run in
     turn: a broken `.mirai/config.toml` committed to the integration branch between steps
     (drive.js:650-653); an untracked file in the way of the ticket branch (:693); a throw in the
     queue outside the ticket (the net). Pass each time: run state `stopped`;
     `run_finished.stop_reason` is `error` with `error_where`; `report_saved` comes before
     `notified`; the notification reads "run stopped: an unexpected error"; nothing secret is in
     the run log. Then `mirai resume` after the fix continues the same ticket.
   - **R3, F160.** On a stand-in host, in SAMPLE-106's shape: a conflict attempt leaves the host's
     ticket branch unchanged, with no `<<<<<<<` on it. A stand-in Kai that resolves it leads to
     checks, review and QA, then exactly one push of the resolved head. A failing attempt parks
     `rebase-conflict` and leaves the host unchanged.
   - If a step fails, MIRAI is fixed, not the test, and the step runs again. Results go in
     `implementation/units/56b-fixes/test-results.md`. Usage is near zero: no real launches.
3. Findings: F160 → "fixed in 56b". B1 and B2 are logged as findings with target 56b and closed. One new finding candidate is logged: should the technical note, HLD and LLD move to Q-2 B's rule?
4. Then the trimmed R7, then the 52–56 release with its **one** full probe red team. 56b runs no
   red team of its own.

## Thudos impact

- **No extra red team.** 56b changes cage files (`src/agent/inputs.js` and the prompts). It rides
  in the 52–56 release, whose Thudos update already runs one full red team (55's "Thudos impact"
  steps 1–8, which 56 extended). `src/run/rebase.js` is outside the cage.
- **Before the first Thudos ticket after the update:** no step. Every `conventions-*.md` already
  on `mirai/pilot` reaches Kai and Rex. No approve command is needed.
- **What changes for Jet:** Kai's plans and code follow Thudos's merged rules. Rex may raise more
  `should-fix` findings (category `convention`), which go to the follow-up list and never block. An
  unattended run that hits an unexpected error says so, with the report. A conflict attempt on
  BKT-… never shows marker commits on GitHub.
- `mirai init --refresh` rewrites the files listed in A.5. It doesn't touch `.mirai/context/**`.

---

## Appendix

### A.1 Evidence (main e3489bb8)

| Item | Where |
|---|---|
| Root files only | `src/agent/inputs.js:34` (`CONVENTIONS`), read at `:194-201`. Used by plan (`src/agent/plan.js:439`), build and review (`src/agent/build.js:502`, `adrContext: state === 'in-review'`), fix (`src/agent/fix.js:304-307` builds on `given.inputs`) and trace (`src/trace/item.js:81`, `src/trace/gate.js:33`) |
| Document agents do get them (work tree) | `src/nora/run.js:168-175`, `src/tess/run.js:425-432`, `src/design/run.js:199-206`, `src/verify/run.js:207` |
| Approval | `contextApproval(store, path, bytes)`, `src/cli/commands/approve.js:1429` (this store's journal); not used by 56b (Q-2 B). Kinds in `src/lint/context.js:30-36` |
| Room | Review keeps plan inputs within 1 MiB and 27 files (`src/agent/review.js:59`); the launch cap is 32 files and 4 MiB (`src/launch/strict.js:63`) |
| Prompts | Kai: `registry/agents/mirai-developer.md:9-13` ("the project's conventions"), with no file named. Rex: `mirai-reviewer.md:9-20`, and the bases in `src/agent/review.js:262-268`. The ticket planner (Tess) already names `context-*.md` (`mirai-ticket-planner.md:49-50`): no change |
| The hint | `src/setup/custom-add.js:63`: "setup puts its rules in conventions-<service>.md". Safe after 56b-1 for the code launches. QA and e2e still don't get the conventions; they test behaviour, not code rules |
| B2 | `src/run/queue.js:303` (`ticketSteps`) inside `try` `:216` with only `finally` `:363`. The finally writes `finished` when `stop` is null (`:366`). The report (`:386-394`) and notification (`:398-403`) run after the block, so a throw skips them. `stopReasonOf` `:78-89`. `src/run/drive.js:650-653` and `:693` have no catch. `driveTicket` saves its report in its own `finally` (`:478-512`), but logs no stop code for a throw |
| F160 | `src/run/rebase.js:169` (the review says `src/epic/rebase.js`; the file is `src/run/rebase.js`): `pushRebased` after the conflict commit. Leases already allowed: `src/ship/ship.js:138-147`, `src/handover/handover.js:114-120` (the host at MIRAI's last `pushed` sha) |

### A.2 Choices (mine)

- **What counts (56b-1, Jet Q-2 B).** Presence on the integration commit; the human merge is the
  gate. The bytes come from that commit, never the work tree. This **differs** from the technical
  note, HLD and LLD, which need this store's signed approval (`approvedDesignDoc`,
  `inputs.js:105-120`). 56b doesn't change them. **Finding candidate:** whether they should move to
  the same rule later.
- **Lint (mine).** The context lint applies cheaply: `lintText` (`src/lint/lint.js:435`) is a pure
  text check, and its registry and config come from the same trust snapshot. It runs with
  `approving: false`. Errors leave the file out; warnings (such as a missing example) don't.
- **Order.** Context conventions come before the root `CONTRIBUTING.md`/`CONVENTIONS.md`, so at
  the cap the signed rules win.
- **No secrets (56b-3).** `run_finished` gets `error_code` only when it matches
  `^[a-z][a-z0-9_-]{0,63}$`, and `error_where` from a fixed list (`next-step`, `branch-switch`,
  `queue`). The error's message is printed in the run's terminal only. It never goes to a log, the
  report model or the notification.
- **The catch scope (56b-3).** The whole queue loop, not only line 303. A throw in the pick or in
  the progress write ends the same way. A throw inside the `finally` itself is out of scope.

### A.3 Clash check (2026-12-17)

| Against | Result |
|---|---|
| **main** (52–56 merged, not released) | 56's report saver and `sendNotify` are reused, not changed. 55's `stop_reason` pattern gains one value; 56's stop-words table gains one row (K10's "every value of `stop_reason`" rule holds). 53-21's conflict attempt changes only in what reaches the host |
| **PR #241 (P02/P03)** | No shared file (`src/doctor/platform.js`, `src/cli/commands/doctor.js`, `test/probes/linux/**`). Its `cage-unchanged` test compares its branch with its merge base. After 56b merges, #241 must merge main before that test means anything. No code conflict |
| **57's spec** | 57-25, C10, R5 and F160's mentions move to 56b (done in this PR). 57's Q-9 B (Phase 1a as a patch release) loses F160, which was one of its reasons; the cost review still justifies it. `src/store/run-log.js` and `test/store/logs.test.js` are touched by both (56b: `run_finished`; 57-6: `agent_run`). 56b merges first, and 57 rebases |
| **The review's order** | 56b, then the trimmed R7, then the release: the same order as `design/21` "Combined order" 1–3 |

### A.4 Tests

- `test/agent/inputs.test.js` (new): a file on the integration commit arrives with no local
  approval; a file only on a feature branch or only in the work tree isn't given; a file with a
  lint error is left out and named; at the 128 KiB cap the last
  file is left out whole; a root `CONVENTIONS.md` is still given.
- `test/agent/plan.test.js`, `build.test.js`, `review.test.js`, plus a fix-round case: the file is
  in each launch's inputs and named in each prompt. The blind hunter's inputs don't have it.
- `test/run/queue.test.js`: a throw from `ticketSteps` gives `stopped`, `stop_reason: error`, the
  report saved, one `run-ended` notification and no message in the run log. The same for a throw
  in the pick.
- `test/run/drive.test.js` (or `queue.test.js`): a throw at the snapshot or config read and at
  `switchBranch` gives the `error` stop with `where`, for both `driveTicket` and the queue.
- `test/run/notify-text.test.js`, `test/store/logs.test.js`: the new value and fields.
- `test/run/rebase.test.js`: a conflict leaves the stand-in host's branch unchanged; a passed
  attempt gives one push of the resolved head; a failed one parks with the host unchanged; a clean
  rebase pushes as before.

### A.5 Files `mirai init --refresh` rewrites

`src/agent/{inputs,plan,build,fix,review}.js`, `registry/agents/mirai-{developer,reviewer}.md`,
`src/run/{queue,drive,rebase,notify-text}.js`, `src/store/run-log.js`, `src/reports/model.js` and
`docs/context.md`, all under `.mirai/framework/`, plus `.mirai/mirai.lock`.

### Two developers

Both laptops' Kai and Rex get a conventions file as soon as it is merged into the integration
branch, with no step on either laptop (Q-2 B). F160
helps two laptops directly: the other laptop never fetches a marker commit, and 55's `ticket-busy`
claim stays on the last good push.

### What's logged

Checked against design/13 §2 and design/09 §4. 56b owns no 13 §2 row and adds no MVP field.
- **Run log:** `run_finished.stop_reason` gains `error`; new optional fields `error_code` and
  `error_where`; `stop_code: unexpected-error`. No message, stack or path.
- **Input index** (per launch, already kept): the context conventions files in `files`, and the
  ones left out in `left_out` with why.
- **Rex's findings:** the new category `convention` (`should-fix` only), read by 56's views as any
  other category.
- **Journal:** nothing new. F160's `rebased` line is unchanged, and the attempt's `lease` is
  `null`.

### Open questions

**Q-1 (56b-1): which `conventions-<service>.md` go to a ticket?**
Interview: n/a (from the brief). Pick: ~75 (design).
- (A) **All files on the integration commit, sorted, up to 128 KiB together;** past it, left out whole and named.
  Simple, and right for one or two services (the sample app, Thudos).
- (B) Only the services whose `project-<service>.md` `root` holds a file the plan declares. The
  plan step has no declared files yet, so it would get all of them, and build and review only
  some. Safer on room, but more code, and the plan and the build would see different rules.
- **Recommended: A.** A per-service filter can follow when a project has many services.
- **Jet picked A (2026-12-17).**

**Q-2 (56b-1, two developers): whose approval counts?**
Interview: n/a. Pick: ~70 (product).
- (A) **This store's signed approval,** as for the technical note, HLD and LLD. The second laptop
  approves once (`mirai approve --file …`).
- (B) The file's presence on the integration branch, which a human merged. No extra step for a
  colleague, but a rule merged without approval would steer Kai.
- Recommended was A.
- **Jet picked B (2026-12-17).** The trade-off he accepted: a merged rule that nobody approved can
  steer Kai and Rex, and the merge is the human gate. This differs from the technical note, HLD
  and LLD rule, which stays as it is in 56b. Whether they move to the same rule is logged as a
  finding candidate.
