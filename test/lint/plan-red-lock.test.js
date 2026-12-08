import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadRegistry } from '../../src/config/registry.js';
import { REGISTRY_DIR } from '../../src/cli/commands/lint.js';
import { lintText } from '../../src/lint/lint.js';
import { isTestPath } from '../../src/lint/checks.js';

// Unit 51k (pilot F99, F110, F111): BKT-59's plan shapes, rebuilt on the example plan: a ticket that
// changes only tests (older tests on a fixed year made clock-proof, with a shared year helper).
const REGISTRY = loadRegistry(REGISTRY_DIR);
const PLAN = readFileSync(join(REGISTRY_DIR, 'examples', 'plan.md'), 'utf8');
const PROJECT = { repos: ['.'], levels: ['unit', 'frontend-unit', 'e2e'] };
const lint = (text) => lintText(text, { source: 'PMT-31-plan.md', registry: REGISTRY, project: PROJECT });
const codes = (text) => lint(text).map((p) => p.code);

const section = (text, name, body) => {
  const start = text.indexOf(`## ${name}\n`);
  const end = text.indexOf('\n## ', start + 4);
  assert.ok(start >= 0 && end > start, name);
  return `${text.slice(0, start)}## ${name}\n\n${body.trim()}\n${text.slice(end)}`;
};
const plan = ({ tdd = 'auto', type = null, map, tests, declared = '| none | | |' }) => {
  let t = PLAN.replace('tdd: first', `tdd: ${tdd}`);
  if (type) t = t.replace('risk: normal', `risk: normal\nticket_type: ${type}`);
  t = section(t, 'Code map', `| Path | Symbols | Change |\n|---|---|---|\n${map.join('\n')}`);
  t = section(t, 'Test list', `| Test | Test ID | Symbol | AC | Level | Kind |\n|---|---|---|---|---|---|\n${tests.join('\n')}`);
  t = section(t, 'Declared changes', `| Kind | Item | Why |\n|---|---|---|\n${declared}`);
  return t;
};
const F = 'backend/tests/Feature/Holidays/HolidayIndexTest.php';
const SUPPORT = 'backend/tests/Support/CurrentYear.php';

test('51k T1: BKT-59\'s first plan (F99): red tests on a helper written in the same test file are refused', () => {
  const text = plan({
    map: [`| \`${F}\` | \`currentYear\` | add |`],
    tests: [
      `| a year past the window is refused | \`${F}::test_year_beyond_window\` | \`currentYear\` | AC-PMT-31.1 | unit | red |`,
      `| the current year is accepted | \`${F}::test_current_year\` | \`currentYear\` | AC-PMT-31.2 | unit | red |`,
    ],
    declared: `| test-change | \`${F}\` | the older tests' fixed years |`,
  });
  const found = lint(text).filter((p) => p.code === 'plan-red-lock');
  assert.ok(found.length >= 2, JSON.stringify(lint(text)));
  assert.match(found[0].hint, /after: test-only/);
});

test('51k T2: BKT-59\'s third plan (F111): 5 red rows in one existing test file, the file listed four times, is refused', () => {
  const text = plan({
    map: [
      `| \`${F}\` | \`HolidayIndexTest::setUp\` | add |`,
      `| \`${F}\` | \`HolidayIndexTest::yearOffset\` | add |`,
      `| \`${F}\` | \`HolidayIndexTest::test_lists_holidays\` | change |`,
      `| \`${F}\` | \`HolidayIndexTest::test_window\` | add |`,
    ],
    tests: [1, 2, 3, 4, 5].map((n) => `| case ${n} | \`${F}::test_case_${n}\` | \`HolidayIndexTest::yearOffset\` | AC-PMT-31.${n % 2 ? 1 : 2} | unit | red |`),
  });
  const c = codes(text);
  assert.ok(c.includes('plan-red-lock'), c.join(','));
  assert.ok(lint(text).some((p) => p.code === 'plan-table' && /listed twice/.test(p.reason)), c.join(','));
});

test('51k T3: the test-only shape is accepted: every row after: test-only, a helper in a support file, the test file declared', () => {
  const text = plan({
    map: [
      `| \`${SUPPORT}\` | \`CurrentYear::now\` | add |`,
      `| \`${F}\` | \`HolidayIndexTest::setUp\` | change |`,
    ],
    tests: [
      `| the window follows the frozen clock | \`${F}::test_year_beyond_window\` | \`CurrentYear::now\` | AC-PMT-31.1 | unit | after: test-only |`,
      `| older tests pass on any date | \`${F}::test_lists_holidays\` | \`HolidayIndexTest::setUp\` | AC-PMT-31.2 | unit | after: test-only |`,
    ],
    declared: `| test-change | \`${F}\` | the older tests' years follow the frozen clock |`,
  });
  assert.deepEqual(lint(text).map((p) => `${p.code}: ${p.reason}`), []);
  // An after row with no reason is accepted too: the helper is the tests' own code, not logic.
  assert.deepEqual(codes(text.replaceAll('| after: test-only |', '| after |')), []);
  // With tdd: first, a test-only plan may still be after: nothing in it can be red.
  assert.deepEqual(codes(text.replace('tdd: auto', 'tdd: first')), []);
});

test('51k T4: a test-only plan with any red row is refused; an unknown level names the test-only shape', () => {
  const text = plan({
    map: [`| \`${SUPPORT}\` | \`CurrentYear::now\` | add |`],
    tests: [
      `| the window follows the frozen clock | \`${F}::test_a\` | \`CurrentYear::now\` | AC-PMT-31.1 | unit | red |`,
      `| older tests pass | \`${F}::test_b\` | \`CurrentYear::now\` | AC-PMT-31.2 | none | after: test-only |`,
    ],
  });
  const p = lint(text);
  assert.ok(p.some((x) => x.code === 'plan-red-lock' && /changes no production code/.test(x.reason)), JSON.stringify(p));
  assert.ok(p.some((x) => x.code === 'plan-level' && /after: test-only/.test(x.hint)), JSON.stringify(p));
  // A test-only bug fix needs no red row (a flaky test).
  const bug = plan({ type: 'Bug', map: [`| \`${SUPPORT}\` | \`CurrentYear::now\` | add |`], tests: [`| a | \`${F}::test_a\` | \`CurrentYear::now\` | AC-PMT-31.1, AC-PMT-31.2 | unit | after: test-only |`] });
  assert.ok(!codes(bug).includes('plan-tdd'), codes(bug).join(','));
});

test('51k T5: a feature plan is unchanged: red tests in a new file; red tests plus a declared change of their own file is refused', () => {
  const ok = plan({
    map: [`| \`app/Holidays/Window.php\` | \`Window::allows\` | change |`, `| \`app/Holidays/Window.php\` | \`Window::years\` | add |`],
    tests: [
      `| a year past the window | \`tests/Unit/WindowTest.php::test_beyond\` | \`Window::allows\` | AC-PMT-31.1 | unit | red |`,
      `| the window's years | \`tests/Unit/WindowTest.php::test_years\` | \`Window::years\` | AC-PMT-31.2 | unit | red |`,
    ],
  });
  assert.deepEqual(codes(ok), []); // the same path twice with two changes is fine
  const both = ok.replace('| none | | |', '| test-change | `tests/Unit/WindowTest.php` | older cases on a fixed year |');
  const p = lint(both).filter((x) => x.code === 'plan-red-lock');
  assert.equal(p.length, 1);
  assert.match(p[0].hint, /new test file/);
  // Red tests in one file, the older tests' changes declared in another: fine.
  assert.deepEqual(codes(ok.replace('| none | | |', '| test-change | `tests/Unit/OldWindowTest.php` | older cases on a fixed year |')), []);
});

test('51k T6: what counts as a test file', () => {
  for (const p of ['backend/tests/Feature/X.php', 'tests/Support/Y.php', 'src/__tests__/a.ts', 'web/a.test.tsx', 'b.spec.js', 'app/XTest.php', 'pkg/a_test.go', 'test_a.py', 'spec/models/a_spec.rb', 'frontend/e2e/a.ts']) assert.ok(isTestPath(p), p);
  for (const p of ['app/Http/Controllers/HolidayController.php', 'src/testing-utils.ts', 'frontend/src/holidays.ts', 'contest/a.js']) assert.ok(!isTestPath(p), p);
});

// Unit 51n (pilot F116, F119): BKT-59's shape as its ticket allows it: one test file, the helper in it.
const ONE_FILE = 'diff fact; the build refuses any file outside the Code map and the review checks the diff';
const bkt59 = ({ type = null, tests = null } = {}) => plan({
  type,
  map: [`| \`${F}\` | \`HolidayIndexTest::yearAt\`, \`HolidayIndexTest::setUp\` | change |`],
  tests: tests ?? [
    `| no fixed year is left | | | AC-PMT-31.1 | no-test: a source search; the review checks it | |`,
    `| older tests pass on any date | \`${F}::test_lists_holidays\` | \`HolidayIndexTest::yearAt\` | AC-PMT-31.2 | unit | after: test-only |`,
  ],
  declared: `| test-change | \`${F}\` | the older tests' years follow the frozen clock |`,
});

test('51n T1: BKT-59\'s shape with the helper in the one allowed test file and a no-test row: 0 problems', () => {
  assert.deepEqual(lint(bkt59()).map((p) => `${p.code}: ${p.reason}`), []);
  // A diff-fact AC as a no-test row beside the same AC's test is accepted too (as before).
  const both = bkt59({ tests: [
    `| only one file | | | AC-PMT-31.1 | no-test: ${ONE_FILE} | |`,
    `| the window follows the clock | \`${F}::test_window\` | \`HolidayIndexTest::yearAt\` | AC-PMT-31.1 | unit | after: test-only |`,
    `| older tests pass | \`${F}::test_lists_holidays\` | \`HolidayIndexTest::setUp\` | AC-PMT-31.2 | unit | after: test-only |`,
  ] });
  assert.deepEqual(codes(both), []);
});

test('51n T1: the test-only hints no longer ask for a support file; RED_LOCK_NOTE has its two halves', async () => {
  const { TEST_ONLY_SHAPE } = await import('../../src/lint/checks.js');
  const { RED_LOCK_NOTE } = await import('../../src/agent/tdd.js');
  assert.equal(TEST_ONLY_SHAPE, 'a ticket that changes only tests: every row Kind "after: test-only" on a real level, a test-change row for each existing test file whose lines change, each file once in the Code map; a shared helper may stay in the test file, or go in a support file when the ticket allows another file');
  const unknown = lint(bkt59().replace('| unit | after: test-only |', '| none | after: test-only |')).find((p) => p.code === 'plan-level');
  assert.match(unknown.hint, /a shared helper may stay in the test file/);
  assert.doesNotMatch(unknown.hint, /shared helpers in a support file/);
  const red = lint(bkt59().replace('| unit | after: test-only |', '| unit | red |')).find((p) => p.code === 'plan-red-lock');
  assert.match(red.hint, /make every row after: test-only\. This is a ticket that changes only tests: .*a shared helper may stay in the test file/);
  assert.match(RED_LOCK_NOTE, /^with red rows, helpers and stubs go in a support file, never in a red test file, and new red tests go in a new test file, not one whose older tests change; /);
  assert.match(RED_LOCK_NOTE, /if the ticket changes only tests, every row is after: test-only, and a helper may stay in the test file$/);
});

test('51n G3: a bug\'s AC whose only row is no-test is refused; with a red row beside it, accepted; a story\'s, accepted', () => {
  const MAP = [`| \`app/Holidays/Window.php\` | \`Window::allows\` | change |`];
  const bug = (tests) => plan({ type: 'bug', map: MAP, tests });
  const red = `| a year past the window | \`tests/Unit/WindowTest.php::test_beyond\` | \`Window::allows\` | AC-PMT-31.1 | unit | red |`;
  const only = bug([red, `| only one file | | | AC-PMT-31.2 | no-test: ${ONE_FILE} | |`]);
  const g3 = lint(only).filter((p) => p.code === 'plan-tdd');
  assert.equal(g3.length, 1, JSON.stringify(lint(only)));
  assert.match(g3[0].reason, /a bug's AC needs a test; a no-test row can't be its only row \(AC-PMT-31\.2\)/);
  assert.deepEqual(codes(bug([red, `| only one file | | | AC-PMT-31.1 | no-test: ${ONE_FILE} | |`, `| two | \`tests/Unit/WindowTest.php::test_two\` | \`Window::allows\` | AC-PMT-31.2 | unit | red |`])), []);
  // The "at least one red row" rule stays.
  assert.ok(codes(bug([`| a | \`tests/Unit/WindowTest.php::test_a\` | \`Window::allows\` | AC-PMT-31.1, AC-PMT-31.2 | unit | after: a config read |`])).includes('plan-tdd'));
  // A story's no-test-only AC is fine.
  assert.deepEqual(codes(plan({ map: MAP, tests: [red, `| only one file | | | AC-PMT-31.2 | no-test: ${ONE_FILE} | |`] })), []);
});

test('51n F119: every row no-test on a tests: required ticket is a warning, not a refusal', () => {
  const all = plan({ map: ['| `docs/x.md` | `x` | change |'], tests: [`| a | | | AC-PMT-31.1, AC-PMT-31.2 | no-test: docs only; the review reads them | |`] });
  const p = lint(all);
  assert.deepEqual(p.map((x) => `${x.severity} ${x.code}: ${x.reason}`), ['warning plan-no-test: no AC has a test: check that none is behaviour']);
  assert.deepEqual(lint(all.replace('tests: required', 'tests: optional')), []);
});
