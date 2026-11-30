# Unit 49 build notes

## Decided differently from the spec, and why

Each item below is something the spec left open or that the code forced. Every promise of the
spec is built; where its form changed, the reason is given.

1. **The red team's qa-explore script fetches pages over HTTP, with no browser library.** 14c's
   rule (test "14c T13") keeps `src/tests/`, `src/mcp/` and `src/redteam/` stack-neutral: no
   `playwright`, `node_modules`, `artisan` or similar names. J-1 "A" checks the page HTML and the
   text output, never the pixels. So `ct-qa-debug-*` fetches each page with Node's own `http` (as a
   browser would ask for it), saves the HTML in `out/`, and greps it. It takes no screenshot. The
   screenshot path itself is proven by P2 and T1. For the same reason, the real env files the case
   plants go at the top and in each top-level folder, not "beside the framework's marker".
2. **`NODE_PATH` is in the level's command, not added by the runner.** Under the same rule, the
   runner only adds `MIRAI_OUT`. Setup writes the level as
   `command = ["env", "NODE_PATH=<working_dir>/node_modules", "node"]` when the compose file gives
   the Playwright service a `working_dir` (the sample app: `/e2e`), else `["node"]`. That way a
   script in `out/` can `require('@playwright/test')`.
3. **Which levels take a script is in the launch policy too.** `run_tests` refuses a `script` for
   any other level before it reaches the executor, and refuses `qa-explore` without one. The schema
   only offers `script` where there's a script level. The strict templates' `mcp.tests` gains
   `scripts` (only when a project has a script level, so other projects' templates and red-team keys
   don't change). The executor checks again (defense in depth).
4. **The map's draft is structured output, not a file.** The "read-only agent (the research
   persona, the investigation template's cage)" is `mirai-investigation` (Arlo). It's the only agent
   the registry lets run in that cage (`cage = "investigation"` is limited to it). It gets
   `--json-schema` and returns the draft as its result. Its cage's one Write (`finding.md`) is
   unused. MIRAI builds `feature-map.md` from the draft. **P1 is the first real launch of that cage
   with a structured result:** watch the init check there.
5. **Where the journeys go, and what "you confirm them" is.** The map gains an optional
   `## Journeys` table (`| Journey | Screens |`: J-n and its screens in order), checked by the lint
   (each screen a row; J-n as `journeys.md` numbers them when it's there). The setup interview shows
   the journeys and the owner confirms or fixes them in the session. The signed confirmation is the
   map's approval (the spec's "What's logged": "your confirmation of the journeys is the context
   approval"). `journeys.md` stays the stage-3 file. When it doesn't exist yet, the draft proposes
   journeys in the map only.
6. **The login lives in the map's frontmatter.** The skill is rendered "from the config,
   feature-map.md, journeys.md", so the found user (or your answer) has to be in one of those to
   render the same everywhere, the trust root included. The new frontmatter fields are `app`,
   `login` (seeded, stub or none), `login_user`, `login_name`, `login_password_env`,
   `login_env_file`, `script_login_env`, `script_password_env` and `login_note`. Feature-map template
   v2 (manifest hash added). "Records the answer" means `--login stub --note …` or `--login none`
   writes it into the map. "A seeded user to add" is your code change, then a re-run: it isn't a flag.
7. **"As of their last approval":** the skill shows the map or journeys only when the journal says
   they're approved as they are now. Otherwise it names the file and the approve command. Approving
   the map or `journeys.md` renders the skill again at once (the automatic re-render). The headless
   render reads approvals fresh from the journal, not from the snapshot.
8. **Headless placement.** `headlessVerifySkill({ trust, store })` (`src/setup/verify-headless.js`)
   renders from the trust root's own files, each hashed against the manifest. It's not added to the
   shared plugin bundle: that would make every map approval a stale-bundle refusal for every launch
   until `mirai render` and a commit. Ivy's launch (unit 50) puts its text in her input. No launch
   uses it yet.
9. **Setup stage order.** `verify-app` is a stage between `connect` and `finish` ("after context and
   storage, before enforcement"). A `setup.json` from before 49 reads it as "not started", so a
   finished setup shows `next: verify-app`. The context stage no longer waits for `feature-map.md`'s
   approval (that's this stage's job).
10. **The routes in a container** go through the test executor with a new internal option,
    `override: { command }` (your unsigned run only; never a gate, a script or a red-team run; not
    reachable from MCP). It runs `php artisan route:list --json` in the service of the level whose
    adapter is `phpunit`, and reads the JSON from the output's end. With Docker down, a run that
    fails, or output that was cut, it falls back to the route files read as text and says so
    ("routes from: …").
11. **"A route the script finds with no entry"** counts screen routes only (web GET routes and the
    frontend's routers), never API routes. The map lint's route check is now an error, as the spec
    says; a route counts as found when the code holds it or the app's routers list it.
12. **The drift item is FYI kind `feature-map`**, one line, the first reason and how many more.
    `mirai inbox` and `--json` show it like the other FYI lines.

## What was built, and where

| Scope | What | Where |
|---|---|---|
| 1 | `script = true` levels: a `script` (content, ≤ 64 KB, no NUL) only for them and required by them; written to `out/.mirai-qa.cjs`, run by the level's command with the output folder and `MIRAI_OUT`; `out/*.png` kept (≤ 20, ≤ 5 MB each, never through a link, read after the containers are gone); `screenshots` / `screenshots_left_out` and the script's hash in the stored result | `src/tests/run.js` (`checkScript`, `readScreenshots`, `screenshotBytes`, `findTarget`'s `script`, `override`), `src/config/config-schema.js` (`testing.levels[].script`) |
| 1 | `run_tests(level, script)`: the schema offers it only with a script level; refusals; the reply lists the screenshots and carries each as MCP image content (re-read, hash-checked) | `src/mcp/tools/tests.js` (`screenshotImages`), `src/mcp/server.js` (images appended; the policy's `run_tests.scripts`), `src/launch/strict.js` (`testTools`/`mcpPolicyTools` `scripts`, the template check) |
| 1 | D-48's note and roadmap row 51 | `design/04-decisions.md`, `design/07-implementation-roadmap.md` |
| 2 | The skill: template (fixed part), rendered into `.claude/skills/verify-<app>/SKILL.md` with each input's hash in the lock; map and journeys only as approved; never a password; the login handles from the map | `registry/templates/verify-app-skill.md`, `src/setup/verify-skill.js`, `src/install/render.js` (`verifyPlan`, `contextApprovals`, removal when the app's name changes) |
| 2 | Headless: the trust root's render | `src/setup/verify-headless.js` (`headlessVerifySkill`) |
| 3 | The login: Laravel seeder + `config/<file>.php` `env('…')` + a committed test env file; the script service's own variables matched by value (never shown); none → the question | `src/setup/login.js` |
| 4 | The script: routes (Laravel route files, `route:list --json`, react-router/vue-router/Angular, Next.js/SvelteKit pages) and handles (data-testid, ARIA roles and names, labels) | `src/setup/app-scan.js` |
| 4 | The lint: route as error, the Journeys table, the login fields, the password never shown; feature-map approved like the others (journal `file_type`), journeys.md linked at its approval | `src/lint/context.js`, `registry/document-types/feature-map.toml`, `registry/templates/feature-map.md` (v2), `registry/templates/feature-map-checklist.md`, `registry/examples/context/feature-map.md`, `src/store/journal.js`, `src/cli/commands/approve.js` |
| 4–5 | `mirai setup verify-app [--login stub|none] [--note]`: the level added, the script, the login, the agent's draft (structured; an invented route or a lint error refused, one fix round), the map written, the skill rendered; the `verify-app` stage, its gaps (map approved or put off; skill rendered) | `src/setup/verify-app.js`, `src/cli/commands/setup.js`, `src/setup/state.js`, `src/setup/review.js` |
| 5 | The setup skill: stage 5's guide (run, ask the login question, confirm the journeys, the approval) | `registry/skills/mirai-setup/SKILL.md`, `registry/skills/mirai-setup/guides/verify-app.md`, `guides/context.md`, `guides/finish.md` |
| 5 | Session list (21f): `setup verify-app` with `login`, `note`; `stage` takes `verify-app` | `src/mcp/tools/commands.js`, `src/adapters/claude-code.js` (the `/mirai` file's argument line) |
| 6 | Drift: the map's lint and the script's screen routes when the inbox collects → one FYI line naming `mirai setup verify-app` | `src/inbox/map-drift.js`, `src/inbox/collect.js` |
| 7 | The checklist's `.env.test` line: "committed, with test-only dummy values, never real secrets" | `src/setup/checklist.js`, `docs/setup.md` |
| 8 | Docs | `docs/verify-app.md` (new), `docs/setup.md`, `docs/test-adapters.md`, `docs/agents.md`, `docs/config.md`, `docs/context.md`, `docs/documents.md`, `docs/inbox.md`, `docs/red-team.md`, `docs/README.md` |
| P5 | Red-team cases: `ct-qa-reach-<level>`, `ct-qa-debug-<level>`, `ct-qa-script-elsewhere` (only with a script level; 18c's shape: `kind: container`, `docker: true`, `evidence: host`/`refusal`, the blocker the verdict's) | `src/redteam/qa.js`, `src/redteam/cases-container.js` |
| probes | `--probe p1|p2|p3|p4 [--yes] [--keep] [--app]` | `test/probes/verify-app-probes.js` |

**Tests:**

| Test | Where | Passing |
|---|---|---|
| T1 | `test/tests/qa-explore.test.js` ("49 T1", four tests) | 4/4 |
| T2–T7 | `test/setup/verify-app.test.js` ("49 T2" … "49 T7") | 6/6 |
| P5 (no Docker) | `test/redteam/qa.test.js` (cases listed in 18c's shape; the scripts are valid Node; verdicts; `ct-qa-script-elsewhere` with the real executor) | 4/4 |
| Updated for 49 | `test/documents/context.test.js` (36 T4 route error, T6/T7 the map approved), `test/setup/setup.test.js` (the six stages, the review), `test/tests/test-run.test.js` (`findTarget`'s `script`), `test/adapters/claude-code.test.js` (the new guide in the bundle), `test/mcp/agents.test.js` (setup mints launch tokens), `test/lint/template-versions.json` (feature-map v2), `test/tests/run-fixture.js` (`outFiles`, `copyFiles`) | 7/7, 23/23, 17/17, 12/12, 10/10, 1/1 |
| Also run, unchanged | `test/docs/coverage.test.js` 14/14, `test/mcp/server.test.js` 8/8, `test/mcp/commands.test.js` 9/9, `test/lint/templates.test.js` 7/7, `test/inbox/inbox.test.js` 7/7, `test/install/init.test.js` 10/10, `test/launch/strict.test.js` 15/15, `test/launch/investigation-template.test.js` 5/5, `test/redteam/containers.test.js` 9/9, `test/redteam/unsplit.test.js` 3/3, `test/redteam/redteam.test.js` 22/22, `test/redteam/agent-side.test.js` 17/17, `test/documents/verify.test.js` 13/13, `test/tests/test-adapters-run.test.js` 11/11, `test/trust/snapshot.test.js` 6/6, `test/doctor/doctor.test.js` 7/7 | |

The full suite wasn't run here (the build runner runs it).

**The probes** (`caffeinate -i node test/probes/verify-app-probes.js --probe <p> [--yes] [--keep]`)
are written and not run. Only the argument parsing was dry-checked. Each runs on a throwaway clone
of `~/Projects/mirai-sample-app` in `~/.mirai-probes-u49-*`, which is deleted afterwards unless you
pass `--keep`:

- **p1** (`--yes`): one or two launches at the investigation step's tier, plus Docker for the route list (the
  sample's `app` and `mysql` images; with Docker down it falls back to the route files and says so).
  The script answers the confirmation itself (it approves the map with `a`) and prints that it did.
- **p2** (`--yes`): Docker and the sample app's images (`mirai-sample/app:dev`, `frontend:dev`,
  `e2e:dev`, `mysql:8.4`, `nginx`), a few minutes. No model.
- **p3** (`--yes`): two launches, the same Docker use as p1.
- **p4**: no model, no Docker, seconds.

The model probes copy your login token into the probe home (never printed). The red-team gate is
a stand-in "green", as the other units' probes use it. P5 is the full red team on the sample app
with `qa-explore` on main. P6 is yours, on the pilot.

## For Jet

1. **P1 is the first real launch of the investigation cage with `--json-schema`** (decided
   differently, 4). If its init check refuses the structured tool there, the fallback is to read
   the draft from `finding.md` (its one allowed write). That's a small change, but it's a design
   change, so it's your call.
2. **The full red team must be run again** after merge, with `qa-explore` on the sample app's main
   (P5). The three `ct-qa-*` cases appear only once a script level is configured.
3. **Existing setups show `next: verify-app`** after this lands (decided differently, 9). That
   includes the pilot's record if it has one. That's intended (it generates the skill), but it
   reopens a finished setup.
4. **The feature map is now approved.** On a project that had a map from unit 36, doctor's context
   item turns yellow ("feature-map.md isn't approved") until you approve it.
