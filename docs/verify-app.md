# Checking the running app: `verify-<app>` and `qa-explore` (unit 49)

Ivy, the QA agent (unit 50, [qa.md](qa.md)), checks each acceptance criterion on the running app. She has no
browser on your Mac and no network beyond the app's own containers. Two things give her what she
needs:

- **`qa-explore`**, a test level that takes a throwaway script as content. The Playwright container
  runs it next to the app's containers, and its screenshots come back as images.
- **`verify-<app>`**, a skill rendered for your project: how to start the app and wait for it, how
  to log in, the feature map (each screen's route and handles), the critical journeys, and how to
  capture evidence.

Setup makes both in its `verify-app` step. `mirai setup verify-app` runs that step again whenever
the inbox says the feature map is out of date.

## The `qa-explore` level

Setup adds it to `.mirai/config.toml` when the project has a Playwright service (the service of a
level whose adapter is `playwright`, or a compose service named for it):

```toml
[[testing.levels]]
name = "qa-explore"
command = ["env", "NODE_PATH=/e2e/node_modules", "node"]
service = "playwright"
run = "oneoff"
script = true
timeout_minutes = 15
```

`NODE_PATH` is there when the compose file gives the service a `working_dir` (`/e2e` in the sample
app). It lets a script in the output folder `require('@playwright/test')` from the service's own
packages. Without a `working_dir`, the command is `["node"]`.

`script = true` means the level takes a `script` argument instead of running its command alone:

- `run_tests(level: "qa-explore", script: "<the script's text>")`. The script is content, never a
  path: a string of at most 64 KB. Any other level refuses a script, and `qa-explore` refuses to
  run without one. Both refusals come before anything starts.
- MIRAI writes the script into the run's output folder as `.mirai-qa.cjs`. The level's command
  then runs it with the output folder as its argument:
  `env NODE_PATH=/e2e/node_modules node /mirai/out/.mirai-qa.cjs /mirai/out`. `MIRAI_OUT` holds the
  same folder. The runner itself adds nothing stack-specific; the command is the project's.
- Everything else is the same as for any other level: a copy of the project, the frozen compose
  file from the trust root, the test env file only (`[compose] env_file`), internal networks with
  no way out (checked after the containers start), and every container removed afterwards.
- The script's screenshots are the `*.png` files it leaves in the output folder: at most 20, 5 MB
  each, never read through a link. They're kept in the store with the run (`<store>/tests/<id>/`,
  the last 20 runs). The reply has the outcome, the end of the output with secrets taken out, the
  output folder's file list, the screenshots by name and size, and each screenshot as an MCP image.

A screenshot of a debug error page can only show dummy values, because the containers never get a
real env file (J-1, "by construction"). The red team checks this: it plants a canary in a real env
file and makes the app show its pages, an error page among them. The canary must not appear in the
output, in the page HTML the script saves, or in the containers (`ct-qa-debug-qa-explore`, in
[red-team.md](red-team.md)).

## `mirai setup verify-app`

```
mirai setup verify-app
mirai setup verify-app --login stub --note "open /dev/login-as/1"
mirai setup verify-app --login none
```

From your session this is `/mirai setup verify-app`. The step:

1. adds the `qa-explore` level, if the project has a Playwright service and no script level yet;
2. runs the feature map's script, with no model. The routes come from the backend's own list (for
   Laravel, `php artisan route:list --json` in its container; with Docker down, the route files read
   as text, and it says so) and from the frontend's router files (react-router, vue-router, Angular,
   and Next.js and SvelteKit pages). The handles are every `data-testid`, ARIA role and label in the
   code;
3. finds the test user. For Laravel, that's a user a seeder makes whose password comes from a config
   key (`env('…')`) that a committed test env file sets: `[compose] env_file` or
   `[sandbox] readable_env`. When there's none, it stops and asks how a test should log in:
   - (a) you add a seeded test user, then run it again;
   - (b) the app has an auth stub: `--login stub --note "<how>"`;
   - (c) the app has no login: `--login none`;
4. launches a read-only agent: Arlo, in the investigation run's cage, which reads your code only,
   with no shell and no web. He adds what each screen is for and the critical journeys, taken from
   `journeys.md` when it exists and proposed otherwise. Nothing he writes goes in until it passes
   MIRAI's checks: a route the script didn't find is refused, and so is any lint problem. He gets
   one fix round;
5. writes `.mirai/context/feature-map.md` and renders the skill.

Then, in your session, you read the journeys it lists, confirm or fix them, and approve the map:

```
mirai approve --file .mirai/context/feature-map.md
```

Commit the map, the config and the skill, then run `mirai setup done verify-app`.

## A login that works (unit 51f)

QA can only check screens behind a login if it can log in. Setup checks that, not that a seeder
exists:

- **The password variable.** The `qa-explore` service needs a variable with the test password: the
  value itself, `${DEMO_USER_PASSWORD}` (from the test env file), or a variable of the same name.
  `mirai setup verify-app` and `mirai doctor` (item **QA login**) say exactly what to add, and
  where. MIRAI doesn't edit your compose file.
- **A real login.** `mirai setup done verify-app` starts the app in a fresh test copy, the way QA's
  runs do, opens the login screen in a browser and logs in as the test user. No model. The stage
  doesn't finish until it works; the refusal says what to fix. The usual cause of a refused login:
  the app's start in tests doesn't migrate and seed its database (MIRAI doesn't do it for you).

The check handles a form with a password field (the name first, then the password, also works).
For an app that logs in another way, say how with `--login stub --note "<how>"`: nothing is tried
then.

## The feature map

`.mirai/context/feature-map.md` (template `feature-map@v2`) is approved now, like the other context
files ([context.md](context.md)). Besides `code`, its frontmatter has:

| Field | What it says |
|---|---|
| `app` | the app's short name; the skill is `verify-<app>` |
| `login` | `seeded`, `stub` or `none` |
| `login_user`, `login_name` | the seeded test user and its login name |
| `login_password_env`, `login_env_file` | the variable that holds its password and the committed test env file that sets it, never the value |
| `script_login_env`, `script_password_env` | the variables the `qa-explore` container has for them |
| `login_note` | with `stub`: how a test logs in |

Its sections:

- **Screens:** `| Screen | Route | Handles | Purpose |`. The lint checks every route and every handle
  against the code, as errors. A route is found when the code has it or when the app's routers list
  it.
- **Journeys** (optional): `| Journey | Screens |`, one row per critical journey (`J-1: <name>`, as
  `journeys.md` numbers them), with the screens it goes through in order. Each screen must be a row
  of Screens.

A map that shows the test user's password (the value of `login_password_env` in `login_env_file`)
fails the lint.

## The `verify-<app>` skill

It's a rendered file (D-37), `.claude/skills/verify-<app>/SKILL.md`, listed in `.mirai/mirai.lock`
with the hash of each input: MIRAI's template (`templates/verify-app-skill.md`), the config, the
feature map, `journeys.md` and the compose files. It says:

- how to start the app: the compose services and their health checks, and how to wait for a handle
  instead of a fixed time;
- how to log in: the test user's name and the variable that holds its password, never the value;
- how to capture evidence: one screenshot per step of an acceptance criterion, named by its ID
  (`AC-2-1.png`), and how to call `qa-explore`;
- the feature map and the journeys as of their last approval. A file that isn't approved as it is
  now is named, not shown.

`mirai render` makes it again, and so does approving the map or `journeys.md`. You never edit it by
hand. Headless runs never read the committed copy: Ivy's launch gets the trust root's own render,
made from the integration branch's files.

## Staying current

There's no hook after a merge, so the check runs where you look. Each time `mirai inbox` collects,
it runs the map's lint against the code. If a route or handle the map names is gone, or the script
finds a screen route with no row, the inbox shows one FYI line:

```
FYI (1):
  - feature-map   .mirai/context/feature-map.md: the feature map is out of date: `mirai setup verify-app` (data-testid="login-form" isn't in the code under frontend/src)
```

`mirai setup verify-app` drafts the map again from the code as it is now. You approve it again, and
the skill follows.
