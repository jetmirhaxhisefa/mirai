import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { reviewDiff } from '../../src/review/diff.js';
import { CHANGED_WHY, followupPrompt, hunksFor, isTestFile, RELATED_MAX_FILES, testSubject, unreadFiles, unreadLine, wholeChangeInputs } from '../../src/review/whole-change.js';
import { gitIn, tempDir } from '../tests/run-fixture.js';

// Unit 55 (55-29, 55-30, 55-31; F96, F102): the review's whole-change inputs. No launch, no Docker:
// these run on Ubuntu too.

function repo(files) {
  const root = join(tempDir('whole'), 'r');
  mkdirSync(root);
  const home = tempDir('home');
  const git = gitIn(root, home);
  const env = { PATH: '/usr/bin:/bin', HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  git('init', '-q', '-b', 'main');
  const put = (all) => {
    for (const [p, body] of Object.entries(all)) {
      mkdirSync(join(root, p, '..'), { recursive: true });
      if (body === null) git('rm', '-q', p);
      else writeFileSync(join(root, p), body);
    }
    git('add', '-A');
    git('commit', '-qm', 'c');
    return git('rev-parse', 'HEAD');
  };
  const base = put(files);
  return { root, env, git, base, put };
}

const BIG = 4 * 1024 * 1024;
const inputsFor = (r, from, to, opts = {}) => {
  const diff = reviewDiff({ root: r.root, env: r.env, from, to, maxBytes: BIG });
  return { diff, w: wholeChangeInputs({ root: r.root, env: r.env, head: to, files: diff.files, patch: diff.patch, bytes: opts.bytes ?? BIG, slots: opts.slots ?? 25, budgetBytes: opts.budget ?? BIG }) };
};

test('55-29: a 3-file change: three files whole, each in the index with its path; a deleted file named, not copied', () => {
  const r = repo({ 'app/A.php': 'a1\n', 'app/B.php': 'b1\n', 'app/Gone.php': 'gone\n', 'README.md': 'x\n' });
  const head = r.put({ 'app/A.php': 'a1\na2\n', 'app/B.php': 'b2\n', 'app/C.php': 'c\n', 'app/Gone.php': null });
  const { w } = inputsFor(r, r.base, head);
  assert.deepEqual(w.changed_given.sort(), ['app/A.php', 'app/B.php', 'app/C.php']);
  const changed = w.entries.filter((e) => e.name.startsWith('changed-'));
  assert.equal(changed.length, 3);
  for (const e of changed) {
    assert.equal(e.why, CHANGED_WHY);
    assert.match(e.name, /^changed-\d\d\.txt$/);
  }
  assert.equal(w.inputs[changed.find((e) => e.path === 'app/A.php').name], 'a1\na2\n');
  assert.deepEqual(w.deleted, ['app/Gone.php']);
  assert.ok(!changed.some((e) => e.path === 'app/Gone.php'));
  assert.deepEqual(w.not_given, []);
});

test('55-29: over budget: the largest changed file is left out by name (not_given), the rest given', () => {
  const r = repo({ 'app/Small.php': 's\n', 'app/Large.php': 'l\n' });
  const head = r.put({ 'app/Small.php': 's2\n', 'app/Large.php': `${'x'.repeat(5000)}\n` });
  const { w } = inputsFor(r, r.base, head, { bytes: 1000 });
  assert.deepEqual(w.changed_given, ['app/Small.php']);
  assert.equal(w.not_given.length, 1);
  assert.equal(w.not_given[0].path, 'app/Large.php');
  assert.match(w.not_given[0].why, /checkout/);
  // No input-file slot left: named too.
  const { w: none } = inputsFor(r, r.base, head, { slots: 0 });
  assert.deepEqual(none.changed_given, []);
  assert.deepEqual(none.not_given.map((x) => x.path).sort(), ['app/Large.php', 'app/Small.php']);
});

test('55-30: test names: Foo → FooTest.php, foo.test.ts, test_foo.py, foo_spec.rb', () => {
  assert.equal(testSubject('tests/Unit/HolidayControllerTest.php'), 'holidaycontroller');
  assert.equal(testSubject('src/foo.test.ts'), 'foo');
  assert.equal(testSubject('tests/test_foo.py'), 'foo');
  assert.equal(testSubject('spec/foo_spec.rb'), 'foo');
  assert.equal(testSubject('app/Foo.php'), null);
  assert.ok(isTestFile('lib/foo_spec.rb'));
  assert.ok(!isTestFile('app/Foo.php'));
});

test('55-30 (F96): a controller with a year rule: its old tests on fixed years, in another file, are given with "mentions HolidayController"', () => {
  const r = repo({
    'app/Http/Controllers/HolidayController.php': '<?php\nclass HolidayController { function index($year) { return $year >= 2020; } }\n',
    'tests/Feature/PublicHolidaysTest.php': '<?php\n// uses HolidayController for 2021 and 2022\nclass PublicHolidaysTest {}\n',
    'tests/Unit/HolidayControllerTest.php': '<?php\nclass HolidayControllerTest {}\n',
    'tests/Unit/OtherTest.php': '<?php\nclass OtherTest {}\n',
  });
  const head = r.put({ 'app/Http/Controllers/HolidayController.php': '<?php\nclass HolidayController { function index($year) { return $year >= 2024 && $year <= 2026; } }\n' });
  const { w } = inputsFor(r, r.base, head);
  const byPath = Object.fromEntries(w.related_tests.map((t) => [t.path, t]));
  assert.equal(byPath['tests/Feature/PublicHolidaysTest.php'].why, 'mentions HolidayController');
  assert.equal(byPath['tests/Unit/HolidayControllerTest.php'].why, 'named for HolidayController.php');
  assert.ok(!byPath['tests/Unit/OtherTest.php']);
  const list = JSON.parse(w.inputs['related-tests.json']).related_tests;
  const feature = list.find((t) => t.path === 'tests/Feature/PublicHolidaysTest.php');
  assert.match(feature.file, /^related-\d\d\.txt$/);
  assert.match(w.inputs[feature.file], /2021 and 2022/);
});

test('55-30: test files in the diff come first; at most 20, and a quarter of the budget', () => {
  const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`tests/T${i}Test.php`, `<?php // WidgetService ${i}\n`]));
  const r = repo({ 'app/WidgetService.php': '<?php\n', ...many });
  const head = r.put({ 'app/WidgetService.php': '<?php // v2\n', 'tests/Zed/NewWidgetTest.php': '<?php // new\n' });
  const { w } = inputsFor(r, r.base, head);
  assert.equal(w.related_tests.length, RELATED_MAX_FILES);
  assert.equal(w.related_tests[0].path, 'tests/Zed/NewWidgetTest.php');
  assert.equal(w.related_tests[0].why, 'a test file this change touches');
  // A small budget: a quarter of it holds only a few; the rest are named, not given.
  const { w: small } = inputsFor(r, r.base, head, { budget: 400 });
  const given = small.related_tests.filter((t) => t.given).length;
  assert.ok(given >= 1 && given < RELATED_MAX_FILES, `given ${given}`);
  const relBytes = Object.entries(small.inputs).filter(([n]) => n.startsWith('related-') && n !== 'related-tests.json').reduce((s, [, t]) => s + Buffer.byteLength(t), 0);
  assert.ok(relBytes <= 100, `related bytes ${relBytes}`);
});

test('55-31: unread files: neither read in the checkout nor as their input file; null when no stream was kept', () => {
  const entries = [{ name: 'changed-01.txt', path: 'a.php' }, { name: 'changed-02.txt', path: 'b.php' }];
  const paths = ['a.php', 'b.php', 'c.php'];
  assert.deepEqual(unreadFiles(paths, [{ kept: true, read: ['input: changed-01.txt', 'c.php'] }], entries), ['b.php']);
  assert.deepEqual(unreadFiles(paths, [{ kept: true, read: ['a.php'] }, { kept: true, read: ['input: changed-02.txt', 'c.php'] }], entries), []);
  assert.equal(unreadFiles(paths, [{ kept: false, read: [] }], entries), null);
  assert.equal(unreadFiles(paths, [null], entries), null);
});

test('55-31: the follow-up\'s hunks are only its files; its prompt names them; the line says who didn\'t read what', () => {
  const patch = 'diff --git a/a.php b/a.php\n@@ -1 +1 @@\n1 +A\ndiff --git a/b.php b/b.php\n@@ -1 +1 @@\n1 +B\n';
  assert.equal(hunksFor(patch, ['b.php']), 'diff --git a/b.php b/b.php\n@@ -1 +1 @@\n1 +B\n');
  assert.match(followupPrompt({ ticket: 'PMT-31', files: ['b.php'] }), /didn't read these changed files whole: b\.php/);
  assert.match(followupPrompt({ ticket: 'PMT-31', files: ['b.php'] }), /blocking finding/);
  assert.equal(unreadLine({ unread: ['b.php', 'c.php'] }), 'Rex didn\'t read: b.php, c.php');
  assert.equal(unreadLine({ unread: [] }), null);
  assert.equal(unreadLine({}), null);
});
