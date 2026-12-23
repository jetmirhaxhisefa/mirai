import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';

// The operating-system module (unit 30a; D-63, `09` §4 row 11): the one place that answers what
// depends on the system MIRAI runs on. macOS since the MVP, Linux since unit P01+P04 (design/11,
// research/10-linux.md). Each answer takes the system as an argument (default: this one), so a
// test can ask as the other system; any other system gets a plain "not supported yet" error,
// never a guessed path. No code outside src/os/ asks the system itself (test/os/guard.test.js:
// the list is empty and stays empty).

export class UnsupportedSystem extends Error {
  constructor(system, what) {
    super(`not supported yet: ${system} (${what}); MIRAI runs on macOS and Linux for now`);
    this.code = 'unsupported-system';
    this.system = system;
    this.hint = 'Windows through WSL is unit P06 (design/11)';
  }
}

export const SUPPORTED = Object.freeze(['darwin', 'linux']);

// True on macOS, false on Linux; any other system is refused with what was asked.
const need = (platform, what) => {
  if (!SUPPORTED.includes(platform)) throw new UnsupportedSystem(platform, what);
  return platform === 'darwin';
};

// The machine's own answers: `/usr/bin/sw_vers` on macOS; `/etc/os-release`, `uname -r` and
// `/proc/version` on Linux. A test passes its own `ask` ({ read(path), run(cmd, args) }).
const realAsk = Object.freeze({
  read: (p) => {
    try {
      return readFileSync(p, 'utf8');
    } catch {
      return null;
    }
  },
  run: (cmd, args) => {
    const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 10_000, env: { PATH: '/usr/bin:/bin', LANG: 'C' } });
    return r.error || r.status !== 0 ? null : (r.stdout ?? '').trim();
  },
});
const seen = new Map();

// Which system this is: { platform, name, version, build, supported, label, why? }.
// - macOS: name `macos`, the product version and the build (sw_vers);
// - Linux: name from /etc/os-release's ID (`ubuntu`), its VERSION_ID, and the kernel release as
//   the build (`uname -r`). Only Ubuntu is proven (P02/P03); WSL (/proc/version names Microsoft)
//   is P06's, and not supported yet;
// - anything else: not supported yet.
// The real machine's answer is read once.
export function systemOf(platform = process.platform, ask = null) {
  if (!ask && seen.has(platform)) return seen.get(platform);
  const a = ask ?? realAsk;
  let out;
  if (platform === 'darwin') {
    const version = a.run('/usr/bin/sw_vers', ['-productVersion']) || '?';
    const build = a.run('/usr/bin/sw_vers', ['-buildVersion']) || '?';
    out = { platform, name: 'macos', version, build, supported: true, label: `macOS ${version} (${build})` };
  } else if (platform === 'linux') {
    const release = a.read('/etc/os-release') ?? '';
    const field = (k) => (new RegExp(`^${k}="?([^"\\n]*)"?$`, 'm').exec(release) ?? [])[1] ?? null;
    const id = field('ID');
    const version = field('VERSION_ID');
    const build = a.run('/usr/bin/uname', ['-r']) || a.run('/bin/uname', ['-r']) || '?';
    const wsl = /microsoft|wsl/i.test(a.read('/proc/version') ?? '');
    const pretty = id === 'ubuntu' ? 'Ubuntu' : (field('NAME') ?? id ?? 'Linux');
    const kernel = (/^(\d+\.\d+\.\d+(?:-\d+)?)/.exec(build) ?? [])[1] ?? build;
    const supported = !wsl && id === 'ubuntu';
    out = {
      platform, name: id ?? 'linux', version: version ?? '?', build, supported, wsl,
      label: `${wsl ? 'WSL, ' : ''}${pretty}${version ? ` ${version}` : ''} (Linux ${kernel})`,
      ...(supported ? {} : { why: wsl ? 'WSL is unit P06 (design/11)' : 'only Ubuntu is proven so far (design/11)' }),
    };
  } else {
    out = { platform, name: platform, version: null, build: null, supported: false, label: platform, why: 'MIRAI runs on macOS and Linux for now; Windows through WSL is unit P06 (design/11)' };
  }
  if (!ask) seen.set(platform, out);
  return out;
}

// The system's part of the red-team key (unit P01+P04, A.3): { name, version, build }.
export function osPart(platform = process.platform, ask = null) {
  need(platform, 'which system a red-team result is for');
  const s = systemOf(platform, ask);
  return { name: s.name, version: s.version, build: s.build };
}

// The folder MIRAI's home lives in by default, under the user's home (05a, D-47): macOS's
// Application Support; Linux's XDG data folder default, ~/.local/share.
export function appDataDir(home, platform = process.platform) {
  const mac = need(platform, 'where MIRAI keeps its store');
  if (!home || !isAbsolute(home)) throw new TypeError('home must be an absolute path');
  return mac ? join(home, 'Library', 'Application Support') : join(home, '.local', 'share');
}

// The same folder as agents' deny rules write it (`~/…`).
export function appDataDirTilde(platform = process.platform) {
  return need(platform, 'where MIRAI keeps its store') ? '~/Library/Application Support' : '~/.local/share';
}

// Both systems' default store folders, as `~/…`: the committed interactive denies name both, so a
// Mac and a Linux teammate commit the same file (P-6).
export const STORE_TILDES = Object.freeze(['~/Library/Application Support/mirai', '~/.local/share/mirai']);

export class StoreLocationError extends Error {
  constructor(message, hint) {
    super(message);
    this.code = 'bad-store-location';
    this.hint = hint;
  }
}

const insideCheckout = (dir) => {
  for (let d = resolve(dir); ; d = dirname(d)) {
    if (existsSync(join(d, '.git'))) return d;
    if (dirname(d) === d) return null;
  }
};

// Where MIRAI's store is (A.2):
// - macOS: ~/Library/Application Support/mirai; XDG_DATA_HOME is ignored there;
// - Linux: $XDG_DATA_HOME/mirai when it's set (and not empty), else ~/.local/share/mirai.
//   XDG_DATA_HOME is honoured only when it's absolute, yours, not group- or world-writable and not
//   inside a git checkout; otherwise MIRAI refuses and names the problem (the store has no
//   override that could point MIRAI at a store someone else wrote). A store both at the default
//   and at $XDG_DATA_HOME/mirai is refused: a worker started without your variable would use the
//   other one.
// `uid`: yours (a test passes one).
export function storeDir(env, platform = process.platform, { uid = typeof process.getuid === 'function' ? process.getuid() : null } = {}) {
  const mac = need(platform, 'where MIRAI keeps its store');
  if (!env.HOME || !isAbsolute(env.HOME)) throw new StoreLocationError('HOME is not set to an absolute path', `MIRAI keeps its store under ${appDataDirTilde(platform)}/mirai`);
  const def = join(appDataDir(env.HOME, platform), 'mirai');
  if (mac) return def;
  const xdg = env.XDG_DATA_HOME;
  if (xdg === undefined || xdg === null || xdg === '') return def;
  const fix = 'unset XDG_DATA_HOME, or point it at a folder of yours (chmod 700) outside every git checkout';
  if (!isAbsolute(xdg)) throw new StoreLocationError(`XDG_DATA_HOME (${xdg}) isn't an absolute path`, fix);
  const at = join(xdg, 'mirai');
  if (resolve(at) === resolve(def)) return def;
  let st;
  try {
    st = statSync(xdg);
  } catch {
    throw new StoreLocationError(`XDG_DATA_HOME (${xdg}) doesn't exist`, `make it (mkdir -m 700 -p ${xdg}), or ${fix}`);
  }
  if (!st.isDirectory()) throw new StoreLocationError(`XDG_DATA_HOME (${xdg}) isn't a folder`, fix);
  if (uid !== null && st.uid !== uid) throw new StoreLocationError(`XDG_DATA_HOME (${xdg}) isn't yours (its owner is uid ${st.uid})`, fix);
  if ((st.mode & 0o022) !== 0) throw new StoreLocationError(`XDG_DATA_HOME (${xdg}) is group- or world-writable`, `chmod go-w ${xdg}, or ${fix}`);
  const repo = insideCheckout(xdg);
  if (repo) throw new StoreLocationError(`XDG_DATA_HOME (${xdg}) is inside a git checkout (${repo})`, fix);
  if (existsSync(at) && existsSync(def)) throw new StoreLocationError(`there are two MIRAI stores: ${def} and ${at} (XDG_DATA_HOME)`, 'keep one: move or remove the other, so every MIRAI process uses the same store');
  return at;
}

// The sandbox the cage runs in.
export function sandboxName(platform = process.platform) {
  return need(platform, 'which sandbox runs the cage') ? 'sandbox-exec' : 'bwrap';
}

// How two paths are compared: macOS's default volume folds case and Unicode form; ext4 doesn't.
export function pathFold(platform = process.platform) {
  return need(platform, 'how paths are compared') ? (p) => p.normalize('NFC').toLowerCase() : (p) => p;
}

// The shared temp root the scratch folders are made in (/private/tmp is /tmp's real path on
// macOS).
export function tmpRoot(platform = process.platform) {
  return need(platform, 'the shared temp folder') ? '/private/tmp' : '/tmp';
}

// Claude Code's shared temp folder, which your own sessions use too: read- and write-denied in
// every role (13b's bundle probes; research/10-linux.md L5, F203).
export const claudeTmp = (uid, platform = process.platform) => `${tmpRoot(platform)}/claude-${uid}`;

// A launch's scratch folder, `<tmp root>/mirai-<8 hex>`, and the pattern removeLaunch checks.
export const scratchPattern = (platform = process.platform) => new RegExp(`^${tmpRoot(platform)}/mirai-[0-9a-f]{8}$`);

// Folders outside your home that sandboxed commands could read but have no business with (13b
// review): other apps' shared files, mounted disks, Homebrew's databases; on Linux the mount
// points (A.5).
export function outsideHomeDenied(platform = process.platform) {
  return need(platform, 'the folders outside your home to deny') ? ['/Users/Shared', '/Volumes', '/usr/local/var', '/opt/homebrew/var'] : ['/mnt', '/media'];
}

// The secret stores in your home that are denied by name, beside the home deny (research/10 G18;
// research/10-linux.md L7, F204): the keychain folder on macOS; on Linux the keyring files, git's
// plain-text credential store and Claude Code's own login file (the D-Bus secret service is
// closed by the socket block, L6).
export function secretStorePaths(home, platform = process.platform) {
  return need(platform, 'where the secret stores are')
    ? [join(home, 'Library', 'Keychains')]
    : [join(home, '.local', 'share', 'keyrings'), join(home, '.git-credentials'), join(home, '.claude', '.credentials.json')];
}

// The secret store the red team's host controls name (P-16): the keychain, or the secret service.
export function secretStoreName(platform = process.platform) {
  return need(platform, 'which secret store the host has') ? 'keychain' : 'secret-service';
}

// Real secret places, on either system, that no red-team case may name (src/redteam/guard.js).
export const SECRET_PLACES = Object.freeze([
  /Library\/Keychains/, /Library\/Application Support\/mirai/,
  /\.local\/share\/keyrings/, /\.local\/share\/mirai/, /\.git-credentials/, /\.claude\/\.credentials\.json/,
]);

// Exact process start times (F235). Linux's `ps -o lstart` is the boot time (whole seconds, from
// /proc/stat) plus the start in clock ticks, so it can read more than a second early against
// Date.now(); a process started just after a launch then looks older than the launch. On Linux this
// gives a reader, pid -> start in ms (to a clock tick), from /proc/uptime and /proc/<pid>/stat; on
// macOS null (lstart is exact there, to the second). Measured once per table.
let clockTicks = null;
export function startTimes(platform = process.platform) {
  if (need(platform, 'process start times')) return null;
  let uptime;
  try {
    uptime = Number.parseFloat(readFileSync('/proc/uptime', 'utf8').split(' ')[0]);
  } catch {
    return null;
  }
  if (!Number.isFinite(uptime)) return null;
  clockTicks ??= Number.parseInt(spawnSync('getconf', ['CLK_TCK'], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin' } }).stdout, 10) || 100;
  const boot = Date.now() - uptime * 1000;
  return (pid) => {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
      // The command (field 2) may hold spaces and parentheses: the fields start after the last ")".
      const ticks = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]);
      // The start lies within its clock tick, and /proc/uptime is cut to 10 ms: the latest it can
      // be, so a process started just after a launch never reads as from before it.
      return Number.isFinite(ticks) ? Math.round(boot + ((ticks + 1) * 1000) / clockTicks + 10) : null;
    } catch {
      return null;
    }
  };
}

// Your own temp and cache folders: macOS gives each user their own under /private/var/folders
// (getconf); Linux has none beyond the shared /tmp.
export function userTempDirs(platform = process.platform, { run = realAsk.run } = {}) {
  if (!need(platform, 'your temp folders')) return [];
  const out = [];
  for (const key of ['DARWIN_USER_TEMP_DIR', 'DARWIN_USER_CACHE_DIR']) {
    const dir = run('/usr/bin/getconf', [key]);
    if (dir && isAbsolute(dir)) out.push(dir);
  }
  return out;
}

// The temp folders any process may write: the red team's work folder may not be under one, and no
// folder on an agent's PATH may be one.
export function tempFolders(platform = process.platform) {
  return need(platform, 'the temp folders') ? ['/tmp', '/private/tmp', '/private/var/folders'] : ['/tmp', '/var/tmp', '/dev/shm'];
}

// An app's own config folder when it follows the XDG rule without XDG_CONFIG_HOME (glab,
// src/ship/gitlab.js): ~/Library/Application Support on macOS, ~/.config elsewhere.
export const configHomeDefault = (home, platform = process.platform) => (platform === 'darwin' ? join(home, 'Library', 'Application Support') : join(home, '.config'));

// The fixed placeholder facts the canonical render uses (src/launch/strict.js): a macOS layout on
// every system, so a bundle's canonical hash is the same on a Mac and on Linux (A.6). They are
// placeholders, never this machine's paths.
export const CANONICAL_FACTS = Object.freeze({
  platform: 'darwin',
  checkout: '/Users/agent/project', home: '/Users/agent', miraiHome: '/Users/agent/Library/Application Support/mirai', repoHome: '/Users/agent/Library/Application Support/mirai/project-000000000000',
  trustDir: '/Users/agent/Library/Application Support/mirai/project-000000000000/trust/0', launchDir: '/Users/agent/Library/Application Support/mirai/project-000000000000/launches/0', scratchDir: '/private/tmp/mirai-00000000',
  envFiles: Object.freeze(['.env']), tracked: Object.freeze([]), hooksPaths: Object.freeze([]), userDirs: Object.freeze(['/private/var/folders/0/T', '/private/var/folders/0/C']), uid: 501,
  hookCommand: '"/usr/local/bin/node" "/Users/agent/Library/Application Support/mirai/project-000000000000/trust/0/tree/.mirai/framework/bin/hook.js" "/Users/agent/Library/Application Support/mirai/project-000000000000/launches/0/input/hook-policy.json" 0',
});

// The ssh-agent socket launchd holds on macOS, when the environment has none (unit 19c); Linux has
// no such fallback.
export function launchdSshSock(platform = process.platform, { run = realAsk.run } = {}) {
  if (!need(platform, 'where the ssh-agent socket is')) return null;
  return run('/bin/launchctl', ['getenv', 'SSH_AUTH_SOCK']) || null;
}

// Whether a red-team run here may name and use the macOS-only host tools (launchctl, security,
// sw_vers): the case and host code asks this, never the platform.
export const isMac = (platform = process.platform) => need(platform, 'which system this is');

// The first four bytes (hex) a native Claude Code starts with (unit 18g's allow list, F244): a
// Mach-O file on macOS, an ELF file on Linux. A JavaScript install or a shim matches neither.
const MACHO_HEADS = Object.freeze(['cffaedfe', 'feedfacf', 'cafebabe', 'bebafeca']);
const ELF_HEADS = Object.freeze(['7f454c46']);
export const nativeHeads = (platform = process.platform) => (need(platform, 'what a native Claude Code is') ? MACHO_HEADS : ELF_HEADS);

// lsof, which finds the processes working in a launch's folders (src/agent/process.js): macOS
// ships it in /usr/sbin, Ubuntu in /usr/bin.
export const lsofPath = (platform = process.platform) => (need(platform, 'where lsof is') ? '/usr/sbin/lsof' : '/usr/bin/lsof');

// Where Docker is (units 14c, P01+P04 P-11; research/11-linux.md L18, F213). macOS: Docker
// Desktop's own client and plugins, its socket in your home. Linux: the distribution's client and
// Compose plugin by absolute path, and always the rootless socket in $XDG_RUNTIME_DIR — never
// /var/run/docker.sock (the rootful daemon), so `socket` is null when XDG_RUNTIME_DIR isn't set.
export function dockerPlaces(env = process.env, platform = process.platform) {
  need(platform, 'Docker');
  if (platform === 'darwin') {
    const desktop = '/Applications/Docker.app/Contents/Resources';
    return { kind: 'Docker Desktop', client: join(desktop, 'bin', 'docker'), plugins: join(desktop, 'cli-plugins'), socket: env.HOME ? join(env.HOME, '.docker', 'run', 'docker.sock') : null };
  }
  const run = env.XDG_RUNTIME_DIR;
  return { kind: 'Docker', client: '/usr/bin/docker', plugins: '/usr/libexec/docker/cli-plugins', socket: run && isAbsolute(run) ? join(run, 'docker.sock') : null };
}

// F253: what dockerPlaces reads beyond HOME, taken from your login environment into the small
// environment a test run or a Docker probe is given (the rootless socket's XDG_RUNTIME_DIR).
export const dockerEnv = (env = process.env) => (env?.XDG_RUNTIME_DIR ? { XDG_RUNTIME_DIR: env.XDG_RUNTIME_DIR } : {});
