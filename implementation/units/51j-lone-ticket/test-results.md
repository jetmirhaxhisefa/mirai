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

(filled in below)

## Rehearsal on the sample app

(filled in below)
