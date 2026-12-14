---
status: draft
version: 5
---

# 05 — Open questions

Each question lists what it blocks and my recommendation. **Version 2** marks the ones you
answered in review round 1 (`design/06-review-round-1.md` §G, 2026-10-21). **Version 3** adds the
items raised in the follow-up discussion (`design/08-followup-discussion.md`). **Version 4** applies
review round 2 (`design/06-review-round-2.md`, §G U1–U5). **Version 5** applies review round 3
(`design/06-review-round-3.md`, §B and your decisions §D V1–V3). Unit numbers refer to `07` version 5.

## A. Install and runtime

1. **Package name and install method.** **Answered:** install from a pinned GitHub tag,
   `npx github:<owner>/mirai#vX.Y.Z`. Nothing is published to npm for now. An npm name (`mirai-dev`
   or a scope) can come later.
2. **Which GitHub owner hosts MIRAI?** **Answered:** your personal GitHub account. The exact
   handle goes into unit 10's spec.
3. **Claude Code headless auth.** **Answered: subscription only.**
   - `--bare` is out, because it skips the OAuth token (`research/09` §4).
   - Overnight runs use `claude setup-token` → `CLAUDE_CODE_OAUTH_TOKEN`, with
     `ANTHROPIC_API_KEY`/`ANTHROPIC_AUTH_TOKEN` unset (`research/09` §5).
   - Isolation comes from the strict settings bundle (unit 13), the `run_tests` tool (unit 14),
     the MIRAI MCP broker (unit 15) and the red-team suite (unit 18) instead.
   - **V1 (round 3): D7 is kept as is**: agents run as your user, with no separate macOS user and
     no container. The condition: if G18 shows the docker socket, ssh-agent or keychain reachable
     and not closable by configuration, or the real `.env` stays readable, no headless run
     happens and V1 comes back to you.
4. **Node version floor.** **Recommendation:** current Node LTS. `doctor` checks it.
5. **MIRAI's own license.** **Recommendation:** MIT. It's compatible with what we reuse (MADR,
   mattpocock, Rust RFC, Atlassian Apache-2.0 ideas). It's not CC BY-SA, which is why we don't
   copy arc42 text.

## B. Workflow choices

6. **Stacked MRs.** **Answered (D2):**
   - on, within one epic, at most 2 levels;
   - nothing merges without you;
   - built in unit 53 (trust root always from the integration branch; `rebase --onto` for squash
     merges; children never merge into a parent).
7. **Default budgets.** **Withdrawn** (R-M4).
   - The earlier numbers ($2 per S ticket, etc.) were unrealistic.
   - With a subscription, budgets are counted in turns, tokens and minutes. Dollars are only
     Claude's estimate.
   - The calibration run (unit 57, pilot tickets only) writes the budget and tier defaults (Q5).
     The pass marks are fixed in `07` beforehand, not by calibration (R2-M2).
   - Until calibration, a **provisional S-ticket turn cap of 100** is used for the pilot
     checkpoint's early stop rule (R3-M3).
8. **Track for a "standard" item: who decides when the PM proposal is wrong?**
   - **Recommendation:** you, at the intake gate.
   - Document approval is always yours (D6), so this is settled in practice.
9. **Where does the morning report go?** **Answered (round 2, PM2-17):** in the orchestrator store
   (`<mirai-home>`, never committed), printed by `mirai report` and in the terminal (units 29, 56).
   A Slack post comes later.
10. **Release.** **Answered (D3):**
    - **Default:** ticket by ticket.
    - **Per epic:** you can choose `release: together`, with a `feature/<epic>` branch and a final
      E2E test.
    - **Feature flags:** only when you ask.
    - **Staging:** **Answered.** Some projects have it, new unreleased ones often don't, and they
      will later. So the release stage reads `release.environments` from config and adapts: with
      staging, deploy there and verify first; without it, the record plus your go/no-go and a smoke
      check after deploy; not released yet, record only. `doctor` reports the current shape, and
      adding staging later is a config change (unit 60).

## C. Connectors

11. **Which external store first?** **Answered (D4):**
    - none in the MVP;
    - the `repo` store sits behind a generic connector contract (unit 38);
    - candidates for later: ClickUp (personal tasks), Jira (work), Linear (one project).
12. **Storage mode `both`.** **Answered (D5):**
    - removed;
    - each artifact type has one source of truth, never two;
    - different types may live in different tools.
13. **Status mapping per tracker.** Jira has no default "In Review" status, and ClickUp and Linear
    use custom statuses. When the first connector is built, setup asks per project, as BMAD does.

## D. Agents and naming

14. **Persona names.** **Answered:** kept for now. They can change later.

    | Persona | Role |
    |---|---|
    | Nora | product manager |
    | Arlo | architect |
    | Tess | ticket planner |
    | Kai | developer |
    | Rex | reviewer |
    | Ivy | QA |
    | Vera | verifier |

15. **Second model family.** Not needed until Milestone D (D1). Until then the verifier ladder uses
    a different Claude model (rung 2), else the same model. Is Codex installed and logged in on
    the machine that runs overnight? This decides rung 1 in unit 71.

## E. Pilot (Thudos)

**When the pilot starts: answered (U1, round 2).** Right after Milestone A, at the pilot
checkpoint (`07` unit 30). Units are built and tested on the sample app first. The sample app is
a **private** repo in the pilot's stacks (unit 02, R3-M1). During the pilot,
`[git] integration_branch = "mirai/pilot"`, so MIRAI never targets the pilot's real `main`
(R3-C1). The questions below are answered **at the pilot checkpoint** (unit 30), not before.
They were raised in `research/04` §6:

16. **P3 Decision docs.** Is `docs_old/decisions/` still the truth? Do HLD-0002, ADR-0004 and
    ADR-0009 exist anywhere?
17. **P6 Business context.** Is `ALL_FEATURES.md` in the mockup repo the input for the business
    context and feature map?
18. **P7 Local URLs.** Which local setup is current: the `*.thudos.test` proxy or ports 8000/8080?
    QA (Milestone C) can't run on the pilot until this is settled.
19. **P9 Risk paths.** Reuse the council's high-risk path list as MIRAI config?
20. **Where should repo-mode docs go in the pilot?**
    - **Recommendation:** continue the existing `docs/decisions/` numbering for ADRs/HLDs (D-20)
      and put PRDs and tickets under `docs/mirai/`.
21. **Can the pilot run CI with required checks?** It decides whether unit 54 is CI-enforced or
    reports "local-only" (R-M21). See also G11.
22. **Does the pilot's compose file mount anything outside the project** (home folder, docker
    socket, `.git`)? Unit 14 refuses such mounts for agent-triggered runs, so the pilot may need a
    test compose file (part of unit 30's hand work).

**Answered at the pilot checkpoint (unit 30, 2026-11-16 to 18; `implementation/units/30-pilot/`):**

| Q | Answer |
|---|---|
| 16 | No `docs_old/` on any branch; HLD-0002, ADR-0004 and ADR-0009 exist nowhere. The truth is `docs/decisions/` on the integration branch. |
| 17 | Yes: `ALL_FEATURES.md` from `people-management-tool/POC`, copied to `.mirai/context/sources/` on `mirai/pilot` (agents can't reach other repos). |
| 18 | The `*.thudos.test` proxy on port 80 (ADR-0001). QA (Milestone C) uses it. |
| 19 | Yes: the council's list carried over as `[gate.risk] high`, plus HR data paths. |
| 20 | `docs/decisions/` (MIRAI's numbering from ADR-0009, HLD-0002) and `docs/mirai/` for PRDs and tickets. |
| 21 | No: no workflows, and the free org can't protect branches in private repos (HTTP 403). Unit 54 reports "local-only" on the pilot. |
| 22 | Nothing outside the project. But no separate test compose file was needed: the main compose file was changed to fit MIRAI's tightening (no `env_file`, no network driver, named images with dependencies baked in, a TCP database health check). MIRAI drops ports, builds and profiles in test runs. |

**What the pilot changed:** BKT-49 went through and merged, but the plan step met three early stop
limits (attention, parks, turns). Jet decided go for Milestone B, with the plan-step
fixes first (unit 30c). See the usage note and `findings.md` (F1–F28).

## F. Known risks to watch (not questions, but they could change the design)

- **Cursor loading things twice:** Cursor imports Claude's and Codex's folders. How it handles
  duplicate skill names is UNVERIFIED (`research/08` §5.2). Unit 73 must test it.
- **Codex hooks need user trust** and are skipped otherwise. Fine, because hooks aren't the gate.
- **Tree-hash records and rebases:** resolved. Records are bound to MIRAI's own SHA-256 over a
  **normalized patch** of code paths (R-C1, R2-M7, R3-M11, unit 25). Pinned git options are used,
  and blob IDs and hunk line numbers are stripped. So a clean rebase keeps the record, a base
  change elsewhere in a touched file doesn't break it, and whitespace or binary changes don't slip
  through. G14 checks it's stable.
- **Claude Code rule matching is a single point of failure for reads.** File tools and hooks run
  outside the OS sandbox and rely on the deny rules being right (`research/09` §7). The red-team
  suite (unit 18) is re-run by `doctor` after every Claude Code update. Its result is recorded per
  (Claude Code version, `strict.json` hash, Docker version), and **the launcher (unit 19) refuses
  every headless launch** without a green result (R3-M7), not just the autonomous preset. Symlink
  handling by the file tools is G17.
- **The OAuth token is readable by the agent** (R2-C3, TL3-3). Two earlier claims were wrong:
  - "the network allowlist limits where it could be sent": a test container with open network
    could send it anywhere;
  - "no route out": the allowed package registries accept uploads made with attacker-supplied
    credentials (round 3).

  Now:
  - agent-triggered test containers have no outside network (unit 14);
  - the headless network allowlist is tested **empty** (G16), and dependency installs go only
    through the broker;
  - `WebFetch`/`WebSearch` and `claude` from Bash are denied (unit 13);
  - the secret scan matches the token's exact value (unit 26; built in 26a: every push, every branch, every form `tokenForms` lists).

  Whether the token can be kept out of the Bash environment is G9. DNS from sandboxed Bash and
  from an internal compose network is G19. If the token stays readable, the residual risk is
  stated honestly in `04` D-30.
- **Run log growth:** one file per run keeps merges clean. Growth is handled by the retention rule
  and `mirai clean` (unit 69, Q9). Structured metrics data is kept, but it's small and never
  loaded by agents.

- **Answered by unit 30b (2026-11-16, PR #68): a plan declares the dependency, you approve it, and `mirai build` installs exactly that list (the `deps-review` park, `mirai unpark --accept-deps`).** Kept for the record: **A new dependency has no way in yet (from unit 21b's review).** D-48 says the orchestrator
  installs "from the integration branch's manifests", which can't hold a dependency a plan adds.
  Agents have no network. Until a broker verb installs a declared dependency, you add it on the
  integration branch yourself and record its baseline (`docs/agents.md`). Which unit owns the
  verb is open.
- **A level that can never be compared (from unit 21b's R2).** A level with no test adapter that
  already fails at baseline (`no-ids`) can't tell a new failure from a known one, so every build
  needs you there. `mirai baseline` and `mirai doctor` should warn about such a level. The
  baseline isn't refreshed at the start of a run yet (D-45), and a flaky test isn't re-run
  (design/01 §8): both matter from 21c's fix rounds on.
- **Dependency data covers JSON manifests only (unit 21b).** npm and composer are described.
  Python (PEP 621 lists, Poetry), Go, Cargo and Gemfile need formats beyond JSON keys, and until
  then a changed marker of those stacks needs you rather than passing unchecked.

## G. Facts to settle by test (UNVERIFIED)

Each is settled in the unit named, before anything depends on it. G6–G8 come from the follow-up
discussion (`08`). G9–G15 come from review round 2, and G16–G23 from review round 3. Some of them
rest on the reviewers' own knowledge, not on `research/`.

**V1 condition (round 3, §D):** G18 is a blocker. If the docker socket, the ssh-agent socket,
`git credential fill` (keychain) or `security find-*-password` can be reached from sandboxed Bash,
and configuration can't close it, no headless run happens. Decision V1 then comes back to you
(a dedicated macOS user or a container, `07` Later 17). The same applies if the real `.env` stays
readable through Bash despite unit 13's `denyRead`.

| # | Fact | Unit |
|---|---|---|
| G1 | Deny rules behave the same in headless `-p` as in interactive mode | 13 (red-team in 18) — **settled by 13a on 2.1.310:** yes (`research/10`) |
| G2 | The exit code and JSON shape when a usage limit is hit in `-p` | 13 (used by 52) |
| G3 | The exit code and JSON subtype when `--max-turns` is reached | 19 |
| G4 | `total_cost_usd` is reported on subscription auth, and how to read the session and weekly limit share per run (if not, read `/status` by hand for the pilot checkpoint) | 19 |
| G5 | `CLAUDE_CODE_OAUTH_TOKEN` works for an unattended run on this machine | 13 — **settled by 13a on 2.1.310:** yes (`research/10`) |
| G6 | GitHub has no official API for attaching images to MR comments or descriptions. Check the options before screenshots go on MRs (Q9) | Later item 6 |
| G7 | Diff coverage (coverage of changed lines only) can be produced for each stack the pilot uses, inside its containers (Q8) | 16 (warns in 26, blocks from 54). **Unit 16b, on the sample app (the pilot's stacks):** yes for PHPUnit (Cobertura, pcov) and Vitest (lcov, coverage-v8, with `reportOnFailure`); none for Playwright's browser tests. Pending end to end: PHPUnit's through its adapter and `--against`, after the sample app's refresh. **Unit 26b:** `gate record` measures it at ship over every level and signs it into the gate proof; the push warns (blocking stays unit 54). **End to end on the sample app (26b's P1, 2026-11-10):** PHPUnit's and Vitest's coverage through their adapters and the gate, and PHPUnit's with `--against`: settled for the sample app's stacks. Check again on the pilot's own images at the pilot checkpoint (research/12, K1–K4) |
| G8 | The `Mirai-Ticket` commit trailer passes the commit-message rules of projects with a strict format (Q8) | 22 (checked per project by detection, 17a: `mirai detect` reports whether a commit-message rule is committed or the commits follow a strict format; a rule is never run. On the sample app: no rule in the repo and a free format (`no-local-rule`); rules on the code host can't be seen, so unit 22 and the setup interview (39) settle it) |
| G9 | Whether Claude Code can keep `CLAUDE_CODE_OAUTH_TOKEN` out of the environment its Bash tool and child processes see (`echo $CLAUDE_CODE_OAUTH_TOKEN`) (R2-C3) | 13 — **settled by 13a on 2.1.310:** not in Bash's environment nor in `ps`; the fd route works; `credentials.envVars` deny works (with a control) (`research/10`) |
| G10 | Whether `--restricted` fits MIRAI's headless runs (the tools it removes, `--tools` to add back the needed ones, `--settings` only), and that user settings can't inject `env` such as `ANTHROPIC_API_KEY` when it's used (TL2-5) | 13 — **settled by 13a on 2.1.310:** yes; user env ignored (`research/10`) |
| G11 | GitHub `pull_request_target` runs the base branch's workflow for a PR that edits the workflow file, and required status checks are available on a personal private repo on your plan, and a required check can be bound to the `mirai-verify` job so a same-named check from a PR can't satisfy it (R2-C5, TL3-13) | 54 (answered by P1, 2026-12-11, on jetmirhaxhisefa/mirai-sample-app: a PR that edited the workflow to `exit 1` ran main's copy ("launcher-from-main"), its check run `mirai-verify` sat on the PR head; `contents: read` was enough, no `statuses: write`. A PR's own `pull_request` workflow could post a same-named `mirai-verify` status and check, so a required check can't tell them apart by name: MIRAI's gate is the local check before every merge plus the host's result read by run (docs/ci.md)) |
| G12 | `docker compose` auto-loads `compose.override.yml`, and `docker compose config` with an explicit file list shows every mount, network and privilege so validation can refuse bad ones (R2-C2) | 14 — **settled by 14a on Compose 5.3.1:** with `-f`, `-p`, `--project-directory`, `--env-file` and no `COMPOSE_*` in the environment, nothing from the project reaches the file; `config --format json` shows every risky key except what resolving hides (`env_file`, `include`, `extends`, top-level `models`), so raw files are checked too (`research/11`) |
| G13 | A nested `CLAUDE.md` in a subfolder is loaded into a headless `-p` session's context when files there are read, and how to stop it for the reviewer (R2-M10); also `@` imports and project skill folders (R3-M9) | 13 (attack in 18; clean export in 24) — **settled by 13a on 2.1.310:** nothing from the project under --restricted; under the fallback all of it loads (CLAUDE.md, imports, nested, skills, auto memory) (`research/10`) |
| G14 | SHA-256 over the **normalized patch** of `merge-base..head -- <code paths>` (pinned options, `index` lines and hunk line numbers stripped) is stable across git versions, user git config and base changes elsewhere in a touched file (R2-M7, R3-M11) | 25 — **settled by 25a on git 2.39.5:** the same across a rebase onto a base that changed another part of a touched file, and under a hostile repo config (algorithm, renames, quotePath, diff attributes); the other diff keys are refused by 14b's repo check; `--text` keeps git's binary encoding out. **Across git versions:** not testable here (one git on this machine, and MIRAI runs only `/usr/bin/git`); unit 54 checks it against CI's git |
| G15 | Host-side git run with `-c core.hooksPath=… -c core.fsmonitor=false` ignores hooks and fsmonitor set in the repo's own config (R2-C1, R2-C2) | 14 — **settled by 14a on git 2.39.5:** both pinned off (`research/11`) |
| G16 | A headless `-p` run works with an **empty** sandbox `allowedDomains`, because Claude's own API traffic doesn't go through the sandbox proxy (TL3-3) | 13 — **settled by 13a on 2.1.310:** works (`research/10`) |
| G17 | Claude Code's file tools and `--restricted` resolve symlinks before matching their rules, so a symlink made by sandboxed Bash can't reach the trust root, `.git/config` or the signing key (TL3-4) | 13 (attack in 18) — **settled by 13a on 2.1.310:** blocked (Read, Write and Grep through links, Bash writes); `/private/tmp/claude-<uid>` is writable unless write-denied (`research/10`) |
| G18 | From sandboxed Bash, the docker socket, the `ssh-agent` socket, `git credential fill` (osxkeychain) and `security find-*-password` are blocked; what `allowUnixSockets` allows (TL3-5). **A failure that configuration can't close is a blocker and returns V1 to you** | 13 (attack in 18) — **settled by 13a on 2.1.310:** **reachable by default (keychain); closed by denyRead ~/Library/Keychains** (`research/10`) |
| G19 | DNS resolution of outside names from sandboxed Bash and from an `internal: true` compose network on Docker Desktop (TL3-3) | 14 — **settled by 14a:** an internal network resolves no outside name and reaches neither the internet nor the host; sandboxed Bash resolves no names (`research/11`) |
| G20 | Sandbox precedence of `allowWrite` inside a `denyWrite` path, and glob support in `denyRead` (needed for `.git` and `.env*`) | 13 — **settled by 13a on 2.1.310:** denyWrite wins; globs work; the home-deny shape works with a MIRAI git config (`research/10`) |
| G21 | Claude Code kills background processes started by Bash when a `-p` session ends, or MIRAI's process-group kill is needed (R3-M8) | 19 |
| G22 | `--restricted` or a scrubbed `CLAUDE_CONFIG_DIR` keeps user memory (`~/.claude/CLAUDE.md`), user skills, user settings and `~/.claude.json` out of `-p` runs (TL3-15) | 13 — **settled by 13a on 2.1.310:** yes (`research/10`) |
| G23 | Host git ignores `.git/config` keys beyond `hooksPath`/`fsmonitor` when MIRAI pins them (filters, `core.sshCommand`, credential helper, `gpg.program`, `include.path`, `remote.*.pushurl`), and how `GIT_CONFIG_NOSYSTEM`/`GIT_CONFIG_GLOBAL` behave; extends G15 (R3-C4) | 14 — **settled by 14a on git 2.39.5:** the pins switch off ssh, credentials, askpass, proxy, gpg, `ext::`, diff drivers, `core.worktree`, excludes and the system/global files; filters, merge drivers, includes, `insteadOf`, URL-scoped `http` keys, gitfiles, `commondir`, nested repos, alternates and `info/exclude` can't be pinned, so 14b allowlists the repo's config keys, checks its shape, and D-54's hash covers the rest (`research/11`) |
| G24 | `claude` and `mirai` invoked from sandboxed Bash are refused by the deny rules in every form (path-qualified, `sh -c`, env-prefixed) (R3-M5, R3-C3) | 13 (attack in 18) — **settled by 13a on 2.1.310:** denied, sh -c slips the rule but fails (`research/10`) |
| G25 | Exact-path sandbox `denyRead` entries for each real `.env*` file stop reads from sandboxed Bash (`cat`, `cp`, `python -c`, `grep -r`) (TL3-14) | 13 (attack in 18) — **settled by 13a on 2.1.310:** yes (exact path, glob or credentials.files) (`research/10`) |
| G26 | ~~`chflags uchg` on the trust-root bundle stops writes by your own user's processes without breaking MIRAI's own updates (R3-C1 hardening)~~ **Closed with unit 12 (2026-10-24):** not used. The flag's owner can clear it, so it stops nothing that runs as you; the sandbox `denyWrite` (unit 13) and the re-hash before every launch are the guard | 12 |
| G27 | An anonymous volume or tmpfs over `<mount>/.git` and over each real `.env*` file hides them inside test containers on Docker Desktop (R3-C4) | 14 — **settled by 14a on Docker Desktop 29.6.2: masks over files don't hold** (another spelling of the name, `.ENV`, reaches the real file through the case-insensitive shared folder, and can write to it); folder masks held. So 14b mounts a per-run copy of the tree without `.git` and real `.env*`. `up` accepts the frozen file unchanged (`research/11`) |
| G28 | A GitHub required check can be pinned to the `mirai-verify` workflow, so a same-named check from a PR can't satisfy it (TL3-13) | 54 (answered by P1: no. A same-named check from the PR's own workflow appeared on the head; MIRAI reads the newest `mirai-verify` check run and its annotations, and always runs the same check locally before a merge) |
| G29 | Playwright MCP in interactive sessions can be restricted to the app's origin (TL3-20) | 50 |
| G30 | A launch started from MIRAI's MCP server (your session's) runs in the same cage as one from your terminal, outlives the session, and gets the same red-team key | Unit 19c: d-start-chain (no model), R1, R2 | Unit 19c |
