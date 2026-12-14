import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ciTests, levelsFor } from '../../src/ci/tests.js';
import { ciRepo } from '../helpers/ci.js';

// Unit 54 (54-36, 54-67; C16): the test job's runner with a stand-in for the level runs. The levels
// come from the integration commit's config; a ticket MR compares with the known failures signed in
// its gate proof; a person's PR and an epic MR run the merge-base first, then the head.

const LEVELS = '\n[[testing.levels]]\nname = "fast"\ncommand = ["npm", "test"]\n\n[[testing.levels]]\nname = "e2e"\ncommand = ["npx", "playwright", "test"]\nservice = "web"\n';

function repo() {
  const f = ciRepo();
  appendFileSync(join(f.root, '.mirai/config.toml'), LEVELS);
  f.commit('levels');
  return f;
}
// A stand-in: `fails` names the level@rev pairs that fail; every run is recorded.
const standIn = (f, fails = () => false) => {
  const runs = [];
  return { runs, run: async ({ level, rev }) => { runs.push(`${level.name}@${rev === f.sha('main') ? 'main' : rev.slice(0, 7)}`); return { ok: !fails(level.name, rev) }; } };
};

test('54-36: levels from the integration branch\'s config; a compose service without Docker is left out', () => {
  const f = repo();
  const config = { testing: { levels: [{ name: 'unit', command: ['x'] }, { name: 'e2e', command: ['y'], service: 'web' }, { name: 'qa', command: ['z'], qa_command: true }] } };
  assert.deepEqual(levelsFor(config, { docker: false }).run.map((l) => l.name), ['unit']);
  assert.deepEqual(levelsFor(config, { docker: false }).leftOut.map((l) => l.name), ['e2e', 'qa']);
  assert.deepEqual(levelsFor(config, { docker: true }).run.map((l) => l.name), ['unit', 'e2e']);
  void f;
});

test('54-36: a MIRAI ticket MR runs at the head only; a failure the gate proof lists as known → green, a new failure → red', async () => {
  const f = repo();
  // The gate proof lists a known failure in fast. (The fixture's own `unit` level runs in the app service: left out without Docker.)
  f.git('checkout', '-q', 'main');
  const t = f.ticket('BKT-1');
  // Re-prove with known failures: a fresh ticket whose gate proof carries them.
  const known = f.ticket('BKT-2', { proofs: false });
  f.git('checkout', '-q', known.branch);
  const p = f.prove('BKT-2', { base: known.base, extra: { baseline: { sha: known.base, digest: 'x', known_failures: { fast: [{ id: 'a.test', scope: 'test', kind: null }] } } } });
  f.git('checkout', '-q', 'main');
  const s1 = standIn(f, (name) => name === 'fast');
  const green = await ciTests({ root: f.store.checkout, env: f.store.gitEnv, base: f.sha('main'), head: p.head, run: s1.run, docker: false });
  assert.equal(green.ok, true, green.lines.join('\n'));
  assert.equal(green.kind, 'ticket');
  assert.deepEqual(s1.runs, [`fast@${p.head.slice(0, 7)}`]);
  assert.match(green.lines.join('\n'), /fast: fail \(known failures in the gate proof\)/);
  assert.match(green.lines.join('\n'), /left out: e2e/);
  const s2 = standIn(f, (name) => name === 'fast');
  const red = await ciTests({ root: f.store.checkout, env: f.store.gitEnv, base: f.sha('main'), head: t.head, run: s2.run, docker: false });
  assert.equal(red.ok, false);
  assert.match(red.lines.join('\n'), /fast: fail: a new failure/);
});

test('54-36: a person\'s PR: the merge-base run, then the head run; failing at both → green, passing at the base and failing at the head → red', async () => {
  const f = repo();
  const head = f.plain('fix/x', { 'a.txt': 'a\n' });
  const s = standIn(f, (name) => name === 'fast');
  const both = await ciTests({ root: f.store.checkout, env: f.store.gitEnv, base: f.sha('main'), head, run: s.run, docker: false });
  assert.equal(both.kind, 'base-compare');
  assert.deepEqual(s.runs, ['fast@main', `fast@${head.slice(0, 7)}`]);
  assert.equal(both.ok, true);
  const s2 = standIn(f, (name, rev) => name === 'fast' && rev === head);
  const red = await ciTests({ root: f.store.checkout, env: f.store.gitEnv, base: f.sha('main'), head, run: s2.run, docker: false });
  assert.equal(red.ok, false);
  assert.match(red.lines.join('\n'), /fast: base pass, head fail: a new failure/);
});

test('54-67: an epic MR (no one gate proof at its tip) → the merge-base run, then the head run', async () => {
  const f = repo();
  f.git('checkout', '-q', '-b', 'epic/BKT-50');
  const tip = f.commit('a sync merge', { 'e.txt': 'e\n' });
  f.git('checkout', '-q', 'main');
  const s = standIn(f);
  const r = await ciTests({ root: f.store.checkout, env: f.store.gitEnv, base: f.sha('main'), head: tip, run: s.run, docker: true });
  assert.equal(r.kind, 'base-compare');
  assert.deepEqual(s.runs, ['unit@main', `unit@${tip.slice(0, 7)}`, 'fast@main', `fast@${tip.slice(0, 7)}`, 'e2e@main', `e2e@${tip.slice(0, 7)}`]);
  assert.equal(r.ok, true);
  assert.ok(readFileSync(join(f.root, '.mirai/config.toml'), 'utf8').includes('[[testing.levels]]'));
});
