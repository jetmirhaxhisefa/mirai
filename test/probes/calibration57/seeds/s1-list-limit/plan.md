# The plan for this ticket

<!-- frozen:start -->
## Intent

**Problem:** A long task list is slow to read on a phone.

**Approach:** Read `limit` in `TaskController::index`, refuse a value outside 1 to 50 with 422, and limit the query.

## Boundaries

- Always: only the signed-in user's own tasks are read or changed, as today.
- Never: no change to the frontend, to authentication, or to other endpoints. No new package.

## Edge cases

| Case | Input or state | Expected | On error |
|---|---|---|---|
| A limit at the maximum | limit=50 | up to 50 tasks | no error expected |
| Above the maximum | limit=51 | 422, error on limit | the list is not returned |
| Zero or not a number | limit=0 or limit=abc | 422, error on limit | the list is not returned |
<!-- frozen:end -->

## Code map

| Path | Symbols | Change |
|---|---|---|
| `backend/app/Http/Controllers/TaskController.php` | `index`, `MAX_LIST_LIMIT` | change |
| `backend/tests/Feature/TaskListLimitTest.php` | none | add |

## Tasks

- [ ] `backend/app/Http/Controllers/TaskController.php`: as the approach says.
- [ ] `backend/tests/Feature/TaskListLimitTest.php`: the tests, one per AC.

## Test list

| Test | Test ID | Symbol | AC | Level | Kind |
|---|---|---|---|---|---|
| the list returns at most the limit newest first | `backend/tests/Feature/TaskListLimitTest.php::test_{{AC}}_1_the_list_returns_at_most_the_limit_newest_first` | `index` | AC-{{ID}}.1 | unit | after |
| without a limit the whole list comes back | `backend/tests/Feature/TaskListLimitTest.php::test_{{AC}}_3_without_a_limit_the_whole_list_comes_back` | `index` | AC-{{ID}}.3 | unit | after |
| a limit above the maximum is refused | `backend/tests/Feature/TaskListLimitTest.php::test_{{AC}}_2_a_limit_above_the_maximum_is_refused` | `index` | AC-{{ID}}.2 | unit | after |
| a limit of zero is refused | `backend/tests/Feature/TaskListLimitTest.php::test_{{AC}}_2_a_limit_of_zero_is_refused` | `index` | AC-{{ID}}.2 | unit | after |

## QA needs

| AC | Needs | A command like |
|---|---|---|
| AC-{{ID}}.2 | the running API | GET /api/tasks?limit=50 and limit=51 as the demo user |

## Declared changes

| Kind | Item | Why |
|---|---|---|
| none | | |

## Verification

- `mcp__mirai__run_tests` level unit: the new tests and all existing tests pass.

## Design notes

- A stand-in plan for unit 57's quality harness (seed s1-list-limit); the change comes whole from the seed.

## Implementation log

## Change log

## Review triage log
