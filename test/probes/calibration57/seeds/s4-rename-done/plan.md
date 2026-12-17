# The plan for this ticket

<!-- frozen:start -->
## Intent

**Problem:** Bug: a task marked done can still be renamed through PUT /api/tasks/{task}, so the history of finished work changes.

**Approach:** `TaskController::update` refuses a done task with 422 before it changes the title; one feature test per AC.

## Boundaries

- Always: only the signed-in user's own tasks are read or changed, as today.
- Never: no change to the frontend, to authentication, or to other endpoints. No new package.

## Edge cases

| Case | Input or state | Expected | On error |
|---|---|---|---|
| Done task | done = true | 422, title unchanged | the title is kept |
| Open task | done = false | 200, renamed | no error expected |
<!-- frozen:end -->

## Code map

| Path | Symbols | Change |
|---|---|---|
| `backend/app/Http/Controllers/TaskController.php` | `update` | change |
| `backend/tests/Feature/TaskRenameDoneTest.php` | none | add |

## Tasks

- [ ] `backend/app/Http/Controllers/TaskController.php`: as the approach says.
- [ ] `backend/tests/Feature/TaskRenameDoneTest.php`: the tests, one per AC.

## Test list

| Test | Test ID | Symbol | AC | Level | Kind |
|---|---|---|---|---|---|
| a done task cannot be renamed | `backend/tests/Feature/TaskRenameDoneTest.php::test_{{AC}}_1_a_done_task_cannot_be_renamed` | `update` | AC-{{ID}}.1 | unit | after |
| an open task can still be renamed | `backend/tests/Feature/TaskRenameDoneTest.php::test_{{AC}}_2_an_open_task_can_still_be_renamed` | `update` | AC-{{ID}}.2 | unit | after |

## QA needs

| AC | Needs | A command like |
|---|---|---|
| AC-{{ID}}.1 | the running API | PUT /api/tasks/{id} on a done task as the demo user |

## Declared changes

| Kind | Item | Why |
|---|---|---|
| none | | |

## Verification

- `mcp__mirai__run_tests` level unit: the new tests and all existing tests pass.

## Design notes

- A stand-in plan for unit 57's quality harness (seed s4-rename-done); the change comes whole from the seed.

## Implementation log

## Change log

## Review triage log
