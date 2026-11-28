---
id: due-dates-tech-note
type: tech-note
template: tech-note@v1
owner: mirai-architect
created: "2026-11-28"
upstream: [own-due-dates-prd]
---
# Due dates on my own tasks: how it is built

PRD: [Due dates on my own tasks](prd.md)

## Approach

The `tasks` table gains a nullable `due_date` day column, the task API accepts and returns it, and the list shows it and marks late tasks. The app has no stored time zone for a person (`backend/database/migrations/2026_10_23_100000_create_tasks_table.php:11-17`), so the browser sends its own IANA zone on each request; the API uses it to decide "today" for the past-date check (FR-4), and the browser uses its local day to mark late (FR-3, A-1). Ownership stays as today: the list is read through `$request->user()->tasks()` (`backend/app/Http/Controllers/TaskController.php:17`). `StoreTaskRequest` and `UpdateTaskRequest` are imported by the controller (`backend/app/Http/Controllers/TaskController.php:5-6`) but are not in the repo, so their current rules are unverified; this note creates them in `backend/app/Http/Requests/` (new).

## Components touched

- `backend/database/migrations/2026_11_28_100000_add_due_date_to_tasks_table.php` (new): adds the `due_date` column.
- `backend/app/Models/Task.php`: adds `due_date` to `#[Fillable]` (line 11) and a `date:Y-m-d` cast in `casts()` (line 22).
- `backend/app/Http/Requests/StoreTaskRequest.php` (new): `title` required, at most 120 characters; `due_date` nullable date, not before today.
- `backend/app/Http/Requests/UpdateTaskRequest.php` (new): same rules; `due_date` is checked against today only when it differs from the stored value, so editing the title of a late task still works. Authorizes through `TaskPolicy::update` (`backend/app/Policies/TaskPolicy.php:10`).
- `backend/app/Support/OwnerToday.php` (new): returns today's date in the zone named by the `X-Time-Zone` header; an absent or invalid zone falls back to the app's configured zone.
- `backend/app/Http/Controllers/TaskController.php`: `update` (line 35-41) also sets `due_date` when the request carries the key, so null removes it; `store` already passes validated data (line 30).
- `frontend/src/api.ts`: `Task` gains `due_date: string | null`; the axios instance sends `X-Time-Zone`; `addTask` takes an optional date; `updateTask` (new function) calls `PUT /api/tasks/{id}`.
- `frontend/src/components/AddTaskForm.tsx`: an optional date input; shows the server's refusal message.
- `frontend/src/components/TaskList.tsx`: shows "Due 15 Jan 2027" beside the title, a "Late" mark on open past-due tasks, and a date input with a clear button to change or remove the date.
- `frontend/src/App.tsx`: wires `updateTask` into the list (unverified).

## Data changes

- `backend/database/migrations/2026_11_28_100000_add_due_date_to_tasks_table.php` (new): `due_date` as a nullable `DATE`. Existing rows stay null, so they behave as today (FR-5). Reversible: the down migration drops the column.

## API and contracts

- `POST /api/tasks`: accepts `title` and `due_date` (`YYYY-MM-DD` or null). A date before today in the caller's zone answers 422 with `{"message": "Due dates can't be in the past."}` under `errors.due_date` (FR-4).
- `PUT /api/tasks/{task}`: accepts `title` and `due_date` (`YYYY-MM-DD` or null; null removes it). Same 422; another person's task is refused (NFR-1).
- `GET /api/tasks`: each task now includes `due_date` as `YYYY-MM-DD` or null; same owner-only query.
- Every request may carry header `X-Time-Zone: <IANA zone>`.

## Decisions

- D-1: Store `due_date` as a MySQL `DATE` column, cast `date:Y-m-d`, because a due date is a day with no time (design-decisions.md Q-1).
- D-2: The browser sends its zone in a header, rather than storing a zone per user, because the app has no profile settings and A-1 asks only for the owner's own zone (Arlo's call).
- D-3: "Late" is computed in the browser from `due_date` and the local day, not stored or returned, so it never goes stale and needs no new API field (Arlo's call).
- D-4: A past date is refused only when it differs from the stored value, so a late task can still be retitled or marked done (Arlo's call).

## Coverage

| Requirement | Component |
|---|---|
| FR-1 | `backend/app/Http/Controllers/TaskController.php`, `backend/app/Models/Task.php`, `frontend/src/components/TaskList.tsx` |
| FR-2 | `frontend/src/components/TaskList.tsx` |
| FR-3 | `frontend/src/components/TaskList.tsx` |
| FR-4 | `backend/app/Http/Requests/StoreTaskRequest.php`, `backend/app/Http/Requests/UpdateTaskRequest.php`, `backend/app/Support/OwnerToday.php` |
| FR-5 | `backend/database/migrations/2026_11_28_100000_add_due_date_to_tasks_table.php`, `backend/app/Http/Controllers/TaskController.php` |
| NFR-1 | `backend/app/Http/Controllers/TaskController.php`, `backend/app/Policies/TaskPolicy.php` |

## Risks and rollout

- Ship in order: migration, then API, then frontend. No flag: the column is nullable and the new fields are optional, so each step is safe alone.
- If only the backend ships, nothing changes for people. If only the frontend ships, the date is sent and ignored by `$fillable`, and dates would not save.
- A browser with a wrong clock or zone shifts "today" and "late" by up to a day.
