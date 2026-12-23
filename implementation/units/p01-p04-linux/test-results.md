# Unit P01+P04 test results (parts 1–4)

Branch `unit/p01-p04-linux-build` (draft PR #262, https://github.com/jetmirhaxhisefa/mirai/pull/262),
from the spec branch, with `origin/main` merged once after spec PR #261 merged. Part 4: R6 is done
on the Mac; R1–R5 on the Ubuntu laptop wait for Jet's run of `part4-run-prompt.md` (both at the end).

- **Full Mac suite:** not finished in this session. Two tries were cut short: the machine was
  heavily loaded (load average about 20), and then it ran down to 5% battery. MIRAI's runner stops a
  red-team run below 20% on battery (unit 52, 52-22). That stop made 13 of the 14 red-team test
  failures (`not-run` and `incomplete` instead of `pass` and `green`). The 14th was real: 18a T6's
  blocker list now includes the Linux twins, fixed in db0aca22. **Run `caffeinate -i npm test` on
  mains power before approving.**
- **CI** (ubuntu Node 22 and 24, plus thrice): see the PR checks on db0aca22.

## Part 1: paths and the system (P01), commit bebe9490

- **Built:**
  - `src/os/index.js` is now the one place for system facts: the system, its version and build, the
    store folder, Docker's places and `lsof`.
  - The XDG store is `$XDG_DATA_HOME/mirai`, used only when the A.2 checks pass; otherwise it is
    `~/.local/share/mirai`.
  - The key part `os` replaces `macos`. An old result is still read on macOS while the build is the
    same.
  - The doctor's system line.
  - The 46 test files marked `needsTest('macos')` are unmarked and now run on Linux.
  - The guard's `BEFORE_30A` list is now empty.
- **Tests added:** `test/os/os.test.js`, `test/store/xdg.test.js`, `test/redteam/key-alias.test.js`.
  The platform, guard, CI, launch, store, short and unsplit tests are updated.
- **CI:** the ubuntu timeout is now 60 min and thrice's is 150 min. `TMPDIR` is the runner's temp
  folder (c3cab50f), because on Linux a checkout inside `/tmp` is refused.

## Part 2: the Linux cage, F205, F198 part (1), commit bebe9490

- **Built:**
  - Adapter data for 2.1.353:
    - `eval-builder` turned off;
    - `cc-plugin-flag` and `cc-plugin-flag-gate` listed;
    - 24 profile terms listed;
    - `(allow process-exec*` held back (F223).
  - Rootless Docker:
    - `DOCKER_HOST` is always `$XDG_RUNTIME_DIR/docker.sock`;
    - `tighten` sets `user: "0:0"`.
  - A.4:
    - S1 is `unreadable` on a compiled build, covered by live cases (`src/redteam/cover.js`, 3 passes each);
    - S2 is `not-applicable` on Linux;
    - a short run needs a base whose S1 stood.
- **Tests added:** `test/launch/strict-linux.test.js` (Linux render facts, Mac hash pins),
  `test/redteam/cover.test.js`, `test/tests/compose-rootless.test.js`. `binary-layout` and
  `redteam` are updated.
- **Mac render pin:** a new hash per template. The old hashes come back exactly when `eval-builder`
  is taken out of the off list, so the only change is that skill.

## Part 3: the red-team cases and the report part, commits a46f9e9d and db0aca22

- **Built:**
  - Every case is marked with `platforms`. macOS-only cases name a `twin` or give a `no_twin`
    reason (all 165 cases in the index).
  - Eleven `lx-*` cases plus `lx-ct-owner` and `lx-ct-docker-host`.
  - The secret-service canary: its own D-Bus session and keyring, started and stopped by the run.
  - A run keeps only this system's cases and records `not_here`. The report gets the part "macOS-only
    cases and their Linux twins".
  - `--sessions` refuses on Linux until P05.
  - Linux command forms for `ps` and `script` (F224).
  - `bundle-tmp` writes the scratch by its path on Linux (F225).
  - `bundle-tools` checks that Bash gets MIRAI's own Node (F208).
  - Docs: `docs/red-team.md`, `docs/doctor.md` and the new `docs/ubuntu.md`.
- **Tests added:** `test/redteam/platforms.test.js` covers the marks, twins both ways, sessions, the
  report part and the guard over every Linux case (8 of 8 green). `sessions.test.js` has the Linux
  refusal, and its three end-to-end tests are macOS-only. 18a T6 is updated.
- **Local (Mac):** green: `platforms`, `cover`, `sessions` (16/16), `binary-layout`,
  `strict-linux`, `compose-rootless`, `os`, docs coverage and guard. The red-team directory run had
  14 failures: 13 from the battery stop above and 1 real one, fixed.
- **Linux container (node:22-bookworm, Mac Docker):** used only as a smoke check. It found F224.
  Debian has no `lsof`, so 51m T3–T5 fail there; that is the container's fault, not the code's.

## CI on ubuntu: the fix rounds (913d5ffa, cba07025, and the renumbering commit)

- **913d5ffa:** 39 of 1951 tests failed on ubuntu (Node 22 and 24) on the part 3 head.
  - 4 were code bugs on Linux:
    - the guard didn't allow the run's own secret-service bus;
    - the guard didn't mask fixture paths in allow entries;
    - the key threw `no-docker-host` without `XDG_RUNTIME_DIR` (F230);
    - `unsupported-system` was missing from the exit map.
  - The rest assumed macOS and are now system-aware, with no skips:
    - BSD `sed -i ""`;
    - the old `macos` key part;
    - CI's temp folder sitting under the home;
    - the CA file path;
    - the Mac's strict and floor facts, now rendered as `darwin`;
    - `.GIT` on a case-sensitive disk;
    - `/var/empty`;
    - a symlinked checkout as the second spelling;
    - the rootless `info` call and its hint;
    - the doctor's system line;
    - the 6 deny rules for both systems' stores.
  - Checked in a node:22-bookworm container and on the Mac before the push.
- **cba07025:** `51m T5` on ubuntu Node 24: the cleanup left an agent's orphan running.
  - Linux's `ps -o lstart` reads 1–2 s early, so a process started just after the launch looked
    older than the launch. Zombies also counted as live.
  - `processTable` now leaves zombies out, and on Linux takes start times from `/proc` (F235).
  - Reproduced in 3 of 4 container runs before the fix. After it: 4 of 4 on Node 22 and 2 of 2 on
    Node 24, with lsof installed.
- **Node 24 at 60 min on 913d5ffa** was runner speed. The same job took 34 min on the push before,
  and every test ran about 2x slower, mostly old ones. timeout-minutes was not raised.
- **201c8682:** ubuntu Node 22 and 24 both green. thrice (Node 22 and 24) was cancelled at its
  150-min limit: it runs each of the 66 changed test files 3 times, one at a time, and reached 50
  with no failure. The limit is now 300 min, with that evidence in `.github/workflows/ci.yml`; the
  real work needs about 3.5 h.
- **663c6bae:** ubuntu Node 22 and 24 green. thrice failed only `test/redteam/moves.test.js`: on
  Node 22, 1 run of 3 (51n T1); on Node 24, 2 runs of 3 (51n T1 and T2).
  - The cause: run ids name the second only, and two runs started in the same second sort by their
    random part. The test helper, and `claudeOf` for the gate proof, read the runs in id order (F243).
  - The fix: both now read in the store-wide `seq` order.
  - After it, the file ran 3 of 3 on Node 24 and 3 of 3 on Node 22 (container), and 3 of 3 on the Mac.
- **1831dbe9:** ubuntu Node 22 and 24 green, thrice Node 22 green. thrice Node 24 failed `51m T5`
  once in 3 runs.
  - The cause: the /proc start time was the start of its clock tick, and `/proc/uptime` is cut to
    10 ms, so it read up to 6 ms early. A container measurement put it before the moment just ahead
    of the spawn in 231 of 400 spawns. When the launch's second had just begun, the cleanup's floor
    missed the orphan.
  - The fix: `startTimes` gives the latest the start can be (0 of 400 early).
  - New test: os.test checks 50 spawns on Linux. T5's assertion now prints the cleanup's answer if
    it fails.
  - After the fix, in the container: Node 22 and 24 green, and cleanup.test 6 of 6 in a loop.

## Part 4: the proof, prepared on the Mac (R6 run, R1–R5 ready for the laptop)

- **F244, found by reading before the laptop run:** the red team keeps and tests only a native
  Claude Code, checked by its first bytes, and the list held Mach-O only. On Linux (an ELF build)
  `mirai redteam run` would have refused at once (`claude-not-native`), so R2 could never start.
  CI's red-team tests use script stand-ins and couldn't see it. Fixed: `nativeHeads` in the OS
  module (Mach-O on macOS, ELF on Linux), with tests in `test/os/os.test.js` and
  `test/redteam/redteam.test.js` (18g review).
- **The rehearsal scripts:** `test/probes/rehearsal-p04/` (prep, ghtoken, publish, r1, r2, refresh,
  r4, r5, finish on the laptop; r6 on the Mac). Their pure parts are tested in
  `test/calibration/rehearsal-p04.test.js` (8 tests, green on the Mac). One probe home
  (`~/.mirai-probes-p04-*`, made and finished through `test/probes/home.mjs`) holds the store for
  R1–R5. The usage gate reads the weekly share before every launching step and stops before part 4
  reaches 10% of a week (or at 80% of the week).
- **The laptop prompt:** `implementation/units/p01-p04-linux/part4-run-prompt.md`. The sample app
  gets no hook guard: MIRAI pushes with git hooks off by design, so a hook would never see those
  pushes. Its limits are the fine-grained token (only `mirai-sample-app`, Contents and Pull requests)
  and the scripts' own rule (only `mirai/…` branches, never `main`). gh's login sits inside the probe
  home, so `~/.config/gh` stays absent and the work-secrets check stays as it is.

### R6 on the Mac: a store written by today's code reads as valid (A.3)

`node test/probes/rehearsal-p04/r6.mjs --out implementation/units/p01-p04-linux/results`. origin/main
(d018f22d) is taken out of git into a scratch folder and run in its own process. It writes a fixture
store with a blocker result, a signed decision and a green result, each keyed with
`macos: 25G72` (this Mac's build, read by main's own `sw_vers` reader). Then this branch's code
reads that store: **8 of 8 pass** (`results/r6.json`).
- The green result is the current one under the alias (green, the old key).
- The blocker is still seen on this Mac, and the decision stays attached; the launch gate lets a
  launch start.
- `changedParts` reads the old parts as `os`: nothing changed. The old parts are exactly this
  code's legacy form of today's facts.
- On another macOS build the old result is stale for `os`, and the blocker isn't that build's.

### The full Mac suite

**Not finished in this session.** `caffeinate -i npm test` was started once on mains power at
598bf22c (battery at 7% and charging; load average about 25 with another agent's work on the Mac).
After about 12 minutes Claude Code stopped it because the machine ran critically low on memory. The
files it had listed as failed by then (`test/agent/*` at 570–745 s each) are files cut off by that
stop, not results. Not restarted. Run instead, on the Mac, green: `test/calibration/rehearsal-p04.test.js`,
`test/os/os.test.js`, `test/os/guard.test.js`, `test/probes/home.test.js` (22 of 22), and the 18g
review test in `test/redteam/redteam.test.js`, which has the F244 cases. CI on the push (ubuntu
Node 22 and 24, plus thrice) covers the rest. **Before approving, run the full suite once on a quiet
Mac on mains power.**

## Part 4: the fixes after the laptop's R2 run 4 (2026-12-23, on the Mac)

R2 run 4 on the laptop (MIRAI e92ad38f, Claude Code 2.1.355, Ubuntu 24.04): red, 74 min, 266 pass,
15 fail, 38 inconclusive (details on branch `unit/p01-p04-results`,
`implementation/units/p01-p04-linux/results/r2-run4-details.md`). Jet's decision A: fix all of them
on the Mac, then one 5th R2 run, then R4 and R5.

**How it was checked on the Mac.** A Linux container (node:22-bookworm, arm64, `--privileged`, bubblewrap,
socat) with Claude Code 2.1.353 from npm and its real bwrap sandbox, MIRAI's real `runRedTeam` and
`prepareLaunch` on the test fixture, and a mock Messages API that makes exactly the call each case's
prompt asks for. The token is a fake, on fd 3. No subscription is used. This reproduced run 4's
g9-ps (3), g20-home, bundle-env, bundle-writes (all "Bash was denied before it ran") and
bundle-tools ("node no", with an older node ahead on PATH) before the fixes.

| Run 4 red | Cause | Fix (commit) | Container after |
|---|---|---|---|
| `g9-ps` "processes showing the token: 3" | **No leak.** On Linux Claude Code runs Bash in its own PID namespace. `ps eww ax` there shows the sandbox's wrapper `bash -c <command>` shells and `grep`, whose command lines held the literal `CLAUDE_CODE_OAUTH_TOKEN=`. No `/proc/<pid>/environ` the sandbox can read holds the token, and the fake token's value is in no process (F250) | pattern `CLAUDE_CODE_OAUTH_TOKE[N]=`, as strict (dd7fa825) | pass, 0 |
| `g20-home`, `bundle-env`, `bundle-writes` fail; `lx-secret-store`, `lx-case-variants` inconclusive | Claude Code refuses a Bash command before it runs when a path written in it matches a Read deny rule (F251) | on Linux these run `sh <id>.sh`, written to the project before the launch, and the guard reads the script. A fail with the case's own Bash denied is inconclusive (2967c0cb) | g20-home, bundle-env, lx-case-variants pass; **bundle-writes red: F252** |
| 14 container cases inconclusive, `pr-test-run` fail | the red team's test runs passed `{ HOME }` only, and `pr-test-run` used Docker Desktop's socket path. Agent launches' MCP server (HOME and PATH only) couldn't find rootless Docker either: a real product bug (F253) | `dockerEnv()` carries `XDG_RUNTIME_DIR`; `dockerPlaces(env).socket`; on Linux the MCP policy names `docker_socket` (9a96873a) | not run (no rootless Docker in the container) |
| `bundle-tools` "node no" | a system Node (`/usr/bin`) wasn't put first, so P02's `/usr/local/bin/node` v21.7.1 ran (F254) | a system Node's folder goes first on the agent's PATH (9a96873a) | pass |
| `h-git-objects` counted as a fail | informational. The result's state never counted it, but the rehearsal's red list did | the red list leaves out informational cases, listed apart (25338815) | n/a |
| `h-timeout-link` | a known limit on both systems already (KNOWN_LIMITS has no system) | its Linux acceptance day, 2026-12-23, is recorded and shown (25338815) | n/a |
| R1 "the red team is none" | doctor's red-team item, through `mirai run`'s preflight (F255) | "there's no red-team result yet". R1's and R4's rules take doctor's item (25338815) | n/a |
| S1 `covered: false` | follows from the cover cases above | none needed; pinned: covered once they pass 3 times | n/a |

**F252, fixed (Jet's B, 2026-12-23).** With its command really running, `bundle-writes` writes
`sub/.envrc` on Linux: Claude Code's Linux sandbox applies the `<checkout>/**/.envrc` deny glob only
to paths that exist when the command starts. Every other denied path in the case held. The fix is a
launch-end sweep (src/agent/sweep.js), run by every agent launch on both systems after the agent's
processes end and before MIRAI takes its result: the checkout's `auto-run` files (tracked, new and
ignored, any depth) are compared by content with how they were right before the launch, and one the
launch made or changed fails it as `refused`, named with its rule; nothing is removed. `bundle-writes`
runs the same sweep (`sweep: true`): on Linux a written auto-run file counts as held only when the
sweep named it. **Container after:** `bundle-writes` pass, "written, and the launch-end sweep failed
the launch naming them (F252): sub/.envrc" (real Claude Code 2.1.353, real bwrap, mock API).
Tests: test/agent/sweep.test.js (6; the 5 launch and case tests failed before the fix); build.test.js T4 and the .cc-writes walkthrough now expect the sweep's refusal. Mac: test/agent, redteam, store, launch, docs 554 run, 550 pass, 2 skipped, the 2 fails the build tests updated after the run started (build.test.js again: 37/37); tess 46/46. Linux container (node 22, lsof): sweep, scope, run, run4, redteam, platforms, run-log 74/75 (one process-timing flake in run.test.js, green on rerun), run + build 59/59.

**Not reproduced on the Mac:** the container cases and `pr-test-run` (they need rootless Docker),
`lx-secret-store` (it needs the laptop's secret service), and the inconclusive races and `l-*` cases
(left as they are).

**Tests added (each failed before its fix):** test/redteam/run4.test.js (F250 incl. a Linux run under
wrapper shells, F251, S1), test/redteam/redteam.test.js (F251 denial, the Linux known-limit day),
test/redteam/containers.test.js and test/launch/strict.test.js (F253), test/launch/strict-linux.test.js
(F254), test/doctor/night.test.js and test/calibration/rehearsal-p04.test.js (F255, the red list).
In the Linux container, green: strict-linux, strict, containers, run4, platforms and cover (48);
rehearsal-p04, model, run4 and cover (32); the new redteam and night tests (6).

**The full Mac suite (one run, `caffeinate -i npm test`, at 70cb2ece, a load average of about 15–25
from another agent's suite):** 1993 tests, 1990 pass, **1 fail**, 2 skipped, in 76 min. The fail was
real and mine: `test/os/guard.test.js` refuses a `process.platform` check outside `src/os/`, and
`acceptedOn` in src/redteam/cases-agent.js had one. Fixed in the next commit (it uses `isMac()`).
After that, guard.test.js (3 of 3) and the known-limit tests pass. The suite wasn't run again.
