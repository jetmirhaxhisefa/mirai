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

## Rehearsal on the sample app

**Not run yet.** Probe home `~/.mirai-probes-u51j-suPMe6` is prepared (sample-app clone, MIRAI from this branch, probe key, Vera stand-ins). Its red team was not run: the first attempt stopped at the busy-machine prompt, and heavy jobs are on hold while the machine is short of memory. Still to do: red team, baseline, `session-server install`, then `/mirai ticket` → approve → `docs publish <KEY>` → `docs merge <KEY>` → `mirai run <KEY>` to the plan gate, with no git typed.
