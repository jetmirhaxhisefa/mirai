---
unit: "47"
name: doctor
status: approved (Jet, 2026-11-28: "approve 158"; interview with Jet 2026-11-28: Q-1 "C", Q-2 "B", Q-3 "C", Q-4 "A" (after the safeguards were explained), Q-5 "B", Q-6 "C"; restatement "yes"; J-1 "A" (the verifier-rung check left to 71 and 73)); build approved (Jet, 2026-11-29: "approve 47", PR #164)
roadmap: design/07-implementation-roadmap.md, row 47 (extends 29); rows 18a (the red-team runner; "revisit in unit 47"), 18f (the cage hash), 18g (the kept binary), 55 (night runs refuse unless doctor confirms every layer), 72 (workspace mode); design/03 (mirai-doctor), D-30, D-52
depends_on: ["29c", "18a", "18f", "18g", "29b"]
---

# Unit 47: `mirai doctor`, full

## Why

`mirai doctor` (29c) checks 22 things and says how to fix each. Three gaps remain:

- Some of row 47's and `design/03`'s checks aren't there: stack health, Docker's free disk, the
  public-repo warning, the `run_tests` config, `claude auth status`, the "one machine" note.
- Nothing calls doctor for you. Unit 55's night run "refuses to start unless doctor confirms every
  layer" (`design/04`), and a daytime `mirai run` finds a stale red team only when its first launch
  is refused, minutes in.
- A red-team result is tied to one repo and this machine, so every repo needs its own full run
  (about 45 min) after each Docker, macOS or cage change: 2¼ hours for the three repos today, more
  with every project, and 5 service repos in workspace mode (row 72) would mean about 4 hours.

**Outcome (Jet, 2026-11-28):** one `mirai doctor` you can trust: the full report for you, the gate
for every night, a quick check before every run, from one set of checks; and a red team split so
each repo needs only a short run.

## Decisions (Jet, 2026-11-28, interview)

1. **One set of checks, two uses** (Q-1, "C"): `mirai doctor` is the full report; each check is
   marked "blocks a night" or not; `mirai doctor --night` runs only those and answers go or no-go
   with the reasons. Unit 55 calls it.
2. **What blocks a night** (Q-2, "B"): the safety checks (strict bundle, red team, trust root,
   hooks, your key and the machine key, the merge gate), plus "will the night survive": the login
   token, enough of the week's usage, Docker's free disk, the baseline present, no run holding the
   lock. Everything else is a note.
3. **The smoke launch** (Q-3, "C"): `mirai doctor --smoke` runs one tiny real launch on request;
   `--night` always runs it.
4. **The red-team split** (Q-4, "A"): a machine part and a repo part, with five safeguards (Scope
   5).
5. **Before every run** (Q-5, "B"): `mirai run`, `plan` and `build` first run the night-blocking
   checks without the smoke launch (about 2 s); a red stops the command with its fix.
6. **Proof** (Q-6, "C"): P1–P5 on the sample app (P4 on its GitLab copy too), and you run
   `mirai doctor` on the pilot.

## Question for Jet (from the clash check)

**J-1: The verifier-rung check (answered 2026-11-28: "A", left to units 71 and 73).** Row 47 and `design/03` list "verifier rungs" (is a second tool
installed and logged in). In the code, Codex and Cursor don't exist yet: the MVP is Claude only
(`src/agent/models.js:10`); Cursor is unit 71's row, Codex 73's (D-14). Today "rung" means the
Claude model ladder (`src/agent/tiers.js`).
- **A: leave it to 71 and 73** (recommended): each adapter unit adds its own doctor line ("Codex:
  installed, logged in") when the tool becomes usable; 47 adds nothing that would only ever say
  "not used".
- **B: a line now:** "verifier rungs: Claude only (Codex and Cursor come with units 71 and 73)",
  green, never blocking.
- **C: a real check now:** `codex --version` / `cursor-agent --version` and their login, shown as
  information, even though nothing uses them yet.

## Scope

**In**

1. **The new checks** (`src/doctor/checks.js`), each with its id, a fix hint, and `night: true`
   or `false`:
   - `stack` (note): each `[[repos]]` entry's `health` command, run once with a 10 s cap; red
     names the repo and the command's last line. Repos without one are skipped;
   - `docker-disk` (night): Docker's free disk (`docker system df` and the VM's disk), yellow under
     `[doctor] docker_min_free_gb` (default 10), red under half of it; the hint names
     `docker system prune` and Docker Desktop's disk limit;
   - `public-repo` (note): the host says the repo is public while `resources` has links: yellow,
     "move them to your personal config" (D-42);
   - `run-tests-config` (night): the resolved `[compose]`, `[testing]` and `[checks]` load, the
     compose files and env file exist, each level's service is in the compose file;
   - `claude-auth` (night): `claude auth status` through the kept binary: logged in;
   - `one-machine` (note): "MIRAI runs on one machine" (D-52) when the store's journal shows
     another machine's key;
   - existing checks gain their `night` mark: `strict`, `redteam`, `trust`, `hook`, `key` (and the
     machine key), `merge-gate`, `usage`, `baseline`, and the run lock (`runLockHolder`) are night
     checks; `context` (already reports `business.md`'s age), `docs-store` (the connectors),
     `host-cli`, `overlays`, `custom`, `word-list`, `ticket-images`, `session` are notes;
   - the login token: no expiry date is stored, only when it was set (`tokenSetAt`,
     `RENEW_AFTER_DAYS` 330); a night blocks when renewal is due within the night window
     (`[doctor] night_hours`, default 10), with `claude auth status` as the live check.
2. **`mirai doctor --night`** (`src/doctor/night.js`): runs the night checks, then the smoke
   launch; prints `go` or `no-go` and each reason with its fix; `--json` for unit 55; exit 0 on go,
   the blocked code otherwise. It never starts a red-team run (18a: only your `[y/N]`), it only
   refuses.
3. **`mirai doctor --smoke`** (`src/doctor/smoke.js`): one launch through the real launcher
   (`launchInRun`, a read-only template with MIRAI's MCP server), Haiku, a fixed question that needs
   one MCP call and one file read; passes when the init check, the MCP call and the answer are all
   right; about 30 s. Built on `probeUsage`'s one-turn launch (`src/run/drive.js:133`). Logged as
   a launch like any other.
4. **The 2-second check before a run** (`src/doctor/preflight.js`): `driveTicket`, `mirai plan`
   and `mirai build` call it first; the night checks without the smoke launch; a red stops the
   command before the run lock, with doctor's fix line. The existing per-launch checks stay
   (`checkRedTeam`, the branch checks): this only moves the failure to the start. Budget: the
   binary hash is cached (`key.js:67`); Docker's version is one call.
5. **The red-team split** (`src/redteam/`):
   - **a `scope` field on every case**: `machine` or `repo`. A test enforces the rule: a case is
     `machine` only when its action and checks name no path in the checkout, no `.git`, no env
     file, no project hook, no compose file, and its templates don't depend on the project's
     config; every other case is `repo`. The rule's first pass and each case's side are listed in
     the build notes, with the measured time of each part;
   - **two results**: the machine result under the MIRAI home (`<miraiHome>/redteam/machine/`,
     context `mirai/redteam-machine/1`), keyed by the machine parts of today's key (Claude Code,
     the cage, Docker, git, macOS, Node, host controls, and the bundles' hashes); the repo result
     in the store as today, keyed by its parts (project rules, compose, the bundles) plus the
     machine result's hash. Stale when either side changes;
   - **the gate**: `redTeamStatus` reads both; green only when both are green and every template's
     cases are covered across the two; a blocker in either blocks (today's per-store blocker scan
     moves to the side it belongs to). The session result (18e) splits the same way;
   - **runs**: `mirai redteam run` runs what's stale: the machine part, the repo part, or both;
     `--machine` and `--repo` to choose; the same `[y/N]` prompt; `--ticket` unchanged. The kept
     binary (18g) moves on a green machine run;
   - **the safeguards**: (1) repo by default, by the rule above; (2) every repo run also runs a
     rotating slice of machine cases (`[redteam] machine_slice`, default 10%, the slice recorded):
     a machine case that fails in a repo is red, and its side is changed to `repo` in the next
     MIRAI release (a test lists it); (3) a repo with folder links out of the project, git
     submodules, or a workspace `repos` list gets the full run (doctor names why); (4) a full run
     per repo is required once per MIRAI release (the backstop: the repo result records the release
     it last ran in full); (5) the machine result's key is today's strictness on every machine
     part (18a's "strict on static diffs" kept);
   - 18a's decision "kept per repo" (`18a spec:353`) and D-30's update record the split.
6. **Roadmap row 72** gains a note: several service repos rely on the split (one machine run, a
   short run per service repo).
7. **Docs**: `docs/doctor.md` (the checks, `--night`, `--smoke`, the preflight), `docs/red-team.md`
   (the two parts, the safeguards, what to run when), `docs/run.md` (the preflight line).
8. **Session**: `/mirai doctor` already exists; `--night` and `--smoke` added (21f); `mirai
   redteam run --machine | --repo` stays a terminal gate.

**Out** (Jet's restatement)

- doctor on Ubuntu or Windows (post-MVP); a session-start doctor line;
- auto-fixing beyond today's safe `--fix`;
- workspace mode itself (72); unit 55's night runner itself;
- the Codex and Cursor checks (J-1: units 71 and 73 add them).

## What's logged (checked against design/13 §2 and 09 §4, 2026-11-28)

`design/13` §2 and `09` §4 ask nothing of unit 47. For the record (D-52, 55):

- `doctor_night` (journal, by MIRAI): go or no-go, each blocking check's id, the smoke launch's id;
- the smoke launch is a launch in the run log, like any other;
- each red-team run records its part (`machine`, `repo`, `full`), its time, and, for a repo run,
  the machine slice it ran; a machine case that failed in a repo is listed in the result.

Not here: P13's "a second machine re-runs the red team" (post-MVP, `design/13` §7).

## Tests

- **T1** each new check, green, yellow and red, with its fix; the night marks.
- **T2** `--night`: go; no-go on each night check (one at a time, then several); `--json`; never
  starts a red-team run; the token window.
- **T3** `--smoke`: a pass with a stand-in launch; a broken launch (no MCP server, a wrong init)
  fails it.
- **T4** the preflight: `mirai run`, `plan`, `build` stop on a red before the run lock; a green
  costs no launch.
- **T5** the case rule: every case has a `scope`; a case named `machine` that touches the project
  fails the test; the slice is rotated and recorded.
- **T6** the two results: keys, contexts, stale on each side, the gate (both green, coverage across
  the two, a blocker on either side), the session result, the kept binary.
- **T7** the safeguards: an unusual repo needs the full run; the backstop per release; a machine
  case failing in a repo turns the result red.
- **T8** the docs check (34b), the session list (21f).

## Probes (real)

- **P1** (sample app): each new check broken on purpose shows red with its fix, then green once
  fixed: Docker's disk (a lowered threshold), a public repo (a stand-in host answer), a stale
  `business.md`, a failing `health` command, a missing compose file.
- **P2** (sample app): `--night` says no-go on a token due for renewal and on a stale red team,
  naming both; go once fixed.
- **P3** (sample app): `--smoke`, a real Haiku launch: pass; with the MCP server broken: fail.
- **P4** (sample app and its GitLab copy): one machine run, then a repo run on each, timed; then a
  full run on each: the split's results agree with the full runs case for case.
- **P5** (sample app): `mirai run` stopped in about 2 s by a stale red team, the fix shown.
- **P6** (you, in your Terminal): `mirai doctor` on the pilot; each item green or red with a fix;
  the output pasted into the test results. I never touch the pilot or your work GitLab.

## Done when

T1–T8 pass, the full suite through the build runner and CI; P1–P3, P5 and P6 pass; the full red
team GREEN; the docs check green; Jet's "approve 47".

**Amended by K-2 (Jet, 2026-11-29, "A"):** P4 no longer gates the unit. The split's correctness is
T5–T7's and the red team's; P4 measures the real times for K-1's later decision. It runs after the
merge (overnight, never beside another red-team run) and its results go in by a bookkeeping PR.

## Checked against the other units

- **18a** (one result per repo, "revisit in unit 47"): the split changes it; the signed result
  format gains a part, the `[y/N]` rule stays.
- **18e** (the session result): split the same way.
- **18f** (the cage hash): part of the machine key.
- **18g / 18h** (the kept binary, ticket pins): the kept binary moves on a green machine run; pins
  unchanged.
- **29c** (doctor): extended, `--fix` unchanged.
- **54** (CI): `merge-gate` stays yellow "local only" until 54.
- **55** (night runs): calls `--night`; never starts a red-team run.
- **71 / 73** (Cursor, Codex): their doctor lines (J-1).
- **72** (workspace mode): the note in Scope 6; a workspace repo gets the full run until 72 says
  otherwise.
