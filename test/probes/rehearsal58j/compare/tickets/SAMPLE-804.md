---
id: SAMPLE-804
type: story
template: story@v4
ticket_type: Story
repo: "."
risk: normal
size: M
priority: normal
order: 4
verify: "See and answer the offers waiting for me: do it in the running app or by request as the demo user and the second user, and see what the criteria say."
covers_fr: [FR-2, FR-3]
covers_ac: [AC-FR-2.1, AC-FR-3.1]
governed_by: []
after: [SAMPLE-802]
epic: SAMPLE-800
files_likely: [backend/app/Http/Controllers/TaskHandoverController.php, backend/routes/api.php, frontend/src/App.tsx, frontend/src/components/WaitingOffers.tsx]
e2e: false
---
# See and answer the offers waiting for me

## Description

Above the task list, a person sees the tasks others offer them, with who offers each one, and accepts or declines there.

## Acceptance criteria

- AC-SAMPLE-804.1: Waiting offers are shown
  - Given the demo user offered "Read the README" to the second user
  - When the second user logs in
  - Then "Offered to you" lists "Read the README" from Demo User with "Accept" and "Decline"
  - Evidence: screen
- AC-SAMPLE-804.2: Accepting shows the task
  - Given the second user sees that offer
  - When they choose "Accept"
  - Then the offer is gone and the task is in their list, without a reload
  - Evidence: screen
- AC-SAMPLE-804.3: Nothing waiting, nothing shown
  - Given nobody offered the empty user a task
  - When they log in
  - Then the page has no "Offered to you" part
  - Evidence: screen
- AC-SAMPLE-804.4: Only your own waiting offers
  - Given offers to two people
  - When one of them sends GET /api/handovers
  - Then the answer has only the waiting offers to that person
  - Evidence: endpoint

## Boundaries

- Must not change: A person with no offers sees the page they see today.

## References

- The PRD: FR-2, FR-3 in [the hand-over PRD](../prd.md).

## Notes

Not applicable — the criteria say all of it.
