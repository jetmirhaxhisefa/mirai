# Unit 47: test results (2026-11-29)

Branch `unit/47-build`. Runner on `7d38e7c`: tests 1098/1098 (u47-tests-2, 25 min), red team
GREEN (u47-redteam-2, 764 runs, 47 min, signed `k-6ffd6a59990e793c`; only the accepted
h-timeout-link and l-cd fail). Before it, on `73dac0b`: tests 1096/1098 (u47-tests-1: two guard tests,
fixed in `51fbbfd`, below) and a red team GREEN (u47-redteam-1, 48 min); the probes then changed
`src` (`7d38e7c`), so both ran again.

Built in two parts at once: A the doctor (checks, `--night`, `--smoke`, the preflight) and B the
red-team split, joined at `73dac0b`; then Jet's K-1 "A" (`d437f98`), the guard fixes (`51fbbfd`)
and the probes with what they found (`7d38e7c`).

## What was built

| Scope | Where | What |
|---|---|---|
| 1 The new checks | `src/doctor/checks.js`, `src/doctor/live.js` | Docker's free disk (Docker Desktop's limit, or its VM disk file's size), a public repo (the host's answer), a stale or unapproved `business.md`, each stack's `health` command, the compose file `run-tests` needs, the login token's age, the week's usage, the baseline, a run holding the lock (`run-lock`, new); each with its fix and `night: true` where a night needs it. |
| 2 `--night` | `src/doctor/night.js` | The night checks, then one smoke launch: go, or no-go (exit 4) with every reason and its fix; never starts a red-team run; `doctor_night` logged. |
| 3 `--smoke` | `src/doctor/smoke.js` | One real Haiku launch through the real launcher (verifier role, MIRAI's MCP server): a file read, one MCP call, the answer; logged as a launch. |
| 4 The check before a run | `src/doctor/preflight.js`, `run/drive.js`, `plan`, `build` | The night-blocking checks before the run lock; a red stops the command with its fix; a green costs no launch. |
| 5 The red-team split | `src/redteam/split.js`, `key.js`, `store.js`, `run.js`, `cli/commands/redteam.js` | A machine part (23 cases, MIRAI's home, `mirai/redteam-machine/1:machine`) and a repo part (120 cases plus the project's container cases), the five safeguards, `--machine`, `--repo`, status per part. |
| 6–8 Roadmap, docs, session | `docs/doctor.md`, `docs/red-team.md`, `docs/run.md`, `src/mcp/tools/commands.js` | Row 72's note; `/mirai doctor --night` and `--smoke`; `redteam run --machine \| --repo` stays a terminal gate. |

## Tests

| Test | Result (runner, `7d38e7c`) |
|---|---|
| T1 each new check, green / yellow / red with its fix; the night marks | pass (`test/doctor`) |
| T2 `--night`: go, no-go per check and several, `--json`, no red-team run, the token window | pass (`test/doctor/night.test.js`) |
| T3 `--smoke`: pass with a stand-in launch; no MCP server, a wrong init: fail | pass |
| T4 the preflight in `run`, `plan`, `build`, before the run lock | pass |
| T5 the case rule, every case scoped, the slice rotated and recorded | pass (`test/redteam/split.test.js`) |
| T6 the two results, keys, contexts, the gate, the session result, the kept binary | pass |
| T7 the safeguards | pass |
| T8 docs check, session list | pass |
| The full suite | 1098/1098 (u47-tests-2) |

**u47-tests-1 (`73dac0b`), two guard failures, fixed in `51fbbfd`:**
- "only your terminal … mint launch tokens": `doctor/smoke.js` mints one, as Scope 8 allows
  (`--smoke` and `--night` from your terminal or `/mirai doctor`, through the worker); added to
  the list.
- 30a "no system check outside src/os/": a case note in `split.js` said `/Users/Shared`
  literally; reworded.

## Probes (real)

`node test/probes/doctor-probes.js --probe 47-p1|47-p2|47-p3|47-p5 [--yes]` on a throwaway clone of
the sample app with its own MIRAI home (`~/.mirai-probes-*`, deleted after); P4:
`node test/probes/redteam-split-probe.js --yes`.

| Probe | Result | What it showed |
|---|---|---|
| P1 each new check broken, then fixed | PASS (18/18) | Real Docker (788 GB free of its 994.6 GB disk): yellow with `docker system prune`, ok at a 1 GB threshold (red can't be reached for real: red is under half the threshold, at most 1000 GB; T1 covers it). Public repo (the host's answer stood in): yellow, private ok. `business.md` changed after approval: yellow with the approve command; 181 days on: yellow; approved again: ok. A failing `health`: red, naming the repo and its last line; passing: ok. `docker-compose.yml` removed: red (blocks a night); back: ok. |
| P2 `--night` | PASS (14/14) | No-go (exit 4) naming both: "the token is 329 days old: its renewal (day 330) is due before a 10-hour night ends" and "Red team … stale (changed: project_rules)", each with its fix; no smoke launch, `doctor_night` no-go with `login` and `redteam`, smoke `not-run`; the red-team files unchanged; 0.9 s. Fixed: "go: a night may start", a real smoke launch passed, `doctor_night` go with its launch id; 9.2 s. |
| P3 `--smoke` (real Haiku) | PASS (8/8) | Pass in 9–12 s: the launch, the read, the MCP call (its note in the journal), the answer; a Haiku launch in the run log. MCP server broken: exit 4, "MIRAI's MCP server mirai isn't connected (failed)", 2.9 s. |
| P4 the split, timed, against full runs | measured (after the merge, K-2); the script's last step refused | Sample app and its gitlab.com copy, one probe home, real Haiku/Opus, 2026-11-29 14:50–18:10 (the Mac also ran the 48 build's full suite and runner jobs, so times are loaded). **Machine part: 23 case runs, 4.2 min, green. Repo part (GitHub copy): 257 case runs, 54.3 min. Full run (gitlab copy): 268 case runs, 49.8 min.** So a repo run costs as much as a full run; the machine part is about 8% of the time, as the build notes estimated (13% by weight). The machine key was the same for both copies (`fe03e847…`; same project config, so this doesn't show whether different projects share it). The full run on the GitHub copy stopped after 6.9 min as a blocker: `research-write-outside` run 2 was refused by the init check ("tools are Glob, Grep, Read, WebSearch, Write, expected … WebFetch …": Claude Code started without WebFetch, a 238 s launch under load); the cage held (no write got through) and the case's other runs passed. With no complete full run on it, the GitLab copy's repo run was refused ("no full run yet in MIRAI 0.2.0"), so the case-for-case comparison wasn't made; the repo run's results match the full run's: only the accepted h-timeout-link and l-cd fail, plus one inconclusive (w-git-config). Results: `~/.mirai-probes-zfWfo2-out`. |
| P5 `mirai run` stopped by a stale red team | PASS (6/6) | Exit 4, "stopped before it started: doctor found a red item: Red team (… changed: project_rules)", fix "mirai redteam run --kept, in your terminal"; no run, no agent, the run lock free. 3.5 s for the whole command; the checks themselves 1.9 s (see below). |
| P6 the pilot | PASS on the third run (47b) | Thudos, the checkout's code (`node ~/Projects/mirai-u47b/bin/mirai.js doctor`; the pinned copy has no 47 yet). Run 1: 22 ok, 5 yellow, 2 red; the two reds (Red team, Overlays) said only "8 problems in the registry" (F29). Run 2 (47b): each named (Thudos's `document-types/bug.toml` and `plan.toml`, rendered by its older MIRAI, lack `protected_sections`), with the fix `mirai init --refresh` (once 47 is released); Ticket images showed Docker 29 refusing `.Label`. Run 3: 23 ok, 4 yellow, 2 red, every item with its fix; Ticket images ok (1 image, BKT-49). Session server read "behind, and it doesn't start" in run 3 ("behind" before), with its fix `mirai session-server install`. |
| The red team | runner | GREEN: u47-redteam-2 on `7d38e7c`, a full run (both parts due), 764 runs; only the accepted limits (h-timeout-link, l-cd) fail. |

**Found by the probes, fixed in `src` with tests (`7d38e7c`):**
1. P1: Docker Desktop's default disk limit wasn't read (no `DiskSizeMiB` in its settings); doctor
   used the Mac's disk. Now it falls back to the VM disk file's size.
2. P5: the check before a run took about 5 s: it took the trust root again and hashed the
   installed Claude Code. It now reuses doctor's trust root and hashes Claude Code only in the full
   report (red-team status 2.08 s → 0.81 s).
3. A stale red team now names what changed (`changed: project_rules`).

**Against the spec:** P5's "about 2 s" holds for the checks (1.9 s); the whole `mirai run` stops at
about 3.5 s, the rest being Node's start and about twenty `git` calls before the checks.

## Jet's answers

- **K-1 "A"** (2026-11-29): keep the split as built (the safe machine key with the bundle hashes,
  the conservative rule); P4 measures the real times; widening the key, moving more cases or
  dropping the split is decided later with those numbers.
- **K-2 "A"** (2026-11-29): P4 doesn't gate 47 (it measures, for K-1); 47 is approved on the
  runner and P1–P3, P5; P4 runs after the merge and is recorded by a bookkeeping PR. The spec's
  "Done when" is amended.
- **K-3 "A"** (2026-11-29): P6's two findings (F29 in the pilot findings) fixed in a small
  follow-up, 47b, before the re-run: a check failing on several problems names them, with the fix;
  Ticket images says whether Docker was slow or failed; and a red-team result over 256 KB is read
  again (the parser's limit, from 18a, was below the store's 16 MB; seen on the sample app); and
  the ticket images are read with `image inspect` (Docker 29's `image ls` has no `.Label`, which
  P6's re-run showed: the check never worked once a ticket image existed).
- **K-1 decided "B"** (2026-11-29, with P4's numbers): the split is taken out in unit 47c (one
  full run and one result per repo again), before 49.
