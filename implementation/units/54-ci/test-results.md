# Unit 54: test results

Branch `unit/54-build` (worktree `/Users/jetmir.haxhisefa/Projects/mirai-54-build`), from main
59f03de. Built 2026-12-11/12 from the approved spec (Q-1 B, Q-2 C, Q-3 B, Q-4 C, Q-5 A; dev-review
rows 54-47..54-59; check-2 rows 54-60..54-68; 55's clash edits C1/C5; 56's clash C8), with the
folded findings F125, F134 (a), F135, F137, F140.

## Requirements

| Row | What | Where it's tested | Result |
|---|---|---|---|
| 54-1 | `verifyMr`, pure, git objects only, trust from the base | `test/ci/verify.test.js` | pass |
| 54-2 | `mirai ci verify` (flags, `--json`, `--annotate`, `--summary`, exit 2 on a framework mismatch) | `test/cli/ci-verify.test.js`, `test/ci/workflow.test.js` | pass |
| 54-3 | `review-mr` and `merge` run the same function before every merge | `test/review/review-mr.test.js`, `test/review/epic-merge.test.js`; R2 | pass |
| 54-4 | the secret scan over the MR's range | `test/ci/verify.test.js` | pass |
| 54-5 | limits (10 000 commits, 64 MB) → `too-large`; under 2 min | `test/ci/verify.test.js`; R1: every job 7–10 s | pass |
| 54-6, 54-46 | no time rule (grep test over `src/ci/` and the rendered files) | `test/ci/verify.test.js` | pass |
| 54-7 | a person's plain PR: only the scan and MIRAI's files | `test/ci/verify.test.js`; R1 (f) | pass |
| 54-8 | a ticket MR (direct or into an epic branch) | `test/ci/verify.test.js`; R1 (a)–(d) | pass |
| 54-9 | handed-over: MIRAI's up to the handover, yours after it | `test/ci/verify.test.js` (handed-over cases); R3 | pass |
| 54-10, 54-11 | the epic MR, the chain without a store | `test/ci/epic.test.js`; R1 (g), R3 | pass |
| 54-12 | MIRAI's own files only by an update, key or CI MR | `test/ci/verify.test.js`; R1 (e) | pass |
| 54-13 | the update MR and its record | `test/ci/verify.test.js` | pass (record written by `init --refresh`; no MR opened, see deviations) |
| 54-14 | a docs MR | `test/ci/verify.test.js` | pass (kind by branch name, see deviations) |
| 54-15..54-17, 54-47 | the launcher (`pull_request_target`, pinned actions, checks itself, no fork code, reads a private repo) | `test/ci/workflow.test.js`; R1 | pass |
| 54-18 | where the check shows (P1) | `test/ship/host.test.js`; P1, R1 | pass |
| 54-19 | `mirai ci setup` (your commit, its branch and MR; refresh re-renders) | `test/cli/ci-setup.test.js`; R1, R5 | pass |
| 54-20, 54-48, 54-58 | the GitLab job (pinned image with git, `GIT_STRATEGY: none`, the include in an existing file) | `test/ci/gitlab.test.js`, `test/cli/ci-setup.test.js` | pass |
| 54-21 | no secrets meet MR code; doctor reads variables (names only) | `test/ship/gitlab.test.js`, `test/doctor/checks.test.js` | pass |
| 54-22 | skipped pipelines (P3 on gitlab.com) | — | **not run**: gitlab.com asks for identity verification to run any CI job; Jet skipped it (R5) |
| 54-23 | skipped/manual pipeline = `none` for the merge | `test/ship/gitlab.test.js`, `test/ship/host.test.js` | pass (R5's live case blocked) |
| 54-24..54-26, 54-49, 54-59 | merge-gate states, doctor on GitHub and GitLab | `test/doctor/checks.test.js`, `test/doctor/doctor.test.js`; R4 | pass |
| 54-27, 54-51, 54-57 | the packet's mirai-verify line, host error isn't red, disagreement lines | `test/ci/gate.test.js`, `test/review/review-mr.test.js` | pass |
| 54-28 | the land waits for mirai-verify; a red refuses | `test/run/land.test.js` | pass (the `queue.test.js` driveQueue case not written, see deviations) |
| 54-29, 54-55 | key MR, onboarding in one commit | `test/sign/publish.test.js`, `test/ci/verify.test.js`; R3 | pass |
| 54-30 | any listed, non-revoked key counts | `test/sign/team.test.js`; R3 | pass |
| 54-31 | revoke by key MR, `--reason retired\|lost` | `test/sign/publish.test.js`, `test/sign/team.test.js`, `test/ci/verify.test.js`; R1 (d), R3 | pass |
| 54-32 | machine keys per laptop | `test/sign/publish.test.js`; R3 (two machine keys in one epic) | pass |
| 54-33 | doctor lists keys by label | `test/doctor/checks.test.js` | pass |
| 54-34 | roles not in 54 | nothing to build | n/a |
| 54-35, 54-36, 54-67 | the test job (`[ci] tests`, the integration branch's commands, epic MRs) | `test/ci/tests-job.test.js`, `test/ci/workflow.test.js`, `test/ci/gitlab.test.js` | pass |
| 54-37 | a test job that pushes is refused (P2/P4) | — | **not run**: the test job wasn't rehearsed on a host, and R5 (GitLab) didn't run |
| 54-38 | costs in doctor | `test/doctor/checks.test.js`; R4 ("about 1 runner minute per MR push") | pass |
| 54-39 | old proof on a changed head; epic branch editing the workflow | 54-8/54-12 tests; R1 (b), (e) | pass |
| 54-40 | F125 | `test/trace/ticket-trace.test.js` | pass |
| 54-41 | F134 (a) the short run's estimate | `test/redteam/short.test.js` | pass |
| 54-41 | F134 (b) one Compose start per template | — | **not built**: needs a spec decision (see below) |
| 54-42 | F135 | `test/tests/test-run.test.js`; the full suite 3 times | pass |
| 54-43 | the entropy rule | `test/ci/verify.test.js` | pass |
| 54-44 | bypass counting (`ci_bypass`) | `test/review/review-mr.test.js` | pass |
| 54-45 | diff coverage, blocking only where set | `test/ci/verify.test.js` | pass |
| 54-50 | a `lost` key in an open epic: `mirai epic reattest` | `test/ci/epic.test.js`, `test/ci/reattest.test.js` | pass |
| 54-52 | MRs into an epic branch that aren't MIRAI's | `test/ci/epic.test.js`, `test/ci/verify.test.js` | pass |
| 54-53 | the host's merge method: doctor, `review-mr` before the key, the land before any merge call | `test/doctor/checks.test.js`, `test/review/review-mr.test.js`, `test/run/land.test.js` (54-53), `test/ship/*.test.js` | pass |
| 54-54 | `review-mr --key/--update/--ci` | `test/review/own-mr.test.js`, `test/cli/ci-setup.test.js`; R1 setup, R3 | pass |
| 54-56 | dependency bots | `test/ci/verify.test.js`, `test/cli/ci-setup.test.js` | pass (notes only, see deviations) |
| 54-60 | ranges for MRs into an epic branch | `test/ci/verify.test.js` | pass |
| 54-61 | the accept record (53's) read from the branch | 53's `test/run/chain.test.js` with `events: []` | pass |
| 54-62 | the rebase keeps the record's `ts` | `test/ci/epic.test.js`, `test/run/rebase.test.js` | pass |
| 54-63 | a green check doesn't skip the epic tip check | `test/review/epic-merge.test.js`, `test/ship/host.test.js` | pass |
| 54-64 | every machine-key hint names `mirai key publish` | `test/sign/key-hints.test.js` | pass |
| 54-65 | F137 | `test/store/home.test.js` | pass |
| 54-66 | F140 | `test/store/git.test.js`, `test/run/run.test.js` | pass |
| 54-68 | references to 53's code | read | n/a |
| C1–C19 | the spec's corrections | in the rows above | pass |

## Unit tests and the full suite

New test files: `test/sign/team.test.js` (8), `test/cli/ci-verify.test.js` (4),
`test/ci/workflow.test.js` (6), `test/ci/gitlab.test.js` (5), `test/ci/tests-job.test.js` (4),
`test/cli/ci-setup.test.js` (8), `test/sign/publish.test.js` (2), `test/ci/gate.test.js` (2),
`test/review/own-mr.test.js` (2), `test/ci/reattest.test.js` (2), plus the hosts and doctor files
and `test/store/git.test.js`, `test/store/home.test.js`, `test/trace/ticket-trace.test.js`.

`caffeinate -i npm test` on macOS (arm64), nothing stopped:
- run 1 at ff6ed5c: 1518 tests, 1509 pass, 9 fail (all fixed, see bugs 3);
- run 2 at 9fd2a3a: **1520 tests, 1520 pass** (55 min); PR CI green (ubuntu node 22 and 24).
The three runs in a row (F135), on the final code (4598fcc; only docs changed after), one after
another under `caffeinate -i npm test`, after the red team: **1522/1522, 1522/1522, 1522/1522**, no
failure and no retry (55 min 53 s, 53 min 19 s, 52 min 34 s). PR CI green on ubuntu Node 22 and 24.

## Rehearsal on the sample app

No agent launched. Tickets are stand-in builds with MIRAI's real records, proofs and signatures
(`test/probes/rehearsal54/lib.mjs`); MIRAI's own functions do the setup, the key MRs, the gate
and the merges. Probe homes `~/.mirai-probes-u54-wNBfZt` (Jet's, GitHub),
`~/.mirai-probes-u54b-mA0hRr` (Anna's), `~/.mirai-probes-u54g-FQexoI` (GitLab): deleted once the
results were recorded. The red team's home `~/.mirai-probes-u54-BQBeCm` is kept for its logs, its
token copy deleted (`untoken.mjs`).

| Step | What happened | Result |
|---|---|---|
| P1 | (before the build) on `jetmirhaxhisefa/mirai-sample-app`: a PR editing the workflow to `exit 1` ran `main`'s copy; the check run sat on the PR head; `contents: read` enough; a PR's own workflow can post a same-named status, so a required check can't tell them apart (G11/G28 answered "no"; design/05) | pass |
| R1 setup | `ci setup` on `mirai-probe/54-int`: the push was **refused** (gh login without the `workflow` scope, F141); the refusal now names `gh auth refresh -h github.com -s workflow`. The harness pushed MIRAI's own commit over SSH and opened PR #28; `review-mr --ci 28`'s checks (host "not set up", here green) → merged with a merge commit. The launcher put on `main` (GitHub runs `pull_request_target` from the default branch) | pass (after F141) |
| R1 (a) | a proven ticket PR #29 → host green, here green (ticket), 8 s | pass |
| R1 (b) | a commit after the proofs, PR #30 → red `stale` both sides, 10 s | pass |
| R1 (c) | one character of the gate proof's signature changed, PR #31 → red `bad-record`, 8 s | pass |
| R1 (d) | proofs by laptop M2's machine key, revoked `lost`, PR #32 → red `lost-key`, 9 s | pass |
| R1 (e) | PR #33 edits the launcher's `ci verify` line to `exit 0` → red `mirai-files`, 8 s; the run's log shows `ci verify` ran (`main`'s launcher, event `pull_request_target`), not the PR's `exit 0` | pass |
| R1 (f) | a colleague's README PR #34 (plain push, no trailer) → green (human), 9 s | pass |
| R1 (g) | epic `SAMPLE-550` made by `ensureEpicBranch` (signed record, pushed), two tickets landed by pinned merge commits (PRs #35, #36); epic PR #37 → green (epic), 10 s; a hand commit by "Anna" pushed on the epic branch → red `foreign`, 10 s | pass |
| R2 | the gate `review-mr`/`merge` run (`ciGate`): on (b) "mirai-verify: on the host red: stale …; here red" → refused; on (a) both green → merged pinned to the head (7bb925e) | pass (by function, not the pty: see deviations) |
| R3 | Anna's home: `mirai init --join`, `mirai key new`, `mirai key new --machine`, `mirai key publish` → key MR #38, host green (9 s); Jet's `review-mr --key 38`: "adds key anna (k-3c26…), fingerprint SHA256:PCZ4…", "adds machine key anna-machine …" → merged. A handover signed by Anna (PR #39) → green (handed-over) both sides; one by an unlisted key C (PR #40) → red `bad-record` "key … is not on the integration branch". Jet's `mirai key revoke <anna> --reason retired` → key MR #41, `review-mr --key 41` ("revokes key … (retired)", it first refused `ci-pending` while the job ran, as designed) → merged; a handover Anna signs afterwards (PR #45) → red `bad-record` "revoked before this was signed". Epic `SAMPLE-570`: one land signed by Jet's machine key, one by Anna's → epic PR #44 green | pass |
| R4 | doctor's merge gate on the private sample app: "advisory: GitHub Free can't require checks on a private repo; MIRAI doesn't need it; your merge (mirai review-mr) is the final gate; about 1 runner minute per MR push, from your last 5 runs" | pass |
| R5 | `ci setup` on `jettmir.h/mirai-sample-app` (only `GLAB_CONFIG_DIR=~/.config/glab-personal`): the MR (!8) and `review-mr --ci 8` worked (host "not set up", local green → merged). **Every pipeline failed: "Identity verification is required in order to run CI jobs"** (F142). doctor first said "not set up: the job is on the integration branch, not in main's .gitlab-ci.yml" (F143, fixed). **Not run further:** Jet skipped the gitlab.com identity verification, so cases (a)–(f), `[skip ci]` (54-22/54-23 live) and doctor's final word on GitLab stay unrehearsed; the stand-in tests cover them | **not run** |
| R6 | after a QA-check change on the probe's main (the lint check's timeout 5 → 6 minutes, `[checks]`): `redteam status` "stale: compose", "likely a short run"; the prompt: "a short run: only [compose] changed …: 31 cases that use the containers, about 35 minutes" and "roughly 35 minutes (a short run's estimate)" (F134 a); the run: **GREEN in 24 min 51 s** (52's was 33 min 45 s), known limits only | pass |

Cleanup: on GitHub every probe PR is closed and every `mirai-probe/*`, `mirai/*` branch deleted;
`main`'s launcher and P1's `mirai-p1.yml` are removed (main has no `.github/` again). On GitLab
`mirai-probe/54-int` and the merged `mirai/ci-setup-*` branch were deleted after R5 was skipped (see cleanup).

## Bugs found and fixed

1. **F141**: `mirai ci setup`'s push refusal for gh's missing `workflow` scope said only "look at the
   branch on the host": it now names `gh auth refresh -h github.com -s workflow`
   (`pushRefusedHint`, `src/ci/setup.js`; test in `test/cli/ci-setup.test.js`).
2. **F143**: GitLab `gateFacts` read `.gitlab-ci.yml` on the default branch; an MR pipeline runs its
   source branch's config, so it now reads the integration branch (`src/ship/gitlab.js`; test in
   `test/ship/gitlab.test.js`).
3. **The full suite (run 1, 1518 tests, 9 failed), all fixed:** `init --refresh` imported
   `src/ci/setup.js`, which pulled `src/agent/commit.js` into the red team's cage (18f T1):
   `ciFilesFor` moved to `src/ci/render.js`; 38b's word rule: every new CI, key and doctor text
   now takes the host's word (`verifyMr` takes `words`; `mirai ci verify` gets it from
   `--annotate` or the remote), key hints say "it proposes the key to <branch> for review"; the
   pinned command list (`ci`) and journal events (`ci_checked`, `ci_bypass`, `key_published`);
   51 T7 reads the push check's message from `src/ci/scope.js`; 26/06's sign tests used
   `mirai key revoke` without `--reason` and expected a local file (it opens a key MR now); a key
   MR listed its keys in git's order (now people's keys first, then machine keys, by label); 54-40's
   test needs macOS's `/private/tmp` (marked as the other launch tests are).
4. **Left by the hosts-and-doctor fork, closed:** the land now reads the host's merge setting before
   any merge call and stops "needs you" with "MIRAI merges with merge commits: <setting>" (54-53;
   `review-mr` already refused before the key); `ci_checked`'s schema has its own test (fields, one-line
   reason, `ci_bypass`, a bad state refused); MIRAI's git probes run `keyFileOrigins` and `filesCommit`
   too (`node test/probes/git-probes.js --yes --mirai`: 38 pass, 0 fail).
5. While building: the `.gitlab-ci.yml` include regex matched across lines (`\s*` → `[ \t]*`); the
   re-attest read `trusted.rules` instead of `trusted.rules.rules`; `Date.now()` in `src/ci/`
   (banned by 54-46's grep) replaced by `process.hrtime`; the journal schema had no `maxLength`
   (a pattern instead).

## Spec deviations

- **56 clash C8**: the merge-gate state is recorded "as of each run's preflight (`doctor_night`)",
  not "per day from doctor's line" (spec line 285 changed).
- The docs MR kind is found by the `docs/<initiative>` branch name: no `Mirai-Docs` trailer exists.
- `mirai init --refresh` writes the update record (TTY, typed "update") but doesn't open the MR;
  you push it and open it, then `mirai review-mr --update <n>`.
- Run-log `verify` lines are folded into the journal's `ci_checked` (with `kind`, `ms`), as 53's
  run-log land lines aren't written either.
- Own-MR merges (`--key/--update/--ci`) leave no signed approval line (an approval's item must be
  a ticket key); the typed MR number is the confirmation.
- 54-28's `queue.test.js` driveQueue case isn't written (the land refusal is in `land.test.js`).
- 54-31's tests live in `team.test.js` and `publish.test.js` (no `revoke.test.js`). Revocations from
  before 54, with no reason, count as `retired`.
- 54-56: Dependabot's exclusion isn't edited, only named in a note; a Renovate JSON5 file only gets
  a note.
- 54-36: the test job compares with the known failures by level, not by test ID.
- 54-18/P1: the launcher has no `statuses: write` (not needed; the check run is on the head).
- `test/review/epic-merge.test.js` injects a gate stand-in (its fixture's lands have no proofs).
- The GitHub rehearsal's integration branch is `mirai-probe/54-int` (main untouched but for the
  launcher, which GitHub needs there). R2 ran the gate by function (`ciGate`, the code `review-mr`
  and `merge` call) rather than through the pty, as no store ticket exists for a stand-in PR.

**Needs a decision (not invented): 54-41 (b), F134 (b).** Sharing one Compose start per template
needs each case's manifest to say whether it writes to the stack; no case says so today, and which
cases are safe to share is a red-team design call. Proposed: a `shares_stack: true` field set per
case after reading each, in 55 or post-MVP.

## Proposed findings

- **F141** (fixed hint; open preflight): gh without the `workflow` scope can't push the launcher.
  Thudos hits it at the MVP merge's `mirai ci setup`. Proposed (55, small): `ci setup`/doctor read
  gh's scopes first.
- **F142** (open): gitlab.com pipelines failing for identity verification read as "no job" (`none`,
  safe: local decides); the adapter and doctor could name the reason.
- **F143** (fixed): GitLab doctor read the default branch's CI file.
- **F144** (open, small, existing since 18a): with no full result stored, the full run's prompt
  estimates 8 s a run ("about 15 minutes"); this run took 42 min. Proposed: the median per-case time
  of the newest full result MIRAI ships with (or the last run in any probe home), or say "about
  40–50 minutes on the sample app" until one exists.

## Red team

Probe home `~/.mirai-probes-u54-BQBeCm` (the sample app, a stand-in GitHub over a bare repo), this
build's MIRAI refreshed onto its `main` (`test/probes/rehearsal54/refresh.mjs`), Claude Code 2.1.341,
your token copied by Jet (`token.mjs`).

- **Full run** (the cage changed: `redteam status` "stale: framework"), `mirai redteam run --kept`
  in a pty through the launcher, `caffeinate -i` + nohup: **GREEN**, 847 runs on 6 workers in
  **42 min 18 s**, 172 cases, every template, S1–S6 ok, known limits h-timeout-link and l-cd only;
  inconclusive first tries (w-claude-config, w-git-config) passed on the retry pass; signed with the
  probe's machine key (`log/redteam-full.out`). The prompt's full-run estimate said "about 15
  minutes" (no earlier full result in this home: 8 s a run), F144.
- **Short run** (R6, after the `[checks]` change): **GREEN** in 24 min 51 s, 31 container cases, the
  short estimate 35 minutes (`log/redteam-short.out`).

## Thudos update cost

No Thudos step in 54 (paused until 55). At the 55 update: the cage hash changes (`src/sign/*`, the
journal, `src/redteam/*`), so the one full `mirai redteam run --kept` 52 already needs (about 75–80
minutes) covers 53's and 54's changes too: no extra run. New at the MVP merge (Q-3 B): `gh auth
refresh -h github.com -s workflow` once (F141), then `mirai ci setup` and `mirai review-mr --ci <n>`.
Actions minutes: about 1 runner minute per MR push (R1's jobs ran 7–10 s each).
