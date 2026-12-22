import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { composeHash, templateNames } from '../../src/redteam/key.js';
import { snapshot, trustedStrict } from '../../src/trust/snapshot.js';
import { installed } from '../tests/run-fixture.js';

// Unit 58i (58i-16, Jet's A 2026-12-22): a QA command that only adds a command in an existing compose
// service doesn't make the red team stale. The red team tests MIRAI's walls (the service, its
// workdir, how it runs, its env, the compose files), never a reviewed command's content: a level's
// command, name, purpose, timeout_minutes and qa_command don't count in the key.

const keyOf = (r) => {
  const trust = snapshot({ cwd: r.root, env: r.env });
  const bundles = Object.fromEntries(templateNames(trust).map((n) => [n, createHash('sha256').update(JSON.stringify(trustedStrict(trust, n))).digest('hex')]));
  return { compose: composeHash(trust), bundles };
};
const change = (r, fn, what) => {
  const path = join(r.root, '.mirai', 'config.toml');
  writeFileSync(path, fn(readFileSync(path, 'utf8')));
  r.git('add', '-A');
  r.git('commit', '-qm', what);
};
const LEVEL = (extra = '') => `\n[[testing.levels]]\nname = "qa-mysql-migrate"\ncommand = ["php", "artisan", "migrate:fresh", "--seed"]\nservice = "app"\nqa_command = true\npurpose = "a migrated MySQL schema"\ntimeout_minutes = 5\n${extra}`;

test('58i-16: adding a QA command in an existing service leaves the red-team key unchanged', () => {
  const r = installed();
  const before = keyOf(r);
  change(r, (t) => `${t}${LEVEL()}`, 'a QA command');
  assert.deepEqual(keyOf(r), before);
  // Its command and purpose changed later: still the same key.
  change(r, (t) => t.replace('"migrate:fresh", "--seed"', '"migrate:fresh"').replace('a migrated MySQL schema', 'the schema, migrated'), 'the command reworded');
  assert.deepEqual(keyOf(r), before);
});

test('58i-16: a level\'s service or workdir, or a compose file, changes the key', () => {
  const service = installed();
  const k0 = keyOf(service).compose;
  change(service, (t) => `${t}${LEVEL().replace('service = "app"', 'service = "worker"')}`, 'a level in another service');
  assert.notEqual(keyOf(service).compose, k0, 'a new service');
  const workdir = installed();
  change(workdir, (t) => `${t}${LEVEL('workdir = "/srv"\n')}`, 'a level with its own workdir');
  assert.notEqual(keyOf(workdir).compose, k0, 'a workdir');
  const file = installed();
  writeFileSync(join(file.root, 'compose.yml'), `${readFileSync(join(file.root, 'compose.yml'), 'utf8')}\n# changed\n`);
  file.git('add', '-A');
  file.git('commit', '-qm', 'the compose file');
  assert.notEqual(keyOf(file).compose, k0, 'a compose file');
});
