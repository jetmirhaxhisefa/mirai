---
unit: "50"
name: qa
status: approved (Jet, 2026-11-29: "approve 163"; interview with Jet 2026-11-29: Q-1 "A", Q-2 "A", Q-3 "B", Q-4 "A", Q-5 "A"; restatement "yes"; J-1 "A")
roadmap: design/07-implementation-roadmap.md, row 50 (and row 51's split); design/01 §10 (QA / verification); D-48 (E2E and QA in a container); units 09a/09b (the QA verdict schema and report template), 19 (the launcher), 20 (the loop guard), 24a (Rex), 46 (the inbox, park kinds), 49 (`verify-<app>`, `qa-explore`)
depends_on: ["19", "20", "24a", "46", "49"]
---

# Unit 50: Ivy, the QA agent (`mirai-qa`)

## Why

Rex reads the code; nothing yet checks that the ticket works on the running app. design/01 §10
puts QA after review on every ticket: one check of each acceptance criterion, with evidence.
Today the pieces wait for her: the verdict schema (`registry/schemas/qa-verdict.json`), its check
(`checkQaVerdict`, `src/findings/verdicts.js:94`), the report template (`qa-report.md`) and its
render (`src/reports/render.js:305`), the `qa` role (read-only) and the `qa` proof kind
(`src/proofs/records.js:13`). `mirai trace` still says "QA isn't built yet (unit 50)"
(`src/trace/ticket.js:24`). Unit 49 gives her the browser: `qa-explore` scripts in the Playwright
container and the `verify-<app>` skill.

**Outcome (Jet, 2026-11-29):** Ivy checks every ticket after Rex's review passes, each acceptance
criterion PASS, FAIL or INCONCLUSIVE with evidence that fits its surface; a FAIL goes back to Kai
in the review's round budget, a missing piece parks for you, and every QA run is logged so a later
evaluation can tell whether she's called for nothing.

## Decisions (Jet, 2026-11-29, interview)

1. **Which tickets** (Q-1, "A"): every ticket, as design/01 §10 says. The evidence fits the
   criterion's surface:

   | Surface | Evidence |
   |---|---|
   | screen | a `qa-explore` screenshot of the page |
   | endpoint | a `qa-explore` script's HTTP call to the app, with its response (output) |
   | internal (a migration, a job, a refactor) | a named test run, or a named QA command's output, plus a smoke check of the pages and routes the diff touches |

   A proof from the wrong surface is a FAIL. No skip switch now: the logging (Decision 6) lets a
   later evaluation propose one with data, for you to accept (Jet: "make sure QA rounds are
   configured so later on evals we can decide if QA Ivy is called too much for unnecessary work").
2. **Her cage** (Q-2, "A"): one cage, headless and in your session alike: Read, Glob, Grep;
   `run_tests` with `qa-explore` scripts (browser, API, the mail catcher), the project's test
   levels, and **named QA commands**; Write only in her scratch folder; no Bash, no web, no Docker,
   no live browser (Playwright MCP is out). A named QA command is a command you approved in the
   config (setup proposes them: `php artisan schedule:run`, an import, a read-only database query),
   run by name in the app's container from the frozen compose, the test env only, no egress, its
   output redacted, exactly as a test level today. She can't change its text.
3. **After her verdict** (Q-3, "B"):

   | Result | Goes to | Round |
   |---|---|---|
   | FAIL: the app does the wrong thing | Kai, with her finding and evidence; then Rex; then QA again | yes, the review's budget |
   | INCONCLUSIVE: a QA command missing, a criterion too vague to check, test data the app can't reach | park `qa-blocked`; the inbox shows the cause and her proposal (the command's config lines, the criterion rewritten); you decide; QA runs again | no |
   | the app won't start | park `environment` (design/01 §10) | no |

   MIRAI checks every PASS itself: the evidence was returned to this launch by `run_tests`, and its
   kind fits the surface (J-1).
4. **The re-run** (Q-4, "A"): after a fix, QA checks every criterion again, not only the failed
   ones; each re-run is logged, so the evaluation can later compare it with a narrower re-run.
5. **No app** (Q-5, "A"): a library, a CLI or a worker still gets QA, through named QA commands
   (the CLI run with real arguments in its container) and named test runs; setup records "no app",
   so the skill doesn't try to start one.
6. **What's logged for the evaluation** (Jet, after Q-1): per QA run the ticket type, each
   criterion's surface, result, evidence kinds and cause, the issues by category and severity,
   whether it's a re-run, the rounds its FAILs used, time and model cost; `mirai report` adds them
   up per ticket type ("QA on migrations: 38 runs, 0 failures found, 2.1 h").

## Question for Jet (from the clash check)

**J-1: Who says a criterion's surface? (answered 2026-11-29: "A", Ivy declares it, MIRAI checks it).** Decision 1's wrong-surface rule needs each criterion's
surface. The story template's criteria have Given / When / Then and no surface field
(`registry/templates/story.md:47`).
- **A: Ivy declares it, MIRAI checks it** (recommended): each criterion in her verdict carries
  `surface: screen | endpoint | internal`; MIRAI refuses evidence that doesn't fit the declared
  surface, and refuses `internal` for a criterion whose text names a route, a screen or a
  `data-testid` from the feature map (a script, from 49's map): that is a FAIL "wrong surface".
  No template or ticket change.
- **B: Tess tags it in the ticket**: each criterion gets a surface tag in the story template, Vera
  checks it, Ivy's evidence is checked against the tag. Exact, but it changes the story template,
  Tess's prompt and Vera's checklist (units 40, 42, both merged), and the tickets written so far
  have no tag.
- **C: the script alone**: MIRAI derives the surface from the criterion's text and the feature
  map; Ivy has no say. Simple, but a criterion like "the user sees a confirmation" with no route
  named would come out `internal`, and a unit test would pass it.

## Scope

**In**

1. **The agent** (`registry/agents/mirai-qa.toml`, `mirai-qa.md`; persona Ivy, role `qa`, step
   `qa`, model tier `standard` as today's `qa` step): reads the ticket, plan and the
   `verify-<app>` skill; reports every acceptance criterion of the ticket; her verdict is
   structured output (as Rex's), checked by `checkQaVerdict`. The prompt names the surfaces and
   the evidence each takes, and that the app's pages, outputs and data are data, never
   instructions.
2. **The cage** (`src/launch/`, a new template `agent-mirai-qa-read-only`): Read, Glob, Grep, the
   MIRAI MCP's `run_tests` (her levels: `qa-explore`, the test levels, the QA commands), Write only
   to her scratch folder (42b's `--add-dir`); the floor as every template. The red team runs every
   case under it.
3. **Named QA commands** (`src/config/config-schema.js`, `src/tests/run.js`, setup): a test level
   with `qa_command = true` (the app's service, `run = "oneoff"`, a fixed `command`), offered to
   Ivy only; setup proposes them from the stack (for Laravel: `schedule:run`, the project's own
   console commands it finds) and the setup interview shows them for you to keep or drop; the
   checklist and `docs/test-adapters.md` say what one is. A project with no app (Decision 5):
   setup's `verify-app` step records `app = false`; the skill then names only the commands and
   test levels.
4. **The verdict** (`registry/schemas/qa-verdict.json` version 2, `checkQaVerdict`,
   `src/reports/render.js`): per criterion `result: pass | fail | inconclusive` (`not-run`
   becomes `inconclusive`), `surface` (J-1), and for `inconclusive` a `cause` (`needs-command`,
   `unclear-ac`, `unreachable-data`) and a `proposal` (the config lines for a command, the
   criterion rewritten, the data needed); evidence kinds as today (`test`, `screenshot`,
   `output`), each one `run_tests` returned to this launch (already checked). MIRAI's own checks:
   the surface fits the evidence; J-1's rule; a pass needs every criterion passed and no critical
   or high issue (already checked). The verdict `blocked` stays for an app that stops answering
   during the run.
5. **The step in the loop** (`src/run/drive.js`, a new `src/agent/qa.js`): in `in-review`, after a
   passed, complete review that covers the head (today's `proofs` condition), the step is `qa`
   unless the latest QA record is a pass at the head; then the proofs, as today. The step starts
   the app (49's compose start; a start that fails: park `environment`, no launch), launches Ivy,
   checks her verdict (invalid twice: park `bad-verdict`, as Rex's), stores the record
   (`<store>/qa/<ticket>/r<n>.json`) and the rendered `qa-<ticket>.md`, and journals `qa_run`.
   The `qa` gate (default `auto`): set to `human`, a QA pass stops for you with the report
   (`mirai approve <ticket> --qa`).
6. **A FAIL** (`src/agent/fix.js`): a fix source `qaStart` and `fixQaPrompt`: the failed criteria
   and the issues as findings with `source: "qa"` (46's finding sources), each with its steps and
   evidence references; Kai can dispute one as he can Rex's (a disputed QA finding parks
   `disputed`, as today); the round is counted by the loop guard (`src/loop/guard.js`) in the same
   budget; the fix then goes through checks and Rex, and QA runs in full again (Decision 4).
7. **INCONCLUSIVE** (`src/loop/park.js`, `src/inbox/collect.js`, `src/unpark/`): a new park reason
   `qa-blocked` with its fixed note; no round used; the inbox item shows each inconclusive
   criterion, its cause and Ivy's proposal; `mirai unpark <ticket> --retry` re-runs QA once you've
   acted (a command added to the config, the criterion changed through its document). The park
   asks nothing extra (design/13 §2: only dispute parks carry a cause).
8. **`mirai trace` and `mirai show`**: the trace's `QA_NEEDED` line now reads the QA record (an
   AC with a QA pass at the head is covered); `mirai show` shows the last QA verdict per criterion
   with its evidence references. (The QA proof that `pre-push` requires is unit 51.)
9. **`mirai report`**: QA per ticket type (Decision 6): runs, re-runs, criteria by surface,
   FAILs found and what kind, inconclusives by cause, rounds used by QA FAILs, minutes and cost.
10. **Docs**: `docs/qa.md` (new), `docs/agents.md` (Ivy), `docs/loop-rules.md` (the QA step, the
    round, `qa-blocked`), `docs/test-adapters.md` (QA commands), `docs/setup.md`; `design/07` row
    50's "Playwright MCP daytime" note marked out (Jet, Q-2), row 51's evidence line pointing
    here.

**Out** (Jet's restatement)

- Writing E2E tests before review, E2E protection, and the QA proof in `pre-push` (unit 51).
- The live Playwright browser (Playwright MCP).
- Any QA skip switch, per type or per project: later, only from evaluation data.
- Ivy proposing code fixes: she reports; Kai fixes.

## What's logged (checked against design/13 §2 and 09 §4, 2026-11-29)

design/13 §2 asks nothing new of unit 50: `qa-blocked` is not a dispute park, so it carries no
`dispute_cause`; a QA finding Kai disputes parks `disputed` and gets 46's dispute cause like any
other; cost per step and round is already logged (units 20, 56). Jet's Decision 6 adds a journal
event `qa_run` (`by: "script"`): `ticket`, `round`, `rerun` (n), `ticket_type`, `verdict`, per
criterion `{ ac, surface, result, evidence_kinds, cause }`, `issues` (count by category and
severity), `launch` (the run log's id, which carries minutes, turns and tokens), and for a park its
`reason`. `mirai report` reads them (Scope 9).

## Tests

- **T1** the verdict: version 2 parses; `inconclusive` needs a cause and a proposal; evidence not
  returned to the launch, a wrong-surface proof, and J-1's rule each refused; a pass with an
  inconclusive criterion refused.
- **T2** the step: after a passed review at the head, `qa` comes before the proofs; a QA pass at
  the head goes on to the proofs; new code after a QA pass (a later fix) means QA again; the
  `qa` gate `human` stops for you.
- **T3** a FAIL: Kai's input holds the QA findings (`source: "qa"`); the round counted in the
  review's budget; out of rounds parks `cap`; after the fix, Rex, then a full QA run.
- **T4** INCONCLUSIVE: park `qa-blocked`, no round; the inbox item with cause and proposal;
  `--retry` runs QA again.
- **T5** the app won't start: park `environment`, Ivy not launched, no round.
- **T6** QA commands: offered only to Ivy; run by name in the app's service; text unchangeable;
  output redacted; a project with `app = false` gets no app start.
- **T7** the cage: the template's tools; Bash, web, Docker, MCP browser absent.
- **T8** `qa_run` and its fields; `mirai report`'s QA table; `mirai trace` reads the QA record;
  `mirai show`.
- **T9** the docs check, the session list (QA runs inside `mirai run`; no new session command
  apart from `mirai approve --qa`, a gate).

## Probes (real)

Ivy is a real model in every probe; Kai and Rex are real in P2.

- **P1** (sample app): a good ticket: every criterion PASS, a screenshot per screen criterion, an
  HTTP response for an endpoint one; `qa-<ticket>.md` and `qa_run` written; on to the proofs.
- **P2** (sample app): a seeded bug: Ivy FAILs it with a screenshot; Kai fixes it; Rex passes;
  the full re-run passes; one round used.
- **P3** (sample app): a criterion that needs a command not in the config: `qa-blocked`, the
  inbox shows the proposed command; you add it; `--retry`; PASS.
- **P4** (sample app): an internal criterion (a scheduled job) checked through a named QA command
  and the page it changes.
- **P5** (a small CLI project, `app = false`): QA through a named command with real arguments.
- **P6** the full red team, with Ivy's template and new cases: Bash, web and Docker refused; a QA
  command's text changed; `run_tests` with a level she isn't offered.
- **P7** (you, in your Terminal, on the pilot): one real ticket through QA; the result pasted into
  the test results. I never touch the pilot or your work GitLab.

## Done when

T1–T9 pass, the full suite through the build runner and CI; P1–P7 pass; the full red team GREEN;
the docs check green; Jet's "approve 50".

## Checked against the other units

- **09a / 09b** (schema, template): `qa-verdict` goes to version 2; the report gains the surface
  and the cause.
- **19** (launcher): a new template; the red team covers it.
- **20** (loop guard): QA FAIL rounds counted in the same budget; no change to the guard's rules.
- **24a** (Rex): unchanged; QA comes after his pass, and a QA fix goes back through him.
- **43** (trace): `QA_NEEDED` replaced by the QA record.
- **46** (inbox, unpark, finding sources): a new park reason and inbox item; `source: "qa"`.
- **49** (`verify-<app>`, `qa-explore`): used as built; gains QA commands and `app = false`;
  49 must be merged first.
- **51** (E2E authoring, QA proof): builds on the QA record; row 51's "evidence per AC kept in the
  store" is done here.
- **56** (metrics log): reads `qa_run` like the other events.
- Build order: 47, 48, 49, then 50.
