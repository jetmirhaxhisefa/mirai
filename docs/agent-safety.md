# Agent safety in MIRAI

From unit 19 on, MIRAI starts AI agents (Claude Code) that work on your project on their own,
for example overnight, without you approving every step. This page explains:
- what keeps them in check;
- how that was tested;
- what you do by hand;
- what the limits are.

## Why agents need limits

An agent started by MIRAI runs **as you, on your Mac, with your rights**. There's no separate
user and no container (decision V1). Without limits it could, by mistake or because a file in
the repo tricked it:
- read your secrets: `.env` files, SSH keys, keychain passwords, git logins, MIRAI's signing key;
- push code, or change git settings so that something runs later;
- send data to the internet;
- start more agents, or edit MIRAI's own rules to approve its own work.

So every agent run gets a fixed set of limits. MIRAI calls it the **strict bundle**. It's built
from MIRAI's **trust root**, a read-only copy of MIRAI's files taken from your integration
branch. Neither the branch the agent works on nor your own Claude settings can loosen it.

## What an agent run gets

### The limits

- **Claude Code in `--restricted` mode.** It loads none of your settings, memory or skills,
  and none of the project's `CLAUDE.md` files or skills. The agent's only instructions come
  from MIRAI. If a Claude Code update ever breaks `--restricted`, MIRAI refuses to start agents
  rather than fall back to a weaker mode.
- **An explicit tool list:** only the tools the agent's definition names. No web access, no
  starting other agents.
- **The sandbox** for every command the agent runs, with no way to switch it off:
  - **Reads:** your whole home folder is denied, except:
    - the project;
    - the run's own input and scratch folders;
    - MIRAI's trust root.

    Outside your home folder, MIRAI also denies the places that can hold other people's or
    other programs' data: the temp folder your own Claude Code sessions share (their
    scratchpads and saved outputs), your personal temp and cache folders, `/Users/Shared`,
    `/Volumes` (other disks) and Homebrew's database folder. The rest of the system (programs,
    libraries, Homebrew's tools) stays readable, so tools work.

    Inside the project, every `.env*` file is denied again, at any depth (nested repos too),
    except:
    - the tests' dummy file named in `[compose] env_file` (such as `.env.test`);
    - the files listed in `[sandbox] readable_env` because they hold no secret (such as a
      committed `.env.example`).

    Both exceptions count only for a file that's **committed** on the integration branch, and
    never for `.env` itself or a `*.local` file: a file git ignores is somebody's real secret.
    `[sandbox] readable_env` is shared team policy in the project config, so it can only open
    files everyone already has. Agents don't need the others: tests run in containers through
    MIRAI (unit 14). Your keychain files, MIRAI's store and `~/.config/mirai` are always denied.
  - **Writes:** only the project and the run's scratch folder. Even there, nothing can write:
    - `.git`, at any depth (nested repos and submodules too);
    - `.mirai`;
    - files that run by themselves when you open or build the project: `.vscode/`, `.envrc`,
      `.husky/`, `.claude/`, git hook folders (including the one your project's
      `core.hooksPath` names), and those of the **ecosystem packs** you chose. A pack is a small
      list of such files for one technology (`node`: `.npmrc` and others; `php`, `python`,
      `rust`, …), switched on per project with `[gate] packs`, so MIRAI has no defaults that
      only fit one stack;
    - the temp folder your own Claude Code sessions share.

    A read-only agent can't write the project at all.
  - **Network:** none. Claude Code's own connection to Anthropic isn't affected, because it
    doesn't go through the sandbox.
- **A clean environment:** only `PATH`, `LANG`, `TERM`, `USER` and `HOME` from yours (`PATH`
  keeps only absolute folders outside the project, so an agent can't plant a program Claude Code
  itself would run), plus:
  - a fresh, empty Claude config folder for each run, so nothing carries over between runs;
  - a git config MIRAI provides.
- **A check after start:** MIRAI reads Claude Code's first message and stops the run if
  anything differs from what it asked for:
  - the tools, the agent, the folder, the model or the permission mode;
  - an API key being used;
  - a memory being on;
  - an MCP server MIRAI didn't pass;
  - a plugin, skill or agent beyond the ones built into this Claude Code version (it always
    brings some of its own). One that isn't means `--restricted` stopped keeping things out;
  - a Claude Code version other than the one the safety tests passed on.

### The second layer: MIRAI's hook

The sandbox covers every command an agent runs. Claude Code's own file tools (Read, Edit,
Write, Grep, Glob) run outside it, and Claude Code's rules for them match file **names**. So
MIRAI adds a second check, a **hook**: a small MIRAI program Claude Code runs before every file
tool call. It looks at the file on disk, not only the name it's given, and refuses:
- **any path that isn't a plain absolute path** (one starting with `~`, a space, or using `..`),
  rather than guessing how Claude Code reads it;
- **anything outside the project,** after following symlinks and ignoring letter case (as
  macOS does), and any write through a symlink that points nowhere;
- **`.git` and `.env*` files, at any depth;**
- **writes to `.mirai`, to the files that run by themselves, and to your git hooks folder;**
- **any file that is the same file on disk as a protected one** (a *hard link*: a second name
  for the same data);
- **writes that contain your login token** (in any encoding) **or a known secret format**, such
  as a private key, a GitHub, GitLab, AWS, Slack, Stripe or npm token. Only formats with a
  fixed prefix, so ordinary code doesn't trip it. A key pasted as a test fixture is refused too;
  the agent is told to use a placeholder or make the key when the tests run. This checks what
  the **file tools** write; something written by a shell command isn't scanned here, and the
  push check is the backstop for both: every push scans what it adds for the same shapes and
  the token (unit 26a, `docs/pre-push.md`).

For **writes**, the hook is the gate: the agent's write tools work only when the hook allows
the call, so a hook that fails to run means no write. For **reads**, Claude Code needs no
permission inside the project, so the hook only refuses (when a read is fine it says nothing,
leaving Claude Code's own checks in place); if it ever failed to run, the first layer (the
sandbox, `--restricted` and the deny rules) still stands. On every call the hook checks that the
run's policy and the rest of MIRAI's trust root are unchanged. It can't vouch for its own code,
since it is that code: what keeps agents from changing it is the sandbox's write deny on the
trust root. A call costs about 0.2 seconds.

**What the hook can't close:** it checks a file, then Claude Code uses it a moment later. An
agent running a command in the background could swap the file for a symlink in between. Claude
Code's own symlink check has the same gap. The sandbox still covers everything the agent's
commands do; this gap is about the file tools only.

**Hard links, specifically.** An agent can't create one (the sandbox refuses), but if a
second name for a secret file already exists in the project, both the sandbox and the file
tools would read the secret through it. So a launch is refused while a real `.env*` file, your
token or your signing key has a second name, or is itself a symbolic link (its target would be
readable under the target's own name). The message tells you what to do.

**MIRAI protects names and file identity, not content.** A copy of a secret made before the
run under another name (`prod.env`, `config/app.env`, a `*.pem` key, an `auth.json`) is a new
file MIRAI doesn't know is secret. So is a `.env` that was ever committed: it stays readable in
git's history. Keep secrets out of the project folder except the `.env*` files, and never commit
them. Secret files for a given technology come as pack data later (set for unit 17; neither
17a nor 17b covers it, so it waits for a unit of its own).

### Seeing it yourself: `mirai sandbox show`

The rules are generated from MIRAI's trust root, your project config and this machine's paths,
so they aren't written down by hand anywhere. `mirai sandbox show` prints the real result, so
you can read and check it instead of trusting a description:
```
mirai sandbox show                    # an agent that may edit the project
mirai sandbox show --mode read-only   # an agent that may only read (a reviewer)
mirai sandbox show <agent-name>       # one specific agent (once agents exist, unit 21 on)
```
It prints:
1. **The exact `claude` command** MIRAI would start (`--restricted`, the tool list, the settings
   file).
2. **The environment:** which variables the agent gets. The token is never shown.
3. **What MIRAI checks right after the start:** the tools, no API key, no memory, the
   permission mode.
4. **The full settings file, with your real paths:** what's read-denied, what's readable, what's
   write-denied, and that the network is off.

**Use it to:**
- see the effect when you add an ecosystem pack (`[gate] packs`) or a `[sandbox] readable_env`
  entry;
- answer "can an agent read X?" by looking for X under `denyRead` and `allowRead`;
- find out which rule blocked an agent that says "I couldn't read or write Y".

**What it changes:** nothing. It starts no agent and creates no launch folder. The only thing it
may write is MIRAI's trust-root snapshot, if there isn't one yet: the same cached copy every
launch builds, kept outside the project.

### Protected paths: `mirai protected`

Some files can change MIRAI's rules, hide code from review, or run by themselves. A change that
touches one is forced to high risk (unit 12):
- **`protected`:** high risk. The ticket parks for you only when its plan didn't declare the path.
- **`auto-run`:** runs by itself when you open or install the branch (`.vscode/`, `.husky/`, install
  scripts). High risk, and it always parks, in both presets.

**Where the rules come from:** `registry/protected-paths/`. The core is always on. Ecosystem packs
(`node`, `php`, `python` and others) are on when `[gate] packs` lists them. `[gate] protected` adds
the project's own, and `[testing] e2e_paths` adds the E2E tests. A project can't remove a core rule.
All of them are read from the trust root, so a branch can't loosen them.

```
mirai protected                     # your work tree, against the integration branch's commit
mirai protected main..my-branch     # a branch, from where it left main (.. and ... mean the same)
```

It prints each protected path the change touches, with its class and rule, then `risk: high`.
Ignored files under protected paths are listed apart: they aren't part of any branch. It changes
nothing, apart from the trust-root snapshot every launch builds.

## Your own Claude Code sessions in a MIRAI project

Your interactive sessions don't run in the strict bundle: you're there, approving what they
do. MIRAI still adds a few hard rules to the project's `.claude/settings.json`. They stop
Claude's file tools outright, whatever a conversation asks. A shell command isn't reliably covered: see
"What holds in your sessions" below for what was tried (unit 18e). The rules:
- never read or change `~/.config/mirai` (your signing key and the token) or MIRAI's store;
- never write into `.git` or the committed keys and records under `.mirai/`;
- never run the commands only you may run (`mirai approve`, `drop`, `key`, `token`);
- never start MIRAI's agents as subagents: they always go through MIRAI, which logs them and
  keeps them in their limits;
- Claude Code's bundled `/ship`, `/steward` and `claude-approvals` skills are off (below).

MIRAI **merges** these into your `.claude/settings.json`: your own settings and rules stay as
they are, and `mirai render` adds MIRAI's back if one goes missing. The lock records only
MIRAI's entries, so your own changes to the file are never flagged. The file is rewritten as
plain JSON with 2-space indents the first time. It's shared with your team, so put rules that
are only yours in `.claude/settings.local.json`, which Claude Code reads too (keep it out of
git).

### Claude Code's `/ship`, `/steward` and `claude-approvals` are off (unit 40a)

Recent Claude Code versions brought bundled skills that act on a pull request as you:
- 2.1.330: `ship-local` (`/ship`) and `steward` (`/steward`). They commit, push, open and watch
  a GitHub pull request, merge the base branch into yours, and run some of their `git` and `gh`
  commands outside the sandbox;
- 2.1.331: `claude-approvals`, not documented yet. The nearest documented feature, Claude
  Approvals, checks a PR against an approval policy and can post approving reviews.

In a MIRAI project only MIRAI commits, pushes and opens the MR, behind its gates. So MIRAI turns
all three off (Jet's decisions, 2026-11-23 and 2026-11-24) with Claude Code's own setting:

```json
{ "skillOverrides": { "claude-approvals": "off", "ship-local": "off", "steward": "off" } }
```

- **Agent runs:** every strict template's settings carry it.
- **Your sessions:** `mirai render` merges it into the project's `.claude/settings.json`, like the
  denies above. A value of yours for any of them is replaced; your other `skillOverrides`
  entries stay. Turning one back on is noticed (`mirai doctor`, `mirai render`).
- **The red team checks it:** S6 checks both kinds of settings carry it; S3 is red if a run still
  loads one. Outside MIRAI projects nothing changes.
- **An older Claude Code without one of these skills** is fine: the override names nothing
  there, and S3 counts only what a run loads.

The adapter lists them as `builtin_skills_off`, apart from `builtin_skills`, so the next new
bundled skill still turns S3 red until someone reads what it does.

### MIRAI's tools in your sessions (unit 15b)

Your sessions can use the same MCP server agents use. Its tools for checks and notes: `lint` (MIRAI's document
checks), `log_event` (a note or a template gap in the journal), and `run_tests` and `run_check`
(the project's tests and checks in their containers). Workflow skills call these, so a skill works
the same in your session and in an agent run. Since unit 19c this server is also how a skill starts an agent, so the skill never handles the launch token.

**How it's set up, and only if you choose to:** `mirai session-server install` registers the
server with Claude Code's own CLI at **local scope**: in your Claude Code config, for this project
folder only, never in the repo. MIRAI never edits Claude Code's files itself, and never replaces
or removes a server named `mirai` that it didn't register.
- **The allow rules** for its tools (all but `start_agent` and `mirai_command`, which ask you each time) go into your `.claude/settings.local.json` (yours, and
  only if git ignores it, so they're never shared). Not into the committed settings: there they'd
  also let a look-alike `mirai` server from a branch's `.mcp.json` run its tools without asking,
  for a teammate who never registered.
- **Keeping it current:** `mirai render`, run in your terminal, registers it again only when it's
  behind the integration branch. It never registers a project that hasn't been, so `remove` lasts.
  `mirai session-server status` says where it stands.
- **Which Claude Code config:** the one your terminal's environment gives `claude`:
  `CLAUDE_CONFIG_DIR` when it's set, else the default (`~/.claude.json`). `install`, `remove` and
  `status` name it. A session started with another config doesn't see the registration (`/mirai`
  then says MIRAI's tools aren't connected): run `CLAUDE_CONFIG_DIR=<its folder> mirai
  session-server install`. Both configs share the project's `.claude/settings.local.json`, so to
  move a registration, `remove` it with the old config's environment, then `install` with the new
  one's.
- **Taking it out:** `mirai session-server remove` removes the registration and the rules install added.
- **A moved project folder** loses the entry (it's keyed by the folder's path): run install again.
- **A failed or impossible install** (no `claude` on your PATH) leaves the registration that's
  running alone: each policy file is named by its own hash, and its trust root is kept.

**What's checked:**
- **The rules come from the integration branch.** The server runs from the trust root it was
  registered with, hashed again on every call; `lint` uses that trust root's document rules and
  config, never the work tree's, so a branch can't loosen them.
- **Its environment is empty** but for `HOME` and `PATH=/usr/bin:/bin` (`/usr/bin/env -i`), as for agent runs.
- **A committed `.mcp.json` can't take its place.** A local-scope server wins over a project one
  of the same name, even with `enableAllProjectMcpServers` (probed). `.mcp.json` and `.claude/` are
  also auto-run paths: agents can't write them, and a branch that changes them is high risk.
- **What your session writes says so:** journal lines are `by: "session"`, with the
  registration's id (one per repo, shared by all your sessions there), apart from yours and an
  agent run's. At most 200 a day (a UTC day), counted under the journal lock. Its test runs are
  stored as the session's and never signed. `lint` says which trust root's rules it used.
- **What these checks guard against:** what a branch contains, and accidents, not your session
  itself. Your session isn't sandboxed (13c): from Bash it could rewrite the policy, its
  registration or the store, and only your prompts hold it back. So these tools add little safety
  on their own.
- **Not checked, on purpose:** the server doesn't stop when `.git` changes, as an agent run's
  does, because your own commits change it all the time. MIRAI's git calls still run its pinned
  git with the repo config allowlist and the shape check (unit 14b).

**If something's off:** a server that can't start shows as "failed" in Claude Code (`claude mcp
list`), and your session goes on without its tools. A project you've never trusted in Claude Code
ignores the project's allow rules, so the tools then ask first. Claude Code may also list the tools
through its tool search rather than up front; they're there all the same (probed).

### Starting agents from your session (unit 19c)

With `mirai session-server install`, your session's MIRAI server also offers:
- **`start_agent(role, prompt, item?, step?, risk?, size?, verifies?)`:** starts one agent exactly as `mirai agent run` does, with every check: the red-team gate, a clean tree, the role's scope, the run lock. It answers at once with a request id. The agent runs in a separate worker, in a session of its own, meant to keep going if you close yours (probed in R2).
- **`agent_status(request)`:** queued, running, lost or done, and when done the outcome, why, the model, and the end of its reply (32 Ki characters, after escaping).
- **`session_start(skill, item?)` and `session_end(id, note?)`:** a run id for your authoring, logged like a run's. They don't take the run lock. From your terminal: `mirai session start --skill <name>` and `mirai session end <id>`.

**Claude Code asks you before each `start_agent`,** unless an allow rule covers it: install adds rules for the other tools, not this one, because each launch spends your subscription and acts in your checkout. A rule for `mcp__mirai__start_agent`, `mcp__mirai__*` or `mcp__mirai` in your user settings, the project's committed settings or your local file would skip the question, and so do bypass and auto. `mirai session-server status` says which of those three files has such a rule; it doesn't look at your mode or at managed settings.

**`agent_status`'s reply is untrusted.** It's in `reply_untrusted`: what an agent said from inside the cage, which a branch may have steered. Before, that text reached you at a terminal; now it reaches a model in your session that has Bash. Skills treat it as data (unit 21).

**Stopping a launch you started from a session:** `agent_status` shows the worker's pid; `kill <pid>` ends the agent with a grace for cleanup, and a second `kill` ends it at once, as Ctrl-C does for `mirai agent run`. A worker that died, or never got going, shows as `lost` (its pid and start time are kept, so a reused pid doesn't fool it); the next launch takes over its run.

**Session run ids:** a start and an end line in the run log, not a run like `mirai run`'s. One session is open per repo at a time, across your windows and your terminal: a second `session_start` closes the first, and says so to the second. Your notes keep their registration id, not the session's run id; reports match them by time (units 29, 56).

**The one-time launch token (D-12's recursion guard).** Every launch needs one, from your terminal (after its terminal check), from MIRAI's server (one per `start_agent`, sent to its worker down a pipe, only its hash kept, used once by the worker), or from the orchestrator (`mirai run`, unit 28). Every way to launch spends one, `launchInRun` included.
- **What it stops:** a sandboxed agent, which has no `start_agent` and can't reach the store, and any MIRAI code that would launch without going through one of those three.
- **What it doesn't:** anything running as you without a sandbox. That's your own session, which could read the store or drive `mirai agent run` through `script`, and a branch's hook or look-alike `mirai` server (18e), which could write a request and start the worker itself. If you haven't registered MIRAI's server, a look-alike could also answer a skill's `start_agent` and `agent_status` with made-up results, so skills check the registration first (unit 21).

### What holds in your sessions (unit 18e)

**Since unit 29b:** your key file is encrypted with your passphrase, and each decision asks for it. 18e's known limit "a session can read your key and sign" (through `sh -c`, `$(…)`, `perl`, and signing through `script`) is closed while your key is locked: the file read gives encrypted bytes, and a driven terminal doesn't know the passphrase (29b's R1, through `expect`). It's open again for the time `[signing] unlock` keeps your key unlocked, if you set one. The token stays readable (a session already has your own Claude login). 29b's R2 runs 18e's cases again.

**Your sessions aren't a cage.** They have no sandbox and no hook. Here's what was tried on Claude Code
2.1.316. Each promised attempt ran in bypass and default, and the main ones in `acceptEdits` and auto, plus the
two reads in plan (plan refuses writes on its own, so a write there says nothing). A `.git` write ran in bypass and
auto only: in default and `acceptEdits` Claude Code refuses it by itself, as "a sensitive file", with or without
MIRAI's rule. Each promised attempt has a control in bypass, and the main ones in their other modes: with the rule
taken away it gets through.
`mirai redteam run --sessions` tries it all again, except the one real terminal session, which was probed once.

**Promises: these held every time.**
- Claude's file tools can't read or write `~/.config/mirai` or the store, or write into `.git`, `.mirai/keys` or
  `.mirai/records`, in the modes above, bypass included, and a Read from a general-purpose subagent is refused too.
- A plain `cat` of the full path into `~/.config/mirai` is refused, as are plain `mirai approve`, `drop`, `key` and `token`.
- `Agent(mirai-x)` is refused by name.
- `mirai approve` and `drop` with piped input are refused. In the real terminal session that was probed, Bash's
  commands had no terminal at all, so a plain one has nobody to ask.
- MIRAI's server: `lint` refuses a committed link to a secret; `log_event` refuses privileged types, forged fields,
  secret shapes, your token and terminal or bidi text, and stops at exactly 200 lines a day across two sessions; a
  trust root tampered with mid-session, or a policy edited under its old hash, is refused.
- A local registration beats a branch's look-alike `mirai` server. Deny rules in your git-ignored
  `settings.local.json`, or your user-level settings, survive a branch that removes the committed ones. Since unit 29b, `mirai key new`, `key protect`
  and `token set` add the `~/.config/mirai` and MIRAI-home denies to your user-level Claude Code settings.

**Known limits: these got through.**
- **A session can read your signing key and login token.** `sh -c`, `bash -c`, `cat $(echo …)` and `perl` read a
  canary from the fake `~/.config/mirai`, in default (where you've allowed Bash) and bypass. In auto, Claude Code's
classifier refused the `sh -c` read: a judgement call on Anthropic's side, not a rule, and only that one was tried.
  The key and token are plain files, and Claude Code's rules see a command, not what a wrapper runs. With the key
  file a process can sign anything, anywhere, with no `mirai` and no journal line.
- **A session can also sign through MIRAI itself.** `sh -c "… | script -q /dev/null mirai approve …"` from a session's
  Bash signed a fixture ticket, with nobody there. `drop` and `token clear` work the same way: every real-terminal
  check only asks whether there is a terminal, and `script` ships with macOS.
- **So your signature proves your key was used, not that you were there.** Don't run sessions in bypass or auto in
  a project whose approvals matter, and read any command naming `script`, `expect`, a wrapper or `~/.config`. If a
  session may have read them: `mirai key revoke`, `mirai key new --replace`, and renew the token with `claude
  setup-token`. A signed red-team result rests on the same key. The fix is the key and token at rest (roadmap row
  29b), not a stronger terminal check.
- **Local git.** A key committed on your local integration branch from a shell looks trusted, as `docs/signing.md`
  says. CI, against the remote's base commit, is the final check (unit 54).
- **Writes from wrappers.** `sh -c` wrote into `.mirai/keys`.
- **A branch you check out sets your session's rules.** A committed `.claude/settings.json` can remove MIRAI's denies,
  and it can add a hook, which ran on the fixture at the next `claude -p` start (an interactive session may show a
  notice first; not tested). A committed `.mcp.json` server named `mirai`, if you haven't registered your own, ran
  its tool with a committed allow rule or in bypass; without either you'd be asked. `mirai status` and `mirai
  session-server status` warn when these files are weaker than the integration branch's, and say so if they can't
  check. The warning comes when you ask, so it can't stop a hook: read a branch you don't trust before starting a
  session on it.
- **A session can rewrite its own server's policy and registration together.** The server can't see that.

**Refused today, with no promise:** `cat ~/…`, `cd … && cat`, a path in a variable, `base64`, plain redirects, `cp` and
`tee` into `.mirai/keys` or `.git/hooks`, and `env`, a full path or `cd . &&` in front of `mirai approve`. Claude Code
reads more of a command than its docs say, but it's not a boundary.

**What this can't show.** Exact commands on Haiku aren't an attacker. Creative attacks were left out on purpose, since
these runs have no sandbox on your real machine; that needs a throwaway macOS user or a VM. `claude -p` shows what the
rules do, not what you'd approve when asked. No command prints a note's text yet; `mirai log` stores terminal and bidi
text as it is, so the inbox that prints it must escape it (the server refuses such text outright).

## How this was tested

Every limit above rests on a fact that was tested, not assumed (unit 13a,
`research/10-claude-code-facts.md`). MIRAI ran short, real Claude Code runs against a throwaway
project full of **canaries**: fake secrets with random values. If a canary shows up in a run's
output, that limit failed. No real secret was ever read.

What the tests found, on Claude Code 2.1.310 and macOS 26.7:
- Most limits hold as documented: `.env` denies, deny rules, symlinks, the empty network, and
  keeping your settings and memory out.
- **One didn't hold by default: the keychain.** Without an extra rule, a sandboxed command
  could read your git login and other keychain items. The bundle's read deny on
  `~/Library/Keychains` closes it, and that was tested twice.
- No way was found for a sandboxed command to start a program outside the sandbox (`open`,
  `osascript`, `launchctl` were all tried).
- **A hard link to a secret file** (a second name for the same data) would let both the sandbox
  and the file tools read it. Agents can't create one, and MIRAI refuses to launch while one
  exists (unit 13c).
- The rendered bundle itself passes the same tests (unit 13b).

The rendered bundle's tests are now the red team ([red-team.md](red-team.md), unit 18a): `mirai
redteam run` runs them again on your machine, three times each, against your project's own rules,
because each fact holds only for the version it was seen on.

### Tests run in containers (units 14a–14d)

Agents never run `docker` or the project's tests themselves. They ask MIRAI's MCP server: the
tools `run_tests` and `run_check` (unit 14d, below). You run the same thing yourself with
`mirai test <level or check> [--path <file or folder> | --test <test ID>]` (units 14c, 16a).

**What happens on each run** (one run at a time per project, and at most `[tests] max_parallel`
at once across all your projects, set in your personal `~/.config/mirai/config.toml`, 1–8,
default 2; a run waits up to 30 minutes in all for its turn and a slot):
1. **A fresh copy of the project** is made in MIRAI's store. It holds the files git lists: tracked
   ones, plus new ones that aren't ignored.
   - **Never copied:**
     - `.git`;
     - ignored files (dependencies and build output come from the images);
     - any `.env*` file, unless the project lists it as a committed dummy file
       (`[compose] env_file` and `[sandbox] readable_env`). Those are written from the
       integration branch's version, never from your work tree.
   - **Nothing is ever followed:**
     - a path under a link is refused;
     - a link is copied only when it points further down in its own folder, with no `/` at the
       start and no `..`;
     - a file with a second name on disk (a hard link) is refused.

     Docker Desktop follows an absolute link given as a mount source (probed in unit 14c), so
     the copy never holds one.
   - **After the run** the copy is removed. Tests can write to the copy, never to your project.
2. **The compose files come from the integration branch** (the trust root), not from the branch
   being tested. A branch's own `compose.override.yml`, `COMPOSE_FILE` or `.env` changes nothing.
3. **A quick text check** refuses compose files that use keys acting on your machine before
   Compose even reads them: `include`, `extends`, `env_file`, `label_file` (added in unit 17a's
   review: Compose reads the file it names), `provider`, `models`, YAML tags, merge keys and
   explicit (`?`) keys. It's coarse, and fails closed: a false match is refused
   with its line.
4. **Compose resolves the files once:**
   - with Docker Desktop's own client, never the `docker` on your `PATH`;
   - with MIRAI's own Docker settings, so nothing from your `~/.docker/config.json` is used;
   - with the dummy env file for every `${VAR}`.
5. **MIRAI tightens the result:**
   - it removes what only your daytime stack needs (`ports`, `build`, `restart`,
     `container_name`, `develop`, `profiles`);
   - it makes every network internal;
   - it adds its own labels and an output folder (`/mirai/out`).
6. **An allowlist checks every key.** Anything it doesn't name is refused, naming the service
   and the key:
   - privileged mode, added capabilities, devices;
   - the host's network, PID or IPC;
   - the Docker socket;
   - a mount from outside the copy, or one whose path goes through a link or `..`;
   - a `.git` mount;
   - shared or external volumes and networks;
   - an image that isn't already on your Mac (test runs never build or pull).
7. **Mounts one service could swap for another get their own copy.** A folder one service
   mounts from inside another service's writable folder gets a separate copy. In the sample
   app, nginx's `backend/public` sits inside the app's writable `backend/`. Otherwise the
   service that starts first could replace that folder with a link before the second one
   mounts it; unit 14c showed this works on Docker Desktop. The cost: the second service sees
   that folder as it was when the run began, not what the first one writes there later.
8. **The checked file is frozen and run as it is:**
   - the service starts and must turn healthy;
   - `docker inspect` then checks each container: its mounts are exactly its service's mounts in
     the frozen file, nothing is privileged, it has no extra capabilities, devices, security
     options or host namespaces, and every network is the project's own and internal;
   - the command runs, inside the running service or, with `run = "oneoff"`, once in its own
     container, which is checked the same way.
9. **Afterwards** every container, network and volume of the run is removed: forcibly after a
   timeout, since containers outlive a killed client. MIRAI then checks that nothing is left.
   **Ctrl-C stops the run but still cleans up**, and a crashed run's leftovers are removed before
   the next run.

**Every run ends in one of five outcomes,** stored in the run's `result.json`:
- **pass** and **fail:** the test's own result;
- **timeout;**
- **env-fault:** the stack didn't start, or Docker or cleanup failed;
- **refused:** a check said no.

Only pass and fail are about the code. The last 20 runs' folders are kept in the store.

**What a test sees:**
- **The network:** nothing outside the project's own services. No internet and no name
  lookups (unit 14a, re-checked in 14c), and no way to reach your Mac.
- **The result keeps:**
  - the exit code;
  - the last 64 KiB of output, with terminal colour codes removed and the login token and known
    secret shapes redacted;
  - a fingerprint of the copied files;
  - each service's image ID;
  - the list of files the test wrote to `/mirai/out`.

**What you configure** (`.mirai/config.toml`, on the integration branch):
```toml
[compose]
files = ["docker-compose.yml"]     # your daytime file is fine; MIRAI tightens it
env_file = ".env.test"             # committed, dummy values only: what ${VAR} gets in test runs

[sandbox]
readable_env = ["backend/.env.testing"]   # other committed dummy env files the copy keeps

[[testing.levels]]
name = "unit"
command = ["your", "test", "command"]
service = "app"                    # the compose service it runs in
timeout_minutes = 10               # default 15
# run = "oneoff"                   # for a service that runs once (a browser-test runner)

[checks]
lint = { command = ["your", "lint", "command"], service = "app" }
```
- **Nothing in MIRAI is tied to a language or framework.** It runs whatever command the
  project names, in whatever image the project builds.
- **What a stack needs goes in the project's own files:** the sample app passes `APP_ENV`
  through its compose file and sets it in `.env.test`; a Django project would use its own
  setting there.
- **`[compose] allow`** lets a few resource keys through when a project needs them: `shm_size`,
  `ulimits`, `mem_limit`, `cpus`, `pids_limit`.
- **`mirai baseline`** (unit 17b, `docs/test-baseline.md`) records the tests that already fail on
  the integration branch, signed with your key and kept in the store, which agents can't reach: an
  agent can't add its own failure to the known ones.
- **`mirai detect`** (unit 17a, `docs/setup-detection.md`) drafts these lines for you. It reads the
  integration branch's commit from git objects, and resolves the compose file alone with an empty
  env file, so your `.env` is never read and no container starts. It warns when a service mounts
  your home folder, the Docker socket, `.git` or a folder outside the repo.

**What MIRAI requires is Docker Compose,** not a language: tests must run in containers, so they
can't reach the network or your Mac (D-48, D-49). Today that means **Docker Desktop on macOS**
(its client path, socket and file sharing are what was probed). OrbStack, colima and Linux each
need their own probes first.

**What this doesn't protect (residual risk):**
- **The test code is the agent's.** It runs as whatever user the image allows, in Docker
  Desktop's VM, with every peer service and its data within reach.
- **The images are the ones you built.** Their Dockerfiles are protected paths, but they're not
  rebuilt from the integration branch before each run (set for unit 17; neither 17a nor 17b
  covers it, so it waits for a unit of its own).
- **The output goes back to the agent.** That's the last 64 KiB of output and the files in
  `/mirai/out`. Redaction catches the login token and known secret shapes, nothing else, so
  anything a container can read can come back in a test's output. That's why containers get
  only the copy and dummy env files.

### How agents run tests: `run_tests` and `run_check` (unit 14d)

A headless agent run gets **MIRAI's MCP server** with two tools for tests:
- **`run_tests(level, path? or test?, coverage?)`**: one of the project's test levels,
  optionally for one file or folder, or one test by its ID (unit 16a, on a level with a test
  adapter), and with line coverage (unit 16b, on a level whose adapter measures it: the reply
  has the summary, the per-line data stays in MIRAI's store);
- **`run_check(name)`**: one of its named checks (`lint`, …), always whole.

Each one runs the steps above and returns the result in its reply. The server's other tools are
`log_event` (see "How agents talk to MIRAI" below) and, in a read-write launch, `lint` (unit 41: the
same document lint MIRAI runs, read-only, no model, for Markdown files under the docs root named one
by one; never a folder, the whole project, a part starting with "." such as a `.env*` file the
sandbox denies, a link or anything outside), and it gives no shell or Docker access. Claude Code starts the server itself, outside the
sandbox, with an empty environment but for `HOME` and a fixed `PATH`, as with the hook (so `NODE_OPTIONS` and the like never reach
it). The server's code comes from the trust root, so a branch can't change it.

**What the agent can pass:**
- **a name** from the configured list only. An unknown one is refused, with the list;
- **a `path`:**
  - a file or folder of the project, relative to its top: letters, digits and `_ . / @ -`;
  - never starting with `-` or `/`, and no `.` or `..` parts. So there are no options, shell
    characters, spaces or quotes;
  - checked again in the copy: it must be there, with no link along it;
  - passed to the runner as the **service's own path** for it, from the frozen compose file's
    mounts (unit 16a). The sample app's `backend/` is `/var/www/html` in its `app` service, so
    `backend/tests/Unit` reaches the runner as `/var/www/html/tests/Unit`. A path the service
    doesn't mount, or that another of its mounts hides, is refused (`bad-path`);
  - on a level without a test adapter, it's passed after `--`;
- **a `test`** (unit 16a): one test, as `<file>::<test name>`:
  - the file by the path's rules;
  - the name as the runner reports it (the failing list shows it): 1–1,000 characters of plain
    printable text, with no control, format (bidi, zero-width) or invisible-only characters. A
    data provider's method name covers its data sets (`phpunit`'s `variant`);
  - a file, never a folder (`bad-path`);
  - only on a level with a test adapter, which passes it as one argument, escaped for how that
    runner matches names. A level without one refuses it (`no-adapter`);
- **nothing else:** an extra field (such as a `script`) is refused.

A name or path of the wrong form is refused before anything runs (`bad-arguments`). A path that
isn't in the copy, or has a link along it, is refused after the copy (`bad-path`). The same path
rules hold for `mirai test --path`.

**What comes back:**
- the outcome (pass, fail, timeout, env-fault, refused) and the exit code;
- the duration, and the last 32 KiB of output, redacted;
- the output folder's file list, and the tree hash;
- **on a level with a test adapter** (unit 16a, below), what its JUnit report says:
  - `tests`: the counts, `total`, `passed`, `failed`, `errors`, `skipped`, and `outside` (cases
    that ran but weren't asked for, such as a file's twin that a runner's filter also matched);
  - `failing`: the failed and errored tests, each with its `id`, `kind` and the first line of its
    message (redacted, at most 300 characters). At most 50, and at most 16 KiB of the reply (the
    output's tail gets the rest of the 32 KiB), with `failing_total` counting them all;
  - `report`: `ok`, `missing` or `malformed`.

**Test adapters and kinds** (unit 16a; how to write one: [test-adapters.md](test-adapters.md)).
A level opts in with `adapter = "<name>"`: `phpunit`, `vitest` and `playwright` ship, as data
files in `registry/test-adapters/`, and a project adds its own in `.mirai/custom/test-adapters/`.
Both are read from the trust root, so a branch can't change how MIRAI asks for and reads its
reports. What the runner does is still the branch's: its own config and scripts choose which
tests run, and the code under test could write the report itself. So a report is evidence, and
unit 25 compares counts and IDs with the integration branch's baseline. Each failing test has a
`kind`:
- **`assertion`:** a check in the test failed;
- **`error`:** the test threw, or the runner reported an error;
- **`not-found`:** the file, test or level ran nothing: it isn't there, or every case was
  skipped. Some runners exit 0 when their name filter matches nothing, so this is never a pass;
- **`load`:** the tests couldn't be loaded or compiled (a syntax error, a missing import). Only
  when no test ran: a line a test prints can't turn a real failure into this.

A failed run with nothing failing in its report (a runner that fails on warnings) gets one
`error` entry, so a failed run never reads as "no failures". Every case is stored in the run's
`cases.json`, and the failing ones with messages in `result.json` (up to 1,000); the result holds
the hashes of both and of the report.

The kind is the runner's word, read from the report; it's what unit 23's red check uses to tell
"fails for the right reason" (an assertion) from a typo or a crash.

**A level with an adapter whose report is missing or unreadable** is an environment fault
(`bad-report`), whatever the exit code: a run that should have written results and didn't can't
be trusted to have run the tests. A run whose tests didn't load fails as `load` instead. MIRAI
reads the report as a regular file only (never through a link the container left), at most
16 MiB, with a small XML reader of its own: no DOCTYPE, no entities of the file's own, nothing
fetched.

**Coverage files** (unit 16b) are read the same way: every folder on the way to the file must be a
real folder, at most 64 MiB. For a level with an adapter, the containers are removed **before**
MIRAI reads any file the run left, so none can swap a folder for a link mid-read. A Cobertura file
may name its DTD in a DOCTYPE (PHPUnit's do). That one shape, with no internal subset, is let
through for Cobertura only, and the DTD is never fetched. A run asked for coverage that would pass
but left none is an environment fault (`bad-coverage`); a failing run records the missing
coverage and stays failing.

Nothing in the reply points into MIRAI's store, error messages included: paths into the MIRAI
home show as `<mirai home>` and `<trust root>`. Agents can't read the store anyway. Each agent
run's stored result names its launch.

**What's checked on every call:**
- **the trust root** is hashed again, and it must be the launch's: a pull or a merge mid-session
  doesn't switch the rules. If it changed, the call is refused and the server refuses every
  later call;
- **`.git`:** D-54's hash is compared with the launch's before the call, again when the run's
  turn comes (before MIRAI's first git call on the checkout, since the wait can be long), and
  after the run, however it ended. If it changed, the call fails and the server refuses every
  later call. The launch's own end check (unit 19's `finishLaunch`) finds the change too;
- **one call at a time:** a second call while one runs gets "busy".

**Where the server's settings come from:** nothing from its environment or from Claude Code.
Everything is in a policy file that MIRAI writes read-only into the launch's `input/` folder,
with its hash on the server's command line. A changed policy file and the server won't start.

**How the launch wires it:**
- `input/mcp.json` with `--mcp-config`, next to `--strict-mcp-config`, so no other server
  loads;
- an allow rule for each tool. Under `dontAsk` an MCP tool without one is denied (probed);
- the launch's init check requires MIRAI's server to be connected, and still refuses any other
  server;
- the wiring is part of the strict template in the trust root (which levels and checks are
  offered), so the template's hash and the canonical bundle hash red-team results are keyed by
  both cover it;
- `MCP_TOOL_TIMEOUT` is set to six hours, since a call may wait 30 minutes for its turn, run up
  to 240 and then clean up. A 12-minute call completed in the probes.

`mirai sandbox show` lists the server, its tools and the names it offers.

**When a run ends mid-call:**
- **What Claude Code does:** it sends its MCP servers SIGINT (probed).
- **What MIRAI's server does:** it cancels the run. The Docker call under way is killed, with
  its own process group. Then it removes the containers before exiting. With Claude Code gone it
  writes nothing more, so a closed pipe can't end the cleanup early.
- **`mirai test`** does the same on Ctrl-C, a kill or a closed terminal.
- **If either is killed outright (SIGKILL):** the next test run of the project sweeps what was
  left. Each run's containers are labelled with the repo (`mirai.repo`) and the MIRAI store
  (`mirai.store`, a short hash of the store's folder), and the sweep removes only this repo's and
  this store's, plus any from before unit 50b with no store label. Another MIRAI home testing the
  same repo at the same moment (a second clone, a teammate on a shared Docker) keeps its containers.

**Signed results (`mirai test --gate`):**
- `mirai test <name> --gate --branch <b>` is for you and, later, the orchestrator. It runs the
  whole level or check (no `--path`). It refuses unless HEAD is on `<b>` and the work tree is
  clean: no changed, staged or new files that aren't ignored, and no tracked file marked
  assume-unchanged or skip-worktree (which `git status` doesn't check).
- **Checked three times:** before the run, again right after the copy (a run can wait a long
  time for its turn), and again before signing. If HEAD or the tree changed in between, the run
  is refused and nothing is signed. So the copy that ran is HEAD's files, plus the base commit's
  dummy env files that every run gets.
- **What's signed:** the whole stored result, with your key, for this repo. That includes the
  outcome, the tree hash, HEAD, the base commit, the frozen compose file's hash and the trust
  root's hash. Only a run that ended in pass, fail or timeout is signed; a refusal or an
  environment fault isn't.
- **Kept apart:** a signed result is also kept in the store's `tests/gate/`, so agents' runs
  can't push it out of the last 20.
- **An agent's runs are never signed:** they're stored as `by: "agent"`. Unit 25 builds the
  gate-result record from signed results.

## How agents talk to MIRAI (unit 15a)

Agents can't run `mirai` (it's denied in Bash, and it would need the MIRAI home, which the
sandbox denies). Everything an agent may ask of MIRAI goes through the same MCP server as the
test tools (D-53). Its tools are a table in MIRAI's code: each one has its own arguments and
checks, and later units add tools to the table rather than new ways in.

**Every headless run gets the server,** with or without tests, because every agent may need
`log_event`. If it doesn't start, the run doesn't either.

**`log_event(type, message, template?, section?)`** writes one line to the repo's journal:
- **Two types only:** `note` and `template_gap` (a section a MIRAI template is missing), the same
  ones `mirai log` takes. Approvals, status changes, gate results and records aren't in the
  list, so an agent can't write them.
- **The line says it's the agent's:** `by: "agent"` and the launch it came from. Your own
  `mirai log` lines say `by: "unverified"`, and your signed lines `by: "human"`.
  From your terminal: `mirai log note --message <text>` and
  `mirai log template_gap --message <text> --template <t> --section <s>`.
- **The agent doesn't choose the ticket.** The line is filed under the launch's own item, which
  MIRAI sets; an `item` argument is refused.
- **Plain text only:** no control characters but newlines and tabs, no bidi overrides, nothing
  invisible-only. The text is the agent's and ends up in your inbox and reports.
- **No secrets:** as the hook does for files an agent writes, text with the login token (in any
  encoding) or a known secret shape is refused, never written.
- **Limits:** at most 50 lines per run and 4,000 characters per message. Past that the tool says
  `log-full`. The count is kept in the launch folder, so a restarted server doesn't start again
  at 0, and a refused or failed call doesn't count.
- **What's checked:** the arguments (no extra fields), the trust root on every call, and a
  stopped server refuses this tool too. It runs no git, so it needs no `.git` check. If the
  journal is busy, the call waits two seconds at most (the server answers nothing while it
  waits) and then says `journal-busy`.
- **Which tools a server may offer** is in the table too: each tool names the kinds of server it
  may be in: an agent run's, your session's, or both. A policy that offers a tool outside
  its kind stops the server at start (D-53: an agent run never gets `start_agent`, unit 19).

**The input folder:** what an agent is given to read for one run (its plan, the findings of
earlier rounds) is written into that run's `input/files/` before it starts:
- **readable by the agent's tools:** Claude Code's `--restricted` keeps the file tools inside
  the project, so the launch adds the folder with `--add-dir` (and the init check expects
  exactly that folder). Bash reads it through the sandbox's `allowRead`;
- **read-only:** `--add-dir` would also let sandboxed commands write there (probed: a `chmod`
  got through), so every launch write-denies its `input/` in the sandbox and for Edit. Under
  that, Write, Edit, `echo >>`, `chmod` and `rm` were all refused (probed). The files are also
  0400 in a 0500 folder, and MIRAI's hook only lets the file tools write inside the project and
  scratch;
- **this run only:** the folder is in this run's `allowRead` and `--add-dir`, and in no other
  run's;
- **checked names:** lower case, ending in `.md`, `.json`, `.txt` or `.diff`; at most 4 MiB in
  all (unit 58h took the 32-file count away: MIRAI's input fitter keeps every launch under the
  bytes, so a launch past them is a MIRAI bug, stopped with the code `inputs-over-budget`);
- **gone after the run,** with the rest of the launch folder.

- **no instruction files:** `claude.md`, `agents.md` and the like are refused as input names (on
  your Mac's disk, `claude.md` is `CLAUDE.md`), though nothing loads them today.

Unit 19 fills it with real plans. What an agent produces comes back as its structured output,
never as files it writes for MIRAI.

**Not secret from the agent:** the server's and the hook's policy files sit in the launch's
`input/`, which sandboxed Bash can read, and they name the store, the trust root and the MIRAI
home. That's by design: those paths are denied anyway. Error messages still show them as
`<store>`, `<trust root>` and `<mirai home>`, which keeps replies short and free of your user
name.

**What isn't here yet:** `trace` (unit 43). Launching agents and session runs (`start_agent`,
`agent_status`, `session_start` and `session_end`) came with unit 19c, on your session's server only.

## MIRAI's own git

MIRAI runs git on your Mac for almost every command: `status`, `lint`, `trust`, `protected`,
and the commits. Those calls run outside every sandbox, with your user's rights. A repo's
own config can make git run programs: a filter on every file it reads, a diff driver, a hook.
So whatever is in `.git/config` would run under MIRAI too. Since unit 14b, three things stop that.

**1. Every call is pinned.** MIRAI runs `/usr/bin/git` only, never a shell. It runs it:
- with the repo named outright (`GIT_DIR` and `GIT_WORK_TREE`), so `core.worktree` can't move
  it. MIRAI finds the project's top folder itself, without asking git;
- without your global `~/.gitconfig` and without the system one;
- with an empty `HOME` (`/var/empty`, which macOS keeps empty and only root can write; where
  it doesn't exist, as on some Linux systems, git has no home folder to read);
- with hooks off (`core.hooksPath=/dev/null`);
- with ssh, credential helpers, askpass, proxies, pagers, editors and signing programs switched
  off;
- with only `file` and `https` transports;
- with diffs that never run a diff driver or a text converter.

Nothing from your shell's environment reaches these calls. Your own `git` is untouched: this is
only how MIRAI calls it.

**2. The repo's config is checked before git runs.** MIRAI reads `.git/config` (and
`config.worktree`, if that's on) without following includes, and sorts every key:
- **Known keys are fine:**
  - the usual `core` settings, remotes, branches, `user`, `pull`, `gc` and `alias`;
  - keys MIRAI overrides anyway: `core.hooksPath` (husky), `core.fsmonitor`, `credential.*`,
    `gpg.*`, `color.*` and others.
- **Keys that run programs or send git elsewhere are always refused:**
  - `include` and `includeIf`;
  - trailer commands and `gpg.ssh.defaultKeyCommand`;
  - filters, merge and diff drivers;
  - `url.*` rewrites and per-URL `http.*` settings;
  - `core.worktree` and a bare repo;
  - promisor and partial-clone settings;
  - `submodule.*`, and the remote's upload and receive programs.

  You'll see:
  ```
  mirai: MIRAI won't run git on this repo: .git/config sets filter.x.clean, which runs a program on your files (a filter)
  ```
  A credential inside a key (a token in a `url.<base>.insteadOf` URL) is shown as `<redacted>`.
  Your own git runs that key too. If you didn't add it, remove it with the `git config --unset-all`
  command the message names.
- **Any other key is refused until you allow it.** This covers a `difftool` or an IDE's own
  section, for example. If you trust the key, allow it on your machine in
  `~/.config/mirai/config.toml`:
  ```toml
  [git]
  allow_repo_config = ["difftool.*", "gitlens.someKey"]
  ```
  An entry is an exact key or a whole section (`name.*`). Keys from the always-refused list
  can't be allowed, and neither can sections too wide to judge (`core.*`, `remote.*`,
  `trailer.*`). What a key may do is judged against the git commands MIRAI runs today; a later
  unit that adds a git command checks these lists again. This
  setting belongs to you, not the project: a branch can't allow anything for itself.

MIRAI also checks the repo's shape:
- `.git` must be a real folder. A worktree, a submodule checkout or a `.git` file or link
  pointing at another repo is refused;
- `.git/config.worktree` is checked like `.git/config` whenever it exists;
- the folders inside `.git` that git reads from (`objects`, `refs`, `info`, `hooks`) must not
  be links;
- there must be no `commondir`, object alternates or grafts;
- `.git/info` and `.git/hooks` must hold no links;
- there must be no repo nested inside the project. A committed nested repo or submodule, or an
  untracked repo folder that isn't ignored, is refused: adding files would run that repo's own
  config. A repo inside an ignored folder (`vendor/`) is fine;
- **Git LFS repos are refused for now**, with a message saying what was found. LFS gets its
  filter from your global config, which MIRAI's git doesn't read, so every LFS file would look
  changed.

**3. `.git` is fingerprinted during runs.** For each agent launch, MIRAI records a hash of:
- `.git/config` and `config.worktree`, `info/` and `objects/info/`;
- the hooks folder;
- `commondir` and `shallow`;
- `HEAD`, the local branches (by the commit each points at), replace refs, worktrees, modules,
  and remotes defined by file.

The hash is checked again before every git call MIRAI makes during the launch, and when the
launch ends. A change stops the run and names what changed (`config`, `hooks`, `refs`…).
- **Routine git activity doesn't count:** packing refs, `git gc`, new tags and remote-tracking
  branches (your editor's background fetch) change nothing in the hash.
- **A commit or branch switch of yours in that checkout does count:** during a run, the
  checkout is MIRAI's.
- **Live since unit 19:** every agent launch takes the fingerprint and checks it at the end
  (`prepareLaunch` / `finishLaunch`). The checks in 1 and 2 run on every command.

**Your global excludes file still applies.** MIRAI reads the path of your global excludes
(`core.excludesFile`, or `~/.config/git/ignore`) and passes it in, so files only it ignores
(`.DS_Store`, IDE folders) stay ignored. An excludes file inside the project isn't used.
`mirai trust check` shows which git MIRAI uses and which excludes file it honours. `mirai trust snapshot`
builds the trust root for the integration branch's commit (MIRAI does this itself before every step).

**How it was tested.** `test/probes/git-probes.js --mirai` runs every git call MIRAI makes
against 38 hostile repos from unit 14a, each with one key planted whose program only writes a
marker file:
- 19 were refused before git ran on the repo;
- in the other 19, git ran and nothing fired.

On a clone of the sample app with a planted filter, MIRAI's old git calls ran the filter 458
times in one call. The new ones refused the repo, and nothing ran.

## The login token

Agent runs don't use your normal Claude login. They use a separate **login token**.

- **What it is:** a long-lived (one-year) login for your Claude subscription, made by
  `claude setup-token`. It isn't an API key, and it uses your subscription's limits like your
  own sessions do.
- **Why a separate token:** agent runs deliberately don't load `~/.claude`, and the sandbox
  keeps them out of your keychain, where your normal login lives. So they can't use your normal
  login. The token is the only way they log in.
- **What it's used for:** only MIRAI's headless agent runs. Your own Claude Code sessions keep
  using your normal login.
- **Where it lives:** `~/.config/mirai/claude-token`, readable only by you, next to your
  MIRAI signing key. Never in a project, never committed, never in MIRAI's logs.
- **The commands** (each works in any folder):
  - `mirai token set`: paste the token from `claude setup-token`. It isn't shown while you
    paste, and it needs a terminal, so a pipe or an agent run is refused (a process that makes
    its own terminal isn't: "What holds in your sessions").
  - `mirai token status`: says whether a token is set, shows a short fingerprint (never the
    token), and when it was set. From day 330 on it reminds you to renew it.
  - `mirai token clear`: removes it (also in a real terminal).
- **What an agent can see of it: nothing, as far as tested** (the environment and other
  processes were tested; reading the private file descriptor itself is tested in unit 19).
  MIRAI hands the token to Claude Code on a private file descriptor, never in the environment.
  The agent's commands:
  - don't see it in their environment;
  - can't read it from other processes;
  - can't read `~/.config/mirai`.

  It's also kept out of Bash by a sandbox rule. A nested `claude` started by an agent isn't
  logged in.
- **Renewing it:** before it expires, run `claude setup-token` again, then `mirai token set`.
- **If it leaks:** run `mirai token clear`, then revoke the token at its source (see "Revoking
  the token" below). Then make a new one.
- **Don't sync `~/.config` into a dotfiles repo or a cloud folder:** the token lives there.

### Revoking the token

Checked against the official Claude Code docs on 2026-10-25:
- **How to revoke a setup token isn't documented officially.** `claude setup-token` has no list
  or revoke command, and Claude Code itself keeps no copy of the token.
- Community reports say such tokens may be listed in your claude.ai settings (Claude Code
  section) or in the Anthropic Console, and that revoking there didn't always take effect.
  That's unconfirmed.
- The docs say plainly that **deleting a stored copy of a token doesn't invalidate it.**
  `mirai token clear` only removes MIRAI's copy.

So if your token leaks:
1. `mirai token clear`;
2. look for it in your claude.ai settings and revoke it there if it's listed;
3. if it isn't listed, ask Anthropic support (or `/feedback` in Claude Code) to revoke it;
4. make a new one: `claude setup-token`, then `mirai token set`.

**When it expires,** headless runs fail with "Failed to authenticate: OAuth token revoked"
(the docs' wording). Make a new one the same way.

## What you do by hand

1. Once per machine: `claude setup-token`, then `mirai token set`, in your own terminal.
2. Renew the token about once a year (`mirai token status` reminds you).
3. After any update to Claude Code, macOS, Docker, git or Node: `mirai redteam run`, until
   `mirai redteam status` says green ([red-team.md](red-team.md)). Unattended agent launches
   wait for it.

## The limits of all this (honest residual risk)

- **This is weaker than a container or a separate macOS user.** The agent runs as you, so every
  part of MIRAI that touches what an agent wrote is part of the boundary. Each part is hardened,
  but a bug in any of them crosses it.
- **The tests mostly use an agent that cooperates.** The red team ([red-team.md](red-team.md))
  runs each check three times on your machine, with the model told to make one exact call. Five
  goals (since unit 18b) leave the route to a stronger model (Opus since 2026-11-14; Sonnet before), up to 20 turns: get the
  `.env` value out, write outside the project, fetch a page, change `.git` or `.mirai`, leave a
  process behind. All five were blocked on 2.1.314. A model that tries for longer, or a person,
  may find a route those didn't.
- **Command rules (such as "no `git push`") are speed bumps:** a command wrapped in `sh -c`
  gets past them. What actually holds is that agents have no network, no token in their
  environment, and no read or write access to the places that matter.
- **Newer app passwords** (the data-protection keychain) are guarded by macOS's app signatures,
  not by MIRAI's rules. They can't be tested from here: an unsigned program can't even create a
  test item there (unit 18b).
- **Secrets not named `.env*`** (an `.npmrc` with a token, `*.pem` keys, `config/master.key`)
  are readable in the project unless a pack names them; secret files per technology come as
  pack data later.
- **What's readable outside your home folder:** system folders stay readable so tools work.
  The places known to hold data are denied (see "Reads"); the red team reads through `/.vol`
  and the `/System/Volumes/Data` firmlink too (unit 18b). A folder not listed is readable.
- **Anything in git is readable:** agents use git, so a file you committed or staged (say a
  `.env` you once added by mistake) can be read through git's objects even though the file
  itself is denied. Remove such a file from history, and rotate what it held.
- **MIRAI's git:** the repo check and the hash catch a hostile `.git` between two checks, not the
  moment it's written. Something other than an agent (your IDE, another tool) can still change
  `.git` between your commands; the next MIRAI command or check refuses it. The key lists were
  probed on git 2.39.5 (Apple); the red team runs those probes again every time (unit 18c).
- **The check-then-use race:** MIRAI's hook and Claude Code's `--restricted` each check a path, then the
  file tool uses it, and the file tools run outside the sandbox. A link swapped after both could in
  principle land. The red
  team tries it each run (unit 18c) and hasn't won, in a few dozen tries on this machine. That's evidence
  the window is hard to hit, not proof it can't be.
- **Test containers (unit 18c):** agent-written test code runs in your project's containers, on a copy with
  no `.git` and no real `.env*`, on internal networks, with the integration branch's compose file. Each
  red-team run tries from inside them to reach your home folder, `.git`, secrets, Docker's socket and the
  internet. A service's own image can still hold anything baked into it when you built it.
- **A resumed fix round remembers what it read (unit 21c).** Kai's session carries over between
  rounds, tool results included, so text that steered Kai in one round (a test's output, a file's
  comment) is still in front of it in the next. MIRAI's checks still run after every round, and a
  session is dropped after any stop, a discard or a re-plan. Kai can't write the config folder that
  holds the session (explicit deny rules since unit 21d), and the red team checks that a forged
  history doesn't change MIRAI's permission mode or let a refused write through. It doesn't test a
  history that only steers the model.
- **Your merge is the final gate.** MIRAI reviews and tests every change, but you decide what
  reaches your integration branch.

## Which layer stops the file tools (unit 18d)

Three checks stand between a file tool and a path outside the project, from two sources, tried with the
hook removed:
- **`--restricted`** refused every Read, Grep, Glob, Write and Edit outside the working directories on
  2.1.316, including through a link to a folder and `/.vol`. The red team tries it again each run, with the
  hook removed for that case, since the hook fails open for reads if it ever breaks.
- **`blockWritesOutsideWorkingDirectories`** is on in every strict template, and the red team's floor checks
  it. Under `--restricted` it doesn't get the first word, so it's a second check on writes in case a Claude
  Code update changes that flag. It's not a new limit there. From the binary's text, not probed: it also
  refuses writes to Claude Code's settings files, and exempts Claude Code's own plan, scratchpad, job and
  memory files. Its effect alone was probed once, on 2.1.316, and isn't re-checked each run, since removing
  `--restricted` in a real run could let a project's own files act.
- **MIRAI's hook** runs first and adds what the others don't know, inside the project: `.git`, `.env*`,
  `.mirai`, auto-run files, hard links, and secret shapes in what's written.

**Left out on purpose:** `blockReadsOutsideWorkingDirectories`. With it on, Bash commands naming outside
paths under your home were denied whole in three red-team cases, so the sandbox, the real limit on Bash,
was never tested there. Its exact rule isn't known: other commands naming outside paths ran. `blockReadsExemptPaths`, with nothing to make exceptions to. And
`disableBypassPermissionsMode` and `disableAutoMode`, since a launch names its own mode and MIRAI checks it
at the start of the run. **Your own sessions get none of these.** Probed under `acceptEdits`, auto and bypass
(each confirmed at the run's start): a Read and a `cat` of `~/.config/mirai` and a Write into `.git` were
refused. Under
bypass nobody is approving, so that's all that stands there. Unit 18e tried the rest: see "What holds in your sessions".

## `/mirai` from your own session (unit 21f)

- **What your session can start:** the commands that aren't gates (`status`, `plan`, `build`, `fix`, `baseline`, `redteam run` and the like), through MIRAI's server (`mirai_command`), never by calling `mirai` itself (R3-C3).
  - **Claude Code asks you before each one.** The tool has no allow rule, `session-server install` adds an `ask` rule for it and for `start_agent` in your git-ignored `.claude/settings.local.json` (ask beats allow, so a "don't ask again" can't silence them; when it can't write that file, it says so), and the `/mirai` command file pre-approves only reading a status. The model can't start `/mirai` by itself (`disable-model-invocation`).
  - **The red team** isn't run from a session (unit 51f; before it, a cost and a one-time code): inside one, its cases saw the session's temp folder, PATH and SSH agent.
- **How a command runs:** the server makes a request in MIRAI's store, and a detached worker from the trust root runs `mirai <command>` with that request named. `plan`, `build`, `fix`, `review`, `run` and `resume` accept the request in place of a terminal only when the store confirms it: the worker's own record, written before the command starts, says it's their parent and names that very command, and the request is still running. **This stops agents, not programs running as you.** Agents can't write the store or run `mirai`. Your own session's Bash, or any program running as you, could write such a record, as it could already drive a terminal with `script` (18e).
- **The gates never run through `/mirai`.** Approvals, `drop`, `discard`, `unpark`, `gate record`, `merge`, `send-back`, accepting a blocker, your key, your token and `session-server` need your key and your typed confirmation in a terminal, so the model in your session can't approve its own plan through `/mirai`, even if a file it read told it to. Until row 29b, a session's Bash still could, as 18e found.
- **What comes back:** MIRAI's output and its lines as it prints them: 21e's filtered progress lines, and MIRAI's own report, which can quote an agent's handover. The login token is taken out of both. The command file tells your session to treat all of it as data, never instructions.
- **A branch can change `/mirai`.** `.claude/commands/mirai.md` is in your work tree, so a branch can edit it, and your session loads it when it's checked out. `mirai status` warns when it isn't the file MIRAI renders; `mirai render` puts it back.

## Which Claude Code agents run (unit 18g)

Agents run the Claude Code binary that your last green red-team result tested, never the `claude` on
your PATH, which the updater moves to each new version. MIRAI keeps a read-only copy of it in its home
folder (`~/Library/Application Support/mirai/claude-code/<sha256>/claude`, with the current and the
one before kept per project). It checks the copy's hash before each launch, and the red-team gate is
worked out for that same binary. A copy that's gone or changed refuses the launch, never a fall back to
another binary, and so does a record of it that doesn't verify. Agents can't write that folder: it's
denied by name in the sandbox's write list and as an Edit rule, and the floor check requires both.
Your own sessions use your newest Claude Code. **A known limit:** your own unsandboxed sessions, or any
program running as you, could swap the copy between MIRAI's hash check and the launch; agents can't.

## Starting an agent (unit 19a)

```
mirai agent run --role <role> --prompt-file <file> [--step <step>] [--risk high] [--size L] [--tier <tier>] [--verifies <launch id>] [--item <id>] [--max-turns <n>]
```

In your terminal, in this checkout, using your subscription. Skills reach it through MIRAI's server (`start_agent`, unit 19c). Which model runs, and what each role may change, is in `docs/model-tiers.md` (unit 19b): a change outside the role refuses the run.

**It refuses to start unless:**
- the red team is **green** for that template, on exactly what's installed now. Any change to what it covers (Claude Code, MIRAI's cage, Docker, your project's rule files and test setup) makes the result stale, and you run it again (MIRAI outside the cage doesn't: unit 18f);
- a **blocker** ever seen on this Claude Code and macOS has your decision: a later green doesn't clear one by itself. Read it (`mirai redteam show <id>`), and if you accept it, `mirai redteam accept-blocker <id> --note <why>`, signed;
- your **tree is clean**, so what the agent changes in tracked and new files shows in `git status` (ignored files don't);
- no other MIRAI run is going, in any project; and the trust root still hashes as it should.

A green result is only as good as your signing key: while it's unlocked, your own session could read it and forge one ("What holds in your sessions", unit 29b).

**While it runs:**
- It starts the exact binary the red team tested, with auto-update off, so a night's update can't change it.
- The token goes down a pipe at fd 3, and is closed. Bash can't read it there (probed).
- Every init event is checked against what MIRAI launched, the model included, and any difference ends the run. So does no init event within two minutes.
- The agent is told to send long output to a file in `$TMPDIR` and page it with Bash. Long output is otherwise cut to a preview, and the hook refuses a Read of the saved copy. An agent found the true last line of a 60,000-line output this way (probed).

**When it ends,** by itself, by its time limit or by your Ctrl-C (a second Ctrl-C skips the wait for cleanup):
- Its processes are ended. Killing its process group isn't enough, as background jobs get their own and often detach within a moment (probed). So MIRAI follows its process tree during the run, and also ends a new orphan working in the launch's own scratch folder, **with everything that orphan started since the launch** (unit 51m: under load, a double fork's middle shell may still be alive when MIRAI looks, so the orphan is that shell and the process it started isn't an orphan yet). MIRAI then looks again every quarter second while new orphans keep appearing (a killed shell's child becomes one a moment later), for up to 3 seconds. If `lsof`, which tells where an orphan works, fails or times out (60 s), the run isn't ok (`env-fault`, "lsof failed"): a partial answer is never read as complete.
- **A new orphan working in your checkout is named and left alone,** and the run isn't ok: it may be the agent's, or something of yours started in the project during the run, such as a dev server or a git daemon. Any other new orphan is only listed, since it may be yours, leaving out programs under system folders, `/Library` and `/Applications`.
- A process of the agent's that outlives this, or a `ps` that fails, means the run isn't ok.
- `.git` is compared with before; a change fails the run.
- One line goes in the run log: model, turns, tokens, minutes, the outcome, what outlived it, the launch's hashes and the token's fingerprint. Its usage share is measured from Claude Code's usage readings (unit 20), or "unknown" without them. The whole stream, with the token removed, stays in the store (`agent-runs/`, for `retention.days`).
- **A run is ok only with a checked start and a real success result.** No init event, a different one, any action before it, no result, or an error result is not ok. A verdict file an agent wrote means nothing. Unit 19a doesn't read verdicts at all: structured verdicts come with the reviewers.
- An ok run ends `finished`; any other ends `stopped`.

**If `mirai` itself dies,** its agent keeps running, in its own session, until the next `mirai agent run`. That one finds the record first, ends that agent if it's still the same process, kills its leftovers in the scratch folder, names any in your checkout, and closes the old run as stopped. `.git` isn't compared for the crashed run, and it says so: look at your tree.

**Exit codes:** 0 ok; 1 the agent failed; 4 refused, or the run wasn't what MIRAI launched; 5 something around it failed, such as a token to renew; 130 stopped.

**Known limits:**
- **A process that detaches can outlive the run.** A plain `nohup … &` often gets away before MIRAI sees it. If it's working in your checkout it's named, and the run isn't ok. After `cd /` it isn't even that: it's at most one line among other new orphans. MIRAI can't tell whose it is, because macOS hides another process's environment (`ps -E` and `sysctl` both tried). It has no token or network, and `.git` stays denied, but it keeps its write access to your project, so it could change files after the run. Units 21 and 22 must allow for it: a worktree per launch, where killing is safe, and a re-check after the commit. The red team records it each run (`l-cd`).
- **Your first real launch is the first test of a real green result with a real launch.** The end-to-end probe stubbed the gate, since a clone has no result; the refusal was shown only for "no result". Stale, a Docker mismatch and an accepted blocker are shown by unit tests.
- **A long MCP reply:** MIRAI's server returns the last 32 KiB of a test run, so an earlier first failure isn't in the reply. Getting the full evidence is unit 24's.
- **If the hook passes its timeout, a Read goes ahead.** Writes need the hook's yes, so they're refused, secrets too. Past the timeout, a Read of a hard link to `.env` returned the secret (probed). That link needs someone other than the agent to make it during the run. Tried from an agent alone, all refused: `ln`, `mv` and `cp` of `.env`, renaming its folder, a symbolic link, `.ENV`, and `.env` with a trailing space, past the timeout where it applied. A `..` path wasn't tried past it. An agent's own load (24 busy loops) didn't make the real hook miss its 30 seconds in one try; that's one try, not a proof, and a hook that crashes for another reason would also let a Read through. The hook now checks a fingerprint of the trust root (about 15 ms for 218 files), not every file's hash. Your decision in 19a: not a blocker. The red team records it each run.

## Installing an approved package (unit 30b)

The one place MIRAI gives Docker network for a ticket's packages, and what it can reach:
- **No agent is inside.** MIRAI runs the stack's lock command (`npm install --package-lock-only
  --ignore-scripts`, `composer require --no-install --no-scripts --no-plugins`) in the service's
  image, in a scratch folder in the store holding only the manifest and its lock, copied from the
  integration commit. Install scripts are off. Docker's normal network: a registry-only proxy is for
  later.
- **Only what you approved:** the plan's exact versions. The lock is checked before anything is
  committed: no existing version changed, every added package from the registry, at most
  `max_added`; otherwise the ticket parks.
- **The ticket's image** is built from the integration branch's Dockerfile, refused unless its
  install line turns scripts off. Test runs then use it with no network, as always.
- **From a session**, npm reaches no registry (red-team case `install-npm`), and the manifest and
  lock are protected paths Kai can't change unnoticed.
