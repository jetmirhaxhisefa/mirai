#!/usr/bin/env node
// Unit 56d (56d-14): every test file new or changed since the merge base with origin/main, run 3
// times. node scripts/thrice.mjs [--base <ref>] (default origin/main).
//
// A test file is `test/**/*.test.js`. "Changed" is against the merge base of HEAD and the base:
// committed, staged, unstaged and untracked files alike (deleted ones are gone, so not run). Each
// file runs alone (`node --test <file>`) 3 times, one line per run. Exit 1 when any run of any file
// fails, naming the file and how many of its 3 runs failed: a file that fails once in 3 is parked
// with a finding, and the hand-over waits for it. Exit 2 when the merge base can't be found (a
// shallow clone: CI checks out with fetch-depth 0).
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const TIMES = 3;

// The test files among repo paths: under test/, ending in .test.js, sorted, each once.
export function selectTests(paths) {
  return [...new Set(paths.map((p) => p.trim()).filter((p) => /^test\/(?:.+\/)?[^/]+\.test\.js$/.test(p)))].sort();
}

const gitOut = (cwd, args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
};

// The test files new or changed since the merge base of HEAD and `base` that still exist.
export function changedTests({ cwd, base = 'origin/main' }) {
  const mb = gitOut(cwd, ['merge-base', 'HEAD', base])?.trim();
  if (!mb) throw Object.assign(new Error(`no merge base of HEAD and ${base} (a shallow clone? fetch ${base} with its history)`), { exit: 2 });
  const changed = gitOut(cwd, ['diff', '--name-only', '--diff-filter=ACMR', mb]) ?? '';
  const untracked = gitOut(cwd, ['ls-files', '--others', '--exclude-standard']) ?? '';
  return { mergeBase: mb, files: selectTests([...changed.split('\n'), ...untracked.split('\n')]).filter((f) => existsSync(join(cwd, f))) };
}

const runOnce = (cwd, file) => {
  const t0 = Date.now();
  // A run inside another node --test (this script's own test) must not report to it instead.
  const { NODE_TEST_CONTEXT: _parent, ...env } = process.env;
  // Unit 58i (58i-18): as npm test, never the real battery (test/helpers/no-real-battery.js).
  env.MIRAI_TEST_POWER ??= 'ac';
  const r = spawnSync(process.execPath, ['--test', file], { cwd, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { ok: r.status === 0, ms: Date.now() - t0, output: `${r.stdout ?? ''}${r.stderr ?? ''}` };
};

// Runs each file `times` times: { failed: [{ file, fails }], lines }. `run(file)` is injectable.
export function runThrice({ files, cwd, times = TIMES, run = (f) => runOnce(cwd, f), write = () => {} }) {
  const failed = [];
  for (const file of files) {
    let fails = 0;
    for (let i = 1; i <= times; i++) {
      const r = run(file);
      if (!r.ok) fails++;
      write(`${r.ok ? 'pass' : 'FAIL'} ${file} (run ${i} of ${times}, ${r.ms ?? '?'} ms)\n`);
      if (!r.ok && r.output) write(`${r.output.split('\n').filter((l) => /^(?:not ok|✖|\s+(?:actual|expected|Error|AssertionError))/.test(l)).slice(0, 20).join('\n')}\n`);
    }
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
    const { mergeBase, files } = changedTests({ cwd, base });
    process.stdout.write(`merge base with ${base}: ${mergeBase.slice(0, 12)}; ${files.length} test file(s) new or changed\n${files.map((f) => `  ${f}\n`).join('')}`);
    const { failed } = runThrice({ files, cwd, write: (s) => process.stdout.write(s) });
    for (const l of verdictLines(files, failed)) process.stdout.write(`${l}\n`);
    process.exitCode = failed.length ? 1 : 0;
  } catch (err) {
    process.stderr.write(`thrice: ${err.message}\n`);
    process.exitCode = err.exit ?? 1;
  }
}
