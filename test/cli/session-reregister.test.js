import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { reRegisterSessionServer } from '../../src/cli/session-reregister.js';

// F275 (58i rehearsal; Jet's A): your own `mirai baseline` registers MIRAI's server for your sessions
// again after a refresh's commit, within its limits (1)–(5).

const LOCK = '{"mirai_version":"0.5.2","framework_sha256":"new"}\n';
function world({ configs = ['/cfg/a'], committed = LOCK, worktree = LOCK, state = 'stale', install = null, tty = true } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'mirai-rereg-'));
  const checkout = join(base, 'checkout');
  mkdirSync(join(checkout, '.mirai'), { recursive: true });
  if (worktree !== null) writeFileSync(join(checkout, '.mirai', 'mirai.lock'), worktree);
  const files = configs.map((c, i) => {
    const f = join(base, `policy-${i}.json`);
    writeFileSync(f, JSON.stringify({ claude_config: c }));
    return { file: f, sha: `s${i}` };
  });
  const calls = { install: [], status: [], snapshot: 0, gitShow: [] };
  const out = { stdout: '', stderr: '' };
  const io = {
    cwd: checkout, env: { HOME: base, CLAUDE_CONFIG_DIR: '/cfg/terminal' },
    stdin: { isTTY: tty }, stdout: { isTTY: tty, write: (t) => { out.stdout += t; } }, stderr: { write: (t) => { out.stderr += t; } },
  };
  const deps = {
    openStore: () => ({ checkout, branch: 'main' }),
    policyFiles: () => files,
    gitShow: (cwd, spec) => { calls.gitShow.push(spec); return committed; },
    snapshot: () => { calls.snapshot += 1; return { baseSha: 'abcdef1234567890' }; },
    sessionServer: ({ env }) => ({ policySha256: `p-${env.CLAUDE_CONFIG_DIR ?? 'default'}` }),
    status: ({ env }) => { calls.status.push(env.CLAUDE_CONFIG_DIR ?? null); return { state: typeof state === 'function' ? state(env) : state }; },
    install: (a) => { calls.install.push({ config: a.env.CLAUDE_CONFIG_DIR ?? null, keep: a.keep }); if (install) return install(a); return { done: true }; },
  };
  return { io, deps, calls, out };
}

test('F275 (1): no registration MIRAI made for this project: nothing is registered', () => {
  const w = world({ configs: [] });
  const r = reRegisterSessionServer(w.io, w.deps);
  assert.equal(r.skipped, 'never registered');
  assert.deepEqual(w.calls.install, []);
  assert.equal(w.out.stdout, '');
});

test('F275 (1): only the configs it was registered in, never the terminal\'s own; a missing one (you removed it) stays missing', () => {
  const w = world({ configs: ['/cfg/a', null, '/cfg/b'], state: (env) => (env.CLAUDE_CONFIG_DIR === '/cfg/b' ? 'missing' : 'stale') });
  const r = reRegisterSessionServer(w.io, w.deps);
  assert.deepEqual(w.calls.install.map((c) => c.config), ['/cfg/a', null]);
  assert.ok(!w.calls.status.includes('/cfg/terminal'));
  assert.deepEqual(r.done, ['/cfg/a', null]);
  // Registering one never prunes another's policy.
  assert.deepEqual(w.calls.install[0].keep, ['p-/cfg/a', 'p-default', 'p-/cfg/b']);
});

test('F275 (2): from the integration branch\'s commit only; an uncommitted refresh changes nothing and says so', () => {
  const w = world({ worktree: '{"mirai_version":"0.5.3","framework_sha256":"newer"}\n' });
  const r = reRegisterSessionServer(w.io, w.deps);
  assert.equal(r.skipped, 'not committed');
  assert.deepEqual(w.calls.gitShow, ['refs/heads/main:.mirai/mirai.lock']);
  assert.equal(w.calls.snapshot, 0);
  assert.deepEqual(w.calls.install, []);
  assert.match(w.out.stderr, /the refresh isn't committed on main yet/);
  const none = world({ committed: null });
  assert.equal(reRegisterSessionServer(none.io, none.deps).skipped, 'not committed');
});

test('F275 (3): a failed re-register prints the command with its config; nothing is thrown', () => {
  const w = world({ install: () => { throw new Error('claude mcp add-json failed: boom'); } });
  const r = reRegisterSessionServer(w.io, w.deps);
  assert.match(r.failed, /boom/);
  assert.match(w.out.stderr, /run: CLAUDE_CONFIG_DIR=\/cfg\/a mirai session-server install/);
  assert.equal(w.out.stdout, '');
});

test('F275 (4): one line says it registered again and that the open session must be restarted; a current one says nothing', () => {
  const w = world({ configs: ['/cfg/a', '/cfg/b'] });
  reRegisterSessionServer(w.io, w.deps);
  const lines = w.out.stdout.split('\n').filter(Boolean);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /registered again from main at abcdef123456 \(\/cfg\/a, \/cfg\/b\); restart your open Claude Code session/);
  const cur = world({ state: 'current' });
  reRegisterSessionServer(cur.io, cur.deps);
  assert.equal(cur.out.stdout, '');
  assert.deepEqual(cur.calls.install, []);
});

test('F275 (5): never outside your terminal (an agent\'s run, a session\'s /mirai baseline through the worker)', () => {
  const w = world({ tty: false });
  assert.equal(reRegisterSessionServer(w.io, w.deps).skipped, 'not a terminal');
  assert.deepEqual(w.calls.install, []);
  const half = world();
  half.io.stdin.isTTY = false;
  assert.equal(reRegisterSessionServer(half.io, half.deps).skipped, 'not a terminal');
});
