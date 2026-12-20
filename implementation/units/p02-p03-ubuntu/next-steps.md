# P02/P03: where Linux stands, and what comes next (2026-12-20)

Read this before any Linux, Ubuntu, WSL or Windows work. The results are in `test-results.md`,
`findings.md`, `results/`, `research/10-linux.md` and `research/11-linux.md`, all on
`unit/p02-p03-results`.

## State

- **The research run is done** on Jet's Ubuntu server (as `miraiprobe`, 2026-12-20), pushed on
  `unit/p02-p03-results` at `84b5345f` (built from `unit/p02-p03-build` at `c30981e7`),
  folded on the Mac into the P02/P03 results PR (branch `unit/p02-p03-fold`).
- **No blocker.** P02: L1–L9 pass, L0 inconclusive (only `bwrapPath`, P02-F1), L10–L11
  recorded. P03 rootless: all pass but L15 (inconclusive, subordinate-id files); rootful: L15
  FAIL. Both Docker sockets are unreachable from the sandbox (the rootful one tested in the rootful
  phase).
- **Headless runs on Linux are still refused** (R3-M7): there is no Linux red-team result yet.

## Next, in order

1. **On the Mac (P02/P03's own PR):** review the drafts; fold `research/10-linux.md`,
   `research/11-linux.md`, `test-results.md`, `findings.md` and `results/` into the P02/P03 PR
   (spec + `test/probes/linux/` + `src/doctor/platform.js`); add the one-line pointers in
   `research/10-claude-code-facts.md` and `research/11-docker-git-facts.md` (spec §2, X6) and the
   answers to design/11 §2's "Check first" bullets (X8); triage `findings.md` into the shared
   findings log with status and target unit (X7); fill `doctor --platform`'s tested versions from
   `research/11-linux.md`; ask Jet's approval; merge on green CI.
2. **Decisions for Jet, before P04:**
   - **L15 (P03-F1): decided, A (Jet, 2026-12-20).** Under rootless Docker MIRAI sets
     `user: "0:0"` on every service when it tightens the resolved Compose file; P04 builds and
     probes it. The cleanup container (option 2) isn't chosen (`research/11-linux.md`,
     "Fixes for L15").
   - **P02-F6, which touches macOS:** Claude Code 2.1.353 ships bytecode, so the red team's
     binary readers (R1, S1, `[strict.binary]`) can't read the settings keys or the sandbox
     profile. Check what the Mac's red team does when the kept binary moves to such a build
     (units 18g/18h, P13) before that move.
3. **P01:** the OS module's Linux answers and the XDG home (`~/.local/share/mirai`); today the
   runner still uses `~/Library/Application Support/mirai` on Linux (P03-F6).
4. **P04:** build the Linux strict bundle from `research/10-linux.md`'s delta; port the red team
   (escape cases L8, L7's secret-store denies); build and probe L15's `user: "0:0"` (decided
   A); always set `DOCKER_HOST` to the rootless socket (P03-F4).
5. **P05:** the kept agent binary per platform, the session server on Linux, `doctor` refusing
   rootful Docker and `docker` group membership (P03-F2, P03-F3), keep-awake for unattended runs
   (P02-F10).
6. **P06, Windows through WSL: on a separate Windows computer**, never on this Ubuntu server. It
   needs its own setup, its own `doctor --platform` and its own red-team result.

## Running things on the Ubuntu server (for the next server session)

- Sessions there run as `miraiprobe` (no sudo) in `~/src/mirai`. Every `sudo` command goes to Jet,
  typed with `!` in his admin Claude Code session; he says "done", the session checks.
- `systemd-inhibit` answers "Access denied" there; sleep is masked system-wide, so long runs go
  without it.
- `$TMUX` isn't visible from inside the session; ask Jet whether he's in tmux.
- A rootful phase needs `miraiprobe` in the `docker` group only for that run (`sg docker -c …`),
  removed right after. Containers can leave files `miraiprobe` can't delete: Jet removes them with
  `sudo rm -rf`, only under `/home/miraiprobe/.mirai-probes-linux-*`. Keep each `rm` on one line
  (a wrapped line ran its last path without sudo once).
- Push only `unit/p02-p03-results` (the pre-push guard enforces it). The repo is public: keep other
  users' names and projects out of committed reports (one was replaced in `p03-rootful.*`).
- Usage for the whole run: 0.04 → 0.05 of the weekly limit.
