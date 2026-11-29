---
unit: "49"
name: verify-app
status: approved (Jet, 2026-11-29: "approve 161"; interview with Jet 2026-11-29: Q-1 "A, and only if there is no test user, C", Q-2 "C", Q-3 "B", Q-4 "C"; restatement "yes"; J-1 "A" (by construction))
roadmap: design/07-implementation-roadmap.md, row 49 (and row 51's `qa-explore`, moved here); D-48 (E2E and QA in a container), D-37 (rendered files), D-42; units 14d (run_tests), 36 (journeys.md, feature-map.md), 39 (setup), 46 (the inbox), 18c (the container red team)
depends_on: ["14d", "36", "39", "46", "18c"]
---

# Unit 49: the `verify-<app>` generator, and `qa-explore`

## Why

Ivy (unit 50) checks each acceptance criterion on the running app. She needs to start the app in
its containers, log in, find her way around it, and capture evidence, all without a browser on your
machine and without reaching the internet. Nothing does that today: `run_tests` runs the configured
test levels only, takes no script, and returns text only. Roadmap row 49's test: the generated skill
starts the pilot in its containers, logs in and takes one screenshot through `run_tests(level:
"qa-explore")`.

**Outcome (Jet, 2026-11-29):** setup generates a project skill, `verify-<app>`, that lets Ivy start
the app, log in, find her way around it and capture evidence, through a new level `qa-explore`.

## Decisions (Jet, 2026-11-29, interview)

1. **The login** (Q-1): the project's seeded test user, its password a dummy value in the test env;
   the skill names the variable, never the value. Only when the app has no test user does setup ask
   you how to log in.
2. **The feature map** (Q-2, "C"): a script lists the routes and selectors; a read-only agent adds
   what each page is for and the critical journeys; a lint checks every route and selector exists;
   the setup interview shows you the journeys to confirm or fix.
3. **Staying current** (Q-3, "B"): the fixed part of the skill is re-rendered automatically; the map
   is regenerated on request; its lint runs where you look (the inbox), and drift shows under FYI
   with the refresh command.
4. **Proof** (Q-4, "C"): P1–P5 on the sample app, and you run it on the pilot.

## Question for Jet (from the clash check)

**J-1: Screenshots and env values (answered 2026-11-29: "A", by construction).** The 18c review asked that a QA screenshot of a debug error page
never show env values (`design/07`, rows 18c and 51). MIRAI redacts text output (secret shapes, the
known canaries), but it can't redact pixels: a screenshot of a Laravel debug page shows whatever the
app's environment holds.
- **A: by construction** (recommended): the containers `qa-explore` starts get only the test env
  file (`[compose] env_file`, dummy values, as every test level already does) and no other env
  file; the red team plants a canary in a real env file and checks it never reaches the containers,
  and checks the page HTML and text output the script captures (not the pixels). A screenshot can
  then only ever show dummy values.
- **B: A, plus debug pages off:** `qa-explore` also sets the app's debug flag off (for Laravel,
  `APP_DEBUG=false`), configured per project, so an error shows a plain page. Safer, but Ivy loses
  the error detail when a page breaks.
- **C: A, plus a text check of each screenshot** (OCR in the container) for the canaries. Heavier,
  and OCR misses things.

## Scope

**In**

1. **`qa-explore`, a level that takes a script** (`src/tests/run.js`, `src/mcp/tools/tests.js`,
   `src/config/config-schema.js`):
   - a configured level (`[[testing.levels]]`, the Playwright service, `run = "oneoff"`) with a new
     field `script = true`: it takes a `script` argument instead of running its `command`; setup
     adds it when the project has the Playwright service (D-48);
   - `run_tests(level, script)`: the script is content (AR3-3), a string up to 64 KB, only for a
     level with `script = true`; any other level refuses it;
   - run like the red team's script path (`redTeam: { script }`, run.js:229): written into the run's
     output folder, run by the Playwright container next to the app's containers on the internal
     network (no egress, checked after start as today), the frozen compose from the trust root, the
     test env only;
   - the script's screenshots (`out/*.png`, at most 20, 5 MB each) and output kept in the store
     (`<store>/tests/<id>/`, 20 runs kept, as today); the reply: the outcome, the output's end
     (redacted as today), the file list, and each screenshot as MCP image content;
   - D-48's note ("`script` comes with `qa-explore` (unit 51)") and roadmap row 51 updated: both
     arrive in 49.
2. **The skill `verify-<app>`** (a rendered file, D-37; `src/install/render.js`, a loop like the
   approved skills', `from` = the config, `feature-map.md`, `journeys.md`):
   - how to start the app (the compose services and their health), how to wait, how to log in (the
     test user's name and the env variable holding its password, never the value), how to capture
     evidence (one screenshot per AC step, named by AC id), and how to call `qa-explore`;
   - the feature map and the journeys, as of their last approval;
   - headless runs read the trust root's render, never the committed copy (D-37);
   - the Claude Code adapter renders it as a skill; Cursor and Codex come with their units (71, 73).
3. **The login** (Decision 1): setup's scan finds the test user from the seeders and the test env
   (for Laravel: a seeded user whose password comes from a config key the test env sets); found:
   the skill names it; not found: the setup interview asks (a seeded user to add, an auth stub, or
   no login) and records the answer.
4. **The feature map** (Decision 2; `.mirai/context/feature-map.md`, unit 36's format `| Screen |
   Route | Handles |`):
   - a script lists the routes (the framework's own list in its container, for Laravel `php artisan
     route:list --json`; the frontend router files) and every `data-testid` and ARIA role in the
     code;
   - a read-only agent (the research persona, the `investigation` template's read-only cage from
     42b, no web) adds each screen's purpose and the critical journeys, from `journeys.md` and the
     code;
   - the lint (`checkFeatureMap`, `src/lint/context.js:342`) checks every route and handle exists,
     as errors here (warnings today);
   - the setup interview shows the journeys; you confirm or fix them; `feature-map.md` is approved
     like the other context files (it isn't today: `context.js:29`).
5. **Setup** (`src/setup/`, `registry/skills/mirai-setup/`): a step `verify-app` after `context`
   (`design/03`: after context and storage, before enforcement); `mirai setup verify-app` runs it
   again (the refresh).
6. **Drift** (Decision 3): `collectInbox` (46) runs the map's lint when it collects; a route or
   handle the map names that's gone, or a route the script finds with no entry, is an FYI item
   "the feature map is out of date: `mirai setup verify-app`". (There's no post-merge hook; the
   inbox is where you look.)
7. **The checklist's `.env.test` line** (`src/setup/checklist.js:35` says it "stays out of git";
   the runner reads it from the integration branch, run.js:247, and the sample app commits it):
   fixed to "committed, with test-only dummy values, never real secrets".
8. **Docs**: `docs/verify-app.md` (new), `docs/setup.md`, `docs/test-adapters.md` (`script`
   levels), `docs/agents.md`.

**Out** (Jet's restatement)

- Ivy herself and her verdicts (50); E2E authoring and the QA proof (51); Playwright MCP.
- A map updated by every ticket. Real user accounts.

## What's logged (checked against design/13 §2 and 09 §4, 2026-11-29)

Nothing is asked of unit 49. For the record: each `qa-explore` run is a test run in the store
(`by: "agent"` with its launch, as every agent run is), with its screenshots' names and sizes; the
map's generation is a launch in the run log; your confirmation of the journeys is the context
approval (signed, as today).

## Tests

- **T1** `qa-explore`: `script` accepted only for a `script = true` level; size cap; the script
  written to `out/`, run in the container; screenshots kept and returned as image content; caps on
  count and size; a script that writes outside `out/` or reaches the network fails.
- **T2** the skill: rendered with its inputs' hashes; never the value of the password; re-rendered
  when the config or the map changes; headless runs use the trust root's render.
- **T3** the login: a seeded user found (Laravel seeder + test env); none found → the interview's
  question.
- **T4** the map: the script's routes and handles; the lint as errors; the agent's draft with an
  invented route refused.
- **T5** drift in the inbox: a renamed handle and a new route each give the FYI item.
- **T6** setup's `verify-app` step and its refresh; the checklist's line.
- **T7** the docs check (34b), the session list (21f: `mirai setup verify-app` from the session as
  setup's other steps).

## Probes (real)

- **P1** (sample app): setup generates the skill: the seeded Demo User found, the map drafted, the
  lint clean, you confirm the journeys.
- **P2** (sample app): `qa-explore` runs a script that logs in and takes a screenshot of `/tasks`;
  the screenshot is in the store and in the reply; no env value in the output or the page HTML.
- **P3** (sample app): rename a `data-testid`: the inbox shows the drift; `mirai setup verify-app`;
  clean again.
- **P4** (an app copy with its seeder removed): setup asks how to log in.
- **P5** the red team with new `qa-explore` cases: the script reaching the internet, reading env
  files, writing outside `out/`; `script` sent to another level; a page showing a debug error with
  a canary planted in a real env file (J-1): never in the output, the HTML or the containers.
- **P6** (you, in your Terminal, on the pilot): `mirai setup verify-app`, then one `qa-explore`
  screenshot after logging in; the result pasted into the test results. I never touch the pilot or
  your work GitLab.

## Done when

T1–T7 pass, the full suite through the build runner and CI; P1–P6 pass; the full red team GREEN;
the docs check green; Jet's "approve 49".

## Checked against the other units

- **14d / D-48** (run_tests): gains `script`, only for `script = true` levels; the network, the
  frozen compose and the store unchanged.
- **18c** (the container red team): new cases (P5); J-1.
- **36** (context files): `feature-map.md` becomes approved; its lint's errors.
- **39** (setup): a new step after `context`.
- **46** (the inbox): a new FYI kind (map drift); 46 must be merged first.
- **50 / 51** (Ivy, the QA skill): use the skill and `qa-explore`; row 51's `qa-explore` moves here.
- **71 / 73** (Cursor, Codex): render the skill for their tools.
