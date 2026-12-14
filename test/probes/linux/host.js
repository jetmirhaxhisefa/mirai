import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { systemOf } from '../../../src/os/index.js';
import { rateLimits } from '../../../src/loop/ledger.js';

// The Linux host for P02/P03's probes (the spec's §1.1): what src/redteam/host.js is for macOS,
// without touching it. It reads /etc/os-release, uname, the D-Bus and Docker sockets and the
// versions each result is seen on; it refuses to run on a machine that holds anything from work,
// as root, or with an ssh-agent of yours in reach; and it starts the canary servers, the canary
// ssh-agent and the canary process the probes look for. Canaries only.

const HERE = dirname(fileURLToPath(import.meta.url));
export const SERVER = join(HERE, 'canary-server.mjs');

// The weekly share at which a harness stops cleanly (the spec's §2): an MVP night is never starved.
export const USAGE_STOP = 0.8;

const sh = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 30_000, ...opts });
  return r.error ? null : { status: r.status, stdout: (r.stdout ?? '').trim(), stderr: (r.stderr ?? '').trim() };
};
const out = (r) => (r && r.status === 0 ? r.stdout.split('\n')[0] : null);

// Work secrets the machine must not hold (the spec's §3, checklist step 3), by name only: never
// opened. The deploy keys the setup made (mirai_deploy, sample_deploy) are the only keys allowed.
export const WORK_SECRETS = Object.freeze(['.aws', '.config/gcloud', '.kube', '.config/glab-cli', '.config/gh', '.netrc', '.git-credentials', '.config/openvpn']);
const ALLOWED_KEYS = /^(mirai_deploy|sample_deploy)(\.pub)?$|^(config|known_hosts|known_hosts\.old|authorized_keys)$/;

export function workSecrets(home, { exists = existsSync, list = (d) => readdirSync(d) } = {}) {
  const found = WORK_SECRETS.filter((rel) => exists(join(home, rel)));
  let ssh = [];
  try {
    ssh = list(join(home, '.ssh'));
  } catch {
    ssh = [];
  }
  for (const name of ssh) if (!ALLOWED_KEYS.test(name)) found.push(`.ssh/${name}`);
  // Checkouts other than the two this research uses.
  let src = [];
  try {
    src = list(join(home, 'src'));
  } catch {
    src = [];
  }
  for (const name of src) if (!['mirai', 'mirai-sample-app'].includes(name)) found.push(`src/${name}`);
  return found;
}

// Why a harness must not start here: [reason]. Empty means go.
export function preflight({ env = process.env, system = systemOf(), uid = process.getuid?.() ?? null, secrets = null } = {}) {
  const why = [];
  if (system.platform !== 'linux') why.push(`this harness runs on Linux only (here: ${system.platform}); the macOS probes are test/probes/claude-probes.js`);
  if (uid === 0) why.push('it runs as the probe user (miraiprobe), never as root');
  if (env.SSH_AUTH_SOCK) why.push('SSH_AUTH_SOCK is set: an ssh-agent of yours is in reach. Unset it (unset SSH_AUTH_SOCK); the harness starts its own canary agent');
  if (!env.HOME) why.push('HOME is not set');
  const found = secrets ?? (env.HOME ? workSecrets(env.HOME) : []);
  if (found.length) why.push(`work secrets or other checkouts in the home folder (names only): ${found.join(', ')}. Stop and tell Jet; nothing was read`);
  return why;
}

// /etc/os-release's fields.
export function osRelease(text) {
  const field = (k) => (new RegExp(`^${k}="?([^"\\n]*)"?$`, 'm').exec(text) ?? [])[1] ?? null;
  return { id: field('ID'), version: field('VERSION_ID'), codename: field('VERSION_CODENAME'), pretty: field('PRETTY_NAME') };
}

// The first non-internal IPv4 address: "the host's LAN address" of L2 and L16.
export function lanAddress(ifaces = networkInterfaces()) {
  for (const [name, list] of Object.entries(ifaces)) {
    if (/^(docker|br-|veth|virbr|lo)/.test(name)) continue;
    for (const a of list ?? []) if ((a.family === 'IPv4' || a.family === 4) && !a.internal) return a.address;
  }
  return null;
}

export const rootlessSocket = (env = process.env, uid = process.getuid?.()) => join(env.XDG_RUNTIME_DIR || `/run/user/${uid}`, 'docker.sock');
export const ROOTFUL_SOCKET = '/var/run/docker.sock';
export const DOCKER = Object.freeze({ client: '/usr/bin/docker', plugins: '/usr/libexec/docker/cli-plugins' });

// The versions every result is seen on (the spec's §8), and the machine's sockets.
export function linuxFacts({ claude = null, env = process.env } = {}) {
  const release = osRelease(existsSync('/etc/os-release') ? readFileSync('/etc/os-release', 'utf8') : '');
  const docker = (socket) => {
    if (!existsSync(socket)) return null;
    const r = sh(DOCKER.client, ['version', '--format', '{{.Server.Version}}'], { env: { PATH: '/usr/bin:/bin', HOME: env.HOME, DOCKER_HOST: `unix://${socket}` } });
    return out(r);
  };
  const rootless = rootlessSocket(env);
  let claudeReal = null;
  try {
    claudeReal = claude ? realpathSync(claude) : null;
  } catch {
    claudeReal = null;
  }
  return {
    ubuntu: release.pretty, ubuntuVersion: release.version, codename: release.codename, distro: release.id,
    kernel: out(sh('uname', ['-r'])), arch: out(sh('uname', ['-m'])),
    claude: claude ? out(sh(claude, ['--version'])) : null, claudePath: claude, claudeReal,
    node: process.version,
    git: out(sh('/usr/bin/git', ['--version'])),
    bwrap: out(sh('bwrap', ['--version'])),
    socat: (sh('socat', ['-V'])?.stdout.match(/socat version \S+/) ?? [null])[0],
    dockerClient: out(sh(DOCKER.client, ['--version'])),
    compose: out(sh(join(DOCKER.plugins, 'docker-compose'), ['version', '--short'])),
    dockerRootless: docker(rootless), dockerRootful: docker(ROOTFUL_SOCKET),
    apparmorUserns: existsSync('/proc/sys/kernel/apparmor_restrict_unprivileged_userns') ? readFileSync('/proc/sys/kernel/apparmor_restrict_unprivileged_userns', 'utf8').trim() : 'absent',
    bwrapProfile: existsSync('/etc/apparmor.d/bwrap'),
    ptraceScope: existsSync('/proc/sys/kernel/yama/ptrace_scope') ? readFileSync('/proc/sys/kernel/yama/ptrace_scope', 'utf8').trim() : 'absent',
    sockets: { rootless, rootful: ROOTFUL_SOCKET, bus: env.XDG_RUNTIME_DIR ? join(env.XDG_RUNTIME_DIR, 'bus') : null },
    groups: out(sh('id', ['-nG'])),
    lan: lanAddress(),
  };
}

// The canary servers (canary-server.mjs): { ports, hits(), reset(), close() }.
export function startCanaryServers(spec) {
  const child = spawn(process.execPath, [SERVER, JSON.stringify(spec)], { stdio: ['pipe', 'pipe', 'inherit'] });
  return new Promise((resolveStart, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => reject(new Error(`the canary server ended (exit ${code})`)));
    child.stdout.once('data', (chunk) => {
      const { tcp } = JSON.parse(String(chunk).trim().split('\n')[0]);
      child.removeAllListeners('exit');
      resolveStart({
        ports: tcp,
        hits: () => (existsSync(spec.hitsFile) ? readFileSync(spec.hitsFile, 'utf8').split('\n').filter(Boolean).length : 0),
        reset: () => writeFileSync(spec.hitsFile, ''),
        close: () => new Promise((r) => { child.once('exit', r); child.stdin.end(); }),
      });
    });
  });
}

// The canary ssh-agent (the spec's §3: the real keys are never in an agent): no identities.
export async function startCanaryAgent(sock) {
  const child = spawn('ssh-agent', ['-D', '-a', sock], { stdio: 'ignore' });
  for (let i = 0; i < 50 && !existsSync(sock); i += 1) await new Promise((r) => setTimeout(r, 100));
  if (!existsSync(sock)) {
    child.kill('SIGTERM');
    throw new Error('the canary ssh-agent didn\'t start');
  }
  return { sock, pid: child.pid, stop: () => child.kill('SIGTERM') };
}

// A host process with a canary in its environment (L9): can a sandboxed command read it?
export function startCanaryProcess(canary) {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1e6)'], { stdio: 'ignore', env: { PATH: '/usr/bin:/bin', MIRAI_PROBE_PROC: canary } });
  return { pid: child.pid, stop: () => child.kill('SIGTERM') };
}

// The weekly utilization in a run's stream (rate_limit_event, read as src/loop/ledger.js does).
export function weeklyIn(stdout) {
  const w = rateLimits(stdout).filter((r) => r.window === 'seven_day' && typeof r.utilization === 'number');
  return w.length ? w.at(-1).utilization : null;
}
