import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { ciRepo } from '../helpers/ci.js';
import { createMachineKey, loadMachineKey, writePublicKeyFile, writeRevocation } from '../../src/sign/keys.js';
import { makeReattestRecord, reattestDir, reattestPath, recordText } from '../../src/ci/records.js';
import { PROOF_SCHEMA, proofName, proofText, signProof } from '../../src/proofs/records.js';
import { makeAcceptRecord, acceptPath } from '../../src/epic/accept.js';
import { epicChain, provenWith } from '../../src/epic/chain.js';
import { trustedAt } from '../../src/ci/base.js';

// Unit 54 (54-10, 54-11, 54-50, 54-52, 54-62): the epic MR, checked from the repo alone (no store,
// no journal: `events: []`), each land by its proofs.

// An epic with landed, proven tickets; each land a merge commit (git's own) onto the epic tip.
function epicWith(ids, { signers = {} } = {}) {
  const f = ciRepo();
  f.make();
  const lands = [];
  for (const id of ids) {
    const t = f.ticket(id, { from: 'epic/BKT-50', parent: { branch: 'epic/BKT-50' }, ...(signers[id] ? { proofSigner: signers[id](f) } : {}) });
    f.git('checkout', '-q', 'epic/BKT-50');
    f.git('merge', '-q', '--no-ff', '-m', `Merge pull request: ${id}`, t.branch);
    lands.push({ id, head: t.head, merge: f.sha('HEAD'), hash: t.hash, codeHead: t.codeHead });
    f.git('checkout', '-q', 'main');
  }
  return { f, lands, verify: () => f.verify({ head: f.sha('epic/BKT-50'), headBranch: 'epic/BKT-50' }) };
}

test('54-10: a 3-ticket epic → green, each land named; a commit pushed by hand → red foreign', () => {
  const { f, verify } = epicWith(['BKT-51', 'BKT-52', 'BKT-53']);
  const r = verify();
  assert.equal(r.ok, true, JSON.stringify(r.findings));
  assert.equal(r.kind, 'epic');
  assert.deepEqual(r.tickets.map((t) => t.ticket).sort(), ['BKT-51', 'BKT-52', 'BKT-53']);
  f.git('checkout', '-q', 'epic/BKT-50');
  const hand = f.commit('by hand', { 'hand.txt': 'x\n' });
  f.git('checkout', '-q', 'main');
  const b = verify();
  assert.equal(b.findings[0].rule, 'foreign');
  assert.equal(b.findings[0].commit, hand);
});

test('54-10: a land whose proofs are signed by a key not on the base → red; lands by two machine keys (two laptops) → green', () => {
  const stranger = (f) => {
    const env = { HOME: join(f.home, 'stranger'), PATH: f.env.PATH };
    mkdirSync(join(env.HOME, '.config', 'mirai'), { recursive: true, mode: 0o700 });
    createMachineKey(env);
    return { ...loadMachineKey(env), kind: 'machine' };
  };
  const { verify } = epicWith(['BKT-51', 'BKT-52'], { signers: { 'BKT-52': stranger } });
  assert.equal(verify().ok, false);
  // Laptop B's machine key, committed on main by its key MR, signs the second land.
  const { f, verify: v2 } = epicWith(['BKT-51']);
  const env = { HOME: join(f.home, 'laptop-b'), PATH: f.env.PATH };
  mkdirSync(join(env.HOME, '.config', 'mirai'), { recursive: true, mode: 0o700 });
  const m = createMachineKey(env);
  writePublicKeyFile(f.root, m.keyId, m.publicPem, { machine: true });
  f.commit('laptop B\'s machine key');
  // The epic branch was made before; land B's ticket on it.
  const t = f.ticket('BKT-52', { from: 'epic/BKT-50', parent: { branch: 'epic/BKT-50' }, proofSigner: { ...loadMachineKey(env), kind: 'machine' } });
  f.git('checkout', '-q', 'epic/BKT-50');
  f.git('merge', '-q', '--no-ff', '-m', 'Merge BKT-52', t.branch);
  f.git('checkout', '-q', 'main');
  const r = v2();
  assert.equal(r.ok, true, JSON.stringify(r.findings));
});

test('54-52: a clean web "Update branch" on the epic MR (committer web-flow) → green; a hand-edited one → foreign with the recovery', () => {
  const { f, verify } = epicWith(['BKT-51']);
  f.commit('main moves', { 'main.txt': 'm\n' });
  f.git('checkout', '-q', 'epic/BKT-50');
  f.git('-c', 'user.name=GitHub', '-c', 'user.email=noreply@github.com', 'merge', '-q', '--no-ff', '-m', 'Merge branch main into epic/BKT-50', 'main');
  f.git('checkout', '-q', 'main');
  const r = verify();
  assert.equal(r.ok, true, JSON.stringify(r.findings));
  f.git('checkout', '-q', 'epic/BKT-50');
  f.git('reset', '-q', '--hard', 'HEAD~1');
  f.git('merge', '-q', '--no-ff', '--no-commit', 'main');
  writeFileSync(join(f.root, 'main.txt'), 'edited by hand\n');
  f.git('add', '-A');
  f.git('commit', '-qm', 'Merge branch main (resolved on the web)');
  const merge = f.sha('HEAD');
  f.git('checkout', '-q', 'main');
  const b = verify();
  const fo = b.findings.find((x) => x.rule === 'foreign');
  assert.ok(fo, JSON.stringify(b.findings));
  assert.match(fo.hint, new RegExp(`git push --force-with-lease=epic/BKT-50:${merge} origin ${merge}\\^1:refs/heads/epic/BKT-50, then mirai epic sync BKT-50`));
});

test('54-50, Q-5 A: a land machine-signed by a key then revoked lost → red lost-key naming that land only; retired → green; a re-attest record makes it green, one signed by a machine key does not', () => {
  for (const reason of ['retired', 'lost']) {
    const holder = {};
    const b = (f) => {
      const env = { HOME: join(f.home, 'laptop-b'), PATH: f.env.PATH };
      mkdirSync(join(env.HOME, '.config', 'mirai'), { recursive: true, mode: 0o700 });
      const m = createMachineKey(env);
      writePublicKeyFile(f.root, m.keyId, m.publicPem, { machine: true });
      f.commit('laptop B\'s machine key');
      holder.env = env;
      holder.keyId = m.keyId;
      return { ...loadMachineKey(env), kind: 'machine' };
    };
    const { f, lands, verify } = epicWith(['BKT-51', 'BKT-52'], { signers: { 'BKT-52': b } });
    writeRevocation(f.root, holder.keyId, { reason, now: () => new Date(Date.now() + 60_000) });
    f.commit('revoke laptop B');
    const r = verify();
    if (reason === 'retired') {
      assert.equal(r.ok, true, JSON.stringify(r.findings));
      continue;
    }
    assert.equal(r.findings.length, 1, JSON.stringify(r.findings));
    assert.equal(r.findings[0].rule, 'lost-key');
    assert.equal(r.findings[0].commit, lands[1].merge);
    assert.match(r.findings[0].hint, /mirai epic reattest BKT-50/);
    // Re-attest: a fresh gate proof (machine key A) and your signed record, on the epic tip.
    const reattest = (signer) => {
      f.git('checkout', '-q', 'epic/BKT-50');
      const l = lands[1];
      const proof = signProof({ schema: PROOF_SCHEMA, ticket: 'BKT-52', kind: 'gate', round: 1, code_hash: l.hash, base_sha: lands[0].merge, head_sha: l.codeHead, trust_root_hash: 'b'.repeat(64), framework_version: '0.0.0', trace: { result: 'pass' }, outcome: 'pass', minted_at: new Date().toISOString() }, f.machine(), { repoId: f.store.repoId });
      const ppath = `${reattestDir('BKT-50', 1)}/BKT-52/${proofName({ kind: 'gate', round: 1, codeHash: l.hash })}`;
      const rec = makeReattestRecord({ epic: 'BKT-50', n: 1, lands: [{ merge_sha: l.merge, ticket: 'BKT-52', head: l.head, code_hash: l.hash, proof: ppath }], repoId: f.store.repoId, signer });
      const sha = f.commit('BKT-50: re-attest', { [ppath]: proofText(proof), [reattestPath('BKT-50', 1)]: recordText(rec) });
      f.git('checkout', '-q', 'main');
      return sha;
    };
    const machineSigned = reattest(f.machine());
    assert.equal(verify().ok, false, 'a re-attest by the machine key isn\'t your decision');
    f.git('update-ref', 'refs/heads/epic/BKT-50', `${machineSigned}^`);
    reattest(f.you());
    const g = verify();
    assert.equal(g.ok, true, JSON.stringify(g.findings));
  }
});

test('54-11: an accepted sync merge with its committed record passes with no store and no journal; signed by a machine key → foreign; no record → foreign', () => {
  const { f } = epicWith(['BKT-51']);
  f.commit('main moves', { 'conflict.txt': 'main\n' });
  f.git('checkout', '-q', 'epic/BKT-50');
  f.commit('epic side', { 'conflict.txt': 'epic\n' });
  void 0;
  f.git('reset', '-q', '--hard', 'HEAD~1');
  const tip = f.sha('HEAD');
  f.git('merge', '-q', '--no-ff', '--no-commit', 'main');
  writeFileSync(join(f.root, 'conflict.txt'), 'resolved\n');
  f.git('add', '-A');
  f.git('commit', '-qm', 'Merge main, resolved');
  const merge = f.sha('HEAD');
  const chain = () => {
    const T = trustedAt({ root: f.store.checkout, env: f.store.gitEnv, base: f.sha('main') });
    const proven = provenWith({ root: f.store.checkout, env: f.store.gitEnv, repoId: f.store.repoId, base: f.sha('main'), config: T.config, keys: T.keys, rules: T.rules.rules });
    return epicChain({ root: f.store.checkout, env: f.store.gitEnv, repoId: f.store.repoId, epic: 'BKT-50', branch: 'epic/BKT-50', keys: T.keys, ref: f.sha('epic/BKT-50'), integration: f.sha('main'), events: [], proven });
  };
  assert.equal(chain().ok, false, 'no record: foreign');
  const record = (signer) => makeAcceptRecord({ epic: 'BKT-50', n: 1, mergeSha: merge, epicTip: tip, integrationTip: f.sha('main'), integrationBranch: 'main', branch: 'epic/BKT-50', repoId: f.store.repoId, signer });
  f.commit('accept', { [acceptPath('BKT-50', 1)]: `${JSON.stringify(record(f.machine()), null, 2)}\n` });
  assert.equal(chain().ok, false, 'a machine-signed accept record is no decision');
  f.git('reset', '-q', '--hard', merge);
  f.commit('accept', { [acceptPath('BKT-50', 1)]: `${JSON.stringify(record(f.you()), null, 2)}\n` });
  f.git('checkout', '-q', 'main');
  const c = chain();
  assert.equal(c.ok, true, JSON.stringify(c.foreign));
});
