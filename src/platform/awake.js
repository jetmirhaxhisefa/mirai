import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

// Keeps the Mac awake for the run (R-M6): caffeinate watches this process, so it ends with it,
// even after a crash. A machine without it runs on, with a note.
export function stayAwake({ path = '/usr/bin/caffeinate', spawnFn = spawn } = {}) {
  if (!existsSync(path)) return { stop: () => {}, note: `${path} isn't here, so the Mac may sleep during the run` };
  try {
    const child = spawnFn(path, ['-i', '-w', String(process.pid)], { stdio: 'ignore', detached: false });
    child.unref?.();
    child.on?.('error', () => {});
    return { stop: () => { try { child.kill('SIGTERM'); } catch { /* gone */ } }, note: null, pid: child.pid };
  } catch (err) {
    return { stop: () => {}, note: `caffeinate didn't start (${err.message})` };
  }
}
