// Unit 54's rehearsal: shared pieces. A probe home `~/.mirai-probes-u54-*` holds the probe's MIRAI
// home, its keys and a clone of the sample app. MIRAI's functions run with the probe's env (its HOME,
// so its store and keys); the harness's own git pushes and `gh`/`glab` calls use your normal git and
// gh login (gh's config only: MIRAI's store and ~/.config/mirai of yours are never read). GitLab
// only with GLAB_CONFIG_DIR=~/.config/glab-personal. No agent runs: tickets are stand-in builds with
// MIRAI's real records, proofs and signatures (as test/helpers/ci.js makes them).
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
export const REAL = process.env.HOME;
const m = (p) => import(`${WT}/${p}`);
export const { codeHash } = await m('src/proofs/hash.js');
export const { PROOF_SCHEMA, proofPath, proofText, signProof } = await m('src/proofs/records.js');
export const { branchRecordText, recordPath, signBranchRecord } = await m('src/store/branch-record.js');
export const { trustedAt } = await m('src/ci/base.js');
export const { verifyMr } = await m('src/ci/verify.js');
export const { openStore } = await m('src/store/home.js');

export function probe(work) {
  const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
  const root = join(work, 'repo');
  // The harness's git: your git config and credentials, in the probe's clone.
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim();
  const sha = (ref) => git('rev-parse', ref);
  const write = (files) => {
    for (const [p, body] of Object.entries(files)) {
      mkdirSync(dirname(join(root, p)), { recursive: true });
      writeFileSync(join(root, p), body);
    }
  };
  const commit = (message, files = {}, { author = null } = {}) => {
    write(files);
    git('add', '-A');
    git(...(author ? ['-c', `user.name=${author.name}`, '-c', `user.email=${author.email}`] : ['-c', 'user.name=MIRAI Probe', '-c', 'user.email=probe@example.invalid']), 'commit', '-qm', message);
    return sha('HEAD');
  };
  const log = (line) => {
    const text = `${new Date().toISOString()} ${line}`;
    console.log(line);
    try {
      writeFileSync(join(work, 'log', 'rehearsal.log'), `${text}\n`, { flag: 'a' });
    } catch {
      // the log folder is made by prep
    }
  };
  return { work, env, root, git, sha, write, commit, log };
}

// The integration branch's trusted view, the store and its signers, in the probe.
export async function signers(p) {
  const { loadSigningKey } = await m('src/sign/keys.js');
  const { loadRecordSigner } = await m('src/sign/signer.js');
  const store = openStore({ cwd: p.root, env: p.env });
  return { store, you: () => loadSigningKey(p.env), machine: () => loadRecordSigner(p.env, store) };
}

// Proofs for `ticket` at HEAD (code from `base`), committed by themselves (MIRAI's committer as the
// real flow commits records). `integration`: the integration commit whose config is trusted.
export function prove(p, s, ticket, { base, integration, signer = s.machine(), mutate = null }) {
  const codeHead = p.sha('HEAD');
  const t = trustedAt({ root: p.root, env: s.store.gitEnv, base: integration });
  const code = codeHash({ root: p.root, env: s.store.gitEnv, base, head: codeHead, codePaths: t.config.gate?.code_paths });
  const files = {};
  for (const kind of ['review', 'gate', 'qa']) {
    let proof = signProof({ schema: PROOF_SCHEMA, ticket, kind, round: 1, code_hash: code.hash, base_sha: base, head_sha: codeHead, trust_root_hash: 'a'.repeat(64), framework_version: '0.0.0', trace: { result: 'pass', scope: 'ticket', links: 1 }, outcome: 'pass', minted_at: new Date().toISOString() }, signer, { repoId: s.store.repoId });
    if (mutate && kind === 'gate') proof = mutate(proof);
    files[proofPath(ticket, { kind, round: 1, codeHash: code.hash })] = proofText(proof);
  }
  const head = p.commit(`${ticket}: proofs\n\nMirai-Ticket: ${ticket}`, files, { author: { name: 'MIRAI', email: committerOf(t) } });
  return { head, codeHead, hash: code.hash };
}

export const committerOf = (t) => t.config.git?.committer_email ?? 'mirai@localhost';

// A stand-in ticket branch from `from`: record, one code commit, proofs. { branch, head, base }.
export function ticket(p, s, id, { from, integration, branch, files = null, parent = null, proofSigner = null, recordSigner = null, mutate = null, proofs = true }) {
  const t = trustedAt({ root: p.root, env: s.store.gitEnv, base: integration });
  const mirai = { name: 'MIRAI', email: committerOf(t) };
  p.git('checkout', '-q', '-B', branch, from);
  const fromSha = p.sha('HEAD');
  const rec = signBranchRecord({ ticket: id, branch, baseSha: integration, signer: recordSigner ?? s.machine(), repoId: s.store.repoId, parent: parent ? { kind: 'epic', branch: parent, sha: fromSha } : null });
  p.commit(`${id}: branch record\n\nMirai-Ticket: ${id}`, { [recordPath(id)]: branchRecordText(rec) }, { author: mirai });
  p.commit(`${id}: change\n\nMirai-Ticket: ${id}`, files ?? { [`probe/${id}.txt`]: `${id}\n` }, { author: mirai });
  const base = parent ? fromSha : integration;
  const out = proofs ? prove(p, s, id, { base, integration, ...(proofSigner ? { signer: proofSigner } : {}), mutate }) : { head: p.sha('HEAD'), codeHead: p.sha('HEAD') };
  return { branch, base, ...out };
}

// gh with your login (its config only), against github.com.
export function gh(args, { input = null } = {}) {
  const r = spawnSync('gh', args, { encoding: 'utf8', input: input ?? undefined, env: { PATH: process.env.PATH, HOME: REAL, GH_HOST: 'github.com', GH_PROMPT_DISABLED: '1', NO_COLOR: '1' } });
  if (r.status !== 0) throw new Error(`gh ${args.slice(0, 4).join(' ')}: ${r.stderr.slice(0, 300)}`);
  return r.stdout;
}
export const ghJson = (args, o) => JSON.parse(gh(args, o) || 'null');

// glab with the personal config only (never glab's default config: that's the work GitLab).
export function glab(args) {
  const dir = join(REAL, '.config', 'glab-personal');
  const r = spawnSync('glab', args, { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: REAL, GLAB_CONFIG_DIR: dir, NO_COLOR: '1', GLAB_NO_PROMPT: '1' } });
  if (r.status !== 0) throw new Error(`glab ${args.slice(0, 4).join(' ')}: ${(r.stderr || r.stdout).slice(0, 300)}`);
  return r.stdout;
}
