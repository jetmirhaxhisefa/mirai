---
id: own-due-dates-hld
type: hld
template: hld@v1
track: full
lld: required
lld_triggers: [entity, contract]
owner: mirai-architect
created: "2026-11-28"
upstream: [own-due-dates-prd]
---
# Due dates: a DATE column on the task, judged late by the task API

PRD: [Due dates on my own tasks](prd.md)

## Summary for approval

### The ask

Approve this design: a due date on each task, checked by the task API, so the list shows dates and marks late tasks.

### Why

The date is one nullable day on the task itself, the type you picked (ADR-0002). The task API judges "past" and "late" against the owner's today. ADR-0001 decides that this day comes from the browser's time zone, and this design is the first to build it. The list only shows what the API sends, so the rule lives in one place (D-4).

### What changes

- Each task gains an optional due date, stored as a day with no time (ADR-0002)
- The add and edit request classes are missing from the repo. The first ticket restores them with today's title rules and the edit's owner check, unverified (the task requests)
- Adding and editing a task accept a due date, and refuse a past one: "Due dates can't be in the past." (D-3, D-5)
- The browser now sends its time zone with every request, which no code does today. Without it the API uses UTC, so near midnight "past" and "late" can be one day off (D-2, D-6)
- Each task in the list shows "Due 15 Jan 2027", and "Late" while late and not done. Open tasks get a date field and "Remove date" (D-4, D-7, D-8)
- Tasks without a date, and the list's order, stay as they are today (D-1, D-10)
- It ships in two steps: the migration first, then the API and the list together. Rolling back drops the column and every date set with it (D-9)

### Decisions for you

None — you picked the date's type (ADR-0002, signed at this approval). ADR-0001 and the PRD settle the rest.

### Not in this

- Reminders of any kind (NG-1)
- Repeating tasks (NG-2)
- A new sort order for the list (NG-3)
- A page of late tasks (NG-4)
## Goals and quality goals

The design must let an owner date their own tasks and see the late ones. No one else may see those dates.

- 1 dated task of another user → 0 of its titles or dates in the list, and 403 on an edit (NFR-1).

## Context and scope

```mermaid
flowchart LR
  owner[Person: the task's owner] --> spa[Container: the task app in the browser]
  spa --> api[Container: the task API]
  api --> db[Container: the database]
```

- Outside the system: the browser's own time zone, which the app reads and never stores.
- NG-1: Reminders, from the brief. The app sends no message of any kind.
- NG-2: Repeating tasks, from the brief. They need their own rules.
- NG-3: A new sort order for the list, from the brief. The owner asked to keep today's order.
- A time of day on a due date stays out. The PRD defines a due date as a calendar day, and ADR-0002 stores only that.

## Current state

- The list request returns only the signed-in user's tasks, newest first, `backend/app/Http/Controllers/TaskController.php:17`.
- Adding a task creates it from the validated input of `StoreTaskRequest`, `backend/app/Http/Controllers/TaskController.php:30`.
- Editing a task sets only its title, `backend/app/Http/Controllers/TaskController.php:37`.
- Completing and deleting a task ask the task policy first, `backend/app/Http/Controllers/TaskController.php:45`.
- The controller imports `StoreTaskRequest` and `UpdateTaskRequest`, `backend/app/Http/Controllers/TaskController.php:5`, but the repo has no `backend/app/Http/Requests/` folder.
- The edit request is refused with 403 before validation for another user's task, `backend/tests/Feature/TaskApiTest.php:191`. The owner check therefore sits in `UpdateTaskRequest::authorize()`: unverified, the file is missing.
- The edit's rules equal the add's rules, and a test holds them equal, `backend/tests/Unit/TaskRulesTest.php:32`.
- The task policy allows a change only to the task's owner, `backend/app/Policies/TaskPolicy.php:12`.
- The Task model accepts only `title` by mass assignment, `backend/app/Models/Task.php:11`.
- The Task model holds the title limit of 120, `backend/app/Models/Task.php:17`, and casts `done` to a boolean, `backend/app/Models/Task.php:24`.
- The tasks table has a title and a done flag and no date, `backend/database/migrations/2026_10_23_100000_create_tasks_table.php:14`.
- The routes give list, add, edit (PUT), complete (PATCH) and delete, behind Sanctum's login, `backend/routes/api.php:9`.
- No route marks a done task not done again, `backend/routes/api.php:17`.
- The frontend's `Task` type has an id, a title and a done flag, `frontend/src/api.ts:3`.
- The frontend's HTTP client sends only `Accept`, and no `X-Time-Zone` header, `frontend/src/api.ts:7`. No backend code reads that header either, so ADR-0001 is not yet built.
- The frontend has no call to edit a task, `frontend/src/api.ts:22`.
- A new task is put at the top of the list in the browser, `frontend/src/App.tsx:29`.
- The add form checks the title's length before it sends, `frontend/src/components/AddTaskForm.tsx:15`.
- The list shows each task's title beside a done box, locked once done, `frontend/src/components/TaskList.tsx:16`.
- Each component needs a demo beside it, `frontend/COMPONENTS.md:11`. The demo test imports `./coverage`, which the repo lacks, `frontend/src/demo/demos.test.tsx:3`.
- The backend runs Laravel 13, `backend/composer.json:10`. The research questions name Laravel 11, so the rule this design uses is one both versions have (D-3).
- The database is MySQL 8.4, `docker-compose.yml:70`.

## Solution strategy

The tasks table gains one nullable date-only column (DATE), `due_date` (ADR-0002). The task API reads the owner's today from the `X-Time-Zone` header (ADR-0001). Both task requests refuse a past date. Every task the API returns carries a computed `late` flag. The frontend sends its zone with every request and shows the date and the mark. It lets the owner set, change or remove the date. Logins, titles, the done mark, the summary endpoint and the list's order stay as they are.

## Building blocks

```mermaid
flowchart LR
  list[Container: the task list] --> shell[Container: the app shell]
  form[Container: the add form] --> shell
  shell --> client[Container: the API client]
  client --> ctrl[Container: the task controller]
  ctrl --> req[Container: the task requests]
  req --> today[Container: the owner's today]
  req --> policy[Container: the task policy]
  ctrl --> today
  ctrl --> model[Container: the Task model]
  model --> db[Container: the database]
  migration[Container: the due-date migration] --> db
```

| Component | Responsibility | Owner | Path |
|---|---|---|---|
| The task list | Shows "Due 15 Jan 2027" and "Late" per task, a date field and "Remove date" per open task | The app team | `frontend/src/components/TaskList.tsx` |
| The add form | Takes an optional due date beside the title, and refuses a past one before it sends | The app team | `frontend/src/components/AddTaskForm.tsx` |
| The app shell | Passes a new date to the API client and shows the API's refusal message | The app team | `frontend/src/App.tsx` |
| The API client | Sends `X-Time-Zone` with every request; adds a due date on create and on edit | The app team | `frontend/src/api.ts` |
| The task controller | Saves the due date on add and edit, and returns `late` with every task | The app team | `backend/app/Http/Controllers/TaskController.php` |
| The task requests | Validate the title (required, at most 120 characters) and the due date (optional, a day not before the owner's today); the edit's request asks the task policy first | The app team | named by `backend/app/Http/Controllers/TaskController.php`; their files, StoreTaskRequest.php and UpdateTaskRequest.php under backend/app/Http/Requests, are missing from the repo |
| The owner's today | Turns the `X-Time-Zone` header into today's date, in UTC when the header is missing or not a known zone | The app team | (new) `backend/app/Support/OwnerToday.php` |
| The task policy | Lets only a task's owner change it, as today | The app team | `backend/app/Policies/TaskPolicy.php` |
| The Task model | Holds `due_date` (fillable, cast to a `Y-m-d` date) and the rule for late | The app team | `backend/app/Models/Task.php` |
| The due-date migration | Adds the nullable `due_date` DATE column, and drops it on rollback | The app team | (new) `backend/database/migrations/2026_12_01_000000_add_due_date_to_tasks_table.php` |
| The database | Stores the tasks | The app team | `docker-compose.yml` |

## Key flows

Adding a task with a due date (FR-1, FR-4):

```mermaid
sequenceDiagram
  participant O as The task's owner
  participant F as The add form
  participant C as The API client
  participant R as StoreTaskRequest
  participant T as The task controller
  participant D as The database
  O->>F: a title and a due date
  alt the date is before the browser's today
    F-->>O: "Due dates can't be in the past."
  else
    F->>C: addTask(title, dueDate)
    C->>R: POST /api/tasks, with X-Time-Zone
    alt not logged in
      R-->>C: 401
    else the title is empty or over 120 characters
      R-->>C: 422, errors.title
    else the date is not YYYY-MM-DD, or before the owner's today
      R-->>C: 422, errors.due_date "Due dates can't be in the past."
      C-->>O: the message, under the form
    else valid
      R->>T: the validated title and due date
      T->>D: insert the task
      T-->>C: 201, the task with due_date and late
      C-->>O: the task at the top of the list, "Due 15 Jan 2027"
    end
  end
```

Changing or removing a due date (FR-1, FR-4, NFR-1):

```mermaid
sequenceDiagram
  participant O as The task's owner
  participant L as The task list
  participant C as The API client
  participant R as UpdateTaskRequest
  participant P as The task policy
  participant T as The task controller
  participant D as The database
  O->>L: a new date, or "Remove date"
  L->>C: updateTask(id, title, dueDate or null)
  C->>R: PUT /api/tasks/{id}, with X-Time-Zone
  alt not logged in
    R-->>C: 401
  else no such task
    R-->>C: 404
  else not the task's owner
    R->>P: update?
    P-->>R: no
    R-->>C: 403, nothing changed
  else a new date before the owner's today
    R-->>C: 422, errors.due_date "Due dates can't be in the past."
    C-->>O: the message, the date unchanged
  else valid
    R->>T: the validated title and due date
    T->>D: save the title, and the date when sent
    T-->>C: 200, the task with due_date and late
    C-->>O: the new date, or no date
  end
```

Opening the list (FR-2, FR-3, FR-5, NFR-1):

```mermaid
sequenceDiagram
  participant O as The task's owner
  participant C as The API client
  participant T as The task controller
  participant Y as The owner's today
  participant D as The database
  O->>C: open Tasks
  C->>T: GET /api/tasks, with X-Time-Zone
  alt not logged in
    T-->>C: 401, the login form shows
  else logged in
    T->>Y: today for this request
    Y-->>T: the day in the header's zone, or in UTC
    T->>D: the owner's own tasks, newest first
    T-->>C: 200, each task with due_date and late
    C-->>O: each date, and "Late" on open tasks past their date
  end
```

## Data

| Entity | Owner | Change | Migration | Reversible |
|---|---|---|---|---|
| A task | The task API | A nullable `due_date` DATE column; existing tasks get NULL | The due-date migration adds the column, with no backfill | Yes: the down migration drops the column, and every date set with it |

`late` is never stored: the task controller computes it for each response.

## Cross-cutting rules and conventions

| Rule | Applies to |
|---|---|
| A due date is a day, `YYYY-MM-DD` in JSON and in requests, or `null` for none | The API client, the task requests, the Task model |
| The owner's today is the date in the `X-Time-Zone` zone, or in UTC when it is missing or unknown (ADR-0001) | The owner's today, the task requests, the task controller |
| A task is late when it is not done and its due date is before the owner's today (A-1) | The Task model, the task controller |
| A past date is refused with 422, Laravel's `{ message, errors }` body, and `errors.due_date` "Due dates can't be in the past." | The task requests |
| Every task response carries `id`, `title`, `done`, `due_date` and `late` | The task controller, the API client |
| The frontend repeats the past-date check only to show the message early; the API's check is the rule | The add form, the task list |
| A date is shown as "Due 15 Jan 2027", built from the date's own parts | The task list |
| Only the task's owner sees or changes it, through the task policy | The task controller, the task requests |

## Decisions

- D-1: [ADR-0002: Store a task's due date as a nullable MySQL DATE column](../../decisions/ADR-0002-due-date-column.md) (design-decisions.md Q-1)
- D-2: [ADR-0001: Judge "today" in the time zone the browser sends with each request](../../decisions/ADR-0001-browser-time-zone.md). A header naming no known zone counts as missing: UTC. (Arlo's call)
- D-3: The task requests refuse a past date with `after_or_equal:` and the owner's computed today. Laravel 11 and 13 both have it. (Arlo's call, design-decisions.md Q-2: B)
- D-4: The task controller adds `late` to every task response, using the Task model's rule, so the browser never judges late itself. (Arlo's call)
- D-5: A due date is optional on add and edit. On edit, a missing `due_date` keeps the stored date, and `null` removes it. (Arlo's call)
- D-6: The API client sets `X-Time-Zone` to the browser's zone name on every request, which ADR-0001 needs and no code does today. (Arlo's call)
- D-7: The list builds "Due 15 Jan 2027" from the date's own year, month and day. Parsed as a UTC time, it shows a day early west of UTC. (Arlo's call)
- D-8: The list's date field and "Remove date" button send the edit with the task's title. The edit request requires a title today. (Arlo's call)
- D-9: No feature flag: the migration ships first, then the API and the frontend in one release. A half-shipped pair drops dates or shows none. (Arlo's call)
- D-10: The list request keeps its order, newest first, with no change to its query (NG-3). (Arlo's call)

## Trace table

| ID | Component(s) | Decision | Note |
|---|---|---|---|
| FR-1 | The task requests, The task controller, The Task model, The due-date migration, The add form, The task list, The API client | D-1 | D-5 and D-8 give add, change and remove |
| FR-2 | The task controller, The task list | D-7 | |
| FR-3 | The Task model, The task controller, The owner's today, The task list | D-4 | D-2 gives the owner's today |
| FR-4 | The task requests, The owner's today, The add form, The task list | D-3 | |
| FR-5 | The task controller, The task list | D-10 | A task with no date shows no date text and no mark |
| NFR-1 | The task controller, The task requests, The task policy | D-4 | The list query stays scoped to the owner; the edit asks the policy |

## Risks and rollout

- The migration ships first. It only adds a nullable column, so today's code runs unchanged on it.
- The API and the frontend ship together in the next release (D-9). An API alone shows no dates; a frontend alone sends dates the API drops.
- Without the header, a request is judged in UTC (ADR-0001). Near midnight a user far from UTC then sees a one-day error in "past" and "late".
- Rollback: revert the release, then run the down migration. The down migration drops the column and every due date set with it.
- `StoreTaskRequest` and `UpdateTaskRequest` are missing from the repo. The first ticket restores them with today's title rules and the edit's owner check in `authorize()`.

## Deployment

Omitted: the app deploys as today, with one more migration run by `php artisan migrate`.

## Observability

Omitted: the app has no metrics or logs for tasks today, and the PRD asks for none.

## Failure modes

Omitted: the new failures are a refused date and a missing or unknown zone. Key flows and D-2 handle both.

## Test strategy

PHPUnit API tests in `backend/tests/Feature/TaskApiTest.php` cover add, change, remove, a past date and another user's task. Each logs in with `actingAs` and freezes today with `travelTo`. A unit test covers the Task model's late rule. Another covers the owner's today for a known, a missing and an unknown zone. Vitest tests in `frontend/src/components/TaskList.test.tsx` cover the date text, the mark and a task with no date. The e2e smoke test `e2e/tests/smoke.spec.ts` (J-1, J-2) must keep passing; the LLD maps each test to its acceptance criterion.

## Constraints

Omitted: the PRD names no constraint beyond its requirements, and EU hosting is unchanged.

## Glossary

Omitted: the PRD's glossary holds every term this design uses.
