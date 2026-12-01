# How MIRAI keeps Ivy's E2E tests honest (and where it doesn't yet)

Jet, 2026-12-01 (before "approve 51"): "how do we verify that agent does not do E2E tests only to
satisfy and pass. For example there is a wrong popup and Ivy could just pass the E2E taking the
popup correct." Jet asked for this explanation to go into the guide (unit 77).

**The risk:** a test that encodes the bug as the expected behaviour. The wrong popup shows, Ivy
asserts that it shows, the test is green.

## What protects us (as built in 51)

| Layer | What it does | Catches the "wrong popup"? |
|---|---|---|
| Black-box input | Ivy writes from the AC text, the journey and the feature map; the hook denies her Kai's code | Partly: her expectation comes from the AC, but she sees the running app (`qa-explore`, `run_tests`) and can bend the test to it |
| `app-fail` exit | When the app contradicts an AC, her prompt says: report an app bug to Kai, don't change the test | Partly: a prompt rule, not enforced in code |
| Named tests, named selectors | Each test is named `J-n, AC-…`; it must use every `data-testid` the plan names (`testid-unused`), no fallbacks | Weak: proves what she touched, not what she asserted |
| Rex's review | Code and test together, against the ACs; test findings go to Ivy | Yes, if Rex reads carefully; the main independent check. He reads the diff, he doesn't run the app |
| Ivy's QA step (unit 50) | A separate launch checks each AC on the running app, with evidence and screenshots | Often: but the same persona and model family as the test author, so blind spots overlap |
| You, in `review-mr` | You see the test in the MR | Yes, if you read the assertions |

## The gap

Kind `e2e` Test list rows are **never red-checked** (unit 23's red check leaves them out). Nothing
proves Ivy's test would fail when the behaviour is wrong. Pilot finding F32.

## Ways to close it (cheapest first)

1. **Red check for E2E:** run Ivy's new or changed test on the commit before Kai's change; it must
   fail there. Kills tests that assert nothing new (not a bug introduced in the same change).
2. **AC → assertion map:** each AC's expected outcome must map to an `expect()` in the test; Rex
   gets a `test-weak` finding kind for an AC with no matching assertion, or one asserting the
   opposite.
3. **Acceptance test first (ATDD, Milestone D):** Ivy writes the test from the AC before Kai builds,
   so it starts red and she never sees the buggy app while writing it. The strongest, the most
   expensive.

Before 51 Kai wrote his own E2E tests (the author grading his own work); 51 is strictly better. The
B checkpoint's `review-mr` sessions show whether (1) is needed: check that Ivy's assertions match
the ACs.
