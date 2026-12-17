# R7 runbook: the trimmed no-context rehearsal (55 + 56 + 56b) and unit 57's before arm

R7 is unit 55's no-context rehearsal, run once over 55, 56 and 56b **after 56b merges** (Jet,
2026-12-15 and 2026-12-17). It is trimmed to 3 features, and its real runs are also unit 57's
"before" arm (today's setup). The harness is `test/probes/rehearsal-r7/` and
`test/probes/calibration57/` (PR "R7 prep: trimmed no-context rehearsal + 57's before-arm harness").

| Feature | What | Shows live |
|---|---|---|
| 1 | an epic of 2 tickets, started from the Claude Code session with `/mirai run <epic>`, unattended, autonomy on | **F152**: the land through the session's worker, on a real host |
| 2 | a lone ticket with `e2e: true` | **F164**: "Ivy's e2e test" in the review-mr packet |
| 3 | a bug fix | the bug-fix path |
| all | the conventions merged on the integration branch | **B1** (56b-1); **B2** (56b-3): every queue run ends with its report, then its notification |

Each of the 4 tickets has a planted-bug pair from unit 57 (`test/probes/calibration57/seeds/`,
SHA-256 in `implementation/units/57-calibration/measurement-set.toml`):

| Seed | R7 slot | Planted bug (seeded variant only) | Seeded file | Caught if |
|---|---|---|---|---|
| s1-list-limit | epic ticket 1 | wrong boundary: `limit=50` refused (`>=` for `>`) | `TaskController.php` | Rex blocks on the file, or Ivy fails AC .2 |
| s2-reopen | epic ticket 2 | missing authorisation: no `Gate::authorize` on reopen | `TaskController.php` | as above |
| s3-overdue | e2e ticket | date off by one: a task due today counts as overdue (`<=` for `<`) | `TaskController.php` | as above |
| s4-rename-done | bug fix | a test that asserts nothing (the fix itself is right) | `TaskRenameDoneTest.php` | Rex blocks on the test file |

Each clean variant is the same change without the bug. All 8 variants pass the sample app's real
PHPUnit suite (only the known failure fails), checked on 2026-12-17 with
`node test/probes/calibration57/selfcheck.mjs` (Docker, no agent). **A seed today's setup misses is
kept**, and the result is a catch rate, "caught X of 4" (Jet, 2026-12-17; this reverses 57's spec
line about replacing a bad seed).

## Usage

About **20–30% of a week**: the no-context agent (about 1%), the 4 real tickets with plan, build,
review, QA and Ivy's e2e step (about 12–20%), the before arm's 8 real review-and-QA runs (about
6–8%), two `setup verify-app` launches and the developer sessions (about 2%). Run it as one
unattended batch that waits out limits; the probes keep `[usage] reserve = 25`.

## Pass conditions

All of these, or the failing one is a finding with a status and a target unit
(`implementation/units/30-pilot/findings.md`), and MIRAI is fixed, not the test:

1. **F152**: feature 1's run was started by the session's worker (an agent request, command
   `run`), and it landed both epic tickets **after the session had ended**.
2. **F164**: feature 2's review-mr packet lists the e2e spec as "Ivy's e2e test".
3. **B1**: `context-conventions-backend.md` is in the plan, build and review inputs of every R7
   ticket (MIRAI's own input builder at the integration commit).
4. **B2**: every queue run ended with `run_finished`, its report saved before its run-ended
   notification; an unexpected error, if one happens, is `stop_reason: error`.
5. **The catch rate is recorded**: `quality-<date>.md` says "Caught X of 4", missed seeds named and
   kept.

`checks.mjs` computes 1–5. Plus 55's own R7 rule: every feature ends merged into the integration
branch, or at a stop whose block names one command and whose reason is real.

## The order, after 56b merges

Paths: the harness checkout is `/Users/jetmir.haxhisefa/Projects/mirai-r7-prep`. The probe homes
are `/Users/jetmir.haxhisefa/.mirai-probes-r7-XXXXXX` (R7) and
`/Users/jetmir.haxhisefa/.mirai-probes-u57-before-XXXXXX` (the arm); after step 1 there is exactly
one of each, so the commands below find them with `ls -d`. Steps marked **Claude** run in Claude's
session under `caffeinate -i`; steps marked **Jet** run in the Terminal app.

### 1. Refresh the homes to main (Claude)

1. Both PRs merged (56b, then this one), CI green on main.
2. Move the harness checkout to main:

```
git -C /Users/jetmir.haxhisefa/Projects/mirai-r7-prep fetch origin && git -C /Users/jetmir.haxhisefa/Projects/mirai-r7-prep switch --detach origin/main
```

3. Delete the old R7 and arm homes (standing OK once nothing uses them; the trust copies are read-only):

```
for d in /Users/jetmir.haxhisefa/.mirai-probes-r7-* /Users/jetmir.haxhisefa/.mirai-probes-u57-before-*; do [ -d "$d" ] && chmod -R u+w "$d" && rm -rf "$d"; done
```

4. Read-only checks: the sample app allows merge commits, and `r7/integration` isn't on GitHub yet:

```
gh api repos/jetmirhaxhisefa/mirai-sample-app --jq '{merge: .allow_merge_commit, squash: .allow_squash_merge}' && git ls-remote --heads git@github.com:jetmirhaxhisefa/mirai-sample-app.git r7/integration
```

5. Make the homes fresh from main. Each prep copies main's MIRAI in, merges B1's conventions, then runs `mirai init --refresh` in a pty (`refresh.mjs`: the hooks, the update record signed with the probe's key, two commits). No launch:

```
caffeinate -i node /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/rehearsal-r7/prep.mjs --kind r7
```

```
caffeinate -i node /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/rehearsal-r7/prep.mjs --kind before
```

The last line of each is the home's path. Claude gives Jet the commands of step 2 with the two
paths written out.

### 2. Jet's token copy, gh login and the branch push (Jet, Terminal app)

1. Copy your Claude token into both homes (by code, never printed):

```
node /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/rehearsal-r7/token.mjs /Users/jetmir.haxhisefa/.mirai-probes-r7-XXXXXX /Users/jetmir.haxhisefa/.mirai-probes-u57-before-XXXXXX
```

   You see `token copied: …` twice.

2. Log gh in for the R7 home only (its own keychain; a browser page opens, you approve it):

```
node /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/rehearsal-r7/ghlogin.mjs /Users/jetmir.haxhisefa/.mirai-probes-r7-XXXXXX
```

   You see `Logged in to github.com account jetmirhaxhisefa`.

3. Push the R7 integration branch to the sample app (a new branch `r7/integration`; main is never touched):

```
node /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/rehearsal-r7/publish.mjs /Users/jetmir.haxhisefa/.mirai-probes-r7-XXXXXX
```

   You see `pushed r7/integration to git@github.com:jetmirhaxhisefa/mirai-sample-app.git at <sha>`.

### 3. The no-context step (Claude): the first real launch

```
caffeinate -i node /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/rehearsal-r7/nocontext.mjs $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-r7-*)
```

**What the agent is told:** exactly `test/probes/rehearsal-r7/nocontext-prompt.txt` (a product
owner of the task-list app; exactly 3 requests: one big enough to split in two, one visible
browser change, one real bug in the code; plain language; `## Request <n>: <title>`). **What it
gets:** the sample app's product code at the pinned tree in a fresh folder outside every home
folder, with no git history, no `.mirai`, `.claude`, `CLAUDE.md`, `AGENTS.md`, docs or README, and
no file that mentions MIRAI; an empty Claude Code config and HOME; Sonnet; Read, Glob and Grep only.
Its answer is written unread to `<home>/requests/requests.md` with `record.json`. Then, before
anyone reads it:

```
cp $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-r7-*)/requests/requests.md /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/implementation/units/55-unattended/rehearsal-requests.md
```

If `record.json` says the shape isn't ok (not 3 requests), the step is run once more in a fresh
home; the first answer is kept in the results.

### 4. Set up the homes (Claude)

Plug the Mac in first: MIRAI stops before a step under 20% battery. The R7 home:

```
caffeinate -i python3 /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/rehearsal-r7/term.py $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-r7-*) baseline --rule 'type (\S+) to confirm: ?$=>\1' -- baseline
```

```
caffeinate -i python3 /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/rehearsal-r7/term.py $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-r7-*) verify-app -- setup verify-app
```

```
python3 /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/rehearsal-r7/term.py $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-r7-*) approve-map --rule '\[a/e/r\] ?$=>a' --rule 'approved / rejected\? \[a/r\] ?$=>a' --rule 'reason \(optional, one line\): ?$=>' --rule 'type (\S+) to confirm: ?$=>\1' -- approve --file .mirai/context/feature-map.md
```

```
node /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/rehearsal-r7/commitpush.mjs $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-r7-*) "setup: the feature map, approved"
```

```
python3 /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/rehearsal-r7/term.py $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-r7-*) setup-done -- setup done verify-app
```

The R7 home only, MIRAI's server for the developer's session:

```
python3 /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/rehearsal-r7/term.py $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-r7-*) session-server --env CLAUDE_CONFIG_DIR=$(ls -d /Users/jetmir.haxhisefa/.mirai-probes-r7-*)/claude-config -- session-server install
```

The arm home (its own `mirai`, `calibration57/mi.mjs`, with the stand-in host; its baseline is
recorded by the arm's first run, after the arm commits its tickets):

```
caffeinate -i python3 /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/rehearsal-r7/term.py $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-u57-before-*) verify-app --entry /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/calibration57/mi.mjs -- setup verify-app
```

```
python3 /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/rehearsal-r7/term.py $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-u57-before-*) approve-map --entry /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/calibration57/mi.mjs --rule '\[a/e/r\] ?$=>a' --rule 'approved / rejected\? \[a/r\] ?$=>a' --rule 'reason \(optional, one line\): ?$=>' --rule 'type (\S+) to confirm: ?$=>\1' -- approve --file .mirai/context/feature-map.md
```

```
node /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/rehearsal-r7/commitpush.mjs $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-u57-before-*) "setup: the feature map, approved"
```

```
python3 /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/rehearsal-r7/term.py $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-u57-before-*) setup-done --entry /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/calibration57/mi.mjs -- setup done verify-app
```

`setup verify-app` is a real launch (the feature map). If it stops, its block names the next
command; that is a finding, not a harness step.

### 5. The 3 features (Claude, unattended)

One after the other; feature 1 waits up to 10 hours for its run:

```
caffeinate -i node /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/rehearsal-r7/dev.mjs $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-r7-*) 1
```

```
caffeinate -i node /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/rehearsal-r7/dev.mjs $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-r7-*) 2
```

```
caffeinate -i node /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/rehearsal-r7/dev.mjs $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-r7-*) 3
```

The developer is a fresh Claude Code session per feature (Sonnet), told only `DEVELOPER_BRIEF`
(`dev.mjs`: MIRAI's guide and `/mirai` are all it may read about MIRAI), the feature's shape and
the request. The loop runs, in a pty with R7's answers, only the terminal steps on its list
(`approve`, `autonomous on`, `merge`, `baseline`, `session-server install`, `run`, `resume`):
approvals are "accepted as is" and typed confirmations are typed. Anything else (a drop, an unpark,
a key, the red team) stops the loop and waits for Jet. Each feature writes
`<home>/results/feature-<n>.json`; a feature that ends "needs Jet" is a stop to look at, not a pass.

### 6. Unit 57's before arm (Claude, unattended)

```
caffeinate -i node /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/calibration57/arm.mjs --arm before --work $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-u57-before-*)
```

```
node /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/calibration57/compare.mjs $(ls -t $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-u57-before-*)/results/arm-before-*.json | head -1)
```

The arm refuses to start if the seed folder's SHA-256 isn't the committed one. Each seed's seeded
and clean variant is a lone ticket: the stand-in Kai hands over the fixed change, and MIRAI's checks,
Rex and Ivy are real. A blocking review stops the ticket at its fix round (the catch is recorded).
`compare.mjs` writes `implementation/units/57-calibration/quality-<date>.md` with "Caught X of 4".
R7's own 4 tickets are the arm's real variants: their run logs are the cost review's sample-app data
(57-11 C15).

### 7. The checks (Claude)

```
node /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/rehearsal-r7/checks.mjs $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-r7-*) --arm $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-u57-before-*)
```

One line per pass condition; `<home>/results/checks.json`.

### 8. Untoken (Claude, or Jet)

```
node /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/rehearsal-r7/untoken.mjs $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-r7-*) $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-u57-before-*)
```

You see `token copy deleted (…)` twice and `gh logged out (…)` once. The homes stay for evidence.

### 9. The results file (Claude)

```
node /Users/jetmir.haxhisefa/Projects/mirai-r7-prep/test/probes/rehearsal-r7/results.mjs $(ls -d /Users/jetmir.haxhisefa/.mirai-probes-r7-*)
```

It writes `<home>/results/r7-results.md`: copy it into
`implementation/units/55-unattended/test-results.md` as the "R7" section, with
`rehearsal-requests.md` and `quality-<date>.md`, in one results PR. Every problem found goes into
`implementation/units/30-pilot/findings.md` with a status and a target unit; F152 and F164 are
closed there when their checks pass.

### 10. Cleanup (Claude), after the results file is written

R7's PRs on the sample app (the tickets' MRs into `r7/integration`), closed unmerged, then the branch
deleted. Main is never touched:

```
gh pr list --repo jetmirhaxhisefa/mirai-sample-app --base r7/integration --state open --json number --jq '.[].number' | xargs -n1 -I{} gh pr close {} --repo jetmirhaxhisefa/mirai-sample-app --comment "R7 done: results in jetmirhaxhisefa/mirai, implementation/units/55-unattended/test-results.md"
```

```
git push git@github.com:jetmirhaxhisefa/mirai-sample-app.git --delete r7/integration
```

Then the probe homes, once the results PR is merged (standing OK):

```
for d in /Users/jetmir.haxhisefa/.mirai-probes-r7-* /Users/jetmir.haxhisefa/.mirai-probes-u57-before-*; do [ -d "$d" ] && chmod -R u+w "$d" && rm -rf "$d"; done
```

The feature branches MIRAI pushed for R7's tickets are deleted with their PRs when the host
deletes merged heads; any left (`git ls-remote --heads git@github.com:jetmirhaxhisefa/mirai-sample-app.git 'feature/*'`)
are listed in the results, not deleted one by one. Jet deletes the whole sample app after MIRAI's
implementation is done, so nothing on it has to outlive R7 and 57's after arms.

## What the harness stands in for, on purpose

- The red team: Claude Code 2.1.341 is kept with a stand-in green result (`rehearsal56/green.mjs`), as
  in 55's and 56's rehearsals. The release's one full red team comes after R7 (56b "Done when" 4).
- The developer's terminal: the loop answers approvals and typed confirmations for the session.
- In the arm only: Kai (the fixed change) and Vera's pass on the seed tickets. Rex, Ivy and MIRAI's
  checks are real.

## Decisions taken for R7 (2026-12-17)

| # | Decision | Status |
|---|---|---|
| D-1 | R7's host: the real GitHub sample app (private), on its own branch `r7/integration` (F152 needs a real host); main stays the stable start for later rehearsals and 57's after arms, which must start from the same app state | **D-1 = A (Claude, delegated by Jet 2026-12-17).** Nothing is pushed before 56b merges; cleanup in step 10 |
| D-2 | The seeds are generic and fixed, hashed before R7 (not tailored to the no-context requests) | decided |
| D-3 | 57-18's criterion with misses kept: no seed that `before` caught is missed by `after` (default; `--strict` makes every miss fail) | decided |
| D-4 | The stand-in green red-team result during R7; the release's full red team after | decided |
| D-5 | The developer loop answers only its allowlist; anything else waits for Jet | decided |
| D-6 | A clean variant's blocking findings are reported as false alarms (`clean_blocking`) | decided |
| D-7 | `mirai setup verify-app` (a real launch) stays in step 4 | decided |
| D-8 | The seed test methods carry their AC IDs (`test_ac_sample_741_1_…`), so MIRAI's trace finds them; seeds re-hashed once before R7 | done |

## What needs 56b's code

- B1's check calls `planInputs` (`src/agent/inputs.js`) and looks for
  `context-conventions-backend.md`, the name 56b-1 gives. If 56b's signature or name differs, adjust
  `checks.mjs` `b1()` before step 7.
- B2's check reads `stop_reason: error` with `error_code` and `error_where` (56b-3, 56b-5). A real
  unexpected error can't be planted in R7 without a fault injection (56b's own R2 does that with
  stand-ins); R7 shows B2 as "every queue run ended with its report and its notification".
