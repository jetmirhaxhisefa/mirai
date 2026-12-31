import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { commitAll, lsTree, setGitBinaryForTests } from '../../src/store/git.js';

// Unit 54 (54-66, F140): a git child ended by a signal. Ctrl-C reaches git's child too; before 54
// any signal read as "git took longer than 10 s" (`git-timeout`). Now SIGINT (and a SIGTERM before
// the limit) is `git-interrupted`; only the timeout's own kill stays `git-timeout`. A stand-in git
// does the one call (ls-tree) and hands every other one to the real git.

const temps = [];
after(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});
const tempDir = (name) => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), `mirai-54-git-${name}-`)));
  temps.push(d);
  return d;
};

function repo() {
  const root = tempDir('repo');
  const home = tempDir('home');
  const env = { PATH: '/usr/bin:/bin', HOME: home };
  const g = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: { ...env, GIT_CONFIG_NOSYSTEM: '1' } });
  g('init', '-q', '-b', 'main');
  writeFileSync(join(root, 'a.txt'), 'a\n');
  g('add', '.');
  g('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'one');
  return { root, env };
}

function standInGit(body) {
  const dir = tempDir('fake');
  const fake = join(dir, 'git');
  writeFileSync(fake, `#!/bin/sh\ncase " $* " in\n  *" ls-tree "*) ${body} ;;\nesac\nexec /usr/bin/git "$@"\n`, { mode: 0o755 });
  return fake;
}

const withGit = (fake, fn) => {
  const before = setGitBinaryForTests(fake);
  try {
    return fn();
  } finally {
    setGitBinaryForTests(before);
  }
};

test('54-66 (F140): a git child killed by SIGINT is git-interrupted, never the timeout', () => {
  const r = repo();
  const fake = standInGit('kill -INT $$; /bin/sleep 5');
  withGit(fake, () => assert.throws(() => lsTree(r.root, 'main', 'a.txt', r.env), (e) => e.code === 'git-interrupted' && /stopped \(SIGINT\)/.test(e.message) && !/longer than/.test(e.message)));
});

test('54-66 (F140): a SIGTERM before the limit is git-interrupted too', () => {
  const r = repo();
  const fake = standInGit('kill -TERM $$; /bin/sleep 5');
  withGit(fake, () => assert.throws(() => lsTree(r.root, 'main', 'a.txt', r.env, { timeout: 8_000 }), (e) => e.code === 'git-interrupted'));
});

test('54-66 (F140): the timeout\'s own kill stays git-timeout', () => {
  const r = repo();
  const fake = standInGit('exec /bin/sleep 5');
  withGit(fake, () => assert.throws(() => lsTree(r.root, 'main', 'a.txt', r.env, { timeout: 300 }), (e) => e.code === 'git-timeout' && /longer than 0.3 s/.test(e.message)));
});

test('commitAll takes its paths literally: [id].vue and a*.txt are one file each, never a pattern', () => {
  const r = repo();
  const names = ['[id].vue', 'i.vue', 'd.vue', 'a*.txt', 'ab.txt'];
  for (const n of names) writeFileSync(join(r.root, n), 'new\n');
  const me = { name: 't', email: 't@example.invalid' };
  const sha = commitAll(r.root, r.env, { message: 'two\n', author: me, committer: me, paths: ['[id].vue', 'a*.txt'] });
  const g = (...a) => execFileSync('/usr/bin/git', a, { cwd: r.root, env: { ...r.env, GIT_CONFIG_NOSYSTEM: '1' }, encoding: 'utf8' });
  assert.deepEqual(g('show', '--format=', '--name-only', '-z', sha).split('\0').filter(Boolean).sort(), ['[id].vue', 'a*.txt']);
  assert.deepEqual(g('status', '--porcelain', '-z').split('\0').filter(Boolean).sort(), ['?? ab.txt', '?? d.vue', '?? i.vue']);
});
