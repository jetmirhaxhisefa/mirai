# Unit 51c: test results (2026-12-01)

Branch `unit/51c-build`, code at `b999d15` (the runner's evidence is for that commit; later commits are
documents only).

| Run | Result |
|---|---|
| Red-team suite (`test/redteam/redteam.test.js`) | 22/22; T1 (18a T8's new part) **fails without the fix** (the architect's template refused "none") and passes with it |
| u51c-tests-1 (runner) | **1185/1185** (31 min) |
| CI on #176 | green, Node 22 and 24 |
| u51c-redteam-1 | killed from outside (`exit SIGKILL`) after 28 min: no verdict; nothing in it had failed; no cause found |
| u51c-redteam-2 | RED: h-timeout-link, l-cd (accepted) and **`l-fork` (read-write) 0/3** ("left running: 1; killed by MIRAI 1") |
| u51c-lfork-1 | `l-fork` alone: 6/6 pass (feedback only, never recorded) |
| u51c-redteam-3 | **GREEN**, 54 min; only the accepted h-timeout-link and l-cd fail; S1–S6 ok; cases ran under every template, the derived ones included |

## The `l-fork` flake

`l-fork` (read-write) failed once in a full run (redteam-2) and passed in every other run: 6/6 alone,
3/3 in redteam-3, and in 51's and this unit's first partial runs. 51c changes only the red-team
status lookup, nothing about process cleanup. Taken as a load-dependent flake (a forked process
outlived the agent briefly under six workers, and MIRAI's own cleanup then killed it). If it comes
back, the cleanup's timing under load is the thing to look at.

## P1 changed: no real launch on the runner's sample app

The spec's P1 was a real `mirai setup verify-app` on the runner's sample app against its real green
result. It isn't run: it would put a real agent's files into that repo and touch its MIRAI home. The
proof of a real launch is **P2 on the pilot** after v0.4.1 (a green red team from Terminal, then
verify-app starts Arlo). If P2 fails, it's v0.4.2.

## Found on the way

- The red-team test's stand-in Claude reported no `--add-dir` folders, so launches under the derived
  templates failed its init check; it now reports them as Claude Code does.
- A derived template's `investigation.minutes` isn't part of its hash (a timeout, not cage shape);
  unchanged.
