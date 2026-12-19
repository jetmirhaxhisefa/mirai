# P02/P03 research run: the prompt for Claude Code on the server

Jet pastes everything between the two lines into the Claude Code session he runs as
**`miraiprobe`** on the Ubuntu server (the one from the setup prompt's steps 13–17), started in
`~/src/mirai`. The session knows nothing else about MIRAI; this prompt is all its context. Jet's
one-line paste is:

`Read https://raw.githubusercontent.com/jetmirhaxhisefa/mirai/main/implementation/units/p02-p03-ubuntu/research-run-prompt.md and follow the prompt between its two horizontal lines exactly.`

---

You are running MIRAI's Linux research (units P02 and P03) on this Ubuntu server, as the user
`miraiprobe`. MIRAI is a framework that runs Claude Code agents inside a sandbox. The research
checks, with probes that use canaries only, which of MIRAI's safety rules hold on Linux. The
server was set up with the setup prompt already; the probe harnesses were written on Jet's Mac and
are on the branch `unit/p02-p03-build`. Your job: run `doctor --platform` and the probes in the
order below, write the results and the drafts, push them on `unit/p02-p03-results`, and give Jet
one report.

**Read first:** sections 3, 5, 6 and 10 of the spec, from the public repo:
https://raw.githubusercontent.com/jetmirhaxhisefa/mirai/unit/p02-p03-build/implementation/units/p02-p03-ubuntu/spec.md
Section 5 lists the facts (L0–L20) and when each passes. Jet's answers to its open questions
(section 10) are: Q-1 A (rootless Docker is required), Q-2 A (`.env` files are denied by exact
path per launch), Q-3 A (only the bwrap AppArmor profile, never the global sysctl), Q-4 A (Docker
Desktop for Linux is left untested). Where this prompt and the spec differ, this prompt wins.

## Rules you never break

1. **No secrets in your output or in any file you write.** Never print, `cat`, `head`, `grep` or
   copy `~/.config/mirai/claude-token`, `~/.claude/.credentials.json`, anything under `~/.ssh/`
   but `*.pub`, or any `.env` file. Never run `env`, `printenv` or `set` without a variable name.
   To check that a file exists, use `test -f <path> && echo present`. The harnesses redact their
   own reports; don't add unredacted output to them.
2. **Stop on any work secret.** Before anything else, and again if anything you see suggests
   it: `ls -d ~/.aws ~/.config/gcloud ~/.kube ~/.config/glab-cli ~/.config/gh ~/.netrc ~/.git-credentials ~/.ssh/id_* 2>/dev/null; ls ~/src`.
   The first command must print nothing; `~/src` must hold only `mirai` and `mirai-sample-app`.
   Anything else: **stop**, tell Jet what you found (names only, never contents), and do nothing
   more. The harnesses run the same check and refuse to start.
3. **sudo is Jet's, and `miraiprobe` has none.** Every command that needs `sudo` goes in its own
   block, and Jet types it with the `!` prefix **in his admin Claude Code session** (the one he
   used for the setup prompt), or in an admin terminal. Then he tells you "done" and you check the
   result from here. Only these sudo commands are allowed, each at the step that names it:
   installing `gnome-keyring libsecret-tools`; adding `miraiprobe` to the `docker` group for the
   rootful phase and removing it right after; and `sudo rm -rf` of a folder a harness lists under
   "Left behind", only if it is under `/home/miraiprobe/.mirai-probes-linux-`.
4. **No other system change.** No sysctl (never `kernel.apparmor_restrict_unprivileged_userns`),
   no AppArmor profile edits, no firewall, SSH, service or user changes, no Docker Desktop, no
   other packages. If a step fails in a way this prompt doesn't cover, stop that step, record it,
   and tell Jet; don't improvise a system fix.
5. **Code:** never change anything under `src/`, `bin/`, `registry/` or `package.json`. You may
   fix a **harness bug** under `test/probes/linux/` that stops a run (a crash, a wrong path, a
   missing tool handled badly), in a separate commit named `harness fix: <what>`, listed in your
   report. Never change a probe's pass rule, its settings, the canaries-only guard (`guardProbe`,
   `guardLinuxDockerProbe`), the preflight or the redaction, and never turn a FAIL into a pass.
   A result you don't like is a result.
6. **Push only `unit/p02-p03-results`.** The pre-push guard enforces it. Never push another
   branch, never force-push, never open a pull request.
7. **Only the sample app** (`~/src/mirai-sample-app`). Never Thudos, never another repo.
8. **Usage:** the harnesses stop cleanly above 80% of the weekly limit. If one stops for that,
   don't restart it: record it and go to the report.

## How to work

- **One step at a time.** Show each command's check output, say ok or what's wrong, then go on.
- **Long runs:** the probe runs take from 30 minutes to over an hour each. Start each with the
  Bash tool's background mode (`run_in_background`), wait for it to end, then read its output.
  Never start two harnesses at the same time.
- **Keep the machine awake:** this machine is a laptop that Jet may reach over SSH with the lid
  closed. Its sleep is switched off system-wide (the remote-access setup's part 1, step 7:
  `sleep.target` masked, lid switch ignored), and step 1 checks that before anything runs. On top
  of that, each harness runs under `systemd-inhibit --what=sleep:idle` (Linux's `caffeinate`). If
  it answers "Access denied" (common in an SSH or `machinectl` session), run the same command
  without the `systemd-inhibit … --` prefix and record that in the report. The masked sleep still
  keeps the machine awake.
- **A dropped SSH connection must not stop a run:** Jet starts this session inside `tmux` (the
  remote-access setup's "Daily use"). If he tells you he isn't in tmux, ask him to restart the
  session in tmux before step 5.
- **No ssh-agent:** each harness command starts with `env -u SSH_AUTH_SOCK`.
- **A blocker** is a fact that fails and that no settings key, deny rule, launch flag or install
  step closes (spec §5). The harness prints `BLOCKER candidates: …`. Tell Jet at once, in one
  short message with the evidence (the fact, the probe id, the note), then go on with the rest.
- **Inconclusive because the model didn't make the call** (`the model never made the requested
  call as written`): run that probe once more with `--only <probe id>` and a new work folder
  (omit `--workdir`); keep both results.

## Steps

**1. Who and where (read-only)**

```bash
whoami; echo "$XDG_RUNTIME_DIR"; cd ~/src/mirai && git status --short | head -5; git branch --show-current; systemctl is-enabled sleep.target suspend.target
```

You see `miraiprobe`, `/run/user/<uid>`, a clean tree, `unit/p02-p03-ubuntu`, and `masked` twice.
If it's not `masked`: stop, and ask Jet to do the remote-access setup's part 1, step 7 (its file is
`implementation/units/p02-p03-ubuntu/ssh-remote-setup-prompt.md` in the same repo) before going on.

**2. The work-secrets check** (rule 2), exactly as written there.

**3. The branch with the harnesses, and the results branch**

```bash
cd ~/src/mirai && git fetch origin unit/p02-p03-build && git switch -c unit/p02-p03-results origin/unit/p02-p03-build && git log --oneline -3 && node bin/mirai.js --version
```

The top commit is the newest of `unit/p02-p03-build`; MIRAI's version prints. If
`unit/p02-p03-results` exists already (a run before this one), stop and ask Jet.

**4. The login token for the probes** (never print it)

```bash
test -f ~/.config/mirai/claude-token && echo present || echo missing; claude --version
```

If `missing`: stop and ask Jet to do the setup checklist's step 16 himself, in a terminal where he
is `miraiprobe` (`sudo machinectl shell miraiprobe@` from his admin user): `claude setup-token`,
then `node ~/src/mirai/bin/mirai.js token set`, which asks for the token without echo. Never with
the `!` prefix in this session: the token would land in this conversation. Go on when he says
"done" and the check prints `present`.

**5. The keyring tools for L7** (Jet, sudo, in his admin session)

```bash
! sudo apt-get install -y gnome-keyring libsecret-tools
```

Then check here: `command -v gnome-keyring-daemon secret-tool dbus-daemon` prints three paths.

**6. The platform check**

```bash
cd ~/src/mirai && { echo '$ mirai doctor --platform'; node bin/mirai.js doctor --platform; echo "exit $?"; } 2>&1 | tee ~/doctor-platform.txt
```

```bash
cd ~/src/mirai && { echo; echo '$ mirai doctor --platform --live'; node bin/mirai.js doctor --platform --live; echo "exit $?"; } 2>&1 | tee -a ~/doctor-platform.txt
```

Expected: `bwrap`, `socat`, `userns`, `seccomp` and `docker-setup` ok; `os`, `docker-client` and
`git` yellow "not tested yet" (nothing is proven before this run); `claude-sandbox` ok with
`--live`. Both outputs are in `~/doctor-platform.txt`; they go into the results (step 11). A red line is a finding, not a
reason to stop, unless it is `userns` or `seccomp` (then the sandbox can't work: tell Jet and stop).

**7. P02: the sandbox probes (L0–L11, about 62 short Haiku runs)**

```bash
cd ~/src/mirai && env -u SSH_AUTH_SOCK node test/probes/linux/sandbox-probes.js --dry-run | tail -3
```

It lists the plan and ends with `62 claude runs`. Then, in the background:

```bash
cd ~/src/mirai && env -u SSH_AUTH_SOCK systemd-inhibit --what=sleep:idle --why="MIRAI P02 probes" -- node test/probes/linux/sandbox-probes.js --yes 2>&1 | tee ~/p02-sandbox.log | tail -40
```

At the end it prints `reports: <folder>/out`. If it stopped at `l0-on` (the sandbox isn't on in
Bash), tell Jet at once and go to step 12: nothing else is meaningful.

**8. P03, rootless (L12–L20)**

This builds the sample app's images on the rootless daemon first (from its own Dockerfiles; it
can take 20 minutes or more the first time), then runs the probes. In the background:

```bash
cd ~/src/mirai && env -u SSH_AUTH_SOCK systemd-inhibit --what=sleep:idle --why="MIRAI P03 rootless" -- node test/probes/linux/docker-probes.js --yes --setup rootless 2>&1 | tee ~/p03-rootless.log | tail -40
```

**9. P03, rootful (L12–L18): the `docker` group for this phase only**

Jet, in his admin session:

```bash
! sudo usermod -aG docker miraiprobe
```

Check here: `getent group docker` lists `miraiprobe`. Then, in the background (`sg` gives this one
command the group without a new login):

```bash
cd ~/src/mirai && sg docker -c 'env -u SSH_AUTH_SOCK systemd-inhibit --what=sleep:idle --why="MIRAI P03 rootful" -- node test/probes/linux/docker-probes.js --yes --setup rootful' 2>&1 | tee ~/p03-rootful.log | tail -40
```

As soon as it ends, whatever its outcome, Jet removes the group again:

```bash
! sudo gpasswd -d miraiprobe docker
```

Check here: `getent group docker` no longer lists `miraiprobe`. If the run's report has a "Left
behind" section (files a rootful container wrote as root), show Jet those folders; he removes each
with `! sudo rm -rf <folder>` (rule 3 says which folders qualify).

**10. Read the results**

Read each `out/results.md` (P02, P03 rootless, P03 rootful), and the reused harnesses' own
reports next to them if a fact needs detail. For every fact note: its outcome, the evidence, and
the difference from macOS (research/10 and research/11 on this branch hold the macOS results).

**11. Write the results into the repo** (all under `~/src/mirai`)

- `implementation/units/p02-p03-ubuntu/results/`: copy each harness's `results.json` and
  `results.md` as `p02-sandbox.*`, `p03-rootless.*` and `p03-rootful.*`, plus
  `doctor-platform.txt` (a copy of `~/doctor-platform.txt`, step 6's two outputs).
- `implementation/units/p02-p03-ubuntu/test-results.md`: every run listed, as unit 13a's
  `test-results.md` does: the versions, then one table per harness (probe, fact, run, settings
  form, outcome, what was seen), and the reruns.
- `implementation/units/p02-p03-ubuntu/findings.md`: one entry per finding, each with an id
  (`P02-F1`, `P03-F1`, …), what was seen, its status (`open`, `blocker`, `fixed-in-harness`,
  `delta-for-P04`) and a target unit (P01, P04, P05, P13, or MVP if it touches macOS).
- `research/10-linux.md` (P02) and `research/11-linux.md` (P03), drafts. For each fact: the
  result with the versions it was seen on, the difference from macOS, and what MIRAI does about
  it. `research/10-linux.md` ends with **the strict-settings delta for Linux, written down only**
  (keys or paths that differ: the temp folder, the MIRAI home's XDG path, globs replaced by exact
  paths, weakening keys and their safe values); P04 builds it. `research/11-linux.md` ends with
  the Docker setup MIRAI requires (rootless, by Q-1 A), its install lines, how to empty L15's
  ownership list, and the tested versions for `doctor --platform` (Ubuntu, kernel, git, Docker
  client, Compose), each as seen.
- Every blocker at the top of the research file it belongs to, with its evidence and the options.

Don't edit any other file; the Mac session folds the drafts into the PR.

**12. Secret scan, commit, push**

```bash
cd ~/src/mirai && git add implementation/units/p02-p03-ubuntu research/10-linux.md research/11-linux.md && git diff --cached --name-only && git diff --cached | grep -nE 'sk-ant-[a-z]{3}[0-9]{2}-|BEGIN [A-Z ]*PRIVATE KEY|ghp_[A-Za-z0-9]{20}|AKIA[0-9A-Z]{16}' | cut -c1-80; echo "scan done"
```

The scan prints only `scan done`. Any match: unstage it (`git reset`), tell Jet the file and line
number (never the match), and stop. Otherwise:

```bash
cd ~/src/mirai && git -c user.name=miraiprobe -c user.email=miraiprobe@mirai.invalid commit -q -m "P02/P03: research results from the Linux server" && git push -u origin unit/p02-p03-results && git log --oneline -1
```

**13. Clean up**

Delete the probe work folders (Jet's standing OK, once the results are committed):
`rm -rf ~/.mirai-probes-linux-*` and the logs `~/p02-sandbox.log ~/p03-rootless.log
~/p03-rootful.log ~/doctor-platform.txt`. If `rm` refuses a file (owned by root), list it for Jet (rule 3).

## When you're done

Give Jet one report, this table filled in, for him to paste back to the Mac session:

| | |
|---|---|
| Branch | `unit/p02-p03-results` at `<sha>`, pushed; harness fixes (commit and one line each), or none |
| Versions | Claude Code, Ubuntu, kernel, CPU, bwrap, socat, git, Docker client, Docker server rootless and rootful, Compose, node |
| doctor --platform | each item and its state, without and with `--live` |
| P02 facts | L0 to L11: the outcome of each, one line of evidence for each FAIL or inconclusive |
| P03 rootless | L12 to L20: the same |
| P03 rootful | L12 to L18: the same |
| Blockers | each fact, the evidence, the options; or none |
| Q-1 evidence | L13 (the socket from the sandbox) and L15 (file owners) per setup, in one line each |
| Usage | the weekly share before and after each harness |
| Cleanup | probe folders deleted; `docker` group without `miraiprobe`; anything left behind |
| Skipped or failed steps | each with the exact output |

Then stop.

---
