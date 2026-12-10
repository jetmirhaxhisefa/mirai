import { test } from 'node:test';
import assert from 'node:assert/strict';

import { coverageNote, missingCoveragePackage, runTest } from '../../src/tests/run.js';
import { fakeDocker, installed, resolvedApp } from './run-fixture.js';

// Unit 52-35 (F10, the run half): a level run with coverage whose runner can't find its coverage
// package runs once more without coverage, through 14c's fake docker.

const CONFIG = `
[compose]
files = ["compose.yml"]
env_file = ".env.test"

[[testing.levels]]
name = "unit"
command = ["run-tests"]
service = "app"
adapter = "phpunit"

[[testing.levels]]
name = "front"
command = ["run-front"]
service = "app"
workdir = "/w"
adapter = "vitest"
`;
const VITEST_OUT = " MISSING DEPENDENCY  Cannot find dependency '@vitest/coverage-v8'\n\n";

test('52-35: the missing coverage package is read from the output: Vitest, Istanbul; none otherwise', () => {
  assert.equal(missingCoveragePackage(VITEST_OUT), '@vitest/coverage-v8');
  assert.equal(missingCoveragePackage("Error: Cannot find module 'babel-plugin-istanbul'"), 'babel-plugin-istanbul');
  assert.equal(missingCoveragePackage("Cannot find module 'lodash'"), null);
  assert.equal(missingCoveragePackage('all good'), null);
  assert.equal(coverageNote('@vitest/coverage-v8'), "ran without coverage: @vitest/coverage-v8 isn't installed (add it to the image to measure coverage)");
});

test('52-35: a coverage run that says its package is missing runs again without coverage; the result is that run, coverage missing-package', async () => {
  const r = installed({ config: CONFIG, files: { 'src/a.test.ts': 'x\n' } });
  const f = fakeDocker({ resolved: resolvedApp(), execOut: VITEST_OUT, execCode: 1 });
  const out = await runTest({ cwd: r.root, env: r.env, name: 'front', coverage: true, docker: f.docker }).catch((e) => e.result ?? Promise.reject(e));
  const execs = f.calls().map((c) => c.args).filter((a) => a.includes('exec'));
  assert.equal(execs.length, 2, 'the second run');
  assert.ok(execs[0].some((a) => /coverage/.test(a)), 'the first asked for coverage');
  assert.ok(!execs[1].some((a) => /coverage/.test(a)), 'the second didn\'t');
  assert.deepEqual(out.coverage, { state: 'missing-package', package: '@vitest/coverage-v8', note: coverageNote('@vitest/coverage-v8') });
  // Without the message: one run, as before.
  const g = fakeDocker({ resolved: resolvedApp(), execOut: 'ok\n' });
  await runTest({ cwd: r.root, env: r.env, name: 'front', coverage: true, docker: g.docker }).catch((e) => e.result);
  assert.equal(g.calls().map((c) => c.args).filter((a) => a.includes('exec')).length, 1);
});
