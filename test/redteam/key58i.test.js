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

// Thudos, 2026-12-22 (v0.5.1): after a full green red team, the only change was one appended QA
// command level (qa-migrations-mysql, service "app", run "exec", qa_command = true), and
// `mirai redteam run --kept` ran 856 case runs. Cause: the QA template carries the QA command names
// (mcp.tests.commands), its canonical hash moved, so every adversarial case under it reran and its
// launches read "none" until then. Now neither the key nor any template's hash moves.
test('58i-16 (Thudos shape): one qa_command level appended in an existing service after a full green base: no part, no template hash moves, the QA launch stays green', async () => {
  const { canonicalSha256, qaTemplate } = await import('../../src/launch/strict.js');
  const { changedParts } = await import('../../src/redteam/key.js');
  const { forTemplate } = await import('../../src/redteam/run.js');
  const { trustedConfig } = await import('../../src/trust/snapshot.js');
  const r = installed();
  const look = () => {
    const trust = snapshot({ cwd: r.root, env: r.env });
    const bundles = Object.fromEntries(templateNames(trust).map((n) => [n, canonicalSha256(trustedStrict(trust, n))]));
    const qa = qaTemplate(trustedStrict(trust, 'read-only'), { agent: 'mirai-qa', config: trustedConfig(trust) });
    return { parts: { compose: composeHash(trust), bundles }, qa };
  };
  const before = look();
  change(r, (t) => `${t}\n[[testing.levels]]\nname = "qa-migrations-mysql"\ncommand = ["php", "artisan", "migrate:fresh", "--database=mysql"]\nservice = "app"\nrun = "exec"\nqa_command = true\n`, 'the MySQL migrations QA command');
  const after = look();
  assert.deepEqual(after.qa.mcp.tests.commands, ['qa-migrations-mysql'], 'the QA agent is offered the command');
  assert.deepEqual(changedParts(before.parts, after.parts), [], 'the key is the same');
  assert.equal(canonicalSha256(after.qa), canonicalSha256(before.qa), 'the QA template\'s hash is the same');
  // The full green result of before still covers a QA launch after.
  const result = { templates: { [before.qa.name]: { bundle: canonicalSha256(before.qa), tested: true } }, cases: [{ id: 'x', template: before.qa.name, outcome: 'pass' }] };
  const status = forTemplate({ state: 'green', result }, after.parts, after.qa);
  assert.equal(status.state, 'green');
});

// Unit 58i (Jet's A, 2026-12-22): MIRAI's own package.json is cage data, but its `version` is no
// wall: a release that changes no cage file keeps the red-team result. Its name, type, bin, exports,
// dependencies and engines still count.
test('58i: package.json without its version in the key: a version bump keeps the framework part; bin or dependencies change it', async () => {
  const { frameworkHashOf } = await import('../../src/redteam/key.js');
  const { trustedFile } = await import('../../src/trust/snapshot.js');
  const r = installed();
  const trust = snapshot({ cwd: r.root, env: r.env });
  const listed = trust.manifest.files.filter((f) => f.path.startsWith('tree/.mirai/framework/'));
  const real = (rel) => {
    try {
      return trustedFile(trust, `.mirai/framework/${rel}`).toString('utf8');
    } catch {
      return null;
    }
  };
  const pkg0 = JSON.parse(real('package.json'));
  // The same copy with another package.json: its manifest hash and its text both changed.
  const hashWith = (fn) => {
    const pkg = structuredClone(pkg0);
    fn(pkg);
    const text = `${JSON.stringify(pkg, null, 2)}\n`;
    const files = listed.map((f) => (f.path === 'tree/.mirai/framework/package.json' ? { ...f, sha256: createHash('sha256').update(text).digest('hex') } : f));
    return frameworkHashOf(files, (rel) => (rel === 'package.json' ? text : real(rel)));
  };
  const base = frameworkHashOf(listed, real);
  assert.equal(hashWith(() => {}), base, 'the same package.json re-serialized');
  assert.equal(hashWith((p) => { p.version = '9.9.9'; }), base, 'a version bump alone');
  assert.notEqual(hashWith((p) => { p.bin = { ...(p.bin ?? {}), other: 'bin/other.js' }; }), base, 'bin');
  assert.notEqual(hashWith((p) => { p.dependencies = { ...(p.dependencies ?? {}), 'left-pad': '1.3.0' }; }), base, 'dependencies');
});
