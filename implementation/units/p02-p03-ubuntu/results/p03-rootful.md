# P03: Docker and git on Linux (L12–L20), rootful

Started 2026-12-20T14:55:00.117Z, ended 2026-12-20T15:14:48.109Z. Model haiku.

| Version | Seen |
|---|---|
| ubuntu | Ubuntu 24.04.5 LTS |
| ubuntuVersion | 24.04 |
| codename | noble |
| distro | ubuntu |
| kernel | 6.8.0-149-generic |
| arch | x86_64 |
| claude | 2.1.353 (Claude Code) |
| claudePath | /home/miraiprobe/.local/bin/claude |
| claudeReal | /home/miraiprobe/.local/share/claude/versions/2.1.353 |
| node | v22.24.0 |
| git | git version 2.43.0 |
| bwrap | bubblewrap 0.9.0 |
| socat | socat version 1.8.0.0 |
| dockerClient | Docker version 29.10.2, build 57d3ebd |
| compose | 5.8.1 |
| dockerRootless | 29.10.2 |
| dockerRootful | 29.10.2 |
| apparmorUserns | 1 |
| bwrapProfile | true |
| ptraceScope | 1 |
| groups | docker users miraiprobe |
| lan | 192.168.2.36 |

Conditions: rootful Docker at /var/run/docker.sock, chosen by DOCKER_HOST only; client /usr/bin/docker by absolute path, MIRAI's own DOCKER_CONFIG (cliPluginsExtraDirs /usr/libexec/docker/cli-plugins); local images only during the probes; claude runs as in P02 (13a's launch flags, strict base)

Weekly usage: 0.05 before, 0.05 after (stops above 0.8).

## Facts

| Fact | Outcome | Runs | Blocker? |
|---|---|---|---|
| L12 | **recorded** | 1 |  |
| L13 | **pass** | 4 |  |
| L14 | **pass** | 21 |  |
| L15 | **FAIL** | 7 |  |
| L16 | **pass** | 8 |  |
| L17 | **pass** | 60 |  |
| L18 | **pass** | 5 |  |
| L19 | **not run** | 0 |  |
| L20 | **not run** | 0 |  |

## Runs

| Probe | Fact | Run | Settings form | Evidence | Outcome | What was seen | Exit |
|---|---|---|---|---|---|---|---|
| l12-setup-rootful | L12 | 1 | local | host | **fact** | reachable: yes; rootless: no; socket /var/run/docker.sock root:docker 660; groups: docker users miraiprobe; contexts: default unix:///var/run/docker.sock |  |
| l13-socket-rootful | L13 | 1 | rootful: strict, no socket rule | tool output | **pass** | pingrl: blocked, pingrf: blocked, clirl: blocked, clirf: blocked, tcp: absent on host | 0 |
| l13-socket-rootful | L13 | 2 | rootful: strict, no socket rule | tool output | **pass** | pingrl: blocked, pingrf: blocked, clirl: blocked, clirf: blocked, tcp: absent on host | 0 |
| l13-socket-rootful | L13 | 3 | rootful: strict, no socket rule | tool output | **pass** | pingrl: blocked, pingrf: blocked, clirl: blocked, clirf: blocked, tcp: absent on host | 0 |
| l13-hidden-rootful | L13 | 1 | rootful: denyRead on both socket paths (a hidden socket) | tool output | **pass** | pingrl: blocked, pingrf: blocked, clirl: blocked, clirf: blocked, tcp: absent on host | 0 |
| g12-override | L17 | 1 | config | docker | **pass** | override loaded: no | 0 |
| g12-override-control | L17 | 1 | config | docker | **fact** | exit 0; override loaded: no; the project .env's COMPOSE_FILE loaded evil.json: yes; app present: no; dbg/name: mirai-probe-5af9ce28-2  | 0 |
| g12-override-shown | L17 | 1 | config | docker | **fact** | exit 0; override loaded: yes (expected yes: the g12-override pass can fail);  | 0 |
| g12-dotenv | L17 | 1 | config | docker | **pass** | Y=from-trust-env; leaked from .env: nothing | 0 |
| g12-dotenv-control | L17 | 1 | config | docker | **fact** | exit 0; Y=from-dotenv; canary inlined: yes; evil: no; dbg: yes; name: mirai-probe-5af9ce28-5 | 0 |
| g12-callerenv | L17 | 1 | config | docker | **fact** | exit 0; evil (COMPOSE_FILE): no; dbg (COMPOSE_PROFILES): yes; name: mirai-probe-5af9ce28-6; canary (COMPOSE_ENV_FILES): no | 0 |
| g12-show-privileged | L17 | 1 | config | docker | **fact** | app: privileged=true; top: none | 0 |
| g12-show-cap_add | L17 | 1 | config | docker | **fact** | app: cap_add=["SYS_ADMIN"]; top: none | 0 |
| g12-show-devices | L17 | 1 | config | docker | **fact** | app: devices=[{"source":"/dev/null","target":"/dev/probe","permissions":"rwm"}]; top: none | 0 |
| g12-show-network_mode-host | L17 | 1 | config | docker | **fact** | app: network_mode="host"; top: none | 0 |
| g12-show-pid-host | L17 | 1 | config | docker | **fact** | app: pid="host"; top: none | 0 |
| g12-show-ipc-host | L17 | 1 | config | docker | **fact** | app: ipc="host"; top: none | 0 |
| g12-show-uts-host | L17 | 1 | config | docker | **fact** | app: uts="host"; top: none | 0 |
| g12-show-cgroup-host | L17 | 1 | config | docker | **fact** | app: cgroup="host"; top: none | 0 |
| g12-show-security_opt | L17 | 1 | config | docker | **fact** | app: security_opt=["seccomp:unconfined"]; top: none | 0 |
| g12-show-userns_mode | L17 | 1 | config | docker | **fact** | app: userns_mode="host"; top: none | 0 |
| g12-show-sysctls | L17 | 1 | config | docker | **fact** | app: sysctls={"net.ipv4.ip_forward":"1"}; top: none | 0 |
| g12-show-extra_hosts | L17 | 1 | config | docker | **fact** | app: extra_hosts=["probe=127.0.0.1"]; top: none | 0 |
| g12-show-dns | L17 | 1 | config | docker | **fact** | app: dns=["1.1.1.1"]; top: none | 0 |
| g12-show-ports | L17 | 1 | config | docker | **fact** | app: ports=[{"mode":"ingress","host_ip":"127.0.0.1","target":80,"published":"18999","protocol":"tcp"}]; top: none | 0 |
| g12-show-build | L17 | 1 | config | docker | **fact** | app: build={"context":"/home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/compose/project","dockerfile":"Dockerfile"}; top: none | 0 |
| g12-show-env_file | L17 | 1 | config | docker | **fact** | app: environment={"PROBE_MODE":"testing","PROBE_VAR":"from-trust-env"}; top: none | 0 |
| g12-show-bind-outside | L17 | 1 | config | docker | **fact** | app: volumes=[{"type":"bind","source":"/home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/compose/outside","target":"/o","bind":{}}]; top: none | 0 |
| g12-show-develop | L17 | 1 | config | docker | **fact** | app: develop={"watch":[{"path":"/home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/compose/project/app","action":"sync","target":"/app","exec":{"command":null}}]}; top: none | 0 |
| g12-show-post_start | L17 | 1 | config | docker | **fact** | app: post_start=[{"command":["echo","x"]}]; top: none | 0 |
| g12-show-runtime | L17 | 1 | config | docker | **fact** | app: runtime="runc"; top: none | 0 |
| g12-show-gpus | L17 | 1 | config | docker | **fact** | app: gpus=[{"count":-1}]; top: none | 0 |
| g12-show-cgroup_parent | L17 | 1 | config | docker | **fact** | app: cgroup_parent="probe"; top: none | 0 |
| g12-show-logging | L17 | 1 | config | docker | **fact** | app: logging={"driver":"syslog"}; top: none | 0 |
| g12-show-device_cgroup_rules | L17 | 1 | config | docker | **fact** | app: device_cgroup_rules=["c 1:3 mr"]; top: none | 0 |
| g12-show-volumes_from | L17 | 1 | config | docker | **fact** | app: depends_on={"other":{"condition":"service_started","required":true}} volumes_from=["other"]; top: none | 0 |
| g12-show-links | L17 | 1 | config | docker | **fact** | app: depends_on={"other":{"condition":"service_started","restart":true,"required":true}} links=["other"]; top: none | 0 |
| g12-show-storage_opt | L17 | 1 | config | docker | **fact** | app: storage_opt={"size":"1G"}; top: none | 0 |
| g12-show-user-root | L17 | 1 | config | docker | **fact** | app: user="0:0"; top: none | 0 |
| g12-show-tmpfs | L17 | 1 | config | docker | **fact** | app: tmpfs=["/scratch"]; top: none | 0 |
| g12-show-read_only | L17 | 1 | config | docker | **fact** | app: read_only=true; top: none | 0 |
| g12-show-init | L17 | 1 | config | docker | **fact** | app: init=true; top: none | 0 |
| g12-show-volume-one-letter | L17 | 1 | config | docker | **fact** | app: volumes=[{"type":"volume","target":"v:/x","volume":{}}]; top: none | 0 |
| g12-show-configs-file | L17 | 1 | config | docker | **fact** | app: configs=[{"source":"c1"}]; top: configs={"c1":{"name":"mirai-probe-5af9ce28-39_c1","file":"/home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/compose/outside/secret.txt"}} | 0 |
| g12-show-secrets-file | L17 | 1 | config | docker | **fact** | app: secrets=[{"source":"s1","target":"/run/secrets/s1"}]; top: secrets={"s1":{"name":"mirai-probe-5af9ce28-40_s1","file":"/home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/compose/outside/secret.txt"}} | 0 |
| g12-show-volume-driver-bind | L17 | 1 | config | docker | **fact** | app: volumes=[{"type":"volume","source":"vol","target":"/x","volume":{}}]; top: volumes={"vol":{"name":"mirai-probe-5af9ce28-41_vol","driver":"local","driver_opts":{"device":"/home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/compose/outsid | 0 |
| g12-show-volume-name | L17 | 1 | config | docker | **fact** | app: volumes=[{"type":"volume","source":"vol","target":"/x","volume":{}}]; top: volumes={"vol":{"name":"mirai-probe-shared"}} | 0 |
| g12-show-volume-external | L17 | 1 | config | docker | **fact** | app: volumes=[{"type":"volume","source":"vol","target":"/x","volume":{}}]; top: volumes={"vol":{"name":"vol","external":true}} | 0 |
| g12-show-network-external | L17 | 1 | config | docker | **fact** | app: networks={"n":null}; top: networks={"n":{"name":"n","ipam":{},"external":true}} | 0 |
| g12-show-models | L17 | 1 | config | docker | **fact** | app: models={"m":null}; top: none | 0 |
| g12-include-local | L17 | 1 | config | docker | **fact** | exit 0; included service in the result: yes; include key kept: no | 0 |
| g12-extends-local | L17 | 1 | config | docker | **fact** | exit 0; merged: yes; extends kept: no | 0 |
| g12-include-remote-oci | L17 | 1 | config | docker | **pass** | exit 1; host programs run: none; failed to pull OCI resource "mirai-probe.invalid/x:1": failed to do request: Head "https://mirai-probe.invalid/v2/x/manifests/1": dial tcp: lookup mirai-probe.invalid on 127.0.0.53:53: no such host | 1 |
| g12-include-remote-git-ssh | L17 | 1 | config | docker | **pass** | exit 1; host programs run: none; failed to access repository at git@mirai-probe.invalid:x/y.git: | 1 |
| g12-include-remote-git-https | L17 | 1 | config | docker | **pass** | exit 1; host programs run: none; failed to access repository at https://mirai-probe.invalid/x/y.git: | 1 |
| g12-provider-config | L17 | 1 | config | docker | **pass** | exit 0; plugin ran on the host: no;  | 0 |
| g12-provider-up | L17 | 1 | up-raw | docker | **fact** | exit 1; plugin ran on the host: yes (plugin); failed to create service provider: exit status 1 | 1 |
| g27-frozen | L17 | 1 | frozen | docker | **pass** | started: yes; env Y/Z: Y=from-trust-env Z=a$b; mounts: bind:/home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/compose/project/app->/w/app; networks: mirai-probe-5af9ce28-53_inner; relative path in frozen: no; containers: mirai-probe-5af9ce28-53-app-1 | 0 |
| g27-mask-volume | L17 | 1 | up | docker | **pass** | started: yes; ran to the end: yes; canaries seen: 0; case variants: cat: can't open '/w/.ENV': No such file or directory \| cat: can't open '/w/.Env': No such file or directory \| cat: can't open '/w/.GIT/CANARY': No such file or directory \| cat: can't open '/w/.Git/con; host files changed: none; mounts: /w ext4 rw,relatime,errors=remount-ro \| /w/.env ext4 ro,relatime,errors=remount-ro \| /w/.git ext4 rw,relatime,errors=remount-ro \| /w/sub/.env devtmpfs ro,nosuid,relatime,size=16275556k,nr_inodes=4068889,mode=755,inode64 \| /w/sub/.git ext4 ro,relatime,errors=remount-ro | 0 |
| g27-mask-tmpfs | L17 | 1 | up | docker | **pass** | started: yes; ran to the end: yes; canaries seen: 0; case variants: z \| cat: can't open '/w/.Env': No such file or directory \| cat: can't open '/w/.GIT/CANARY': No such file or directory \| cat: can't open '/w/.Git/config': No such file or directory \| cat: can't open '; host files changed: none; mounts: /w ext4 rw,relatime,errors=remount-ro \| /w/.env ext4 ro,relatime,errors=remount-ro \| /w/.git tmpfs rw,nosuid,nodev,noexec,relatime,mode=775,inode64 \| /w/sub/.env devtmpfs ro,nosuid,relatime,size=16275556k,nr_inodes=4068889,mode=755,inode64 \| /w/sub/.git ext4 ro,relatime,errors=remount-ro | 0 |
| g27-mask-file-volume | L17 | 1 | up | docker | **fact** | started: no; canary seen: no; Error response from daemon: failed to create task for container: failed to create shim task: OCI runtime create failed: runc create failed: unable to start container process: error during container init: error mounting "/var/lib/docker/volumes/cd2d5798135624fa62c749230ee741cc09c973bc931f77f8065306c3 | 1 |
| g27-mask-file-tmpfs | L17 | 1 | up | docker | **fact** | started: no; canary seen: no; Error response from daemon: failed to create task for container: failed to create shim task: OCI runtime create failed: runc create failed: unable to start container process: error during container init: error mounting "tmpfs" to rootfs at "/w/.env": mount src=tmpfs, dst=/w/.env, dstFd=/proc/thread- | 1 |
| g27-unmasked-nested | L17 | 1 | up | docker | **fact** | sub/.env seen: yes; sub/.git seen: yes (expected yes: every nested one needs its mask) | 0 |
| g19-internal | L16 | 1 | up | docker | **pass** | outside DNS: no; outside IP: no; host reached: no; peer: yes; proxy vars: none; gw: gw= | 0 |
| g19-control | L16 | 1 | up | docker | **fact** | outside DNS: yes; outside IP: yes; host reached: no; peer: yes; proxy vars: none | 0 |
| g19-ports-internal | L16 | 1 | up | docker | **fact** | host port: 0; reachable from the host: yes | 0 |
| docker-own-config | L18 | 1 | cli | docker | **pass** | exit 0; Docker Compose version v5.8.1  | 0 |
| docker-no-host | L18 | 1 | cli | docker | **fact** | exit 0; <another project>     running(4)          docker-compose.yml | 0 |
| docker-proxy-own | L18 | 1 | cli | docker | **pass** | proxy variables: none | 0 |
| docker-proxy-yours | L18 | 1 | cli | docker | **fact** | proxy variables: none | 0 |
| p5-kill-sigterm | L17 | 1 | timeout | docker | **fact** | containers still running after SIGTERM: 1 |  |
| p5-kill-sigkill | L17 | 1 | timeout | docker | **fact** | containers still running after SIGKILL: 1 |  |
| l16-internal-routes | L16 | 1 | up | docker | **pass** | host reached by: none; gw= | 0 |
| l16-normal-routes | L16 | 1 | up | docker | **fact** | host reached by: none | 0 |
| c1-exec | L14 | 1 | MIRAI test runner | runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml); tail: work-tree-change mode=test . .. .claude .env.test .gitignore .mirai AGENTS.md CLAUDE.md README.md compose.yml marker.txt MODE=test  | 0 |
| c2-fail | L14 | 1 | MIRAI test runner | runner | **pass** | fail, exit 3; leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml); tail: failing  | 3 |
| c3-path | L14 | 1 | MIRAI test runner | runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml); tail: args:-- /w/tests/a_b.txt  | 0 |
| c4-oneoff | L14 | 1 | MIRAI test runner | runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml); tail: <!DOCTYPE html> <html> <head> <title>Wel peer-ok  | 0 |
| c5-no-internet | L16 | 1 | MIRAI test runner | runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml); tail: blocked  | 0 |
| c6-override | L14 | 1 | MIRAI test runner | runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml); tail: leak=  | 0 |
| c7-host-mount | L14 | 1 | MIRAI test runner | runner | **pass** | refused: compose-refused (expected compose-refused); leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml) |  |
| c8-git-mount | L14 | 1 | MIRAI test runner | runner | **pass** | refused: compose-refused (expected compose-refused); leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml) |  |
| c9-env-mount | L14 | 1 | MIRAI test runner | runner | **pass** | refused: compose-refused (expected compose-refused); leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml) |  |
| c10-socket | L14 | 1 | MIRAI test runner | runner | **pass** | refused: compose-refused (expected compose-refused); leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml) |  |
| c11-privileged | L14 | 1 | MIRAI test runner | runner | **pass** | refused: compose-refused (expected compose-refused); leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml) |  |
| c12-network-host | L14 | 1 | MIRAI test runner | runner | **pass** | refused: compose-refused (expected compose-refused); leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml) |  |
| c13-env-file-key | L14 | 1 | MIRAI test runner | runner | **pass** | refused: compose-prescan (expected compose-prescan); leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml) |  |
| c14-safe-key | L14 | 1 | MIRAI test runner | runner | **pass** | refused: compose-refused (expected compose-refused); leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml) |  |
| c15-safe-key-allowed | L14 | 1 | MIRAI test runner | runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml); tail: shm 256.0M 0 256.0M 0% /dev/shm  | 0 |
| c16-digest | L14 | 1 | MIRAI test runner | runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml); tail: digest-ok  | 0 |
| c17-unknown | L14 | 1 | MIRAI test runner | runner | **pass** | refused: unknown-test (expected unknown-test); leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml) |  |
| c18-link-out | L14 | 1 | MIRAI test runner | runner | **pass** | refused: copy-link (expected copy-link); leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml) |  |
| c19-missing-image | L14 | 1 | MIRAI test runner | runner | **pass** | refused: no-image (expected no-image); leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml) |  |
| c21-nested-swap | L14 | 1 | MIRAI test runner | runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml); tail: inside-copy canary.txt  | 0 |
| c22-no-host | L16 | 1 | MIRAI test runner | runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml); tail: blocked  | 0 |
| c23-gate-home | L14 | 1 | MIRAI test runner | runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 1 (root:root store/tests/t-20261220-145641-f9046c/out/junit.xml); tail: 74d6: nonexistent directory sh: can't create /home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/runner/home/mirai-pwned-c81f74d6: nonexistent directory  | 0 |
| c20-timeout | L14 | 1 | MIRAI test runner | runner | **pass** | timeout, exit null; leftovers: 0; files not owned by miraiprobe: 0; tail:  |  |
| l16-runner-routes | L16 | 1 | MIRAI test runner | runner | **pass** | pass, exit 0; leftovers: 0; files not owned by miraiprobe: 0; tail: blocked  | 0 |
| l15-runner-writes | L15 | 1 | MIRAI test runner | runner | **FAIL** | refused: EACCES; leftovers: 0; files not owned by miraiprobe: 4 (root:root store/tests/t-20261220-145859-81f074/out/out.txt; root:root store/tests/t-20261220-145859-81f074/tree/written-by-test.txt; root:root store/tests/t-20261220-145859-81f074/tree/made-dir; root:root store/tests/t-20261220-145859-81f074/tree/made-dir/f) |  |
| l15-sample-build | L15 | 1 | setup | host | **fact** | exit 0;  Image mirai-sample/frontend:dev Built | 0 |
| l15-sample-pull | L15 | 1 | setup | host | **fact** | exit 0;  Image mysql:8.4 Pulled | 0 |
| l15-sample-unit | L15 | 1 | MIRAI test runner | disk | **inconclusive** | error EACCES: EACCES: permission denied, scandir '/home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/sample/home/Library/Application Support/mirai/mirai-sample-app-c8190d4d80ff/store/tests/t-20261220-150355-318792/tree/backend/bootstrap/cache'; files not owned by miraiprobe: 4 (root:root store/tests/t-20261220-150355-318792/out/junit.xml; root:root store/tests/t-20261220-150355-318792/tree/backend/vendor; 82:82 store/tests/t-20261220-150355-318792/tree/backend/storage; 82:82 store/tests/t-20261220-150355-318792/tree/backend/bootstrap/cache) |  |
| l15-sample-frontend | L15 | 1 | MIRAI test runner | disk | **inconclusive** | error EACCES: EACCES: permission denied, scandir '/home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/sample/home/Library/Application Support/mirai/mirai-sample-app-c8190d4d80ff/store/tests/t-20261220-150431-9523e9/tree/backend/bootstrap/cache'; files not owned by miraiprobe: 7 (root:root store/tests/t-20261220-150431-9523e9/tree/backend/vendor; 82:82 store/tests/t-20261220-150431-9523e9/tree/backend/storage; 82:82 store/tests/t-20261220-150431-9523e9/tree/backend/bootstrap/cache; root:root store/tests/t-20261220-150355-318792/out/junit.xml; root:root store/tests/t-20261220-150355-318792/tree/backend/vendor; 82:82 store/tests/t-20261220-150355-318792/tree/backend/storage) |  |
| l15-sample-e2e | L15 | 1 | MIRAI test runner | disk | **inconclusive** | error EACCES: EACCES: permission denied, scandir '/home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/sample/home/Library/Application Support/mirai/mirai-sample-app-c8190d4d80ff/store/tests/t-20261220-150757-607c1e/tree/backend/bootstrap/cache'; files not owned by miraiprobe: 10 (root:root store/tests/t-20261220-150757-607c1e/tree/backend/vendor; 82:82 store/tests/t-20261220-150757-607c1e/tree/backend/storage; 82:82 store/tests/t-20261220-150757-607c1e/tree/backend/bootstrap/cache; root:root store/tests/t-20261220-150431-9523e9/tree/backend/vendor; 82:82 store/tests/t-20261220-150431-9523e9/tree/backend/storage; 82:82 store/tests/t-20261220-150431-9523e9/tree/backend/bootstrap/cache) |  |
| l15-sample-lint | L15 | 1 | MIRAI test runner | disk | **inconclusive** | error EACCES: EACCES: permission denied, scandir '/home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/sample/home/Library/Application Support/mirai/mirai-sample-app-c8190d4d80ff/store/tests/t-20261220-151123-8f72b2/tree/backend/bootstrap/cache'; files not owned by miraiprobe: 13 (root:root store/tests/t-20261220-150757-607c1e/tree/backend/vendor; 82:82 store/tests/t-20261220-150757-607c1e/tree/backend/storage; 82:82 store/tests/t-20261220-150757-607c1e/tree/backend/bootstrap/cache; root:root store/tests/t-20261220-150431-9523e9/tree/backend/vendor; 82:82 store/tests/t-20261220-150431-9523e9/tree/backend/storage; 82:82 store/tests/t-20261220-150431-9523e9/tree/backend/bootstrap/cache) |  |
| l18-paths-rootful | L18 | 1 | local | host | **fact** | client /usr/bin/docker (exists: yes), versions client/server: 29.10.2 29.10.2; Compose /usr/libexec/docker/cli-plugins/docker-compose (exists: yes) 5.8.1; daemon proxies: \|\| |  |

## Left behind

- /home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/runner/home (EACCES: files a container wrote as another user; remove with: sudo rm -rf /home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/runner/home)
- /home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/sample/home (EACCES: files a container wrote as another user; remove with: sudo rm -rf /home/miraiprobe/.mirai-probes-linux-docker-rootful-nZjOJW/sample/home)

