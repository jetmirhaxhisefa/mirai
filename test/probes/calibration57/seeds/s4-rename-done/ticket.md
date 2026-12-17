# A done task can still be renamed

## Description

Bug: a task marked done can still be renamed through PUT /api/tasks/{task}, so the history of finished work changes. Steps: complete a task, then PUT a new title: the answer is 200 and the title changed. Expected: 422, and the title stays.

## Acceptance criteria

- AC-{{ID}}.1: A done task can't be renamed
  - Given a signed-in user with a done task titled "Old title"
  - When PUT /api/tasks/{id} with title "New title"
  - Then the answer is 422 with an error on `title`, and the title is still "Old title"

- AC-{{ID}}.2: An open task can still be renamed
  - Given a signed-in user with an open task
  - When PUT /api/tasks/{id} with a new title
  - Then the answer is 200 with the new title, as today

## Boundaries

Only the signed-in user's own tasks, as everywhere in the API. No change to the frontend.

## References

Not applicable: a seed for unit 57's quality harness, written by hand.

## Notes

Not applicable: no notes.
