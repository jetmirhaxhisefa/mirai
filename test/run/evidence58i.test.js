import { test } from 'node:test';
import assert from 'node:assert/strict';

import { qaReportView, settleInternal } from '../../src/agent/qa.js';
import { renderQaReport } from '../../src/reports/render.js';
import { qaOutcome } from '../../src/agent/qa.js';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { REGISTRY_DIR } from '../../src/cli/commands/lint.js';
import { loadRegistry } from '../../src/config/registry.js';
import { lintPaths } from '../../src/lint/lint.js';
import { acEvidence, evidenceProblems } from '../../src/tickets/evidence.js';

// Unit 58i (58i-15, Jet's A 2026-12-22, after BKT-61's QA park: .1 .2 .7 came back unclear-ac because
// internal behaviour was written as if visible, and QA ignored the tests that prove it). Each
// criterion names its proof: `- Evidence: screen | endpoint | test <name> | command <name>` under
// it. From story@v4 / bug@v3 the ticket lint fails a criterion with none. An internal criterion
// (`test …`) is proven by its named tests: QA gets their result and judges from it; never
// unclear-ac for "no screen shows it".

const ticket = (evidence2, template = 'story@v4') => `---
id: PMT-31
type: story
template: ${template}
repo: "."
risk: normal
size: M
verify: "Rename a team on staging."
---
# Renaming a team keeps its members

## Description

A manager renames a team and its members stay.

## Acceptance criteria

- AC-PMT-31.1: The members stay listed after a rename
  - Given a team with members
  - When a manager renames it
  - Then the team page lists the same members under the new name
  - Evidence: screen
- AC-PMT-31.2: The rename keeps the membership rows
  - Given a team with three membership rows
  - When it is renamed
  - Then the same three rows point at it
${evidence2 ? `  - Evidence: ${evidence2}\n` : ''}`;

test('58i-15: each criterion\'s evidence is read from its "Evidence:" line', () => {
  assert.deepEqual(acEvidence(ticket('test unit:RenameKeepsMembershipTest')), { 'AC-PMT-31.1': { kind: 'screen' }, 'AC-PMT-31.2': { kind: 'test', name: 'unit:RenameKeepsMembershipTest' } });
  assert.deepEqual(acEvidence(ticket('command qa-mysql-migrate'))['AC-PMT-31.2'], { kind: 'command', name: 'qa-mysql-migrate' });
  assert.deepEqual(acEvidence(ticket(null))['AC-PMT-31.2'], undefined);
});

test('58i-15: the ticket lint refuses a criterion without evidence (story@v4); an older template keeps passing', async () => {
  const bad = evidenceProblems(ticket(null), { template: 'story@v4' });
  assert.deepEqual(bad.map((p) => [p.code, p.ac]), [['ac-evidence', 'AC-PMT-31.2']]);
  assert.match(bad[0].reason, /AC-PMT-31\.2 names no evidence/);
  assert.deepEqual(evidenceProblems(ticket('endpoint'), { template: 'story@v4' }), []);
  assert.deepEqual(evidenceProblems(ticket('a hunch'), { template: 'story@v4' }).map((p) => p.code), ['ac-evidence']);
  assert.deepEqual(evidenceProblems(ticket(null, 'story@v3'), { template: 'story@v3' }), [], 'tickets written before 58i keep passing');
  const r = lintOne('tickets/PMT-31.md', ticket(null));
  assert.ok(r.some((p) => p.code === 'ac-evidence'), JSON.stringify(r.map((p) => p.code)));
  const ok = lintOne('tickets/PMT-31.md', ticket('test unit:RenameKeepsMembershipTest'));
  assert.ok(!ok.some((p) => p.code === 'ac-evidence'));
});

// The ticket lint over one file, as mirai lint runs it.
function lintOne(path, text) {
  const root = mkdtempSync(join(tmpdir(), 'mirai-evidence-'));
  const full = join(root, 'docs', 'mirai', path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
  return lintPaths({ root, paths: [root], registry: loadRegistry(REGISTRY_DIR), docsRoot: 'docs/mirai', project: { repos: ['.'] } }).problems;
}

// Ivy's verdict, stubbed: the internal criterion came back unclear-ac ("no screen shows it").
const verdict = () => ({ verdict: 'inconclusive', acs: [
  { ac: 'AC-PMT-31.1', result: 'pass', surface: 'screen', evidence: [{ kind: 'screenshot', ref: 'r1/a.png' }] },
  { ac: 'AC-PMT-31.2', result: 'inconclusive', surface: 'internal', cause: 'unclear-ac', proposal: 'no screen shows the rows', evidence: [] },
], issues: [] });

test('58i-15: a stubbed QA on an internal criterion: its named test passes → pass; fails → FAIL; never inconclusive', () => {
  const ev = acEvidence(ticket('test unit:RenameKeepsMembershipTest'));
  const pass = settleInternal(verdict(), ev, { 'AC-PMT-31.2': [{ test: 'unit:RenameKeepsMembershipTest', outcome: 'pass', run: 't-1' }] });
  assert.equal(pass.acs[1].result, 'pass');
  assert.equal(pass.acs[1].cause, undefined);
  assert.equal(qaOutcome(pass), 'pass');
  const fail = settleInternal(verdict(), ev, { 'AC-PMT-31.2': [{ test: 'unit:RenameKeepsMembershipTest', outcome: 'fail', run: 't-2' }] });
  assert.equal(fail.acs[1].result, 'fail');
  assert.equal(qaOutcome(fail), 'fail');
  assert.match(fail.acs[1].note, /unit:RenameKeepsMembershipTest failed/);
  // No result for the test (it didn't run): MIRAI says so; still not unclear-ac.
  const none = settleInternal(verdict(), ev, {});
  assert.notEqual(none.acs[1].cause, 'unclear-ac');
});

test('58i-15: the QA report is written from a settled verdict (its named tests as test evidence); a verdict with no internal criterion is passed on as it is', () => {
  const ev = acEvidence(ticket('test unit:RenameKeepsMembershipTest'));
  const results = { 'AC-PMT-31.2': [{ test: 'unit:RenameKeepsMembershipTest', outcome: 'pass', run: 't-1' }] };
  const pass = settleInternal(verdict(), ev, results);
  const report = renderQaReport({ ticket: 'PMT-31', round: 1, verdict: qaReportView(pass, results) });
  assert.match(report, /\| AC-PMT-31\.2 \| internal \| pass \| test: t-1 \|/);
  assert.match(report, /Pass\./);
  const failed = { 'AC-PMT-31.2': [{ test: 'unit:RenameKeepsMembershipTest', outcome: 'fail', run: 't-2' }] };
  assert.match(renderQaReport({ ticket: 'PMT-31', round: 1, verdict: qaReportView(settleInternal(verdict(), ev, failed), failed) }), /Fail\./);
  const plain = verdict();
  assert.equal(settleInternal(plain, acEvidence(ticket('screen')), {}), plain, 'the same object');
});

// F276 (58i rehearsal, 2026-12-23, SAMPLE-601): the Evidence lines named tests the documented way
// (`test feature:TeamRoleModelTest`); MIRAI passed that string as a test ID, the runner refused it,
// and the refusal was settled as a FAIL of four passing criteria: Kai disputed, the ticket parked.
test('F276: a named test is found by its file name (a level or suite word before the colon) and run as that file', async () => {
  const { proveInternal, namedTest } = await import('../../src/agent/qa.js');
  assert.deepEqual(namedTest('feature:TeamRoleModelTest', ['unit']), { level: 'unit', name: 'TeamRoleModelTest' });
  assert.deepEqual(namedTest('unit:TeamRoleModelTest', ['e2e', 'unit']), { level: 'unit', name: 'TeamRoleModelTest' });
  assert.deepEqual(namedTest('tests/a.test.js::adds', ['unit']), { level: 'unit', name: 'tests/a.test.js::adds' });
  const calls = [];
  const testRun = async (o) => { calls.push(o); return { outcome: 'pass', id: `t-${calls.length}` }; };
  const find = (root, name) => (name === 'TeamRoleModelTest' ? ['backend/tests/Feature/TeamRoleModelTest.php'] : []);
  const levels = [{ name: 'unit' }, { name: 'qa-mysql-migrate', qa_command: true }];
  const r = await proveInternal({ cwd: '/r', env: {}, evidence: { 'AC-1': { kind: 'test', name: 'feature:TeamRoleModelTest' }, 'AC-2': { kind: 'test', name: 'feature:NoSuchTest' } }, levels, testRun, find });
  assert.deepEqual(calls.map((c) => [c.name, c.path, c.test]), [['unit', 'backend/tests/Feature/TeamRoleModelTest.php', undefined]]);
  assert.deepEqual(r['AC-1'], [{ test: 'feature:TeamRoleModelTest', outcome: 'pass', run: 't-1' }]);
  assert.equal(r['AC-2'][0].outcome, 'error');
  assert.match(r['AC-2'][0].why, /no test file named NoSuchTest/);
});

test('F276: a named test that didn\'t run is inconclusive (named, with why), never a FAIL', () => {
  const ev = acEvidence(ticket('test feature:TeamRoleModelTest'));
  const s = settleInternal(verdict(), ev, { 'AC-PMT-31.2': [{ test: 'feature:TeamRoleModelTest', outcome: 'error', run: null, why: 'a test ID is <file>::<test name>' }] });
  assert.equal(s.acs[1].result, 'inconclusive');
  assert.notEqual(s.acs[1].cause, 'unclear-ac');
  assert.match(s.acs[1].proposal, /didn't run \(a test ID is/);
  assert.notEqual(qaOutcome(s), 'fail');
});

test('F276: findTestFile finds one file by its name without extension, and skips vendor and node_modules', async () => {
  const { findTestFile } = await import('../../src/agent/qa.js');
  const root = mkdtempSync(join(tmpdir(), 'mirai-f276-'));
  for (const p of ['backend/tests/Feature/TeamRoleModelTest.php', 'backend/vendor/x/TeamRoleModelTest.php', 'frontend/node_modules/y/TeamRoleModelTest.php', 'backend/tests/Unit/Two.php', 'frontend/src/Two.ts', 'frontend/src/Form.tsx', 'frontend/src/Form.test.tsx', 'e2e/tests/change.spec.ts']) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), '');
  }
  assert.deepEqual(findTestFile(root, 'TeamRoleModelTest'), ['backend/tests/Feature/TeamRoleModelTest.php']);
  assert.equal(findTestFile(root, 'Two').length, 2, 'two files: the caller says so');
  assert.deepEqual(findTestFile(root, 'Nope'), []);
  // The trial of 58j (SAMPLE-626): the planner writes a frontend test's file name with its extension.
  assert.deepEqual(findTestFile(root, 'Form.test.tsx'), ['frontend/src/Form.test.tsx']);
  assert.deepEqual(findTestFile(root, 'change.spec.ts'), ['e2e/tests/change.spec.ts']);
  // F348 (SAMPLE-637): the planner names it by its path in the repo, or by the end of that path.
  assert.deepEqual(findTestFile(root, 'backend/tests/Feature/TeamRoleModelTest.php'), ['backend/tests/Feature/TeamRoleModelTest.php']);
  assert.deepEqual(findTestFile(root, './Feature/TeamRoleModelTest'), ['backend/tests/Feature/TeamRoleModelTest.php']);
  assert.deepEqual(findTestFile(root, 'src/Two'), ['frontend/src/Two.ts'], 'a path tells two files of one name apart');
  assert.deepEqual(findTestFile(root, 'ature/TeamRoleModelTest.php'), [], 'whole folder names only');
  assert.deepEqual(findTestFile(root, '../TeamRoleModelTest.php'), []);
  mkdirSync(join(root, 'old/frontend/src'), { recursive: true });
  writeFileSync(join(root, 'old/frontend/src/Form.test.tsx'), '');
  assert.deepEqual(findTestFile(root, 'frontend/src/Form.test.tsx'), ['frontend/src/Form.test.tsx'], 'the whole path is that file');
  assert.equal(findTestFile(root, 'src/Form.test.tsx').length, 2);
});

test('F348: with no level named, the level whose service mounts the file runs it; a short name before :: finds its file', async () => {
  const { proveInternal } = await import('../../src/agent/qa.js');
  const { parseEvidence } = await import('../../src/tickets/evidence.js');
  assert.deepEqual(parseEvidence('test `./frontend/src/Form.test.tsx`'), { kind: 'test', name: 'frontend/src/Form.test.tsx' });
  const ran = [];
  const run = (evidence, fail = 'bad-path') => proveInternal({
    cwd: '/r', env: {}, evidence, levels: [{ name: 'unit' }, { name: 'frontend' }],
    find: (_root, n) => (n === 'SumTest.php' ? ['backend/tests/SumTest.php'] : [n]),
    testRun: async (o) => {
      ran.push([o.name, o.path ?? o.test]);
      if (o.name === 'unit' && o.path) throw Object.assign(new Error('not mounted'), { code: fail });
      return { outcome: 'pass', id: 't-1' };
    },
  });
  const of = async (name, fail) => (await run({ 'AC-1': { kind: 'test', name } }, fail))['AC-1'].map((x) => x.outcome);
  assert.deepEqual(await of('frontend/src/Form.test.tsx'), ['pass']);
  assert.deepEqual(await of('SumTest.php::test_x'), ['pass']);
  assert.deepEqual(ran, [['unit', 'frontend/src/Form.test.tsx'], ['frontend', 'frontend/src/Form.test.tsx'], ['unit', 'backend/tests/SumTest.php::test_x']]);
  assert.deepEqual(await of('unit:frontend/src/Form.test.tsx'), ['error'], 'a named level stays the one asked');
  assert.deepEqual(await of('frontend/src/Form.test.tsx', 'docker-down'), ['error'], 'another fault is no reason to try elsewhere');
});
