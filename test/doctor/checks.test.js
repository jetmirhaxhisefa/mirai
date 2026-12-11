import { test } from 'node:test';
import assert from 'node:assert/strict';

import { socketPings } from '../../src/doctor/checks.js';
import { missingImagesLine } from '../../src/doctor/images.js';

// Unit 52 (52-36, F12): a MySQL health check over the socket answers during the first-start setup.
test('52-36: mysqladmin ping over the socket is flagged; the TCP forms are not', () => {
  assert.equal(socketPings('    healthcheck:\n      test: ["CMD", "mysqladmin", "ping", "-u", "root", "-p$$MYSQL_ROOT_PASSWORD"]\n').length, 1);
  assert.equal(socketPings('      test: mysqladmin ping --silent\n').length, 1);
  assert.equal(socketPings('      test: mariadb-admin ping\n').length, 1);
  assert.deepEqual(socketPings('      test: ["CMD", "mysqladmin", "ping", "-h", "127.0.0.1", "-u", "app", "-papp"]\n'), []);
  assert.deepEqual(socketPings('      test: mysqladmin ping -h127.0.0.1 -u app\n'), []);
  assert.deepEqual(socketPings('      test: mysqladmin ping --protocol=tcp -u app\n'), []);
  assert.deepEqual(socketPings('      test: mysqladmin ping --host=127.0.0.1\n'), []);
  assert.deepEqual(socketPings('      test: pg_isready\n'), []);
});

test('52-18: the missing-images line names the service, the image, the levels and the build command', () => {
  assert.equal(missingImagesLine([]), null);
  assert.equal(missingImagesLine([{ service: 'playwright', image: 'pw:1', levels: ['e2e', 'qa-explore'] }]), 'playwright\'s image pw:1 isn\'t on this Mac (it stops e2e, qa-explore): docker compose build playwright');
});
