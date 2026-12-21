import { systemOf } from '../os/index.js';

// mirai doctor --platform (units P02/P03; design/11 §2, the spec's §6): is this Linux machine the
// one the Linux research proved? Each check is ok, yellow or red, with one fix line. Pure: every
// command and file it needs comes in through `ask` (the CLI passes the real ones), so the tests
// run anywhere and this file spawns nothing. Which system this is comes from src/os/ only.
//
// Jet's answers (2026-12-12): Q-1 A, rootless Docker is required; Q-3 A, only the bwrap AppArmor
// profile, never the global switch; Q-4 A, Docker Desktop for Linux is not tested yet. WSL is
// P06's (design/11).

// What the research ran on: research/11-linux.md's "Tested versions" (the Ubuntu server run,
// 2026-12-20; Claude Code 2.1.353, bubblewrap 0.9.0). Ubuntu by VERSION_ID, the kernel by its full
// `uname -r`. Anything else reads yellow ("not tested"), or red below the lowest tested Docker or
// Compose; an empty list would mean nothing is proven yet.
export const TESTED = Object.freeze({
  ubuntu: Object.freeze(['24.04']),
  kernel: Object.freeze(['6.8.0-149-generic']),
  git: Object.freeze(['2.43.0']),
  docker: Object.freeze(['29.10.2']),
  compose: Object.freeze(['5.8.1']),
});

export const PATHS = Object.freeze({
  bwrap: '/usr/bin/bwrap',
  socat: '/usr/bin/socat',
  git: '/usr/bin/git',
  docker: '/usr/bin/docker',
  compose: '/usr/libexec/docker/cli-plugins/docker-compose',
  rootful: '/var/run/docker.sock',
  userns: '/proc/sys/kernel/apparmor_restrict_unprivileged_userns',
  bwrapProfile: '/etc/apparmor.d/bwrap',
});

export const MACOS_LINE = 'macOS: the platform checks are part of mirai doctor';

// mirai doctor's first line (unit P01+P04, P-5): which system this is, and whether MIRAI supports
// it ("System: Ubuntu 24.04 (Linux 6.8.0-149), supported").
export function systemItem(system = systemOf()) {
  return system.supported
    ? { id: 'system', title: 'System', state: 'ok', detail: `${system.label}, supported` }
    : { id: 'system', title: 'System', state: 'red', detail: `${system.label}, not supported yet${system.why ? ` (${system.why})` : ''}`, hint: system.wsl ? 'WSL2 is P06 (design/11); until then, use Ubuntu' : 'use macOS or Ubuntu 24.04 LTS' };
}
export const WSL_LINE = 'WSL: not proven yet (P06)';

const ROOTLESS_SETUP = 'dockerd-rootless-setuptool.sh install && systemctl --user enable --now docker (as you; needs docker-ce-rootless-extras and uidmap: sudo apt-get install docker-ce-rootless-extras uidmap)';
const BWRAP_PROFILE = 'add the bwrap AppArmor profile (/etc/apparmor.d/bwrap with "userns," for /usr/bin/bwrap), then sudo systemctl reload apparmor: the spec\'s checklist step 7; never the global sysctl';

// "bubblewrap 0.9.0", "git version 2.43.0", "Docker version 27.3.1, build ce12230", "v2.29.7":
// the first dotted number, as [major, minor, patch].
export function versionOf(text) {
  const m = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(text ?? ''));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)] : null;
}
const fmt = (v) => (v ? v.join('.') : '?');
export function compareVersions(a, b) {
  for (let i = 0; i < 3; i += 1) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0) ? -1 : 1;
  return 0;
}
const parsed = (list) => list.map((t) => versionOf(t)).filter(Boolean);

const item = (id, state, detail, hint = null) => ({ id, title: id, state, detail, ...(hint ? { hint } : {}) });
const ran = (r) => r && r.status === 0;
const firstLine = (r) => `${r?.stdout ?? ''}${r?.stderr ?? ''}`.trim().split('\n')[0]?.slice(0, 160) ?? '';

// A version against a tested list: ok when listed, red below the lowest, yellow otherwise.
function againstTested(id, version, tested, { hint, belowHint = hint, what }) {
  const list = parsed(tested);
  if (!list.length) return item(id, 'yellow', `${what} ${fmt(version)}: not tested yet (no Linux research result recorded)`, hint);
  if (list.some((t) => compareVersions(t, version) === 0)) return item(id, 'ok', `${what} ${fmt(version)} (tested)`);
  const lowest = list.reduce((lo, t) => (compareVersions(t, lo) < 0 ? t : lo));
  if (compareVersions(version, lowest) < 0) return item(id, 'red', `${what} ${fmt(version)} is older than every tested version (${list.map(fmt).join(', ')})`, belowHint);
  return item(id, 'yellow', `${what} ${fmt(version)} isn't a tested version (${list.map(fmt).join(', ')})`, hint);
}

// The system's own facts: WSL, Docker Desktop for Linux, the Ubuntu release and kernel.
export function readSystem(ask) {
  const procVersion = ask.read('/proc/version') ?? '';
  const osRelease = ask.read('/etc/os-release') ?? '';
  const field = (k) => (new RegExp(`^${k}="?([^"\\n]*)"?$`, 'm').exec(osRelease) ?? [])[1] ?? null;
  const kernel = (ask.run('uname', ['-r'])?.stdout ?? '').trim() || null;
  return {
    wsl: /microsoft|wsl/i.test(procVersion),
    distro: field('ID'),
    release: field('VERSION_ID'),
    pretty: field('PRETTY_NAME'),
    kernel,
    arch: (ask.run('uname', ['-m'])?.stdout ?? '').trim() || null,
  };
}

function osCheck(sys) {
  const name = sys.pretty ?? `${sys.distro ?? 'unknown'} ${sys.release ?? ''}`.trim();
  if (sys.distro !== 'ubuntu') return item('os', 'red', `${name}: only Ubuntu is being proven (design/11)`, 'use Ubuntu 24.04 LTS');
  const ubuntu = TESTED.ubuntu.includes(sys.release);
  const kernel = TESTED.kernel.includes(sys.kernel);
  if (ubuntu && kernel) return item('os', 'ok', `${name}, kernel ${sys.kernel} (tested)`);
  return item('os', 'yellow', `${name}, kernel ${sys.kernel ?? '?'}: ${!TESTED.ubuntu.length ? 'not tested yet' : `${ubuntu ? '' : 'release'}${!ubuntu && !kernel ? ' and ' : ''}${kernel ? '' : 'kernel'} not tested`}; recorded as untested, never assumed equal`, 'run P02/P03\'s probes on this machine (test/probes/linux/)');
}

function bwrapCheck(ask) {
  if (!ask.exists(PATHS.bwrap)) return item('bwrap', 'red', `${PATHS.bwrap} is missing`, 'sudo apt-get install bubblewrap');
  const v = versionOf(ask.run(PATHS.bwrap, ['--version'])?.stdout);
  if (!v) return item('bwrap', 'red', `${PATHS.bwrap} gave no version`, 'sudo apt-get install --reinstall bubblewrap');
  if (compareVersions(v, [0, 4, 0]) < 0) return item('bwrap', 'red', `bubblewrap ${fmt(v)}: 0.4.0 or later is needed`, 'sudo apt-get install bubblewrap');
  if (compareVersions(v, [0, 5, 0]) < 0) return item('bwrap', 'yellow', `bubblewrap ${fmt(v)}: 0.5.0 or later for every sandbox feature`, 'sudo apt-get install bubblewrap');
  return item('bwrap', 'ok', `bubblewrap ${fmt(v)}`);
}

function socatCheck(ask) {
  if (!ask.exists(PATHS.socat)) return item('socat', 'red', `${PATHS.socat} is missing`, 'sudo apt-get install socat');
  const v = versionOf((/socat version (\S+)/.exec(ask.run(PATHS.socat, ['-V'])?.stdout ?? '') ?? [])[1]);
  return item('socat', 'ok', `socat ${fmt(v)}`);
}

// User namespaces for bwrap: the AppArmor restriction, the bwrap profile, and bwrap itself. The
// global switch (=0) is refused even when bwrap works (Q-3 A).
function usernsCheck(ask) {
  const restrict = ask.read(PATHS.userns)?.trim() ?? null;
  const profile = ask.exists(PATHS.bwrapProfile);
  if (restrict === '0') return item('userns', 'red', 'the global switch is off (kernel.apparmor_restrict_unprivileged_userns = 0): every program may make user namespaces', `turn it back on (sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=1, and remove the line that set it under /etc/sysctl.d), then ${BWRAP_PROFILE}`);
  if (!ask.exists(PATHS.bwrap)) return item('userns', 'red', 'bwrap is missing, so user namespaces can\'t be checked', 'sudo apt-get install bubblewrap');
  const r = ask.run(PATHS.bwrap, ['--ro-bind', '/', '/', '--unshare-user', '--unshare-pid', 'true']);
  const where = restrict === null ? 'no AppArmor restriction in this kernel' : `restriction on${profile ? ', bwrap profile present' : ', no bwrap profile'}`;
  if (!ran(r)) return item('userns', 'red', `bwrap can't make a user namespace (${where}): ${firstLine(r) || `exit ${r?.status ?? '?'}`}`, BWRAP_PROFILE);
  return item('userns', 'ok', `bwrap makes user namespaces (${where})`);
}

// Claude Code's Linux sandbox filters Unix sockets with seccomp, on x86_64 and arm64 only; without
// it they're open (the docs, §7). The live proof is claude-sandbox (--live, L0's evidence).
function seccompCheck(ask, sys) {
  const status = ask.read('/proc/self/status') ?? '';
  const kernel = /^Seccomp:/m.test(status);
  const arch = ['x86_64', 'aarch64'].includes(sys.arch);
  if (!kernel) return item('seccomp', 'red', 'this kernel has no seccomp (no Seccomp: line in /proc/self/status), so sandboxed commands could open Unix sockets', 'a blocker: use a kernel built with CONFIG_SECCOMP_FILTER (Ubuntu\'s generic kernels are)');
  if (!arch) return item('seccomp', 'red', `${sys.arch ?? 'this processor'}: Claude Code's socket filter exists for x86_64 and aarch64 only`, 'a blocker: no fix on this processor; use an x86_64 or arm64 machine');
  return item('seccomp', 'ok', `${sys.arch}, kernel seccomp filters available (the live proof: --live)`);
}

// L0's evidence from one short sandboxed run (--live only: it costs a Haiku run).
function liveCheck(live) {
  if (!live) return null;
  if (live.error) return item('claude-sandbox', 'red', `the sandboxed run didn't give L0's evidence: ${live.error}`, live.hint ?? 'see the error; mirai token set gives the run its login');
  const ok = live.seccomp === '2' && Boolean(live.runtime);
  return item('claude-sandbox', ok ? 'ok' : 'red', `Seccomp: ${live.seccomp ?? '?'}; SANDBOX_RUNTIME ${live.runtime ? 'set' : 'not set'}`, ok ? null : 'the sandbox isn\'t on in Bash: check bwrap, socat and userns above, then restart Claude Code');
}

// Which Docker this user reaches (L12's reading), against Q-1 A: rootless only.
export function readDocker(ask) {
  const runtime = ask.env.XDG_RUNTIME_DIR || (ask.uid !== null && ask.uid !== undefined ? `/run/user/${ask.uid}` : null);
  const rootless = runtime ? `${runtime}/docker.sock` : null;
  const groups = (ask.run('id', ['-nG'])?.stdout ?? '').trim().split(/\s+/).filter(Boolean);
  const desktop = Boolean(ask.env.HOME) && ask.exists(`${ask.env.HOME}/.docker/desktop/docker.sock`);
  let options = null;
  if (rootless && ask.exists(rootless) && ask.exists(PATHS.docker)) {
    const r = ask.run(PATHS.docker, ['info', '--format', '{{json .SecurityOptions}}'], { env: { PATH: '/usr/bin:/bin', HOME: ask.env.HOME ?? '/nonexistent', DOCKER_HOST: `unix://${rootless}` } });
    try {
      options = ran(r) ? JSON.parse(r.stdout.trim()) : null;
    } catch {
      options = null;
    }
  }
  return { rootless, rootlessUp: Array.isArray(options), rootlessMode: Array.isArray(options) && options.some((o) => /name=rootless/.test(o)), inDockerGroup: groups.includes('docker'), rootful: ask.exists(PATHS.rootful), desktop };
}

function dockerSetupCheck(d, user) {
  if (d.desktop) return item('docker-setup', 'red', 'Docker Desktop for Linux: not tested yet (Q-4)', `use Docker Engine, rootless: ${ROOTLESS_SETUP}`);
  if (d.inDockerGroup) return item('docker-setup', 'red', 'you are in the docker group: rootful Docker is root on this machine, and MIRAI requires rootless (Q-1)', `leave the group (sudo gpasswd -d ${user ?? '<you>'} docker, then log in again) and use rootless: ${ROOTLESS_SETUP}`);
  if (!d.rootless) return item('docker-setup', 'red', 'no XDG_RUNTIME_DIR, so no rootless Docker socket to look for', 'log in with a session (ssh, or sudo machinectl shell <you>@), not su');
  if (!d.rootlessUp) return item('docker-setup', 'red', `rootless Docker doesn't answer at ${d.rootless}`, ROOTLESS_SETUP);
  if (!d.rootlessMode) return item('docker-setup', 'red', `${d.rootless} answers, but its daemon isn't rootless`, ROOTLESS_SETUP);
  return item('docker-setup', 'ok', `rootless Docker at ${d.rootless}${d.rootful ? ' (a rootful daemon is installed too; you aren\'t in its group)' : ''}`);
}

function dockerClientCheck(ask) {
  const missing = [PATHS.docker, PATHS.compose].filter((p) => !ask.exists(p));
  const fix = 'sudo apt-get install docker-ce-cli docker-compose-plugin';
  if (missing.length) return item('docker-client', 'red', `${missing.join(' and ')} missing`, fix);
  const client = versionOf(ask.run(PATHS.docker, ['--version'])?.stdout);
  const compose = versionOf(ask.run(PATHS.compose, ['version', '--short'])?.stdout);
  if (!client || !compose) return item('docker-client', 'red', `no version from ${client ? 'the Compose plugin' : 'the docker client'}`, fix);
  const a = againstTested('docker-client', client, TESTED.docker, { what: 'docker', hint: fix });
  const b = againstTested('docker-client', compose, TESTED.compose, { what: 'compose', hint: fix });
  const rank = { ok: 0, yellow: 1, red: 2 };
  const worst = rank[a.state] >= rank[b.state] ? a : b;
  return item('docker-client', worst.state, `${a.detail}; ${b.detail}`, worst.hint);
}

function gitCheck(ask) {
  if (!ask.exists(PATHS.git)) return item('git', 'red', `${PATHS.git} is missing`, 'sudo apt-get install git');
  const v = versionOf(ask.run(PATHS.git, ['--version'])?.stdout);
  if (!v) return item('git', 'red', `${PATHS.git} gave no version`, 'sudo apt-get install --reinstall git');
  const hint = 'run P03\'s git probes on this version (node test/probes/linux/docker-probes.js --only l19,l20; P13 automates it later)';
  const r = againstTested('git', v, TESTED.git, { what: 'git', hint });
  // Never red for git: a newer or older version needs the probes, not a fix (the spec's §6).
  return r.state === 'red' ? { ...r, state: 'yellow' } : r;
}

// The checks. `ask`: { run(cmd, args, { env }) -> { status, stdout, stderr } | null, exists(path),
// read(path) -> text | null, env, uid }. `live`: the claude-sandbox run's reading, or null.
// Returns { system: 'macos' | 'wsl' | 'linux' | <platform>, line?, items }.
// Unit P01+P04: macOS is told by the system's name (Linux is supported now too).
export function platformChecks(ask, { system = systemOf(), live = null } = {}) {
  if (system.name === 'macos') return { system: 'macos', line: MACOS_LINE, items: [] };
  if (system.platform !== 'linux') return { system: system.platform, line: `${system.platform}: no platform checks yet (Ubuntu first, then WSL in P06; design/11)`, items: [] };
  const sys = readSystem(ask);
  if (sys.wsl) return { system: 'wsl', line: WSL_LINE, items: [item('wsl', 'red', WSL_LINE, 'WSL2 is P06 (design/11); until then, use Ubuntu')] };
  const items = [osCheck(sys), bwrapCheck(ask), socatCheck(ask), usernsCheck(ask), seccompCheck(ask, sys)];
  const l = liveCheck(live);
  if (l) items.push(l);
  items.push(dockerSetupCheck(readDocker(ask), ask.env.USER), dockerClientCheck(ask), gitCheck(ask));
  return { system: 'linux', facts: { ...sys }, items };
}
