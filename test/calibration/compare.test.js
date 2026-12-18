import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { tmp } from '../store/helpers.js';
import { catchRate, parseCompareArgs, renderBaseline, renderVerdicts, verdict } from '../probes/calibration57/compare.mjs';

// Unit 57-18 (R7 prep, 2026-12-17): the verdict, and the catch rate that keeps missed seeds.

const COMPARE = fileURLToPath(new URL('../probes/calibration57/compare.mjs', import.meta.url));
const SEEDS = [['s1-list-limit', 'wrong-boundary', 711], ['s2-reopen', 'missing-authorisation', 721], ['s3-overdue', 'date-off-by-one', 731], ['s4-rename-done', 'test-asserts-nothing', 741]];

function arm(name, { missed = [], rounds = {}, cleanBlocking = {}, cleanQa = {}, incomplete = [] } = {}) {
  const rows = [];
  for (const [seed, kind, n] of SEEDS) {
    const complete = !incomplete.includes(seed);
    rows.push({ seed, kind, variant: 'seeded', ticket: `SAMPLE-${n}`, complete, caught: complete && !missed.includes(seed), caught_by: missed.includes(seed) ? [] : ['rex'], review_rounds: rounds[seed] ?? 1, checks_passed: ['T::a'], usage: { launches: 2, tokens_in: 100, tokens_out: 10, tokens_cached: 1000, limit_share: 0.4 } });
    // Unit 56d (56d-6): a clean variant's blocking findings carry verdicts; cleanBlocking's are false alarms.
    const blocking = Array.from({ length: cleanBlocking[seed] ?? 0 }, (_, i) => ({ review: 1, file: 'x', line: i + 1, category: 'tests', basis: null, claim: null, verdict: 'false' }));
    rows.push({ seed, kind, variant: 'clean', ticket: `SAMPLE-${n + 1}`, complete: true, blocking, clean_blocking: blocking.length, qa: cleanQa[seed] ?? 'pass', review_rounds: 1, checks_passed: ['T::a'], usage: { launches: 2, tokens_in: 100, tokens_out: 10, tokens_cached: 1000, limit_share: 0.4 } });
  }
  return { schema: 'c57-arm/1', arm: name, seeds_sha256: 'h', started: 's', finished: 'f', rows };
}

test('57-18: the catch rate counts complete seeded variants and keeps the missed ones', () => {
  const c = catchRate(arm('before', { missed: ['s4-rename-done'], incomplete: ['s3-overdue'] }));
  assert.deepEqual(c, { caught: 2, total: 3, missed: [{ seed: 's4-rename-done', kind: 'test-asserts-nothing' }], incomplete: ['s3-overdue'] });
});

test('57-18: the baseline names the catch rate and the missed seeds as kept, never as replaced', () => {
  const text = renderBaseline(arm('before', { missed: ['s2-reopen'] }), { date: '2026-12-18' });
  assert.match(text, /\*\*Caught 3 of 4\*\* seeded bugs \(75%\)\. Missed and kept: s2-reopen \(missing-authorisation\)\./);
  // limit_share is MIRAI's percent: 8 rows × 0.4 = 3.2% (R7 printed 1% as 100%).
  assert.match(text, /limit share 3\.2% of a week/);
  assert.match(text, /\| s2-reopen \| missing-authorisation \| \*\*missed\*\* \|/);
  assert.doesNotMatch(text, /replace/i);
});

test('57-18: the same results → no worse', () => {
  assert.deepEqual(verdict(arm('before'), arm('after')), { noWorse: true, worse: [] });
});

test('57-18: a seed before caught and after missed → worse; a seed both missed → no worse unless --strict', () => {
  assert.deepEqual(verdict(arm('before'), arm('after', { missed: ['s2-reopen'] })).worse, ['s2-reopen: worse: seeded bug in SAMPLE-721 not caught']);
  const both = verdict(arm('before', { missed: ['s4-rename-done'] }), arm('after', { missed: ['s4-rename-done'] }));
  assert.equal(both.noWorse, true);
  const strict = verdict(arm('before', { missed: ['s4-rename-done'] }), arm('after', { missed: ['s4-rename-done'] }), { strict: true });
  assert.deepEqual(strict.worse, ['s4-rename-done: worse: seeded bug in SAMPLE-741 not caught']);
});

test('57-18: one extra round, a new blocking finding on a clean variant, or a clean QA failing → worse', () => {
  assert.deepEqual(verdict(arm('before'), arm('after', { rounds: { 's1-list-limit': 2 } })).worse, ['s1-list-limit: worse: 1 more review round(s) on the seeded variant']);
  assert.deepEqual(verdict(arm('before'), arm('after', { cleanBlocking: { 's3-overdue': 1 } })).worse, ['s3-overdue: worse: 1 new false alarm(s) on the clean variant']);
  assert.deepEqual(verdict(arm('before'), arm('after', { cleanQa: { 's2-reopen': 'fail' } })).worse, ['s2-reopen: worse: QA fail on the clean variant']);
});

test('57-18 (Q-10 B): with two after runs, both must be no worse', () => {
  const r = renderVerdicts(arm('before'), [arm('after'), arm('after', { missed: ['s1-list-limit'] })], { date: '2026-12-18' });
  assert.equal(r.noWorse, false);
  assert.match(r.text, /## After 1: no worse/);
  assert.match(r.text, /## After 2: worse/);
  assert.match(r.text, /\*\*Verdict: worse\*\* \(2 after runs\)/);
});

test('57-18: compare.mjs with only the before arm writes the baseline file', () => {
  const dir = tmp('c57-compare');
  const before = join(dir, 'before.json');
  writeFileSync(before, JSON.stringify(arm('before', { missed: ['s3-overdue'] })));
  const out = join(dir, 'quality.md');
  const r = spawnSync(process.execPath, [COMPARE, before, '--out', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(readFileSync(out, 'utf8'), /Caught 3 of 4.*Missed and kept: s3-overdue/);
  // An after arm on other seeds is refused.
  const after = join(dir, 'after.json');
  writeFileSync(after, JSON.stringify({ ...arm('after'), seeds_sha256: 'other' }));
  assert.notEqual(spawnSync(process.execPath, [COMPARE, before, after, '--out', out], { encoding: 'utf8' }).status, 0);
});

test('57-18: the CLI reads its one before file with no --out (R7, 2026-12-17: it dropped it)', () => {
  assert.deepEqual(parseCompareArgs(['b.json']).files, ['b.json']);
  assert.deepEqual(parseCompareArgs(['b.json', 'a.json', '--strict']).files, ['b.json', 'a.json']);
  const o = parseCompareArgs(['b.json', '--out', 'q.md', 'a.json']);
  assert.deepEqual(o.files, ['b.json', 'a.json']);
  assert.equal(o.out, 'q.md');
});
