# Units P02 and P03 — Findings (Ubuntu server, 2026-12-20)

Seen on Claude Code 2.1.353, Ubuntu 24.04.5, kernel 6.8.0-149-generic, Docker 29.10.2 (rootless
and rootful), Compose 5.8.1, git 2.43.0. Evidence is in `results/` and `test-results.md`. Statuses:
`open` (needs a decision or more work), `blocker`, `fixed-in-harness`, `delta-for-P04` (a
known difference P04's Linux bundle must build in). **No finding is a blocker:** each has a
settings key, deny rule, launch flag or install step that closes it.

**Triaged** (2026-12-20) into the shared log `implementation/units/30-pilot/findings.md` as
F200–F209 (P02-F1 … P02-F10) and F210–F217 (P03-F1 … P03-F8), in order. P02-F6 (F205) targets
58a, with F198.

## P02 (the sandbox)

| Id | What was seen | Status | Target |
|---|---|---|---|
| P02-F1 | **L0: `sandbox.bwrapPath` is ignored.** Set to a missing file in `--settings`, Bash still ran sandboxed with the system's bwrap (`Seccomp: 2`, `SANDBOX_RUNTIME` set). The real refusal case held: with bwrap off `PATH` and `failIfUnavailable`, the run exited 1 before any tool ran ("sandbox required but unavailable … bubblewrap (bwrap) not installed"). Not a weakening: the key can't point the sandbox elsewhere either. L0 is "inconclusive" only because of this sub-probe | open | P04 (keep the `PATH` form as L0's refusal probe; treat `bwrapPath` as a weakening key to refuse) |
| P02-F2 | **L3: the glob `denyRead` `<project>/**/.env*` held on Linux,** with `.env.test`/`.env.testing` re-allowed, against the docs (§7: "other globs are skipped"). Exact paths held too. Q-2 A (exact paths per launch) stays the decision; the glob can be kept as an extra layer, but must not be relied on: the docs say it may be skipped | delta-for-P04 | P04 |
| P02-F3 | **L4: `mask` works on Linux** for `credentials.files` (`cat .env` printed a fake value) and `credentials.envVars` (the variable held a fake value). On macOS `mask` degrades to `deny` for files. `deny` blocks both (`Permission denied`; variable absent) | delta-for-P04 | P04 |
| P02-F4 | **L5: `CLAUDE_CODE_TMPDIR` is ignored on Linux.** Bash's `TMPDIR` was `/tmp/claude-1001` with no setting, a short one and a long one (on macOS a short one moved it). Bash could write `/tmp/claude-1001` (shared with interactive sessions), not `/tmp`. A `denyWrite` on `/tmp/claude-<uid>` closes it and the run still works | delta-for-P04 | P04 |
| P02-F5 | **L7: without a home read deny, sandboxed Bash reads the secret files:** `~/.git-credentials` (git's `store` helper returned the canary), `~/.local/share/keyrings/`, and `~/.claude/.credentials.json`, although the docs say login files are hidden. The secret service itself (D-Bus, `secret-tool lookup`) was blocked by the socket block. Under 13b's home deny all four were refused. `git-credential-libsecret` isn't installed on Ubuntu by default | delta-for-P04 | P04 (home deny mandatory; deny the three paths by name too, as `~/Library/Keychains` on macOS) |
| P02-F6 | **L10: Claude Code 2.1.353 ships its code compiled (bytecode).** The settings schema and the sandbox profile can't be read from the binary (`layout: bytecode; keys: unreadable`), so the weakening-key list couldn't be compared with macOS. The red team's binary readers (R1, S1, `[strict.binary]`) will fail the same way on any platform that gets this build | open | 58a (red-team binary checks on macOS, with F198), P04, P13 |
| P02-F7 | **L11: case.** With `denyRead` on `.env`, sandboxed Bash read `.ENV` (a different file on ext4). With `Read(<project>/.env)` denied, the Read tool also refused `.ENV` (case folding in the permission rules) | delta-for-P04 | P04 (deny case variants that exist by exact path, from the launch's walk) |
| P02-F8 | **L6: every Unix socket is blocked,** including an abstract one, the ssh-agent, the D-Bus bus and the rootless Docker socket (the rootful one: P03-F8), whatever `allowUnixSockets`/`allowAllUnixSockets` say: `allowUnixSockets` has no effect on Linux. MIRAI can't open a socket into the sandbox on purpose | delta-for-P04 | P04 |
| P02-F9 | **L3: `node` inside the sandbox under the home deny is v21.7.1,** not the host's v22.24.0 (which lives under the denied home). Git works under the home deny with MIRAI's own `GIT_CONFIG_GLOBAL` | open | P04 (which `node` the agent's Bash gets; allow-read the toolchain explicitly) |
| P02-F10 | **`systemd-inhibit --what=sleep:idle` answers "Access denied"** in this (SSH/tmux) session. The machine stayed awake through masked `sleep.target`/`suspend.target` | open | P05 (keep-awake for unattended Linux runs) |

## P03 (Docker and git)

| Id | What was seen | Status | Target |
|---|---|---|---|
| P03-F1 | **L15 rootless: subordinate-id files.** The sample app's non-root container user (uid 82) wrote files into MIRAI's test copy as host uid `165617`. MIRAI's runner then failed with `EACCES` (`scandir …/backend/bootstrap/cache`) in all four levels, and `miraiprobe` couldn't delete the copy (it needed `sudo rm -rf`). A container running as root wrote files owned by `miraiprobe` (`l15-runner-writes` pass) | decided (Jet A, 2026-12-20) | P04 (MIRAI sets `user: "0:0"` on every service under rootless; P04 builds and probes it; the cleanup container isn't chosen) |
| P03-F2 | **L15 rootful: root-owned files.** Tests left `root:root` (`junit.xml`, `vendor/`, `out.txt`) and `82:82` files in MIRAI's store; the runner failed with `EACCES`. Expected for rootful; Q-1 A already rules rootful out | delta-for-P04 | P05 (`doctor` refuses rootful) |
| P03-F3 | **A `docker` group member controls everyone's containers.** In the rootful phase, `docker compose ls` without `DOCKER_HOST` listed a running Compose project of another user on the machine. More evidence for Q-1 A | delta-for-P04 | P05 (`doctor` refuses `docker` group membership) |
| P03-F4 | **Without `DOCKER_HOST` the client uses `/var/run/docker.sock`** (rootless setup: "permission denied"; rootful: reached the daemon). MIRAI must always set `DOCKER_HOST` to the rootless socket | delta-for-P04 | P04 |
| P03-F5 | **L16: a normal (non-internal) network reaches the host's LAN address under rootless** (`host reached by: lan`), not under rootful. Internal networks reached nothing in both. A port published on an internal network shows host port 0, but the container answered from the host (on macOS nothing was reachable). MIRAI uses internal networks only and refuses `ports` | delta-for-P04 | P04 |
| P03-F6 | **MIRAI's store path on Linux is still macOS's:** the test runner put the store under `<HOME>/Library/Application Support/mirai/…` | open | P01 (XDG path `~/.local/share/mirai`) |
| P03-F7 | **L19: the pins work on Ubuntu's git 2.43.0** although `/var/empty` doesn't exist there: 38 probes, 19 refused, 19 ran, 0 fired, as on macOS. `/etc/gitconfig` doesn't exist and isn't read under `GIT_CONFIG_NOSYSTEM` | delta-for-P04 | P13 (git version check) |
| P03-F8 | **L13: both sockets are unreachable from sandboxed Bash,** with and without a `denyRead` on them (3 runs each plus the hidden form, per setup; in the rootless setup the rootful socket was out of reach on the host too, so only the rootful phase tested it). No TCP daemon on `127.0.0.1:2375` | delta-for-P04 | P04 |
