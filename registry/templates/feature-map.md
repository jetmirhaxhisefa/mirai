---
id: product-feature-map
type: feature-map
template: feature-map@v2
code: [src]
app: product
updated: "2026-01-01"
---
<!--
The feature map template (MIRAI, units 36 and 49). It lives at .mirai/context/feature-map.md.
`mirai setup verify-app` drafts it (a script lists the routes and handles; a read-only agent adds
each screen's purpose and the critical journeys) and runs it again when the inbox says it's out of
date. You approve it, like the other context files; the verify-<app> skill is rendered from it.
- code: the folders that hold the screens' code, from the repo's top folder. Handles and routes
  are looked up there, tests left out.
- app: the app's short name; the skill is verify-<app>.
- login: how a test logs in: seeded (a seeded test user; login_user, login_name and the variable
  that holds its password, login_password_env, never the value), stub (an auth stub; login_note
  says how) or none (the app has no login).
- One row per screen: its name as people say it (the journeys use it in bold), its route in
  backticks, its handles, and what the screen is for.
- Handles, each in backticks, the way a test finds the part: a role and its accessible name first,
  such as button "Save" or label "Email"; data-testid="task-list" only where the text changes.
  A part that changes is written <like-this>: data-testid="task-<id>".
- A handle or a route the code doesn't have fails.
- Journeys (optional): each critical journey, J-n as journeys.md numbers it, and the screens it
  goes through, in order, each a row of Screens.
-->
# Feature map: the product's name

## Screens

<!-- done when: every screen a journey names is a row, with its route and the handles a test needs -->
| Screen | Route | Handles | Purpose |
|---|---|---|---|
| Start | `/` | `heading "Start"`, `button "Begin"` | Where the person starts |
| Result | `/result` | `heading "Result"`, `data-testid="result-<id>"` | What the person came for |

## Journeys

| Journey | Screens |
|---|---|
| J-1: Get a result | Start, Result |
