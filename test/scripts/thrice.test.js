import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tmp } from '../store/helpers.js';
import { changedTests, runThrice, selectTests, verdictLines, partOf } from '../../scripts/thrice.mjs';

// Unit 56d (56d-14): scripts/thrice.mjs picks the test files new or changed since the merge base
// and runs each 3 times; one failing run fails it, naming the file.

test('56d-14: only test/**/*.test.js files are picked, sorted, each once', () => {
  assert.deepEqual(selectTests(['src/a.js', 'test/b.test.js', 'test/x/y/c.test.js', 'test/helpers/h.js', 'test/b.test.js', 'docs/t.test.js', 'test/fixtures/f.test.json', '']), ['test/b.test.js', 'test/x/y/c.test.js']);
});

test('56d-14: new, changed, staged and untracked test files since the merge base; not deleted ones, not ones only on the base', () => {
  const root = tmp('thrice');
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@x', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@x' } }).trim();
  const put = (p, text) => {
    mkdirSync(join(root, p, '..'), { recursive: true });
    writeFileSync(join(root, p), text);
  };
  try {
    git('init', '-q', '-b', 'main');
    for (const f of ['test/old.test.js', 'test/changed.test.js', 'test/gone.test.js']) put(f, '// v1\n');
    git('add', '-A');
    git('commit', '-qm', 'base');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('switch', '-qc', 'feature');
    put('test/changed.test.js', '// v2\n');
    put('test/a/new.test.js', '// new\n');
    put('src/x.js', '// not a test\n');
    git('rm', '-q', 'test/gone.test.js');
    git('add', '-A');
    git('commit', '-qm', 'feature');
    // The base moves on after the branch point: its new test is not this branch's.
    git('switch', '-q', 'main');
    put('test/base-only.test.js', '// base\n');
    git('add', '-A');
    git('commit', '-qm', 'base moves');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('switch', '-q', 'feature');
    put('test/staged.test.js', '// staged\n');
    git('add', 'test/staged.test.js');
    put('test/untracked.test.js', '// untracked\n');
    const r = changedTests({ cwd: root });
    assert.deepEqual(r.files, ['test/a/new.test.js', 'test/changed.test.js', 'test/staged.test.js', 'test/untracked.test.js']);
    // Unit 58j: a base that isn't there, or no name at all, is said, never read as "nothing changed".
    for (const base of ['origin/nope', 'origin/', '', '--all']) assert.throws(() => changedTests({ cwd: root, base }), (e) => e.exit === 2 && /no base/.test(e.message), base);
    git('update-ref', 'refs/remotes/origin/alone', git('commit-tree', git('rev-parse', 'HEAD^{tree}'), '-m', 'no history in common'));
    assert.throws(() => changedTests({ cwd: root, base: 'origin/alone' }), (e) => e.exit === 2 && /no merge base/.test(e.message));
    // A pull request stacked on another branch: against its own base, only its own files.
    git('update-ref', 'refs/remotes/origin/feature', 'HEAD');
    git('switch', '-qc', 'stacked');
    put('test/stacked.test.js', '// mine\n');
    git('add', 'test/stacked.test.js');
    git('commit', '-qm', 'stacked');
    rmSync(join(root, 'test/untracked.test.js'));
    assert.ok(changedTests({ cwd: root }).files.length > 2);
    assert.deepEqual(changedTests({ cwd: root, base: 'origin/feature' }).files, ['test/stacked.test.js', 'test/staged.test.js']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('56d-14: each file runs 3 times; one failing run of 3 fails it, named with its count', async () => {
  const runs = { 'test/flaky.test.js': [true, false, true], 'test/ok.test.js': [true, true, true] };
  const out = [];
  const r = await runThrice({ files: Object.keys(runs), cwd: '/', run: (f) => ({ ok: runs[f].shift(), ms: 1 }), write: (s) => out.push(s) });
  assert.deepEqual(r.failed, [{ file: 'test/flaky.test.js', fails: 1 }]);
  assert.equal(out.filter((l) => /^(pass|FAIL) /.test(l)).length, 6);
  assert.match(out.join(''), /FAIL test\/flaky\.test\.js \(run 2 of 3, 1 ms\)/);
  const lines = verdictLines(['test/flaky.test.js', 'test/ok.test.js'], r.failed);
  assert.equal(lines[0], 'FAILED: test/flaky.test.js failed 1 of 3 runs');
  assert.match(lines[1], /a file that fails once in 3 is parked with a finding/);
  assert.match(verdictLines([], [])[0], /nothing to run/);
  assert.match(verdictLines(['test/ok.test.js'], [])[0], /passed 3 times out of 3/);
});

test('56d-14: a real file through node --test: a pass and a fail', async () => {
  const root = tmp('thrice-run');
  try {
    writeFileSync(join(root, 'p.test.js'), "import { test } from 'node:test';\ntest('p', () => {});\n");
    writeFileSync(join(root, 'f.test.js'), "import { test } from 'node:test';\ntest('f', () => { throw new Error('no'); });\n");
    const r = await runThrice({ files: ['p.test.js', 'f.test.js'], cwd: root });
    assert.deepEqual(r.failed, [{ file: 'f.test.js', fails: 3 }]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('58j: the parts of --part hold every file exactly once; a part that isn\'t one is refused', () => {
  const files = ['a', 'b', 'c', 'd', 'e'];
  assert.deepEqual([partOf(files, '1/2'), partOf(files, '2/2')], [['a', 'c', 'e'], ['b', 'd']]);
  assert.deepEqual(partOf(files), files);
  for (const p of ['', '0/2', '3/2', '1', 'x/y']) assert.equal(partOf(files, p), null, p);
});
