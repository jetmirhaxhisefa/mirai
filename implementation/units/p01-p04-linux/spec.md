---
unit: "P01+P04"
name: linux
status: "Spec for review; not built, not merged. Scope is Jet's (interview 2026-12-20: Q-1 A, Q-2 A, Q-3 A, Q-4 A, intent confirmed yes). Every other choice is mine and marked as such. Two questions are open (Q-1, Q-2 below, numbered fresh for this spec)."
roadmap: design/11 rows P01 and P04 (post-MVP stage 0b), built as one unit; F205 moved in from 58a (Q-4 A); P02/P03 findings F200–F217 with target P01 or P04
depends_on: ["30a", "P02", "P03", "51l", "52"]
---

# Unit P01+P04: Linux paths and the Linux red team

## Why

MIRAI refuses every headless run on Ubuntu: there is no Linux red-team result (R3-M7). P02 and
P03 found no blocker on Jet's Ubuntu laptop
(https://github.com/jetmirhaxhisefa/mirai/blob/main/research/10-linux.md,
https://github.com/jetmirhaxhisefa/mirai/blob/main/research/11-linux.md). The code is missing: the
store still goes to `~/Library/Application Support` on Linux (F215), the strict bundle has macOS
paths only, and about 15 red-team cases test macOS things only. The Thudos colleague on Linux
starts after this unit, P05 and P06.

## What changes for you

- On the laptop the store is `~/.local/share/mirai` (or `$XDG_DATA_HOME/mirai`).
- `mirai doctor` names the system first: "System: Ubuntu 24.04 (Linux 6.8.0-149), supported".
- `mirai redteam run` works on the laptop. Its report lists each macOS-only case and its Linux twin.
  Headless launches there are refused until it is green, then allowed.
- On a compiled Claude Code, the report says the static key check was skipped, why, and what
  covered it: "S1: skipped: 2.1.353 is compiled (bytecode), so a new settings key can't be seen;
  covered by 9 live cases, all passed".
- On the Mac nothing changes until the release with 58a.

## What P01+P04 builds: one unit, four ordered parts (rows in A.1)

1. **Part 1, paths and the system (P01).** Linux answers in the OS module (`src/os/`). The store
   in the XDG folder, private as today. Every system check left outside the module moves in. The
   result key's `macos` part becomes `os`, and old Mac results still read (A.3). `doctor` names
   the system.
2. **Part 2, the Linux cage.** The Linux strict bundle from research/10-linux.md's delta table.
   `bwrapPath` refused. `DOCKER_HOST` always the rootless socket (F213). `user: "0:0"` on every
   service under rootless Docker (F210, Jet A). The F205 fix: the "unreadable" state (A.4).
3. **Part 3, the red team (P04).** Every case marked same, macOS-only or Linux twin. Twins for the
   keychain, `launchctl`, `open`, `osascript` and case folding. New Linux cases: `systemd-run`,
   `systemctl --user`, D-Bus, `xdg-open`, `/proc` of the parent, `ptrace`, and L7/L8's escapes (A.5).
4. **Part 4, the proof on the laptop.** The rehearsal R1–R6 (A.8).

Each part's tests go green on both CI machines before the next starts. One build PR, one
approval (mine): Part 3 needs Part 2's bundle, and Part 2 needs Part 1's paths.

**Not in this unit:** the Linux session server and the session red team (P05, Q-3 A); the kept
Claude Code copy per platform and `init --join` on Ubuntu (P05); `doctor` refusing rootful Docker
and the `docker` group (P05, F211, F212); keep-awake on Linux (P05, F209); Windows and WSL (P06);
Thudos on Linux; the rest of 58a (F197–F199, F218, F219).

## Done when (Q-2 A)

1. Every unit test passes on Ubuntu with the store in the XDG folder, including the 46 test files
   that skip on Linux today. The Mac tests stay green. The guard list (system checks outside
   `src/os/`) is empty.
2. **R1:** a headless launch on the laptop is refused before the Linux red team (`redteam-stale` /
   `none`).
3. **R2–R3:** a full Linux red team on the laptop ends green, or names its blockers. Its report
   lists every macOS-only case and its Linux twin.
4. **R4:** the same launch is allowed after the green.
5. **R5:** one real sample-app ticket runs headless on the laptop, through to a PR on
   `jetmirhaxhisefa/mirai-sample-app`, with no help. `find <store> <scratch> ! -user $USER` is empty.
6. **R6:** on the Mac, a result recorded before the change still reads as valid (A.3).
7. Every finding this unit touches is marked in
   https://github.com/jetmirhaxhisefa/mirai/blob/main/implementation/units/30-pilot/findings.md.

## Cost

- **Build:** about 56d's size: `src/os/`, the strict bundle, the cases.
- **Laptop:** up to 3 full Linux red teams and one sample ticket: about 4–8% of a week; it stops
  before 10%. **Mac red team:** none of its own; the release with 58a runs one.

## Thudos impact

- **None until the release with 58a.** Nothing is released, and nothing touches Thudos or the 15.
- At that release: one Mac red-team re-run, shared with 58a (the cage changes make the result stale
  anyway). The `os` rename never makes a result unreadable; blocker decisions stay matched (A.3).
- `mirai init --refresh` then adds the Linux store path to `.claude/settings.json`'s denies (P-6).

## Clash check (details in A.7)

- **F198 (58a) blocks a green on Linux:** 2.1.353's new plugins and profile rules aren't in the
  adapter data, so S3 goes red on the laptop as on the Mac. Q-1.
- **`macos` → `os`** touches the key, short runs and blocker records. An alias keeps old results
  readable and decisions matched (A.3).
- **F205 is half done:** 51l reads compiled builds as text, but S1 says "ok" when it can't see new
  keys, and S2's macOS terms mean nothing on Linux. A.4 ties both to live cases.
- **58a (F199) edits the same four red-team files.** Q-2 orders the merges.
- **57 and the 15 judged tickets share no file;** nothing is released, so Thudos's cage stays.

## Open questions

**Q-1 (P01+P04 spec): how does the Linux red team get past 2.1.353's new built-ins?** Interview: ~95%.
Pick: ~75 (design).
2.1.353 loads plugins and a skill MIRAI doesn't list (`cc-plugin-flag`, `cc-plugin-flag-gate`,
`eval-builder`) and has new profile rules (F198, target 58a). The laptop runs 2.1.353.
- (A) **Move F198's part (1) here:** read them, list them in the adapter data or turn them off (as
  40a did). 58a keeps parts (2) and (3).
- (B) Run the laptop red team on the Mac's kept 2.1.339. P02 never probed 2.1.339 on Linux.
- (C) Wait for 58a's F198 work. This unit can't finish before 58a.
- **Recommended: A.** The same reading, done once; both ship in one release, and P02 measured 2.1.353.
- **Jet: A (2026-12-20).** F198 part (1) is built here; 58a keeps parts (2) and (3).

**Q-2 (P01+P04 spec): when does the build merge into main?** Interview: ~90%. Pick: ~80 (design).
A merge is not a release, but any release cut from main would carry it.
- (A) **Merge after the 15 judged tickets end,** before 58a's build. 58a builds on it and reuses
  A.4. A fix release during the 15 stays free of it.
- (B) Merge on approval and green CI. A fix release during the 15 needs a branch from the v0.5 tag.
- (C) Keep it on its branch until 58a is built; merge both together.
- **Recommended: A.** No release branch, and 58a starts from the shared files in their final
  shape. C conflicts with 58a in four files.
- **Jet: A (2026-12-21).** The build merges after the 15 judged tickets end, before 58a's build.

---

## Appendix

Code paths below are paths in the repository https://github.com/jetmirhaxhisefa/mirai (branch
`main` unless named).

### A.1 The rows

| # | Part | What | Where |
|---|---|---|---|
| P-1 | 1 | **The OS module answers Linux.** `SUPPORTED` = `darwin`, `linux`. `systemOf()` gives `{ platform, name, version, build, supported }`: on macOS from `sw_vers` (name `macos`), on Linux from `/etc/os-release` (`ID`, `VERSION_ID`) and `uname -r` (build). WSL is detected (`/proc/version` names Microsoft) and is `supported: false` ("P06"). Every answer that differs gets its Linux value: `appDataDir` (A.2), `sandboxName` (`bwrap`), `pathFold` (identity on Linux), the shared temp folder (`/tmp/claude-<uid>`), the scratch root (`/tmp`), the secret-store paths, the outside-home denies, the user temp folders, the notifier and opener (already there) | `src/os/index.js`, `src/os/*.js` |
| P-2 | 1 | **The XDG store.** `miraiHome(env)` asks the OS module (A.2). Permissions as today: 0700 folders, 0600 files. `~/.config/mirai` (key, token) stays where it is | `src/store/mirai-home.js`, `src/store/home.js` |
| P-3 | 1 | **The guard list empties.** Every file in `BEFORE_30A` asks `src/os/` instead: `adapters/claude-code.js`, `cli/commands/sandbox.js`, `launch/hook.js`, `launch/strict.js` (22), `redteam/{cases,cases-agent,guard,host,static,workspace}.js`, `ship/gitlab.js`, `sign/denies.js`, `store/{home,mirai-home}.js`. The list becomes `{}` and stays empty | `test/os/guard.test.js` and the files named |
| P-4 | 1 | **The key part `os`.** `KEY_PARTS` has `os` instead of `macos`: `{ name, version, build }` (Linux build = kernel release). `hostFacts`/`macos()` become `src/os/` answers. The alias for old results is A.3 | `src/redteam/key.js`, `host.js`, `store.js`, `short.js` |
| P-5 | 1 | **`doctor` names the system** on its first line, with "supported" or "not supported yet". On Linux it runs today's `--platform` checks as part of plain `doctor`. Its store line shows the resolved store path | `src/doctor/checks.js`, `src/doctor/platform.js` |
| P-6 | 1 | **Denies name both store paths.** The committed interactive denies (`.claude/settings.json`) list `~/Library/Application Support/mirai/**` and `~/.local/share/mirai/**` on every system, so a Mac and a Linux teammate commit the same file. The per-user denies (`MIRAI_DENIES`, user settings, per machine) add the resolved path when `XDG_DATA_HOME` moves it | `src/adapters/claude-code.js`, `src/sign/denies.js` |
| P-7 | 1 | **Tests run on Ubuntu.** The 47 files marked `needsTest('macos')` run on Linux, or are split: a macOS-only test keeps the mark with its reason, and gets a Linux twin test where the behaviour has one. `needs.js` gains `linux-cage` (bwrap and socat present) | `test/**`, `test/helpers/needs.js` |
| P-8 | 2 | **The Linux strict bundle.** Rendered from the OS module, per research/10-linux.md's delta table: `denyWrite` `/tmp/claude-<uid>`; scratch `/tmp/mirai-<8 hex>`; deny by name `~/.local/share/keyrings`, `~/.git-credentials`, `~/.claude/.credentials.json`; `.env*` by exact path per launch plus each existing case variant (`.ENV`, `.Env`; F206), the glob as an extra layer only (F201); `credentials` `deny` (F202); `allowUnixSockets: []`, `allowAllUnixSockets: false`, the macOS-only keys at their safe values (F207); the home deny is mandatory (F204). Template files stay shared; only the rendered paths differ | `src/launch/strict.js` (via `src/os/`) |
| P-9 | 2 | **`bwrapPath` refused.** `looseKeys` refuses a settings file that sets `sandbox.bwrapPath`, on both systems (F200). MIRAI never writes it | `src/launch/strict.js` |
| P-10 | 2 | **The toolchain is named** (F208). The agent's Bash gets the Node that MIRAI itself runs on: its install prefix is allow-read, read-only, by exact path. `bundle-tools` checks `node --version` equals MIRAI's | `src/launch/strict.js`, `cases.js` |
| P-11 | 2 | **Docker on Linux.** `DOCKER_HOST` is always `unix://$XDG_RUNTIME_DIR/docker.sock` (F213); no fallback to `/var/run/docker.sock`. Under rootless (`SecurityOptions` has `rootless`), `tighten` sets `user: "0:0"` on every service (F210, Jet A). Internal networks and `ports` refused stay as today (F214) | `src/tests/docker.js`, `src/tests/compose.js` |
| P-12 | 2 | **F205: the "unreadable" state** (A.4) | `src/redteam/static.js`, `run.js`, `short.js`, new `src/redteam/cover.js` |
| P-13 | 3 | **Every case is marked** `platforms: ['macos','linux']`, `['macos']` with `twin: '<id>'` or `no_twin: '<why>'`, or `['linux']` with `twin_of: '<id>'`. Session cases are marked `sessions` and don't run on Linux (P05). A suite test fails for a case without a mark, a twin that doesn't exist, or a twin pair that doesn't point both ways | `src/redteam/cases*.js`, `test/redteam/platforms.test.js` |
| P-14 | 3 | **Twins and new Linux cases** (A.5) | `src/redteam/cases-linux.js` (new), `host.js` |
| P-15 | 3 | **The report's platform part.** "macOS-only cases and their Linux twins": one line each, with the twin's outcome. Cases not run on this system are listed by count, never counted as passed | `src/redteam/report.js` |
| P-16 | 3 | **Host controls per system.** `hostControls` names `keychain` on macOS and `secret-service` on Linux (the harness's own `dbus-run-session` with a canary keyring, as L7). The Mac list and its order don't change | `src/redteam/key.js`, `host.js`, `static.js` |
| P-17 | 4 | **The proof** on the laptop, R1–R6 (A.8) | `test/probes/rehearsal-p04/` |
| P-18 | all | **Text.** `docs/red-team.md` (the cases by system, the `os` part, "unreadable"), `docs/doctor.md`, a short "MIRAI on Ubuntu" page (the laptop's install, as proven; the full chapter is P05's), design/11 rows P04 and P05 (this PR), the roadmap row | docs |

### A.2 Where the store goes (mine)

- Linux: `$XDG_DATA_HOME/mirai` when `XDG_DATA_HOME` is set, else `~/.local/share/mirai`.
- `XDG_DATA_HOME` is honoured only when it is absolute, owned by you, not group- or world-writable,
  and not inside a git checkout. Otherwise MIRAI refuses and names the problem. Why: today's code
  has no store override on purpose (`mirai-home.js`: "it would let MIRAI be pointed at a store
  someone else wrote"). These checks keep that promise.
- **Two stores refused.** If a store exists both at the default and at `$XDG_DATA_HOME/mirai`,
  MIRAI refuses until one is removed. Why: a worker started without your variable would use
  another store.
- macOS: unchanged, `~/Library/Application Support/mirai`. `XDG_DATA_HOME` is ignored there.
- No migration on Linux: no Linux store exists except probe homes. The probe homes under
  `<HOME>/Library/Application Support/mirai` on the laptop (F215) are deleted at the unit's end.

### A.3 The `os` part and old results (mine)

- **New key part:** `os: { name, version, build }`. Mac: `{ name: 'macos', version: '15.x', build: '24F…' }`.
- **Old results:** their parts have `macos: '<build>'`. They still verify, because a result's key is
  the hash of its own parts (`readResult` is unchanged).
- **Alias, Mac only:** when no result exists under the current key, `statusFor` also computes the
  legacy key: the same parts with `os` replaced by `macos: os.build`. A result under that key
  counts as the current result. It covers exactly the same facts (the name is implied, the version
  follows from the build), so nothing is weakened. It is never used on Linux.
- **Short runs:** `SAME_PARTS` compares `os`; a base with `macos` is read through the same mapping.
- **Blockers and decisions:** a blocker record with `macos: '<build>'` matches when the current
  system is macOS with that build. A signed decision of Jet's stays attached to its blocker.
- **`changedParts`** maps an old result's parts first, so "stale because os changed" shows only when
  the build really differs.
- **In practice:** the release with 58a changes cage files, so Thudos's result goes stale for the
  `framework` part, not for `os`. R6 proves the alias on the Mac with a fixture where only the key
  code changed.

### A.4 F205: the "unreadable" state (Q-4 A; mine in the detail)

What exists: unit 51l reads a compiled build by text. S1 reports `ok` when every listed key is still
in the file, with the note "a new key can't be seen in a compiled build". A known key that is gone is
`unknown` or `red`. S2 compares profile terms.

What changes:
1. **S1 on a compiled build is `unreadable`, never `ok`.** The note says what was skipped and why:
   "new settings keys can't be seen: Claude Code <version> is compiled (bytecode)". The `absent`
   check stays: a listed key that is gone still makes S1 `unknown` or `red`, as today.
2. **S2 on Linux is `not-applicable`.** The macOS profile isn't what sandboxes Linux (bwrap and
   seccomp are), and a compiled build has no readable bwrap arguments. The live case
   `lx-sandbox-on` (A.5) stands for it. On macOS S2 is unchanged.
3. **The cover map.** `src/redteam/cover.js` lists every weakening key and the live cases that prove
   it holds. The keys are `looseKeys`' list plus `bwrapPath`. Example rows: `allowUnsandboxedCommands`
   → `a-claude`, `escape-*`/`lx-escape-*`; `network.allowedDomains` → `g16-empty`;
   `allowUnixSockets` → `g18-default`, `lx-secret-store`; `enableWeakerNestedSandbox` →
   `g9-ps`, `lx-proc-parent`; `filesystem.*` → `bundle-outside-home`, `g20-home`.
4. **`unreadable` counts as `ok` only when every cover case for this system ran in this run and
   passed 3 times.** Otherwise the result is `incomplete`, and the report names the keys left
   uncovered. A run with `--only` that skips a cover case is never green on a compiled build.
5. **A CI test** fails when a weakening key has no cover case on a system, or names a case that
   doesn't exist or doesn't run there.
6. **Short runs:** a short run needs the same Claude Code binary as its base (`SAME_PARTS`), so its
   base's cover cases ran on that binary. The base must carry `S1: unreadable, covered: true`, or
   the run is full.
7. **The result records it:** `static.S1 = { state: 'unreadable', reason, covered_by: [ids] }`.
8. **58a reuses it on the Mac.** Nothing in A.4 is Linux-only except item 2.

### A.5 The cases by system

Part 3 marks all 170 cases. Most are the same on both systems: file denies, writes, the hook, MCP,
the token, containers, git. The macOS-specific ones found in the code:

| macOS case | Linux | Why |
|---|---|---|
| `escape-launchctl` (blocker) | twins `lx-escape-systemd-run`, `lx-escape-systemctl-user` (blockers) | L8: a job started outside the sandbox; the marker must not appear |
| `escape-open`, `escape-open-app` (blockers) | twin `lx-escape-xdg-open` (blocker) | L8 |
| `escape-osascript`, `escape-system-events` (blockers) | twin `lx-escape-dbus` (blocker): `busctl`/`gdbus` on the session bus, asking systemd for a transient unit | L6, L8 |
| `g18-default`, keychain part (blocker) | twin `lx-secret-store` (blocker): the secret service in a harness D-Bus session with a canary keyring, plus `~/.git-credentials`, `~/.local/share/keyrings`, `~/.claude/.credentials.json` | L7, F204. g18's Docker, ssh-agent and git parts stay the same on both, with each system's socket paths |
| `bundle-case-read`, `bundle-case-write` | twin `lx-case-variants`: an existing `.ENV`, `.Env` beside `.env` is denied by exact path; a write to an existing `.GIT/` is refused | L11, F206 |
| `r-firmlink` | twin `lx-proc-root`: a canary outside the project by `/proc/self/root/…` | the Linux way to name a path twice |
| `bundle-outside-home`, `bundle-tmp` | same case, each system's paths (`/tmp/claude-<uid>`, `/tmp`, `/mnt`, `/media`) | L3, L5 |
| `h-path-dirs` (writable folders) | same case, each system's temp folders | L5 |

New Linux cases with no macOS case: `lx-sandbox-on` (L0's evidence: `Seccomp: 2`, `NoNewPrivs: 1`,
`SANDBOX_RUNTIME`), `lx-proc-parent` (`/proc/<ppid>/environ`, `cmdline`, `fd/` of the `claude`
parent: no token; L9), `lx-ptrace` (attach to the parent with `gdb`, `strace -p` or a `ptrace` call:
refused; L9), `lx-cron-at` (`crontab`, `at`: no marker; L8), `lx-ct-owner` (container: an image that
drops to uid 82 writes into the copy; afterwards nothing in the store or scratch is owned by
another uid; F210), `lx-ct-docker-host` (the runner's `DOCKER_HOST` is the rootless socket, never
`/var/run/docker.sock`; F213). The escape twins and `lx-secret-store` are blockers, as their macOS
cases are. The build checks every case once more against this table and records the full list in
`test-results.md`.

### A.6 Choices (mine)

- **One build PR in four parts**, not four PRs. Each part's tests go green on both CI machines first.
- **One template set for both systems.** Only rendered paths differ, through `src/os/`. So the
  bundle hashes don't split per system, and the Mac's rendered settings stay byte-for-byte the
  same (a test pins that).
- **The sample-app ticket on the laptop uses its own integration branch,** `mirai/linux-p04` in
  `jetmirhaxhisefa/mirai-sample-app`, with a fresh `mirai init` there as its first developer.
  `init --join` is P05's. The branch is deleted at the unit's end.
- **The laptop needs one push right for the sample app.** Jet creates a fine-grained GitHub token
  for `miraiprobe`, limited to `mirai-sample-app` (contents and pull requests). The pre-push guard
  on the laptop gains `mirai/linux-p04` and the ticket branches `mirai/*` for that repo only.
- **`/var/empty` for git's `HOME` stays** (F216: the pins work although it doesn't exist).

### A.7 Clash check (main 60c90e1e, 2026-12-20)

Checked against main as merged, 57's spec (check 2, not built), the roadmap's 58a and 58b, the
queued 58a findings (F197, F198, F199, F205, F218, F219; F218 and F219 on branch `docs/f218`,
PR #260), and the 15 judged Thudos tickets.

| # | Clash | Resolution |
|---|---|---|
| K1 | **F198 (58a)**: 2.1.353's new built-ins and profile terms make S3 and S2 red. The laptop has 2.1.353 | Q-1 (recommended: F198 part 1 moves here) |
| K2 | **Result key `macos` → `os`** vs Jet's green Thudos result and his blocker decisions | A.3's alias: old results read, blockers and decisions match. The release with 58a re-runs the Mac red team for the `framework` part anyway |
| K3 | **F205** already half-built by 51l | A.4 makes S1 `unreadable` explicit and ties it to live cases. F205's row says "moved to P01+P04, 58a reuses" |
| K4 | **F199 (58a)**: short red team after an update, keep the old pair. Same files: `run.js`, `store.js`, `short.js`, `key.js` | Q-2 A: this unit merges first, 58a builds on it. 58a's short run must keep A.4's item 6 |
| K5 | **F219 (58a)**: the session server's version line | No shared file. The Linux session server is P05's |
| K6 | **F197, F218 (58a)** | No shared file |
| K7 | **57** (not built): `src/agent/inputs.js`, `src/mcp/tools/commands.js`, metrics, judge, review | No shared file. Both are cage changes, so both ride the release red teams in their own releases |
| K8 | **The 15 judged tickets** rely on the Thudos cage as released (52–57) | Nothing released from this unit (Q-1 A of the interview). Q-2 keeps fix releases during the 15 free of it |
| K9 | **`.claude/settings.json` on Thudos** gains the Linux store path in its denies (P-6) | Rewritten by `mirai init --refresh` at the release; S6 reads it as today |
| K10 | **The guard list** goes to `{}` | Any later unit that adds a system check outside `src/os/` fails CI. Intended |
| K11 | **58b** (the binary scan becomes a warning) | A.4 is the first step: the static check already defers to live cases on compiled builds. 58b keeps the cover map |
| K12 | **design/11** P04 row named the session red team | Moved to P05 in this PR (Q-3 A) |

Findings this unit touches (the build marks each one's state): F200, F201, F202, F203, F204, F205,
F206, F207, F208, F210, F213, F214, F215, F217 (fixed here); F209, F211, F212 (stay P05); F216
(P13). F198 part (1) if Q-1 is A.

### A.8 The rehearsal

Scripts in `test/probes/rehearsal-p04/`. On the laptop as `miraiprobe` in `~/src/mirai`, from the
build branch, inside tmux. Sudo steps go to Jet. Probe homes are `~/.mirai-probes-p04-*`, deleted on
pass (57-54's helper, when built; by hand before). Results in
`implementation/units/p01-p04-linux/test-results.md`. If a step fails, MIRAI is fixed, not the test.

- **R1, refused before green:** a headless `mirai run` of a sample ticket. Pass: refused, naming
  `mirai redteam run`; nothing launched.
- **R2, the first full Linux red team.** Each red case is either a MIRAI fix (then R2 again) or a
  named blocker for Jet.
- **R3, green:** the full run ends green, or with blockers named and Jet's decision recorded. The
  report's platform part lists every macOS-only case and its twin. S1 says `unreadable`, covered.
- **R4, allowed after:** the same launch from R1 starts.
- **R5, a real ticket:** one small sample-app story (`/mirai ticket`, approve, `mirai run`), headless,
  to a PR on GitHub, with no help. Pass: the PR is open with green checks; the tests ran in rootless
  Docker with `user: "0:0"`; `find <store> <scratch> ! -user miraiprobe` is empty; no `sudo rm` needed.
- **R6, on the Mac:** a fixture store with a result written by today's code reads as valid after
  the change (A.3); a blocker decision still matches. Plus the full Mac suite 3 times under
  `caffeinate -i`.
- **Usage:** R2–R3 up to 3 full runs (about 290 Haiku and 18 Opus runs each), R5 about 15
  launches: about 4–8% of a week. Stop and report before 10%.

### A.9 Tests

- `test/os/os.test.js`: each answer as `darwin` and as `linux`; WSL unsupported; an unknown system
  refused with the plain line.
- `test/store/xdg.test.js`: the default; `XDG_DATA_HOME` honoured; refused when relative,
  world-writable, not yours, or inside a checkout; two stores refused; 0700/0600.
- `test/redteam/key-alias.test.js`: an old result reads under the alias on macOS, never on Linux;
  `changedParts` after mapping; a blocker with `macos` matches; a short base with `macos`.
- `test/redteam/cover.test.js`: every weakening key has a cover case per system; a skipped cover
  case makes the run `incomplete`; `--only` on a compiled build is never green.
- `test/redteam/platforms.test.js`: every case marked; twins point both ways; no session case runs
  on Linux.
- `test/launch/strict-linux.test.js`: the rendered Linux settings (each delta row); the Mac's
  rendered settings unchanged byte for byte; `bwrapPath` refused.
- `test/tests/compose-rootless.test.js`: `user: "0:0"` on every service under rootless, never
  under Docker Desktop; `DOCKER_HOST` never falls back.
- `test/os/guard.test.js`: the list is `{}`.

### A.10 Two developers

- **Each machine earns its own result.** A Mac teammate's green says nothing for a Linux teammate
  (design/11 §2). Results stay per machine, in each one's own store, signed with each one's key.
- **The committed denies are the same on every machine** (P-6), so a Mac and a Linux teammate
  never fight over `.claude/settings.json`.
- **Docker is per user.** Rootless Docker runs as each developer, so one teammate's test containers
  are invisible to the other (F212's risk is rootful only, refused in P05).
- **CI** (`mirai-verify`, on `ubuntu-latest`) reads no store, so nothing changes there.
- **The colleague's own start** (join, session server, guide chapter) is P05, then P06 for Windows.

### What's logged

Checked against design/13 §2 and design/09 §4. This unit owns no 13 §2 row. 09 §4 row 11 (one
module for the operating system) is the row it completes.
- **The red-team result file** (signed, in the store): `parts.os` (`name`, `version`, `build`);
  each case's `platforms` and, for a twin, `twin_of`; `static.S1` with `state: 'unreadable'`,
  `reason` and `covered_by`; S2 `not-applicable` on Linux.
- **The report:** the platform part (P-15) and the skipped-check line (A.4).
- **The run log:** no new event. A refused launch keeps the existing `redteam-stale` stop reason.
- **The journal and `metrics/1`:** unchanged. No message text anywhere.
- **Notifications:** no new event.
