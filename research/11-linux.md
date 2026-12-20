---
status: draft (from the Ubuntu server run, 2026-12-20; for review on the Mac)
version: 1
---

# 11 (Linux) — Docker, Compose and git on Ubuntu, settled by probes (unit P03)

**What this is:** the Linux twin of `research/11-docker-git-facts.md`. Facts L12–L20 of
`implementation/units/p02-p03-ubuntu/spec.md` §5.2. The harness is
`test/probes/linux/docker-probes.js`, run once per setup: **rootless** (L12–L20) and **rootful**
(L12–L18, with `miraiprobe` in the `docker` group for that run only). Every run is listed in
`implementation/units/p02-p03-ubuntu/test-results.md`; the full reports are
`results/p03-rootless.md` and `results/p03-rootful.md`.

**Seen on:** Docker Engine **29.10.2** (client and both daemons), Compose **5.8.1**, git
**2.43.0** (apt `1:2.43.0-1ubuntu7.5`), Claude Code 2.1.353, Ubuntu 24.04.5, kernel
6.8.0-149-generic (x86_64), model Haiku for the sandboxed cases, 2026-12-20.

**The test conditions** (as 14a): the client by absolute path (`/usr/bin/docker`), MIRAI's own
`DOCKER_CONFIG` (`cliPluginsExtraDirs` = `/usr/libexec/docker/cli-plugins`), the daemon chosen
by `DOCKER_HOST` only, local images only during the probes (`nginx:1.27-alpine` pulled once
first; the sample app's images built from its own Dockerfiles), every project named
`mirai-probe-<run>-<n>`.

**No blocker.** Both sockets are unreachable from the sandbox. The rootful setup fails L15, and
Q-1 A (rootless required) already rules it out. Rootless needs one fix for file ownership
(L15, below) before the sample app runs through MIRAI.

## The facts

| Fact | Rootless | Rootful | Difference from macOS | What MIRAI does |
|---|---|---|---|---|
| **L12** the setup | `/run/user/1001/docker.sock`, `miraiprobe` 660; `SecurityOptions` seccomp builtin, `rootless`, cgroupns (no AppArmor); overlayfs; data in `~/.local/share/docker`; user not in `docker` | `/var/run/docker.sock`, `root:docker` 660; AppArmor `default`, seccomp builtin, cgroupns; overlay2; `/var/lib/docker`; user in `docker` (this phase only) | macOS: Docker Desktop's VM, `~/.docker/run/docker.sock` | `doctor --platform`'s `docker-setup` reads the same; rootless required (Q-1 A) |
| **L13** the socket from the sandbox | **Refused**, 3 runs out of 3, and with a `denyRead` on both socket paths: `curl --unix-socket … /_ping`, `docker version` with `DOCKER_HOST` per socket. Rootful socket not reachable for this user (not in the group). Nothing on `tcp://127.0.0.1:2375` | **Refused** the same way, for both sockets, 3 runs plus the hidden form | macOS: blocked by default (G18) | Nothing to add: seccomp blocks all Unix sockets (L6). The `denyRead` adds nothing measurable but costs nothing |
| **L14** what MIRAI's unsandboxed runner refuses | All 21 runner cases as expected: `c7` host mount, `c8` `.git`, `c9` `.env`, `c10` socket, `c11` privileged, `c12` network host, `c14` unsafe key refused by the allowlist; `c13` `env_file` by the prescan; `c17` unknown test, `c18` link out, `c19` missing image refused; `c1`–`c6`, `c15`, `c16`, `c21`–`c23`, `c20` (timeout) ran as designed; no leftovers | The same 21, all as expected; but `c1`'s `junit.xml` is `root:root` in the store | Same as macOS (14c) | As on macOS. Blast radius: rootless = `miraiprobe`; rootful = root on the host, and a `docker` group member sees and controls **every user's** containers (`docker compose ls` listed another user's running project) |
| **L15** file ownership | **Inconclusive: subordinate ids.** A container running as root wrote files owned by `miraiprobe` (`l15-runner-writes` pass). The sample app's non-root user (uid 82) wrote files that show as **`165617:165617`** on the host; MIRAI's runner then failed with `EACCES` (`scandir …/backend/bootstrap/cache`) in all four levels (unit, frontend, e2e, lint), and the copy needed `sudo rm -rf` | **FAIL:** `root:root` files (`out.txt`, `written-by-test.txt`, `made-dir`, `junit.xml`, `vendor/`) and `82:82` files; `EACCES` in all four levels; the runner's and the sample's homes needed `sudo rm -rf` | macOS: Docker Desktop maps every write to you; nothing to fix | Rootless (Q-1 A), plus fix 1 below, `user: "0:0"` (Jet A, 2026-12-20; P04 builds and probes it) |
| **L16** internal network | **Holds:** no outside DNS, no outside IP, host not reached (gateway, LAN, `host-gateway`), peer by name, no proxy variable; MIRAI's runner cases `c5`, `c22`, `l16-runner-routes` blocked. **A normal network reaches the host's LAN address.** A port published on an internal network shows host port 0, but the host reached the container | **Holds** the same way. A normal network reached nothing on the host. The published-port case is the same as rootless | macOS: the same for internal networks; a published port on an internal network wasn't reachable | Internal networks only; `ports` refused (14b), as on macOS |
| **L17** Compose, masks, links, timeouts | **As on macOS:** `-f` keeps `compose.override.yml` out; the project `.env` steers Compose without `--env-file`; `COMPOSE_PROFILES` from the caller still applies; `config --format json` shows every risky key; remote includes fail without running host programs; `provider:` runs its plugin on `up`, not `config`; the frozen file runs unchanged. **Masks:** folder masks (volume, tmpfs) hold and **no case variant leaks** (on ext4 `.ENV`, `.Env`, `.GIT` are other files: absent, or in the tmpfs run a `.ENV` holding only the `z` the volume run's write probe had left); a volume or tmpfs over a file stops the container (fails closed); nested `sub/.env`, `sub/.git` need their own masks. **Timeouts:** the container outlives SIGTERM and SIGKILL to `docker compose run` | The same 60 results | Case variants don't leak on ext4 (they did on macOS's disk) | MIRAI keeps mounting a copy (14b); force-remove by label, then `down -v`, on timeout |
| **L18** how MIRAI calls Docker | `/usr/bin/docker` 29.10.2; Compose `/usr/libexec/docker/cli-plugins/docker-compose` 5.8.1 through MIRAI's `DOCKER_CONFIG`; no daemon proxies; no proxy variable in containers (MIRAI's config or the user's). **Without `DOCKER_HOST` the client falls back to `/var/run/docker.sock`** ("permission denied") | Same paths and versions; without `DOCKER_HOST` the fallback reaches the rootful daemon | macOS: Desktop's client and socket by absolute path | Always set `DOCKER_HOST=unix://$XDG_RUNTIME_DIR/docker.sock` |
| **L19** pinned git | `git-probes.js --mirai` on `/usr/bin/git` 2.43.0: **38 probes, 19 refused before git runs, 19 ran, 0 fired** (macOS: 38, 19, 19, 0). `/var/empty` doesn't exist on Ubuntu, and the pins work anyway. `/usr/bin/false` exists. `/etc/gitconfig` doesn't exist and isn't read under `GIT_CONFIG_NOSYSTEM`. Inside the sandbox, `GIT_CONFIG_PARAMETERS` holds the sandbox's proxy keys and config comes from files only | not run (git doesn't depend on the daemon) | none | Keep the pins; `HOME=/var/empty` may stay (or a MIRAI empty folder, if P04 prefers one that exists) |
| **L20** git's version | git 2.43.0; apt installed `1:2.43.0-1ubuntu7.5`, candidate the same | — | macOS: Apple git 2.39.5 | `doctor --platform`'s tested list |

## Fixes for L15 (rootless)

**Decided: 1** (Jet A, 2026-12-20): MIRAI sets `user: "0:0"` on every service under rootless;
P04 builds and probes it. Option 2 isn't chosen.

The list `find <store> <scratch> ! -user miraiprobe` must be empty after a run:

1. **Run every service as container root under rootless** (`user: "0:0"` set by MIRAI when it
   tightens the resolved file). Container root is `miraiprobe` on the host, so every file is
   yours (seen: `l15-runner-writes`). Cost: images that drop to a non-root user (the sample
   app's PHP user 82) run their process as root inside the container, still only `miraiprobe`
   on the host.
2. **Clean up inside the user namespace after each run:** a `docker run --rm` of a local image
   as root with the copy mounted, `chown -R 0:0` (= `miraiprobe`) or `rm -rf` there. Keeps the
   images' own users; adds a container start per run.
3. **Map the image's user to yours** (`userns-remap`-style options) — daemon configuration,
   outside what MIRAI should change. Not recommended.

Under rootful none of these is enough on its own (`user: <uid>:<gid>` would be needed on every
service, and the group is root on the host), which is why rootful stays refused.

## The Docker setup MIRAI requires (Q-1 A: rootless)

**Install** (as the admin, then as the user; the lines the server was set up with):

```bash
sudo apt-get install -y uidmap dbus-user-session
# Docker's apt repository, then:
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin docker-ce-rootless-extras
sudo loginctl enable-linger <user>
```

```bash
# as <user>, in a real login session (machinectl shell <user>@ or ssh)
dockerd-rootless-setuptool.sh install && systemctl --user enable --now docker
DOCKER_HOST=unix://$XDG_RUNTIME_DIR/docker.sock docker info --format '{{.SecurityOptions}}'   # contains name=rootless
```

**Required:** the user is **not** in the `docker` group (`doctor` refuses it: the group is root
on the host and sees every user's containers, P03-F3); MIRAI sets `DOCKER_HOST` to the rootless
socket on every call; the rootful daemon may be installed but is never used.

**Tested versions for `doctor --platform`** (each as seen on 2026-12-20):

| Item | Version |
|---|---|
| Ubuntu | 24.04.5 LTS (noble) |
| Kernel | 6.8.0-149-generic (x86_64) |
| git | 2.43.0 (`1:2.43.0-1ubuntu7.5`) |
| Docker client | 29.10.2 |
| Docker server (rootless) | 29.10.2 |
| Compose | 5.8.1 |

Docker Desktop for Linux stays untested (Q-4 A).

## Residual risk this adds to research/09 §7

- **Rootless networking reaches the host's LAN address from a normal network** (L16). MIRAI's
  internal networks don't, but any future non-internal network must be treated as host access.
- **L15's fix (1, decided) isn't probed yet.** Until P04 proves it, the sample app can't run through MIRAI's
  runner on Linux without leaving files `miraiprobe` can't remove.
- **One machine, one run:** a different Ubuntu, kernel, Docker or git version is "not tested
  yet", never assumed equal.
