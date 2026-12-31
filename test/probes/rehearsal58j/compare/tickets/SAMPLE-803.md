---
id: SAMPLE-803
type: story
template: story@v4
ticket_type: Story
repo: "."
risk: normal
size: M
priority: normal
order: 3
verify: "Offer a task from the task list: do it in the running app or by request as the demo user and the second user, and see what the criteria say."
covers_fr: [FR-1]
covers_ac: [AC-FR-1.1, AC-FR-1.2]
governed_by: []
after: [SAMPLE-801]
epic: SAMPLE-800
files_likely: [frontend/src/api.ts, frontend/src/components/TaskList.tsx, frontend/src/components/OfferTaskForm.tsx]
e2e: false
---
# Offer a task from the task list

## Description

Each open task in the list gets an "Offer" button. It opens a small form with the other person's address. While the offer waits, the task says so.

## Acceptance criteria

- AC-SAMPLE-803.1: Offering from the list
  - Given the demo user is logged in and has an open task
  - When they choose "Offer" on it, type second@example.test and choose "Send offer"
  - Then the task shows "Offered to Second User"
  - Evidence: screen
- AC-SAMPLE-803.2: The reason is shown
  - Given the form is open
  - When the person sends an address nobody has
  - Then the form stays open and shows "Nobody here has this address."
  - Evidence: screen
- AC-SAMPLE-803.3: Done tasks have no button
  - Given a done task in the list
  - When the person looks at it
  - Then it has no "Offer" button
  - Evidence: screen

## Boundaries

- Must not change: Adding a task and ticking it off work as before.

## References

- The PRD: FR-1 in [the hand-over PRD](../prd.md).

## Notes

Not applicable — the criteria say all of it.
