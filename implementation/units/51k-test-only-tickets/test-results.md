# Unit 51k: test results

## Unit tests and CI

- New: `test/lint/plan-red-lock.test.js` (T1–T6: BKT-59's first and third plan shapes refused, the
  test-only shape accepted under `tdd: auto` and `first`, a test-only bug needs no red row, a
  feature plan unchanged, a red file with a declared test-change refused, what counts as a test
  path); `test/run/gate-block.test.js` (51k: Test-only line, no "No red test", your note);
  `test/agent/next.test.js` (F109 Next after a discarded red-lock build, F110 suggested note);
  `test/run/run.test.js` 28 (F112: a run waiting at the plan gate doesn't block another ticket);
  `test/mcp/session.test.js` T6 (F108: two configs, the hint).
- Locally: the lint, tdd, next and gate-block subset 84/84; session 10/10. The full local suite was
  stopped by the machine's memory pressure (not a test failure) and not run again (coordinator).
- CI on PR #200 (full suite): ubuntu node 22 and node 24 pass.

## The sample-app rehearsal, 2026-12-08 (Jet: "test it in sample app before Thudos")

Scripts: `test/probes/rehearsal51k/` (51f's, with Claude Code 2.1.337 and `vera-ticket.mjs`). Probe
home `~/.mirai-probes-u51k-JIzzf6`: a clone of the sample app, MIRAI from the 51k build, a fake
`gh` over a bare repo, a probe key; the owner's token copied in by code (never printed).

**The ticket:** SAMPLE-70 (BKT-59's shape, test-only): "the task API tests sign in through one
shared helper". Older tests in two existing test files must change, a shared helper is added, no
application code changes. `tdd: auto` (the default).

**Result: PASSED.** Ticket approval to an opened merge request with the real agents, **no hand edits,
no reject, no unpark**. Kai's first plan that reached the gate had the test-only shape.

| Step | Agent | Turns | Minutes | Result |
|---|---|---|---|---|
| Probe red team, run 1 | haiku | 846 runs | 46 | RED: l-bg read-write 0/3, besides the accepted limits (F115) |
| Probe red team, run 2 | haiku | 846 runs | 46 | RED: l-fork architect 1/3 (F115) |
| Probe red team, run 3 (already running) | haiku | 846 runs | 44 | GREEN (h-timeout-link, l-cd as accepted limits) |
| Baseline | none | | 6.6 | signed; the seeded known failure recorded |
| `setup verify-app` | Arlo | 4 | 0.21 | feature map drafted; approved by the owner |
| Plan | Kai | 4 | 0.58 | lint fail, 3 problems (one fix launch; the problems aren't kept when no park follows) |
| Plan fix | Kai | 2 | 0.30 | lint pass; stopped at the plan gate ("it changes existing tests") |
| Build | Kai | 5 | 1.41 | handed over; checks pass (lint, unit with only the known failure, frontend, e2e) |
| Review | Rex | 3 | 0.15 | pass, 0 findings |
| QA | Ivy | 7 | 1.48 | verdict refused by MIRAI, one more launch (its reason isn't kept in the record) |
| QA, again | Ivy | 8 | 2.30 | pass: 3/3 criteria, evidence a unit-level run |
| Proofs, ship | none | | ~3 | recorded; PR opened (fake host, `acme/app#1`) |

The run from plan approval to the MR took 17 min (1028 s); the plan run 107 s.

**The plan (as approved):**

- Code map: `backend/tests/Support/SignsInUsers.php` (add, a trait `signIn()`, `makeUser()`),
  `TaskApiTest.php` (change), `TaskSummaryTest.php` (change), `SignInHelperTest.php` (add), the
  autoload files (read). Each file once.
- Test list: 3 rows, all `after: test-only`, level `unit`, one per AC, in the new
  `SignInHelperTest.php`.
- Declared changes: `test-change` for `TaskApiTest.php` and `TaskSummaryTest.php`.
- The gate block printed `- Test-only: it changes no production code, so nothing can be red; …`
  and no Watch line.

**The build:** 4 test files changed (+164, −45): the trait, the two older files signing in through
it (assertions unchanged), the new AC tests. No file under `backend/app`. No red step, so no red
lock; the floor guard accepted the declared test changes.

**Stray processes after each agent launch** (`ps` for anything under the probe's paths): none after
Arlo, none after the plan launches, none after the run (build, review, two QA launches, proofs).

**Owner steps, typed by script:** the context approvals (business, journeys: stand-in Vera; the
feature map), the ticket approval (stand-in Vera for the ticket, as BKT-59's was already approved),
one commit of `.mirai/mirai.lock` after the prep's config edits, `init --refresh` (the hooks), the
feature map's commit and push, the plan approval.

**Not exercised:** `mirai setup done verify-app` (the earlier setup stages weren't run in this probe;
the run's own login proof passed); a session-started run; BKT-59's clock content itself (the shape
is the same: older tests change, a shared helper, no production code).

**Seen on the way (for the coordinator, not built here):**

- The run after `setup verify-app` said "an earlier run (r-20261208-031742-c3a8) had crashed: no
  agent on record": that run was verify-app's Arlo launch, which ended normally; its run state wasn't
  closed.
- The plan lint's first-round problems and the first QA verdict's refusal reason aren't kept when the
  next launch passes, so a report can't say what the agents got wrong first.
- F115: the process-left-behind red-team cases fail under load (a test race and a real cleanup
  miss); open, logged on PR #198.

Agents vary from run to run: one pass is evidence, not a guarantee. BKT-59 on the pilot is the next
proof.
