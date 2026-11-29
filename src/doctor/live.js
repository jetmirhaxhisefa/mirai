import { spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statfsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';

import { globalConfigPath, readConfigFile } from '../config/load.js';
import { readToken } from '../sign/token.js';
import { dockerCall, dockerSetup } from '../tests/docker.js';

// What `mirai doctor` asks the machine itself (unit 47, Scope 1): Docker's free disk, `claude auth
// status`, a repo's `health` command. Each is one call with a short cap, so the 2-second check
// before a run (preflight.js) stays near its budget; each is passed in as a function, so tests
// stand them in and never touch Docker, Claude Code or a project's services.

const GB = 1e9;

// Doctor's settings from your global file ([doctor]; unit 47): how long a night runs, and Docker's
// free-disk threshold. Your global file only (LAYER_KEYS): they're about this machine.
export const DOCTOR_DEFAULTS = Object.freeze({ night_hours: 10, docker_min_free_gb: 10 });
export function doctorSettings(env) {
  try {
    const file = readConfigFile(globalConfigPath(env.HOME), { trust: 'personal', optional: true });
    return { ...DOCTOR_DEFAULTS, ...(file?.value?.doctor ?? {}) };
  } catch (err) {
    return { ...DOCTOR_DEFAULTS, error: String(err.message).slice(0, 200) };
  }
}

// A size as Docker prints it ("1.2GB", "512MB", "0B"; decimal units, docker's units.HumanSize), in
// bytes, or null.
export function parseDockerSize(text) {
  const m = /^([0-9]+(?:\.[0-9]+)?)\s*([kKMGTP]?B)$/.exec(String(text ?? '').trim());
  if (!m) return null;
  const mult = { B: 1, kB: 1e3, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12, PB: 1e15 }[m[2]];
  return Number(m[1]) * mult;
}

// Docker Desktop's disk limit (its VM's disk), in bytes, from its own settings file, or null when
// it isn't found (another Docker, or a Docker Desktop that keeps it elsewhere). Only the one number
// is read; nothing else of the file is kept or shown.
// Unit 47's P1 (2026-11-29): a Docker Desktop on its default limit writes no DiskSizeMiB to its
// settings file; the limit is then the size of the VM's disk file (Docker.raw, a sparse file as
// large as the limit: its apparent size, not the space it takes).
export const DESKTOP_DISK_FILES = Object.freeze([
  ['Library', 'Containers', 'com.docker.docker', 'Data', 'vms', '0', 'data', 'Docker.raw'],
  ['Library', 'Containers', 'com.docker.docker', 'Data', 'vms', '0', 'Docker.raw'],
]);
export function desktopDiskLimit(home) {
  const files = [
    join(home, 'Library', 'Group Containers', 'group.com.docker', 'settings-store.json'),
    join(home, 'Library', 'Group Containers', 'group.com.docker', 'settings.json'),
  ];
  for (const file of files) {
    let v;
    try {
      const s = JSON.parse(readFileSync(file, 'utf8'));
      v = s?.DiskSizeMiB ?? s?.diskSizeMiB;
    } catch {
      continue;
    }
    if (Number.isFinite(v) && v > 0) return v * 1024 * 1024;
  }
  for (const parts of DESKTOP_DISK_FILES) {
    try {
      const s = statSync(join(home, ...parts));
      if (s.isFile() && s.size > 0) return s.size;
    } catch {
      // not here
    }
  }
  return null;
}

// Docker's free disk: { free, used, reclaimable, limit, hostFree } in bytes, or { error } when
// Docker didn't answer. One Docker call (`docker system df`), the VM's disk limit from Docker
// Desktop's settings, and this Mac's own free disk (the VM's disk file can't grow past it).
export async function dockerDiskInfo({ env, call = dockerCall, setup = null, limit = desktopDiskLimit(env.HOME), hostFree = null }) {
  let s;
  try {
    s = setup ?? dockerSetup(env);
  } catch (err) {
    return { error: String(err.message).slice(0, 200) };
  }
  const r = await call(s, ['system', 'df', '--format', '{{json .}}'], { timeout: 10_000 });
  if (r.status !== 0) return { error: r.timedOut ? 'docker system df took over 10 s' : 'Docker didn\'t answer' };
  let used = 0;
  let reclaimable = 0;
  for (const line of r.stdout.split('\n').filter(Boolean)) {
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    used += parseDockerSize(row.Size) ?? 0;
    reclaimable += parseDockerSize(String(row.Reclaimable ?? '').split(' ')[0]) ?? 0;
  }
  let host = hostFree;
  if (host === null) {
    try {
      const fs = statfsSync(env.HOME);
      host = fs.bavail * fs.bsize;
    } catch {
      host = null;
    }
  }
  const inVm = limit === null ? null : Math.max(0, limit - used);
  const free = [inVm, host].filter((n) => n !== null).reduce((a, b) => Math.min(a, b), Infinity);
  return { free: free === Infinity ? null : free, used, reclaimable, limit, hostFree: host };
}

export const gb = (bytes) => Math.round((bytes / GB) * 10) / 10;

// The first runnable `name` on PATH, or null.
export function onPath(name, env) {
  for (const dir of String(env.PATH ?? '').split(delimiter)) {
    if (!dir || !isAbsolute(dir)) continue;
    const p = join(dir, name);
    try {
      if (statSync(p).isFile()) {
        accessSync(p, constants.X_OK);
        return p;
      }
    } catch {
      // not here
    }
  }
  return null;
}

// `claude auth status` through `binary` (the kept Claude Code agents run): { loggedIn, method?,
// why? }. It runs as a launch would: your login token in CLAUDE_CODE_OAUTH_TOKEN, a fresh empty
// config folder (so your own sessions' login can't answer for it), nothing else of your
// environment. Its output is read for `loggedIn` and the method only, and never shown: it may
// name your account.
export function claudeAuthStatus({ env, binary }) {
  if (!binary || !existsSync(binary)) return { loggedIn: false, why: 'no Claude Code to ask (none kept, none on your PATH)' };
  let token;
  try {
    token = readToken(env);
  } catch (err) {
    return { loggedIn: false, why: String(err.message).slice(0, 200) };
  }
  if (!token) return { loggedIn: false, why: 'no login token: agents can\'t sign in' };
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'mirai-auth-')));
  try {
    const r = spawnSync(binary, ['auth', 'status'], {
      encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024, cwd: dir,
      env: { PATH: '/usr/bin:/bin', HOME: env.HOME, CLAUDE_CONFIG_DIR: dir, CLAUDE_CODE_OAUTH_TOKEN: token, DISABLE_AUTOUPDATER: '1', NO_COLOR: '1' },
    });
    if (r.error || r.signal) return { loggedIn: false, why: r.signal ? 'claude auth status took over 10 s' : 'claude auth status didn\'t run' };
    let parsed = null;
    try {
      parsed = JSON.parse(r.stdout);
    } catch {
      parsed = null;
    }
    const method = typeof parsed?.authMethod === 'string' && /^[a-z_.-]{1,40}$/i.test(parsed.authMethod) ? parsed.authMethod : null;
    if (parsed && typeof parsed.loggedIn === 'boolean') return parsed.loggedIn && r.status === 0 ? { loggedIn: true, method } : { loggedIn: false, why: 'Claude Code says it isn\'t logged in with the token' };
    if (r.status !== 0 || /not logged in/i.test(r.stdout)) return { loggedIn: false, why: `claude auth status ended ${r.status === 0 ? 'saying it isn\'t logged in' : `with exit ${r.status}`}` };
    return { loggedIn: true, method };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// One repo's `health` command (unit 47, `stack`): run once in the repo's folder with a 10 s cap,
// with only PATH and HOME from your environment. { ok, last }: `last` is the command's last line
// of output (stderr first), for doctor to show.
export function runHealth({ command, cwd, env }) {
  const r = spawnSync(command[0], command.slice(1), { cwd, encoding: 'utf8', timeout: 10_000, maxBuffer: 1024 * 1024, env: { PATH: env.PATH ?? '/usr/bin:/bin', HOME: env.HOME }, stdio: ['ignore', 'pipe', 'pipe'] });
  const lines = `${r.stdout ?? ''}\n${r.stderr ?? ''}`.split('\n').map((l) => l.trim()).filter(Boolean);
  const errLast = String(r.stderr ?? '').split('\n').map((l) => l.trim()).filter(Boolean).at(-1);
  if (r.error) return { ok: false, last: r.error.code === 'ENOENT' ? `${command[0]} wasn't found` : String(r.error.message).slice(0, 200) };
  if (r.signal) return { ok: false, last: `it took over 10 s (${r.signal})` };
  return { ok: r.status === 0, last: (r.status === 0 ? lines.at(-1) : errLast ?? lines.at(-1)) ?? `exit ${r.status}` };
}

// The services a compose file names, from its text: the keys under its top-level `services:`.
// A text scan, not `docker compose config`: the 2-second check can't afford Docker resolving it,
// and the test run still resolves and checks the file itself (unit 14c). null when the file has
// no `services:` block MIRAI can read.
export function composeServices(text) {
  const lines = String(text).split('\n');
  const at = lines.findIndex((l) => /^services:\s*(#.*)?$/.test(l));
  if (at < 0) return null;
  const out = [];
  let indent = null;
  for (const l of lines.slice(at + 1)) {
    if (/^\s*(#.*)?$/.test(l)) continue;
    if (/^\S/.test(l)) break;
    const m = /^(\s+)(["']?)([A-Za-z0-9][A-Za-z0-9_.-]*)\2:\s*(#.*)?$/.exec(l) ?? /^(\s+)(["']?)([A-Za-z0-9][A-Za-z0-9_.-]*)\2:\s*\{/.exec(l);
    const lead = /^(\s+)/.exec(l)[1].length;
    if (indent === null && m) indent = lead;
    if (m && lead === indent) out.push(m[3]);
  }
  return out;
}
