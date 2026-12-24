---
id: SAMPLE-802
type: story
template: story@v4
ticket_type: Story
repo: "."
risk: high
size: M
priority: normal
order: 2
verify: "The receiver accepts or declines an offer: do it in the running app or by request as the demo user and the second user, and see what the criteria say."
covers_fr: [FR-2, FR-3]
covers_ac: [AC-FR-2.1, AC-FR-3.1]
governed_by: []
after: [SAMPLE-801]
epic: SAMPLE-800
files_likely: [backend/app/Http/Controllers/TaskHandoverController.php, backend/app/Policies/TaskHandoverPolicy.php, backend/routes/api.php]
e2e: false
---
# The receiver accepts or declines an offer

## Description

The person a task was offered to accepts or declines it. Accepting makes the task theirs; declining leaves it with its owner. Nobody else can answer an offer.

## Acceptance criteria

- AC-SAMPLE-802.1: Accepting moves the task
  - Given the second user has a waiting offer from the demo user
  - When the second user sends POST /api/handovers/{handover}/accept
  - Then the answer is 200, the task is in the second user's list and no longer in the demo user's
  - Evidence: endpoint
- AC-SAMPLE-802.2: Declining leaves it
  - Given the second user has a waiting offer
  - When the second user sends POST /api/handovers/{handover}/decline
  - Then the answer is 200, the state is "declined" and the task is still the demo user's
  - Evidence: endpoint
- AC-SAMPLE-802.3: Only the receiver answers
  - Given a waiting offer to the second user
  - When the demo user or a third person accepts or declines it
  - Then the answer is 403 and nothing changes
  - Evidence: endpoint
- AC-SAMPLE-802.4: An offer is answered once
  - Given an offer was accepted
  - When it is accepted or declined again
  - Then the answer is 422 with "This offer is settled." and the task stays where it is
  - Evidence: test feature:HandoverIsAnsweredOnceTest
- AC-SAMPLE-802.5: Accepting is all or nothing
  - Given storing the new owner fails
  - When the receiver accepts
  - Then the offer still waits and the task still belongs to its owner
  - Evidence: test feature:AcceptIsAllOrNothingTest

## Boundaries

- Must not change: A person who was not offered a task can't see it or change it.

## References

- The PRD: FR-2, FR-3 in [the hand-over PRD](../prd.md).

## Notes

Not applicable — the criteria say all of it.
