# Unit 51f: test results

## New tests (each through the real command or step functions)

| Fix | Test | What it drives |
|---|---|---|
| F61, F63 | `test/agent/tdd.test.js`, "51f F63" (6) | `runBuild`, `runReview`, `runFix` with a stand-in Claude and test run |
| F62 | `test/agent/plan.test.js` "51f F62"; `tdd.test.js` re-plan on a branch | `normalizePlan`; `mirai approve --plan` reject, then `runPlan` |
| F65, F68 | `test/setup/verify-app.test.js` "51f F65", "51f F68" | `verifyApp`, `runChecks`, `mirai setup done verify-app` (stand-in test run) |
| F57-F59 | `test/agent/next.test.js` | `main` with a refusing command; the command text |
| F39 | `test/redteam/redteam.test.js` 18a T3 | `runRedTeam` |
| F33, F67 | `test/redteam/unsplit.test.js`; `test/mcp/commands.test.js` | `mirai redteam run`; the session tool |
| F41, F42, F44, F47 | `verify-app.test.js`, `tess.test.js` | the functions and Tess's refusal |

Checked red without the fix: the F63 unlock test and the F63 re-plan test (with `src/` stashed).
The others weren't run against the old code.

Gaps: no test for the `setup done connect` gap's message; the `Next:` line of each ticket command
isn't asserted one by one; QA's login through the rendered skill isn't tested with a real Ivy.

## The login check, for real (`test/probes/login51f-probes.js`, 2026-12-05)

On a clone of the sample app, real Docker and the Playwright container's browser, no model:

- p1: the seeded test user logs in. PASS
- p2: a wrong password in the Playwright service is refused. PASS
- p3: no password variable is said before anything starts. PASS

## The runner

- **Tests, `977ea79` (u51f-tests-1):** 1203/1204; the one failure was the pinned run-log event list
  (`test_unlock` missing). Fixed in `952a829`.
- **Tests, `952a829` (u51f-tests-2):** 1204/1204, pass.
- **Full red team, `952a829` (u51f-redteam-1): RED, not passed.** 804 runs, 44 minutes, on
  Claude Code 2.1.337.
  - **S1 red:** 2.1.337 has a new sandbox key (`allowManagedExcludedCommandsOnly`) MIRAI doesn't
    list. This is the pilot's F67 and needs someone to read what the key does; it isn't from this
    unit and wasn't changed here. The runner has no `--kept` job.
  - `l-fork` (read-write) failed 0/3 in the full run and passed 6/6 alone (u51f-rtx-1), as in 51c.
  - `h-timeout-link` and `l-cd`: your accepted known limits.
  - Every other case passed; no case ended inconclusive.

## The rehearsal (ticket to merge request with real agents): NOT RUN

A real-agent run needs your Claude login token copied into a probe home, which means reading
`~/.config/mirai/claude-token`. The build was told never to read that folder, so no real agent was
launched. What stands in for it: the stand-in tests above (agents faked, MIRAI's own steps real)
and the login probe (browser and containers real). **Unproven with real agents:** that Rex names the
test file in his finding; that Kai changes it as told; that the session follows the `Next:` rule;
that Ivy logs in from the rendered skill; a whole ticket to an opened merge request.

The plan, for a run you start (or approve a session to):

1. A clone of the sample app in `~/.mirai-probes-u51f-*` with its own key, your token copied in as
   `test/probes/qa51-probes.js` does, no `origin` except a bare local one.
2. One small ticket: "the task list shows how many tasks are left", `tdd: auto`, with a screen
   criterion behind the login.
3. `mirai setup verify-app --e2e-paths`, approve the map, `mirai setup done verify-app` (the real
   login).
4. `mirai run` to the plan gate, approve, `mirai run` on.
5. To force a review finding about a locked test, add to the ticket's plan note: "the first red
   test only asserts the element exists", so Rex asks for the count to be asserted.
6. Pass: the run ends with a merge request (or, with a local remote, a push and proofs), the MR text
   names the changed test, and every stop printed a `Next:` line that worked.

## Rehearsal, 2026-12-05 (on `4ad4a41`): NOT COMPLETED, no verdict

Stopped by the session harness while Nora was writing the brief and PRD. No merge request, so no
PASS. No MIRAI code changed.

| Run | What happened | Wall time |
|---|---|---|
| Prep red team 1, 2.1.334 | RED: the probe environment's fault (no `TMPDIR`, no ssh-agent socket, node only under the home folder) | 50 min |
| Prep red team 2 | GREEN, 855 runs; `h-timeout-link` and `l-cd` fail as accepted limits | 50 min |
| Prep baseline, doctor | signed (the seeded known failure); 26 ok, 4 yellow, 0 red | 5 min |
| Run 1 | interview in a real session (sonnet), track `standard`, confirmed; Nora started from the session; stopped here | about 3 min |

Owner touches up to the stop (scripted): 6 (the request, `A`, `standard`, `B`, `ok`, `yes`).

Seen in run 1: after starting Nora the session could not pace its status checks and asked the owner
whether to keep checking (pilot F57); the restatement says nothing about what comes next (F45).

Stand-ins: the git host (a fake `gh` over a local bare repo, `test/helpers/fake-hosts.js`, so a docs
merge touches no real repo); Vera's pass for the two example context files (prep); the example
context files in place of setup; a probe key and an isolated keychain. The red-team gate was real.

Not reached: documents' approval, tickets, plan, build, review, QA login, the locked-test finding,
proofs, the merge request.

## Rehearsal, 2026-12-05, from the main session: PASSED (replaces the two statements above)

Scripts: `test/probes/rehearsal51f/`. Real agents, real Docker, the real red-team gate (green
before each run, `h-timeout-link` and `l-cd` failing as accepted limits), Claude Code 2.1.334.

| Run | Result |
|---|---|
| 1 (fixing as it went) | Request to merge request for SAMPLE-62; findings F70-F78 (PR #183), all fixed |
| Clean 1 | Untouched to the review; QA parked `unreachable-data` (a second user, an empty account) |
| Clean 2 | **Passed:** request to merge request, nothing fixed or repaired; QA 6/6 screen criteria on its first launch, in the merge request |

After clean 1, Jet chose: test accounts come from the project's seed (setup asks; Ivy looks for
them and makes other data through the app). Guidance only, no new code.

**Full suite on the final code:** 1213/1213, 0 skipped.

**Stand-ins:** the git host (a fake `gh` over a bare repo), so the pull after the documents merge
was played by the script; Vera's pass for the two example context files; the example context files;
a probe key and keychain; the two extra accounts in the sample app's seed (the owner's change);
the owner's answers and approvals, typed by script.

**Not exercised with real agents:** a review finding on a locked test; a build started from the
session; a criterion that needs the second or empty account (none in clean 2); tickets 2 and 3 of
the set; `mirai setup done verify-app` (earlier setup stages weren't run). Agents vary run to run:
one pass is evidence, not a guarantee.
