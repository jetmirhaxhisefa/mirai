# Unit 56b test results

Branch `unit/56b-build` (draft PR #246, https://github.com/jetmirhaxhisefa/mirai/pull/246), on
`origin/main` 5587cc9a (the 56b spec, #244, merged in). Rehearsals on 2026-12-17, sample app,
stand-in launches only (no Claude token), probe homes `~/.mirai-probes-r56b-*`.

## Unit tests

| Row | Test |
|---|---|
| 56b-1 (B1, read) | `test/agent/inputs.test.js` (new, 7 tests): every conventions file on the integration commit, sorted, as `context-conventions-<service>.md`; a branch-only file ignored; a lint error, a link, a file over the 128 KiB cap left out and named in `index.json`; placed before the root files |
| 56b-1, 56b-2 (B1, prompts) | `test/agent/review.test.js` (3 new launch tests): plan, build, review and a fix round each get the file and name it in the prompt; Rex's line says `should-fix`, category `convention`, never `blocking`; the blind hunter gets neither the file nor the line; with no file, no prompt mentions one |
| 56b-3, 56b-4, 56b-5 (B2) | `test/run/error-stop.test.js` (new, 6 tests): the words; the queue's net after a ticket's steps throw; a throw in the pick; a broken config between steps (`next-step`), then `mirai resume`; one-ticket `driveTicket` with a broken config; the branch switch (`branch-switch`). Each: run `stopped`, `stop_reason` `error`, `error_where`, the report saved before the notification, no message in the log |
| 56b-6 (F160) | `test/run/rebase.test.js` (new test): a conflict attempt leaves the host's branch unchanged, with no markers; a resolved head goes up once through the lease; a failed attempt parks with the host unchanged |
| 56b-7 (red team text) | the words only (`src/redteam/move.js`, `docs/red-team.md`): "about 42–80 minutes" |

The spec names `test/store/logs.test.js` and `test/run/notify-text.test.js` for the new log fields
and words. They are covered in `test/run/error-stop.test.js` instead, and the existing
notify-text test walks every `stop_reason` in the schema, so it covers `error` too.

## Full suite (macOS, `caffeinate -i npm test`)

Once, on c1a76b49 (all of 56b's code; the F170 one-line fix, e4ec609d, landed while it ran): **1714 tests, 1714 pass, 0 fail**, 68 min. The F170 test passes on its own (`node --test test/sign/token.test.js`: 8 pass) and in CI.

## CI

GitHub Actions, ubuntu, node 22 and 24: **green** on e4ec609d (run 50022231336). Earlier green: f1dba462 (run 50015330255).

## Rehearsal harness (`test/probes/rehearsal56b/`)

Copied from rehearsal56 (`prep.mjs`, `seed.mjs`, `run.py`, `steps.mjs`, `ghapi.mjs`, `mi.mjs`).
Changed or new:

- `prep.mjs`: prefix `.mirai-probes-r56b-`; no keychain, no real claude (`standin.json`
  `{"real":[]}`, a dummy token); runs `mirai init --refresh` in the pty; a stand-in
  `terminal-notifier` on PATH that writes each desktop notification to `<work>/notify.log`.
- `steps.mjs`: the fix step's stand-in answer; every launch keeps its `index.json`, its file list
  and its prompt in `<work>/fake/cap/`; a one-time first review answer per ticket; one injected
  fault after a named step (`inject.json`: `break-config`, `block-branch`, `null-result`).
- `run.py` passes the harness's `R56_*` switches. `tickets.mjs` adds scenarios r1, r1b, r2, r3.
- `lib.mjs` (helpers), `r1.mjs`, `r2.mjs`, `r3.mjs` (the rehearsals), `fresh.sh`, `clean.sh`.

## Rehearsals R1–R3

| R | Home | Result | What was seen |
|---|---|---|---|
| R1 (B1) | `j3qMK6` | **pass** 24/24 (after 2 harness fixes: `init --refresh` in prep; the review finding on the ticket's own line, so it isn't downgraded as pre-existing) | `conventions-web.md` merged on main, `conventions-api.md` on `feature/api-rules`, checked out when each run started. SAMPLE-140: plan (gate, approved in the pty), red, green, review (one blocking finding), fix, review. Each of the 6 launches' `index.json` lists `context-conventions-web.md` from `.mirai/context/conventions-web.md` at the integration commit; none has `conventions-api`; each prompt says "context-conventions-web.md is the project's conventions"; Rex's says `should-fix`, category `convention`. After the api branch merged, SAMPLE-141's plan got both, sorted |
| R2 (B2) | `fQs9Vt` | **pass** 29/29 (after 2 harness fixes: the broken config committed with git plumbing, then pushed to the host as a merge would be) | A two-ticket queue (SAMPLE-142, -143), three faults in turn, each run being the resume of the one before. 1: a broken `.mirai/config.toml` on main after the build: `error_where` `next-step`, `error_code` `syntax`. 2: an untracked file in the way of the ticket's branch after the review: `branch-switch`, `git-failed`. 3: a step that returns nothing (a throw outside the named sites): `queue`. Each: run `stopped`, `stop_reason` `error`, `stop_code` `unexpected-error`, `report_saved` before `notified`, the desktop notification "MIRAI: run stopped: an unexpected error. mirai show SAMPLE-142, then mirai resume", no path, message or secret in the run log; the terminal said the error. `mirai resume` continued the same ticket each time (SAMPLE-142 at review, then at QA; SAMPLE-143 at QA, its review record having been saved); the queue ended `finished`, both PRs open |
| R3 (F160) | `el9MBr` (last run) | **pass** 14/14 (after 3 harness changes: SAMPLE-106's shape is `mirai send-back` on a shipped ticket, since built → in-progress is your move; a baseline for main's new commit; the marker check on what the host's branch pointed at, not on MIRAI's own prompt text in the prep commit) | SAMPLE-144 and -145 shipped (branches on the host), then a line on main where both add theirs. `mirai send-back SAMPLE-144`: rebase (conflict, one attempt), fix (stand-in Kai resolves), review, QA, proofs, ship. The host's branch moved exactly once (2 → 3 reflog entries), to the resolved head `74fb810`, which has no marker; no tip it ever showed had one. `mirai send-back SAMPLE-145` with a stand-in Kai that gives up: parked `rebase-conflict`, the host's branch unchanged. Seen and logged (F169, open): the attempt commit, with its markers, is an ancestor of the resolved head, so it is in the PR's commit list |

Probe homes deleted after the results were recorded.

## Red team

No red team ran (the caller's rule): **the cage changed**. `src/agent/inputs.js` adds files to
the launch's input folder, and the plan, build, fix and review prompts and both agent definitions
(`registry/agents/mirai-developer.md`, `mirai-reviewer.md`) changed; `src/redteam/move.js` changed
too (its text only). The release's one full red team covers 56b.

## Deviations

- The full suite ran **once**, not three times in a row as "Done when" 1 says: the caller's
  instruction (another agent prepares R7 meanwhile).
- B2's net now also turns `nextStep`'s own refusals and snapshot refusals inside `ticketSteps`
  into `error` stops, as 56b-4 says; their message and hint are still printed in the terminal.
- F170 (the coordinator's request): `mirai token status` never says "-1 days ago" (clamped at 0), fixed in 56b with its test.
- New findings, open, for Jet: F167 (should the technical note, HLD and LLD move to Q-2 B's
  rule), F168 (a clean rebase push, then a conflict attempt before ship: ship's lease stops
  `remote-moved`), F169 (the attempt commit in the PR's history). None changes 56b's scope.
