import { spawnSync } from 'node:child_process';

// Unit 52 (Scope 5, Jet's decision 4): the power source and the battery's charge, from
// `pmset -g batt` (one call). A Mac with no battery, or a read that fails or can't be understood,
// is "on power": a warning that can't be backed by a reading is never given, and never a stop.

export const BATTERY_FLOOR = 20;
// Unit 58i (58i-18, Jet's A): the red team's own floor. On the charger it never checks; on battery
// it warns once and stops cleanly only under this. Runs and the baseline keep BATTERY_FLOOR.
export const REDTEAM_BATTERY_FLOOR = 5;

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
// Unit 58i (58i-18): the test suite never reads the real battery. Its preload
// (test/helpers/no-real-battery.js) sets MIRAI_TEST_POWER (`ac`, or `battery:<percent>`); the
// default reader then answers that. A stand-in `run` is always used as given.
const pmset = () => spawnSync('/usr/bin/pmset', ['-g', 'batt'], { encoding: 'utf8', timeout: 5000 });
export function testPower(value) {
  const m = /^(ac|battery)(?::(\d{1,3}))?$/.exec(String(value ?? ''));
  if (!m) return null;
  const percent = m[2] !== undefined && Number(m[2]) <= 100 ? Number(m[2]) : m[1] === 'ac' ? 100 : null;
  return { source: m[1], percent };
}
// The suite's stand-in reading, or null. Only inside Node's test runner (`node --test` sets
// NODE_TEST_CONTEXT in every test process): a MIRAI_TEST_POWER left in a shell never changes a real
// run's battery check.
export function fakePower(env = process.env) {
  if (!env.NODE_TEST_CONTEXT) return null;
  return testPower(env.MIRAI_TEST_POWER);
}
export function readPower({ run = pmset, env = process.env } = {}) {
  if (run === pmset) {
    const fake = fakePower(env);
    if (fake) return fake;
  }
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

// Unit 58i (58i-18): the red team's warning at its start on battery, or null (on the charger, or
// when the source can't be read: no check at all).
export function redTeamBatteryWarning(p, { floor = REDTEAM_BATTERY_FLOOR, minutes = 45 } = {}) {
  if (p?.source !== 'battery') return null;
  return `on battery${Number.isFinite(p.percent) ? ` (${p.percent}%)` : ''}: the red team takes about ${minutes} minutes; it goes on, and stops cleanly only under ${floor}%. Plug in if you can.`;
}

// The warning before a command starts on battery, or null.
export function batteryWarning(p, { floor = BATTERY_FLOOR } = {}) {
  if (p?.source !== 'battery') return null;
  return `on battery${Number.isFinite(p.percent) ? ` (${p.percent}%)` : ''}: MIRAI stops before a step if it falls under ${floor}%; the lid closed can still sleep the Mac. Plug in for a long run.`;
}
