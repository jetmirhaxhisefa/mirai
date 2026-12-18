import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { functionBody, ifCount, ROOT } from './run-codes.js';

// Unit 56d (56d-13): the fix rule. Every new fix is a row in the recovery map (src/run/exits.js) plus
// a test, never a new branch in drive.js's nextStep or afterStep. This ratchet pins the number of
// `if` statements in each: fewer is allowed (move the pin down in the same change), more fails.
export const PINS = Object.freeze({ nextStep: 24, afterStep: 9 });

test('56d-13: nextStep and afterStep have no more if statements than their pins', () => {
  const src = readFileSync(join(ROOT, 'src/run/drive.js'), 'utf8');
  for (const [name, pin] of Object.entries(PINS)) {
    const body = functionBody(src, name);
    assert.ok(body, `${name} is in src/run/drive.js`);
    const n = ifCount(body);
    assert.ok(n <= pin, `${name} has ${n} if statements, over its pin ${pin}: a new stop or fix is a row in src/run/exits.js plus a test (docs/build-runner.md, the fix rule)`);
    if (n < pin) assert.fail(`${name} has ${n} if statements, under its pin ${pin}: move the pin in test/run/fix-rule.test.js down to ${n}`);
  }
});

test('56d-13: the ratchet counts what it says', () => {
  const src = 'export function nextStep(a) {\n  if (a) return 1;\n  if (b) { if (c) return 2; }\n  return `${a}`;\n}\nexport function other() { if (x) {} }';
  assert.equal(ifCount(functionBody(src, 'nextStep')), 3);
  assert.equal(functionBody(src, 'missing'), null);
});
