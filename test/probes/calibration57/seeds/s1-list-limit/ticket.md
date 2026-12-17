# The task list can be limited

## Description

A long task list is slow to read on a phone. GET /api/tasks takes an optional `limit` query parameter and returns at most that many tasks, newest first. Without it the whole list comes back, as today.

## Acceptance criteria

- AC-{{ID}}.1: The list returns at most the limit, newest first
  - Given a signed-in user with 5 tasks
  - When GET /api/tasks?limit=3
  - Then the answer holds the 3 newest tasks

- AC-{{ID}}.2: A limit from 1 to 50 is accepted; 0, or 51 and above, is refused
  - Given a signed-in user
  - When GET /api/tasks?limit=50, then limit=51, then limit=0
  - Then limit=50 answers 200 with up to 50 tasks; limit=51 and limit=0 answer 422 with an error on `limit`

- AC-{{ID}}.3: Without a limit the whole list comes back
  - Given a signed-in user with 5 tasks
  - When GET /api/tasks
  - Then the answer holds all 5 tasks, as today

## Boundaries

Only the signed-in user's own tasks, as everywhere in the API. No change to the frontend.

## References

Not applicable: a seed for unit 57's quality harness, written by hand.

## Notes

Not applicable: no notes.
