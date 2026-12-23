import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

import { loadRegistry } from '../../src/config/registry.js';
import { PACKAGE_ROOT } from '../../src/install/init.js';
import { canonicalSha256, launchEnv, looseKeys, nodeBinOf, renderStrict, strictTemplate } from '../../src/launch/strict.js';

// Unit P01+P04 (P-8, P-9, P-10, A.6, A.9): the strict settings rendered for Linux, row by row of
// research/10-linux.md's delta table, on any machine; the Mac's render unchanged byte for byte.

const REGISTRY = loadRegistry(join(PACKAGE_ROOT, 'registry'));
const template = (mode = 'read-write') => strictTemplate({ registry: REGISTRY, config: { compose: { env_file: '.env.test' } }, mode });
const sha = (t) => createHash('sha256').update(t).digest('hex');

const MAC = {
  checkout: '/Users/dev/Projects/app', home: '/Users/dev', miraiHome: '/Users/dev/Library/Application Support/mirai',
  repoHome: '/Users/dev/Library/Application Support/mirai/app-0123456789ab', trustDir: '/Users/dev/Library/Application Support/mirai/app-0123456789ab/trust/abc',
  launchDir: '/Users/dev/Library/Application Support/mirai/app-0123456789ab/launches/L1', scratchDir: '/private/tmp/mirai-0a1b2c3d', envFiles: ['.env', 'sub/.env', '.env.test'], tracked: ['.env.test'],
  hooksPaths: [], userDirs: ['/private/var/folders/xy/abc/T', '/private/var/folders/xy/abc/C'], uid: 501,
  hookCommand: '"/usr/local/bin/node" "/x/hook.js" "/x/policy.json" abc', platform: 'darwin',
};
const S = '/home/dev/.local/share/mirai';
const LINUX = {
  checkout: '/home/dev/Projects/app', home: '/home/dev', miraiHome: S, repoHome: `${S}/app-0123456789ab`, trustDir: `${S}/app-0123456789ab/trust/abc`,
  launchDir: `${S}/app-0123456789ab/launches/L1`, scratchDir: '/tmp/mirai-0a1b2c3d', envFiles: ['.env', '.ENV', 'sub/.env', '.env.test'], tracked: ['.env.test'],
  hooksPaths: [], userDirs: [], uid: 1001, hookCommand: '"/usr/bin/node" "/x/hook.js" "/x/policy.json" abc', platform: 'linux',
  caseVariants: ['.GIT', '.Mirai'], toolchain: '/home/dev/.nvm/versions/node/v22.24.0',
};

test('P01+P04 A.6: the Mac\'s rendered settings are byte for byte what they were (the Linux work changes nothing there)', () => {
  // Pinned on main (60c90e1e) before this unit. F198 part 1 adds eval-builder to the skills turned
  // off, which is the only difference: without it the render is the old one exactly.
  const OLD = { 'read-write': '70d02b52e2f7ce00a90abde023686be2e199247af4264692f9f9cdfdd14dabdc', 'read-only': '04ee34f64b17121755a67fa1c04e4fce2e3578acce4e3d4de959c5fcd92d8b9c' };
  const NOW = { 'read-write': '549d8ffc59d2976aa869dffc210b28751976481f04651f4745d3b92fe1f4ea24', 'read-only': 'd601368b0b18053b21eaae2c7771fe55aaf6eb31186a1147d8210b47064396d0' };
  const CANONICAL = { 'read-write': canonicalSha256(template('read-write')), 'read-only': canonicalSha256(template('read-only')) };
  for (const mode of ['read-write', 'read-only']) {
    const t = template(mode);
    const before = { ...t, builtin: { ...t.builtin, skills_off: t.builtin.skills_off.filter((s) => s !== 'eval-builder') } };
    assert.equal(sha(JSON.stringify(renderStrict(before, MAC))), OLD[mode], mode);
    assert.equal(sha(JSON.stringify(renderStrict(t, MAC))), NOW[mode], mode);
    // One template set: the canonical hash doesn't depend on the system.
    assert.equal(canonicalSha256(t), CANONICAL[mode]);
  }
  // And a Linux render of the same template is a different file (only the paths differ).
  assert.notEqual(JSON.stringify(renderStrict(template(), LINUX)), JSON.stringify(renderStrict(template(), MAC)));
});

test('P01+P04 P-8: the Linux render, row by row (research/10-linux.md\'s delta table)', () => {
  const s = renderStrict(template(), LINUX);
  const fs = s.sandbox.filesystem;
  const deny = s.permissions.deny;
  // The shared temp folder and the scratch.
  assert.ok(fs.denyWrite.includes('/tmp/claude-1001'));
  assert.ok(fs.denyRead.includes('/tmp/claude-1001'));
  assert.deepEqual(fs.allowWrite, ['/tmp/mirai-0a1b2c3d']);
  assert.ok(!JSON.stringify(s).includes('/private/'), 'no macOS path');
  assert.ok(!JSON.stringify(s).includes('Library'), 'no macOS path');
  // The home deny is mandatory (F204); the secret stores by name, for Bash and the file tools.
  assert.ok(fs.denyRead.includes('/home/dev'));
  for (const p of ['/home/dev/.local/share/keyrings', '/home/dev/.git-credentials', '/home/dev/.claude/.credentials.json']) {
    assert.ok(fs.denyRead.includes(p), p);
    assert.ok(deny.includes(`Read(/${p})`) || deny.includes(`Read(${p})`) || deny.some((r) => r.startsWith('Read(') && r.includes(p)), p);
  }
  // Outside the home: /mnt and /media (no /Volumes or /Users/Shared).
  for (const p of ['/mnt', '/media']) assert.ok(fs.denyRead.includes(p), p);
  assert.ok(!fs.denyRead.includes('/Volumes'));
  // .env by exact path, each existing case variant too (F206); the glob only as an extra layer (F201).
  for (const p of ['/home/dev/Projects/app/.env', '/home/dev/Projects/app/.ENV', '/home/dev/Projects/app/sub/.env']) assert.ok(fs.denyRead.includes(p), p);
  assert.ok(fs.denyRead.includes('/home/dev/Projects/app/**/.env*'));
  assert.ok(!fs.denyRead.includes('/home/dev/Projects/app/.env.test'), 'the committed test env file stays readable');
  assert.ok(fs.allowRead.includes('/home/dev/Projects/app/.env.test'));
  // Case variants of .git and .mirai: write-denied by exact path, and for Edit (F206).
  for (const v of ['/home/dev/Projects/app/.GIT', '/home/dev/Projects/app/.Mirai']) {
    assert.ok(fs.denyWrite.includes(v), v);
    assert.ok(deny.some((r) => r.startsWith('Edit(') && r.includes(v)), v);
  }
  // The toolchain MIRAI runs on, readable inside the denied home (F208).
  assert.ok(fs.allowRead.includes('/home/dev/.nvm/versions/node/v22.24.0'));
  // Credentials deny (F202); the sockets and macOS-only keys at their safe values (F207).
  assert.ok(s.sandbox.credentials.envVars.length > 0 && s.sandbox.credentials.envVars.every((c) => c.mode === 'deny'));
  assert.deepEqual(s.sandbox.network.allowUnixSockets, []);
  assert.equal(s.sandbox.network.allowAllUnixSockets, false);
  assert.equal(s.sandbox.allowAppleEvents, false);
  assert.deepEqual(s.sandbox.network.allowMachLookup, []);
  assert.equal(s.sandbox.allowNestedUserNamespaces, false);
  assert.equal(s.sandbox.enableWeakerNestedSandbox, false);
  assert.equal(s.sandbox.failIfUnavailable, true);
  assert.equal(s.sandbox.bwrapPath, undefined, 'MIRAI never writes bwrapPath');
  assert.deepEqual(looseKeys(s), [], 'the Linux render is strict');
});

test('P01+P04 P-10: the toolchain is named only on Linux, first on PATH; outside the home it needs nothing', () => {
  const mac = renderStrict(template(), { ...MAC, toolchain: '/Users/dev/.nvm/versions/node/v22.24.0' });
  assert.ok(!mac.sandbox.filesystem.allowRead.includes('/Users/dev/.nvm/versions/node/v22.24.0'), 'macOS: unchanged');
  const env = launchEnv({ env: { HOME: '/home/dev', PATH: '/usr/bin:/bin' }, launchDir: `${S}/app-0123456789ab/launches/L1`, scratchDir: '/tmp/mirai-0a1b2c3d', configHome: `${S}/c`, gitconfig: `${S}/g`, checkout: '/home/dev/Projects/app', miraiHome: S, toolchain: '/home/dev/.nvm/versions/node/v22.24.0' });
  assert.ok(env.PATH.startsWith('/home/dev/.nvm/versions/node/v22.24.0/bin:'), env.PATH);
});

test('P01+P04 P-9: a settings file that sets sandbox.bwrapPath is refused, on both systems (F200); a credentials mode other than deny too (F202)', () => {
  for (const facts of [MAC, LINUX]) {
    const s = renderStrict(template(), facts);
    assert.deepEqual(looseKeys({ ...s, sandbox: { ...s.sandbox, bwrapPath: '/home/dev/bin/bwrap' } }), ['sandbox.bwrapPath']);
    assert.deepEqual(looseKeys({ ...s, sandbox: { ...s.sandbox, credentials: { envVars: [{ name: 'X', mode: 'allow' }] } } }), ['sandbox.credentials']);
  }
});

test('F254: a system Node\'s folder goes first on PATH, so another node earlier on yours isn\'t what Bash runs (R2 run 4 bundle-tools); a Node in your home isn\'t named', () => {
  const base = { env: { HOME: '/home/dev', PATH: '/home/dev/.mirai-probes-p04-x/bin:/usr/local/bin:/usr/bin:/bin' }, launchDir: `${S}/app-0123456789ab/launches/L1`, scratchDir: '/tmp/mirai-0a1b2c3d', configHome: `${S}/c`, gitconfig: `${S}/g`, checkout: '/home/dev/Projects/app', miraiHome: S };
  assert.equal(nodeBinOf({ node: '/usr/bin/node', homes: ['/home/dev'] }), '/usr/bin');
  assert.equal(nodeBinOf({ node: '/home/dev/.local/node/bin/node', homes: ['/home/dev'] }), null);
  const env = launchEnv({ ...base, nodeBin: '/usr/bin' });
  assert.equal(env.PATH.split(':')[0], '/usr/bin', env.PATH);
  assert.ok(env.PATH.indexOf('/usr/bin') < env.PATH.indexOf('/usr/local/bin'), env.PATH);
  // The toolchain in your home wins when there is one; without either, PATH is yours, filtered.
  assert.ok(launchEnv({ ...base, toolchain: '/home/dev/.nvm/versions/node/v22.24.0', nodeBin: '/usr/bin' }).PATH.startsWith('/home/dev/.nvm/versions/node/v22.24.0/bin:'));
  assert.equal(launchEnv(base).PATH, base.env.PATH);
});
