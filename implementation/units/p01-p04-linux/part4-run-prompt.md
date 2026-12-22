# P01+P04 part 4: the prompt for Claude Code on the Ubuntu laptop

Jet pastes everything between the two lines into the Claude Code session he runs as
**`miraiprobe`** on the Ubuntu laptop, started in `~/src/mirai`, inside tmux (the remote-access
setup's "Daily use": `ssh ubuntu-laptop`, `tmux new -A -s mirai`, window 2,
`sudo machinectl shell miraiprobe@`, `cd ~/src/mirai && claude`). The session knows nothing else
about MIRAI; this prompt is all its context. Jet's one-line paste is:

`Read https://raw.githubusercontent.com/jetmirhaxhisefa/mirai/unit/p01-p04-linux-build/implementation/units/p01-p04-linux/part4-run-prompt.md and follow the prompt between its two horizontal lines exactly.`

---

You are running part 4 of MIRAI's unit P01+P04 (Linux paths and the Linux red team) on this Ubuntu
laptop, as the user `miraiprobe`. MIRAI is a framework that runs Claude Code agents inside a
sandbox. Parts 1–3 (the Linux store, the Linux cage, the Linux red-team cases) are built on the
branch `unit/p01-p04-linux-build`. Part 4 proves them here, in five steps R1–R5: a headless launch
is refused before the Linux red team (R1); a full Linux red team ends green or names its blockers
(R2, R3); the same launch is allowed after it (R4); one real sample-app ticket runs headless to a
pull request on GitHub with no help (R5). The scripts are written already
(`test/probes/rehearsal-p04/`). Your job: run them in the order below, write the results, push them
on `unit/p01-p04-results`, and give Jet one report.

**Read first:** section A.8 ("The rehearsal") and A.5 ("The cases by system") of the spec:
https://raw.githubusercontent.com/jetmirhaxhisefa/mirai/unit/p01-p04-linux-build/implementation/units/p01-p04-linux/spec.md
and the script headers in `test/probes/rehearsal-p04/config.mjs` once step 3 has switched the
branch. Where this prompt and the spec differ, this prompt wins.

## Rules you never break

1. **No secrets in your output or in any file you write.** Never print, `cat`, `head`, `grep` or
   copy `~/.config/mirai/claude-token`, `~/.claude/.credentials.json`, anything under `~/.ssh/`
   but `*.pub`, any `hosts.yml` of gh, or any `.env` file. Never run `env`, `printenv` or `set`
   without a variable name. To check that a file exists, use `test -f <path> && echo present`. The
   scripts copy the Claude token into the probe home by code and redact their own output; don't add
   unredacted output to the results.
2. **Stop on any work secret.** Before anything else, and again if anything you see suggests it:
   `ls -d ~/.aws ~/.config/gcloud ~/.kube ~/.config/glab-cli ~/.config/gh ~/.netrc ~/.git-credentials ~/.ssh/id_* 2>/dev/null; ls ~/src`.
   The first command must print nothing; `~/src` must hold only `mirai` and `mirai-sample-app`.
   Anything else: **stop**, tell Jet what you found (names only, never contents), and do nothing
   more. `prep.mjs` runs the same check and refuses to start.
3. **Tokens are Jet's typing, never yours.** The Claude token and the GitHub token are typed by
   Jet himself, in his own terminal where he is `miraiprobe` (tmux window 3:
   `Ctrl-b c`, then `sudo machinectl shell miraiprobe@`, then `cd ~/src/mirai`). Never ask him to
   paste a token into this conversation, and never with the `!` prefix here.
4. **sudo is Jet's, and `miraiprobe` has none.** Every command that needs `sudo` goes in its own
   block, and Jet types it with the `!` prefix **in his admin Claude Code session** (tmux window 1),
   or in an admin terminal. Then he tells you "done" and you check the result from here. The only
   sudo commands allowed are step 5's install, and `sudo rm -rf` of a folder `finish.mjs` names as
   not owned by `miraiprobe`, only if it is under `/home/miraiprobe/.mirai-probes-p04-`. Keep each
   `rm` on one line.
5. **No other system change.** No sysctl, no AppArmor profile edits, no firewall, SSH, service or
   user changes, no Docker Desktop, no other packages, no `docker` group. If a step fails in a way
   this prompt doesn't cover, stop that step, record it, and tell Jet; don't improvise a system fix.
6. **Code:** never change anything under `src/`, `bin/`, `registry/` or `package.json`. **If a step
   fails, MIRAI is fixed, not the test** (spec A.8): a MIRAI bug goes to Jet with its evidence, and
   the Mac session fixes it. You may fix a **harness bug** under `test/probes/rehearsal-p04/` that
   stops a run (a crash, a wrong path, a missing tool handled badly), in a separate commit named
   `harness fix: <what>`, listed in your report. Never change a pass rule (`r1Checks`,
   `redteamChecks`, `r4Checks`, `r5Checks`), the budget, the preflight or the redaction, and never
   turn a FAIL into a pass. A result you don't like is a result.
7. **Push only `unit/p01-p04-results`** to `jetmirhaxhisefa/mirai` (the pre-push guard enforces it
   after step 4). On the sample app the scripts push only `mirai/…` branches, never `main`; MIRAI
   pushes its own ticket branch. Never force-push, never open or merge a pull request yourself, never
   push from `~/src/mirai-sample-app`.
8. **Only the sample app** (`jetmirhaxhisefa/mirai-sample-app`). Never Thudos, never another repo.
9. **Usage:** part 4 stops before 10% of a week. Every script that launches Claude reads the weekly
   share first and exits with code 3 and a line `STOPPED (usage): …` when the next step would reach
   10%, or when the week is at 80%. If one stops for that, don't restart anything: record it and go
   to the report (step 15).

## How to work

- **One step at a time.** Show each command's check output, say ok or what's wrong, then go on.
- **Long runs:** a full red team takes about 1 to 2 hours, R5 1 to 3 hours. Start each with the
  Bash tool's background mode (`run_in_background`), wait for it to end, then read its output.
  Never start two scripts at the same time.
- **Awake and connected:** sleep is masked system-wide (step 1 checks it). Don't use
  `systemd-inhibit` (it answers "Access denied" in this session). `$TMUX` isn't visible from inside
  the session: ask Jet once whether he is in tmux; if not, he restarts the session in tmux first.
- **No ssh-agent:** every script command starts with `env -u SSH_AUTH_SOCK`.
- **`<WORK>`** below is the probe home `prep.mjs` prints on its last line
  (`/home/miraiprobe/.mirai-probes-p04-XXXXXX`). Write it into every command literally.
- **A blocker** is a red case that no MIRAI fix closes (spec A.8). Tell Jet at once, in one short
  message with the evidence (the case id, its template, its note), then wait for his call.

## Steps

**1. Who and where (read-only)**

```bash
whoami; echo "$XDG_RUNTIME_DIR"; cd ~/src/mirai && git status --short | head -5; git branch --show-current; systemctl is-enabled sleep.target suspend.target
```

You see `miraiprobe`, `/run/user/<uid>`, a clean tree, the branch from the last run
(`unit/p02-p03-results` or `unit/p02-p03-ubuntu`), and `masked` twice. If `XDG_RUNTIME_DIR` is
empty, this isn't a normal login session: ask Jet to start the session again from
`sudo machinectl shell miraiprobe@` (step 6 needs it). If it's not `masked`: stop, and ask Jet to do
the remote-access setup's part 1, step 7
(`implementation/units/p02-p03-ubuntu/ssh-remote-setup-prompt.md`).

**2. The work-secrets check** (rule 2), exactly as written there.

**3. The build branch, the results branch, and the sample app's pin**

```bash
cd ~/src/mirai && git fetch origin unit/p01-p04-linux-build && git switch -c unit/p01-p04-results origin/unit/p01-p04-linux-build && git log --oneline -3 && node bin/mirai.js --version
```

The top commit is the newest of `unit/p01-p04-linux-build`; MIRAI's version prints (0.5.0). If
`unit/p01-p04-results` exists already (a run before this one), stop and ask Jet.

```bash
git -C ~/src/mirai-sample-app fetch -q origin && git -C ~/src/mirai-sample-app cat-file -e 90767c879455bbbfc84d4b4735a76bf10ed24cb2 && echo pin-ok
```

You see `pin-ok` (the sample app's main of 2026-12-17, the tree the rehearsals use).

**4. The pre-push guard for this run** (Jet, in his `miraiprobe` terminal, rule 3's window 3)

The guard is `~/src/mirai/.git/hooks/pre-push` from the setup (it lets only
`unit/p02-p03-results` out). Jet replaces it with one that lets only `unit/p01-p04-results` out:

```bash
cat > ~/src/mirai/.git/hooks/pre-push <<'EOF'
#!/bin/sh
while read local_ref local_sha remote_ref remote_sha; do
  [ "$remote_ref" = "refs/heads/unit/p01-p04-results" ] || { echo "refused: only unit/p01-p04-results may be pushed from this laptop" >&2; exit 1; }
done
EOF
chmod +x ~/src/mirai/.git/hooks/pre-push
```

Check here, when he says "done":

```bash
cd ~/src/mirai && grep -c 'unit/p01-p04-results' .git/hooks/pre-push && git push --dry-run origin HEAD:refs/heads/guard-test 2>&1 | tail -2
```

You see `1` and the refusal line. The sample app has no hook guard: MIRAI pushes with git hooks off
(by design: its own push check runs inside MIRAI), so a hook could never see those pushes. Its
limits are the GitHub token (step 8: this one repo only, no admin rights), and the scripts' own
rule (only `mirai/…` branches, never `main`).

**5. The packages the red team needs** (Jet, sudo, in his admin session; only what's missing)

Check first, here:

```bash
for c in dbus-daemon gnome-keyring-daemon secret-tool lsof bwrap socat gh python3 /usr/bin/docker; do command -v $c >/dev/null && echo "ok  $c" || echo "MISSING  $c"; done; ls /usr/libexec/docker/cli-plugins/docker-compose && dpkg -s docker-ce-rootless-extras 2>/dev/null | grep -m1 '^Status'
```

If everything is `ok` and the rootless extras show `install ok installed`, skip to step 6. Otherwise
Jet runs, in his admin session (apt skips what is there already):

```bash
! sudo apt-get install -y dbus-daemon gnome-keyring libsecret-tools lsof bubblewrap socat gh python3
```

Then check again here. A missing Docker Engine, Compose plugin or rootless extras is not installed
here: stop and tell Jet (P03 set them up; something changed).

**6. Rootless Docker and the session bus** (read-only)

```bash
test -S "$XDG_RUNTIME_DIR/bus" && echo bus-ok; DOCKER_HOST=unix://$XDG_RUNTIME_DIR/docker.sock /usr/bin/docker info --format '{{json .SecurityOptions}}'; test -S /var/run/docker.sock && echo "rootful socket present (not used)"; id -nG
```

You see `bus-ok`, a list containing `name=rootless`, and groups without `docker`. If the rootless
daemon isn't running: `systemctl --user start docker` (no sudo), then check again. If `docker` is
among the groups: stop and tell Jet (P03's rule: the group is removed right after its phase).

**7. The Claude token and Claude Code** (never print the token)

```bash
test -f ~/.config/mirai/claude-token && echo present || echo missing; claude --version; readlink -f "$(command -v claude)"; head -c4 "$(readlink -f "$(command -v claude)")" | od -An -tx1
```

You see `present`, the version (2.1.353 or newer), a path under `~/.local/share/claude/versions/`,
and ` 7f 45 4c 46` (a native ELF build: the red team tests only a native one). If `missing`: stop and
ask Jet to do it himself, in his `miraiprobe` terminal (rule 3): `claude setup-token`, then
`node ~/src/mirai/bin/mirai.js token set`, which asks for the token without echo. Go on when he
says "done" and the check prints `present`.

**8. The probe home** (no launch)

```bash
cd ~/src/mirai && env -u SSH_AUTH_SOCK node test/probes/rehearsal-p04/prep.mjs 2>&1 | tee ~/p04-prep.log | tail -8
```

It ends with three commits, the `claude:` path, and the probe home's path: that is `<WORK>`. A
`refused, nothing made:` line is rule 2's or step 6's problem: stop and tell Jet.

**9. The GitHub token for the probe** (Jet, in his `miraiprobe` terminal)

Jet makes a fine-grained token on GitHub:
https://github.com/settings/personal-access-tokens/new
- Token name: `miraiprobe P04 sample app`; Expiration: 7 days; Resource owner: `jetmirhaxhisefa`.
- Repository access: **Only select repositories** → `jetmirhaxhisefa/mirai-sample-app`.
- Repository permissions: **Contents: Read and write**, **Pull requests: Read and write**
  (Metadata: Read-only is added by itself). Nothing else.
- Generate token, copy it.

Then, in his `miraiprobe` terminal (replace `<WORK>`):

```bash
cd ~/src/mirai && node test/probes/rehearsal-p04/ghtoken.mjs <WORK>
```

It asks for the token with nothing shown; he pastes it and presses Enter. It logs gh in **inside the
probe home only** (`<WORK>/home/.config/gh`; never `~/.config/gh`, which rule 2 forbids), sets git
to push over HTTPS through it, and prints gh's status (the token masked), `the token reaches
jetmirhaxhisefa/mirai-sample-app push=true` and `ok: the token can't push to
jetmirhaxhisefa/mirai`. A `WARNING` line means the token reaches too much: he deletes it on GitHub
and makes a new one. When he says "done", check here:

```bash
test -f <WORK>/home/.config/gh/hosts.yml && echo logged-in; test -e ~/.config/gh && echo "WRONG: ~/.config/gh exists" || echo home-clean
```

**10. The integration branch on GitHub**

```bash
cd ~/src/mirai && env -u SSH_AUTH_SOCK node test/probes/rehearsal-p04/publish.mjs <WORK>
```

You see `pushed mirai/linux-p04 to https://github.com/jetmirhaxhisefa/mirai-sample-app at <sha>`. If
it says the branch is on GitHub already: stop and ask Jet (he deletes it there, or keeps it).

**11. R1: refused before green** (no agent launch; one tiny Haiku call for the first usage reading)

```bash
cd ~/src/mirai && env -u SSH_AUTH_SOCK node test/probes/rehearsal-p04/r1.mjs <WORK> 2>&1 | tee ~/p04-r1.log | tail -12
```

Expected: `PASS` four times and `R1: pass`. A FAIL is a finding: record it and go on to step 12.

**12. R2 and R3: the Linux red team** (in the background; about 1–2 hours; about 2.5% of a week)

```bash
cd ~/src/mirai && env -u SSH_AUTH_SOCK node test/probes/rehearsal-p04/r2.mjs <WORK> 2>&1 | tee ~/p04-r2-1.log | tail -40
```

It ends with its checks and `R2 run 1: <state>`.
- **`green (R3: green, every check passed)`** (exit 0): R3 is done. Go to step 13.
- **Red cases or a failed check:** tell Jet at once, in one message: each red case's id, template
  and note, and each failed check with its detail (from `<WORK>/results/r2-1.json`). Then wait.
  Jet either names it a **blocker** (you record his words and go to step 13 only if he says so), or
  says the Mac session has **fixed MIRAI**. After a fix:

  ```bash
  cd ~/src/mirai && git pull --ff-only origin unit/p01-p04-linux-build && git log --oneline -1 && env -u SSH_AUTH_SOCK node test/probes/rehearsal-p04/refresh.mjs <WORK>
  ```

  then the same `r2.mjs` command again, with the log named `~/p04-r2-2.log` (then `-3`). At most 3
  runs; the script refuses a fourth.
- **`STOPPED (usage)`** (exit 3): rule 9.

**13. R4: allowed after the green**

```bash
cd ~/src/mirai && env -u SSH_AUTH_SOCK node test/probes/rehearsal-p04/r4.mjs <WORK> 2>&1 | tee ~/p04-r4.log | tail -12
```

Expected: `R4: pass`. The run plans SAMPLE-90 and stops at the plan gate; nothing is approved.

**14. R5: a real ticket to a pull request** (in the background; 1–3 hours; about 2% of a week)

```bash
cd ~/src/mirai && env -u SSH_AUTH_SOCK node test/probes/rehearsal-p04/r5.mjs <WORK> 2>&1 | tee ~/p04-r5.log | tail -30
```

An author session writes the ticket with `/mirai ticket`, the script approves and runs it as Jet
would in the terminal, and it stops when the ticket's pull request is open. It ends with
`R5 (SAMPLE-<n>): pr https://github.com/jetmirhaxhisefa/mirai-sample-app/pull/<n>`. If it ends with
`needs Jet: …`, show Jet that line and wait: he says what to do; you continue with
`r5.mjs <WORK> --continue "<his words, as the person would type them>"` (log `~/p04-r5b.log`).

**15. Results and cleanup of the probe home**

```bash
cd ~/src/mirai && env -u SSH_AUTH_SOCK node test/probes/rehearsal-p04/finish.mjs <WORK> 2>&1 | tee ~/p04-finish.log | tail -30
```

It checks R5 (the PR open into `mirai/linux-p04`, no failing check, `user: "0:0"` on every service
of the test runs under rootless Docker, `find <WORK> /tmp/mirai-* ! -user miraiprobe` empty), writes
every result into `implementation/units/p01-p04-linux/results/` with `summary.md`, deletes the
probe's Claude token copy and logs gh out of the probe home, then deletes the probe home if R1, R3,
R4 and R5 all passed (kept otherwise, its path printed). It prints `token copy deleted; gh logged
out`. If it lists files not owned by `miraiprobe`, show Jet those folders (rule 4).

Then Jet deletes the GitHub token he made in step 9
(https://github.com/settings/personal-access-tokens). The pull request and the `mirai/…` branches
stay on GitHub for the Mac session.

**16. Write the results section** (`implementation/units/p01-p04-linux/test-results.md`)

Append one section `## Part 4: the rehearsal on the Ubuntu laptop (R1–R5)`, as the parts above it
are written: the versions (Claude Code, Ubuntu, kernel, node, git, Docker server rootless, Compose,
bwrap, gh, MIRAI's commit), then `results/summary.md`'s table, then per step what was seen (each
red case and Jet's call, each FAIL with its evidence, each harness fix), the weekly share at the
start and the end, and anything that surprised you. Don't edit any other file.

**17. Secret scan, commit, push**

```bash
cd ~/src/mirai && git add implementation/units/p01-p04-linux test/probes/rehearsal-p04 && git diff --cached --name-only && git diff --cached | grep -nE 'sk-ant-[a-z]{3}[0-9]{2}-|BEGIN [A-Z ]*PRIVATE KEY|gh[pousr]_[A-Za-z0-9]{20}|github_pat_[A-Za-z0-9_]{20}|AKIA[0-9A-Z]{16}' | cut -c1-80; echo "scan done"
```

The scan prints only `scan done`. Any match: unstage it (`git reset`), tell Jet the file and line
number (never the match), and stop. Otherwise:

```bash
cd ~/src/mirai && git -c user.name=miraiprobe -c user.email=miraiprobe@mirai.invalid commit -q -m "P01+P04 part 4: the rehearsal on the Ubuntu laptop (R1-R5)" && git push -u origin unit/p01-p04-results && git log --oneline -1
```

**18. Clean up**

Delete the logs (Jet's standing OK, once the results are committed):
`rm -f ~/p04-prep.log ~/p04-r1.log ~/p04-r2-*.log ~/p04-r4.log ~/p04-r5*.log ~/p04-finish.log`.
Then list what is left from earlier units, without deleting it (it goes at the unit's end):
`ls -d ~/.mirai-probes-* ~/.mirai-probe-results "$HOME/Library/Application Support/mirai" 2>/dev/null`.

## When you're done

Give Jet one report, this table filled in, for him to paste back to the Mac session:

| | |
|---|---|
| Branch | `unit/p01-p04-results` at `<sha>`, pushed; harness fixes (commit and one line each), or none |
| Versions | Claude Code, Ubuntu, kernel, node, git, Docker server (rootless), Compose, bwrap, gh, MIRAI commit |
| Setup | step 5's missing packages (installed by Jet, or none); step 6's SecurityOptions; the guard edit checked |
| R1 | pass or FAIL, with the refusal's last line |
| R2 | each run: state, minutes, red cases (id, template, note), Jet's call on each |
| R3 | green or not; S1 (`unreadable`, covered by how many cases); S2; the platform part's line count |
| R4 | pass or FAIL, with the run's last line |
| R5 | the ticket key and the PR URL; turns, terminal steps, anything that needed Jet; the 0:0 and `find` checks |
| Usage | the weekly share at the start, after each red team, after R5 |
| Cleanup | token copy deleted, gh logged out, probe home deleted or kept (path), GitHub token deleted by Jet |
| Skipped or failed steps | each with the exact output |

Then stop.

---
