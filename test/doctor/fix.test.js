import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { fileURLToPath } from 'node:url';

import doctorCmd from '../../src/cli/commands/doctor.js';
import { runChecks } from '../../src/doctor/checks.js';
import { endStopped } from '../../src/doctor/fix.js';
import { installHooks } from '../../src/hooks/install.js';
import { isAlive, setProcessReader } from '../../src/store/files.js';
import { openStore } from '../../src/store/home.js';
import { passed } from '../proofs/fixture.js';
import { needsTest } from '../helpers/needs.js';

const launchTest = needsTest('macos', 'the doctor fixture: its store uses macOS\'s /private/tmp (P01)');
const LAUNCHER = fileURLToPath(new URL('../../bin/launch.js', import.meta.url));
const stubs = { redTeam: async () => ({ state: 'green', result: { created_at: '2026-11-14T10:00:00.000Z' }, parts: { claude_code: { version: '2.1.319' } } }), session: () => ({ state: 'current' }), images: async () => [], claudeAuth: () => ({ loggedIn: true }), dockerDisk: async () => ({ free: 50e9, used: 10e9, reclaimable: 0, limit: 60e9 }), hostOf: () => ({ visibility: () => 'private' }) };

// Unit 52 (52-38, F89): mirai doctor --fix ends a stopped MIRAI process that holds a lock, after
// you type its pid: SIGTERM, then SIGCONT so it can run its exit; then the lock goes.
const child = () => {
  const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  return c;
};
const lockOf = (pid) => {
  const path = join(mkdtempSync(join(tmpdir(), 'mirai-u52-fix-')), 'redteam-run.lock');
  writeFileSync(path, JSON.stringify({ pid, purpose: 'running the red team' }), { mode: 0o600 });
  return { path, holder: { pid, purpose: 'running the red team', alive: true, stopped: true } };
};
const MIRAI = { stopped: true, command: 'node /usr/local/lib/node_modules/mirai/bin/launch.js redteam run' };

test('52-38 (F89): the typed pid, SIGTERM then SIGCONT, the process ended, the lock gone', async (t) => {
  const c = child();
  t.after(() => c.kill('SIGKILL'));
  await new Promise((r) => setTimeout(r, 200));
  process.kill(c.pid, 'SIGSTOP');
  const lock = lockOf(c.pid);
  const sent = [];
  const r = await endStopped(lock, String(c.pid), { info: () => MIRAI, signal: (pid, sig) => { sent.push(sig); process.kill(pid, sig); } });
  assert.deepEqual(sent, ['SIGTERM', 'SIGCONT']);
  assert.equal(r.done, true, r.detail);
  assert.match(r.detail, new RegExp(`^ended pid ${c.pid} \\(mirai redteam run\\); its lock .* is gone$`));
  assert.equal(existsSync(lock.path), false);
  assert.equal(isAlive(c.pid), false);
});

test('52-38: a wrong pid typed, or a non-MIRAI command line: refused, nothing signalled, the lock stays', async (t) => {
  const c = child();
  t.after(() => c.kill('SIGKILL'));
  const lock = lockOf(c.pid);
  const sent = [];
  const signal = (pid, sig) => sent.push(sig);
  const wrong = await endStopped(lock, '12345', { info: () => MIRAI, signal });
  assert.equal(wrong.done, false);
  assert.match(wrong.detail, /not \d+: nothing was ended/);
  const other = await endStopped(lock, String(c.pid), { info: () => ({ stopped: true, command: 'vim notes.txt' }), signal });
  assert.equal(other.done, false);
  assert.match(other.detail, /isn't a MIRAI process \(vim notes\.txt\)/);
  assert.deepEqual(sent, []);
  assert.equal(existsSync(lock.path), true);
});

launchTest('52-38: doctor lists a stopped process\'s lock (red, fix "stopped"); --fix asks for the pid, ends it and removes the lock', async (t) => {
  const f = await passed();
  const store = openStore(f.io);
  installHooks({ store, env: f.env, node: process.execPath, launcher: LAUNCHER });
  const c = child();
  t.after(() => c.kill('SIGKILL'));
  await new Promise((r) => setTimeout(r, 200));
  process.kill(c.pid, 'SIGSTOP');
  const path = join(store.dir, 'locks', 'redteam-run.lock');
  writeFileSync(path, `${JSON.stringify({ pid: c.pid, host: 'h', purpose: 'running the red team', started_at: new Date().toISOString() })}\n`, { mode: 0o600 });
  const before = setProcessReader((pid) => (pid === c.pid ? { stat: isAlive(pid) ? 'T' : 'Z', command: MIRAI.command } : null));
  t.after(() => setProcessReader(before));
  const items = await runChecks({ cwd: f.root, env: f.env, ...stubs });
  const s = items.find((i) => i.id === 'store');
  assert.equal(s.state, 'red');
  assert.equal(s.fix, 'stopped');
  assert.match(s.detail, new RegExp(`held by pid ${c.pid} \\(mirai redteam run\\), which is stopped \\(Ctrl-Z in its terminal\\)`));
  let out = '';
  const asked = [];
  await doctorCmd.run({ positionals: [], values: { fix: true } }, { cwd: f.root, env: f.env, stdout: { write: (x) => (out += x) }, doctor: stubs, prompter: { ask: async (q) => { asked.push(q); return String(c.pid); } } });
  assert.match(asked[0], new RegExp(`^pid ${c.pid} is stopped and holds .*redteam-run\\.lock\\. Type its pid to end it`));
  assert.match(out, new RegExp(`^fixed stopped: ended pid ${c.pid} \\(mirai redteam run\\)`, 'm'));
  assert.equal(existsSync(path), false);
});
