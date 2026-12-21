import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// Unit 30a T4: a system check belongs in src/os/ (D-63). The ones from before 30a were listed
// here with their count; unit P01+P04 (P-3) moved them all, so the list is empty and stays empty:
// any system check outside src/os/ fails.
const ROOT = fileURLToPath(new URL('../..', import.meta.url));

export const CHECK = /process\.platform|\bos\.platform\(|\bplatform\(\)|["'`]darwin["'`]|Application Support|sandbox-exec|\/Users\/|\/private\/(?:tmp|var)\b/g;

export const BEFORE_30A = Object.freeze({});

// The system checks in one file's text, outside comment lines: [{ line, text }].
export function checksIn(text) {
  const found = [];
  text.split('\n').forEach((l, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(l)) return;
    for (const m of l.matchAll(CHECK)) found.push({ line: i + 1, text: m[0] });
  });
  return found;
}

// What's wrong with a tree's checks against the list: [message].
export function guardProblems(files, list = BEFORE_30A) {
  const problems = [];
  const counts = {};
  for (const [path, text] of Object.entries(files)) {
    if (path.startsWith('src/os/')) continue;
    const found = checksIn(text);
    if (found.length) counts[path] = found;
  }
  for (const [path, found] of Object.entries(counts)) {
    const allowed = list[path] ?? 0;
    if (found.length > allowed) problems.push(`${path}: ${found.length} system check(s), ${allowed} allowed; ask src/os/ instead (first: line ${found[0].line}, ${found[0].text})`);
  }
  for (const [path, allowed] of Object.entries(list)) {
    const n = counts[path]?.length ?? 0;
    if (n < allowed) problems.push(`${path}: ${n} system check(s) now, the list says ${allowed}: lower it in test/os/guard.test.js (the list only shrinks)`);
  }
  return problems;
}

function srcFiles(dir = join(ROOT, 'src')) {
  const out = {};
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) Object.assign(out, srcFiles(p));
    else if (p.endsWith('.js')) out[relative(ROOT, p)] = readFileSync(p, 'utf8');
  }
  return out;
}

test('30a T4: no system check outside src/os/ beyond the list from before 30a', () => {
  assert.deepEqual(guardProblems(srcFiles()), []);
});

test('P01+P04 P-3: the guard list is empty and stays empty', () => {
  assert.deepEqual(BEFORE_30A, {});
  assert.ok(Object.isFrozen(BEFORE_30A));
});

test('30a T4: a new check outside src/os/ fails with its file and line; inside it passes; a gone entry fails', () => {
  const added = guardProblems({ 'src/x.js': 'const a = 1;\nif (process.platform === "darwin") a();\n' }, {});
  assert.equal(added.length, 1);
  assert.match(added[0], /^src\/x\.js: 2 system check\(s\), 0 allowed; .*line 2, process\.platform/);
  assert.deepEqual(guardProblems({ 'src/os/index.js': 'process.platform' }, {}), []);
  assert.deepEqual(guardProblems({ 'src/x.js': '// Library/Application Support in a comment\n' }, {}), []);
  const gone = guardProblems({ 'src/y.js': 'nothing here' }, { 'src/y.js': 1 });
  assert.match(gone[0], /the list only shrinks/);
});
