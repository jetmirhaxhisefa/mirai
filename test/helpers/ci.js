import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { codeHash } from '../../src/proofs/hash.js';
import { PROOF_SCHEMA, proofPath, proofText, signProof } from '../../src/proofs/records.js';
import { createKeyPair, loadSigningKey, writePublicKeyFile } from '../../src/sign/keys.js';
import { loadRecordSigner } from '../../src/sign/signer.js';
import { branchRecordText, recordPath, signBranchRecord } from '../../src/store/branch-record.js';
import { verifyMr } from '../../src/ci/verify.js';
import { trustedAt } from '../../src/ci/base.js';
import { epicRepo } from './epic.js';

// Unit 54: a repo with MIRAI installed, your key and the machine key committed on main, and helpers
// that make MIRAI's branches the way MIRAI makes them: the signed branch record first, the code with
// the trailer, then the review, gate and QA proofs (machine-signed, real signatures) in a
// records-only commit. No agent runs: the proofs are minted for the code as committed.
export function ciRepo() {
  const f = epicRepo();
  const human = createKeyPair(f.env, { label: 'jet' });
  writePublicKeyFile(f.root, human.keyId, human.publicPem);
  f.git('add', '-A');
  f.git('commit', '-qm', 'your key');
  const you = () => loadSigningKey(f.env);
  const machine = () => loadRecordSigner(f.env, f.store);
  const sha = (ref) => f.git('rev-parse', ref);
  const write = (files) => {
    for (const [p, body] of Object.entries(files)) {
      mkdirSync(dirname(join(f.root, p)), { recursive: true });
      writeFileSync(join(f.root, p), body);
    }
  };
  const commit = (message, files = {}) => {
    write(files);
    f.git('add', '-A');
    f.git('commit', '-qm', message);
    return sha('HEAD');
  };
  // Proofs for `ticket` at the current HEAD (its code from `base`), committed by themselves.
  const prove = (ticket, { base, signer = machine(), kinds = ['review', 'gate', 'qa'], extra = {}, round = 1 } = {}) => {
    const codeHead = sha('HEAD');
    const code = codeHash({ root: f.store.checkout, env: f.store.gitEnv, base, head: codeHead, codePaths: trustedAt({ root: f.store.checkout, env: f.store.gitEnv, base: sha('main') }).config.gate?.code_paths });
    const files = {};
    for (const kind of kinds) {
      const proof = signProof({ schema: PROOF_SCHEMA, ticket, kind, round, code_hash: code.hash, base_sha: base, head_sha: codeHead, trust_root_hash: 'a'.repeat(64), framework_version: '0.0.0', trace: { result: 'pass', scope: 'ticket', links: 1 }, outcome: 'pass', minted_at: new Date().toISOString(), ...(kind === 'gate' ? extra : {}) }, signer, { repoId: f.store.repoId });
      files[proofPath(ticket, { kind, round, codeHash: code.hash })] = proofText(proof);
    }
    return { head: commit(`${ticket}: proofs\n\nMirai-Ticket: ${ticket}`, files), codeHead, hash: code.hash };
  };
  // A ticket branch from `from` (main, or an epic tip with `parent`), its record, one code commit,
  // its proofs. Returns { branch, head, codeHead, base, hash }.
  const ticket = (id, { files = { [`${id}.txt`]: `${id}\n` }, from = 'main', parent = null, branch = `feature/${id}-x`, proofs = true, signer = null, proofSigner = null } = {}) => {
    f.git('checkout', '-q', from);
    const fromSha = sha('HEAD');
    f.git('checkout', '-qb', branch);
    const rec = signBranchRecord({ ticket: id, branch, baseSha: sha('main'), signer: signer ?? machine(), repoId: f.store.repoId, parent: parent ? { kind: 'epic', branch: parent.branch, sha: fromSha } : null });
    commit(`${id}: branch record\n\nMirai-Ticket: ${id}`, { [recordPath(id)]: branchRecordText(rec) });
    commit(`${id}: change\n\nMirai-Ticket: ${id}`, files);
    const base = parent ? fromSha : sha('main');
    const out = proofs ? prove(id, { base, ...(proofSigner ? { signer: proofSigner } : {}) }) : { head: sha('HEAD'), codeHead: sha('HEAD') };
    f.git('checkout', '-q', 'main');
    return { branch, base, ...out };
  };
  // A person's branch with plain commits.
  const plain = (branch, files, { from = 'main', message = 'a change' } = {}) => {
    f.git('checkout', '-q', from);
    f.git('checkout', '-qb', branch);
    const head = commit(message, files);
    f.git('checkout', '-q', 'main');
    return head;
  };
  const verify = ({ head, target = 'main', targetSha = null, headBranch = null, trusted = null, launcherAt = null } = {}) => verifyMr({ root: f.store.checkout, env: f.store.gitEnv, repoId: f.store.repoId, base: sha('main'), target: { branch: target, sha: targetSha ?? sha(target) }, head: { sha: head, branch: headBranch }, trusted, launcherAt });
  const trustedKeys = () => trustedAt({ root: f.store.checkout, env: f.store.gitEnv, base: sha('main') }).keys;
  return { ...f, human, you, machine, sha, write, commit, prove, ticket, plain, verify, trustedKeys };
}
