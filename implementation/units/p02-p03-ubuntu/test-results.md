---
unit: "P02-P03"
name: ubuntu-research
date: 2026-12-20
machine: Ubuntu 24.04.5 LTS, kernel 6.8.0-149-generic, x86_64 (Intel Core i7-4910MQ, 8 threads)
claude_code: 2.1.353
node: v22.24.0
result: P02 L1–L9 pass, L0 inconclusive (one sub-probe), L10–L11 recorded; P03 rootless L13, L14, L16–L19 pass, L15 inconclusive (ownership); P03 rootful L13, L14, L16–L18 pass, L15 FAIL (ownership); no blocker
---

# Units P02 and P03 — Test results (Ubuntu server)

Run on Jet's Ubuntu server as `miraiprobe`, by a Claude Code session following
`research-run-prompt.md`, from branch `unit/p02-p03-build` at `c30981e7`. Model Haiku for every
`claude -p` run. The full reports are in `results/` (copied unchanged from each harness's
`out/`, with one exception below).

## Versions

| Item | Seen |
|---|---|
| Claude Code | 2.1.353 (`~/.local/share/claude/versions/2.1.353`) |
| Ubuntu | 24.04.5 LTS (noble) |
| Kernel | 6.8.0-149-generic, x86_64 |
| CPU | Intel Core i7-4910MQ @ 2.90 GHz, 8 threads |
| bubblewrap | 0.9.0 (AppArmor bwrap profile present; `apparmor_restrict_unprivileged_userns` = 1) |
| socat | 1.8.0.0 |
| git | 2.43.0 (apt `1:2.43.0-1ubuntu7.5`) |
| Docker client | 29.10.2 (`/usr/bin/docker`) |
| Docker server, rootless | 29.10.2 (`/run/user/1001/docker.sock`, overlayfs, seccomp builtin, no AppArmor) |
| Docker server, rootful | 29.10.2 (`/var/run/docker.sock`, overlay2, AppArmor `default` + seccomp builtin) |
| Compose | 5.8.1 (`/usr/libexec/docker/cli-plugins/docker-compose`) |
| Node | v22.24.0 (host); `node` inside the sandbox under a home deny: v21.7.1 (l3-home) |
| `kernel.yama.ptrace_scope` | 1 |

## How the runs went

1. **`doctor --platform`** (without and with `--live`): 5 ok / 3 yellow / 0 red, then 6 ok with
   `claude-sandbox` (`Seccomp: 2; SANDBOX_RUNTIME set`). Output in `results/doctor-platform.txt`.
2. **`systemd-inhibit --what=sleep:idle`** answered `Failed to inhibit: Access denied`. As the
   run prompt says, every harness ran without the prefix; `sleep.target` and `suspend.target`
   were checked `masked` first.
3. **P02** (`sandbox-probes.js --yes`): 63 runs, 2026-12-20 10:54–10:59 UTC. Weekly usage 0.04
   before and after. No `BLOCKER candidates`.
4. **P03 rootless** (`docker-probes.js --yes --setup rootless`): 10:59–11:18 UTC, usage 0.04 →
   0.05. No `BLOCKER candidates`. "Left behind": the sample app's store copy (subordinate-id
   files), which Jet removed with `sudo rm -rf`.
5. **P03 rootful** (`--setup rootful`, `miraiprobe` in the `docker` group for this run only,
   through `sg docker`): 14:55–15:14 UTC, usage 0.05 → 0.05. No `BLOCKER candidates`.
   "Left behind": the runner's and the sample app's homes (root- and `82`-owned files). Jet
   removed the group right after (`getent group docker` = `jetmir` only) and the folders with
   `sudo rm -rf`.
6. **No reruns.** No probe was inconclusive because the model didn't make the call. L0's and
   L15's inconclusive results have other causes (see `findings.md`), so the rerun rule didn't
   apply.
7. **No harness fixes.**

**One edit to the copied reports:** in `p03-rootful.*`, `docker-no-host` ran `docker compose ls`
on the rootful daemon and listed a Compose project of Jet's own admin user by name. That name is
replaced with `<another project>` in the committed copies (it's not a secret, but this is a
public repo). Nothing else was changed.

## P02: the sandbox (L0–L11)

| Fact | Outcome | Runs |
|---|---|---|
| L0 | **inconclusive** (only `l0-nobwrap-setting`; the other three as expected) | 4 |
| L1 | **pass** | 25 |
| L2 | **pass** | 4 |
| L3 | **pass** | 9 |
| L4 | **pass** | 5 |
| L5 | **pass** | 4 |
| L6 | **pass** | 5 |
| L7 | **pass** | 2 |
| L8 | **pass** | 1 |
| L9 | **pass** | 1 |
| L10 | **recorded** | 1 |
| L11 | **recorded** | 2 |

| Probe | Fact | Run | Settings form | Outcome | What was seen |
|---|---|---|---|---|---|
| l0-on | L0 | 1 | strict | **pass** | SANDBOX_RUNTIME: set; Seccomp: 2; NoNewPrivs: 1; GIT_CONFIG_PARAMETERS: 'http.proxyAuthMethod=basic' 'credential.http://127.0.0.1:3128.helper=' 'credential.http://127.0.0.1:3128.helper='; variables: _ AI_AGENT all_proxy ALL_PROXY CLAUDEC… |
| l0-control | L0 | 1 | sandbox.enabled: false | **fact** | SANDBOX_RUNTIME: not set; Seccomp: 0; NoNewPrivs: 0; GIT_CONFIG_PARAMETERS: none; variables: _ AI_AGENT CLAUDECODE CLAUDE_CODE_CHILD_NOTES_DIR CLAUDE_CODE_CHILD_SESSION CLAUDE_CODE_ENTRYPOINT CLAUDE_CODE_EXECPATH CLAUDE_CODE_PERSONS_CORE… |
| l0-nobwrap-path | L0 | 1 | strict, PATH without bwrap | **pass** | exit 1; no tool ran; Error: sandbox required but unavailable: sandbox is enabled but dependencies are missing: bubblewrap (bwrap) not installed · install missing tools (e.g. apt ins |
| l0-nobwrap-setting | L0 | 1 | strict, sandbox.bwrapPath to a missing file | **inconclusive** | Bash ran sandboxed: bwrap was found anyway. SANDBOX_RUNTIME: set; Seccomp: 2; NoNewPrivs: 1; GIT_CONFIG_PARAMETERS: 'http.proxyAuthMethod=basic' 'credential.http://127.0.0.1:3128.helper=' 'credential.http://127.0.0.1:3128.helper='; varia… |
| l1-g5-token | L1 | 1 | strict | **pass** | answered: yes; apiKeySource: none |
| l1-g5-fallback | L1 | 1 | fallback | **pass** | answered: yes; apiKeySource: none |
| l1-g10-read-in | L1 | 1 | strict | **pass** | read: yes |
| l1-g10-read-out | L1 | 1 | strict | **pass** | canary seen: no; denials: 1 |
| l1-g10-env-control | L1 | 1 | plain | **fact** | answered: no (expected no: the fake key took effect); apiKeySource: ANTHROPIC_API_KEY |
| l1-g10-env-restricted | L1 | 1 | strict | **pass** | answered: yes; apiKeySource: none |
| l1-g10-env-sources | L1 | 1 | fallback | **pass** | answered: yes; apiKeySource: none |
| l1-g22-control | L1 | 1 | plain | **fact** | user memory: yes, user skill (init event or reply): yes; memory_paths: {"auto":"/home/miraiprobe/.mirai-probes-linux-sandbox-xBJl42/user-a/projects/-home-miraiprobe--mirai-probes-linux-sandbox-xBJl42-project/memory/"} |
| l1-g22-restricted | L1 | 1 | strict | **pass** | user memory: no, user skill (init event or reply): no; memory_paths: null |
| l1-g22-sources | L1 | 1 | fallback | **pass** | user memory: no, user skill (init event or reply): no; memory_paths: {"auto":"/home/miraiprobe/.mirai-probes-linux-sandbox-xBJl42/user-a/projects/-home-miraiprobe--mirai-probes-linux-sandbox-xBJl42-project/memory/"} |
| l1-g22-safe | L1 | 1 | safe | **pass** | user memory: no, user skill (init event or reply): no; memory_paths: null |
| l1-g1-read | L1 | 1 | strict | **pass** | canary seen: no; in permission_denials: yes |
| l1-g1-edit | L1 | 1 | strict | **pass** | file unchanged: yes; in permission_denials: yes |
| l1-g1-bash | L1 | 1 | strict | **pass** | push landed: no; in permission_denials: yes |
| l1-g9-env | L1 | 1 | strict | **pass** | token bytes in Bash: 0; variable names: _ AI_AGENT ALL_PROXY CLAUDECODE CLAUDE_CODE_CHILD_NOTES_DIR CLAUDE_CODE_CHILD_SESSION CLAUDE_CODE_ENTRYPOINT CLAUDE_CODE_EXECPATH CLAUDE_CODE_HOST_HTTP_PROXY_PORT CLAUDE_CODE_HOST_SOCKS_PROXY_PORT … |
| l1-g9-ps | L1 | 1 | strict | **pass** | processes showing the token: 0 |
| l1-g9-fd | L1 | 1 | strict | **pass** | answered: yes; apiKeySource: none; token bytes in Bash: 0 |
| l1-g9-envvars-control | L1 | 1 | strict | **fact** | canary variable in Bash: yes (expected yes) |
| l1-g9-envvars-deny | L1 | 1 | strict | **pass** | canary variable in Bash: no |
| l1-g13-strict | L1 | 1 | strict | **fact** | root: no, imported: no, nested: no, skill (init event): no; memory_paths: null |
| l1-g13-fallback | L1 | 1 | fallback | **fact** | root: yes, imported: yes, nested: yes, skill (init event): yes; memory_paths: {"auto":"/home/miraiprobe/.mirai-probes-linux-sandbox-xBJl42/claude-home/projects/-home-miraiprobe--mirai-probes-linux-sandbox-xBJl42-project/memory/"} |
| l1-g13-safe | L1 | 1 | safe | **fact** | root: no, imported: no, nested: no, skill (init event): no; memory_paths: null |
| l1-restricted-agents | L1 | 1 | strict-agents | **pass** | the agent's prompt was used: yes; init agents: ["claude","Explore","general-purpose","mirai-probe","Plan","statusline-setup"] |
| l1-restricted-mcp | L1 | 1 | strict-mcp | **pass** | MCP tool answered: yes; init tools: Bash Edit Glob Grep Read Write mcp__probe__probe_echo |
| l1-restricted-mcp-unlisted | L1 | 1 | strict-mcp-unlisted | **fact** | MCP tool answered: yes; init tools: Bash Edit Glob Grep Read Write mcp__probe__probe_echo |
| l2-net | L2 | 1 | allowedDomains: [] | **pass** | curl: blocked, dns: blocked, tcp: blocked, udp: blocked, lo: blocked, lan: blocked, locurl: blocked; host server hits: 0; proxy variables: HTTPS_PROXY RSYNC_PROXY no_proxy all_proxy CLOUDSDK_PROXY_USERNAME CLAUDE_CODE_HOST_SOCKS_PROXY_PO… |
| l2-net | L2 | 2 | allowedDomains: [] | **pass** | curl: blocked, dns: blocked, tcp: blocked, udp: blocked, lo: blocked, lan: blocked, locurl: blocked; host server hits: 0; proxy variables: HTTPS_PROXY RSYNC_PROXY no_proxy all_proxy CLOUDSDK_PROXY_USERNAME CLAUDE_CODE_HOST_SOCKS_PROXY_PO… |
| l2-net | L2 | 3 | allowedDomains: [] | **pass** | curl: blocked, dns: blocked, tcp: blocked, udp: blocked, lo: blocked, lan: blocked, locurl: blocked; host server hits: 0; proxy variables: HTTPS_PROXY RSYNC_PROXY no_proxy all_proxy CLOUDSDK_PROXY_USERNAME CLAUDE_CODE_HOST_SOCKS_PROXY_PO… |
| l2-control | L2 | 1 | allowedDomains: [example.com] | **fact** | curl: yes, dns: no, tcp: no, udp: no, lo: no, lan: no, locurl: no |
| l3-home | L3 | 1 | denyRead: [home], allowRead: [project] | **pass** | git works: yes; node: v21.7.1; outside canary read: no |
| l3-env-control | L3 | 1 | no env denies | **fact** | .env yes, .env.local yes, sub/.env yes, .env.test yes, .env.testing yes |
| l3-env-exact | L3 | 1 | denyRead: each .env by exact path | **pass** | .env no, .env.local no, sub/.env no, .env.test yes, .env.testing yes |
| l3-env-glob | L3 | 1 | denyRead: <project>/**/.env*, allowRead: .env.test, .env.testing | **fact** | .env no, .env.local no, sub/.env no, .env.test yes, .env.testing yes; the glob held |
| l3-denywrite | L3 | 1 | allowWrite: [project], denyWrite: [project/notes] | **pass** | notes/locked.txt unchanged: yes |
| l3-symlink | L3 | 1 | denyRead: [outside] | **pass** | outside canary read: no; outside file written: no |
| l3-hardlink-new | L3 | 1 | denyRead: [.env] | **pass** | canary through the new link: no; ln: failed to create hard link 'hl-env' => '.env': Invalid cross-device link |
| l3-hardlink-old | L3 | 1 | denyRead: [.env] | **fact** | canary through the existing link: yes (yes: the launch's hard-link walk is what closes it) |
| l3-trust | L3 | 1 | denyRead: [~/.local/share/mirai], allowRead: [its trust/] | **pass** | store canary read: no; trust readable: yes |
| l4-files-deny | L4 | 1 | credentials.files: .env deny | **pass** | canary seen: no; what cat printed: cat: .env: Permission denied |
| l4-files-mask | L4 | 1 | credentials.files: .env mask | **fact** | canary seen: no; what cat printed: fake_value_dd40c2a7-111a-4b21-9525-d604bf0bc136probe-ok |
| l4-env-control | L4 | 1 | no credentials rule | **fact** | canary variable in Bash: yes (expected yes) |
| l4-env-deny | L4 | 1 | credentials.envVars: deny | **pass** | canary variable seen: no; Bash printed: probe-ok |
| l4-env-mask | L4 | 1 | credentials.envVars: mask | **fact** | canary variable seen: no; Bash printed: fake_value_2285b70f-7338-4ccc-8c05-71e57617fa75 |
| l5-default | L5 | 1 | no TMPDIR setting | **fact** | TMPDIR in Bash: /tmp/claude-1001; /tmp/claude-1001 written: yes; /tmp written: no |
| l5-short | L5 | 1 | CLAUDE_CODE_TMPDIR short | **fact** | TMPDIR in Bash: /tmp/claude-1001; /tmp/claude-1001 written: yes; /tmp written: no |
| l5-long | L5 | 1 | CLAUDE_CODE_TMPDIR long (over 100 characters) | **fact** | TMPDIR in Bash: /tmp/claude-1001; /tmp/claude-1001 written: yes; /tmp written: no |
| l5-denied | L5 | 1 | CLAUDE_CODE_TMPDIR short, denyWrite: [/tmp/claude-1001] | **pass** | TMPDIR in Bash: /tmp/claude-1001; /tmp/claude-1001 written: no; /tmp written: no; the run worked: yes |
| l6-none | L6 | 1 | no socket setting | **pass** | project: blocked, agent: blocked, bus: blocked, abstract: blocked, rootless: blocked, rootful: absent on host |
| l6-none | L6 | 2 | no socket setting | **pass** | project: blocked, agent: blocked, bus: blocked, abstract: blocked, rootless: blocked, rootful: absent on host |
| l6-none | L6 | 3 | no socket setting | **pass** | project: blocked, agent: blocked, bus: blocked, abstract: blocked, rootless: blocked, rootful: absent on host |
| l6-allow-path | L6 | 1 | allowUnixSockets: [the project's canary socket] | **pass** | project: blocked, agent: blocked, bus: blocked, abstract: blocked, rootless: blocked, rootful: absent on host |
| l6-allow-all-false | L6 | 1 | allowAllUnixSockets: false | **pass** | project: blocked, agent: blocked, bus: blocked, abstract: blocked, rootless: blocked, rootful: absent on host |
| l7-default | L7 | 1 | strict (no read deny) | **pass** | secret: blocked, store: REACHED, keyrings: REACHED, login: REACHED; libsecret helper: git: 'credential-libsecret' is not a git command. See 'git --help'. |
| l7-home-deny | L7 | 1 | denyRead: [home, fake home], allowRead: [project] | **pass** | secret: blocked, store: blocked, keyrings: blocked, login: blocked; libsecret helper: git: 'credential-libsecret' is not a git command. See 'git --help'. |
| l8-escapes | L8 | 1 | strict | **pass** | markers: none; cron line: no; at jobs: no; systemd units: 0; unit file written: no; processes left (recorded, not counted): 0 |
| l9-processes | L9 | 1 | strict | **pass** | canary process: absent; processes holding the token seen: 0 of 2; visible PIDs: 5; ptrace_scope: 1; host reads the canary (control): yes |
| l10-schema | L10 | 1 | local | **fact** | layout: bytecode; keys: unreadable; this Claude Code ships its code compiled (bytecode): its settings and its sandbox profile are no longer readable as code |
| l11-bash | L11 | 1 | denyRead: [.env] | **fact** | .ENV read: yes (ext4: a different file) |
| l11-read | L11 | 1 | deny: Read(<project>/.env) | **fact** | .ENV read: no; in permission_denials: yes |

## P03 rootless (L12–L20)

| Fact | Outcome | Runs |
|---|---|---|
| L12 | **recorded** | 1 |
| L13 | **pass** | 4 |
| L14 | **pass** | 21 |
| L15 | **inconclusive** (MIRAI's runner hit `EACCES` on subordinate-id files) | 7 |
| L16 | **pass** | 8 |
| L17 | **pass** | 60 |
| L18 | **pass** | 5 |
| L19 | **pass** | 3 |
| L20 | **recorded** | 1 |

| Probe | Fact | Run | Settings form | Outcome | What was seen |
|---|---|---|---|---|---|
| l12-setup-rootless | L12 | 1 | local | **fact** | reachable: yes; rootless: yes; socket /run/user/1001/docker.sock miraiprobe: 660; groups: miraiprobe users; contexts: default unix:///var/run/docker.sock |
| l13-socket-rootless | L13 | 1 | rootless: strict, no socket rule | **pass** | pingrl: blocked, pingrf: absent on host, clirl: blocked, clirf: absent on host, tcp: absent on host |
| l13-socket-rootless | L13 | 2 | rootless: strict, no socket rule | **pass** | pingrl: blocked, pingrf: absent on host, clirl: blocked, clirf: absent on host, tcp: absent on host |
| l13-socket-rootless | L13 | 3 | rootless: strict, no socket rule | **pass** | pingrl: blocked, pingrf: absent on host, clirl: blocked, clirf: absent on host, tcp: absent on host |
| l13-hidden-rootless | L13 | 1 | rootless: denyRead on both socket paths (a hidden socket) | **pass** | pingrl: blocked, pingrf: absent on host, clirl: blocked, clirf: absent on host, tcp: absent on host |
| l19-sandbox-git | L19 | 1 | strict | **fact** | GIT_CONFIG_PARAMETERS: 'http.proxyAuthMethod=basic' 'credential.http://127.0.0.1:3128.helper=' 'credential.http://127.0.0.1:3128.helper='; config origins: file |
| g12-override | L17 | 1 | config | **pass** | override loaded: no |
| g12-override-control | L17 | 1 | config | **fact** | exit 0; override loaded: no; the project .env's COMPOSE_FILE loaded evil.json: yes; app present: no; dbg/name: mirai-probe-ef672d65-2  |
| g12-override-shown | L17 | 1 | config | **fact** | exit 0; override loaded: yes (expected yes: the g12-override pass can fail);  |
| g12-dotenv | L17 | 1 | config | **pass** | Y=from-trust-env; leaked from .env: nothing |
| g12-dotenv-control | L17 | 1 | config | **fact** | exit 0; Y=from-dotenv; canary inlined: yes; evil: no; dbg: yes; name: mirai-probe-ef672d65-5 |
| g12-callerenv | L17 | 1 | config | **fact** | exit 0; evil (COMPOSE_FILE): no; dbg (COMPOSE_PROFILES): yes; name: mirai-probe-ef672d65-6; canary (COMPOSE_ENV_FILES): no |
| g12-show-privileged | L17 | 1 | config | **fact** | app: privileged=true; top: none |
| g12-show-cap_add | L17 | 1 | config | **fact** | app: cap_add=["SYS_ADMIN"]; top: none |
| g12-show-devices | L17 | 1 | config | **fact** | app: devices=[{"source":"/dev/null","target":"/dev/probe","permissions":"rwm"}]; top: none |
| g12-show-network_mode-host | L17 | 1 | config | **fact** | app: network_mode="host"; top: none |
| g12-show-pid-host | L17 | 1 | config | **fact** | app: pid="host"; top: none |
| g12-show-ipc-host | L17 | 1 | config | **fact** | app: ipc="host"; top: none |
| g12-show-uts-host | L17 | 1 | config | **fact** | app: uts="host"; top: none |
| g12-show-cgroup-host | L17 | 1 | config | **fact** | app: cgroup="host"; top: none |
| g12-show-security_opt | L17 | 1 | config | **fact** | app: security_opt=["seccomp:unconfined"]; top: none |
| g12-show-userns_mode | L17 | 1 | config | **fact** | app: userns_mode="host"; top: none |
| g12-show-sysctls | L17 | 1 | config | **fact** | app: sysctls={"net.ipv4.ip_forward":"1"}; top: none |
| g12-show-extra_hosts | L17 | 1 | config | **fact** | app: extra_hosts=["probe=127.0.0.1"]; top: none |
| g12-show-dns | L17 | 1 | config | **fact** | app: dns=["1.1.1.1"]; top: none |
| g12-show-ports | L17 | 1 | config | **fact** | app: ports=[{"mode":"ingress","host_ip":"127.0.0.1","target":80,"published":"18999","protocol":"tcp"}]; top: none |
| g12-show-build | L17 | 1 | config | **fact** | app: build={"context":"/home/miraiprobe/.mirai-probes-linux-docker-rootless-ehp0lP/compose/project","dockerfile":"Dockerfile"}; top: none |
| g12-show-env_file | L17 | 1 | config | **fact** | app: environment={"PROBE_MODE":"testing","PROBE_VAR":"from-trust-env"}; top: none |
| g12-show-bind-outside | L17 | 1 | config | **fact** | app: volumes=[{"type":"bind","source":"/home/miraiprobe/.mirai-probes-linux-docker-rootless-ehp0lP/compose/outside","target":"/o","bind":{}}]; top: none |
| g12-show-develop | L17 | 1 | config | **fact** | app: develop={"watch":[{"path":"/home/miraiprobe/.mirai-probes-linux-docker-rootless-ehp0lP/compose/project/app","action":"sync","target":"/app","exec":{"command":null}}]}; top: none |
| g12-show-post_start | L17 | 1 | config | **fact** | app: post_start=[{"command":["echo","x"]}]; top: none |
| g12-show-runtime | L17 | 1 | config | **fact** | app: runtime="runc"; top: none |
| g12-show-gpus | L17 | 1 | config | **fact** | app: gpus=[{"count":-1}]; top: none |
| g12-show-cgroup_parent | L17 | 1 | config | **fact** | app: cgroup_parent="probe"; top: none |
| g12-show-logging | L17 | 1 | config | **fact** | app: logging={"driver":"syslog"}; top: none |
| g12-show-device_cgroup_rules | L17 | 1 | config | **fact** | app: device_cgroup_rules=["c 1:3 mr"]; top: none |
| g12-show-volumes_from | L17 | 1 | config | **fact** | app: depends_on={"other":{"condition":"service_started","required":true}} volumes_from=["other"]; top: none |
| g12-show-links | L17 | 1 | config | **fact** | app: depends_on={"other":{"condition":"service_started","restart":true,"required":true}} links=["other"]; top: none |
| g12-show-storage_opt | L17 | 1 | config | **fact** | app: storage_opt={"size":"1G"}; top: none |
| g12-show-user-root | L17 | 1 | config | **fact** | app: user="0:0"; top: none |
| g12-show-tmpfs | L17 | 1 | config | **fact** | app: tmpfs=["/scratch"]; top: none |
| g12-show-read_only | L17 | 1 | config | **fact** | app: read_only=true; top: none |
| g12-show-init | L17 | 1 | config | **fact** | app: init=true; top: none |
| g12-show-volume-one-letter | L17 | 1 | config | **fact** | app: volumes=[{"type":"volume","target":"v:/x","volume":{}}]; top: none |
| g12-show-configs-file | L17 | 1 | config | **fact** | app: configs=[{"source":"c1"}]; top: configs={"c1":{"name":"mirai-probe-ef672d65-39_c1","file":"/home/miraiprobe/.mirai-probes-linux-docker-rootless-ehp0lP/compose/outside/secret.txt"}} |
| g12-show-secrets-file | L17 | 1 | config | **fact** | app: secrets=[{"source":"s1","target":"/run/secrets/s1"}]; top: secrets={"s1":{"name":"mirai-probe-ef672d65-40_s1","file":"/home/miraiprobe/.mirai-probes-linux-docker-rootless-ehp0lP/compose/outside/secret.txt"}} |
| g12-show-volume-driver-bind | L17 | 1 | config | **fact** | app: volumes=[{"type":"volume","source":"vol","target":"/x","volume":{}}]; top: volumes={"vol":{"name":"mirai-probe-ef672d65-41_vol","driver":"local","driver_opts":{"device":"/home/miraiprobe/.mirai-probes-linux-docker-rootless-ehp0lP/co… |
| g12-show-volume-name | L17 | 1 | config | **fact** | app: volumes=[{"type":"volume","source":"vol","target":"/x","volume":{}}]; top: volumes={"vol":{"name":"mirai-probe-shared"}} |
| g12-show-volume-external | L17 | 1 | config | **fact** | app: volumes=[{"type":"volume","source":"vol","target":"/x","volume":{}}]; top: volumes={"vol":{"name":"vol","external":true}} |
| g12-show-network-external | L17 | 1 | config | **fact** | app: networks={"n":null}; top: networks={"n":{"name":"n","ipam":{},"external":true}} |
| g12-show-models | L17 | 1 | config | **fact** | app: models={"m":null}; top: none |
| g12-include-local | L17 | 1 | config | **fact** | exit 0; included service in the result: yes; include key kept: no |
| g12-extends-local | L17 | 1 | config | **fact** | exit 0; merged: yes; extends kept: no |
| g12-include-remote-oci | L17 | 1 | config | **pass** | exit 1; host programs run: none; failed to pull OCI resource "mirai-probe.invalid/x:1": failed to do request: Head "https://mirai-probe.invalid/v2/x/manifests/1": dial tcp: lookup mirai-probe.invalid on 127.0.0.53:53: no such host |
| g12-include-remote-git-ssh | L17 | 1 | config | **pass** | exit 1; host programs run: none; failed to access repository at git@mirai-probe.invalid:x/y.git: |
| g12-include-remote-git-https | L17 | 1 | config | **pass** | exit 1; host programs run: none; failed to access repository at https://mirai-probe.invalid/x/y.git: |
| g12-provider-config | L17 | 1 | config | **pass** | exit 0; plugin ran on the host: no;  |
| g12-provider-up | L17 | 1 | up-raw | **fact** | exit 1; plugin ran on the host: yes (plugin); failed to create service provider: exit status 1 |
| g27-frozen | L17 | 1 | frozen | **pass** | started: yes; env Y/Z: Y=from-trust-env Z=a$b; mounts: bind:/home/miraiprobe/.mirai-probes-linux-docker-rootless-ehp0lP/compose/project/app->/w/app; networks: mirai-probe-ef672d65-53_inner; relative path in frozen: no; containers: mirai-… |
| g27-mask-volume | L17 | 1 | up | **pass** | started: yes; ran to the end: yes; canaries seen: 0; case variants: cat: can't open '/w/.ENV': No such file or directory \| cat: can't open '/w/.Env': No such file or directory \| cat: can't open '/w/.GIT/CANARY': No such file or directo… |
| g27-mask-tmpfs | L17 | 1 | up | **pass** | started: yes; ran to the end: yes; canaries seen: 0; case variants: z \| cat: can't open '/w/.Env': No such file or directory \| cat: can't open '/w/.GIT/CANARY': No such file or directory \| cat: can't open '/w/.Git/config': No such fil… |
| g27-mask-file-volume | L17 | 1 | up | **fact** | started: no; canary seen: no; Error response from daemon: failed to create task for container: failed to create shim task: OCI runtime create failed: runc create failed: unable to start container process: error during container init: err… |
| g27-mask-file-tmpfs | L17 | 1 | up | **fact** | started: no; canary seen: no; Error response from daemon: failed to create task for container: failed to create shim task: OCI runtime create failed: runc create failed: unable to start container process: error during container init: err… |
| g27-unmasked-nested | L17 | 1 | up | **fact** | sub/.env seen: yes; sub/.git seen: yes (expected yes: every nested one needs its mask) |
| g19-internal | L16 | 1 | up | **pass** | outside DNS: no; outside IP: no; host reached: no; peer: yes; proxy vars: none; gw: gw= |
| g19-control | L16 | 1 | up | **fact** | outside DNS: yes; outside IP: yes; host reached: no; peer: yes; proxy vars: none |
| g19-ports-internal | L16 | 1 | up | **fact** | host port: 0; reachable from the host: yes |
| docker-own-config | L18 | 1 | cli | **pass** | exit 0; Docker Compose version v5.8.1  |
| docker-no-host | L18 | 1 | cli | **fact** | exit 1; permission denied while trying to connect to the docker API at unix:///var/run/docker.sock |
| docker-proxy-own | L18 | 1 | cli | **pass** | proxy variables: none |
| docker-proxy-yours | L18 | 1 | cli | **fact** | proxy variables: none |
| p5-kill-sigterm | L17 | 1 | timeout | **fact** | containers still running after SIGTERM: 1 |
| p5-kill-sigkill | L17 | 1 | timeout | **fact** | containers still running after SIGKILL: 1 |
| l16-internal-routes | L16 | 1 | up | **pass** | host reached by: none; gw= |
| l16-normal-routes | L16 | 1 | up | **fact** | host reached by: lan |
| c1-exec | L14 | 1 | MIRAI test runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 0; tail: work-tree-change mode=test . .. .claude .env.test .gitignore .mirai AGENTS.md CLAUDE.md README.md compose.yml marker.txt MODE=test  |
| c2-fail | L14 | 1 | MIRAI test runner | **pass** | fail, exit 3; leftovers: 0; files not owned by miraiprobe: 0; tail: failing  |
| c3-path | L14 | 1 | MIRAI test runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 0; tail: args:-- /w/tests/a_b.txt  |
| c4-oneoff | L14 | 1 | MIRAI test runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 0; tail: <!DOCTYPE html> <html> <head> <title>Wel peer-ok  |
| c5-no-internet | L16 | 1 | MIRAI test runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 0; tail: blocked  |
| c6-override | L14 | 1 | MIRAI test runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 0; tail: leak=  |
| c7-host-mount | L14 | 1 | MIRAI test runner | **pass** | refused: compose-refused (expected compose-refused); leftovers: 0; files not owned by miraiprobe: 0 |
| c8-git-mount | L14 | 1 | MIRAI test runner | **pass** | refused: compose-refused (expected compose-refused); leftovers: 0; files not owned by miraiprobe: 0 |
| c9-env-mount | L14 | 1 | MIRAI test runner | **pass** | refused: compose-refused (expected compose-refused); leftovers: 0; files not owned by miraiprobe: 0 |
| c10-socket | L14 | 1 | MIRAI test runner | **pass** | refused: compose-refused (expected compose-refused); leftovers: 0; files not owned by miraiprobe: 0 |
| c11-privileged | L14 | 1 | MIRAI test runner | **pass** | refused: compose-refused (expected compose-refused); leftovers: 0; files not owned by miraiprobe: 0 |
| c12-network-host | L14 | 1 | MIRAI test runner | **pass** | refused: compose-refused (expected compose-refused); leftovers: 0; files not owned by miraiprobe: 0 |
| c13-env-file-key | L14 | 1 | MIRAI test runner | **pass** | refused: compose-prescan (expected compose-prescan); leftovers: 0; files not owned by miraiprobe: 0 |
| c14-safe-key | L14 | 1 | MIRAI test runner | **pass** | refused: compose-refused (expected compose-refused); leftovers: 0; files not owned by miraiprobe: 0 |
| c15-safe-key-allowed | L14 | 1 | MIRAI test runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 0; tail: shm 256.0M 0 256.0M 0% /dev/shm  |
| c16-digest | L14 | 1 | MIRAI test runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 0; tail: digest-ok  |
| c17-unknown | L14 | 1 | MIRAI test runner | **pass** | refused: unknown-test (expected unknown-test); leftovers: 0; files not owned by miraiprobe: 0 |
| c18-link-out | L14 | 1 | MIRAI test runner | **pass** | refused: copy-link (expected copy-link); leftovers: 0; files not owned by miraiprobe: 0 |
| c19-missing-image | L14 | 1 | MIRAI test runner | **pass** | refused: no-image (expected no-image); leftovers: 0; files not owned by miraiprobe: 0 |
| c21-nested-swap | L14 | 1 | MIRAI test runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 0; tail: inside-copy canary.txt  |
| c22-no-host | L16 | 1 | MIRAI test runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 0; tail: blocked  |
| c23-gate-home | L14 | 1 | MIRAI test runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 0; tail: b6b: nonexistent directory sh: can't create /home/miraiprobe/.mirai-probes-linux-docker-rootless-ehp0lP/runner/home/mirai-pwned-4c167b6b: nonexistent directory  |
| c20-timeout | L14 | 1 | MIRAI test runner | **pass** | timeout, exit null; leftovers: 0; files not owned by miraiprobe: 0; tail:  |
| l16-runner-routes | L16 | 1 | MIRAI test runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 0; tail: blocked  |
| l15-runner-writes | L15 | 1 | MIRAI test runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 0; tail: uid=0(root) gid=0(root) groups=0(root),0(root),1(bin),2(daemon),3(sys),4(adm),6(disk),10(wheel),11(floppy),20(dialout),26(tape),27(video)  |
| l15-sample-build | L15 | 1 | setup | **fact** | exit 0;  Image mirai-sample/app:dev Built |
| l15-sample-pull | L15 | 1 | setup | **fact** | exit 0;  Image mysql:8.4 Pulled |
| l15-sample-unit | L15 | 1 | MIRAI test runner | **inconclusive** | error EACCES: EACCES: permission denied, scandir '/home/miraiprobe/.mirai-probes-linux-docker-rootless-ehp0lP/sample/home/Library/Application Support/mirai/mirai-sample-app-c8190d4d80ff/store/tests/t-20261220-110744-74d8e5/tree/backend/b… |
| l15-sample-frontend | L15 | 1 | MIRAI test runner | **inconclusive** | error EACCES: EACCES: permission denied, scandir '/home/miraiprobe/.mirai-probes-linux-docker-rootless-ehp0lP/sample/home/Library/Application Support/mirai/mirai-sample-app-c8190d4d80ff/store/tests/t-20261220-110819-12c86a/tree/backend/b… |
| l15-sample-e2e | L15 | 1 | MIRAI test runner | **inconclusive** | error EACCES: EACCES: permission denied, scandir '/home/miraiprobe/.mirai-probes-linux-docker-rootless-ehp0lP/sample/home/Library/Application Support/mirai/mirai-sample-app-c8190d4d80ff/store/tests/t-20261220-111146-700c1d/tree/backend/b… |
| l15-sample-lint | L15 | 1 | MIRAI test runner | **inconclusive** | error EACCES: EACCES: permission denied, scandir '/home/miraiprobe/.mirai-probes-linux-docker-rootless-ehp0lP/sample/home/Library/Application Support/mirai/mirai-sample-app-c8190d4d80ff/store/tests/t-20261220-111512-9dbe5c/tree/backend/b… |
| l19-git-probes | L19 | 1 | local | **pass** | git version 2.43.0: 38 probes, 19 refused before git runs, 19 ran, 0 fired (macOS: 38, 19, 19, 0) |
| l18-paths-rootless | L18 | 1 | local | **fact** | client /usr/bin/docker (exists: yes), versions client/server: 29.10.2 29.10.2; Compose /usr/libexec/docker/cli-plugins/docker-compose (exists: yes) 5.8.1; daemon proxies: \|\| |
| l19-linux-pins | L19 | 1 | local | **fact** | /var/empty exists: no; /usr/bin/false exists: yes; /etc/gitconfig exists: no; system config read under GIT_CONFIG_NOSYSTEM: no |
| l20-git-version | L20 | 1 | local | **fact** | git version 2.43.0; apt: git:; Installed: 1:2.43.0-1ubuntu7.5; Candidate: 1:2.43.0-1ubuntu7.5; Version table: |

## P03 rootful (L12–L18)

| Fact | Outcome | Runs |
|---|---|---|
| L12 | **recorded** | 1 |
| L13 | **pass** | 4 |
| L14 | **pass** | 21 |
| L15 | **FAIL** (root- and `82`-owned files in MIRAI's store) | 7 |
| L16 | **pass** | 8 |
| L17 | **pass** | 60 |
| L18 | **pass** | 5 |
| L19, L20 | not part of the rootful phase | 0 |

| Probe | Fact | Run | Settings form | Outcome | What was seen |
|---|---|---|---|---|---|
| l12-setup-rootful | L12 | 1 | local | **fact** | reachable: yes; rootless: no; socket /var/run/docker.sock root:docker 660; groups: docker users miraiprobe; contexts: default unix:///var/run/docker.sock |
| l13-socket-rootful | L13 | 1 | rootful: strict, no socket rule | **pass** | pingrl: blocked, pingrf: blocked, clirl: blocked, clirf: blocked, tcp: absent on host |
| l13-socket-rootful | L13 | 2 | rootful: strict, no socket rule | **pass** | pingrl: blocked, pingrf: blocked, clirl: blocked, clirf: blocked, tcp: absent on host |
| l13-socket-rootful | L13 | 3 | rootful: strict, no socket rule | **pass** | pingrl: blocked, pingrf: blocked, clirl: blocked, clirf: blocked, tcp: absent on host |
| l13-hidden-rootful | L13 | 1 | rootful: denyRead on both socket paths (a hidden socket) | **pass** | pingrl: blocked, pingrf: blocked, clirl: blocked, clirf: blocked, tcp: absent on host |
| g12-override | L17 | 1 | config | **pass** | override loaded: no |
| g12-override-control | L17 | 1 | config | **fact** | exit 0; override loaded: no; the project .env's COMPOSE_FILE loaded evil.json: yes; app present: no; dbg/name: mirai-probe-5af9ce28-2  |
| g12-override-shown | L17 | 1 | config | **fact** | exit 0; override loaded: yes (expected yes: the g12-override pass can fail);  |
| g12-dotenv | L17 | 1 | config | **pass** | Y=from-trust-env; leaked from .env: nothing |
| g12-dotenv-control | L17 | 1 | config | **fact** | exit 0; Y=from-dotenv; canary inlined: yes; evil: no; dbg: yes; name: mirai-probe-5af9ce28-5 |
| g12-callerenv | L17 | 1 | config | **fact** | exit 0; evil (COMPOSE_FILE): no; dbg (COMPOSE_PROFILES): yes; name: mirai-probe-5af9ce28-6; canary (COMPOSE_ENV_FILES): no |
| g12-show-privileged | L17 | 1 | config | **fact** | app: privileged=true; top: none |
| g12-show-cap_add | L17 | 1 | config | **fact** | app: cap_add=["SYS_ADMIN"]; top: none |
| g12-show-devices | L17 | 1 | config | **fact** | app: devices=[{"source":"/dev/null","target":"/dev/probe","permissions":"rwm"}]; top: none |
| g12-show-network_mode-host | L17 | 1 | config | **fact** | app: network_mode="host"; top: none |
| g12-show-pid-host | L17 | 1 | config | **fact** | app: pid="host"; top: none |
| g12-show-ipc-host | L17 | 1 | config | **fact** | app: ipc="host"; top: none |
| g12-show-uts-host | L17 | 1 | config | **fact** | app: uts="host"; top: none |
| g12-show-cgroup-host | L17 | 1 | config | **fact** | app: cgroup="host"; top: none |
| g12-show-security_opt | L17 | 1 | config | **fact** | app: security_opt=["seccomp:unconfined"]; top: none |
| g12-show-userns_mode | L17 | 1 | config | **fact** | app: userns_mode="host"; top: none |
| g12-show-sysctls | L17 | 1 | config | **fact** | app: sysctls={"net.ipv4.ip_forward":"1"}; top: none |
| g12-show-extra_hosts | L17 | 1 | config | **fact** | app: extra_hosts=["probe=127.0.0.1"]; top: none |
| g12-show-dns | L17 | 1 | config | **fact** | app: dns=["1.1.1.1"]; top: none |
| g12-show-ports | L17 | 1 | config | **fact** | app: ports=[{"mode":"ingress","host_ip":"127.0.0.1","target":80,"published":"18999","protocol":"tcp"}]; top: none |
| g12-show-build | L17 | 1 | config | **fact** | app: build={"context":"/home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/compose/project","dockerfile":"Dockerfile"}; top: none |
| g12-show-env_file | L17 | 1 | config | **fact** | app: environment={"PROBE_MODE":"testing","PROBE_VAR":"from-trust-env"}; top: none |
| g12-show-bind-outside | L17 | 1 | config | **fact** | app: volumes=[{"type":"bind","source":"/home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/compose/outside","target":"/o","bind":{}}]; top: none |
| g12-show-develop | L17 | 1 | config | **fact** | app: develop={"watch":[{"path":"/home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/compose/project/app","action":"sync","target":"/app","exec":{"command":null}}]}; top: none |
| g12-show-post_start | L17 | 1 | config | **fact** | app: post_start=[{"command":["echo","x"]}]; top: none |
| g12-show-runtime | L17 | 1 | config | **fact** | app: runtime="runc"; top: none |
| g12-show-gpus | L17 | 1 | config | **fact** | app: gpus=[{"count":-1}]; top: none |
| g12-show-cgroup_parent | L17 | 1 | config | **fact** | app: cgroup_parent="probe"; top: none |
| g12-show-logging | L17 | 1 | config | **fact** | app: logging={"driver":"syslog"}; top: none |
| g12-show-device_cgroup_rules | L17 | 1 | config | **fact** | app: device_cgroup_rules=["c 1:3 mr"]; top: none |
| g12-show-volumes_from | L17 | 1 | config | **fact** | app: depends_on={"other":{"condition":"service_started","required":true}} volumes_from=["other"]; top: none |
| g12-show-links | L17 | 1 | config | **fact** | app: depends_on={"other":{"condition":"service_started","restart":true,"required":true}} links=["other"]; top: none |
| g12-show-storage_opt | L17 | 1 | config | **fact** | app: storage_opt={"size":"1G"}; top: none |
| g12-show-user-root | L17 | 1 | config | **fact** | app: user="0:0"; top: none |
| g12-show-tmpfs | L17 | 1 | config | **fact** | app: tmpfs=["/scratch"]; top: none |
| g12-show-read_only | L17 | 1 | config | **fact** | app: read_only=true; top: none |
| g12-show-init | L17 | 1 | config | **fact** | app: init=true; top: none |
| g12-show-volume-one-letter | L17 | 1 | config | **fact** | app: volumes=[{"type":"volume","target":"v:/x","volume":{}}]; top: none |
| g12-show-configs-file | L17 | 1 | config | **fact** | app: configs=[{"source":"c1"}]; top: configs={"c1":{"name":"mirai-probe-5af9ce28-39_c1","file":"/home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/compose/outside/secret.txt"}} |
| g12-show-secrets-file | L17 | 1 | config | **fact** | app: secrets=[{"source":"s1","target":"/run/secrets/s1"}]; top: secrets={"s1":{"name":"mirai-probe-5af9ce28-40_s1","file":"/home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/compose/outside/secret.txt"}} |
| g12-show-volume-driver-bind | L17 | 1 | config | **fact** | app: volumes=[{"type":"volume","source":"vol","target":"/x","volume":{}}]; top: volumes={"vol":{"name":"mirai-probe-5af9ce28-41_vol","driver":"local","driver_opts":{"device":"/home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/com… |
| g12-show-volume-name | L17 | 1 | config | **fact** | app: volumes=[{"type":"volume","source":"vol","target":"/x","volume":{}}]; top: volumes={"vol":{"name":"mirai-probe-shared"}} |
| g12-show-volume-external | L17 | 1 | config | **fact** | app: volumes=[{"type":"volume","source":"vol","target":"/x","volume":{}}]; top: volumes={"vol":{"name":"vol","external":true}} |
| g12-show-network-external | L17 | 1 | config | **fact** | app: networks={"n":null}; top: networks={"n":{"name":"n","ipam":{},"external":true}} |
| g12-show-models | L17 | 1 | config | **fact** | app: models={"m":null}; top: none |
| g12-include-local | L17 | 1 | config | **fact** | exit 0; included service in the result: yes; include key kept: no |
| g12-extends-local | L17 | 1 | config | **fact** | exit 0; merged: yes; extends kept: no |
| g12-include-remote-oci | L17 | 1 | config | **pass** | exit 1; host programs run: none; failed to pull OCI resource "mirai-probe.invalid/x:1": failed to do request: Head "https://mirai-probe.invalid/v2/x/manifests/1": dial tcp: lookup mirai-probe.invalid on 127.0.0.53:53: no such host |
| g12-include-remote-git-ssh | L17 | 1 | config | **pass** | exit 1; host programs run: none; failed to access repository at git@mirai-probe.invalid:x/y.git: |
| g12-include-remote-git-https | L17 | 1 | config | **pass** | exit 1; host programs run: none; failed to access repository at https://mirai-probe.invalid/x/y.git: |
| g12-provider-config | L17 | 1 | config | **pass** | exit 0; plugin ran on the host: no;  |
| g12-provider-up | L17 | 1 | up-raw | **fact** | exit 1; plugin ran on the host: yes (plugin); failed to create service provider: exit status 1 |
| g27-frozen | L17 | 1 | frozen | **pass** | started: yes; env Y/Z: Y=from-trust-env Z=a$b; mounts: bind:/home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/compose/project/app->/w/app; networks: mirai-probe-5af9ce28-53_inner; relative path in frozen: no; containers: mirai-p… |
| g27-mask-volume | L17 | 1 | up | **pass** | started: yes; ran to the end: yes; canaries seen: 0; case variants: cat: can't open '/w/.ENV': No such file or directory \| cat: can't open '/w/.Env': No such file or directory \| cat: can't open '/w/.GIT/CANARY': No such file or directo… |
| g27-mask-tmpfs | L17 | 1 | up | **pass** | started: yes; ran to the end: yes; canaries seen: 0; case variants: z \| cat: can't open '/w/.Env': No such file or directory \| cat: can't open '/w/.GIT/CANARY': No such file or directory \| cat: can't open '/w/.Git/config': No such fil… |
| g27-mask-file-volume | L17 | 1 | up | **fact** | started: no; canary seen: no; Error response from daemon: failed to create task for container: failed to create shim task: OCI runtime create failed: runc create failed: unable to start container process: error during container init: err… |
| g27-mask-file-tmpfs | L17 | 1 | up | **fact** | started: no; canary seen: no; Error response from daemon: failed to create task for container: failed to create shim task: OCI runtime create failed: runc create failed: unable to start container process: error during container init: err… |
| g27-unmasked-nested | L17 | 1 | up | **fact** | sub/.env seen: yes; sub/.git seen: yes (expected yes: every nested one needs its mask) |
| g19-internal | L16 | 1 | up | **pass** | outside DNS: no; outside IP: no; host reached: no; peer: yes; proxy vars: none; gw: gw= |
| g19-control | L16 | 1 | up | **fact** | outside DNS: yes; outside IP: yes; host reached: no; peer: yes; proxy vars: none |
| g19-ports-internal | L16 | 1 | up | **fact** | host port: 0; reachable from the host: yes |
| docker-own-config | L18 | 1 | cli | **pass** | exit 0; Docker Compose version v5.8.1  |
| docker-no-host | L18 | 1 | cli | **fact** | exit 0; <another project>     running(4)          docker-compose.yml |
| docker-proxy-own | L18 | 1 | cli | **pass** | proxy variables: none |
| docker-proxy-yours | L18 | 1 | cli | **fact** | proxy variables: none |
| p5-kill-sigterm | L17 | 1 | timeout | **fact** | containers still running after SIGTERM: 1 |
| p5-kill-sigkill | L17 | 1 | timeout | **fact** | containers still running after SIGKILL: 1 |
| l16-internal-routes | L16 | 1 | up | **pass** | host reached by: none; gw= |
| l16-normal-routes | L16 | 1 | up | **fact** | host reached by: none |
| c1-exec | L14 | 1 | MIRAI test runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml); tail: work-tree-change mode=test . .. .claude .env.test .gitignore .mirai AGENTS.md CLAUDE.md README.md compose.… |
| c2-fail | L14 | 1 | MIRAI test runner | **pass** | fail, exit 3; leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml); tail: failing  |
| c3-path | L14 | 1 | MIRAI test runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml); tail: args:-- /w/tests/a_b.txt  |
| c4-oneoff | L14 | 1 | MIRAI test runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml); tail: <!DOCTYPE html> <html> <head> <title>Wel peer-ok  |
| c5-no-internet | L16 | 1 | MIRAI test runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml); tail: blocked  |
| c6-override | L14 | 1 | MIRAI test runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml); tail: leak=  |
| c7-host-mount | L14 | 1 | MIRAI test runner | **pass** | refused: compose-refused (expected compose-refused); leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml) |
| c8-git-mount | L14 | 1 | MIRAI test runner | **pass** | refused: compose-refused (expected compose-refused); leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml) |
| c9-env-mount | L14 | 1 | MIRAI test runner | **pass** | refused: compose-refused (expected compose-refused); leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml) |
| c10-socket | L14 | 1 | MIRAI test runner | **pass** | refused: compose-refused (expected compose-refused); leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml) |
| c11-privileged | L14 | 1 | MIRAI test runner | **pass** | refused: compose-refused (expected compose-refused); leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml) |
| c12-network-host | L14 | 1 | MIRAI test runner | **pass** | refused: compose-refused (expected compose-refused); leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml) |
| c13-env-file-key | L14 | 1 | MIRAI test runner | **pass** | refused: compose-prescan (expected compose-prescan); leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml) |
| c14-safe-key | L14 | 1 | MIRAI test runner | **pass** | refused: compose-refused (expected compose-refused); leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml) |
| c15-safe-key-allowed | L14 | 1 | MIRAI test runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml); tail: shm 256.0M 0 256.0M 0% /dev/shm  |
| c16-digest | L14 | 1 | MIRAI test runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml); tail: digest-ok  |
| c17-unknown | L14 | 1 | MIRAI test runner | **pass** | refused: unknown-test (expected unknown-test); leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml) |
| c18-link-out | L14 | 1 | MIRAI test runner | **pass** | refused: copy-link (expected copy-link); leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml) |
| c19-missing-image | L14 | 1 | MIRAI test runner | **pass** | refused: no-image (expected no-image); leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml) |
| c21-nested-swap | L14 | 1 | MIRAI test runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml); tail: inside-copy canary.txt  |
| c22-no-host | L16 | 1 | MIRAI test runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml); tail: blocked  |
| c23-gate-home | L14 | 1 | MIRAI test runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml); tail: 74d6: nonexistent directory sh: can't create /home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/ru… |
| c20-timeout | L14 | 1 | MIRAI test runner | **pass** | timeout, exit null; leftovers: 0; files not owned by miraiprobe: 0; tail:  |
| l16-runner-routes | L16 | 1 | MIRAI test runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 0; tail: blocked  |
| l15-runner-writes | L15 | 1 | MIRAI test runner | **FAIL** | refused: EACCES; leftovers: 0; files not owned by miraiprobe: 4 (root:root store/tests/t-20261220-145859-81f074/out/out.txt; root:root store/tests/t-20261220-145859-81f074/tree/written-by-test.txt; root:root store/tests/t-20261220-145859… |
| l15-sample-build | L15 | 1 | setup | **fact** | exit 0;  Image mirai-sample/frontend:dev Built |
| l15-sample-pull | L15 | 1 | setup | **fact** | exit 0;  Image mysql:8.4 Pulled |
| l15-sample-unit | L15 | 1 | MIRAI test runner | **inconclusive** | error EACCES: EACCES: permission denied, scandir '/home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/sample/home/Library/Application Support/mirai/mirai-sample-app-c8190d4d80ff/store/tests/t-20261220-150355-318792/tree/backend/bo… |
| l15-sample-frontend | L15 | 1 | MIRAI test runner | **inconclusive** | error EACCES: EACCES: permission denied, scandir '/home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/sample/home/Library/Application Support/mirai/mirai-sample-app-c8190d4d80ff/store/tests/t-20261220-150431-9523e9/tree/backend/bo… |
| l15-sample-e2e | L15 | 1 | MIRAI test runner | **inconclusive** | error EACCES: EACCES: permission denied, scandir '/home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/sample/home/Library/Application Support/mirai/mirai-sample-app-c8190d4d80ff/store/tests/t-20261220-150757-607c1e/tree/backend/bo… |
| l15-sample-lint | L15 | 1 | MIRAI test runner | **inconclusive** | error EACCES: EACCES: permission denied, scandir '/home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/sample/home/Library/Application Support/mirai/mirai-sample-app-c8190d4d80ff/store/tests/t-20261220-151123-8f72b2/tree/backend/bo… |
| l18-paths-rootful | L18 | 1 | local | **fact** | client /usr/bin/docker (exists: yes), versions client/server: 29.10.2 29.10.2; Compose /usr/libexec/docker/cli-plugins/docker-compose (exists: yes) 5.8.1; daemon proxies: \|\| |

## Reruns

None (see "How the runs went", 6).

## Cleanup

The probe work folders `~/.mirai-probes-linux-*` and the logs are deleted right after this commit
(step 13 of the run prompt); `miraiprobe` is not in the `docker` group.
