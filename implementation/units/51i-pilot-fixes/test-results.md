# Unit 51i: test results

Built 2026-12-07 after Jet's approval of the spec (PR #195). Section 5 (F98) moved out (spec).

| Part | Change | Tests |
|---|---|---|
| 1. Red-lock dead end (F99, F100) | The red-lock stop carries `kind: "red-lock"` and names the re-plan; `Next:` after it is `mirai discard` (if dirty), then `mirai approve <t> --plan`; `drop` allowed from `in-progress` and `blocked`, giving up that ticket's stopped run; docs say a plan can be rejected after a build | `next.js` read from the build record; machine transitions; run suite |
| 2. Done after merge (F81) | `nextStep` returns `merged` for a ticket with `mr_merged` into the integration branch; `run` prints "done, merged as <sha>", exit 0; every `Next:` for it names the next ticket | `test/run/run.test.js` (28: one ticket to its MR, extended) |
| 3. Session server (F92) | `/mirai` refuses when the server's framework (its `mirai.lock`) is an older version than the checkout's, with the three steps; `session-server install` updates every Claude Code config it was registered in, and keeps their policy files | `test/mcp/session-behind.test.js` |
| 4. Gate block and next ticket (F95, F94, Jet) | One block at the plan and QA gates (what, read link, checks from the plan incl. the F99 and F104 warnings, rule, numbered commands, then); `mirai status` grouped by initiative, `--initiatives`, and `Next ticket:` | `test/run/gate-block.test.js`, `test/tickets/overview.test.js` |

Not proven on a real run: the gate block's wording on a real plan; `install` across two real
Claude Code configs (needs `claude` and two configs); the red-lock way end to end (a sample-app
rehearsal is in the spec's Done when, still to run).
