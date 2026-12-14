import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { reattestEpic } from '../../src/epic/reattest.js';
import { epicChain } from '../../src/epic/chain.js';
import { createMachineKey, loadMachineKey, writePublicKeyFile, writeRevocation } from '../../src/sign/keys.js';
import { ciRepo } from '../helpers/ci.js';

// Unit 54 (54-50; Q-5 A): `mirai epic reattest <EPIC>` on an open epic whose second land laptop B's
// machine key (since revoked as lost) proved: the checks at that land's head, a fresh gate proof by
// this laptop's machine key, your signed record, committed on the epic tip and pushed with a lease;
// the epic MR is green again and the store's chain accounts for the commit. A failing check: nothing.

function lostEpic() {
  const f = ciRepo();
  f.make();
  const env = { HOME: join(f.home, 'laptop-b'), PATH: f.env.PATH };
  mkdirSync(join(env.HOME, '.config', 'mirai'), { recursive: true, mode: 0o700 });
  const m = createMachineKey(env);
  writePublicKeyFile(f.root, m.keyId, m.publicPem, { machine: true });
  f.commit('laptop B\'s machine key');
  const lands = [];
  for (const [id, signer] of [['BKT-51', null], ['BKT-52', { ...loadMachineKey(env), kind: 'machine' }]]) {
    const t = f.ticket(id, { from: 'epic/BKT-50', parent: { branch: 'epic/BKT-50' }, ...(signer ? { proofSigner: signer } : {}) });
    f.git('checkout', '-q', 'epic/BKT-50');
    f.git('merge', '-q', '--no-ff', '-m', `Merge pull request: ${id}`, t.branch);
    lands.push({ id, merge: f.sha('HEAD') });
    f.git('checkout', '-q', 'main');
  }
  writeRevocation(f.root, m.keyId, { reason: 'lost', now: () => new Date(Date.now() + 60_000) });
  f.commit('revoke laptop B (lost)');
  f.git('push', '-q', f.bare, 'main', 'epic/BKT-50');
  const host = { pushUrl: f.bare, helper: null, ca: null };
  const run = (o = {}) => reattestEpic({ cwd: f.root, env: f.env, epic: 'BKT-50', hostOf: () => host, signer: async () => f.you(), checks: async () => ({ verdict: 'pass', runs: [] }), ...o });
  return { f, lands, run, verify: () => f.verify({ head: f.hostTip('epic/BKT-50'), headBranch: 'epic/BKT-50' }) };
}

test('54-50 (Q-5 A): the lost-key land re-attested: one commit of records on the epic tip, pushed; the epic MR green; the chain accounts for it', async () => {
  const e = lostEpic();
  const before = e.verify();
  assert.deepEqual(before.findings.map((x) => [x.rule, x.ticket]), [['lost-key', 'BKT-52']]);
  const tip = e.f.hostTip('epic/BKT-50');
  const r = await e.run();
  assert.equal(r.outcome, 'reattested', r.lines.join('\n'));
  assert.deepEqual(r.lands, [{ ticket: 'BKT-52', merge_sha: e.lands[1].merge }]);
  assert.equal(e.f.hostTip('epic/BKT-50'), r.sha);
  assert.equal(e.f.git('rev-parse', `${r.sha}^`), tip);
  const names = e.f.git('show', '--name-only', '--format=', r.sha).split('\n').sort();
  assert.equal(names.length, 2);
  assert.match(names[0], /^\.mirai\/records\/BKT-50\/reattest-1(\.json|\/BKT-52\/gate-r1-[0-9a-f]{12}\.json)$/);
  const after = e.verify();
  assert.equal(after.ok, true, JSON.stringify(after.findings));
  const chain = epicChain({ store: e.f.store, epic: 'BKT-50', branch: 'epic/BKT-50', keys: e.f.trustedKeys(), ref: r.sha, integration: e.f.sha('main') , events: [] });
  assert.ok(!chain.foreign.some((x) => x.sha === r.sha), JSON.stringify(chain.foreign));
  // Again: nothing to do.
  assert.equal((await e.run()).outcome, 'nothing');
});

test('54-50: a failing check at the land\'s head → refused, nothing committed or pushed', async () => {
  const e = lostEpic();
  const tip = e.f.hostTip('epic/BKT-50');
  await assert.rejects(e.run({ checks: async () => ({ verdict: 'fail', runs: [] }) }), (err) => err.code === 'reattest-failed');
  assert.equal(e.f.hostTip('epic/BKT-50'), tip);
});
