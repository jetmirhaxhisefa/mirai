---
id: SAMPLE-801
type: story
template: story@v4
ticket_type: Story
repo: "."
risk: high
size: L
priority: normal
order: 1
verify: "A person offers a task to somebody else: do it in the running app or by request as the demo user and the second user, and see what the criteria say."
covers_fr: [FR-1, FR-6]
covers_ac: [AC-FR-1.1, AC-FR-1.2, AC-FR-6.1]
governed_by: []
after: []
epic: SAMPLE-800
files_likely: [backend/database/migrations/, backend/app/Models/TaskHandover.php, backend/app/Http/Controllers/TaskHandoverController.php, backend/routes/api.php]
e2e: false
---
# A person offers a task to somebody else

## Description

A person offers one of their open tasks to another person, by e-mail address. The offer is stored and waits; the task stays where it is until it is accepted. This ticket brings the table, the model and the endpoint.

## Acceptance criteria

- AC-SAMPLE-801.1: An offer is stored
  - Given the demo user has an open task and the second user exists
  - When the demo user sends POST /api/tasks/{task}/handovers with the second user's address
  - Then the answer is 201 with the task's title, the receiver's name and the state "waiting", and the task still belongs to the demo user
  - Evidence: endpoint
- AC-SAMPLE-801.2: Only your own open task
  - Given a task of another person, and a done task of the demo user
  - When the demo user offers each of them
  - Then the first answers 403 and the second 422, and no offer is stored
  - Evidence: endpoint
- AC-SAMPLE-801.3: One waiting offer for a task
  - Given a task that is offered and waits
  - When its owner offers it again
  - Then the answer is 422 with "This task is offered already." and there is still one offer
  - Evidence: test feature:OneWaitingHandoverTest
- AC-SAMPLE-801.4: An unknown address
  - Given no account has the address
  - When the demo user offers a task to it
  - Then the answer is 422 with "Nobody here has this address."
  - Evidence: endpoint
- AC-SAMPLE-801.5: The table goes back out
  - Given the migration ran
  - When it is rolled back and run again
  - Then both succeed and the tasks are as they were
  - Evidence: test feature:HandoverMigrationTest

## Boundaries

- Must not change: What GET /api/tasks answers for a person with no offers stays as it is.

## References

- The PRD: FR-1, FR-6 in [the hand-over PRD](../prd.md).

## Notes

Not applicable — the criteria say all of it.
