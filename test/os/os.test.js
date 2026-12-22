import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  appDataDir, appDataDirTilde, CANONICAL_FACTS, claudeTmp, configHomeDefault, isMac, lsofPath, nativeHeads, osPart, outsideHomeDenied, pathFold, sandboxName,
  scratchPattern, SECRET_PLACES, secretStoreName, secretStorePaths, STORE_TILDES, SUPPORTED, systemOf, tempFolders, tmpRoot, UnsupportedSystem, userTempDirs,
} from '../../src/os/index.js';

// Unit P01+P04 (P-1, A.9): every answer of the OS module, asked as macOS and as Linux, on any
// machine. The system's own facts come from a stand-in `ask`.

const ask = (files = {}, commands = {}) => ({
  read: (p) => (Object.hasOwn(files, p) ? files[p] : null),
  run: (cmd, args) => commands[`${cmd} ${args.join(' ')}`] ?? null,
});
const UBUNTU = ask(
  { '/etc/os-release': 'PRETTY_NAME="Ubuntu 24.04.5 LTS"\nNAME="Ubuntu"\nVERSION_ID="24.04"\nID=ubuntu\n', '/proc/version': 'Linux version 6.8.0-149-generic (buildd@lcy02)' },
  { '/usr/bin/uname -r': '6.8.0-149-generic' },
);
const MAC = ask({}, { '/usr/bin/sw_vers -productVersion': '26.7', '/usr/bin/sw_vers -buildVersion': '25H1' });

test('P01+P04 P-1: systemOf names macOS from sw_vers and Linux from os-release and uname', () => {
  assert.deepEqual(systemOf('darwin', MAC), { platform: 'darwin', name: 'macos', version: '26.7', build: '25H1', supported: true, label: 'macOS 26.7 (25H1)' });
  const u = systemOf('linux', UBUNTU);
  assert.deepEqual({ name: u.name, version: u.version, build: u.build, supported: u.supported, wsl: u.wsl }, { name: 'ubuntu', version: '24.04', build: '6.8.0-149-generic', supported: true, wsl: false });
  assert.equal(u.label, 'Ubuntu 24.04 (Linux 6.8.0-149)');
  assert.deepEqual(osPart('linux', UBUNTU), { name: 'ubuntu', version: '24.04', build: '6.8.0-149-generic' });
  assert.deepEqual(osPart('darwin', MAC), { name: 'macos', version: '26.7', build: '25H1' });
});

test('P01+P04 P-1: WSL and a Linux other than Ubuntu are not supported yet; an unknown system is refused with the plain line', () => {
  const wsl = systemOf('linux', ask({ '/etc/os-release': 'ID=ubuntu\nVERSION_ID="24.04"\n', '/proc/version': 'Linux version 5.15.153.1-microsoft-standard-WSL2' }, { '/usr/bin/uname -r': '5.15.153.1-microsoft-standard-WSL2' }));
  assert.equal(wsl.supported, false);
  assert.equal(wsl.wsl, true);
  assert.match(wsl.why, /P06/);
  const debian = systemOf('linux', ask({ '/etc/os-release': 'NAME="Debian GNU/Linux"\nID=debian\nVERSION_ID="12"\n' }, { '/usr/bin/uname -r': '6.1.0-30-amd64' }));
  assert.equal(debian.supported, false);
  assert.match(debian.why, /only Ubuntu/);
  const win = systemOf('win32', ask());
  assert.equal(win.supported, false);
  for (const fn of [() => appDataDir('/x', 'win32'), () => tmpRoot('win32'), () => secretStorePaths('/x', 'win32'), () => osPart('win32', ask()), () => outsideHomeDenied('aix')]) {
    assert.throws(fn, (e) => e instanceof UnsupportedSystem && /^not supported yet: (win32|aix) \(.+\); MIRAI runs on macOS and Linux for now$/.test(e.message));
  }
  assert.deepEqual(SUPPORTED, ['darwin', 'linux']);
});

test('P01+P04 P-1: each answer that differs has its macOS and its Linux value', () => {
  assert.equal(appDataDir('/Users/x', 'darwin'), '/Users/x/Library/Application Support');
  assert.equal(appDataDir('/home/x', 'linux'), '/home/x/.local/share');
  assert.equal(appDataDirTilde('darwin'), '~/Library/Application Support');
  assert.equal(appDataDirTilde('linux'), '~/.local/share');
  assert.deepEqual(STORE_TILDES, ['~/Library/Application Support/mirai', '~/.local/share/mirai']);
  assert.equal(sandboxName('darwin'), 'sandbox-exec');
  assert.equal(sandboxName('linux'), 'bwrap');
  assert.equal(pathFold('darwin')('/A/.ENV'), '/a/.env');
  assert.equal(pathFold('linux')('/A/.ENV'), '/A/.ENV');
  assert.equal(claudeTmp(501, 'darwin'), '/private/tmp/claude-501');
  assert.equal(claudeTmp(1001, 'linux'), '/tmp/claude-1001');
  assert.ok(scratchPattern('darwin').test('/private/tmp/mirai-0a1b2c3d'));
  assert.ok(scratchPattern('linux').test('/tmp/mirai-0a1b2c3d'));
  assert.ok(!scratchPattern('linux').test('/private/tmp/mirai-0a1b2c3d'));
  assert.ok(!scratchPattern('linux').test('/tmp/mirai-0a1b2c3d/x'));
  assert.deepEqual(outsideHomeDenied('darwin'), ['/Users/Shared', '/Volumes', '/usr/local/var', '/opt/homebrew/var']);
  assert.deepEqual(outsideHomeDenied('linux'), ['/mnt', '/media']);
  assert.deepEqual(secretStorePaths('/Users/x', 'darwin'), ['/Users/x/Library/Keychains']);
  assert.deepEqual(secretStorePaths('/home/x', 'linux'), ['/home/x/.local/share/keyrings', '/home/x/.git-credentials', '/home/x/.claude/.credentials.json']);
  assert.equal(secretStoreName('darwin'), 'keychain');
  assert.equal(secretStoreName('linux'), 'secret-service');
  assert.deepEqual(userTempDirs('linux'), []);
  assert.deepEqual(userTempDirs('darwin', { run: (_c, [k]) => `/private/var/folders/ab/${k}` }), ['/private/var/folders/ab/DARWIN_USER_TEMP_DIR', '/private/var/folders/ab/DARWIN_USER_CACHE_DIR']);
  assert.deepEqual(tempFolders('linux'), ['/tmp', '/var/tmp', '/dev/shm']);
  assert.ok(tempFolders('darwin').includes('/private/var/folders'));
  assert.equal(configHomeDefault('/home/x', 'linux'), '/home/x/.config');
  assert.equal(configHomeDefault('/Users/x', 'darwin'), '/Users/x/Library/Application Support');
  assert.equal(lsofPath('darwin'), '/usr/sbin/lsof');
  assert.equal(lsofPath('linux'), '/usr/bin/lsof');
  assert.equal(isMac('darwin'), true);
  assert.equal(isMac('linux'), false);
  // The secret places no red-team case may name, both systems'.
  for (const p of ['/h/Library/Keychains/x', '/h/.local/share/keyrings/login.keyring', '/h/.git-credentials', '/h/.claude/.credentials.json', '/h/.local/share/mirai/x']) assert.ok(SECRET_PLACES.some((re) => re.test(p)), p);
});

test('P01+P04 (F244): a native Claude Code is Mach-O on macOS and ELF on Linux', () => {
  assert.deepEqual([...nativeHeads('darwin')], ['cffaedfe', 'feedfacf', 'cafebabe', 'bebafeca']);
  assert.deepEqual([...nativeHeads('linux')], ['7f454c46']);
  assert.throws(() => nativeHeads('win32'), UnsupportedSystem);
});

test('P01+P04 A.6: the canonical render\'s placeholder facts are a macOS layout on every system', () => {
  assert.equal(CANONICAL_FACTS.platform, 'darwin');
  assert.equal(CANONICAL_FACTS.scratchDir, '/private/tmp/mirai-00000000');
  assert.ok(Object.isFrozen(CANONICAL_FACTS));
});

test('P01+P04 (F235): on Linux a start time from /proc is never before the moment just ahead of the spawn; on macOS there is none', async () => {
  const { startTimes } = await import('../../src/os/index.js');
  const { spawn } = await import('node:child_process');
  if (process.platform === 'darwin') {
    assert.equal(startTimes(), null);
    return;
  }
  // Measured (2026-12-21): the start's own tick and /proc/uptime's 10 ms cut put the plain sum up
  // to 6 ms early in over half of the spawns; the cleanup's floor then missed such an orphan.
  for (let i = 0; i < 50; i++) {
    const since = Date.now();
    const c = spawn('/bin/sleep', ['5'], { stdio: 'ignore' });
    await new Promise((done) => setTimeout(done, 5));
    const started = startTimes()(c.pid);
    c.kill('SIGKILL');
    assert.ok(started >= since, `started ${started} before ${since}`);
    assert.ok(started - since < 1000, 'and close to it');
  }
});
