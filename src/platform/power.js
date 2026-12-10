import { spawnSync } from 'node:child_process';

// Unit 52 (Scope 5, Jet's decision 4): the power source and the battery's charge, from
// `pmset -g batt` (one call). A Mac with no battery, or a read that fails or can't be understood,
// is "on power": a warning that can't be backed by a reading is never given, and never a stop.

export const BATTERY_FLOOR = 20;

// `text`: pmset's output. Returns { source: 'ac' | 'battery' | 'unknown', percent: number | null }.
export function parsePmset(text) {
  const s = String(text ?? '');
  const from = /Now drawing from '([^']+)'/.exec(s)?.[1] ?? null;
  const pct = /\t(\d{1,3})%;/.exec(s) ?? /\s(\d{1,3})%;/.exec(s);
  const percent = pct && Number(pct[1]) <= 100 ? Number(pct[1]) : null;
  if (from === 'Battery Power') return { source: 'battery', percent };
  if (from === 'AC Power' || from === 'UPS Power') return { source: 'ac', percent };
  return { source: 'unknown', percent };
}

// Reads it now. `run`: a stand-in for tests.
export function readPower({ run = () => spawnSync('/usr/bin/pmset', ['-g', 'batt'], { encoding: 'utf8', timeout: 5000 }) } = {}) {
  try {
    const r = run();
    if (!r || r.status !== 0) return { source: 'unknown', percent: null };
    return parsePmset(r.stdout);
  } catch {
    return { source: 'unknown', percent: null };
  }
}

// On battery under the floor: the words of the stop, or null. `before`: the step about to run.
export function batteryStop(p, { before = null, floor = BATTERY_FLOOR } = {}) {
  if (p?.source !== 'battery' || !Number.isFinite(p.percent) || p.percent >= floor) return null;
  return { kind: 'power', why: `${before ? `stopped before ${before}: ` : ''}the battery is at ${p.percent}% (on battery)`, next: 'Plug in, then mirai resume', code: 'power' };
}

// The warning before a command starts on battery, or null.
export function batteryWarning(p, { floor = BATTERY_FLOOR } = {}) {
  if (p?.source !== 'battery') return null;
  return `on battery${Number.isFinite(p.percent) ? ` (${p.percent}%)` : ''}: MIRAI stops before a step if it falls under ${floor}%; the lid closed can still sleep the Mac. Plug in for a long run.`;
}
