# Steps

## A. The Ubuntu laptop (no login needed; about 15 minutes, most of it the build)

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

3. Build the image (you see a `sha256:` line at the end):

```bash
cd ~/src/mirai-container/spikes/agents-in-container && docker build -q --build-arg CLAUDE_VERSION=2.1.353 -t mirai-spike-agent:2.1.353 .
```

4. The wall checks (you want `13 of 13 checks pass`):

```bash
node checks.mjs 2>&1 | tee ~/mirai-spike-checks.txt
```

5. One MIRAI launch with the stand-in model (you want `"outcome": "ok"` and `host app.js: … "fixed"`):

```bash
node launch-demo.mjs 2>&1 | tee ~/mirai-spike-launch.txt
```

6. The speed, on this repo:

```bash
node bench.mjs ~/src/mirai-container 5 2>&1 | tee ~/mirai-spike-bench.txt
```

7. Send the three `~/mirai-spike-*.txt` files. Then clean up:

```bash
docker ps -aq --filter label=mirai.spike | xargs -r docker rm -f; docker volume ls -q --filter name=mirai-spike- | xargs -r docker volume rm; docker rmi mirai-spike-agent:2.1.353; cd ~/src/mirai && git worktree remove --force ~/src/mirai-container
```

Known before the start:
- Step 5 has no test run on Linux: MIRAI's test runner knows only Docker Desktop on this branch (P04).
- Rootless Docker sets memory, CPU and process limits only with cgroup v2 and systemd. If step 2 shows
  anything else, `docker run` refuses or warns about them: send me the message.
- Each launch uses `volume-subpath`, which needs Docker 26 or newer.

## B. The real ticket (Jet, on the Mac)

Not ready yet: the probe home is made and tried with a made-up token first, once the Mac is free. Then
it is one command, in your own terminal, with that home's path filled in:

```bash
caffeinate -i node /Users/jetmir.haxhisefa/Projects/mirai-container/spikes/agents-in-container/ticket.mjs run <the probe home>
```

It copies your MIRAI token into that probe home (never printed), runs one lone ticket with every agent
in the container, and deletes the copy at the end, also when the run fails.
