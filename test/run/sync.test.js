import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { epicChain } from '../../src/epic/chain.js';
import { epicFlowFn, registeredEpics } from '../../src/epic/flow.js';
import { epicTipFor } from '../../src/epic/tip.js';
import { acceptSync, epicBlocked, syncEpic } from '../../src/epic/sync.js';
import { acceptContext, makeAcceptRecord, verifyAcceptRecord } from '../../src/epic/accept.js';
import { branchKeys, createKeyPair, createMachineKey, loadMachineKey, writePublicKeyFile } from '../../src/sign/keys.js';
import { verifySigned } from '../../src/sign/sign.js';
import { loadSigner } from '../../src/sign/signer.js';
import { appendEvent, readJournal } from '../../src/store/journal.js';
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
  // The epic side: a land (a commit by hand would be foreign, and nothing syncs on top of that).
  f.land('BKT-51', 'shared.txt');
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
  const accept = () => acceptSync({ store: f.store, env: f.env, trust, epic: 'BKT-50', branch: 'epic/BKT-50', host: f.host, signer });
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
  const merge = f.hostTip('epic/BKT-50');
  const a = accept();
  assert.equal(a.mergeSha, merge);
  // 54's C4: the decision is a signed record on the epic branch too, by itself on top of your merge.
  assert.equal(f.hostTip('epic/BKT-50'), a.recordSha, 'the record commit pushed');
  assert.equal(f.git('rev-parse', `${a.recordSha}^`), merge);
  assert.equal(a.recordPath, '.mirai/records/BKT-50/accept-1.json');
  assert.deepEqual(f.git('diff-tree', '--no-commit-id', '--name-only', '-r', a.recordSha).trim().split('\n'), [a.recordPath]);
  const rec = JSON.parse(f.git('show', `${a.recordSha}:${a.recordPath}`));
  assert.deepEqual([rec.merge_sha, rec.epic_tip, rec.integration_tip, rec.integration_branch, rec.epic], [merge, f.git('rev-parse', `${merge}^1`).trim(), f.git('rev-parse', `${merge}^2`).trim(), 'main', 'BKT-50']);
  const ctx = acceptContext(f.store.repoId);
  assert.equal(verifySigned(rec, f.keys(), { context: ctx, decision: true }).ok, true, 'your key, as a decision');
  assert.equal(verifySigned({ ...rec, integration_tip: rec.epic_tip }, f.keys(), { context: ctx, decision: true }).ok, false, 'tampered');
  // The chain accounts for your merge and the record from the branch alone (another machine, CI).
  const keys = branchKeys(f.store.checkout, f.store.branch, f.store.gitEnv);
  const chain = epicChain({ store: f.store, epic: 'BKT-50', branch: 'epic/BKT-50', keys, ref: a.recordSha, integration: snapshot(f.io).baseSha, events: [] });
  const named = chain.foreign.map((x) => x.sha);
  assert.ok(!named.includes(merge) && !named.includes(a.recordSha), JSON.stringify(chain.foreign));
  const events = readJournal(f.store, { keys: f.keys() }).events;
  const line = events.find((e) => e.type === 'epic_unblocked');
  assert.deepEqual([line.by, line.merge_sha, line.record_sha, line.record_path, Boolean(line.signature)], ['human', a.mergeSha, a.recordSha, a.recordPath, true]);
  assert.equal(epicBlocked(events, 'BKT-50'), null);
  assert.equal(registeredEpics(f.store).get('BKT-50').flow, 'epic');
});

test('53-23 (rehearsal R3 fix): a sync whose fetch moved origin/main brings the local main along (a fast-forward), so the trust root never sees them differ', async () => {
  const { execFileSync } = await import('node:child_process');
  const { tempDir } = await import('../tests/run-fixture.js');
  const f = epicRepo();
  f.make();
  f.git('checkout', '-q', 'epic/BKT-50');
  const side = join(tempDir('side53'), 'w');
  execFileSync('/usr/bin/git', ['clone', '-q', f.bare, side]);
  writeFileSync(join(side, 'data.sql'), 'insert 2;\n');
  execFileSync('/usr/bin/git', ['-C', side, 'add', '-A']);
  execFileSync('/usr/bin/git', ['-C', side, '-c', 'user.email=s@example.com', '-c', 'user.name=side', 'commit', '-qm', 'from another clone']);
  execFileSync('/usr/bin/git', ['-C', side, 'push', '-q', 'origin', 'main']);
  assert.equal(sync(f).outcome, 'synced');
  assert.equal(f.git('rev-parse', 'main'), f.hostTip('main'));
  assert.doesNotThrow(() => snapshot(f.io));
});

test('53-23 (rehearsal R5 fix): a commit pushed by hand on the epic branch → no sync merge on top of it', () => {
  const f = epicRepo();
  f.make();
  f.git('checkout', '-q', 'epic/BKT-50');
  writeFileSync(join(f.root, 'by-hand.txt'), 'x\n');
  f.git('add', '-A');
  f.git('commit', '-qm', 'by hand');
  f.git('push', '-q', f.bare, 'epic/BKT-50');
  const before = f.hostTip('epic/BKT-50');
  onMain(f, 'data.sql', 'insert 3;\n', 'main moved');
  const r = sync(f);
  assert.equal(r.outcome, 'foreign');
  assert.equal(f.hostTip('epic/BKT-50'), before);
  assert.ok(!readJournal(f.store).events.some((e) => e.type === 'epic_synced'));
});

// 58j-S1: the accept is two writes (its record pushed, its line in the journal) after your own push. A
// crash before the first read your merge as someone else's; one between them couldn't be accepted again.
test('58j-S1: your merge not accepted yet names the accept command; an accept that died after its push is finished by the next one', () => {
  const f = epicRepo({ docs: epicDocs() });
  f.make();
  f.land('BKT-51', 'shared.txt');
  f.git('push', '-q', f.bare, 'epic/BKT-50');
  onMain(f, 'shared.txt', 'main side\n', 'main side');
  assert.equal(sync(f).outcome, 'blocked');
  const key = createKeyPair(f.env);
  writePublicKeyFile(f.root, key.keyId, key.publicPem);
  f.git('add', '-A');
  f.git('commit', '-qm', 'your key');
  f.git('push', '-q', f.bare, 'main');
  f.git('checkout', '-q', 'epic/BKT-50');
  f.git('merge', '-q', 'main', '-m', 'merge main', '-X', 'ours');
  f.git('push', '-q', f.bare, 'epic/BKT-50');
  f.git('checkout', '-q', 'main');
  assert.throws(() => f.make(), (err) => err.code === 'epic-blocked' && err.hint === 'mirai epic sync BKT-50 --accept' && /haven't accepted it yet/.test(err.message));
  const accept = () => acceptSync({ store: f.store, env: f.env, trust: snapshot(f.io), epic: 'BKT-50', branch: 'epic/BKT-50', host: f.host, signer: loadSigner(f.env, f.store) });
  const a = accept();
  // As the crash left it: the record on the host, the epic still blocked here.
  appendEvent(f.store, { type: 'epic_blocked', by: 'script', epic: 'BKT-50', reason: 'sync-conflict' });
  assert.deepEqual(accept(), a);
  assert.equal(epicBlocked(readJournal(f.store).events, 'BKT-50'), null);
  assert.equal(f.hostTip('epic/BKT-50'), a.recordSha, 'no second record');
});

// 58j-S1 (seed 32857): the plan reads the same chain as the build, and said "a commit MIRAI can't account for".
test('58j-S1: your merge not accepted yet: a plan says what a build says; one more commit by hand on top is foreign to both', () => {
  const f = epicRepo({ docs: epicDocs() });
  f.make();
  f.land('BKT-51', 'shared.txt');
  f.git('push', '-q', f.bare, 'epic/BKT-50');
  onMain(f, 'shared.txt', 'main side\n', 'main side');
  assert.equal(sync(f).outcome, 'blocked');
  f.git('checkout', '-q', 'epic/BKT-50');
  f.git('merge', '-q', 'main', '-m', 'merge main', '-X', 'ours');
  f.git('push', '-q', f.bare, 'epic/BKT-50');
  f.git('checkout', '-q', 'main');
  const refusal = (fn) => {
    try {
      fn();
    } catch (err) {
      return { code: err.code, message: err.message, hint: err.hint };
    }
    return null;
  };
  const trust = snapshot(f.io);
  const forPlan = () => epicTipFor({ store: f.store, env: f.env, trust, config: trustedConfig(trust), keys: f.keys(), ticket: 'BKT-52', hostOf: () => f.host });
  const build = refusal(() => f.make());
  assert.equal(build?.code, 'epic-blocked');
  assert.deepEqual(refusal(forPlan), build);
  f.git('checkout', '-q', 'epic/BKT-50');
  writeFileSync(join(f.root, 'by-hand.txt'), 'x\n');
  f.git('add', '-A');
  f.git('commit', '-qm', 'by hand');
  f.git('push', '-q', f.bare, 'epic/BKT-50');
  f.git('checkout', '-q', 'main');
  const foreign = refusal(() => f.make());
  assert.equal(foreign?.code, 'epic-branch-not-mirai');
  assert.deepEqual(refusal(forPlan), foreign);
});

test('53-24 (54\'s C4): an accept record signed with the machine key is no decision: it doesn\'t verify', () => {
  const f = epicRepo();
  f.make();
  if (!loadMachineKey(f.env)) {
    const m = createMachineKey(f.env);
    writePublicKeyFile(f.root, m.keyId, m.publicPem, { machine: true });
    f.git('add', '-A');
    f.git('commit', '-qm', 'machine key');
    f.git('push', '-q', f.bare, 'main');
  }
  const keys = branchKeys(f.store.checkout, f.store.branch, f.store.gitEnv);
  const tip = f.git('rev-parse', 'epic/BKT-50').trim();
  const rec = makeAcceptRecord({ epic: 'BKT-50', n: 1, mergeSha: tip, epicTip: tip, integrationTip: tip, integrationBranch: 'main', branch: 'epic/BKT-50', repoId: f.store.repoId, signer: { ...loadMachineKey(f.env), keys } });
  const v = verifyAcceptRecord(Buffer.from(JSON.stringify(rec)), { epic: 'BKT-50', keys, repoId: f.store.repoId });
  assert.equal(v.ok, false);
  assert.match(v.reason, /machine key/);
});
