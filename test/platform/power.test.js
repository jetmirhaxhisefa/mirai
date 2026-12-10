import { test } from 'node:test';
import assert from 'node:assert/strict';

import { batteryStop, batteryWarning, parsePmset, readPower } from '../../src/platform/power.js';

// Unit 52-21, 52-22: the power source from `pmset -g batt`'s real outputs.
const AC = "Now drawing from 'AC Power'\n -InternalBattery-0 (id=24117347)\t100%; charged; 0:00 remaining present: true\n";
const BATTERY = "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=24117347)\t64%; discharging; 3:12 remaining present: true\n";
const LOW = "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=24117347)\t18%; discharging; 0:41 remaining present: true\n";
const NO_BATTERY = "Now drawing from 'AC Power'\n";

test('52-21: parsing pmset: AC, battery 64% discharging, no battery, garbage', () => {
  assert.deepEqual(parsePmset(AC), { source: 'ac', percent: 100 });
  assert.deepEqual(parsePmset(BATTERY), { source: 'battery', percent: 64 });
  assert.deepEqual(parsePmset(NO_BATTERY), { source: 'ac', percent: null });
  assert.deepEqual(parsePmset('pmset: something went wrong'), { source: 'unknown', percent: null });
  assert.deepEqual(readPower({ run: () => ({ status: 1, stdout: '' }) }), { source: 'unknown', percent: null }, 'a failed read is on power');
  assert.deepEqual(readPower({ run: () => { throw new Error('no pmset'); } }), { source: 'unknown', percent: null });
  assert.deepEqual(readPower({ run: () => ({ status: 0, stdout: BATTERY }) }), { source: 'battery', percent: 64 });
});

test('52-21, 52-22: the warning on battery, the stop under 20% on battery only', () => {
  assert.equal(batteryWarning(parsePmset(BATTERY)), 'on battery (64%): MIRAI stops before a step if it falls under 20%; the lid closed can still sleep the Mac. Plug in for a long run.');
  assert.equal(batteryWarning(parsePmset(AC)), null);
  assert.equal(batteryWarning({ source: 'unknown', percent: null }), null);
  const s = batteryStop(parsePmset(LOW), { before: 'review' });
  assert.deepEqual(s, { kind: 'power', why: 'stopped before review: the battery is at 18% (on battery)', next: 'Plug in, then mirai resume', code: 'power' });
  assert.equal(batteryStop({ source: 'battery', percent: 25 }), null);
  assert.equal(batteryStop({ source: 'ac', percent: 5 }), null, 'on AC at 5%: goes on');
});
