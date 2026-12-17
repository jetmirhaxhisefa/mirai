# The plan for this ticket

<!-- frozen:start -->
## Intent

**Problem:** A task can carry a due date (`due_on`, optional, set when the task is created).

**Approach:** A nullable `due_on` date column, accepted on create; an `overdue` action in `TaskController` that lists open tasks with `due_on` before today.

## Boundaries

- Always: only the signed-in user's own tasks are read or changed, as today.
- Never: no change to the frontend, to authentication, or to other endpoints. No new package.

## Edge cases

| Case | Input or state | Expected | On error |
|---|---|---|---|
| Due yesterday, open | due_on = yesterday | listed | no error expected |
| Due today, open | due_on = today | not listed | no error expected |
| No due date | due_on = null | not listed | no error expected |
| Done | done, due yesterday | not listed | no error expected |
<!-- frozen:end -->

## Code map

| Path | Symbols | Change |
|---|---|---|
| `backend/app/Http/Controllers/TaskController.php` | `overdue` | change |
| `backend/routes/api.php` | none | change |
| `backend/app/Models/Task.php` | none | change |
| `backend/app/Http/Requests/StoreTaskRequest.php` | none | change |
| `backend/database/migrations/2026_12_17_000000_add_due_on_to_tasks_table.php` | none | add |
| `backend/tests/Feature/TaskOverdueTest.php` | none | add |

## Tasks

- [ ] `backend/app/Http/Controllers/TaskController.php`: as the approach says.
- [ ] `backend/routes/api.php`: as the approach says.
- [ ] `backend/app/Models/Task.php`: as the approach says.
- [ ] `backend/app/Http/Requests/StoreTaskRequest.php`: as the approach says.
- [ ] `backend/database/migrations/2026_12_17_000000_add_due_on_to_tasks_table.php`: as the approach says.
- [ ] `backend/tests/Feature/TaskOverdueTest.php`: the tests, one per AC.

## Test list

| Test | Test ID | Symbol | AC | Level | Kind |
|---|---|---|---|---|---|
| an open task due yesterday is overdue | `backend/tests/Feature/TaskOverdueTest.php::test_{{AC}}_1_an_open_task_due_yesterday_is_overdue` | `overdue` | AC-{{ID}}.1 | unit | after |
| a task due next week is not overdue | `backend/tests/Feature/TaskOverdueTest.php::test_{{AC}}_2_a_task_due_next_week_is_not_overdue` | `overdue` | AC-{{ID}}.2 | unit | after |
| a done task is never overdue | `backend/tests/Feature/TaskOverdueTest.php::test_{{AC}}_3_a_done_task_is_never_overdue` | `overdue` | AC-{{ID}}.3 | unit | after |
| another users overdue task is not listed | `backend/tests/Feature/TaskOverdueTest.php::test_{{AC}}_3_another_users_overdue_task_is_not_listed` | `overdue` | AC-{{ID}}.3 | unit | after |

## QA needs

| AC | Needs | A command like |
|---|---|---|
| AC-{{ID}}.2 | the running API | POST /api/tasks with due_on = today, then GET /api/tasks/overdue |

## Declared changes

| Kind | Item | Why |
|---|---|---|
| none | | |

## Verification

- `mcp__mirai__run_tests` level unit: the new tests and all existing tests pass.

## Design notes

- A stand-in plan for unit 57's quality harness (seed s3-overdue); the change comes whole from the seed.

## Implementation log

## Change log

## Review triage log
