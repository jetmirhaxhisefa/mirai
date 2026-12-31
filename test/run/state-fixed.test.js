import { test } from 'node:test';
import assert from 'node:assert/strict';

import { FIXED, replay } from '../state/fixed.js';

// Unit 58j (S1): the faults the random sequences found, each played again by its shortest sequence
// (test/state/fixed.json): none breaks a rule any more. That each did before its fix is checked by the
// `sequences` workflow (test/state/fixed.js --before).
test(`58j-S1: ${FIXED.length} fixed faults stay fixed`, { timeout: 20 * 60_000 }, async () => {
  const again = (await replay()).filter((f) => f.broken);
  assert.deepEqual(again.map((f) => `${f.fault}: ${f.broken.id}\n${f.trace.join('\n')}`), []);
});
