---
id: SAMPLE-806
type: story
template: story@v4
ticket_type: Story
repo: "."
risk: normal
size: M
priority: normal
order: 6
verify: "See where a task has been: do it in the running app or by request as the demo user and the second user, and see what the criteria say."
covers_fr: [FR-5]
covers_ac: [AC-FR-5.1]
governed_by: []
after: [SAMPLE-803, SAMPLE-805]
epic: SAMPLE-800
files_likely: [backend/app/Http/Controllers/TaskHandoverController.php, backend/routes/api.php, frontend/src/components/TaskHistory.tsx, frontend/src/components/TaskList.tsx]
e2e: false
---
# See where a task has been

## Description

On a task that was ever offered, its owner opens "History" and reads each offer: from whom, to whom, how it ended and when.

## Acceptance criteria

- AC-SAMPLE-806.1: The history in order
  - Given a task was offered and declined, then offered and accepted
  - When its owner opens "History" on it
  - Then both offers are listed, the newest first, with both names, the result and the day
  - Evidence: screen
- AC-SAMPLE-806.2: Only the owner reads it
  - Given a task that moved from the demo user to the second user
  - When the demo user sends GET /api/tasks/{task}/handovers
  - Then the answer is 403
  - Evidence: endpoint
- AC-SAMPLE-806.3: No history, no button
  - Given a task that was never offered
  - When its owner looks at it
  - Then it has no "History" button
  - Evidence: screen

## Boundaries

- Must not change: The history changes nothing: reading it never settles or ends an offer.

## References

- The PRD: FR-5 in [the hand-over PRD](../prd.md).

## Notes

Not applicable — the criteria say all of it.
