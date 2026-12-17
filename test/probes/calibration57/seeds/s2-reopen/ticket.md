# A done task can be reopened

## Description

A task marked done by mistake can't be undone today. PATCH /api/tasks/{task}/reopen sets a done task back to open. Only the task's owner may reopen it, as with completing and renaming.

## Acceptance criteria

- AC-{{ID}}.1: The owner reopens their done task
  - Given a signed-in user with a done task
  - When PATCH /api/tasks/{id}/reopen
  - Then the answer is 200 with done false, and the task is open

- AC-{{ID}}.2: Another user's task can't be reopened
  - Given a signed-in user and a done task of another user
  - When PATCH /api/tasks/{id}/reopen on that task
  - Then the answer is 403 and the task stays done

- AC-{{ID}}.3: A guest can't reopen a task
  - Given no signed-in user
  - When PATCH /api/tasks/{id}/reopen
  - Then the answer is 401 and the task stays done

## Boundaries

Only the signed-in user's own tasks, as everywhere in the API. No change to the frontend.

## References

Not applicable: a seed for unit 57's quality harness, written by hand.

## Notes

Not applicable: no notes.
