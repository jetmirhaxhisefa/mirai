# MIRAI audit: what stops an unattended epic run (read-only, 2026-12-21)

Sources read: docs/autonomous.md, run.md, judge.md, config.md; src/run/exits.js, queue.js, end-report.js, drive.js (greps); src/agent/always-wait.js; src/launch/strict.js; src/loop/guard.js, ledger.js; design/07, design/21; findings.md from origin/docs/f218 (F1–F242, about 236 rows; F40, F223–225, F230 and F235 are absent from the file). Counts in section 4 are my own sorting of one-line descriptions: approximate, and one row can fit two groups.

## 1. Stop kinds

Code map: `src/run/exits.js` (the recovery map, a table of kind and code to owner, commands and ladder) and `GOES_ON` at `src/run/queue.js:39`.

Scope rule, stated at queue.js:32-36. In a queue, `gate-plan`, `gate-qa`, `gate-proofs`, `parked` and `needs-you` stop only that ticket, and the run moves on. Everything else ends the whole run. A ticket another ticket depends on (`after`) is not reached while the earlier one waits. That is why F240 happened: the epic's high-risk tickets BKT-61 and BKT-62 gate all the others.

| Stop | Trigger | Scope | Resolved by | Reason shown to the human? |
|---|---|---|---|---|
| gate-plan | The plan is not auto-approved: supervised, or on the always-wait list (section 3) | Ticket | Human: `mirai approve T --plan` in a terminal, then `mirai run` again | Yes, in a "gate block" (F95/F111). After F147 the first line can be missing. |
| gate-qa | `gates.qa = "human"` (default is `auto`) | Ticket | Human | Yes |
| gate-proofs | The session has no machine key | Ticket | Human: `mirai gate record` | Yes |
| parked (15 reasons: cap, budget, repeat, no-progress, environment, rebase-conflict, bad-plan, scope, disputed, high-risk-review, bad-verdict, sign-proofs, deps-review, adr-conflict, qa-blocked) | Loop guard or a step | Ticket | Human only (`unpark --retry`, `--replan`, `--accept`, `--drop`). The recovery map says "never escalated". | Reason code plus a note. F184 and F242 show gaps in the wording. |
| needs-you, MIRAI-owned (`build-*`, `fix-*`, `recheck-*`, `plan-*`, `review-*`, `qa-*`, `e2e-*`, `proofs-*`, `rebase-*`, `max-steps`) | A step stopped, a launch failed, or a check could not judge | Ticket | MIRAI. If the same stop returns with nothing changed it climbs fresh, clean-rebuild, replan-clean, then parks as `repeat` (exits.js:119-176, new in 56d). Light steps have only fresh then park. | A line "MIRAI's: it tries X". F242: a refused launch printed "a step was refused" with no reason. |
| needs-you, human-owned (`ship-*`, `land-*`, `no-plan`, `no-branch`, `review-protected`, `qa-rejected`, `state-*`) | The host or CI refuses, a protected path, a state mismatch | Ticket | Human | Yes |
| refused (about 25 codes: dirty-tree, wrong-branch, remote-moved, gh-auth, docker-down, merge-method, epic-blocked, host-transient, plan-not-approved, baseline-grew, needs-machine-key …) | A precondition of the run path fails | **Whole run** (the table lists these as run stops). Skips such as `epic-busy` and `ticket-busy` only skip the ticket. | Human | Usually. The rest of the refusal codes are bucketed into `NOT_A_STOP` families, whose line is the error's own hint. |
| limit: usage-reserve / week-max / night-max | Usage caps (section 2) | Whole run | Human. The reserve can be lifted for one ticket from the session since 51o; the others cannot. | Yes |
| limit: 5-hour window | Claude usage window | Run waits and continues, up to `max_wait_minutes` (300) | Automatic | Yes (a "paused" line) |
| limit: weekly | Claude weekly cap | Whole run | Human (`mirai resume`) | Yes |
| max-hours | `run.max_hours` reached (no default, so none unless set) | Whole run | Human | Yes |
| breaker | 2 environment faults in a row (Docker, login, disk). One fault waits 60 s and retries. | Whole run | Human (`mirai resume`) | Yes, fault code and fix |
| power | Under 20% battery, or sleep | Whole run | Human | Yes |
| interrupted, error, fault | Ctrl-C, an unexpected throw, a fault the breaker stopped on | Whole run | Human (`mirai resume`) | Before B2 (F166) an unexpected throw was recorded as `finished` with no report. Fixed in 56b. |
| baseline | A new known failure on the integration branch, or an incomplete baseline | Whole run | Human (`mirai baseline`, `--force`) | F129: the stop did not name the failing test. |
| redteam-stale | A Claude Code or host change makes the red-team result stale | Whole run | Human, in a terminal outside Claude Code, 15–80 min (F144, F121) | Yes |
| nothing-ready | Only tickets that wait for approval remain | Whole run (normal end) | Human, then re-run by hand. F240: three re-runs before the epic ran alone. | Yes |
| `max-steps` | More than 40 steps in one run of a ticket (`drive.js:70`) | Ticket | MIRAI (park ladder) | Yes |

## 2. Hard limits and caps

| Limit | Value | Where | When hit |
|---|---|---|---|
| Review/fix rounds per ticket | 2 (3 if high risk), configurable 1–10 as `loop.rounds` and `loop.rounds_high_risk` | `src/loop/guard.js:29,85-98` | Park `cap`. Only a human grants more (`gates.new-budget` is always human). |
| Re-plans per ticket | 1 | exits.js `replan-clean`, `replanUsed` | No second automatic re-plan. Park `repeat` or `bad-plan`. |
| Red rounds before the test lock | 2 | `src/agent/tdd.js:20` | Build blocked or parked. |
| Fix rounds in one call | 10 | `src/agent/fix.js:45` | Ends the call. |
| Escalation ladder | Each level once, 4 levels | exits.js | Ends in a park (`repeat`). |
| Launch input files and bytes | 32 files, 4 MiB; a file past it is left out whole | `src/launch/strict.js:63`; `src/agent/inputs.js:26,339` | A ticket's own input files (`ticket.md`, plan) over the cap throw `inputs-too-large`. The likely cause of F242's review stop. |
| Blob and diff cap | 4 MiB per blob | `src/review/diff.js:17` | The file is not reviewed. There is no diff-line cap. |
| Review related files | 20, scan 3000 files / 512 KiB | `src/review/whole-change.js:25-28` | Context is silently truncated. |
| Plan size | 256 KiB; 60 turns | `src/agent/plan.js:64-65` | Plan fails. |
| Build / fix / E2E / QA / review turns | 150 / 150 / 120 / 120 / 80 | `build.js:63`, `e2e.js:64`, `qa.js:60`, `review.js:54` | A `blocked` or `needs-you` step. |
| Launch wall-clock | build 60 min, e2e 45, QA 45, review 30 | the `*_TIMEOUT_MS` lines in those files | The step stops, a ladder fresh try follows. |
| Steps per run of a ticket | 40 | `src/run/drive.js:70` | `max-steps`. |
| Usage caps | night_max 15% (12 h), week_max 60%, reserve 40% (checked before each ticket against a 2% estimate) | `src/config/defaults.js:68`, `src/loop/ledger.js:19,117` | The whole run stops (F127). |
| Wait for the 5-hour limit | 300 min | `src/run/pause.js:10` | The run stops. |
| `run.max_hours` | none by default, 1–72 | config-schema.js:481 | The run ends between steps. |
| Breaker | 2 faults (1–20) | docs/run.md:115 | The run stops. |
| Battery | 20% | docs/run.md:117 | The run stops. |
| CI wait at land | 20 min (`land.ci_wait_minutes`) | docs/run.md:195 | Stops for the human with the pending checks. |
| Epic size | 20 tickets (2–50, `docs.limits.epic_tickets`) | docs/config.md:228 | The lint fails. F232: no way past it, a fix is planned for 58a. |
| Claude Code version age | A new ticket does not start once a newer Claude Code has waited more than 7 days | docs/run.md:119 | Needs a human to run the red team. |
| New dependencies | `DEFAULT_MAX_ADDED` 50 | `src/agent/install.js:38` | Refused. |
| Review notes | 40 / 16 KiB; QA findings 30 | `review-notes.js`, `qa.js:65` | Cut off. |
| Pending always-human gates | `gates.new-budget`, `unpark`, `context`, `clean`, `production`, `tickets`, `design`, `prd`, `brief`, `merge`, `instruction-files` | docs/config.md:189-208 | Always `human`; `"auto"` is refused as a config error. |

## 3. Always-wait list, gates, and touches for a 19-ticket epic

**Always-wait list** (`src/agent/always-wait.js`, `ALWAYS_WAIT_RULES = 1`). A plan waits for a human even under autonomy when it has:
- high risk;
- protected paths;
- new dependencies;
- changes to existing tests;
- a departure from a D-n decision in the technical note;
- a no-test row;
- install-script changes;
- no `red` row (F104), which means that a project with `tdd = "after"` never gets an automatic approval;
- a re-plan after the developer rejected a plan.

**Approval gates that are always human:** brief, PRD, design (HLD, ADR, LLD), the ticket set, context and journeys changes, rounds beyond the cap, every unpark, `mirai clean`, production, the epic merge, a changed instruction file, and the proofs unless a machine key is present. Setting up autonomy also needs three things together: `autonomous_allowed` in the project, a personal setting, and a signed opt-in. It needs a machine key published on the integration branch.

**Touches for BKT-60 (epic plus 19 tickets), counted from F231–F242 and docs.**
- Documents before any code: brief, business change, questions list, research, HLD, LLD, 3 ADRs, 4 open decisions and the epic with its tickets as one set. That is roughly 8–10 separate commands. F237 recorded 4 failed approvals in a single feature, each after a human had read and decided.
- 19 per-ticket approvals, because the set approval does not move a ticket to `ready-for-dev` (F239, `src/documents/position.js:100`).
- Plan approvals: 19 if supervised. With autonomy on, only plans on the always-wait list wait. In that epic at least 2 are high risk (BKT-61, BKT-62), and plans with no red row or touching tests add more.
- 3 `mirai run` re-invocations by hand while the first plans wait (F240).
- Per-ticket: any park, any `needs-you` the ladder cannot clear (host, CI, rebase conflict), and a QA gate if enabled. The pilot's per-ticket judging also asks for minutes at each merge (`docs/judge.md`).
- 1 epic merge. Each epic is merged by the human; nothing merges it automatically.
- The red team after any Claude Code update (a terminal outside the session, 15–80 min).

My count of the minimum with autonomy on and no parks is **about 30–35 touches**: about 10 document approvals, 19 ticket approvals, the always-wait plans, the re-runs and the epic merge. That ignores parks. Supervised, it is about 50. The 58a plan has three changes that would remove about 20 of them: a set approval that makes tickets ready, a queue that stays alive and resumes after an approval, and a per-run autonomy flag (F239–F241).

## 4. Findings grouped by root cause (about 236 rows; approximate)

| Root cause | Count | Examples |
|---|---|---|
| Missing reason, wrong or confusing next step, session UX | about 40 | F57–60, F84–85, F95, F111, F117, F128–129, F147, F153–163, F181–185, F190, F192, F194–196, F220–221, F227–229, F242 |
| Setup, environment fit, detect misses, install and updates | about 32 | F1–11, F13, F15–17, F29–30, F37–38, F43–44, F47, F50, F69, F92–93, F137, F141–142, F145, F152, F197, F199 |
| Linux and sandbox observations (P02/P03), not failures | 18 | F200–217 |
| Test and QA gaps, agent quality (false green, unreachable data, e2e step cost) | about 28 | F32, F61, F64–66, F68, F75–78, F86, F91, F96, F102–107, F130, F164, F174, F177–178, F191 |
| State-machine mismatch and dead ends (no way out from a state) | about 28 | F23, F28, F63, F79, F81, F98–101, F112–113, F131, F133, F138–139, F146, F160, F171–173, F176, F179–180, F183–186, F136 |
| Red team and Claude Code version drift | about 22 | F12, F33–36, F39, F42, F67, F70, F80, F87, F89, F114–115, F120–121, F126, F134, F144, F198 |
| Plan lint and document checks (false positives, over-strictness) | about 22 | F14, F18–22, F24, F53–54, F62, F110, F116–119, F122–123, F236–237 |
| Autonomy and approval multiplication | about 9 | F82, F85, F94, F222, F238–241 |
| Limits too small or too rigid | about 6 | F127 (usage reserve), F232 (epic size), F242 (32-file input cap), F106 (e2e cost), F144 (time estimate), F151 (skip loop) |
| Test flakiness and housekeeping | about 8 | F135, F140, F170, F187–189, F234 |

Fewer than ten rows are plain limits. About 100 are missing or misleading information, and about 70 are state or document-check logic that does not fit real work. The late rows (F218–F242, from the Thudos epic) are mostly about approvals, checks that run only at approve time (F236, F237), and the run not waiting for the human (F240), not about agent quality.

## 5. Assessment

It is a **structural design problem that shows up as many small bugs.** The evidence for that is the finding rate, which does not fall. F1–F100 were mostly setup. After the 56d recovery map and the loop guard, the late rows still show new dead ends (F171–F186). One of those, F239, is a basic design choice, not an oversight. The team fixes each row in a unit and a new one appears at the next ticket shape (a test-only ticket F110, a lone ticket F98 and F113, an e2e ticket F174, an epic F239–F242). Design/21 itself says "the stop decision keeps moving later" (A.4.1) and the C checkpoint of 15 judged tickets has not been measured.

Design choices that create the most stops:

1. **Autonomy is a plan-gate switch, not a run mode.** Autonomy only skips plan approval for plans that pass 9 always-wait rules. Everything else is a stop: each ticket needs its own approval before it can run (F239), a queue run ends rather than waiting for an approval (F240), and the switch was per developer and per project, not per run (F241, rejected by Jet 2026-12-21 and planned for 58a). Evidence: `GOES_ON` in queue.js, `alwaysWait`, docs/autonomous.md.
2. **Check-at-approval design: gates and lints run late and in different places.** Approve, publish, merge and `mirai lint` each run their own checks and disagree (F236 false gaps, F237 four failed approvals, F116–117 an approve that cannot succeed). The late-bound lints reject plans for format problems the system could fix itself (F62, F122, F123, F24). 58b plans to auto-fix pure format problems.
3. **A recovery path only for "known" failures; parks are human-only by rule.** The 15 park reasons all need a human ("A.4: never escalated"). The ladder works only for step stops, and its first versions left old branch, build.json and test locks behind (F186, F139, F179, F180). The red-test lock plus the one re-plan produced F63, F99, F100, F171 and F172. Dead ends keep appearing because each state has to name its own exits.
4. **Fixed small caps with no human-free way past them.** 2 review rounds, 1 re-plan, a 40% usage reserve, a 32-file input cap, 20 tickets per epic, and 2 faults for the breaker. Each is sensible alone. Together they turn a large ticket or an epic into a stop, and the only way past each is a human editing a config file or an approval (F127, F232, F242).
5. **Security cage coupled to the Claude Code version.** The red team must be green for the exact version the agent launches with. Any Claude Code auto-update can stop the next ticket, and the red team takes 15–80 min in a terminal outside the session (F33–36, F67, F80, F114, F120–121, F198). It is a deliberate safety choice, and also the largest source of stops a human cannot avoid. 58b plans to downgrade parts of it to warnings.

Smaller causes: stops that do not say why (F242, F129, F128) turn every stop into a question for the human, even when the system already knows the answer. The test suite checks each fix at one ticket shape (F91: the rehearsal could not find F86 because the sample app lacked the check).

What would settle it: the C checkpoint (10 of 15 tickets merged with no edit and at most 30 hands-on minutes). Until it is measured, "a few bugs" cannot be told from "structural". On the evidence in the log, the first, third and fourth choices are structural and will produce stops on any epic, whatever the bug count.
