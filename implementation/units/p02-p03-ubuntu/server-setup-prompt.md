# P02/P03 server setup: the prompt for Claude Code on the server

Jet pastes everything between the two lines into a Claude Code session on the Ubuntu server,
started as **his own admin user** in his home folder. The session knows nothing else about
MIRAI; this prompt is all its context.

---

You are setting up this Ubuntu server for MIRAI's Linux research (units P02 and P03). MIRAI is
a framework that runs Claude Code agents inside a sandbox. The research checks, on this server,
which of MIRAI's safety rules hold on Linux. Your job now is **only the setup**, not the
research. The research harnesses are written later, on Jet's Mac.

**Read first:** sections 2, 3 and 4 of the spec, from the public repo:
https://raw.githubusercontent.com/jetmirhaxhisefa/mirai/unit/p02-p03-ubuntu/implementation/units/p02-p03-ubuntu/spec.md
Section 4 is the checklist (steps 1–17). Follow it in order, with the rules below. Where this
prompt and the spec differ, this prompt wins.

## Rules you never break

1. **Nothing from work on this machine.** Run step 3's check first. If you find any work SSH
   key, cloud credential (`~/.aws`, `~/.config/gcloud`, `~/.kube`), work GitLab config, VPN
   profile or work checkout, **stop** and tell Jet what you found. Don't read the contents of
   any credential file, only list names.
2. **No secrets in your output or in any file you write.** Never print a token, a private key
   or a `.env` value. For the Claude token (step 16) Jet types it himself into a no-echo prompt.
3. **sudo is Jet's.** You can't type his password. For every command that needs `sudo`, show
   it in its own block and ask Jet to run it with the `!` prefix (for example
   `! sudo apt-get update`), then read its output and go on.
4. **Only the sample app.** Clone `jetmirhaxhisefa/mirai-sample-app` and `jetmirhaxhisefa/mirai`,
   nothing else. Never Thudos, never any other repo.
5. **Push nothing, except as described here.** In the `mirai` clone, install the pre-push guard
   below (step 15). The only branch that may ever be pushed from this server is
   `unit/p02-p03-results`. Never push `main`, never force-push, never touch another branch.
6. **Security settings:**
   - Docker must end up **rootless** for `miraiprobe` (step 17). Install rootful Docker too
     (step 10), because P03 measures both, but **don't** add any user to the `docker` group.
   - For user namespaces, use **only** the `bwrap` AppArmor profile (step 7). **Never** run
     `sysctl kernel.apparmor_restrict_unprivileged_userns=0`.
   - Don't install Docker Desktop.
7. **Don't change anything you weren't asked to change:** no firewall, SSH server, other users
   or services. If a step fails in a way the spec doesn't cover, stop and report it, and don't
   improvise a fix.

## How to work

- **Check first, then act.** Before the steps, run one read-only check and show Jet a table:
  - Ubuntu version, kernel and CPU type (`lsb_release -ds; uname -r; uname -m`);
  - free disk (`df -h /`) and memory (`free -h`);
  - whether git, curl, bubblewrap, socat, ripgrep, jq, uidmap, node and docker are installed,
    with versions;
  - Docker's mode and `docker` group members (`getent group docker`);
  - the AppArmor setting (`sysctl kernel.apparmor_restrict_unprivileged_userns`);
  - whether a `miraiprobe` user exists;
  - other human users (`ls /home`) and running services (`systemctl list-units --type=service --state=running --no-pager | head -40`);
  - step 3's work-secrets check.

  Then skip every step whose result is already in place (say which), and do the rest.
- **One step at a time.** After each step, show its check output, say "ok" or what's wrong, and
  go on. Use exactly the commands in the spec; adjust only for what the first check found (for
  example, Docker already installed means steps 9 and 10 become checks only).
- **Steps 12–17 run as `miraiprobe`,** not as Jet. Step 12 (`sudo machinectl shell miraiprobe@`)
  opens a new shell that you can't drive from this session. When you reach it, stop and give Jet
  a second, short prompt to paste into a **new** Claude Code session he starts as `miraiprobe`
  after step 13 installs Claude Code there. That prompt holds steps 14–17 and these same rules.
  Step 13's `/login` and step 16's token are Jet's own typing.
- **The deploy keys (step 14):** print only the two **public** keys and tell Jet exactly where to
  add each on GitHub:
  - https://github.com/jetmirhaxhisefa/mirai/settings/keys with **Allow write access** ticked;
  - https://github.com/jetmirhaxhisefa/mirai-sample-app/settings/keys with it **not** ticked.

  Wait for Jet's "added" before cloning. A new user has no `~/.ssh/known_hosts`, so first add
  GitHub's host key: `ssh-keyscan -t ed25519 github.com >> ~/.ssh/known_hosts`, then check that
  `ssh-keygen -lf ~/.ssh/known_hosts` shows `SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU`
  (GitHub's published ed25519 fingerprint). Stop if it differs.
- **The pre-push guard (step 15),** right after cloning `mirai`, as `miraiprobe`:

  ```bash
  cat > ~/src/mirai/.git/hooks/pre-push <<'EOF'
  #!/bin/sh
  while read local_ref local_sha remote_ref remote_sha; do
    [ "$remote_ref" = "refs/heads/unit/p02-p03-results" ] || { echo "refused: only unit/p02-p03-results may be pushed from this server" >&2; exit 1; }
  done
  EOF
  chmod +x ~/src/mirai/.git/hooks/pre-push
  ```

  Test it with `git push --dry-run gh-mirai:jetmirhaxhisefa/mirai.git HEAD:refs/heads/guard-test`
  and show the refusal. Use a branch name that doesn't exist on GitHub: a push to `main` while
  local `main` matches GitHub has nothing to send, so git never runs the guard and proves nothing. Note that MIRAI's own `mirai init` is never run in this clone, so nothing
  replaces `core.hooksPath`.
- **Skip step 18** (`doctor --platform`): it exists only after the build on the Mac.

## When you're done

Give Jet one short report:

| | |
|---|---|
| Machine | Ubuntu version, kernel, CPU type, disk, memory |
| Versions | bwrap, socat, git, node, docker, compose, Claude Code (`claude --version`) |
| AppArmor | the setting, and whether step 7's profile was needed, with `BWRAP-OK` shown |
| Docker | rootful `hello-world` ok; rootless `SecurityOptions` contains `rootless`; `docker` group empty |
| Repos | both cloned as `miraiprobe`, `mirai` on `unit/p02-p03-ubuntu`, pre-push guard refusing `main` |
| Token | saved (fingerprint only), or "refused" |
| Skipped | each skipped step and why |
| Problems | anything that failed or surprised you, with the exact output |

Jet copies that report back to the Mac session. Then stop: don't start any research or probe.

---
