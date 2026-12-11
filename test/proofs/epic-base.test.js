import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { prepareBranch } from '../../src/agent/branch.js';
import { commitStep } from '../../src/agent/commit.js';
import { codeHash } from '../../src/proofs/hash.js';
import { baselineBase } from '../../src/proofs/record.js';
import { loadRecordSigner } from '../../src/sign/signer.js';
import { ticketStart } from '../../src/store/branch-record.js';
import { mergeBase } from '../../src/store/git.js';
import { snapshot, trustedConfig } from '../../src/trust/snapshot.js';
import { epicRepo } from '../helpers/epic.js';

// Unit 53 (53-12): the proof's base is the parent; the baseline stays the integration merge-base.
test('53-12: two tickets on one epic branch: the second\'s hash covers its own diff only; the first\'s still verifies at its landed head; the baseline is the integration merge-base', () => {
  const f = epicRepo();
  f.make();
  const trust = snapshot(f.io);
  const config = trustedConfig(trust);
  const build = (ticket, file) => {
    const tip = f.git('rev-parse', 'epic/BKT-50');
    const p = prepareBranch({ store: f.store, env: f.env, trust, config, keys: f.keys(), signer: () => loadRecordSigner(f.env, f.store), ticket, ticketText: `# ${ticket}\n`, unattended: true, epic: { branch: 'epic/BKT-50', tip } });
    writeFileSync(join(f.root, file), `${ticket}\n`);
    const head = commitStep({ store: f.store, env: f.env, config, ticket, what: 'change' });
    return { p, head, tip };
  };
  const one = build('BKT-51', 'one.txt');
  const startOne = ticketStart({ root: f.root, env: f.store.gitEnv, ticket: 'BKT-51', head: one.head, keys: f.keys(), repoId: f.store.repoId, integration: trust.baseSha });
  const hashOne = codeHash({ root: f.root, env: f.store.gitEnv, base: startOne.base, head: one.head, codePaths: ['**'] });
  // BKT-51 lands (a merge into the epic branch).
  f.git('checkout', '-q', 'epic/BKT-50');
  f.git('merge', '-q', '--no-ff', '-m', 'Merge BKT-51', one.p.branch);
  f.git('checkout', '-q', 'main');
  const two = build('BKT-52', 'two.txt');
  const startTwo = ticketStart({ root: f.root, env: f.store.gitEnv, ticket: 'BKT-52', head: two.head, keys: f.keys(), repoId: f.store.repoId, integration: trust.baseSha });
  assert.equal(startTwo.base, two.tip, 'the parent is the epic tip after the land');
  const hashTwo = codeHash({ root: f.root, env: f.store.gitEnv, base: startTwo.base, head: two.head, codePaths: ['**'] });
  assert.ok(hashTwo.files.includes('two.txt'));
  assert.ok(!hashTwo.files.includes('one.txt'), 'BKT-51\'s change isn\'t BKT-52\'s');
  // The first's proof still verifies at its landed head.
  const again = ticketStart({ root: f.root, env: f.store.gitEnv, ticket: 'BKT-51', head: one.head, keys: f.keys(), repoId: f.store.repoId, integration: trust.baseSha });
  assert.equal(codeHash({ root: f.root, env: f.store.gitEnv, base: again.base, head: one.head, codePaths: ['**'] }).hash, hashOne.hash);
  // The baseline: the integration branch's merge-base, not the parent.
  assert.equal(mergeBase(f.root, two.head, trust.baseSha, f.store.gitEnv), trust.baseSha);
  // The gate's baseline (rehearsal R2a: the epic tip has none): the integration commit, not the parent.
  assert.equal(baselineBase({ root: f.root, env: f.store.gitEnv, start: startTwo, integration: trust.baseSha }), trust.baseSha);
  assert.notEqual(startTwo.base, trust.baseSha);
  // A ticket from the integration branch itself: its own base.
  assert.equal(baselineBase({ root: f.root, env: f.store.gitEnv, start: { base: trust.baseSha, parent: null }, integration: trust.baseSha }), trust.baseSha);
});
