---
id: SAMPLE-805
type: story
template: story@v4
ticket_type: Story
repo: "."
risk: normal
size: S
priority: normal
order: 5
verify: "Take an offer back, and end old ones: do it in the running app or by request as the demo user and the second user, and see what the criteria say."
covers_fr: [FR-4]
covers_ac: [AC-FR-4.1, AC-FR-4.2]
governed_by: []
after: [SAMPLE-804]
epic: SAMPLE-800
files_likely: [backend/app/Console/Commands/EndOldHandovers.php, backend/routes/console.php, backend/app/Http/Controllers/TaskHandoverController.php]
e2e: false
---
# Take an offer back, and end old ones

## Description

The owner takes a waiting offer back. An offer nobody answers for seven days ends by itself.

## Acceptance criteria

- AC-SAMPLE-805.1: Taking it back
  - Given the demo user has a waiting offer
  - When they send DELETE /api/handovers/{handover}
  - Then the answer is 204, and the receiver can no longer accept it
  - Evidence: endpoint
- AC-SAMPLE-805.2: Only the owner takes it back
  - Given a waiting offer to the second user
  - When the second user sends the DELETE
  - Then the answer is 403 and the offer still waits
  - Evidence: endpoint
- AC-SAMPLE-805.3: Seven days
  - Given an offer made exactly seven days ago and one made a minute later
  - When the hourly job runs
  - Then the first is "ended" and the second still waits
  - Evidence: test feature:OldHandoversEndTest
- AC-SAMPLE-805.4: An ended offer can't be accepted
  - Given an offer is older than seven days and the job has not run
  - When the receiver accepts it
  - Then the answer is 422 with "This offer is settled."
  - Evidence: test feature:OldHandoverIsRefusedTest

## Boundaries

- Must not change: Offers that were accepted or declined keep their state.

## References

- The PRD: FR-4 in [the hand-over PRD](../prd.md).

## Notes

Not applicable — the criteria say all of it.
