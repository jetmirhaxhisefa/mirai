#!/usr/bin/env node
// Unit 56d (56d-14): every test file new or changed since the merge base with origin/main, run 3
// times. node scripts/thrice.mjs [--base <ref>] [--part <i>/<n>] (default origin/main, which CI replaces
// with the pull request's base, and every file; a part is every n-th file, so n parts run them all).
//
// A test file is `test/**/*.test.js`. "Changed" is against the merge base of HEAD and the base:
// committed, staged, unstaged and untracked files alike (deleted ones are gone, so not run). Each
// file runs (`node --test <file>`) 3 times, the 3 side by side (unit 58i), one line per run.
// Exit 1 when any run of any file fails, naming the file and how many of its 3 runs failed: a
// file that fails once in 3 is parked with a finding, and the hand-over waits for it. Exit 2 when
// the base or the merge base can't be found (a shallow clone: CI checks out with fetch-depth 0), or git
// can't list the changes: never "nothing to run" for a comparison that didn't happen.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const TIMES = 3;

// The test files among repo paths: under test/, ending in .test.js, sorted, each once.
export function selectTests(paths) {
  return [...new Set(paths.map((p) => p.trim()).filter((p) => /^test\/(?:.+\/)?[^/]+\.test\.js$/.test(p)))].sort();
}

// Part i of n ('2/3'): every n-th file from the i-th. Null: a part that isn't one.
export function partOf(files, part) {
  const [, i, n] = /^([1-9]\d?)\/([1-9]\d?)$/.exec(part ?? '1/1') ?? [];
  return n && Number(i) <= Number(n) ? files.filter((_, k) => k % Number(n) === Number(i) - 1) : null;
}

const gitOut = (cwd, args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
};

// The test files new or changed since the merge base of HEAD and `base` that still exist.
export function changedTests({ cwd, base = 'origin/main' }) {
  const loud = (message) => Object.assign(new Error(message), { exit: 2 });
  if (!base || base.startsWith('-') || gitOut(cwd, ['rev-parse', '--verify', '--quiet', `${base}^{commit}`]) === null) throw loud(`no base ${JSON.stringify(base ?? '')} to compare with: it isn't fetched, or its name is wrong`);
  const mb = gitOut(cwd, ['merge-base', 'HEAD', base])?.trim();
  if (!mb) throw loud(`no merge base of HEAD and ${base} (a shallow clone? fetch ${base} with its history)`);
  const changed = gitOut(cwd, ['diff', '--name-only', '--diff-filter=ACMR', mb]);
  const untracked = gitOut(cwd, ['ls-files', '--others', '--exclude-standard']);
  if (changed === null || untracked === null) throw loud(`git can't list what changed since ${mb.slice(0, 12)}`);
  return { mergeBase: mb, files: selectTests([...changed.split('\n'), ...untracked.split('\n')]).filter((f) => existsSync(join(cwd, f))) };
}

// One run of a file (async, so a file's 3 runs can go side by side): { ok, ms, output }.
const runOnce = (cwd, file) => new Promise((resolve) => {
  const t0 = Date.now();
  // A run inside another node --test (this script's own test) must not report to it instead.
  const { NODE_TEST_CONTEXT: _parent, ...env } = process.env;
  // Unit 58i (58i-18): as npm test, never the real battery (test/helpers/no-real-battery.js).
  env.MIRAI_TEST_POWER ??= 'ac';
  const child = spawn(process.execPath, ['--test', file], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });
  child.on('error', (err) => resolve({ ok: false, ms: Date.now() - t0, output: `${output}${err.message}` }));
  child.on('close', (code) => resolve({ ok: code === 0, ms: Date.now() - t0, output }));
});

// Runs each file `times` times: { failed: [{ file, fails }] }. `run(file)` is injectable and may
// return a promise. Unit 58i (CI time): a file's runs go side by side (`parallel`, default all 3:
// each run is its own process with its own temp folders, as npm test already runs files side by
// side); files still go one after another, and each run's line is written in run order.
export async function runThrice({ files, cwd, times = TIMES, parallel = times, run = (f) => runOnce(cwd, f), write = () => {} }) {
  const failed = [];
  for (const file of files) {
    const results = [];
    for (let i = 0; i < times; i += parallel) {
      const batch = Array.from({ length: Math.min(parallel, times - i) }, () => run(file));
      results.push(...(await Promise.all(batch)));
    }
    let fails = 0;
    results.forEach((r, i) => {
      if (!r.ok) fails++;
      write(`${r.ok ? 'pass' : 'FAIL'} ${file} (run ${i + 1} of ${times}, ${r.ms ?? '?'} ms)\n`);
      if (!r.ok && r.output) write(`${r.output.split('\n').filter((l) => /^(?:not ok|✖|\s+(?:actual|expected|Error|AssertionError))/.test(l)).slice(0, 20).join('\n')}\n`);
    });
    if (fails) failed.push({ file, fails });
  }
  return { failed };
}

export function verdictLines(files, failed, times = TIMES) {
  if (!files.length) return ['no test file is new or changed since the merge base: nothing to run 3 times'];
  if (!failed.length) return [`all ${files.length} new or changed test file(s) passed ${times} times out of ${times}`];
  return [
    ...failed.map((f) => `FAILED: ${f.file} failed ${f.fails} of ${times} runs`),
    'a file that fails once in 3 is parked with a finding (implementation/units/30-pilot/findings.md), and the hand-over waits for it',
  ];
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const argv = process.argv.slice(2);
  const base = argv.includes('--base') ? argv[argv.indexOf('--base') + 1] : 'origin/main';
  const cwd = process.cwd();
  try {
    const { mergeBase, files: all } = changedTests({ cwd, base });
    const files = partOf(all, argv.includes('--part') ? argv[argv.indexOf('--part') + 1] ?? '' : '1/1');
    if (!files) throw Object.assign(new Error('--part is <i>/<n>, as in 1/2'), { exit: 2 });
    process.stdout.write(`merge base with ${base}: ${mergeBase.slice(0, 12)}; ${all.length} test file(s) new or changed${files.length < all.length ? `, ${files.length} in this part` : ''}\n${files.map((f) => `  ${f}\n`).join('')}`);
    const { failed } = await runThrice({ files, cwd, write: (s) => process.stdout.write(s) });
    for (const l of verdictLines(files, failed)) process.stdout.write(`${l}\n`);
    process.exitCode = failed.length ? 1 : 0;
  } catch (err) {
    process.stderr.write(`thrice: ${err.message}\n`);
    process.exitCode = err.exit ?? 1;
  }
}
