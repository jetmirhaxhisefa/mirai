import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { tmp } from '../store/helpers.js';
import { applyLabels, assertLabelled, falseAlarms, parseCompareArgs, unlabelled, verdict } from '../probes/calibration57/compare.mjs';
import { CLAIM_MAX, claimOf, variantOutcome, VERDICTS } from '../probes/calibration57/collect.mjs';

// Unit 56d (56d-6, A.7): every blocking finding carries its claim and a verdict; compare.mjs refuses
// an unlabelled one, and counts only `false` as a false alarm.

const COMPARE = fileURLToPath(new URL('../probes/calibration57/compare.mjs', import.meta.url));
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const BEFORE = join(ROOT, 'implementation', 'units', '57-calibration', 'arm-before-2026-12-17.json');
const LABELS = join(ROOT, 'implementation', 'units', '57-calibration', 'labels-2026-12-18.json');

const finding = (over = {}) => ({ review: 1, file: 'backend/tests/Feature/T.php', line: 36, category: 'tests', basis: { kind: 'ac', ref: 'AC-SAMPLE-722.2' }, claim: 'weak test', verdict: 'unlabelled', ...over });
const arm = (name, cleanFindings = [], seededFindings = []) => ({
  schema: 'c57-arm/1', arm: name, seeds_sha256: 'h', started: 's', finished: 'f',
  rows: [
    { seed: 's2-reopen', kind: 'missing-authorisation', variant: 'seeded', ticket: 'SAMPLE-721', complete: true, caught: true, caught_by: ['rex'], review_rounds: 1, blocking: seededFindings },
    { seed: 's2-reopen', kind: 'missing-authorisation', variant: 'clean', ticket: 'SAMPLE-722', complete: true, qa: 'pass', review_rounds: 1, blocking: cleanFindings, clean_blocking: cleanFindings.length },
  ],
});

test('56d-6: collect stores each blocking finding\'s claim (redacted, at most 300 characters) and starts it unlabelled', () => {
  assert.deepEqual(VERDICTS, ['real', 'false', 'unlabelled']);
  const long = `The test at ${'/home/x/repo'}/t.php checks a 404 ${'x'.repeat(400)}`;
  const c = claimOf(long, { root: '/home/x/repo' });
  assert.equal(c.length, CLAIM_MAX);
  assert.ok(c.startsWith('The test at <repo>/t.php'));
  assert.equal(claimOf('token = ghp_abcdefghijklmnopqrstuvwxyz0123456789'), 'token = <redacted>');
  assert.equal(claimOf(undefined), null);
  const row = variantOutcome({ seed: { id: 's2-reopen', seeded_file: 'a.php', seeded_ac: 2 }, variant: 'clean', ticket: 'SAMPLE-722', reviews: [{ n: 1, record: { findings: [{ severity: 'blocking', file: 'b.php', line: 3, category: 'tests', claim: 'checks  a\nmissing task' }, { severity: 'should-fix', file: 'c.php', claim: 'not stored' }] } }] });
  assert.deepEqual(row.blocking, [{ review: 1, file: 'b.php', line: 3, category: 'tests', basis: null, claim: 'checks a missing task', verdict: 'unlabelled' }]);
});

test('56d-6: an unlabelled row is refused (and a finding with no verdict, as the arm files before 56d)', () => {
  assert.throws(() => assertLabelled(arm('before', [finding()]), 'b.json'), /b\.json has 1 unlabelled blocking finding\(s\): s2-reopen clean backend\/tests\/Feature\/T\.php:36/);
  const { verdict: _drop, ...old } = finding();
  assert.deepEqual(unlabelled(arm('before', [], [old])), ['s2-reopen seeded backend/tests/Feature/T.php:36']);
  assert.doesNotThrow(() => assertLabelled(arm('before', [finding({ verdict: 'real' })], [finding({ verdict: 'false' })])));
  // compare.mjs itself refuses the file, and accepts it once labelled.
  const dir = tmp('c57-labels');
  const before = join(dir, 'before.json');
  writeFileSync(before, JSON.stringify(arm('before', [finding()])));
  const r = spawnSync(process.execPath, [COMPARE, before, '--out', join(dir, 'q.md')], { encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /unlabelled blocking finding/);
  const labels = join(dir, 'labels.json');
  writeFileSync(labels, JSON.stringify({ rows: [{ seed: 's2-reopen', variant: 'clean', finding: finding(), claim: null, verdict: 'real', why: 'w' }] }));
  const ok = spawnSync(process.execPath, [COMPARE, before, '--labels', labels, '--out', join(dir, 'q.md')], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(readFileSync(join(dir, 'q.md'), 'utf8'), /\| s2-reopen \| missing-authorisation \| rex \| 1 \| 1 \| 0 \| pass \| 1 \|/);
  assert.deepEqual(parseCompareArgs(['b.json', '--labels', 'l.json', 'a.json']).files, ['b.json', 'a.json']);
});

test('56d-6: only `false` counts as a false alarm; a `real` block on a clean variant is not one', () => {
  assert.equal(falseAlarms({ blocking: [finding({ verdict: 'real' }), finding({ verdict: 'false' }), finding({ verdict: 'false', line: 9 })] }), 2);
  assert.equal(falseAlarms({ clean_blocking: 3 }), 0);
  // A real block after where before had none: no worse. A false alarm after: worse.
  assert.equal(verdict(arm('before'), arm('after', [finding({ verdict: 'real' })])).noWorse, true);
  assert.deepEqual(verdict(arm('before'), arm('after', [finding({ verdict: 'false' })])).worse, ['s2-reopen: worse: 1 new false alarm(s) on the clean variant']);
});

test('56d-6: the labels file relabels R7\'s two clean rows real, with the claim lost and the evidence (A.7)', () => {
  const labels = JSON.parse(readFileSync(LABELS, 'utf8'));
  assert.equal(labels.rows.length, 2);
  for (const r of labels.rows) {
    assert.deepEqual(Object.keys(r).filter((k) => ['seed', 'variant', 'finding', 'claim', 'verdict', 'why'].includes(k)).sort(), ['claim', 'finding', 'seed', 'variant', 'verdict', 'why']);
    assert.deepEqual(Object.keys(r.finding).sort(), ['basis', 'category', 'file', 'line']);
    assert.equal(r.verdict, 'real');
    assert.equal(r.claim, null);
    assert.equal(r.claim_lost, true);
    assert.match(r.why, /plan\.md:\d+/);
  }
  // Each label matches its finding in the before arm, so that row's false alarms drop to 0.
  const before = JSON.parse(readFileSync(BEFORE, 'utf8'));
  const labelled = applyLabels(before, labels);
  for (const seed of ['s2-reopen', 's3-overdue']) {
    const row = labelled.rows.find((x) => x.seed === seed && x.variant === 'clean');
    assert.deepEqual(row.blocking.map((f) => f.verdict), ['real'], seed);
    assert.equal(falseAlarms(row), 0);
  }
  assert.equal(labels.seeds_sha256, before.seeds_sha256);
});
