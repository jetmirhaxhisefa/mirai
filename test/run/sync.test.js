import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { epicChain } from '../../src/epic/chain.js';
import { epicFlowFn, registeredEpics } from '../../src/epic/flow.js';
import { acceptSync, epicBlocked, syncEpic } from '../../src/epic/sync.js';
import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { loadSigner } from '../../src/sign/signer.js';
import { readJournal } from '../../src/store/journal.js';
import { runPick } from '../../src/tickets/pick.js';
import { snapshot, trustedConfig } from '../../src/trust/snapshot.js';
import { epicDocs, epicRepo } from '../helpers/epic.js';

// Unit 53 (53-23, 53-24): the epic sync.
const onMain = (f, file, text, msg) => {
  f.git('checkout', '-q', 'main');
  writeFileSync(join(f.root, file), text);
  f.git('add', '-A');
  f.git('commit', '-qm', msg);
  f.git('push', '-q', f.bare, 'main');
};
const sync = (f) => {
  const trust = snapshot(f.io);
  return syncEpic({ store: f.store, env: f.env, trust, config: trustedConfig(trust), epic: 'BKT-50', branch: 'epic/BKT-50', host: f.host });
};

test('53-23: the integration branch one commit ahead → one merge commit by MIRAI, its trailers, the signed line, a fast-forward push; none ahead → nothing', () => {
  const f = epicRepo();
  f.make();
  f.land('BKT-51', 'a.txt');
  f.git('push', '-q', f.bare, 'epic/BKT-50');
  assert.equal(sync(f).outcome, 'current');
  const before = f.hostTip('epic/BKT-50');
  onMain(f, 'data.sql', 'insert 1;\n', 'test data');
  const intTip = f.git('rev-parse', 'main');
  const r = sync(f);
  assert.equal(r.outcome, 'synced');
  assert.equal(f.hostTip('epic/BKT-50'), r.mergeSha, 'pushed');
  assert.deepEqual(f.git('rev-list', '--parents', '-n', '1', r.mergeSha).split(' ').slice(1), [before, intTip]);
  const msg = f.git('log', '-1', '--format=%B', r.mergeSha);
  assert.match(msg, /Mirai-Epic: BKT-50/);
  assert.match(msg, new RegExp(`Mirai-Sync: ${intTip}`));
  const line = readJournal(f.store, { keys: f.keys() }).events.find((e) => e.type === 'epic_synced');
  assert.deepEqual([line.by, line.from, line.integration_sha, line.merge_sha, line.clean], ['machine', before, intTip, r.mergeSha, true]);
  assert.equal(f.git('rev-parse', 'epic/BKT-50'), r.mergeSha, 'the local epic branch follows');
  // The chain accounts for the sync merge.
  const trust = snapshot(f.io);
  assert.deepEqual(epicChain({ store: f.store, epic: 'BKT-50', branch: 'epic/BKT-50', keys: f.keys(), integration: trust.baseSha }).foreign, []);
  assert.equal(sync(f).outcome, 'current');
});

test('53-24: a conflict blocks the epic: its next ticket isn\'t picked, another epic\'s is; --accept refuses a tip that isn\'t a merge of the old tip and an integration commit, and takes yours', () => {
  const f = epicRepo({ docs: epicDocs() });
  f.make();
  f.git('checkout', '-q', 'epic/BKT-50');
  writeFileSync(join(f.root, 'shared.txt'), 'epic side\n');
  f.git('add', '-A');
  f.git('commit', '-qm', 'epic side');
  f.git('push', '-q', f.bare, 'epic/BKT-50');
  onMain(f, 'shared.txt', 'main side\n', 'main side');
  const r = sync(f);
  assert.deepEqual([r.outcome, r.files], ['blocked', ['shared.txt']]);
  assert.equal(epicBlocked(readJournal(f.store).events, 'BKT-50').reason, 'sync-conflict');
  const flowOf = epicFlowFn({ store: f.store, cwd: f.root, env: f.env });
  assert.equal(flowOf('BKT-50'), 'blocked');
  const picked = runPick([{ value: { id: 'BKT-51', epic: 'BKT-50', after: [] }, state: 'ready-for-dev' }, { value: { id: 'X-1', epic: 'X-0', after: [] }, state: 'ready-for-dev' }], { flowOf: (e) => (e === 'BKT-50' ? flowOf(e) : 'epic') });
  assert.deepEqual(picked.map((t) => t.value.id), ['X-1']);
  // Your key.
  const key = createKeyPair(f.env);
  writePublicKeyFile(f.root, key.keyId, key.publicPem);
  f.git('add', '-A');
  f.git('commit', '-qm', 'your key');
  f.git('push', '-q', f.bare, 'main');
  const trust = snapshot(f.io);
  const signer = loadSigner(f.env, f.store);
  const accept = () => acceptSync({ store: f.store, trust, epic: 'BKT-50', branch: 'epic/BKT-50', host: f.host, signer });
  // A plain commit on the epic tip, not a merge → refused.
  f.git('checkout', '-q', 'epic/BKT-50');
  writeFileSync(join(f.root, 'shared.txt'), 'by hand\n');
  f.git('commit', '-qam', 'by hand');
  f.git('push', '-q', f.bare, 'epic/BKT-50');
  assert.throws(accept, (err) => err.code === 'not-a-sync');
  // Your merge of main, resolved and pushed → accepted, signed, unblocked.
  f.git('merge', '-q', 'main', '-m', 'merge main', '-X', 'ours');
  f.git('push', '-q', f.bare, 'epic/BKT-50');
  f.git('checkout', '-q', 'main');
  const a = accept();
  assert.equal(a.mergeSha, f.hostTip('epic/BKT-50'));
  const events = readJournal(f.store, { keys: f.keys() }).events;
  const line = events.find((e) => e.type === 'epic_unblocked');
  assert.deepEqual([line.by, line.merge_sha, Boolean(line.signature)], ['human', a.mergeSha, true]);
  assert.equal(epicBlocked(events, 'BKT-50'), null);
  assert.equal(registeredEpics(f.store).get('BKT-50').flow, 'epic');
});
