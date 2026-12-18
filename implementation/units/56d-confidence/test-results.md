# Unit 56d test results

Branch `unit/56d-build` (draft PR #252, https://github.com/jetmirhaxhisefa/mirai/pull/252), on
`origin/main` 8eb89000 (the 56d spec #250, the release order #251 and P02/P03 #241 merged in).
Rows 56d-1..5 were built on `unit/56d-judge`, 56d-6, 11, 12 and 14 on `unit/56d-golden`, and both
were merged into the build branch.

Probe homes (all `~/.mirai-probes-u56d-*` or 57's before kind; the spec's A.11 says `r56d-*`, the
brief said `u56d-*`, which R7's token and prep scripts take):

| Home | For | Token |
|---|---|---|
| `/Users/jetmir.haxhisefa/.mirai-probes-u56d-vOq48C` | J1 (real agents, GitHub, `r56d/integration`) and C | waits for Jet |
| `/Users/jetmir.haxhisefa/.mirai-probes-u57-before-5YxMkc` | H (s2 and s3 clean, stand-in Kai, real Rex and Ivy) | waits for Jet |
| `/Users/jetmir.haxhisefa/.mirai-probes-u56d-KGpQQZ` | J2 (stand-ins only) | a dummy token |
| `/Users/jetmir.haxhisefa/.mirai-probes-u56d-s9z5Mc` | J2's first try (found F183) | a dummy token |

## Unit tests

| Row | Test |
|---|---|
| 56d-1..5 (judging) | `test/judge/judge.test.js`, `test/judge/time.test.js`, `test/metrics/judged.test.js`; touched: `test/review/review-mr.test.js`, `test/store/logs.test.js`, `test/store/store.test.js`, `test/mcp/commands.test.js`, `test/cli/cli.test.js`. Added in the build: a launch about the ticket's document (Tess, Vera) isn't its start (`judge.test.js`) |
| 56d-6 (labels) | `test/calibration/labels.test.js`, `harness.test.js`, `compare.test.js`; `arm.mjs --variants clean` for H |
| 56d-7, 56d-8 (map, exit test) | `test/run/exits.test.js` (9 tests): every park reason, stop kind, step outcome and run-path code has a row or a reasoned not-a-stop family; no look-only row; every command and flag exists |
| 56d-9 (escalation) | `test/run/escalate.test.js` (3 tests, real runs with stand-in steps): the ladder, the reset by a human line, a used re-plan skipped, your stops never escalated; since J2's first try, `mirai run`'s exit code is a whole number (F183) |
| 56d-10 (shadow) | `test/run/phases.test.js`: reachability, ends and waits, map exits for waits, the replay (`scripts/phase-replay.mjs`, fixture `test/run/fixtures/phase-replay.json`) |
| 56d-11 (golden path) | `test/store/lone-docs.test.js`; `test/cli/cli.test.js` (help) |
| 56d-13 (fix rule) | `test/run/fix-rule.test.js` (nextStep 24, afterStep 9 `if`s) |
| 56d-14 | `test/scripts/thrice.test.js`; the CI job |
| Harness | `test/calibration/rehearsal56d.test.js` (5), `test/calibration/rehearsal-r7.test.js` (u56d homes) |

Pending below: the thrice run, the full suite and CI on the merged head.

## Rehearsal harness (`test/probes/rehearsal56d/`)

- R7's scripts with kind `u56d`: `prep.mjs --kind u56d` (integration branch `r56d/integration`,
  ticket branches `r56d-feature/{ticket}-{slug}`, epic branches `r56d-epic/{epic}`), `publish.mjs`,
  `ghlogin.mjs`, `token.mjs`, `untoken.mjs` (all take u56d homes now).
- `seed.mjs`: removes the pinned app's old MIRAI documents (`docs/mirai`: the due-dates initiative
  and SAMPLE-1…60, never approved here) from the probe's integration branch, so the inbox and
  `mirai status` hold only J1's tickets and J1's keys start at SAMPLE-1.
- `j1.mjs <work> A|B|C`: the developer loop (R7's session) for one judged ticket; the pty plays you
  (`config.mjs answersFor`: verdicts `f` for style or naming findings, else `r`; your minutes per
  ticket; C's edit reason `style`); A's looks outside MIRAI's docs become `judge --note`; B is left
  at review-mr (`l`) and merged on GitHub; C gets one hand edit on its PR branch (GitHub's contents
  API, as the web editor) before review-mr's merge.
- `checks.mjs <work> [<J2 home>]`: J1's pass conditions from `metrics --judged --json` and the
  journal, and J3 across J1's run logs and J2's results.
- `control.mjs <work>`: C, the control task (`judge --control c1-placeholder`, one plain headless
  Claude Code session on a local branch, your commit, `--done` with your minutes).
- `j2/`: 56c R3's stand-in harness (stand-in claude, fake `gh` over a bare repo, dummy token) with
  J2's ticket SAMPLE-190 and `j2.mjs`.
- H: `test/probes/calibration57/arm.mjs --arm before --work <before home> --seeds s2-reopen,s3-overdue --variants clean`.

## J2, the forced escalation (stand-ins, no Claude usage)

| Try | Home | Result |
|---|---|---|
| 1 | `s9z5Mc` | **fail** 6/16: every `mirai run` that stopped exited 1, "command run returned no exit code" (F183, fixed); and the harness assumed one run climbs fresh → clean-rebuild → replan-clean, but the clean rebuild commits the red test again, so the branch head (in the fingerprint) changes and the next stop is a first sighting: the ladder goes on at the next `mirai run` (as designed: A.4's fingerprint has the head). The harness then approved a plan that wasn't waiting. Harness fixed: it runs `mirai run` after every stop and approves only at gate-plan |
| 2 | `KGpQQZ` | **pass** 13/13. Run 1 gate-plan (approved); run 2 the blocked build, "MIRAI's: it tries a fresh try …", no level; run 3 `fresh`, `clean-rebuild`, then the stop names the re-plan; run 4 `replan-clean`, waits at gate-plan (approved), `replans: 1`; run 5 the stop names the park; run 6 parked `repeat`, "yours: mirai unpark SAMPLE-190 --retry, or mirai unpark SAMPLE-190 --drop", note "…build-blocked; tried: fresh, clean-rebuild, replan-clean". Each level one `stop_escalated` line. After `mirai unpark SAMPLE-190 --retry` the next run stops with "a fresh try" again and no new level. Exit codes 5 5 5 5 5 4. 0 `phase_disagree` lines |

Found: F184 (the park note says it twice) and F185 (the Next line names `mirai build`, the map
`mirai run`).

## J1, H, C, J3

Not run yet: they wait for Jet's token copy (see the PR).

## Usage

J2: 0 launches. J1, H and C: not started.
