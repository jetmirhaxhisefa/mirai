---
id: own-due-dates-lld
type: lld
template: lld@v1
owner: mirai-architect
created: "2026-11-28"
upstream: [own-due-dates-hld]
---
# Due dates: the shapes the tickets share

HLD: [Due dates: a DATE column on the task, judged late by the task API](hld.md)

## Scope

These shapes serve FR-1 to FR-5 and NFR-1 of the PRD. They give the column the HLD's D-1 and ADR-0002 choose, the zone header that D-2 and ADR-0001 choose, the add and edit contracts that D-3, D-5 and D-8 shape, and the `late` flag of D-4. The list request keeps its query and order (D-10). Nothing here decides: each shape cites the line that did.

## Names

| Name | What it is | Where |
|---|---|---|
| `due_date` | the task's due day: string `YYYY-MM-DD` or null in JSON and requests; a DATE column in the table | the tasks table, the Task model, the task requests, the API, the list |
| `late` | boolean, computed on every response, never stored (D-4) | the task controller, the `Task` type in `frontend/src/api.ts` |
| `X-Time-Zone` | request header with an IANA zone name such as `Europe/Berlin` (ADR-0001) | the API client sets it, `OwnerToday` reads it |
| `OwnerToday` | (new) `backend/app/Support/OwnerToday.php`, with `OwnerToday::from(Request $request): CarbonImmutable`, the start of the owner's today | the task requests, the task controller |
| `Task::isLate` | (new) `isLate(CarbonInterface $today): bool`: true when `done` is false, `due_date` is not null and `due_date` is before `$today` (A-1) | `backend/app/Models/Task.php` |
| `StoreTaskRequest`, `UpdateTaskRequest` | form requests, missing from the repo today (`backend/app/Http/Controllers/TaskController.php:5`), restored by the first ticket | `backend/app/Http/Requests/` |
| `DUE_DATE_PAST_MESSAGE` | constant `"Due dates can't be in the past."`, held on `Task` (conventions: a task rule lives on the model) | `backend/app/Models/Task.php` |
| `updateTask` | (new) client call `updateTask(id: number, title: string, dueDate?: string \| null)` | `frontend/src/api.ts` |

## Contracts

A 422 is Laravel's validation body: `{ "message": string, "errors": { field: [string] } }`, as the conventions require. A 401 is Laravel's `{ "message": "Unauthenticated." }`. A 403 is Laravel's authorization body, `{ "message": "This action is unauthorized." }`. A 404 is Laravel's `{ "message": string }`. The task object in every success body is: `id`: integer; `title`: string; `done`: boolean; `due_date`: string `YYYY-MM-DD` or null; `late`: boolean; plus the fields the API returns today.

| ID | Operation | Request | Response |
|---|---|---|---|
| C-1 | `POST /api/tasks` | header `X-Time-Zone`: IANA zone name, optional. `title`: string, required, 1 to 120 characters (`Task::MAX_TITLE_LENGTH`). `due_date`: string `YYYY-MM-DD` or null, optional, not before the owner's today | 201, the task object |
| C-2 | `PUT /api/tasks/{id}` | header `X-Time-Zone`: as C-1. `title`: string, required, 1 to 120 characters. `due_date`: string `YYYY-MM-DD` or null, optional: absent keeps the stored date, null clears it, a day sets it (D-5); a day sent is not before the owner's today | 200, the task object |
| C-3 | `GET /api/tasks` | header `X-Time-Zone`: as C-1. No body | 200, an array of the signed-in user's task objects, newest first by `id` (D-10) |
| C-4 | `PATCH /api/tasks/{id}` (complete) | header `X-Time-Zone`: as C-1. No body; the controller calls `OwnerToday::from` for the `late` in the response | 200, the task object, now with `due_date` and `late` (late is false once done) |

| Failure | Status | Code | Retryable |
|---|---|---|---|
| not logged in (C-1 to C-4) | 401 | none: the body's `message` is "Unauthenticated." | no |
| C-1, C-2: no title | 422 | `errors.title` | no |
| C-1, C-2: a title over 120 characters | 422 | `errors.title` | no |
| C-1, C-2: `due_date` not a `YYYY-MM-DD` string or null | 422 | `errors.due_date`, Laravel's format message | no |
| C-1, C-2: `due_date` before the owner's today | 422 | `errors.due_date`, "Due dates can't be in the past." | no |
| C-2: no such task | 404 | none: Laravel's not-found body | no |
| C-2: another user's task | 403 | none: the body's `message` is "This action is unauthorized." | no |

A 403 on C-2 comes before any validation, as `backend/tests/Feature/TaskApiTest.php:191` holds today, so a 403 never carries `errors`. The 403 is answered by `UpdateTaskRequest::authorize()` asking the task policy (`backend/app/Policies/TaskPolicy.php:12`).

Retry: a repeated C-1 makes a second task, as it does today; the HLD changes nothing here.

Retry: a repeated C-2 with the same body leaves the task as the first call did.

Retry: a repeated C-4 leaves the task done, as it does today.

A retry of C-1 or C-2 near midnight can meet a new today (D-2): a date that was valid can then be refused.

## Schema changes

| ID | Change | Type | Null | Default | Index | Migration | Rollback | Backfill |
|---|---|---|---|---|---|---|---|---|
| S-1 | `tasks.due_date` | DATE (`$table->date('due_date')`) | yes | none | no | `backend/database/migrations/2026_12_01_000000_add_due_date_to_tasks_table.php` adds the column after `done` (ADR-0002, D-1) | the down method drops the column and every due date set with it (D-9) | none: existing tasks keep NULL |

The Task model changes with S-1: `due_date` joins the `#[Fillable]` list at `backend/app/Models/Task.php:11`, and `casts()` (`backend/app/Models/Task.php:24`) casts it to `date:Y-m-d` so JSON gives `YYYY-MM-DD` with no time.

## Flows

Not applicable — every flow is in the HLD's three sequence diagrams, and C-1 to C-4 add none.

## State and algorithms

The order of work on each request, shared by the add, edit and list tickets:

1. `OwnerToday::from($request)` reads `X-Time-Zone`. A missing header, an empty one or a name PHP's `DateTimeZone` does not know gives UTC (D-2, ADR-0001). It returns the zone's current date at 00:00 as a `CarbonImmutable`.
2. A form request builds its rules from step 1: `due_date` is `['sometimes', 'nullable', 'date_format:Y-m-d', 'after_or_equal:' . $today->toDateString()]` (D-3, D-5). The `after_or_equal` message for `due_date` is `Task::DUE_DATE_PAST_MESSAGE`. `rules()` stays the same array in both requests, so the test at `backend/tests/Unit/TaskRulesTest.php:32` keeps holding.
3. The controller saves `title`, and `due_date` only when the validated data has the key (D-5).
4. The controller answers each task as its attributes plus `late` from `Task::isLate($today)` (D-4).

A task due 2027-01-15 is not late on 2027-01-15 and is late on 2027-01-16 (A-1).

## Failures

| Case | Detected by | Handled by | The user sees |
|---|---|---|---|
| not logged in | Sanctum's login check on the routes (`backend/routes/api.php:9`) | answering 401 | the login form |
| no title, or one over 120 characters | the form request's `title` rule | answering 422 with `errors.title` | the title's error, as today |
| `due_date` not a day | the form request's `date_format:Y-m-d` rule | answering 422 with `errors.due_date` | Laravel's format message under the form |
| `due_date` before the owner's today | the form request's `after_or_equal` rule | answering 422 with `errors.due_date` | "Due dates can't be in the past." |
| the add form's date is before the browser's today | the add form's own check (the frontend repeats the rule only to show it early) | not sending | "Due dates can't be in the past." |
| another user's task on edit | `UpdateTaskRequest::authorize()` through the task policy | answering 403, saving nothing | nothing changes in the list |
| no such task on edit | route model binding | answering 404 | nothing changes in the list |
| the header is missing or names an unknown zone | `OwnerToday` | judging in UTC | dates judged in UTC; near midnight "past" and "late" can be a day off |

## Test map

| AC or failure | Level | Seam | The case |
|---|---|---|---|
| AC-FR-1.1 | feature | `PUT /api/tasks/{id}` | a task with no date, sent `due_date` 2027-01-15, answers 200 with that `due_date` and the list shows it; `TaskList.test.tsx` shows "Due 15 Jan 2027" |
| AC-FR-1.2 | feature | `PUT /api/tasks/{id}` | a task due 2027-01-15, sent `due_date` null, answers 200 with `due_date` null; `TaskList.test.tsx` shows no date text |
| AC-FR-2.1 | component | `TaskList` | a task with `due_date` "2027-01-15" shows "Due 15 Jan 2027" in a browser zone west of UTC too (D-7) |
| AC-FR-3.1 | feature | `GET /api/tasks` | with `travelTo` 2027-01-16, an open task due 2027-01-15 has `late` true |
| AC-FR-3.2 | feature | `PATCH /api/tasks/{id}`, `GET /api/tasks` | after completing that task, the list gives `late` false |
| AC-FR-4.1 | feature | `POST /api/tasks` | with `travelTo` 2027-01-14, `due_date` 2027-01-13 answers 422 with `errors.due_date` "Due dates can't be in the past." |
| AC-FR-5.1 | feature | `GET /api/tasks` | tasks with no date come newest first, each with `due_date` null and `late` false |
| AC-NFR-1.1 | feature | `GET /api/tasks` | Ana's dated task is absent from Ben's list, and Ben's `PUT` on it answers 403 |
| not logged in | feature | `POST /api/tasks` | a guest answers 401 and nothing is saved |
| no title | feature | `POST /api/tasks` | a missing title with a valid date answers 422 with `errors.title` |
| no title, or one over 120 characters | feature | `POST /api/tasks` | an empty title answers 422 as above; 121 characters answers 422 with `errors.title`; 120 passes |
| `due_date` not a day | feature | `POST /api/tasks` | "15/01/2027" and "2027-02-30" answer 422 with `errors.due_date` |
| `due_date` before the owner's today | feature | `PUT /api/tasks/{id}` | a past date answers 422, and the stored date is unchanged |
| an absent `due_date` on edit | feature | `PUT /api/tasks/{id}` | a rename without `due_date` keeps the stored date (D-5) |
| another user's task on edit | feature | `PUT /api/tasks/{id}` | answers 403 before validation, even with an empty title, and nothing changes |
| no such task on edit | feature | `PUT /api/tasks/{id}` | answers 404 |
| the header is missing or names an unknown zone | unit | `OwnerToday::from` | no header and `Not/AZone` give the UTC date; `Pacific/Auckland` gives its own date when it differs from UTC's |
| the owner's day | feature | `POST /api/tasks` | with the clock at 23:30 UTC on 2027-01-14 and `X-Time-Zone: Europe/Berlin`, 2027-01-14 is refused and 2027-01-15 is accepted |
| the late rule | unit | `Task::isLate` | not late on its due day, late the day after, not late when done, not late with no date |
| the add form's date is before the browser's today | component | `AddTaskForm` | a past date shows the message and sends nothing |
| the client sends the zone | component | `frontend/src/api.ts` | every request carries `X-Time-Zone` |
| UJ-1 | e2e | `e2e/tests/smoke.spec.ts` | J-1 and J-2 keep passing |

## Security

The one rule is NFR-1: the list reads `$request->user()->tasks()` only, and the edit asks the task policy before it validates, as the HLD says. `due_date` reaches no other query. `X-Time-Zone` is a client-controlled string that only picks a zone name; `OwnerToday` accepts it only when `DateTimeZone` knows it, and otherwise uses UTC, so it can not break the query or the response.

## Observability

Not applicable — the HLD omits observability: the app logs nothing for tasks and the PRD asks for none.

## Rollout

The migration (S-1) ships first, alone. The task API (C-1 to C-4) and the frontend ship together in one release (D-9). Rolling back reverts the release, then runs the down migration, which drops every due date.

## Open questions
