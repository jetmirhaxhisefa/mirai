# `mirai doctor` (units 29c and 47)

```
mirai doctor          # check everything; changes nothing
mirai doctor --fix    # repair what's safe, then check again
mirai doctor --unattended  # may an unattended run start? the start's checks, then one smoke launch: go or no-go
mirai doctor --night       # the same (its first name)
mirai doctor --smoke  # one tiny real launch (Haiku, about 30 s)
mirai doctor --json   # the items, for scripts (also with --night and --smoke)
```

Also `/mirai doctor`, `/mirai doctor --fix`, `/mirai doctor --night` (the same as `--unattended`) and `/mirai doctor --smoke` in your session (Claude Code asks you each time).

Each item is **ok**, **yellow** (works, but worth knowing) or **red** (something will fail). Every yellow and red item has a fix under `to do`; a red item that would stop a night says `(blocks a night)` there. The exit code is 0 when nothing is red, 5 when something is.

One set of checks has two uses (unit 47). Each item either **blocks a night** (the second column) or is a note. The night checks are the safety ones (the strict bundle, the red team, the trust root, the hooks, your key and the machine key, the merge gate) and the ones a night needs to get through (the login token, Claude's own login, the week's usage, Docker's free disk, the baseline, the test config, no run holding the run lock). `--json` gives each item's `night` too.

| Item | Blocks a night | Red when | Yellow when |
|---|---|---|---|
| Login | yes | no login token; with `--night`, its renewal (day 330) is due before the night ends (`doctor.night_hours`) | the token is 330 days old or more (it lasts a year); `ANTHROPIC_API_KEY` is set in your shell |
| Claude login | yes | `claude auth status`, run through the kept Claude Code with the token agents get, says it isn't logged in | — |
| Strict bundle | yes | a strict template doesn't match its hash | no trust root for the integration branch's commit yet |
| Red team | yes | none, stale or red for the Claude Code agents run (a stale one names what changed; a result from unit 47's split is stale until a full run, [red-team.md](red-team.md)) | a newer Claude Code is installed, not tested yet. Its one note, never a reason: an old machine result from unit 47 is left in MIRAI's home, no longer used (unit 47c) |
| Trust root | yes | MIRAI's files here don't match `mirai.lock`, or the trust root changed | no trust root for the integration branch's commit yet |
| Branch registry | no | it can't be read, or disagrees with the journal and the signed branch records | — |
| Merge gate | yes | with `--night`: the host can't be read while CI is set up (`unknown`) | `not set up`, `waiting for the default branch`, `unknown`; a warning below. `enforced` and `advisory` are ok. Every state ends with "your merge (mirai review-mr) is the final gate" ([below](#the-merge-gate-unit-54)) |
| Merge method | no | the host allows no merge commits (GitHub "Allow merge commits" off), or GitLab's merge method isn't "Merge commit", or it forces a squash: MIRAI merges with merge commits; the line names the one setting | the host's setting couldn't be read |
| Plan and week | yes | the next ticket would pass `usage.night_max`, `usage.week_max` or `usage.reserve`; your caps can't be read | no fresh usage reading (with `--night`, the smoke launch reads it, and the caps are checked again after it) |
| Store | no (yes when the store can't be opened at all) | a store file can't be read; a lock left by a process that's gone; the run state missing or off its log | — |
| Run lock | yes | before a run or a night: a run holds it (one run at a time across your projects) | a run holds it now; the next one waits |
| Hook's Node | yes | MIRAI's hooks aren't installed here; the pre-push hook runs a Node that isn't there (every push would fail) | — |
| Host CLIs | no | `gh` or `glab` recorded at a path that isn't there | none recorded |
| Agents' binary | no | the kept Claude Code is gone, or is for another CPU and can't run here | none kept yet; it's an Intel binary on Apple Silicon (runs through Rosetta) |
| Claude Code moves | no | agents haven't moved to a newer Claude Code for 7 days: new tickets don't start | a newer Claude Code is installed; agents still run the tested one |
| Your key | yes | no key, or it isn't on the integration branch, or it's revoked | `.mirai/keys` holds files that aren't keys |
| Team keys | no | — | no keys on the integration branch. The line lists every key by its owner's label (from its `.claim.json`; a key from before unit 54 has none: "no label"), human or machine, active or revoked, its fingerprint, and the commit and author that added it |
| Key at rest | yes | with `--night`: your key is protected and no machine key is on the integration branch (nobody types the passphrase at night), unless your key stays unlocked past the night's end | your key is a plain file; it's unlocked; no machine key, or it isn't committed; MIRAI's deny rules are missing |
| Session server | no | Claude Code has a `mirai` server MIRAI didn't register | not registered, or behind |
| Baseline | yes | with `--night`: none for the integration branch's commit, or an incomplete one | none for the integration branch's commit (the next run records it); an incomplete one |
| QA login | no | the feature map says a seeded login and the `qa-explore` service has no variable with its password ([verify-app.md](verify-app.md)) | none |
| Test config | yes | a test run would fail: a compose file or the env file missing, a level or check with no service, or a service no compose file has | no test levels in `[testing]`; no trust root yet |
| Stack health | no | a `[[repos]]` entry's `health` command failed (run once, 10 s at most): the repo and the command's last line | — |
| Ticket images | no | — | Docker didn't answer; images of tickets that no longer need them are left |
| Docker disk | yes | Docker's free disk is under half of `doctor.docker_min_free_gb` (10 GB by default); with `--night`, Docker doesn't answer | under `doctor.docker_min_free_gb`; Docker didn't answer; its disk limit couldn't be found |
| Banned words | no | — | the banned-word list has no review date, or its last review is over 90 days old |
| Context files | no | — | an approved context file changed or isn't approved; `business.md` was last approved over 180 days ago |
| Document store | no | the document store's setup or proof step fails | — |
| Public repo | no | — | the host says the repo is public, and `[resources]` has links: move them to your personal config (D-42); the host couldn't be asked |
| Overlays | no | the overlays can't be read | an agent's overlay isn't approved, or widens it with no red-team run covering it; an overlay or a project's own item isn't approved as it is now; MIRAI's template has a newer version, or other text, than a replacement template you approved ([overlays.md](overlays.md)) |
| Not rendered by MIRAI | no | — | a file committed under `.claude/`, `.cursor/` or `.codex/` that the lock doesn't mark rendered: an item added by hand, or one setup hasn't moved yet; the fix is `mirai custom add <path>` ([setup.md](setup.md)) |
| One machine | no | — | the journal has lines signed with a key that isn't this machine's and isn't revoked: MIRAI runs on one machine (D-52) |
| Notifications | no | — | never red: which channels are on (desktop, phone push); yellow when `[notify]` in your global file has a problem; says when the optional `terminal-notifier` isn't installed (with it, a click on a notification opens the run's report). See [notify.md](notify.md) |

When a check fails on several problems at once (the registry's, for example), its line names up to five of them, each with its file, line and reason, then how many more; when they are in MIRAI's own files (`.mirai/framework`), the fix is `mirai init --refresh`, then `mirai doctor` again. Ticket images says whether Docker was too slow to answer (60 s, for example while a red-team run's containers keep it busy) or failed, and why.

The verifier rungs (is Codex or Cursor installed and logged in) come with units 71 and 73, when MIRAI uses those tools.

## The system line (unit P01+P04)

The first line names the system and whether MIRAI supports it: `System: macOS 26.7 (25H1), supported`
or `System: Ubuntu 24.04 (Linux 6.8.0-149), supported`. Another Linux, or Ubuntu under WSL, is red
with "not supported yet" (WSL comes with unit P06). On Linux plain `mirai doctor` also runs the
`--platform` checks (bubblewrap, socat, user namespaces, seccomp, rootless Docker). The store line
shows where the store is: `~/Library/Application Support/mirai` on macOS, `~/.local/share/mirai`
(or `$XDG_DATA_HOME/mirai`) on Linux.

## `--unattended` (`--night`): may an unattended run start?

A queue run (`mirai run <epic>`, several names, or `--all`; unit 55) calls it before its run lock and refuses to start unless it says **go**. "Night" is only its first name: an unattended run may start at any hour, and nothing here reads the clock. With `run.max_hours` set, the login and key horizon is `run.max_hours`, else `doctor.night_hours`. Since unit 55 it also checks the host's **merge method** (red when the host forbids merge commits or forces a squash, yellow when it can't be read; a queue of lone tickets only shows it as a note), and the strict bundle names any MCP server in your own Claude Code config (such as a browser one): MIRAI never passes it to a launch. You can run it yourself before you leave the Mac:

1. The night checks only, held to what a night with nobody at the keyboard needs: a token due for renewal before the night ends, no machine key, no baseline, Docker not answering and a run holding the lock are all red here.
2. Then one smoke launch (below), unless a night check is already red: a launch then would be refused, or unsafe, so it isn't spent.
3. **go** (exit 0) when no night check is red and the smoke launch passed; otherwise **no-go** (exit 4), each reason with its fix:

```
no-go: 2 reasons
  Login: the token is 329 days old: its renewal (day 330) is due before a 10-hour night ends
    fix: make a new one: claude setup-token, then mirai token set
  Red team: the red team is stale for the Claude Code agents run (MIRAI or this machine changed since the last green run)
    fix: mirai redteam run --kept, in your terminal
```

It only refuses. It never starts a red-team run (only your `[y/N]` does; see [red-team.md](red-team.md)), and repairs nothing. `--json` gives `outcome`, `blocking` (each check's id, what's wrong and its fix), the items and the smoke launch, for scripts. Each answer is a `doctor_night` line in the journal: go or no-go, the blocking checks' ids, the smoke launch's id, and (unit 54) the merge gate's state as of this run's check (`merge_gate`): a per-run value, never a per-day one.

## The merge gate (unit 54)

`mirai-verify` (the CI check, [ci.md](ci.md)) runs on the host; `mirai review-mr` and `mirai merge` run the same check on your Mac before every merge, so **MIRAI never needs a paid plan**. Doctor says how far the host goes, for the integration branch:

| State | When |
|---|---|
| `enforced` | the host requires `mirai-verify` before a merge. GitHub adds: a same-repo PR could still fake a check by adding a workflow; `mirai review-mr` re-checks before it merges |
| `advisory` | CI runs, but the plan can't require it ("GitHub Free can't require checks on a private repo; MIRAI doesn't need it"), or it isn't required: the line names the one setting (a branch ruleset on the integration branch with the required status check `mirai-verify`; on GitLab, the pipeline in a second project, "Pipelines must succeed" on, "Skipped pipelines are considered successful" off) |
| `not set up` | no `mirai-verify` job on the integration branch (`mirai ci setup` opens a merge request with it). Read with no host call |
| `waiting for the default branch` | GitHub: the launcher is on the integration branch, not on the default branch yet (GitHub runs `pull_request_target` only from there). Thudos until the MVP merge |
| `unknown` | the host can't be read. Red for a night only |

Before a run (the 2-second check) the host isn't read: local facts only, never red. Warnings on the same line (yellow): the launcher on the default branch checks out another branch than the integration branch ("run mirai ci setup"); a public GitHub repo (the Actions event policy blocks `pull_request_target` by default); a merge queue (`mirai-verify` doesn't run for `merge_group`); a GitLab CI/CD variable that isn't protected (named, never its value), `CI_JOB_TOKEN` allowed to push, `workflow: rules` that never allow `merge_request_event` (the job never runs), branch and MR pipelines both running; `mirai-verify` couldn't run on the host 3 times in 7 days (the last reason, such as the minutes limit). On GitHub it also says what the job costs from your last 5 runs, and that private repos on free plans have a monthly minutes limit. Every call is a read.

## `--smoke`: one tiny real launch

One launch through the real launcher, as agents are launched: the read-only template with MIRAI's MCP server, the light tier (Haiku), a fixed question. The agent reads a word from a file in its input folder, writes it to the journal with `log_event` (one MCP call), and answers with the word. It passes only when all of these hold:

- the launch ended ok: every check before it (the red team, the trust root, a clean tree) and Claude Code's init check (its model, tools, MCP server and settings);
- it read the file, and the MCP call landed (the note is in the journal);
- its answer is the word (a new one each time, so only the file can give it).

It takes about 30 seconds and a little of your usage, and is logged like any launch. Exit 0 when it passes, 4 when it doesn't. `--night` always runs it.

## Before every run

`mirai run`, `mirai resume`, `mirai plan`, `mirai build` and a send-back first run the night checks, without the smoke launch, as `mirai doctor` reports them: about 2 seconds, no launch. A red one stops the command before it takes the run lock, with doctor's fix (exit 4):

```
mirai run SAMPLE-1 stopped before it started: doctor found a red item: Red team (the red team is stale for the Claude Code agents run ...)
mirai redteam run --kept, in your terminal
```

`mirai build --recheck` launches nothing, so it goes on. Each launch still makes its own checks, as before; this only finds the problem at the start instead of at the first launch, minutes in.

## Test images and the database health check (unit 52)

- **Missing test images** (F38): the `Test config` item is yellow and names each level whose image isn't built, with `docker compose build <service>`. The preflight doesn't stop on it: only a level a ticket runs needs its image, and that run's fault (`no-image`) says the same.
- **A MySQL or MariaDB health check that pings the socket** (F12): `mysqladmin ping` without `-h 127.0.0.1`, `--protocol=tcp` or `--host=127.0.0.1` is yellow: "the health check pings MySQL's socket, which its first-start setup already answers: check over TCP as the app's user, as the sample app does".
- **Docker's disk** is red in the preflight too, with the space `docker system prune` would free.

## What `--fix` repairs

Only what MIRAI can rebuild from what it trusts, and only when its item is red:

- **A lock or a lock breaker left by a process that's gone** (its pid isn't running). A live process's lock is never touched.
- **A lock a stopped process holds** (unit 52, F89: a `mirai redteam run` stopped with Ctrl-Z, state `T`). Doctor shows "held by pid 70991 (mirai redteam run), which is stopped (Ctrl-Z in its terminal)"; `--fix` asks you to type its pid, and only when its command line is MIRAI's ends it (SIGTERM, then SIGCONT so it can exit) and removes the lock. Bringing it back with `fg` in its terminal works too.
- **The run state** (`state.json`), rebuilt from the run log, only while no run holds the run lock.
- **The branch registry** (`branches.json`), rebuilt from the journal's branch lines and each branch's signed record (verified with the integration branch's keys). An entry whose record can't be read in this clone (its commit isn't here) is kept as it was.

## What it never repairs

**Damaged history:** a broken or out-of-order journal or run-log line, a counter behind, a bad signature. That's your signed history; rewriting it would hide what happened. Doctor names the file, and says what you can do: keep a copy of the file, then remove a torn last line by hand (a crash while writing can leave one), or ask for help with the copy. When the journal itself can't be read, MIRAI can't open the store, so doctor shows only that and your login.
