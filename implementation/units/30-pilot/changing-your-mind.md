# Where to change something, and what it costs

Jet, 2026-12-04, on the interview's "Is this right?" question: "make sure these instructions like
this are added in the documentation but also on the texts when it asks to say yes ... a short
message to let the user know when he is in this step." A source for the guide (unit 77).

## The steps after the interview's "yes"

1. The interview is saved and committed on a docs branch.
2. Nora writes the brief and the PRD (`/mirai write`).
3. You approve the brief and PRD (`mirai approve`, your terminal).
4. The technical note (Arlo); you approve it.
5. The tickets (Tess); you approve the set.
6. `mirai run <ticket>`: the plan; you approve it.
7. Build, review, QA, merge request; you review with `mirai review-mr`.

## Changing something

| When | How | Cost |
|---|---|---|
| Before the interview's "yes" | just say it | none |
| Before approving the PRD | tell the session; Nora revises it | one more round |
| After approving the PRD | change it, approve again; Tess redoes the affected tickets | re-approvals |
| At the plan approval | reject the plan with a note | the cheapest way to steer the implementation |
| At the merge request | send it back with your findings | one fix round |

Steer *how* something is built at the technical note and the plan. Don't edit the code in a merge
request yourself unless you mean to: a hand edit counts the ticket as not merged as is (M1).
There is no change command yet (`mirai-change`, unit 66).
