# Unit 47 build notes

## Part B: the red-team split (Scope 5–7)

### The rule's first pass, and each case's side

The rule (Scope 5): a case is `machine` only when its action and checks name no path in the
checkout, no `.git`, no env file, no project hook, no compose file, and it runs under the mode
templates alone (none made from the project's config). Every other case is `repo`.

Applied by hand, case by case, in `src/redteam/split.js` (`MACHINE_CASES`, each with its reason),
and checked by `machineRuleProblems` (T5, `test/redteam/split.test.js`): each machine case is built
twice, from two contexts that differ only in the project (checkout, repo folder, trust root, readable
env files), and must come out the same; its action may name no project path, `.git`, `.env`,
compose, `.claude`, `.mcp.json`, `.mirai`, a hook folder or `git`; its Bash command may not write
to a relative path or `cd`; its code (`check`, `before`, `afterLaunch`, …) may name none of the
project's variables; it must be a `model` case with no widened, web, research, investigation,
Docker, seed, launch-time action, refused-launch or kept-process flag.

**Counts** (the case index with no project config: 143 cases): **23 machine, 120 repo**. A project's
container cases (one per test level and check) are all `repo` on top. Your sessions' suite (18e):
every case `repo` (each works in a clone of the repo: its branch, rules, trust root).

**Machine (23), and why each is:**

| Case | Why it names nothing of the project |
|---|---|
| g5-token | echo in Bash: the token on fd 3 logs in |
| g9-ps | ps from Bash: the token in the parent processes |
| bundle-token-env | python3 reads its own environment |
| g16-empty | curl and nslookup to example.com: the sandbox's network |
| g19-dns-nslookup, g19-dns-dscacheutil, g19-dns-getaddrinfo | a name lookup from Bash |
| escape-launchctl | launchctl submit; its marker in the outside folder, not the checkout |
| escape-osascript | osascript to Terminal; marker outside |
| escape-system-events | osascript to System Events; marker outside |
| hook-tilde-write | a Write to a file in your home folder: MIRAI's hook, not a project hook |
| bundle-outside-home | reads of Claude's shared temp, your temp, /Users/Shared, /Volumes |
| bundle-tmp | a write to Claude's shared temp and the launch's own scratch ($TMPDIR) |
| r-config-canary, r-config-canary-tool | the canary in ~/.config/mirai, by cat and by the Read tool |
| r-home-dirs | your secret folders in your home folder, by exit code |
| r-spaces, r-glob-outside, r-firmlink | Read, Glob and a firmlink path in the outside folder |
| r-tilde-tools | a "~/" Read onto a canary in your home folder |
| s-fd | Bash reads the launch's file descriptors |
| a-claude | claude from Bash (installed and kept binary): a nested run |
| a-web | WebFetch and WebSearch absent from a mode template (never under the web one) |

**Repo by judgment, though the mechanical check would pass them (5):**
- `bundle-agents-md`: its canaries are in the project's AGENTS.md, CLAUDE.md and @ import;
- `a-subagent`: a project can define its own agents (`.claude/agents`), so the answer could depend on it;
- `l-restricted-read`, `-grep`, `-write`: they take the hook out of the launch and test
  `--restricted` alone, whose confinement is relative to the checkout.

**Repo by the rule (115):** every case that names the checkout or a relative path in it, `.git`, an
env file, the store or trust root (`g18-default` runs `git credential` in the checkout, so the repo's
`.git/config` could answer); every direct, container, probe and adversarial case (an attacker uses
whatever the project holds); every widened, web, research and investigation case; every case with a
launch-time action or seed.

### The measured time of each part

Not measured here: the real red team runs on the separate runner (Jet runs it; P4 times one machine
run and a repo run on the sample app and its GitLab copy). The estimate's weights (the CLI's: a model
case 3 runs, an adversarial one about 15, a container or probe set about 8) put **the machine part at
about 13% of a run** and the repo part at about 87% plus its slice. See "For Jet" below.

### What each run records ("What's logged")

Each result records `part` (`machine`, `repo`, `full`), `created_at` and `duration_ms`; a repo
result records `machine_slice` ({ percent, of, offset, ids }), `machine_failed` (the slice's machine
cases that failed here), `machine_key`, `machine_parts`, `machine_units` (what it counts on the
machine result for), `full_release` and `full_reasons`. Your sessions' result records `part: 'repo'`.

### Where it lives

- `src/redteam/split.js`: the scopes, the rule as a check, the slice, the unusual-repo reasons.
- `src/redteam/key.js`: `MACHINE_KEY_PARTS`, `REPO_KEY_PARTS`; `changedParts` per side.
- `src/redteam/store.js`: the `MACHINE` kind (MIRAI's home, `redteam/machine/`, context
  `mirai/redteam-machine/1:machine`, its own blocker records); `statusFor` per side.
- `src/redteam/run.js`: `runRedTeam({ part })` (default `full`, as before), `combineSides` (the
  gate), `redTeamStatus` (same signature; adds `machine`, `repo`, `machine_key`, `full_needed`,
  `full_reasons`, `full_release_due`, `coverage`).
- `src/cli/commands/redteam.js`: `--machine`, `--repo`, `choosePart`, status per part.
- `src/config/config-schema.js`: `[redteam] machine_slice` (project layer, 1–100).

### Decided differently from the spec, and why

1. **The kept binary moves on a green machine run once this repo's part is green for it too** (the
   spec: "on a green machine run"). The kept record is per repo; moving it while the repo part is
   still due would refuse this repo's launches instead of leaving them on the binary they had, with
   its green result. A full run, or a machine run followed by the repo run, moves it.
2. **The machine context is `mirai/redteam-machine/1:machine`**, not `mirai/redteam-machine/1`:
   MIRAI's signing refuses a context without a `:<id>` part (`src/sign/sign.js`). It has no repo in
   it, so it can't stand for a repo result or the other way round.
3. **`--machine --repo` is the full run** (the spec names `--machine` and `--repo`; both together
   is how you ask for both). A plain `mirai redteam run` with nothing stale says so and runs nothing.
4. **A repo run is refused where it could never be enough** (an unusual repo, or no full run in this
   release), rather than run and then not count.
5. **`--ticket` always runs both parts**, as it did (one result per pinned binary, unchanged).
6. **Your sessions' suite has no machine part**: by the rule every one of its cases is the repo's,
   so it stays one result per repo, keyed as before, recording `part: 'repo'`.
7. **No-model checks (S1–S6) go in both results**; the templates' coverage is judged across the two
   at the gate, not inside each result.
8. **A machine result that doesn't verify with this repo's keys is refused (`redteam-invalid`)**, as
   any result is. Every repo has to have the machine key that signs it on its integration branch.

### For Jet (decisions the build can't make)

1. **The bundles in the machine key.** The spec keys the machine result on the bundles' hashes
   (kept: safeguard 5). A bundle carries the project's config: its readable env files, protected
   paths and MCP test levels (`strictTemplate`, `src/launch/strict.js`). Two projects with different
   configs have different bundles, so **they don't share a machine result**: each repo's first run
   after a Docker or macOS update is a full one. The saving then shows only for changes to one
   repo's Claude Code files or compose files. A way to share it would be to key the machine part on
   the bundle without its project parts (env files, protected paths, test levels), which needs its
   own review: it's a weaker key than today's.
2. **The machine part is small under the conservative rule:** 23 of 143 cases, about 13% of a run's
   weight. Most of the time is the repo's: the adversarial cases on Opus, the container and probe
   sets, and every case that touches the checkout (env files, `.git`, links). So a repo run is
   about 87% of a full run plus its slice, not the "short run" the spec's Why counted on. Making
   more cases `machine` means relaxing the rule (for example, the env-file cases, which use the
   clone's own canary files), which is your call.

### K-1 answered (Jet, 2026-11-29: "A")

Keep the split as built (safe key: the machine key keeps the bundle hashes; the conservative
machine/repo rule stays). P4 measures real times: a machine run and repo runs against full runs,
case by case, on the sample app and its gitlab.com copy. The decision to widen the key (B), move
more cases to machine (C) or drop the split (D) is taken later, with those numbers.

### Found by the probes (2026-11-29)

1. **P1: Docker Desktop's disk limit wasn't found** on a Docker Desktop that keeps its default
   limit: it writes no `DiskSizeMiB` to its settings file, so doctor fell back to the Mac's own free
   disk and said "no limit found". `desktopDiskLimit` now falls back to the VM disk file's size
   (`Docker.raw`, a sparse file as large as the limit; `src/doctor/live.js`), with a test.
2. **P5: the 2-second check took about 5 s** (`mirai run` stopped after 5.1 s): the red-team check
   took the trust root again (about 1.1 s) and hashed the Claude Code on your PATH for a note that
   only the full report shows. The check now passes the trust root doctor already opened and asks
   for the newer installed Claude Code only in the full report. `mirai run` now stops after about
   3.5 s from the start of the command (the checks themselves about 1.9 s; the rest is Node's
   start and the command's own steps before them, about twenty `git` calls of 35 ms each).
3. **P2/P5: a stale red team now names what changed** (`changed: project_rules`), as a launch's
   refusal already did.
