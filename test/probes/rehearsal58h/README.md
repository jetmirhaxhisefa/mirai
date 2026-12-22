# Unit 58h rehearsal: a Thudos-sized epic, real agents, from the session

Spec: `implementation/units/58h-unblock/spec.md`, "Done when" 2. On the sample app
(`jetmirhaxhisefa/mirai-sample-app`, its own branches only, main never touched), a high-risk ticket
in an epic whose documents are Thudos's size runs plan → build → every review lens → QA → landed in
the epic branch, started with `/mirai run SAMPLE-E58` from a Claude Code session. Then the epic's
second ticket is refused before any launch, and its reason, rule and Next show in the session's run
end and in `mirai report <run id>`.

The harness reuses R7's (`test/probes/rehearsal-r7/`: prep, term.py, session.mjs, token, ghlogin,
publish, commitpush, untoken) and 56d's answers and allowed list, as 56d's and 57's did. The probe
home is `~/.mirai-probes-u58h-XXXXXX` (R7's prep, `--kind u58h`).

## What is seeded (`docs.mjs`, synthetic content, never Thudos's text)

| What | Where | Count |
|---|---|---|
| The initiative's documents: brief, interview, PRD, research questions, research, design decisions, HLD, LLD, the epic, 11 research notes, 8 design notes, the ticket notes (≈500 KiB) | `docs/mirai/team-roles/` | 29 |
| The epic's tickets | `docs/mirai/team-roles/tickets/` | SAMPLE-581 (high risk: the owner reopens a done task, `PATCH /api/tasks/{task}/reopen`, others get 403), SAMPLE-582 (after it) |
| Accepted ADRs, all named by SAMPLE-581's `governed_by` | `docs/decisions/` | 14 |
| Context files: prep's business, journeys, agents-local, backend and frontend conventions; 4 more conventions files; setup's feature map | `.mirai/context/` | 10 |
| The project's root CONTRIBUTING.md and CONVENTIONS.md | repo root | 2 |

With these, MIRAI's own fitter gives every review lens but the blind hunter 35–36 input files
(the old count refused past 32: BKT-61's F242/F231). `seed.mjs` prints this preview from the probe's
integration commit before anything launches.

**The forced refusal is `ticket-changed`.** setup.mjs edits SAMPLE-582's file on the integration
branch after you approved it (one AC gets "in UTC"), so its plan step is refused before any launch,
with a why, its rule and a Next (drive.js's step refusal → `run_finished` `stop_why`/`stop_code`/
`stop_next`, 58h-4). Required inputs over the byte budget (`inputs-too-large`) can't be reached on a
real ticket: a ticket file is at most 1 MiB (documents above that aren't read) and the plan's budget
is 3.75 MiB, so the fitter's own refusal stays covered by `test/agent/fit.test.js`. The refusal
travels the same path either way.

## Pass conditions (`checks.mjs`)

1. **inputs**: 29 documents, 14 ADRs, 10 context files; every lens but the blind hunter over 32 files.
2. **started**: an agent request (command `run`, SAMPLE-E58) from the session's `/mirai run`.
3. **plan**: SAMPLE-581's plan waited for you (high risk) and was approved.
4. **lenses**: SAMPLE-581's review ran all 6 lenses, each returned (BKT-61: edge-cases was refused).
5. **noRefusedLaunch**: no `bad-inputs`, `inputs-over-budget` or `inputs-too-large` anywhere.
6. **qa**: SAMPLE-581's QA passed.
7. **landed**: SAMPLE-581 landed in `r58h-epic/SAMPLE-E58` (machine-signed `landed`).
8. **refusedRun**: a run ended refused at SAMPLE-582: `stop_code` ticket-changed, `stop_why`, `stop_next`.
9. **refusedSession**: the session's run end shows the why, the rule and the Next.
10. **refusedReport**: `mirai report <run id>` shows the why, "(the rule: ticket-changed)" and the Next;
    `/mirai report <run id>` in the session shows the why and the rule.

A failing check is a finding (`implementation/units/30-pilot/findings.md`) with a status and a target
unit; MIRAI is fixed, not the test.

## Usage

About **1–3% of a week**, 1–2 hours wall clock: one `setup verify-app` launch, SAMPLE-581's plan,
build (red and green), 6 lenses, the check and the follow-up, QA, perhaps a fix round and review
round 2 (about 15–25 launches; 57's R2 used 31 launches for about 1%), and about 10 Sonnet session
turns. Each launch reads about 150 KiB of documents, mostly cached. SAMPLE-582 costs nothing: it is
refused before its launch. Usage stops: the probe's `[usage] reserve = 25` (MIRAI's own), and
`run.mjs --max-share 8` (the loop stops when the home's launches have used 8% of the week).

## The order

Harness checkout: `/Users/jetmir.haxhisefa/Projects/mirai-58h-build` (branch `unit/58h-build`).
After step 2 there is exactly one 58h home, so the commands find it with `ls -d`. **Claude** steps
run in Claude's session; **Jet** steps in the Terminal app. Plug the Mac in (MIRAI stops a step under
20% battery).

### 0. Dry runs (Claude; no home, no token, no launch)

```
node /Users/jetmir.haxhisefa/Projects/mirai-58h-build/test/probes/rehearsal58h/prep.mjs --dry-run
```

```
node /Users/jetmir.haxhisefa/Projects/mirai-58h-build/test/probes/rehearsal58h/seed.mjs --dry-run
```

```
node /Users/jetmir.haxhisefa/Projects/mirai-58h-build/test/probes/rehearsal58h/setup.mjs --dry-run
```

```
node /Users/jetmir.haxhisefa/Projects/mirai-58h-build/test/probes/rehearsal58h/run.mjs --dry-run
```

```
node /Users/jetmir.haxhisefa/Projects/mirai-58h-build/test/probes/rehearsal58h/checks.mjs --dry-run
```

seed's dry run seeds a scratch clone of `~/Projects/mirai-sample-app`, approves both tickets with
`mirai approve` there, makes the forced edit and prints each lens's file count; it ends with
`ok: every lens but the blind hunter has more than 32 files`.

### 1. The home (Claude)

```
node /Users/jetmir.haxhisefa/Projects/mirai-58h-build/test/probes/rehearsal58h/prep.mjs
```

Its last line is the home's path, `/Users/jetmir.haxhisefa/.mirai-probes-u58h-XXXXXX`. Claude gives
Jet the step 2 commands with the path written out. (Default Claude Code: R7's 2.1.341; `--claude
<version>` for another installed one.)

### 2. The seed (Claude)

```
node /Users/jetmir.haxhisefa/Projects/mirai-58h-build/test/probes/rehearsal58h/seed.mjs $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-u58h-*)
```

One commit on `r58h/integration` (the old `docs/mirai` removed, the seed added; `--no-verify`
because the ADRs are written accepted, and MIRAI's pre-commit lets only MIRAI write an ADR's status),
then the input preview, saved to `results/inputs-preview.json`.

### 3. Token copy, gh login, branch push (Jet, Terminal app)

1. Copy your Claude token into the home (by code, never printed):

```
node /Users/jetmir.haxhisefa/Projects/mirai-58h-build/test/probes/rehearsal-r7/token.mjs /Users/jetmir.haxhisefa/.mirai-probes-u58h-XXXXXX
```

   You see `token copied: /Users/jetmir.haxhisefa/.mirai-probes-u58h-XXXXXX`.

2. Log gh in for the home (its own keychain; a browser page opens, you approve it):

```
node /Users/jetmir.haxhisefa/Projects/mirai-58h-build/test/probes/rehearsal-r7/ghlogin.mjs /Users/jetmir.haxhisefa/.mirai-probes-u58h-XXXXXX
```

   You see `Logged in to github.com account jetmirhaxhisefa`.

3. Push the integration branch (a new branch `r58h/integration` on the sample app; main untouched):

```
node /Users/jetmir.haxhisefa/Projects/mirai-58h-build/test/probes/rehearsal-r7/publish.mjs /Users/jetmir.haxhisefa/.mirai-probes-u58h-XXXXXX
```

   You see `pushed r58h/integration to git@github.com:jetmirhaxhisefa/mirai-sample-app.git at <sha>`.

### 4. Setup (Claude): one real launch

```
caffeinate -i node /Users/jetmir.haxhisefa/Projects/mirai-58h-build/test/probes/rehearsal58h/setup.mjs $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-u58h-*)
```

In order: `mirai setup verify-app` (the feature map, a real launch), its approval, commit and push;
`mirai approve SAMPLE-581 --file …` and `mirai approve SAMPLE-582 --file …`; the forced edit on
SAMPLE-582, committed and pushed; `mirai baseline`; `mirai session-server install`. Run it again to
continue after a failed step (done steps are skipped; `--redo <step>` repeats one).

### 5. The run (Claude, unattended)

```
caffeinate -i node /Users/jetmir.haxhisefa/Projects/mirai-58h-build/test/probes/rehearsal58h/run.mjs $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-u58h-*)
```

How it goes: the session gets the brief, then `/mirai run SAMPLE-E58` is typed. MIRAI's worker runs
the epic: SAMPLE-581's plan waits for you → the loop runs `mirai approve SAMPLE-581 --plan` in the
pty (as Jet) → the session asks for `/mirai run SAMPLE-E58` again, typed → build, 6 lenses, check,
QA (a QA gate, if one, is approved the same way) → landed in `r58h-epic/SAMPLE-E58` → SAMPLE-582
starts and is refused (ticket-changed). The session is asked how the run ended (its words and
MIRAI's tool answers are kept), then `/mirai report <run id>` is typed in the session and
`mirai report <run id>` runs in the pty. If the run ends after SAMPLE-581 landed without starting
SAMPLE-582, the loop types `/mirai run SAMPLE-582` once. A step not on the allowed list stops the
loop for Jet (`needs Jet: …`); after a fix, continue the same session:

```
caffeinate -i node /Users/jetmir.haxhisefa/Projects/mirai-58h-build/test/probes/rehearsal58h/run.mjs $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-u58h-*) --continue "<what to tell the session>"
```

### 6. Checks (Claude)

```
node /Users/jetmir.haxhisefa/Projects/mirai-58h-build/test/probes/rehearsal58h/checks.mjs $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-u58h-*)
```

10 lines, `58h rehearsal: pass (10/10)`, and the usage line; saved to `results/checks.json`. The
results go into `implementation/units/58h-unblock/test-results.md`.

### 7. Finish (Claude)

```
node /Users/jetmir.haxhisefa/Projects/mirai-58h-build/test/probes/rehearsal58h/finish.mjs $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-u58h-*) --dry-run
```

```
node /Users/jetmir.haxhisefa/Projects/mirai-58h-build/test/probes/rehearsal58h/finish.mjs $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-u58h-*)
```

R7's untoken.mjs (the token copy deleted, gh logged out), the results copied to
`~/.mirai-probe-results/u58h/<stamp>/`, then the home deleted on pass (kept and named on a fail).

## After the rehearsal

On GitHub, `r58h/integration`, `r58h-epic/SAMPLE-E58` and the epic's pull request stay. They are
sample-app branches; Jet's standing OK covers merging or closing sample-app pull requests. Nothing
on Thudos is touched at any step.
