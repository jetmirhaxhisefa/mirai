import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { gateBlockFor, planChecks, planGateBlock } from '../../src/run/gate-block.js';

// Unit 51i (pilot F95): one fixed block at a gate; checks from the plan itself.

const plan = (rows, map) => `---\nticket: BKT-59\n---\n\n## Test list\n\n| Test | Test ID | AC | Level | Kind |\n|---|---|---|---|---|\n${rows.join('\n')}\n\n## Code map\n\n| Path | Change | Why |\n|---|---|---|\n${map.join('\n')}\n`;

test('51i: the plan block has every part, in order, each command on its own line', () => {
  const text = plan(['| year | `backend/tests/HolidayIndexTest.php::test_year` | AC-BKT-59.1 | unit | red |'], ['| backend/app/Year.php | add | helper |']);
  const block = planGateBlock({ ticket: 'BKT-59', planPath: '/Users/x/Library/Application Support/mirai/plan.md', planText: text, checkout: '/Users/x/thudos' });
  const at = (s) => block.findIndex((l) => l.startsWith(s));
  assert.ok(at('What this is:') < at('Read:') && at('Read:') < at('Check:') && at('Check:') < at('Approve if') && at('Approve if') < at('In your terminal') && at('In your terminal') < at('After your approval'));
  assert.match(block[at('Read:')], /file:\/\/\/Users\/x\/Library\/Application%20Support\/mirai\/plan\.md/);
  assert.ok(block.includes('  1.  cd /Users/x/thudos'));
  assert.ok(block.includes('  2.  mirai approve BKT-59 --plan'));
});

test('51i: a red test in a file the code step also changes is called out (F99)', () => {
  const text = plan(['| year | `backend/tests/HolidayIndexTest.php::test_year` | AC-BKT-59.1 | unit | red |'], ['| backend/tests/HolidayIndexTest.php | change | old tests |']);
  assert.ok(planChecks(text).some((l) => l.startsWith('- Watch: red tests go into backend/tests/HolidayIndexTest.php')));
});

test('51i: a plan with no red test says nothing will be seen failing (F104)', () => {
  const text = plan(['| window | `frontend/src/test/window.test.tsx` | AC-BKT-56.1 | frontend-unit | after |'], ['| frontend/src/test/window.test.tsx | add | tests |', '| frontend/src/window.ts | change | the window |']);
  assert.ok(planChecks(text).some((l) => l.startsWith('- No red test')));
});

test('51k: a test-only plan says so (F110), not "no red test"; the block shows your last note (F111)', () => {
  const text = plan(['| older tests | `backend/tests/Feature/HolidayIndexTest.php::test_a` | AC-BKT-59.1 | unit | after: test-only |'], ['| backend/tests/Feature/HolidayIndexTest.php | change | years |', '| backend/tests/Support/CurrentYear.php | add | helper |', '| backend/app/Http/HolidayController.php | read | the rule |']);
  const checks = planChecks(text);
  assert.ok(checks.some((l) => l.startsWith('- Test-only: it changes no production code')), checks.join('\n'));
  assert.ok(!checks.some((l) => l.startsWith('- No red test')));
  const block = planGateBlock({ ticket: 'BKT-59', planPath: '/p/plan.md', planText: text, note: 'NO red rows: all after' });
  const at = (s) => block.findIndex((l) => l.startsWith(s));
  assert.ok(at('Your note for this plan: "NO red rows: all after"') > at('Read:') && at('Your note for this plan') < at('Check:'));
  assert.ok(!planGateBlock({ ticket: 'BKT-59', planPath: '/p/plan.md', planText: text }).some((l) => l.startsWith('Your note')));
  // gateBlockFor passes the note it's given.
  assert.match(gateBlockFor({ kind: 'gate-plan' }, 'BKT-59', { store: { dir: '/s', checkout: '/c' }, readText: () => text, note: 'shape it so' }), /Your note for this plan: "shape it so"/);
});

test('51i: other stops get no block', () => {
  assert.equal(gateBlockFor({ kind: 'needs-you' }, 'BKT-1', { store: { dir: '/s', checkout: '/c' }, readText: () => null }), '');
  assert.match(gateBlockFor({ kind: 'gate-qa' }, 'BKT-1', { store: { dir: '/s', checkout: '/c' }, readText: () => null }), /mirai approve BKT-1 --qa/);
});

// Unit 51n (pilot F117): a plan that fails the lint can only be rejected; step 2 says so.
test('51n F117: step 2 at a lint-failing plan says answer r, a is refused', () => {
  const text = plan(['| year | `backend/tests/HolidayIndexTest.php::test_year` | AC-BKT-59.1 | unit | red |'], ['| backend/app/Year.php | add | helper |']);
  const bad = planGateBlock({ ticket: 'BKT-59', planPath: '/p/plan.md', planText: text, lintProblems: 8 });
  assert.ok(bad.includes('      answer r (this plan fails the lint: 8 problem(s); a is refused) and give your line'), bad.join('\n'));
  assert.ok(!bad.some((l) => l.includes('answer a to approve')));
  assert.ok(planGateBlock({ ticket: 'BKT-59', planPath: '/p/plan.md', planText: text }).includes('      answer a to approve, or r to reject and give your line'));
  assert.match(gateBlockFor({ kind: 'gate-plan' }, 'BKT-59', { store: { dir: '/s', checkout: '/c' }, readText: () => text, note: null, lintProblems: () => 3 }), /answer r \(this plan fails the lint: 3 problem\(s\); a is refused\)/);
});

// Unit 51n (pilot F119): the no-test rows are counted and each is named with its reason.
test('51n F119: the Tests line counts no-test rows; one line per row; all no-test is a Watch', () => {
  const text = plan([
    '| older tests | `backend/tests/Feature/HolidayIndexTest.php::test_a` | AC-BKT-59.2 | unit | after: test-only |',
    '| only one file | | AC-BKT-59.6 | no-test: diff fact; the build refuses any file outside the Code map | |',
  ], ['| backend/tests/Feature/HolidayIndexTest.php | change | years |']);
  const checks = planChecks(text);
  assert.match(checks[0], /1 after, 1 no-test\./);
  assert.ok(checks.includes('- No test for AC-BKT-59.6: diff fact; the build refuses any file outside the Code map. Approve only if it is a fact the review or the build checks (the diff, a search), not behaviour.'), checks.join('\n'));
  assert.ok(!checks.some((l) => l.startsWith('- Watch: no AC has a test')));
  const all = plan(['| only one file | | AC-BKT-59.6 | no-test: diff fact | |'], ['| docs/x.md | change | words |']);
  const allChecks = planChecks(all);
  assert.ok(allChecks.includes('- Watch: no AC has a test: check that none is behaviour.'), allChecks.join('\n'));
  assert.ok(!allChecks.some((l) => l.startsWith('- No red test')), 'no "no red test" when no row is a test');
  assert.ok(!planChecks(all.replace('ticket: BKT-59', 'ticket: BKT-59\ntests: optional')).some((l) => l.startsWith('- Watch: no AC')));
  const none = plan(['| year | `backend/tests/HolidayIndexTest.php::test_year` | AC-BKT-59.1 | unit | red |'], ['| backend/app/Year.php | add | helper |']);
  assert.ok(!planChecks(none).some((l) => l.includes('no-test') || l.startsWith('- No test for')));
});
