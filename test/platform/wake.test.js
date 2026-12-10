import { test } from 'node:test';
import assert from 'node:assert/strict';

import { parseSysctl, readWake, sleptSince, sleptWords } from '../../src/platform/wake.js';

// Unit 52-23: a sleep during a step, from kern.waketime and kern.sleeptime, or the clocks.
const REAL = 'kern.waketime: { sec = 1796891734, usec = 246967 } Thu Dec 10 09:35:34 2026\nkern.sleeptime: { sec = 1796891024, usec = 697825 } Thu Dec 10 09:23:44 2026\n';

test('52-23: parsing kern.waketime and kern.sleeptime', () => {
  assert.deepEqual(parseSysctl(REAL), { wake: 1796891734246, sleep: 1796891024697 });
  assert.deepEqual(parseSysctl('garbage'), { wake: null, sleep: null });
  assert.equal(readWake({ run: () => ({ status: 1, stdout: '' }) }), null);
  assert.deepEqual(readWake({ run: () => ({ status: 0, stdout: REAL }) }), { wake: 1796891734246, sleep: 1796891024697 });
});

test('52-23: a wake after the step started is a sleep during it; the fallback: wall over monotonic by 120 s', () => {
  const start = { wall: 1_000_000, mono: 500 };
  // Slept 47 min during the step: sleep and wake after the start.
  const sleep = start.wall + 60_000;
  const wake = sleep + 47 * 60_000;
  const end = { wall: wake + 60_000, mono: 500 + 120_000 };
  const s = sleptSince(start, end, { wake, sleep });
  assert.deepEqual(s, { slept: true, ms: 47 * 60_000 });
  assert.equal(sleptWords(s.ms), '47 min');
  // The last wake before the step: no sleep.
  assert.deepEqual(sleptSince(start, end, { wake: start.wall - 1, sleep: start.wall - 100 }), { slept: false });
  // sysctl failed: the clocks.
  assert.deepEqual(sleptSince(start, { wall: start.wall + 200_000, mono: start.mono + 50_000 }, null), { slept: true, ms: 150_000 });
  assert.deepEqual(sleptSince(start, { wall: start.wall + 100_000, mono: start.mono + 50_000 }, null), { slept: false });
  assert.equal(sleptWords(65 * 60_000), '1 h 5 min');
});
