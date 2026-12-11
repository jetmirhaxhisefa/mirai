import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { epicChain } from '../../src/epic/chain.js';
import { snapshot } from '../../src/trust/snapshot.js';
import { epicRepo } from '../helpers/epic.js';

// Unit 53 (53-25): every commit on the epic branch that the integration branch lacks is one MIRAI
// can account for, or it is foreign.
const chainOf = (f) => epicChain({ store: f.store, epic: 'BKT-50', branch: 'epic/BKT-50', keys: f.keys(), integration: snapshot(f.io).baseSha });

test('53-25: a clean chain passes: the record, two landed tickets, their land merges', () => {
  const f = epicRepo();
  f.make();
  f.land('BKT-51', 'a.txt');
  f.land('BKT-52', 'b.txt');
  const c = chainOf(f);
  assert.deepEqual(c.foreign, []);
  assert.equal(c.ok, true);
  assert.equal(c.checked, 5, 'the record, two ticket commits, two merges');
});

test('53-25: a commit pushed by hand is foreign, named', () => {
  const f = epicRepo();
  f.make();
  f.land('BKT-51', 'a.txt');
  f.git('checkout', '-q', 'epic/BKT-50');
  writeFileSync(join(f.root, 'by-hand.txt'), 'x\n');
  f.git('add', '-A');
  f.git('commit', '-qm', 'by hand');
  const sha = f.git('rev-parse', 'HEAD');
  f.git('checkout', '-q', 'main');
  const c = chainOf(f);
  assert.equal(c.ok, false);
  assert.deepEqual(c.foreign.map((x) => x.sha), [sha]);
  assert.match(c.foreign[0].why, /no land, sync or record/);
});

test('53-25: a land merge commit with an edited tree is foreign; a landed line that is not the machine\'s does not count', () => {
  const f = epicRepo();
  f.make();
  const l = f.land('BKT-51', 'a.txt', { edit: 'extra.txt' });
  const c = chainOf(f);
  assert.deepEqual(c.foreign.map((x) => x.sha), [l.merge]);
  assert.match(c.foreign[0].why, /land merge commit whose tree isn't git's own merge/);
  // No landed line at all: the ticket's commit and its merge are both foreign.
  const g = epicRepo();
  g.make();
  g.git('checkout', '-q', 'epic/BKT-50');
  g.git('checkout', '-qb', 'feature/BKT-51');
  writeFileSync(join(g.root, 'a.txt'), 'a\n');
  g.git('add', '-A');
  g.git('commit', '-qm', 'BKT-51: change');
  g.git('checkout', '-q', 'epic/BKT-50');
  g.git('merge', '-q', '--no-ff', '-m', 'Merge', 'feature/BKT-51');
  g.git('checkout', '-q', 'main');
  assert.equal(chainOf(g).foreign.length, 2);
});

test('53-41 (rehearsal R10 fix): another machine\'s land (no line in this journal) is accounted for by its proofs, whatever the walk order; proofs from another base → foreign', async () => {
  const { mkdirSync } = await import('node:fs');
  const f = epicRepo();
  f.make();
  f.git('checkout', '-q', 'epic/BKT-50');
  const parent = f.git('rev-parse', 'HEAD');
  f.git('checkout', '-qb', 'feature/BKT-51-x');
  mkdirSync(join(f.root, '.mirai', 'records', 'BKT-51'), { recursive: true });
  writeFileSync(join(f.root, '.mirai', 'records', 'BKT-51', 'branch.json'), '{}\n');
  f.git('add', '-A');
  f.git('commit', '-qm', 'BKT-51: branch record');
  writeFileSync(join(f.root, 'a.txt'), 'BKT-51\n');
  f.git('add', '-A');
  f.git('commit', '-qm', 'BKT-51: change');
  const head = f.git('rev-parse', 'HEAD');
  f.git('checkout', '-q', 'epic/BKT-50');
  f.git('merge', '-q', '--no-ff', '-m', 'Merge pull request #7', 'feature/BKT-51-x');
  f.git('checkout', '-q', 'main');
  const run = (proven) => epicChain({ store: f.store, epic: 'BKT-50', branch: 'epic/BKT-50', keys: f.keys(), integration: snapshot(f.io).baseSha, proven });
  assert.deepEqual(run((t, h) => (t === 'BKT-51' && h === head ? parent : null)).foreign, []);
  assert.equal(run(() => '0'.repeat(40)).ok, false);
  assert.equal(run(null).ok, false);
});
