import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { cageOf } from '../../src/redteam/cage.js';
import { FRAMEWORK_PARTS, PACKAGE_ROOT } from '../../src/install/parts.js';
import { filesUnder } from '../../src/install/lock.js';

// Units P02/P03 (the spec's §2): the Linux research changes no cage file, so your macOS red-team
// result stays valid. Its own files are outside the cage, and the cage's file list on this branch
// is the one at its merge base with main (when git can tell: CI's shallow checkout can't, and
// that part is then left out with the reason).

export const UNIT_FILES = Object.freeze(['src/doctor/platform.js', 'src/cli/commands/doctor.js']);

const git = (args) => spawnSync('git', args, { cwd: PACKAGE_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

function cageNow() {
  const files = FRAMEWORK_PARTS.flatMap((part) => (statSync(join(PACKAGE_ROOT, part)).isDirectory() ? filesUnder(PACKAGE_ROOT, part) : [part]));
  const read = (p) => {
    try {
      return readFileSync(join(PACKAGE_ROOT, p), 'utf8');
    } catch {
      return null;
    }
  };
  return cageOf(files, read);
}

function cageAt(rev) {
  const listed = git(['ls-tree', '-r', '--name-only', rev, '--', ...FRAMEWORK_PARTS]);
  if (listed.status !== 0) return null;
  const files = listed.stdout.split('\n').filter(Boolean);
  const read = (p) => {
    const r = git(['show', `${rev}:${p}`]);
    return r.status === 0 ? r.stdout : null;
  };
  return cageOf(files, read);
}

function mergeBase() {
  for (const ref of ['origin/main', 'main']) {
    const r = git(['merge-base', 'HEAD', ref]);
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
  }
  return null;
}

test('P02/P03: the unit\'s files are outside the cage', () => {
  const cage = cageNow();
  assert.ok(cage && cage.size > 100, 'the cage is known');
  for (const f of UNIT_FILES) assert.ok(!cage.has(f), `${f} is in the cage`);
  for (const f of cage) assert.ok(!f.startsWith('test/'), f);
});

const base = mergeBase();
test('P02/P03: the cage\'s file list and files equal main\'s (at the merge base)', { skip: base ? false : 'no merge base with main here (a shallow checkout)' }, () => {
  const before = cageAt(base);
  const now = cageNow();
  assert.ok(before && now, 'both cages are known');
  assert.deepEqual([...now].sort(), [...before].sort());
  // And no cage file's bytes changed: the red-team key's framework part stays the same.
  const changed = [...now].filter((f) => {
    const r = git(['show', `${base}:${f}`]);
    return r.status !== 0 || r.stdout !== readFileSync(join(PACKAGE_ROOT, f), 'utf8');
  });
  assert.deepEqual(changed, []);
});
