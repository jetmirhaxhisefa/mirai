---
id: sample-app-feature-map
type: feature-map
template: feature-map@v2
code: [frontend/src]
app: mirai-sample
login: seeded
login_user: "Demo User"
login_name: "demo@example.test"
login_password_env: DEMO_USER_PASSWORD
script_login_env: E2E_EMAIL
script_password_env: E2E_PASSWORD
updated: "2026-11-30"
---
# Feature map: the task list

## Screens

| Screen | Route | Handles | Purpose |
|---|---|---|---|
| Log in | `/` | `form "Log in"`, `data-testid="login-form"`, `label "Email"`, `label "Password"`, `button "Log in"` | Shown at `/` until you're logged in. A failed login shows an `alert`. |
| Tasks | `/` | `heading "Tasks for <name>"`, `form "Add task"`, `label "New task"`, `button "Add"`, `list "Tasks"`, `data-testid="task-<id>"`, `checkbox "Done: <title>"`, `data-testid="empty-tasks"` | Your own tasks, shown at `/` once you're logged in. With no tasks, `empty-tasks` takes the list's place. |

## Journeys

| Journey | Screens |
|---|---|
| J-1: Log in and see your own tasks | Log in, Tasks |
| J-2: Add a task and mark it done | Tasks |
