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
