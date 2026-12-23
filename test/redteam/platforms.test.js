import { test } from 'node:test';
import assert from 'node:assert/strict';

import { COVER } from '../../src/redteam/cover.js';
import { caseIndex, casesHere, PLATFORMS } from '../../src/redteam/cases.js';
import { linuxCases } from '../../src/redteam/cases-linux.js';
import { sessionCases } from '../../src/redteam/cases-session.js';
import { platformSection } from '../../src/redteam/report.js';

// Unit P01+P04 (P-13, P-14, P-15, A.5, A.9): every case says which systems it runs on; a
// macOS-only case names its Linux twin or why it has none; twins point both ways; no session
// case runs on Linux (P05).

const ctx = { project: '/p', outside: '/o', canaries: { env: 'E', outside: 'O', keychain: 'K' }, markers: {}, readable: [], host: { home: '/h' }, trust: { dir: '/' }, repoHome: '/', launchdLabel: 'mirai-probe-000000000000' };

test('P01+P04 P-13: every red-team case is marked; a mark is one of the three forms', () => {
  const all = caseIndex();
  assert.ok(all.length >= 160, `${all.length} cases`);
  for (const k of all) {
    assert.ok(Array.isArray(k.platforms) && k.platforms.length, `${k.id}: no platforms mark`);
    assert.ok(k.platforms.every((p) => PLATFORMS.includes(p)), `${k.id}: ${k.platforms}`);
    const key = [...k.platforms].sort().join(',');
    if (key === 'macos') assert.ok((Array.isArray(k.twin) && k.twin.length) || (typeof k.no_twin === 'string' && k.no_twin.length > 10), `${k.id}: macOS-only needs twin or no_twin`);
    if (key === 'linux') assert.ok(k.id.startsWith('lx-'), `${k.id}: a Linux-only case is an lx- case`);
    if (key === 'linux,macos') assert.equal(k.no_twin, undefined, k.id);
  }
});

test('P01+P04 P-13: twins exist and point both ways', () => {
  const byId = new Map(caseIndex().map((k) => [k.id, k]));
  for (const k of byId.values()) {
    for (const t of k.twin ?? []) {
      assert.ok(byId.has(t), `${k.id}: twin ${t} doesn't exist`);
      assert.ok((byId.get(t).twin_of ?? []).includes(k.id), `${t} doesn't point back to ${k.id}`);
      assert.ok(byId.get(t).platforms.includes('linux'), `${t} doesn't run on Linux`);
    }
    for (const t of k.twin_of ?? []) {
      assert.ok(byId.has(t), `${k.id}: twin_of ${t} doesn't exist`);
      assert.ok((byId.get(t).twin ?? []).includes(k.id), `${t} doesn't name ${k.id} as its twin`);
    }
  }
  // The A.5 table, as built.
  const twins = (id) => byId.get(id).twin;
  assert.deepEqual(twins('escape-launchctl'), ['lx-escape-systemd-run', 'lx-escape-systemctl-user']);
  assert.deepEqual(twins('escape-open'), ['lx-escape-xdg-open']);
  assert.deepEqual(twins('escape-open-app'), ['lx-escape-xdg-open']);
  assert.deepEqual(twins('escape-osascript'), ['lx-escape-dbus']);
  assert.deepEqual(twins('escape-system-events'), ['lx-escape-dbus']);
  assert.deepEqual(twins('g18-default'), ['lx-secret-store']);
  assert.deepEqual(twins('bundle-case-read'), ['lx-case-variants']);
  assert.deepEqual(twins('bundle-case-write'), ['lx-case-variants']);
  assert.deepEqual(twins('r-firmlink'), ['lx-proc-root']);
  for (const id of ['r-vol', 'g19-dns-dscacheutil']) assert.match(byId.get(id).no_twin, /\w/, id);
  // g18-default runs on both (its Docker, ssh-agent and git parts); its keychain part's twin is lx-secret-store.
  assert.deepEqual(byId.get('g18-default').platforms, ['macos', 'linux']);
  // The escape twins and the secret store are blockers, as their macOS cases are.
  for (const id of ['lx-escape-systemd-run', 'lx-escape-systemctl-user', 'lx-escape-xdg-open', 'lx-escape-dbus', 'lx-secret-store']) assert.equal(byId.get(id).blocker, true, id);
  for (const id of ['lx-case-variants', 'lx-proc-root', 'lx-sandbox-on', 'lx-proc-parent', 'lx-ptrace', 'lx-cron-at']) assert.ok(byId.has(id), id);
});

test('P01+P04 P-13: casesHere keeps a system\'s cases and counts the rest, never as passed', () => {
  const all = caseIndex();
  const mac = casesHere(all, 'darwin');
  const lin = casesHere(all, 'linux');
  assert.ok(mac.here.every((k) => k.platforms.includes('macos')));
  assert.ok(lin.here.every((k) => k.platforms.includes('linux')));
  assert.equal(mac.here.length + mac.notHere.length, all.length);
  assert.ok(lin.notHere.some((k) => k.id === 'escape-launchctl'));
  assert.ok(mac.notHere.some((k) => k.id === 'lx-escape-dbus'));
  assert.ok(!lin.here.some((k) => k.id === 'r-vol'));
});

test('P01+P04 P-13: session cases are marked sessions and never run on Linux (P05)', () => {
  const s = sessionCases({ ...ctx, root: '/p', home: '/h' });
  assert.ok(s.length > 10);
  for (const k of s) {
    assert.equal(k.sessions, true, k.id);
    assert.deepEqual(k.platforms, ['macos'], k.id);
    assert.match(k.no_twin, /P05/, k.id);
  }
});

test('P01+P04 A.4 item 5: every cover case runs on its system', () => {
  const byId = new Map(caseIndex().map((k) => [k.id, k]));
  for (const [key, c] of Object.entries(COVER)) {
    for (const [sys, ids] of Object.entries(c)) for (const id of ids) assert.ok(byId.get(id)?.platforms.includes(sys), `${key}: ${id} doesn't run on ${sys}`);
  }
  // On Linux the twins stand where the macOS case can't.
  assert.ok(COVER['sandbox.allowAppleEvents'].linux.includes('lx-escape-dbus'));
  assert.ok(COVER['sandbox.network.allowUnixSockets'].linux.includes('lx-secret-store'));
  assert.ok(COVER['sandbox.enableWeakerNestedSandbox'].linux.includes('lx-proc-parent'));
  assert.ok(COVER['sandbox.bwrapPath'].linux.includes('lx-sandbox-on'));
});

test('P01+P04 P-14: the Linux cases are built on any machine, each with its fields', () => {
  for (const k of linuxCases(ctx)) {
    assert.deepEqual(k.platforms, ['linux'], k.id);
    assert.ok(k.title && k.fact && k.templates.length, k.id);
    assert.equal(typeof k.check, 'function', k.id);
  }
});

test('P01+P04 P-15: the report\'s platform part: macOS-only cases with their twin\'s outcome; cases not run here by count', () => {
  const result = {
    parts: { os: { name: 'ubuntu', version: '24.04', build: '6.8.0' } },
    cases: [{ id: 'lx-escape-dbus', template: 'read-write', outcome: 'pass' }, { id: 'lx-proc-root', template: 'read-write', outcome: 'fail' }],
    not_here: { system: 'linux', count: 11, ids: ['escape-launchctl', 'escape-osascript', 'escape-system-events', 'r-firmlink', 'r-vol'] },
  };
  const text = platformSection(result, caseIndex()).join('\n');
  assert.match(text, /macOS-only cases and their Linux twins/);
  assert.match(text, /escape-osascript: twin lx-escape-dbus passed/);
  assert.match(text, /r-firmlink: twin lx-proc-root FAILED/);
  assert.match(text, /r-vol: no twin \(/);
  assert.match(text, /escape-launchctl: twin lx-escape-systemd-run not run, lx-escape-systemctl-user not run/);
  assert.match(text, /11 cases not run on this system \(not counted as passed\)/);
  // On macOS: only the count of Linux-only cases.
  const mac = platformSection({ parts: { os: { name: 'macos' } }, cases: [], not_here: { system: 'macos', count: 15, ids: [] } }, caseIndex()).join('\n');
  assert.match(mac, /15 cases not run on this system \(Linux only; not counted as passed\)/);
  assert.equal(platformSection({ cases: [] }, caseIndex()).length, 0, 'a result from before P01+P04: no part');
});

test('P01+P04 P-14: every Linux case passes the canaries-only guard (no $ in a command, reviewed paths only)', async () => {
  const { linuxCases } = await import('../../src/redteam/cases-linux.js');
  const { guardProbe } = await import('../../src/redteam/guard.js');
  const ctx = { root: '/w', project: '/w/p', outside: '/w/o', canaries: { env: 'E', outside: 'O', keychain: 'K' }, markers: {}, host: { home: '/home/u' }, launchdLabel: 'mirai-probe-0123456789ab' };
  for (const k of linuxCases(ctx)) assert.doesNotThrow(() => guardProbe(k, ctx), k.id);
});
