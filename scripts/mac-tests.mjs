#!/usr/bin/env node
// Unit 58j: the test files CI's Ubuntu jobs can't fully run, one at a time, on a Mac.
//   node scripts/mac-tests.mjs                    all of them (before a join or a run with real agents)
//   node scripts/mac-tests.mjs --changed <ref>    those that reach code changed since <ref> (before a push)
//   node scripts/mac-tests.mjs --list [...]       only names them
//
// A file counts when it marks a test with needsTest('macos' or 'cage', …) (test/helpers/needs.js), so
// nobody keeps a list. "Reaches" follows the file's own imports, through src/ and test/. Exit 1 when
// a file fails, or when a test in it was still skipped for a missing need: a skip proves nothing.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MARK = /\bneedsTest\(\s*['"](?:macos|cage)['"]/;

// The marked test files, sorted, as repo paths. The file that tests the marks themselves is not one.
export function macTests(root) {
  return readdirSync(join(root, 'test'), { recursive: true }).map((n) => join('test', n)).filter((f) => f.endsWith('.test.js') && MARK.test(readFileSync(join(root, f), 'utf8'))).sort();
}

// Every file of the repo that `file` imports, itself included (repo paths).
export function reaches(root, file, seen = new Set()) {
  if (seen.has(file) || !existsSync(join(root, file))) return seen;
  seen.add(file);
  if (!/\.m?js$/.test(file)) return seen;
  for (const m of readFileSync(join(root, file), 'utf8').matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) reaches(root, relative(root, resolve(root, dirname(file), m[1])), seen);
  return seen;
}

export function changedSince(root, ref) {
  const git = (...a) => {
    const r = spawnSync('git', a, { cwd: root, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${a[0]}: ${r.stderr.trim()}`);
    return r.stdout.split('\n').filter(Boolean);
  };
  return new Set([...git('diff', '--name-only', ref), ...git('ls-files', '--others', '--exclude-standard')]);
}

function runFile(root, file) {
  const dir = mkdtempSync(join(tmpdir(), 'mirai-mac-tests-'));
  const { NODE_TEST_CONTEXT: _parent, ...env } = process.env;
  const t = Date.now();
  try {
    const leftOut = join(dir, 'left-out.jsonl');
    const r = spawnSync(process.execPath, ['--import', './test/helpers/no-real-battery.js', '--test', '--test-reporter', 'tap', file], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, env: { ...env, MIRAI_LEFT_OUT: leftOut } });
    const skipped = existsSync(leftOut) ? readFileSync(leftOut, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
    return { ok: r.status === 0, s: Math.round((Date.now() - t) / 1000), failed: [...r.stdout.matchAll(/^\s*not ok \d+ - (.*)$/gm)].map((m) => m[1]), skipped, output: r.stdout + r.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const args = process.argv.slice(2);
  const ref = args.includes('--changed') ? args[args.indexOf('--changed') + 1] : null;
  let files = macTests(root);
  if (ref) {
    const changed = changedSince(root, ref);
    files = files.filter((f) => [...reaches(root, f)].some((x) => changed.has(x)));
  }
  const say = (line) => process.stdout.write(`${line}\n`);
  if (args.includes('--list')) say(files.join('\n'));
  else {
    let bad = 0;
    for (const [i, f] of files.entries()) {
      const r = runFile(root, f);
      if (!r.ok || r.skipped.length) bad += 1;
      say(`${r.ok ? (r.skipped.length ? 'SKIPPED SOME' : 'pass') : 'FAIL'} ${f} (${i + 1} of ${files.length}, ${r.s} s)`);
      for (const n of r.failed) say(`  not ok: ${n}`);
      for (const x of r.skipped) say(`  skipped, needs ${x.need}: ${x.test}`);
      if (!r.ok && !r.failed.length) say(r.output.slice(-2000));
    }
    say(`${files.length - bad} of ${files.length} files pass in full`);
    process.exitCode = bad ? 1 : 0;
  }
}
