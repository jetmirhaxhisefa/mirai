# Agents in a container: result of the trial (2026-12-24)

**Verdict: go on.** On this Mac an agent launch runs in a container with no network and no host folder, costs
about the same time as today, and runs the newer Claude Code versions MIRAI can't test now (F271).
**Not proven yet:** a real agent on a whole ticket, and the Ubuntu laptop. Both are prepared.

## How it works (switch: `MIRAI_SPIKE_CONTAINER=<image>`)

- **No host folder is mounted.** Git's objects, the launch's input and the trust root are copied in. Only
  changed files come out, and the host judges each one with the hook's own rules (`decide`), whichever
  tool wrote it. Mounting is unsafe on macOS: a masked `.env` was still readable as `.ENV`.
- **No network.** MIRAI's process on the host passes on `POST /v1/messages` (and `/count_tokens`), only
  with your own login. The launches asked for nothing else.
- **Tests stay outside.** MIRAI's server runs on the host. Before each tool call it takes the changed
  files out, so tests run on them. The container has no Docker client or socket.
- Non-root, read-only system, no capabilities, 4 GB, 4 CPUs, 512 processes; base image by digest, Claude
  Code by version. When the container ends, so does every process in it.

## Evidence

| What | Result |
|---|---|
| Wall checks, no model, each also red with its wall off | **16 of 16** in one run, on 2.1.353, 2.1.356 and 2.1.358; about 75 s |
| One launch through `runAgent`, scripted stand-in model | `ok` on all three versions: test failed, edit, test passed; the hook and the deny rules refused the bad calls |
| `mirai run` on one ticket, made-up token | Kai launched in the container, the relay reached the real API, the API refused the token, MIRAI stopped cleanly; twice |
| The launcher's Linux code, in a Linux container on this Mac | The launch passed and all 16 walls held; 3 could not be shown red there (they need a host folder) |

**Speed** (medians; the same launch with one file written; load 3.8–5.0 beside every sample):

| | Host today | Container |
|---|---|---|
| Launch to end, 5,396 files, 8 MB of git | 2.3 s (n=16) | **2.2 s** (n=12) |
| … first event | 0.9 s | 1.5 s |
| Launch to end, 209 MB of git | 2.5 s (n=11) | **3.6 s** (n=10) |
| `git status` / ripgrep / reading the test files | 64 / 30 / 251 ms (n=11) | 78 / 54 / 61 ms (n=10) |

In the container's 2.2 s: copy in 0.6, start 0.7, copy out 0.4, take down 0.2. The host spends a similar time
looking for leftover processes. So 14 launches cost nothing extra on a small repo, and about 16 s with 209 MB of
git history. Over a mounted folder ripgrep took 495 ms, another reason to copy.

## The token

**A proxy that adds your subscription token isn't clearly allowed, so it isn't used.** The docs recommend one for
credentials in general ([secure deployment](https://code.claude.com/docs/en/agent-sdk/secure-deployment)), but the
terms page says "developers may not collect, store, or intermediate Claude.ai credentials or session tokens"
([legal](https://code.claude.com/docs/en/legal-and-compliance)). That is about serving others; nothing I found
exempts your own use. What the docs do describe is a setup token given to Claude Code
([authentication](https://code.claude.com/docs/en/authentication)), also in a container
([dev container](https://code.claude.com/docs/en/devcontainer)), and a relay that forwards a login unchanged
([gateways](https://code.claude.com/docs/en/llm-gateway)). The trial does that.

**The agent's Bash can't read it in any way I tried,** each a check of its own:
- **Memory:** Claude Code's and node's programs can be run but not read, so Linux closes their memory. Without
  that, Bash read the token.
- **Node's debugger:** a signal opened it in the relay. A real hole, found here; now off.
- **Planted settings** that send Claude Code's requests to Bash's own listener: `--restricted` stops it.
- Command lines, environments, open files and files: not there.

What's left: a flaw in Linux, Docker or Claude Code itself. MIRAI's scan of changed files and output for the
token stays as the second wall.

## What it would replace

- `src/agent/process.js` (309 lines): following and killing processes.
- `src/launch/strict.js`: the sandbox block (489–503), its path lists (445–461), `looseKeys`, `safePath`,
  `userDirs`, `secondNames`. Also P04's separate Linux sandbox.
- Red team: `binary.js`, `tested.js`, `move.js` (779 lines) and, as a guess, most sandbox cases.
- **Not replaced:** the hook, the tool list, the scope check, the test broker, and the red team for your own
  interactive sessions, which still run on the host.

**Where the launch code resisted:** the scratch path `/private/tmp`; node's path in the hook command; the hook
policy's file ids; `mcp.json` starting MIRAI's server beside Claude Code; the red-team key and version check, which
expect a program on the host; the built-in plugin list (two more in 2.1.353).

## What stays on the host, and why

Signing, pushing, merging, the store and your keys: an agent must never hold them. The test broker: it needs Docker.
The relay and the file check: they are the two ways out, so the agent must not control them.

## What it costs

- About 520 lines of launcher, 170 in the image, 230 of checks; an image of 1.76 GB (about 1.1 if the protection
  moves into the install step).
- Bash loses its inner sandbox: it can change its own session file, which a fix round resumes, or imitate Claude
  Code's output. MIRAI must keep judging by its own tests.
- WebFetch can't work without a network, so the architect and research launches need another way.
- Bash has only the image's tools (node, git, python, ripgrep): a project may need its own image.
- Docker must run for every launch, not only for tests.

## Next

1. The real ticket: Jet's one command (`spikes/agents-in-container/steps.md`, part B).
2. The Ubuntu laptop: part A.
