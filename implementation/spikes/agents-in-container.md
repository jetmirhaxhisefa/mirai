# Agents in a container: result of the trial (interim, 2026-12-24)

**Verdict so far: it works on this Mac, and I'd go on.** One full MIRAI launch ran in the container with
the real Claude Code and a scripted stand-in for the model. Not yet shown: a real agent, a whole ticket,
Linux, and the start-up time. The code changed after the last runs (relay, filling, memory protection);
**the current version has not been run.**

## How it works (switch: `MIRAI_SPIKE_CONTAINER=<image>`)

- **No host folder is mounted.** Git's objects, the launch's input and the trust root are copied in. Only
  changed files come out, and the host judges each one with the hook's own rules (`decide`), whichever
  tool wrote it. Mounting is unsafe on macOS: a masked `.env` was still readable as `.ENV`.
- **No network.** MIRAI's process on the host passes on `POST /v1/messages` (and `/count_tokens`), only
  with your own login. A launch needed no other request.
- **Tests stay outside.** MIRAI's server runs on the host. Before each tool call it takes the changed
  files out, so tests run on them. The container has no Docker client or socket.
- Non-root, read-only system, no capabilities, 4 GB, 4 CPUs, 512 processes; base image by digest, Claude
  Code by version. When the container ends, so does every process in it.

## Evidence

| What | Result |
|---|---|
| One launch through `runAgent`, stand-in model | Outcome `ok`: test failed, edit, test passed; the hook and the deny rules refused two bad calls |
| **F271:** 2.1.356 and 2.1.358 | The same launch passed on both, with the Linux build |
| 13 wall checks, each also with its wall off | Each has passed at least once, **never all in one run**. Last run, interrupted: 9 passed, 3 failed through a fault in the harness (since changed), 1 not run |
| Claude Code's own Bash sandbox inside | Can't start: Docker's default profile refuses user namespaces |
| Speed | **No usable numbers.** The one benchmark ran at load 9–29: first event 19 s against 2 s on the host (medians), with a slower way of copying |

## The token

**A proxy that adds your subscription token isn't clearly allowed, so it isn't used.** For it, the docs say
in general: "run a proxy outside the agent's security boundary that injects credentials into outgoing
requests" ([secure deployment](https://code.claude.com/docs/en/agent-sdk/secure-deployment)). But for
subscriptions, the terms page says "developers may not collect, store, or intermediate Claude.ai credentials
or session tokens" ([legal](https://code.claude.com/docs/en/legal-and-compliance)). That is about
developers serving others; nothing I found says your own use is exempt.

**What the docs do describe, and the trial now uses:**
- A setup token "For CI pipelines, scripts, or other environments where interactive browser login isn't
  available" ([authentication](https://code.claude.com/docs/en/authentication)).
- A container holding it: "store `ANTHROPIC_API_KEY` or a `CLAUDE_CODE_OAUTH_TOKEN` […] as a Codespaces
  secret" ([dev container](https://code.claude.com/docs/en/devcontainer)).
- A relay that forwards a login: "Gateways that pass this traffic on to Anthropic must forward
  `Authorization`" ([gateways](https://code.claude.com/docs/en/llm-gateway)).

MIRAI hands the token over on a file descriptor, as today. I didn't find that variable in the docs.

**What the agent could then read:** the token, from Claude Code's memory, with Bash. I tested this: it
worked. It isn't on a command line, in the environment, in a file or in the image. The docs warn of the same
for dev containers. With no network, it could only leave in changed files, tool calls or the reply. MIRAI
refuses the token and its common encodings there, but not a disguise it doesn't know. The image now has a
possible fix (Claude Code's program can be run but not read, so Linux should close its memory): untried.

## What it would replace

- `src/agent/process.js` (309 lines): following and killing processes.
- `src/launch/strict.js`: the sandbox block (489–503), its path lists (445–461), `looseKeys`, `safePath`,
  `userDirs`, `secondNames`. Also P04's separate Linux sandbox.
- Red team: `binary.js`, `tested.js`, `move.js` (779 lines) and, as a guess, most sandbox cases. The checks
  use no model, and would rerun only when the image or the launcher changes.
- **Not replaced:** the hook, the tool list, the scope check, the test broker, and the red team for your own
  interactive sessions, which still run on the host.

**Where the launch code resisted:** the scratch path `/private/tmp`; node's path in the hook command; the
hook policy's file ids; `mcp.json` starting MIRAI's server beside Claude Code; the red-team key and version
check, which expect a program on the host; the built-in plugin list (two more in 2.1.353).

## What stays on the host, and why

Signing, pushing, merging, the store and your keys: an agent must never hold them. The test broker: it needs
Docker. The relay and the file check: they are the two ways out, so the agent must not control them.

## What it costs

- About 520 lines of launcher, 170 inside the image, 180 of checks; an image of 1.07 GB.
- Bash loses its inner sandbox: inside, it can do what Claude Code can. It could change its own session
  file, which a fix round resumes, or imitate Claude Code's output. MIRAI must keep judging by its own tests.
- WebFetch can't work without a network, so the architect and research launches need another way.
- Bash has only the image's tools (node, git, python, ripgrep): a project may need its own image.
- Docker must run for every launch, not only for tests.

## Still to do

1. One clean run of all 13 checks on the current code, with the token's memory protection.
2. The benchmark on a quiet Mac. A ticket has 6–14 launches, so each extra second counts that often.
3. The probe home for the real ticket, tried with a made-up token; then Jet's one command.
4. The Ubuntu laptop: `spikes/agents-in-container/steps.md`, part A.
