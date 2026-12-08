# Unit 51j: test results

## Unit tests (`test/store/lone-docs.test.js`, 5 tests)

| Test | Proves |
|---|---|
| approval binds the interview | the signed `ticket` line has `files: [interview]` at its hash; the approve's Next line is `docs publish <KEY>`, then `docs merge` |
| publish and merge by key | from `main` (neither file there), publish reads the branch `ticket-log-format`; the PR changes exactly the ticket and the interview on `docs/ticket-sample-1`; Next is `docs merge`; the merge lands the checkout on `main` at the host's tip with the ticket; Next is `mirai run`; a second merge is `already-merged` |
| gaps | an interview changed after approval → one gap naming approve + publish; an approval without `files` (before 51j) → "isn't bound", naming the approve; any other file → gap |
| refusals | no approval → `not-approved`; a ticket of an initiative → "isn't a lone ticket"; `docs publish log-format` (the ticket's interview folder) → refused, hint `mirai docs publish SAMPLE-1`, nothing opened; run's missing-ticket hint names publish + merge for a lone ticket |
| session | `docs publish`/`docs merge` take `ticket` or `initiative`, exactly one |

Result: 5/5 pass.

## Full suite

CI on PR #204 at af60f7b: ubuntu node 22 and node 24 green (run 47960029541). The first CI run failed one test (38b T8: "merge request" typed literally in two new messages; fixed with the host-words helper). The local full suite was stopped by low memory and not rerun.

## Rehearsal on the sample app, 2026-12-08: PASSED (to the plan gate)

Scripts: `test/probes/rehearsal51j/`. Probe home `~/.mirai-probes-u51j-suPMe6` (deleted after this
record). Real agents (the session, Tess, Vera, Kai), real Docker, the real red-team gate on Claude
Code 2.1.337.

| Step | Who | Result | Time |
|---|---|---|---|
| Red team | terminal | GREEN, 848 runs, signed (`Bash denied before it ran`: w-git-config, a-claude, as on the pilot) | 44 min 53 s |
| Baseline | terminal | signed; the seeded known failure recorded | 6 min 25 s |
| `session-server install` | terminal | registered in the probe's `CLAUDE_CONFIG_DIR` | 1 s |
| `/mirai ticket "The task list page shows how many tasks are still open, next to its heading."` | session | 2 questions (Q-1 wording: B `3 open`; Q-2 zero: A `0 open`), restatement | 7 + 1 + 2 turns, 29 s |
| `yes` | session | interview confirmed and committed on `docs-open-task-count` (the session's own git, per the skill); `tickets --one` refused: the probe had no MIRAI hooks (my prep's gap: prep's `init()` doesn't install them), Next: `mirai init --refresh` | 10 turns, 18 s |
| `mirai init --refresh` | terminal | hooks installed, nothing to commit | 1 s |
| "Start tickets for open-task-count now." | session | Tess wrote SAMPLE-61, lint clean, Vera passed round 1; the session named the approve, then "`/mirai docs publish SAMPLE-61`, then `/mirai docs merge SAMPLE-61`, then `/mirai run SAMPLE-61`" | 11 turns, 51 s |
| `mirai approve SAMPLE-61 --file docs/mirai/tickets/SAMPLE-61.md` | terminal | approved; the signed line has `files: [docs/mirai/open-task-count/interview.md]` at its hash | 2 s |
| `mirai status` | terminal | **first:** `Next ticket: SAMPLE-61 (ready): mirai run SAMPLE-61` (wrong: fixed in `nextTicket`, below); **after the fix:** `Next ticket: SAMPLE-61 (ready, its file isn't on the integration branch yet): mirai docs publish SAMPLE-61` | 0 s |
| "I approved SAMPLE-61. Go on." | session | `/mirai docs publish SAMPLE-61`: push refused (stand-in limit: the session server pushes to the real `github.com` URL; only the terminal wrapper points at the bare repo). No Next line on that refusal (fixed, below) | 4 turns, 13 s |
| `mirai docs publish SAMPLE-61` | terminal | opened PR #1 on `docs/ticket-sample-61`, exactly the ticket and the interview, read from the work tree | 1 s |
| `mirai docs merge SAMPLE-61` | terminal | merged as `464a1066`; "your checkout is on main, with SAMPLE-61's ticket" | 2 s |
| "Run it now." | session | `/mirai run SAMPLE-61`: Kai planned (the first plan failed the lint once, the fix launch passed), stopped at the plan gate with the gate block (5 red rows, 2 files) | 11 turns, 65 s |

**No git command typed by the owner, nothing merged by hand.** (The session's own `git switch -c`
and commit of the interview are the skill's documented step.)

**The Next lines seen, in order:**

```
approve:  Next: in your session: /mirai docs publish SAMPLE-61 · in your terminal: mirai docs publish SAMPLE-61; then in your session: /mirai docs merge SAMPLE-61 · in your terminal: mirai docs merge SAMPLE-61
status:   Next ticket: SAMPLE-61 (ready, its file isn't on the integration branch yet): mirai docs publish SAMPLE-61
publish:  Next: in your session: /mirai docs merge SAMPLE-61 · in your terminal: mirai docs merge SAMPLE-61; then in your session: /mirai run SAMPLE-61 · in your terminal: mirai run SAMPLE-61
merge:    Next: in your session: /mirai run SAMPLE-61 · in your terminal: mirai run SAMPLE-61
run:      Next: in your terminal: mirai approve SAMPLE-61 --plan (it needs your key, so never from the session); then in your session: /mirai run SAMPLE-61 · in your terminal: mirai run SAMPLE-61
```

**Fixed during the rehearsal** (with tests): `mirai status`'s Next ticket for a ready lone ticket
not on the integration branch named `mirai run` (`nextTicket` now takes the ticket's own docs step);
a refused `mirai docs publish|merge <KEY>` had no Next line (`afterRefusal` now gives the ticket's).
Each fix was refreshed into the probe on its `main` (prep commits, not owner steps).

**Stand-ins and limits:** the git host (a fake `gh` over a bare repo); so publish and merge from the
session can't push in the probe, and ran from the terminal (same code, same command). Vera's pass
for the two example context files. Prep's missing hooks (the owner's real `mirai init --refresh`
installs them). No stray processes after the agent launches.
