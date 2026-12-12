import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { identity } from '../agent/commit.js';
import { testsAfter } from '../agent/build.js';
import { trustedAt } from '../ci/base.js';
import { makeReattestRecord, reattestDir, reattestPath, recordText } from '../ci/records.js';
import { verifyMr } from '../ci/verify.js';
import { RUNNING_VERSION } from '../install/lock.js';
import { checkProofs } from '../proofs/check.js';
import { PROOF_SCHEMA, proofName, proofText, signProof } from '../proofs/records.js';
import { codeCommitOf } from '../run/land.js';
import { branchKeys, strictKeys } from '../sign/keys.js';
import { loadRecordSigner } from '../sign/signer.js';
import { blobAt, commitOf, deleteBranchRef, fetchBranch, filesCommit, lsTree, moveBranchRef, pushBranch, switchBranch, symbolicBranch, workTreeChanges } from '../store/git.js';
import { openStore } from '../store/home.js';
import { runTest } from '../tests/run.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';
import { epicHost } from './branch.js';
import { registeredEpics } from './flow.js';

// Unit 54 (54-50; Q-5 A, Jet): `mirai epic reattest <EPIC>`. An open epic whose lands' proofs a
// key revoked as `lost` signed can't be re-proven without rewriting the epic branch, so: for each
// such land (the ones verifyMr names `lost-key`), the project's checks run once at the land's head
// (testsAfter, judged as a gate is); a pass mints a fresh gate proof (this laptop's machine key, not
// lost) for that land's code; your signed re-attest record names each land, its code hash and the
// fresh proof (a decision: your key, never the machine key). Both are committed on the epic tip
// (records only) and pushed with a lease. A failing land stops it: nothing is committed.

const fail = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, ...(hint ? { hint } : {}) });

// { outcome: 'nothing' | 'reattested', lands: [{ ticket, merge_sha }], sha?, lines }.
// `checks`: testsAfter (a stand-in in tests).
export async function reattestEpic({ cwd, env, epic, signer, run = runTest, hostOf, now = () => new Date(), onCheck = null, checks = testsAfter }) {
  const store = openStore({ cwd, env });
  const root = store.checkout;
  const genv = store.gitEnv;
  const trust = snapshot({ cwd, env });
  const config = trustedConfig(trust);
  const keys = branchKeys(root, store.branch, genv);
  const reg = registeredEpics(store).get(epic);
  if (!reg) throw fail(`${epic} isn't an epic-flow epic here`, 'not-epic');
  const branch = reg.branch;
  const machine = loadRecordSigner(env, store);
  if (machine.kind !== 'machine') throw fail('a re-attest needs this laptop\'s machine key', 'needs-machine-key', 'mirai key new --machine, then publish it: mirai key publish');
  if (strictKeys(keys).get(machine.keyId)?.revokedAt !== null && keys.get(machine.keyId)?.revokedReason === 'lost') throw fail('this laptop\'s machine key is revoked as lost', 'lost-key');
  if (workTreeChanges(root, genv).length) throw fail('a re-attest needs a clean work tree', 'dirty-tree', 'commit or stash your changes, then run it again');
  const host = epicHost({ store, env, config, ...(hostOf ? { hostOf } : {}) });
  if (!host) throw fail('the host can\'t be reached from here', 'host');
  fetchBranch(root, host.pushUrl, branch, genv, { helper: host.helper ?? null, ca: host.ca ?? null });
  const tip = commitOf(root, `refs/remotes/origin/${branch}`, genv);
  if (!tip) throw fail(`the host has no ${branch}`, 'epic-branch');
  // The lands verifyMr names as signed by a lost key.
  const trusted = trustedAt({ root, env: genv, base: trust.baseSha });
  const v = verifyMr({ root, env: genv, repoId: store.repoId, base: trust.baseSha, target: { branch: trust.branch, sha: trust.baseSha }, head: { sha: tip, branch }, trusted });
  const lost = v.findings.filter((f) => f.rule === 'lost-key' && f.commit && f.ticket);
  if (!lost.length) return { outcome: 'nothing', lands: [], lines: [`${epic}: no land is signed by a lost key; nothing to re-attest`] };
  const n = 1 + Math.max(0, ...(lsTree(root, tip, `.mirai/records/${epic}/`, genv) ?? []).map((e) => /\/reattest-([1-9][0-9]*)\.json$/.exec(e.path)?.[1]).filter(Boolean).map(Number));
  const files = [];
  const lands = [];
  const lines = [];
  const here = symbolicBranch(root, 'HEAD', genv);
  const work = `mirai/reattest-${epic}`;
  try {
    for (const f of lost) {
      const landHead = commitOf(root, `${f.commit}^2`, genv);
      const parent = commitOf(root, `${f.commit}^1`, genv);
      const p = checkProofs({ root, env: genv, ticket: f.ticket, commit: landHead, integration: trust.baseSha, codePaths: config.gate?.code_paths, keys, repoId: store.repoId, rules: trusted.rules.rules, docsRoot: config.docs?.root });
      if (p.outcome !== 'pass') throw fail(`${f.ticket}'s land ${f.commit.slice(0, 12)}: its proofs don't pass even with the plain keys (${p.outcome})`, 'reattest-proofs', 'look at the land: mirai review-mr ' + epic);
      const gateOld = JSON.parse(blobAt(root, landHead, p.matched.gate.path, genv, { maxBytes: 256 * 1024 }).toString('utf8'));
      switchBranch(root, work, landHead, genv);
      const tests = await checks({ cwd, env, store, trust, config, keys, base: trust.baseSha, run, onCheck });
      lines.push(`${f.ticket} (land ${f.commit.slice(0, 7)}): the checks at ${landHead.slice(0, 7)}: ${tests.verdict}`);
      if (tests.verdict !== 'pass') throw fail(`${f.ticket}'s checks at its land's head ${landHead.slice(0, 7)} are ${tests.verdict}: nothing was re-attested`, 'reattest-failed', `the land can't be re-attested; send it back: mirai send-back ${f.ticket}`);
      const code = codeCommitOf(root, landHead, genv);
      const proof = signProof({ schema: PROOF_SCHEMA, ticket: f.ticket, kind: 'gate', round: 1, code_hash: p.hash, base_sha: parent, head_sha: code, trust_root_hash: trust.manifestSha256, framework_version: RUNNING_VERSION, trace: gateOld.trace, outcome: 'pass', minted_at: now().toISOString() }, machine, { repoId: store.repoId });
      const path = `${reattestDir(epic, n)}/${f.ticket}/${proofName({ kind: 'gate', round: 1, codeHash: p.hash })}`;
      files.push({ path, bytes: Buffer.from(proofText(proof)) });
      lands.push({ merge_sha: f.commit, ticket: f.ticket, head: landHead, code_hash: p.hash, proof: path });
    }
  } finally {
    if (here && here !== work) switchBranch(root, here, null, genv);
    const w = commitOf(root, `refs/heads/${work}`, genv);
    if (w) deleteBranchRef(root, work, w, genv);
  }
  const you = await signer();
  const record = makeReattestRecord({ epic, n, lands, repoId: store.repoId, signer: you, now: now() });
  files.push({ path: reattestPath(epic, n), bytes: Buffer.from(recordText(record)) });
  const who = identity(env, config);
  const c = filesCommit(root, genv, { parent: tip, files, message: `${epic}: re-attest ${lands.map((l) => l.ticket).join(', ')} (a key revoked as lost)\n`, author: who.author, committer: who.committer });
  const p = pushBranch(root, host.pushUrl, branch, c.sha, genv, { helper: host.helper ?? null, lease: tip, ca: host.ca ?? null });
  if (!p.ok) throw fail(`the push of ${branch} was refused: ${p.why}`, 'push-refused', 'the epic branch moved: run it again');
  const local = commitOf(root, `refs/heads/${branch}`, genv);
  try {
    if (local && local !== c.sha) moveBranchRef(root, branch, c.sha, local, genv);
  } catch {
    // the local branch follows at the next fetch
  }
  lines.push(`re-attested ${lands.length} land(s) of ${epic} in ${reattestPath(epic, n)} (your signed decision) and pushed ${branch} at ${c.sha.slice(0, 7)}`);
  return { outcome: 'reattested', lands: lands.map(({ ticket, merge_sha }) => ({ ticket, merge_sha })), sha: c.sha, lines };
}
