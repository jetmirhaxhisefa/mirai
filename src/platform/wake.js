import { spawnSync } from 'node:child_process';

// Unit 52 (Scope 5, 52-23): did the Mac sleep during a step? macOS keeps the last wake and the last
// sleep time (`sysctl kern.waketime kern.sleeptime`, one call). A wake after the step started means
// it slept during it. When sysctl fails, the fallback: the wall clock moved over 120 s more than the
// monotonic clock (which stops while the Mac sleeps).

export const CLOCK_GAP_MS = 120_000;

// `kern.waketime: { sec = 1796891734, usec = 246967 } Thu Dec 10 …` → ms since the epoch, per key.
export function parseSysctl(text) {
  const out = {};
  for (const m of String(text ?? '').matchAll(/kern\.(waketime|sleeptime):\s*\{\s*sec\s*=\s*(\d+),\s*usec\s*=\s*(\d+)\s*\}/g)) {
    out[m[1]] = Number(m[2]) * 1000 + Math.floor(Number(m[3]) / 1000);
  }
  return { wake: out.waketime ?? null, sleep: out.sleeptime ?? null };
}

export function readWake({ run = () => spawnSync('/usr/sbin/sysctl', ['kern.waketime', 'kern.sleeptime'], { encoding: 'utf8', timeout: 5000 }) } = {}) {
  try {
    const r = run();
    if (!r || r.status !== 0) return null;
    const t = parseSysctl(r.stdout);
    return t.wake === null ? null : t;
  } catch {
    return null;
  }
}

// A mark at a step's start: the wall clock and the monotonic clock.
export const wakeMark = ({ now = () => Date.now(), mono = () => Number(process.hrtime.bigint() / 1_000_000n) } = {}) => ({ wall: now(), mono: mono() });

// After the step: { slept: false } or { slept: true, ms }. `reading`: readWake() now (null when it
// failed). `end`: a wakeMark at the step's end.
export function sleptSince(start, end, reading) {
  if (reading && Number.isFinite(reading.wake)) {
    if (reading.wake <= start.wall) return { slept: false };
    const from = Number.isFinite(reading.sleep) && reading.sleep >= start.wall && reading.sleep < reading.wake ? reading.sleep : null;
    return { slept: true, ms: from === null ? Math.max(0, (end.wall - start.wall) - (end.mono - start.mono)) : reading.wake - from };
  }
  const gap = (end.wall - start.wall) - (end.mono - start.mono);
  return gap > CLOCK_GAP_MS ? { slept: true, ms: gap } : { slept: false };
}

export const sleptWords = (ms) => {
  const min = Math.max(1, Math.round(ms / 60_000));
  return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`;
};
