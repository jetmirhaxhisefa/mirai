import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { openStore } from '../../src/store/home.js';
import { main } from '../../src/cli/main.js';
import { git, refused, setup } from './helpers.js';

// Unit 54 (54-65, F137; 53's rehearsal R10): a second laptop on a repo where MIRAI is committed
// has no store yet. The hint named "mirai init", which then refuses ("already installed"); with
// the repo's mirai.lock on the integration branch it names `mirai init --join` now.

const JOIN = 'this repo has MIRAI: set this machine up with: mirai init --join';

function withLock() {
  const s = setup();
  writeFileSync(join(s.repo, '.mirai', 'mirai.lock'), 'mirai_version = "0.4.8"\n');
  git(s.repo, ['add', '.'], s.home);
  git(s.repo, ['commit', '-q', '-m', 'MIRAI'], s.home);
  return s;
}

test('54-65 (F137): no store and a committed mirai.lock → the --join hint', () => {
  const s = withLock();
  const err = refused(() => openStore({ cwd: s.repo, env: s.env }), 'no-store');
  assert.equal(err.hint, JOIN);
});

test('54-65 (F137): no store and no lock on the integration branch → "mirai init"', () => {
  const s = setup();
  assert.equal(refused(() => openStore({ cwd: s.repo, env: s.env }), 'no-store').hint, 'set it up with: mirai init');
  // A lock only in the work tree (not committed) doesn't count: the branch is what's shared.
  writeFileSync(join(s.repo, '.mirai', 'mirai.lock'), 'mirai_version = "0.4.8"\n');
  assert.equal(refused(() => openStore({ cwd: s.repo, env: s.env }), 'no-store').hint, 'set it up with: mirai init');
});

test('54-65 (F137): mirai status and mirai run show the --join hint', async () => {
  const s = withLock();
  for (const argv of [['status'], ['run', 'PMT-1']]) {
    // As in your terminal (mirai run asks for one).
    let out = '';
    let err = '';
    const code = await main(argv, { cwd: s.repo, env: s.env, stdin: { isTTY: true, on() {}, removeListener() {} }, stdout: { isTTY: true, write: (x) => (out += x) }, stderr: { write: (x) => (err += x) } });
    const r = { code, out, err };
    assert.notEqual(r.code, 0, argv.join(' '));
    assert.match(r.err + r.out, /mirai init --join/, `${argv.join(' ')}: ${r.err}${r.out}`);
  }
});
