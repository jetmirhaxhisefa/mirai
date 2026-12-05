---
unit: "51f"
name: ticket-path
status: "built unattended (Jet approved unattended work); waiting for Jet's review. Not merged."
roadmap: none (fixes from the pilot; findings F33, F39, F41, F42, F44-F48, F52, F56-F59, F61-F63, F65-F69)
depends_on: ["23", "24a", "28", "39", "49", "50", "51", "18a", "21f"]
---

# Unit 51f: a ticket can reach its merge request without terminal repairs

## Why

A four-day pilot never reached a merge request. Each stop needed the owner to repair something by
hand, and several stops had no way out at all. The bar: for one small feature the owner only
answers the interview, approves documents and reviews the merge request.

## Scope and decisions

Each decision was taken without a question, as asked. Change any of them at review.

### 1. A finding about a locked test (F61, F63)

| Decision | Trade-off |
|---|---|
| A fix round may change a red-check test file when a blocking finding names it, as its `file` or by its full path in its claim or suggestion | A path mentioned in passing unlocks it too; the guards and the re-review bound that |
| It covers findings from the reviewer, QA, Ivy's E2E step and your send-back | Send-back wasn't asked for; without it your own comment about a test would dead-end |
| The unlock lasts through the failing-test rounds that follow, until the checks are green; then the file is locked again | Longer than "that round": otherwise a typo in the new assertion is a dead end |
| A test file that existed when the branch started stays protected as before | A finding about an old test still needs a `test-change` in a new plan |
| Guards: no new skip or focus marker; no level runs fewer tests or skips more than before the round; each planned test in a changed file still runs | Counts are per level, not per file: a dropped unplanned case replaced elsewhere passes the count. The reviewer is told to look |
| Recorded in the store, the run log (`test_unlock`), the reviewer's inputs, the MR description and `review-mr` | A weakened assertion is still only caught by the reviewer and you |
| Rows confirmed red are remembered per ticket; on a later plan such a row (same Test ID) may pass | A re-plan that reuses an ID for a different test is accepted if it passes. New red rows must still fail |

Not done: QA findings carry no file, so one unlocks only when its text names the file.

### 2. A login that works (F65, F68, F69)

| Decision | Trade-off |
|---|---|
| `setup verify-app` and `doctor` (item QA login) say what to add when the `qa-explore` service has no password variable. MIRAI edits no project file | You still make that edit |
| `${NAME}`, `$NAME` and a variable of the same name count, not only the literal value | |
| `setup done verify-app` logs in once in a fresh test copy with a browser script MIRAI writes; no model | Needs a login form with a password field (name-then-password works too). Other logins use `--login stub` |
| Seeding is checked through the login, not configured: the refusal says to migrate and seed in the app's start | A project that doesn't seed still needs that edit, once |
| Doctor's check is static (no Docker), and not a night check | A login broken later shows only at QA |

### 3. "new" in the Code map (F62, F22)

`new`, `create`, `modify`, `update`, `delete` and their forms become `add`, `change`, `remove`.
Other words are still refused. A re-plan on a branch with a build counts the branch's files in the
lint and gives the developer `branch-files.json`. A `bad-plan` park prints its first problems.

### 4. One `Next:` line (F57-F59)

| Decision | Trade-off |
|---|---|
| Ticket commands, runs and refusals (exit 4 or 5) end with `Next:`, from the ticket's state or the refusal's own hint, with both forms where both exist; gates name the terminal only | A refusal that names no command and has no ticket gets no line: inventing one is the bug being fixed. Usage and config errors get none. Document commands (`write`, `tickets`, `approve --file`) keep their own last lines |
| `run`'s prose line is now "what to do:" above the `Next:` line | |
| The `/mirai` command text says: start tickets with `run`, show `Next:` word for word, never invent a step | Model behaviour; not proven by a test |

### 5. Earlier approved fixes

- **F39:** inconclusive cases run again at the end of the same run, up to 12 runs each, one at a
  time. A fail is never run again; 3 real passes are still needed. This replaces the unmerged 51d
  branch (extra attempts in place); drop 51d.
- **F42:** the debug script reads `PLAYWRIGHT_BASE_URL` too.
- **F41:** the password is looked for as a whole word, outside MIRAI's keys and variable names; an
  ordinary dummy word (`password`, `secret`, ...) isn't looked for at all. Trade-off: such a value
  could appear in a map; it protects nothing.
- **F44:** `doctor` (and `init --refresh`) render with the context approvals, as `render` does.
- **F67:** after a project change, `redteam status` and launch refusals name `--kept`.
- **F33:** `redteam run` refuses inside a Claude Code session, and from `/mirai` it is now yours
  (a terminal command, like a gate). This removes 21f's cost-and-code consent from the session.
  The build runner is unaffected.
- **F47:** `setup done connect` needs `[tickets] key_prefix`; Tess's refusal names the integration
  branch and says when the key is only in your work tree. MIRAI proposes no prefix.
- **F66** (already on the branch): QA checks the ticket's own criteria.

### 6. What would recur on Thudos (added 2026-12-05, Jet's "go")

Decided without a question, as asked.

| Decision | Trade-off |
|---|---|
| F52, F57: `mirai_status` waits up to 45 s for news, so the session calls it again instead of pacing itself or asking whether to keep checking. The command text and skill say what runs, whether you act, and the `Next:` line | One status call can hold for 45 s. What the model says is not proven by a unit test; the rehearsal watches it |
| F52: your typed `/mirai <command>` is the yes; for anything else the session says what starts and waits | Relies on the model; Claude Code's permission prompt stays the hard gate |
| F45, F46, F48: `write`, `tickets`, `design`, `approve --file` and `show <initiative>` end with "Where you are": step n of 4, what comes after, what a change costs now, one `Next:` | Four more lines per document command; the document links are no longer the last lines (38) |
| F46: the interview skill names the order and hands over to Arlo before Tess; the restatement says what comes next | The number of approval stages is unchanged (a lighter track stays a B-checkpoint question) |
| F56: the next ticket number also skips keys on every local and remote-tracking branch and in MIRAI's journal | A branch not fetched is not seen. F56's branch syncing for a lone ticket is not done |
| F68: `mirai run` logs the test user in before it plans a ticket | A few minutes and the app's containers at each new ticket |
| The track question shows what each track asks you to approve, and recommends `quick` when one ticket covers it | Model behaviour |
| F53: `mirai tickets` runs the epic's reader test when its set is ready | One more short model run per set; not covered by a unit test |
| F54: the set's approval also runs the merge's folder lint on the files it signs | Links in documents it doesn't sign are still only caught at the merge |
| F60: the inbox's plan line gives the plan's full path | No link or summary |
| F46: after the set's approval the block names each ticket's own approval | One approval per ticket stays |

Not done: F49-F51, F55; a `resolve` command for dead ends (from the other projects' research), a desktop notification.

## What's logged

Checked against design/13 §2 and design/09 §4: no MVP field changes. New: the run-log line
`test_unlock` (round, source, files, finding ids); store files `tickets/<t>/test-unlocks.json` and
`red-confirmed.json`; the QA login check's test run is kept like any test run. Section 6 logs nothing new.

## Tests

See test-results.md.

## Done when

The suite and the red team are green on the runner, the rehearsal is run, and Jet reviews.
