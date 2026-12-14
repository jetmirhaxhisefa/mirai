import { spawnSync } from 'node:child_process';

import { isWsl } from './notify.js';

// Unit 56 (56-7): opens a local file (the report page) with the system's opener: macOS `open`; on
// Ubuntu `xdg-open` and on WSL `wslview` (built and unit-tested here; live in post-MVP 0b). The path
// is one argument, never inside a shell line. Returns { ok, why? }; never throws.

export function openCommand(path, { platform = process.platform, wsl = false } = {}) {
  if (typeof path !== 'string' || !path.startsWith('/') || /[\u0000-\u001f]/.test(path)) return { none: 'not a local file' };
  if (platform === 'darwin') return { cmd: 'open', args: [path] };
  if (platform === 'linux' && wsl) return { cmd: 'wslview', args: [path] };
  if (platform === 'linux') return { cmd: 'xdg-open', args: [path] };
  return { none: `no opener for ${platform}` };
}

export function openFile(path, { platform = process.platform, env = process.env, wsl = null, spawn = spawnSync } = {}) {
  try {
    const c = openCommand(path, { platform, wsl: wsl ?? (platform === 'linux' && isWsl(env)) });
    if (c.none) return { ok: false, why: c.none };
    const r = spawn(c.cmd, c.args, { stdio: 'ignore', timeout: 15_000 });
    if (r.error) return { ok: false, why: `${c.cmd}: ${r.error.code ?? r.error.message}` };
    return r.status === 0 ? { ok: true } : { ok: false, why: `${c.cmd} exited ${r.status}` };
  } catch (err) {
    return { ok: false, why: String(err?.message ?? err).slice(0, 200) };
  }
}
