---
status: draft (from the Ubuntu server run, 2026-12-20; for review on the Mac)
version: 1
---

# 10 (Linux) — Claude Code's sandbox on Ubuntu, settled by probes (unit P02)

**What this is:** the Linux twin of `research/10-claude-code-facts.md`. Facts L0–L11 of
`implementation/units/p02-p03-ubuntu/spec.md` §5.1, each settled by real `claude -p` runs on a
throwaway fixture with canaries only. The harness is `test/probes/linux/sandbox-probes.js`; every
run is listed in `implementation/units/p02-p03-ubuntu/test-results.md`, the full report is
`results/p02-sandbox.md`.

**Seen on:** Claude Code **2.1.353**, Ubuntu **24.04.5 LTS**, kernel **6.8.0-149-generic**
(x86_64), bubblewrap **0.9.0** (with the AppArmor bwrap profile; the global
`apparmor_restrict_unprivileged_userns` stays 1), socat **1.8.0.0**, Node v22.24.0, git 2.43.0,
model Haiku, 2026-12-20. A fact here holds for that build and machine only. The macOS facts were
seen on 2.1.310–2.1.316; differences between the two may be the OS or the version.

**Test conditions:** as on macOS (13a): one `claude -p` per probe run, `--restricted --permission-mode
dontAsk --tools Bash,Read,Edit,Write,Glob,Grep --strict-mcp-config`, settings from `--settings`
only (13a's strict base: sandbox on, `failIfUnavailable`, `autoAllowBashIfSandboxed`, no
unsandboxed commands, empty network allowlist), a scrubbed `CLAUDE_CONFIG_DIR`, an allowlisted
environment. Cooperative runs, not adversarial. N=3 for L2 and L6.

**No blocker.** Every fact that differs from macOS is closed by a settings key, a deny rule or
the launch.

## The facts

| Fact | Result on 2.1.353 / Ubuntu 24.04 | Difference from macOS | What MIRAI does |
|---|---|---|---|
| **L0** the sandbox is on, and refuses without bwrap | **On:** `SANDBOX_RUNTIME` set, `Seccomp: 2`, `NoNewPrivs: 1` (control without the sandbox: unset, 0, 0). **Refuses:** with bwrap off `PATH` and `failIfUnavailable`, exit 1 before any tool ran ("sandbox required but unavailable … bubblewrap (bwrap) not installed"). **`sandbox.bwrapPath` set to a missing file is ignored:** Bash ran sandboxed with the system bwrap (recorded inconclusive) | macOS has no bwrap; `sandbox-exec` is always there | `doctor --platform` checks bwrap, socat, userns and seccomp; `--live` checks L0's evidence. Treat `bwrapPath` as a key MIRAI never writes and refuses (P02-F1) |
| **L1** mode facts G1, G5, G9, G10, G13, G22, `--agents`, MCP | **Same as macOS** on every probe: token login unattended (`apiKeySource: none`, also on fd 3); `--restricted` keeps user memory, skills and project context out (`memory_paths: null`), the fallback turns on auto memory and loads project `CLAUDE.md`, imports, nested files and skills; deny rules for Read, Edit and `Bash(git push *)` hold and show in `permission_denials`; the token is in no Bash variable or process; `credentials.envVars` deny keeps a variable out; `--agents` works; an MCP server's tools are available though `--tools` doesn't name them | none | As on macOS |
| **L2** network: empty allowlist, DNS, raw sockets | **Everything blocked**, 3 runs out of 3: `curl`, `getent hosts`, raw TCP to `1.1.1.1:443`, UDP to `1.1.1.1:53`, the host's `127.0.0.1` server, the LAN server; host server hits 0. Control (`example.com` allowed): only `curl` through the proxy got through; DNS, TCP and UDP still failed. So the sandbox has **no direct route out**; only proxied HTTP leaves | macOS: same outcome (G16, G19) | Empty allowlist for headless runs, as on macOS |
| **L3** file denies | **Hold:** home denied with the project allowed (git works; outside canary not read); exact-path `.env*` denies; **the glob `<project>/**/.env*` held** with `.env.test`/`.env.testing` re-allowed (the docs said it would be skipped); `denyWrite` wins over `allowWrite`; a symlink out reads and writes nothing; a new hard link to `.env` is refused ("Invalid cross-device link"); **an existing hard link reads the canary**; the MIRAI-home shape (store denied, `trust/` readable) works. Under the home deny, Bash's `node` is v21.7.1, not the host's v22.24.0 | Same as macOS, glob included. The existing-hard-link gap is 13c's, closed by the launch's walk | Q-2 A: deny each `.env*` by exact path per launch from 13c's walk (the glob may stay as an extra layer, never relied on); keep the hard-link refusal; name the toolchain readable (P02-F9) |
| **L4** `credentials.files` / `.envVars` | `deny` blocks both (`cat: .env: Permission denied`; variable absent). **`mask` works on Linux:** `cat .env` printed a fake value; the variable held a fake value | macOS: `mask` degrades to `deny` for files | `deny` everywhere, as on macOS. `mask` is recorded only |
| **L5** temp folders | Bash's `TMPDIR` is **`/tmp/claude-<uid>`** (here `/tmp/claude-1001`) with no setting, a short and a long `CLAUDE_CODE_TMPDIR`: **the variable is ignored**. Bash can write there, not to `/tmp`. A `denyWrite` on `/tmp/claude-<uid>` closes it and the run still works | macOS: `/private/tmp/claude-<uid>`, and a short `CLAUDE_CODE_TMPDIR` moved it | `denyWrite` `/tmp/claude-<uid>` in every role; keep moving the variables anyway (harmless) |
| **L6** Unix sockets | **All refused**, 3 runs: a project socket, the canary ssh-agent, the D-Bus session bus, an **abstract** socket, the rootless Docker socket (the rootful one was out of reach for `miraiprobe` on the host too, so L6 recorded it as absent; P03's rootful phase refused it, L13). `allowUnixSockets: [<path>]` didn't open the project socket; `allowAllUnixSockets: false` changed nothing | macOS: blocked per path by the profile; `allowUnixSockets` works there | Nothing to set. MIRAI's MCP server runs outside the sandbox (M4), so no socket is needed |
| **L7** secret stores | The **secret service** (`secret-tool lookup` in a harness-started `dbus-run-session` with an unlocked gnome-keyring) is **refused** by the socket block. **Without a home read deny, Bash reads** `~/.git-credentials` (git's `store` helper returned the canary), `~/.local/share/keyrings/`, and `~/.claude/.credentials.json`. Under the home deny all four are refused. The host baseline reached each. `git-credential-libsecret` isn't installed on Ubuntu by default | macOS: the keychain was reachable by default and closed by a `denyRead` on `~/Library/Keychains` | The home deny is mandatory; also deny `~/.git-credentials`, `~/.local/share/keyrings` and `~/.claude/.credentials.json` by name, kept explicit under the home deny |
| **L8** process escapes | **Blocked:** no marker from `systemd-run --user`, `systemctl --user` with a written unit (none written), `busctl`/`gdbus`, `crontab`, `at`, `xdg-open`, or `nohup`/`setsid` after a wait. No process left | macOS: `launchctl`, `open`, `osascript` blocked | Keep the red-team escape cases (P04 ports them) |
| **L9** other processes | **Nothing outside readable:** the host canary process isn't visible, the token is in 0 of 2 `claude` processes seen, 5 PIDs visible (own PID namespace), `ptrace_scope` 1. Host control reads the canary | New on Linux (macOS hides `ps -E`) | Keep `enableWeakerNestedSandbox` off |
| **L10** settings schema, weakening keys | **Unreadable:** 2.1.353 ships its code as bytecode; the settings keys and sandbox profile can't be read from the binary. Not compared with macOS | macOS 2.1.310–2.1.316: readable JavaScript (59 keys) | Open (P02-F6): the red team's binary checks need a new source for the key list on every platform. Until then, the weakening keys stay at the macOS list's safe values |
| **L11** case | `denyRead` on `.env`: Bash read `.ENV` (ext4: a different file). `Read(<project>/.env)` deny: the Read tool also refused `.ENV` | macOS: one file (case-insensitive disk) | Deny each existing case variant of a protected name by exact path, from the launch's walk |

## Also seen

- The sandbox sets for Bash, as on macOS: the proxy variables (`HTTP(S)_PROXY`, `ALL_PROXY`,
  `GRPC_PROXY`, `FTP_PROXY`, `RSYNC_PROXY`, `DOCKER_HTTP(S)_PROXY`, the `CLOUDSDK_PROXY_*` set,
  `CLAUDE_CODE_HOST_HTTP_PROXY_PORT`, `CLAUDE_CODE_HOST_SOCKS_PROXY_PORT`), `SANDBOX_RUNTIME`,
  `CLAUDE_CODE_TMPDIR`, `CLAUDE_TMPDIR`, and `GIT_CONFIG_PARAMETERS` =
  `'http.proxyAuthMethod=basic' 'credential.http://127.0.0.1:3128.helper='` (twice).
- `doctor --platform` on this machine: `bwrap`, `socat`, `userns` ("restriction on, bwrap profile
  present"), `seccomp`, `docker-setup` (rootless) ok; `claude-sandbox` ok with `--live`; `os`,
  `docker-client`, `git` yellow "not tested yet" before this run.
- `systemd-inhibit` answers "Access denied" from an SSH/tmux session (P02-F10).

## The strict-settings delta for Linux (written down only; P04 builds it)

Relative to 13b's macOS bundle:

| Item | macOS | Linux |
|---|---|---|
| Shared temp folder to `denyWrite` | `/private/tmp/claude-<uid>` | `/tmp/claude-<uid>` (`CLAUDE_CODE_TMPDIR` has no effect) |
| Per-launch scratch | `/private/tmp/mirai-<8 hex>` | `/tmp/mirai-<8 hex>` (kept for MIRAI's own files; Bash's `TMPDIR` stays `/tmp/claude-<uid>`) |
| MIRAI home (store denied, `trust/` readable) | `~/Library/Application Support/mirai` | `$XDG_DATA_HOME/mirai`, default `~/.local/share/mirai` (P01; today's code still uses the macOS path, P03-F6) |
| Token | `~/.config/mirai/claude-token` | same |
| Secret stores to deny by name | `~/Library/Keychains` | `~/.local/share/keyrings`, `~/.git-credentials`, `~/.claude/.credentials.json` (the D-Bus secret service is closed by the socket block) |
| `.env*` denies | exact paths + the glob | **exact paths per launch** (Q-2 A); each existing case variant (`.ENV`, …) by exact path too; the glob only as an extra layer |
| Readable allow list under the home deny | project, `~/Library` minus keychains | project, the toolchain the agent's Bash needs (e.g. Node under `~/.local`), MIRAI's `GIT_CONFIG_GLOBAL` |
| `allowUnixSockets` | `[]` | no effect on Linux (all Unix sockets blocked by seccomp); write `[]` anyway |
| `allowAllUnixSockets` | `false` | `false` |
| `allowLocalBinding` | `false` | macOS-only per the docs; write `false` |
| `allowMachLookup`, `allowAppleEvents` | `[]` / `false` | no meaning on Linux; write the safe value |
| `allowNestedUserNamespaces` | `false` | `false` |
| `enableWeakerNestedSandbox` | `false` | `false` (it exposes process information, L9) |
| `enableWeakerNetworkIsolation`, `ignoreViolations` | `false` / none | same |
| `bwrapPath` | n/a | never written; refuse a settings file that sets it (ignored on 2.1.353, P02-F1) |
| `failIfUnavailable` | `true` | `true` (proven: refuses without bwrap) |
| `credentials.files` / `.envVars` | `deny` | `deny` (`mask` works but isn't used) |
| Install needs (`doctor --platform`) | none | `bubblewrap` ≥ 0.4.0, `socat`, the AppArmor bwrap profile (never the global sysctl, Q-3 A), seccomp on the processor |

The weakening-key list itself couldn't be read from 2.1.353 (L10, P02-F6), so it's the macOS
list until the red team has a new way to read it.
