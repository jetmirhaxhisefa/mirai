# Steps

## A. The Ubuntu laptop (no login needed; about 15 minutes, and up to 50 more for the speed)

As `miraiprobe`, with its rootless Docker running. Nothing is pushed, and no token is used: the model
is a stand-in. The image is built there from the same Dockerfile (the laptop is x86_64, the Mac arm64,
so the image's id differs; the base image's digest and Claude Code's version are the same).

1. Get the branch into a folder of its own:

```bash
cd ~/src/mirai && git fetch origin spike/agents-in-container && git worktree add --detach ~/src/mirai-container origin/spike/agents-in-container
```

2. Say which Docker, and check it answers (you see `29.10.2` or newer, then `rootless` in the list):

```bash
export DOCKER_HOST=unix:///run/user/$(id -u)/docker.sock && docker version --format '{{.Server.Version}}' && docker info --format '{{.SecurityOptions}} cgroup {{.CgroupVersion}} {{.CgroupDriver}}'
```

3. Build the image, and a second one without the memory protection, which only the checks use (you see
two `sha256:` lines):

```bash
cd ~/src/mirai-container/spikes/agents-in-container && docker build -q -t mirai-spike-agent:2.1.353 . && docker build -q --build-arg HIDE_MEMORY=0 -t mirai-spike-agent:2.1.353-open .
```

4. The wall checks (you want `16 of 16 checks pass`; lines about `getconf` are harmless):

```bash
node checks.mjs 2>&1 | tee ~/mirai-spike-checks.txt
```

5. One MIRAI launch with the stand-in model (you want `"outcome": "ok"` and `host app.js: … "fixed"`):

```bash
node launch-demo.mjs 2>&1 | tee ~/mirai-spike-launch.txt
```

6. The speed, on this repo. It counts only samples with the load under 5, and takes at most 50 minutes:

```bash
(node bench.mjs ~/src/mirai-container 10 launches; node bench.mjs ~/src/mirai-container 10 files) 2>&1 | tee ~/mirai-spike-bench.txt
```

7. Send the three `~/mirai-spike-*.txt` files. Then clean up:

```bash
docker ps -aq --filter label=mirai.spike | xargs -r docker rm -f; docker volume ls -q --filter name=mirai-spike- | xargs -r docker volume rm; docker rmi mirai-spike-agent:2.1.353 mirai-spike-agent:2.1.353-open; cd ~/src/mirai && git worktree remove --force ~/src/mirai-container
```

Known before the start:
- Step 5 has no test run on Linux: MIRAI's test runner knows only Docker Desktop on this branch (P04).
- Rootless Docker sets memory, CPU and process limits only with cgroup v2 and systemd. If step 2 shows
  anything else, `docker run` refuses or warns about them: send me the message.
- Each launch uses `volume-subpath`, which needs Docker 26 or newer.

## B. The real ticket (Jet, on the Mac)

The probe home is ready and was tried twice with a made-up token. In your own terminal, plugged in, with Docker
running:

```bash
caffeinate -i node /Users/jetmir.haxhisefa/Projects/mirai-container/spikes/agents-in-container/ticket.mjs run /Users/jetmir.haxhisefa/.mirai-probes-box-3sBf4F
```

- It copies your MIRAI token into that probe home (never printed), runs the lone ticket SAMPLE-181 with every
  agent in the container, and deletes the copy at the end, also when the run fails.
- It uses your subscription. Nothing is pushed: the git host is a folder on your disk.
- You see `Kai (Sonnet): started`, then the steps as in any `mirai run`. At the end: `the token's copy is
  deleted`, and a line per launch with its outcome.
- Ctrl-C stops it and still deletes the copy. After a crash or a restart of the Mac, check that the copy is gone (you want `No such file`):

```bash
ls /Users/jetmir.haxhisefa/.mirai-probes-box-3sBf4F/home/.config/mirai/claude-token
```

Don't rebuild the image or change `src/launch/container.js` before this: the launch gate is tied to both.
