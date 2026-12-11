import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { acquireLock, lockHolder, miraiCommand, setProcessReader } from '../../src/store/files.js';

// Unit 52 (52-38, F89): a lock held by a stopped process (Ctrl-Z, ps state T) says so, with what
// to do; before, it read "held by pid 70991, running the red team", as if a run were going on.
const dir = () => mkdtempSync(join(tmpdir(), 'mirai-u52-lock-'));
const child = () => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });

test('52-38 (F89): a stand-in ps saying T: the refusal and lockHolder say the holder is stopped, and what to do', async (t) => {
  const c = child();
  t.after(() => c.kill('SIGKILL'));
  const path = join(dir(), 'redteam-run.lock');
  writeFileSync(path, JSON.stringify({ pid: c.pid, purpose: 'running the red team', host: 'h' }), { mode: 0o600 });
  const before = setProcessReader((pid) => (pid === c.pid ? { stat: 'T', command: 'node /usr/local/lib/node_modules/mirai/bin/launch.js redteam run' } : null));
  t.after(() => setProcessReader(before));
  assert.throws(() => acquireLock(path, 'running the red team', { waitMs: 0 }), (err) => {
    assert.equal(err.message, `${path}: held by pid ${c.pid} (mirai redteam run), which is stopped (Ctrl-Z in its terminal): bring it back with fg there, or end it: mirai doctor --fix`);
    assert.match(err.stopped, /^held by pid \d+ \(mirai redteam run\), which is stopped/, 'for a caller that words its own refusal (the baseline)');
    return true;
  });
  const h = lockHolder(path);
  assert.equal(h.stopped, true);
  assert.equal(h.alive, true);
  // Running (state S): the words as before.
  setProcessReader(() => ({ stat: 'S+', command: 'node /x/bin/launch.js redteam run' }));
  assert.throws(() => acquireLock(path, 'running the red team', { waitMs: 0 }), /held by pid \d+, running the red team$/);
  assert.equal(lockHolder(path).stopped, undefined);
});

test('52-38: a MIRAI command line in words; other programs are not MIRAI', () => {
  assert.equal(miraiCommand('/opt/homebrew/bin/node /Users/x/.npm/bin/mirai redteam run --kept'), 'mirai redteam run --kept');
  assert.equal(miraiCommand('node /p/node_modules/mirai/bin/launch.js run BKT-1'), 'mirai run BKT-1');
  // Found in R7: the project's sealed copy lives under "Application Support".
  assert.equal(miraiCommand('/Users/x/.nvm/versions/node/v26.13.0/bin/node /Users/x/Library/Application Support/mirai/app-1/store/runtime/49c2/bin/mirai.js baseline --force'), 'mirai baseline --force');
  assert.equal(miraiCommand('/usr/local/bin/mirai run BKT-1'), 'mirai run BKT-1');
  assert.equal(miraiCommand('node /x/bin/server.js'), null);
  assert.equal(miraiCommand('vim notes.txt'), null);
  assert.equal(miraiCommand('node server.js'), null);
});

test('52-38 (found in R7): the trust root\'s pid-only lock is a holder too; a stopped one is said at once', async (t) => {
  const c = child();
  t.after(() => c.kill('SIGKILL'));
  const path = join(dir(), 'trust.lock');
  writeFileSync(path, `${c.pid}\n`, { mode: 0o600 });
  const before = setProcessReader(() => ({ stat: 'T', command: 'node /x/bin/launch.js baseline' }));
  t.after(() => setProcessReader(before));
  const h = lockHolder(path);
  assert.equal(h.pid, c.pid);
  assert.equal(h.stopped, true);
  assert.equal(h.purpose, 'building the trust root');
});
