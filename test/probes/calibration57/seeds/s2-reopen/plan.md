# The plan for this ticket

<!-- frozen:start -->
## Intent

**Problem:** A task marked done by mistake can't be undone today.

**Approach:** A `reopen` action in `TaskController`, behind the task policy as `complete` is, and its route.

## Boundaries

- Always: only the signed-in user's own tasks are read or changed, as today.
- Never: no change to the frontend, to authentication, or to other endpoints. No new package.

## Edge cases

| Case | Input or state | Expected | On error |
|---|---|---|---|
| Own done task | owner, done task | 200, done false | no error expected |
| Own open task | owner, open task | 200, still open | no error expected |
| Another user's task | another user | 403, unchanged | the task stays done |
| Guest | no user | 401, unchanged | unchanged |
<!-- frozen:end -->

## Code map

| Path | Symbols | Change |
|---|---|---|
| `backend/app/Http/Controllers/TaskController.php` | `reopen` | change |
| `backend/routes/api.php` | none | change |
| `backend/tests/Feature/TaskReopenTest.php` | none | add |

## Tasks

- [ ] `backend/app/Http/Controllers/TaskController.php`: as the approach says.
- [ ] `backend/routes/api.php`: as the approach says.
- [ ] `backend/tests/Feature/TaskReopenTest.php`: the tests, one per AC.

## Test list

| Test | Test ID | Symbol | AC | Level | Kind |
|---|---|---|---|---|---|
| a user can reopen their done task | `backend/tests/Feature/TaskReopenTest.php::test_{{AC}}_1_a_user_can_reopen_their_done_task` | `reopen` | AC-{{ID}}.1 | unit | after |
| reopening an open task keeps it open | `backend/tests/Feature/TaskReopenTest.php::test_{{AC}}_1_reopening_an_open_task_keeps_it_open` | `reopen` | AC-{{ID}}.1 | unit | after |
| reopening a task that does not exist is not found | `backend/tests/Feature/TaskReopenTest.php::test_{{AC}}_2_reopening_a_task_that_does_not_exist_is_not_found` | `reopen` | AC-{{ID}}.2 | unit | after |
| a guest cannot reopen a task | `backend/tests/Feature/TaskReopenTest.php::test_{{AC}}_3_a_guest_cannot_reopen_a_task` | `reopen` | AC-{{ID}}.3 | unit | after |

## QA needs

| AC | Needs | A command like |
|---|---|---|
| AC-{{ID}}.2 | the running API | PATCH /api/tasks/{id}/reopen as the second user on a demo user's task |

## Declared changes

| Kind | Item | Why |
|---|---|---|
| none | | |

## Verification

- `mcp__mirai__run_tests` level unit: the new tests and all existing tests pass.

## Design notes

- A stand-in plan for unit 57's quality harness (seed s2-reopen); the change comes whole from the seed.

## Implementation log

## Change log

## Review triage log
