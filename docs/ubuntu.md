# MIRAI on Ubuntu (unit P01+P04)

MIRAI runs on Ubuntu 24.04 as well as on macOS. This page is the short version: what the machine
needs, where MIRAI keeps its files, and what differs. The full install chapter (joining a team,
the session server) comes with unit P05; Windows through WSL with P06. Part 4 of unit P01+P04
proves these steps end to end on a real laptop; until then they are as measured by units P02 and
P03 (`research/10-linux.md`, `research/11-linux.md`).

## What the machine needs

- **Ubuntu 24.04**, not under WSL. `mirai doctor` names the system on its first line and says
  whether it is supported.
- **Node 22 or 24**, the one you run MIRAI with. Agents' Bash gets the same Node (its install
  folder is named readable even inside your home, which agents can't read).
- **Claude Code's sandbox:** `bubblewrap` and `socat` (`sudo apt-get install bubblewrap socat`),
  user namespaces allowed, seccomp on. `mirai doctor` checks each.
- **Docker, rootless:** Docker Engine with its rootless setup (`docker-ce-rootless-extras`), the
  client at `/usr/bin/docker`, Compose at `/usr/libexec/docker/cli-plugins`. MIRAI always talks to
  `$XDG_RUNTIME_DIR/docker.sock` and never to `/var/run/docker.sock`; without `XDG_RUNTIME_DIR`
  (log in to a normal session) a test run is refused. Under rootless Docker every service of a test
  run runs as `0:0`: container root is you on the host, so files a test writes stay yours.
- **For the red team:** `dbus-daemon`, `gnome-keyring` and `libsecret-tools` (the secret-service
  canary), and `lsof`.

## Where MIRAI keeps its files

- **The store:** `~/.local/share/mirai`, or `$XDG_DATA_HOME/mirai` when that is set to an absolute
  folder of yours that only you can write, outside every git checkout. With both a default store and
  one under `$XDG_DATA_HOME`, MIRAI refuses until one is gone. Folders are 0700, files 0600.
- **Your key and token:** `~/.config/mirai`, as on macOS.
- **Agents' scratch folders:** `/tmp/mirai-<8 hex>`; a checkout may not be inside `/tmp`.

## What differs from macOS

- The red team runs each system's own cases: see "On Linux" in [red-team.md](red-team.md). A
  result earned on a Mac says nothing for a Linux machine, and the other way round: each machine
  earns its own.
- Your sessions' red team (`--sessions`) and the session server are macOS-only until P05.
- Running MIRAI's own tests on Linux: set `TMPDIR` to a folder outside `/tmp` (the tests make
  their checkouts in the temp folder; CI uses the runner's).
