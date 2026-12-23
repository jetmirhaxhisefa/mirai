import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';

import { dockerPlaces } from '../../src/os/index.js';
import { miraiHome } from '../../src/store/mirai-home.js';
import { tighten } from '../../src/tests/compose.js';
import { dockerRootless, dockerSetup } from '../../src/tests/docker.js';

// Unit P01+P04 (P-11, A.9; F210, F213): under rootless Docker every service runs as "0:0"; never
// under Docker Desktop; DOCKER_HOST on Linux is always $XDG_RUNTIME_DIR/docker.sock, never the
// rootful /var/run/docker.sock.

const temps = [];
after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));
const RESOLVED = { services: { web: { image: 'app', user: '82:82', ports: ['80:80'] }, db: { image: 'postgres' } }, networks: { default: {} } };
const opts = { project: 'p', labels: { 'mirai.test-run': 'r' }, output: null };

test('P01+P04 P-11 / F210: tighten sets user "0:0" on every service under rootless, and leaves user alone otherwise', () => {
  const t = tighten(RESOLVED, { ...opts, rootless: true });
  assert.deepEqual(Object.values(t.services).map((s) => s.user), ['0:0', '0:0']);
  const d = tighten(RESOLVED, opts);
  assert.equal(d.services.web.user, '82:82');
  assert.equal(d.services.db.user, undefined);
  assert.equal(RESOLVED.services.web.user, '82:82', 'the resolved file is not changed');
});

test('P01+P04 P-11: rootless is read from SecurityOptions on Linux; never asked on macOS', async () => {
  const asked = [];
  const call = (out, status = 0) => async (_s, args) => {
    asked.push(args.join(' '));
    return { status, stdout: out, stderr: '' };
  };
  assert.equal(await dockerRootless({}, call('["name=seccomp,profile=builtin","name=rootless","name=cgroupns"]\n'), 'linux'), true);
  assert.equal(await dockerRootless({}, call('["name=apparmor","name=seccomp,profile=builtin"]\n'), 'linux'), false);
  assert.equal(await dockerRootless({}, call('', 1), 'linux'), false);
  assert.deepEqual(asked, Array(3).fill('info --format {{json .SecurityOptions}}'));
  assert.equal(await dockerRootless({}, call('["name=rootless"]'), 'darwin'), false);
  assert.equal(asked.length, 3, 'macOS: Docker Desktop is never asked');
});

test('P01+P04 P-11 / F213: on Linux DOCKER_HOST is the rootless socket; no XDG_RUNTIME_DIR is refused, never /var/run/docker.sock', () => {
  assert.equal(dockerPlaces({ HOME: '/home/x', XDG_RUNTIME_DIR: '/run/user/1001' }, 'linux').socket, '/run/user/1001/docker.sock');
  assert.equal(dockerPlaces({ HOME: '/home/x' }, 'linux').socket, null);
  assert.equal(dockerPlaces({ HOME: '/home/x', XDG_RUNTIME_DIR: 'run' }, 'linux').socket, null);
  assert.equal(dockerPlaces({ HOME: '/home/x' }, 'linux').client, '/usr/bin/docker');
  assert.equal(dockerPlaces({ HOME: '/home/x' }, 'linux').plugins, '/usr/libexec/docker/cli-plugins');
  assert.equal(dockerPlaces({ HOME: '/Users/x' }, 'darwin').socket, '/Users/x/.docker/run/docker.sock');
  // The real setup, on this machine: a stand-in client; the socket comes from the system's answer.
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'mirai-dock-')));
  temps.push(home);
  const client = join(home, 'docker');
  writeFileSync(client, '#!/bin/sh\n', { mode: 0o755 });
  const env = { HOME: home, XDG_RUNTIME_DIR: '/run/user/4242', XDG_DATA_HOME: '' };
  mkdirSync(dirname(miraiHome(env)), { recursive: true });
  const want = dockerPlaces(env).socket;
  const s = dockerSetup(env, { client, plugins: '/nowhere' });
  assert.equal(s.env.DOCKER_HOST, `unix://${want}`);
  assert.ok(!s.env.DOCKER_HOST.includes('/var/run/docker.sock'));
  if (process.platform === 'linux') {
    assert.equal(s.env.DOCKER_HOST, 'unix:///run/user/4242/docker.sock');
    assert.throws(() => dockerSetup({ HOME: home }, { client, plugins: '/nowhere' }), (e) => e.code === 'no-docker-host' && /XDG_RUNTIME_DIR/.test(e.message) && /never uses \/var\/run\/docker\.sock/.test(e.hint));
  }
});
