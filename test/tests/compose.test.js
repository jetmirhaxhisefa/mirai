import { test } from 'node:test';
import assert from 'node:assert/strict';

import { runTest } from '../../src/tests/run.js';
import { startedServices } from '../../src/tests/compose.js';
import { envFault } from '../../src/run/faults.js';
import { fakeDocker, installed, resolvedApp } from './run-fixture.js';

// Unit 52-37 (F38): one missing image refuses only the levels that start its service.

const CONFIG = `
[compose]
files = ["compose.yml"]
env_file = ".env.test"

[[testing.levels]]
name = "unit"
command = ["run-tests"]
service = "app"

[[testing.levels]]
name = "e2e"
command = ["run-e2e"]
service = "playwright"
`;
const COMPOSE = 'services:\n  app:\n    image: nginx:1.27-alpine\n  playwright:\n    image: mirai-sample-playwright:1\n    depends_on:\n      - app\n';
const resolved = () => resolvedApp({}, {
  services: {
    ...resolvedApp().services,
    playwright: { command: null, entrypoint: null, image: 'mirai-sample-playwright:1', networks: { default: null }, depends_on: { app: { condition: 'service_started', required: true } } },
  },
});

test('52-37: the services a run starts: its own and what it depends on, all the way down', () => {
  const c = { services: { a: { depends_on: ['b'] }, b: { depends_on: { c: {} } }, c: {}, d: {} } };
  assert.deepEqual([...startedServices(c, 'a')].sort(), ['a', 'b', 'c']);
  assert.deepEqual([...startedServices(c, 'd')], ['d']);
});

test('52-37: a missing image of a service the level doesn\'t start: the unit level runs; the e2e level is no-image, an environment fault, with docker compose build playwright', async () => {
  const r = installed({ config: CONFIG, compose: COMPOSE });
  const f = fakeDocker({ resolved: resolved(), missingImage: 'mirai-sample-playwright:1' });
  const unit = await runTest({ cwd: r.root, env: r.env, name: 'unit', docker: f.docker });
  assert.equal(unit.outcome, 'pass');
  const g = fakeDocker({ resolved: resolved(), missingImage: 'mirai-sample-playwright:1' });
  const err = await runTest({ cwd: r.root, env: r.env, name: 'e2e', docker: g.docker }).then(() => null, (e) => e);
  assert.equal(err?.code, 'no-image');
  assert.equal(err.result.outcome, 'env-fault', 'no longer a refusal');
  assert.equal(err.hint, 'docker compose build playwright (test runs never build or pull)');
  assert.equal(err.result.service, 'playwright');
  const fault = envFault(err.result);
  assert.equal(fault.code, 'no-image');
  assert.match(fault.fix, /^docker compose build playwright/);
});
