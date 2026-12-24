import { test } from 'node:test';
import assert from 'node:assert/strict';

import { batteryStop, batteryWarning, parsePmset, readPower, REDTEAM_BATTERY_FLOOR, redTeamBatteryWarning, testPower } from '../../src/platform/power.js';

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

test('58i-18: the red team\'s battery rule: its own floor (5%), the runs\' stays 20%; one warning at its start on battery, none on the charger', () => {
  assert.equal(REDTEAM_BATTERY_FLOOR, 5);
  assert.equal(redTeamBatteryWarning({ source: 'battery', percent: 30 }), 'on battery (30%): the red team takes about 45 minutes; it goes on, and stops cleanly only under 5%. Plug in if you can.');
  assert.equal(redTeamBatteryWarning({ source: 'ac', percent: 2 }), null, 'on the charger: no check at all');
  assert.equal(redTeamBatteryWarning({ source: 'unknown', percent: null }), null);
  assert.equal(batteryStop({ source: 'battery', percent: 6 }, { floor: REDTEAM_BATTERY_FLOOR }), null);
  assert.equal(batteryStop({ source: 'battery', percent: 4 }, { floor: REDTEAM_BATTERY_FLOOR }).code, 'power');
  assert.equal(batteryStop({ source: 'ac', percent: 1 }, { floor: REDTEAM_BATTERY_FLOOR }), null);
  assert.equal(batteryStop({ source: 'battery', percent: 19 }).code, 'power', 'runs and the baseline keep 20%');
});

test('58i-18: the suite never reads the real battery: the default reader answers MIRAI_TEST_POWER; a stand-in reader is used as given', () => {
  assert.equal(process.env.MIRAI_TEST_POWER, 'ac', 'npm test loads test/helpers/no-real-battery.js');
  assert.deepEqual(readPower(), { source: 'ac', percent: 100 });
  assert.deepEqual(testPower('battery:4'), { source: 'battery', percent: 4 });
  assert.equal(testPower('nonsense'), null);
  assert.deepEqual(readPower({ run: () => ({ status: 0, stdout: BATTERY }) }), { source: 'battery', percent: 64 });
});

test('58i-18: MIRAI_TEST_POWER changes nothing outside the test runner (a real run reads the real source)', async () => {
  const { fakePower } = await import('../../src/platform/power.js');
  assert.equal(fakePower({ MIRAI_TEST_POWER: 'battery:3' }), null, 'no NODE_TEST_CONTEXT: a real run');
  assert.deepEqual(fakePower({ MIRAI_TEST_POWER: 'battery:3', NODE_TEST_CONTEXT: 'child-v8' }), { source: 'battery', percent: 3 });
  assert.equal(fakePower({ NODE_TEST_CONTEXT: 'child-v8' }), null);
  // A process outside the runner with the variable set: the stand-in is never its answer.
  const { execFileSync } = await import('node:child_process');
  const url = new URL('../../src/platform/power.js', import.meta.url).href;
  const env = { PATH: process.env.PATH, MIRAI_TEST_POWER: 'battery:3' };
  const out = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `const p = await import(${JSON.stringify(url)}); console.log(JSON.stringify(p.readPower({ run: undefined }) ?? null))`], { env, encoding: 'utf8' }));
  assert.notDeepEqual(out, { source: 'battery', percent: 3 });
});
