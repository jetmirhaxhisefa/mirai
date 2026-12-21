import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { execFileSync } from 'node:child_process';

import { StoreLocationError, storeDir, systemOf } from '../../src/os/index.js';
import { miraiHome } from '../../src/store/mirai-home.js';
import { openStore } from '../../src/store/home.js';
import { init } from '../../src/install/init.js';

// Unit P01+P04 (P-2, A.2, A.9): where the store goes on Linux, asked as Linux on any machine, and
// the real store made where the system says, private as before.

const temps = [];
after(() => {
  for (const d of temps) {
    try {
      chmodSync(d, 0o700);
    } catch { /* gone */ }
    rmSync(d, { recursive: true, force: true });
  }
});
const tempDir = (name) => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), `mirai-xdg-${name}-`)));
  temps.push(d);
  return d;
};
const uid = process.getuid();

test('P01+P04 A.2: Linux: ~/.local/share/mirai by default; macOS: Application Support, XDG_DATA_HOME ignored', () => {
  assert.equal(storeDir({ HOME: '/home/x' }, 'linux', { uid }), '/home/x/.local/share/mirai');
  assert.equal(storeDir({ HOME: '/home/x', XDG_DATA_HOME: '' }, 'linux', { uid }), '/home/x/.local/share/mirai');
  assert.equal(storeDir({ HOME: '/Users/x', XDG_DATA_HOME: '/elsewhere' }, 'darwin'), '/Users/x/Library/Application Support/mirai');
  assert.throws(() => storeDir({ HOME: 'rel' }, 'linux'), (e) => e instanceof StoreLocationError && /HOME is not set/.test(e.message));
});

test('P01+P04 A.2: XDG_DATA_HOME is honoured when absolute, yours, private and outside every checkout', () => {
  const xdg = tempDir('ok');
  chmodSync(xdg, 0o700);
  assert.equal(storeDir({ HOME: '/nonexistent-home', XDG_DATA_HOME: xdg }, 'linux', { uid }), join(xdg, 'mirai'));
});

test('P01+P04 A.2: XDG_DATA_HOME is refused when relative, missing, world- or group-writable, not yours, or inside a checkout', () => {
  const refused = (env, re, opts = { uid }) => assert.throws(() => storeDir(env, 'linux', opts), (e) => e instanceof StoreLocationError && re.test(e.message) && typeof e.hint === 'string');
  refused({ HOME: '/h', XDG_DATA_HOME: 'data' }, /isn't an absolute path/);
  refused({ HOME: '/h', XDG_DATA_HOME: join(tmpdir(), 'mirai-xdg-missing-0000') }, /doesn't exist/);
  const open = tempDir('open');
  chmodSync(open, 0o777);
  refused({ HOME: '/h', XDG_DATA_HOME: open }, /group- or world-writable/);
  chmodSync(open, 0o770);
  refused({ HOME: '/h', XDG_DATA_HOME: open }, /group- or world-writable/);
  const other = tempDir('other');
  chmodSync(other, 0o700);
  refused({ HOME: '/h', XDG_DATA_HOME: other }, /isn't yours/, { uid: uid + 1 });
  const repo = tempDir('repo');
  execFileSync('git', ['init', '-q', repo]);
  const inside = join(repo, 'data');
  mkdirSync(inside, { mode: 0o700 });
  refused({ HOME: '/h', XDG_DATA_HOME: inside }, /inside a git checkout/);
});

test('P01+P04 A.2: two stores (the default and $XDG_DATA_HOME/mirai) are refused until one is gone', () => {
  const home = tempDir('home');
  const xdg = tempDir('two');
  chmodSync(xdg, 0o700);
  mkdirSync(join(home, '.local', 'share', 'mirai'), { recursive: true });
  mkdirSync(join(xdg, 'mirai'));
  assert.throws(() => storeDir({ HOME: home, XDG_DATA_HOME: xdg }, 'linux', { uid }), /there are two MIRAI stores/);
  rmSync(join(home, '.local', 'share', 'mirai'), { recursive: true });
  assert.equal(storeDir({ HOME: home, XDG_DATA_HOME: xdg }, 'linux', { uid }), join(xdg, 'mirai'));
  // XDG_DATA_HOME naming the default folder is the default, never "two stores".
  mkdirSync(join(home, '.local', 'share', 'mirai'), { recursive: true });
  assert.equal(storeDir({ HOME: home, XDG_DATA_HOME: join(home, '.local', 'share') }, 'linux', { uid }), join(home, '.local', 'share', 'mirai'));
});

test('P01+P04 P-2: miraiHome refuses with a StoreError naming the problem; the store is made where this system keeps it, 0700', () => {
  if (systemOf().name !== 'macos') assert.throws(() => miraiHome({ HOME: '/h', XDG_DATA_HOME: 'rel' }), (e) => e.code === 'bad-store-location' && /absolute/.test(e.message));
  assert.throws(() => miraiHome({ HOME: '' }), (e) => e.code === 'no-home');
  const root = tempDir('repo-store');
  execFileSync('git', ['init', '-q', '-b', 'main', root]);
  execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'first'], { cwd: root });
  const home = tempDir('home2');
  const env = { HOME: home, PATH: process.env.PATH };
  init({ cwd: root, env, branch: 'main' });
  const store = openStore({ cwd: root, env });
  const expected = systemOf().name === 'macos' ? join(home, 'Library', 'Application Support', 'mirai') : join(home, '.local', 'share', 'mirai');
  assert.equal(miraiHome(env), expected);
  assert.ok(store.dir.startsWith(`${expected}/`), store.dir);
  assert.equal(statSync(expected).mode & 0o777, 0o700);
  assert.equal(statSync(store.dir).mode & 0o777, 0o700);
});
