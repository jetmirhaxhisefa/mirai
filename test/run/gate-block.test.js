import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { gateBlockFor, planChecks, planGateBlock } from '../../src/run/gate-block.js';

// Unit 51i (pilot F95): one fixed block at a gate; checks from the plan itself.

const plan = (rows, map) => `---\nticket: BKT-59\n---\n\n## Test list\n\n| Test | Test ID | AC | Level | Kind |\n|---|---|---|---|---|\n${rows.join('\n')}\n\n## Code map\n\n| Path | Change | Why |\n|---|---|---|\n${map.join('\n')}\n`;

test('51i: the plan block has every part, in order, each command on its own line', () => {
  const text = plan(['| year | `backend/tests/HolidayIndexTest.php::test_year` | AC-BKT-59.1 | unit | red |'], ['| backend/app/Year.php | add | helper |']);
  const block = planGateBlock({ ticket: 'BKT-59', planPath: '/Users/x/Library/Application Support/mirai/plan.md', planText: text, checkout: '/Users/x/thudos' });
  const at = (s) => block.findIndex((l) => l.startsWith(s));
  assert.ok(at('What this is:') < at('Read:') && at('Read:') < at('Check:') && at('Check:') < at('Approve if') && at('Approve if') < at('In your terminal') && at('In your terminal') < at('Then,'));
  assert.match(block[at('Read:')], /file:\/\/\/Users\/x\/Library\/Application%20Support\/mirai\/plan\.md/);
  assert.ok(block.includes('  1.  cd /Users/x/thudos'));
  assert.ok(block.includes('  2.  mirai approve BKT-59 --plan'));
});

test('51i: a red test in a file the code step also changes is called out (F99)', () => {
  const text = plan(['| year | `backend/tests/HolidayIndexTest.php::test_year` | AC-BKT-59.1 | unit | red |'], ['| backend/tests/HolidayIndexTest.php | change | old tests |']);
  assert.ok(planChecks(text).some((l) => l.startsWith('- Watch: red tests go into backend/tests/HolidayIndexTest.php')));
});

test('51i: a plan with no red test says nothing will be seen failing (F104)', () => {
  const text = plan(['| window | `frontend/src/test/window.test.tsx` | AC-BKT-56.1 | frontend-unit | after |'], ['| frontend/src/test/window.test.tsx | add | tests |']);
  assert.ok(planChecks(text).some((l) => l.startsWith('- No red test')));
});

test('51i: other stops get no block', () => {
  assert.equal(gateBlockFor({ kind: 'needs-you' }, 'BKT-1', { store: { dir: '/s', checkout: '/c' }, readText: () => null }), '');
  assert.match(gateBlockFor({ kind: 'gate-qa' }, 'BKT-1', { store: { dir: '/s', checkout: '/c' }, readText: () => null }), /mirai approve BKT-1 --qa/);
});
