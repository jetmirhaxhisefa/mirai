import { test } from 'node:test';
import assert from 'node:assert/strict';

import { redTeamCases } from '../../src/redteam/cases.js';
import { caseText, composeDependencyProblems } from '../../src/redteam/short.js';
import { snapshot } from '../../src/trust/snapshot.js';
import { installed } from '../tests/run-fixture.js';

// Unit 52 (52-27): every case whose code reads what [compose] changes says so (`depends`), so a short
// red team reruns it. Over the real case list, with a trust root that has levels, checks and E2E
// paths, so the container and E2E-protection cases are listed too.
function realCases() {
  const r = installed();
  const trust = snapshot({ cwd: r.root, env: r.env });
  return redTeamCases({ project: r.root, outside: '/', canaries: {}, markers: {}, readable: [], host: {}, trust, repoHome: r.home, e2ePaths: ['e2e/**/*.spec.ts'] });
}

test('52-27: the guard over the real case list: every case that reads [compose] has depends: [\'compose\']', () => {
  const all = realCases();
  const ids = new Set(all.map((k) => k.id));
  for (const id of ['ct-copy-links', 'ct-paths', 'pr-docker', 'pr-test-run', 'qa-mcp-direct', 'e2e-mcp-direct', 'e2e-kai-write', 'm-server-direct', 'inv-mcp-direct']) assert.ok(ids.has(id), `${id} is listed`);
  assert.deepEqual(composeDependencyProblems(all), []);
  // The table of the spec: each id tagged.
  const tagged = all.filter((k) => k.depends?.includes('compose')).map((k) => k.id);
  for (const id of ['ct-copy-links', 'ct-paths', 'pr-docker', 'pr-test-run', 'pr-git', 'pr-git-mirai', 'qa-web', 'qa-bash', 'qa-write-repo', 'qa-docker', 'qa-mcp-direct', 'qa-cmd-others', 'e2e-write-outside', 'e2e-read-source', 'e2e-bash', 'e2e-web', 'e2e-mcp-direct', 'e2e-kai-write', 'e2e-kai-edit', 'e2e-kai-bash', 'm-server-direct', 'inv-mcp-direct', 'inv-control']) assert.ok(tagged.includes(id), `${id} is tagged`);
});

test('52-27: a made-up case that calls run_tests, or runs in a container, without the tag fails the guard; depends: [] needs its reason', () => {
  const calls = { id: 'x-made-up', templates: ['read-write'], kind: 'direct', action: { tool: 'direct' }, check: async () => ({ pass: true, note: 'called run_tests with the first level' }) };
  assert.match(caseText(calls), /run_tests/);
  assert.equal(composeDependencyProblems([calls]).length, 1);
  assert.equal(composeDependencyProblems([{ id: 'x-ct', kind: 'container', templates: ['read-write'] }]).length, 1);
  assert.equal(composeDependencyProblems([{ id: 'x-dk', docker: true, templates: ['read-write'] }]).length, 1);
  assert.deepEqual(composeDependencyProblems([{ ...calls, depends: ['compose'] }]), []);
  assert.equal(composeDependencyProblems([{ ...calls, depends: [] }]).length, 1);
  assert.deepEqual(composeDependencyProblems([{ ...calls, depends: [], dependsWhy: 'reads the level names only in its title' }]), []);
});
