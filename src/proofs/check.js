import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { verifyBranchRecord, ticketStart } from '../store/branch-record.js';
import { handoverState } from '../store/handover-record.js';
import { blobAt, commitOf, lsTree, mergeBase } from '../store/git.js';
import { codeHash, codePathsHide } from './hash.js';
import { PROOF_NAME, QA_CUTOFF, RECORDS_DIR, readProof, requiredProofs, TRACE_CUTOFF, traceAccepted } from './records.js';

// Checking a ticket's proofs at a commit (unit 25a; D-16): what `mirai gate check` runs, and what
// the pre-push hook (unit 26) and CI (unit 54) will. It needs no store and no private key: the
// commit, the integration branch's commit (its `gate.code_paths` and its public keys come from
// the caller, read from there), and the repo id.
// - The code hash is recomputed here, from merge-base(integration, commit)..commit; a hash written
//   in a file never counts by itself.
// - Every file in `.mirai/records/<ticket>/` must be the branch record, a proof that verifies, or
//   (unit 46) a handover or owner-commits record that verifies where it sits (handover-record.js):
//   anything else there is `bad-record` (Jet's default: a record alone doesn't make an MR high-risk,
//   so nothing else may sit beside them).
// - It passes when a `review` proof and a `gate` proof both carry that hash, and (unit 43, Scope 7)
//   both carry a `trace` result of pass; `n/a` is accepted only from a proof minted before
//   TRACE_CUTOFF. Otherwise `no-trace`, with why.
// - Unit 51 (Decisions 3, 4): a `qa` proof too, bound to the same hash, for a branch whose signed
//   branch record was created on or after QA_CUTOFF (`required`); a branch with no record that
//   verifies needs it as well. `qaCutoff` is for the tests only.
// Returns { outcome: 'pass' | 'no-proof' | 'stale' | 'bad-record' | 'nothing-to-prove' | 'no-trace',
// hash, files, base, matched: { review, gate, qa }, required, missing, bad, others, trace? }.
export function checkProofs({ root, env, ticket, commit, integration, codePaths, keys, repoId, rules = null, docsRoot = null, qaCutoff = QA_CUTOFF, now = () => new Date() }) {
  // A code_paths that leaves a protected path out would let a change there pass unproven.
  const hidden = rules ? codePathsHide(codePaths, rules, docsRoot) : [];
  if (hidden.length) throw Object.assign(new MiraiError(`gate.code_paths leaves protected paths out of the proof hash (${hidden.slice(0, 3).map((h) => h.path).join(', ')})`, EXIT.CONFIG), { code: 'code-paths-hide', hint: 'only .mirai/** and the docs root may be excluded: fix [gate] code_paths on the integration branch' });
  const head = commitOf(root, commit, env);
  if (!head) throw Object.assign(new MiraiError(`${String(commit).slice(0, 64)} isn't a commit here`, EXIT.USAGE), { code: 'no-commit' });
  // Unit 53 (53-12): the base is the ticket's parent when its record names one.
  const start = ticketStart({ root, env, ticket, head, keys, repoId, integration });
  const base = start.base;
  if (!base) throw Object.assign(new MiraiError(`${head.slice(0, 12)} shares no history with the integration branch`, EXIT.BLOCKED), { code: 'no-base' });
  const { hash, files } = codeHash({ root, env, base, head, codePaths });
  const out = { ticket, commit: head, base, hash, files, matched: { review: null, gate: null, qa: null }, required: ['review', 'gate', 'qa'], missing: [], bad: [], others: [] };
  let createdAt = null;
  const folder = `${RECORDS_DIR}/${ticket}${start.round ? `/${start.round}` : ''}`;
  const entries = lsTree(root, head, `${folder}/`, env, { recursive: true }) ?? [];
  // Unit 46: the handover and owner-commits records, checked once, where they sit.
  let handed = null;
  const hand = () => (handed ??= handoverState({ root, env, ticket, head, keys, repoId }));
  for (const e of entries) {
    const rel = e.path.slice(folder.length + 1);
    const bad = (reason) => out.bad.push({ path: e.path, reason });
    // Unit 53: a fix round's folder (fix-<n>/) is its own; the first round's proofs stay as landed.
    if (!start.round && /^fix-[1-9][0-9]{0,3}\//.test(rel)) continue;
    if (e.type !== 'blob' || e.mode !== '100644' || rel.includes('/')) {
      bad('not a plain file in the ticket\'s records folder');
      continue;
    }
    const bytes = blobAt(root, head, e.path, env, { maxBytes: 256 * 1024 });
    if (!bytes) {
      bad('too large or unreadable');
      continue;
    }
    if (rel === 'branch.json') {
      let named = null;
      try {
        named = JSON.parse(bytes.toString('utf8'))?.branch;
      } catch {
        named = null;
      }
      const v = typeof named === 'string' ? verifyBranchRecord(bytes, { branch: named, keys, repoId }) : { ok: false, reason: 'the branch record isn\'t JSON' };
      if (!v.ok || v.record.ticket !== ticket) bad(v.ok ? 'a branch record for another ticket' : v.reason);
      else createdAt = typeof v.record.created_at === 'string' ? v.record.created_at : null;
      continue;
    }
    if (rel === 'handover.json' || rel === 'owner-commits.json') {
      const v = hand()[rel === 'handover.json' ? 'handover' : 'owner'];
      if (!v?.ok) bad(v?.reason ?? 'a record that doesn\'t verify');
      else out.records = { ...(out.records ?? {}), [rel === 'handover.json' ? 'handover' : 'ownerCommits']: { sha: v.sha, keyId: v.keyId, hash: v.hash } };
      continue;
    }
    if (!PROOF_NAME.test(rel)) {
      bad('not a record MIRAI writes');
      continue;
    }
    const r = readProof(bytes, { name: rel, ticket, keys, repoId });
    if (!r.ok) {
      bad(r.reason);
      continue;
    }
    const p = { path: e.path, kind: r.proof.kind, round: r.proof.round, keyId: r.keyId, codeHash: r.proof.code_hash, trace: traceAccepted(r.proof), traceResult: r.proof.trace, headSha: r.proof.head_sha ?? null, baseSha: r.proof.base_sha ?? null, ...(r.proof.kind === 'gate' ? { diffCoverage: r.proof.diff_coverage ?? null } : {}) };
    if (r.proof.code_hash === hash && (r.proof.kind === 'review' || r.proof.kind === 'gate' || r.proof.kind === 'qa')) {
      // The newest round or attempt of each kind for this hash.
      if (!out.matched[r.proof.kind] || out.matched[r.proof.kind].round < p.round) out.matched[r.proof.kind] = p;
    } else out.others.push(p);
  }
  out.required = requiredProofs(createdAt, qaCutoff, now);
  out.missing = out.required.filter((k) => !out.matched[k]);
  const untraced = out.required.map((k) => out.matched[k]).filter((m) => m && !m.trace.ok);
  if (untraced.length) out.trace = { why: `${untraced[0].path}: ${untraced[0].trace.why}`, cutoff: TRACE_CUTOFF };
  else if (out.matched.gate?.trace.old) out.trace = { old: true, cutoff: TRACE_CUTOFF };
  out.outcome = out.bad.length ? 'bad-record'
    : files.length === 0 ? 'nothing-to-prove'
      : out.missing.length === 0 ? (untraced.length ? 'no-trace' : 'pass')
        : out.others.length ? 'stale' : 'no-proof';
  return out;
}

// Unit 51: what every caller says of a check that didn't pass, with its command: a missing `qa` proof
// is QA's to give (`mirai run <ticket>` runs QA on the reviewed code, then mints the proofs); the others
// as before. { detail, hint }.
export function proofsMessage(p, ticket) {
  const code = typeof p.hash === 'string' ? p.hash.slice(7, 19) : '?';
  if (p.outcome === 'bad-record') return { detail: `a record that isn't valid (${p.bad?.[0]?.reason ?? 'see mirai gate check'})`, hint: `look at ${(p.bad ?? []).map((b) => b.path).slice(0, 2).join(', ')}: only MIRAI's signed records belong there` };
  if (p.outcome === 'stale') return { detail: `the proofs are for other code, not ${code}`, hint: `review and record them again: mirai run ${ticket}` };
  if (p.outcome === 'no-trace') return { detail: `a proof's trace isn't a pass (${p.trace?.why ?? 'see mirai gate check'})`, hint: `mint them again: mirai gate record ${ticket}` };
  const missing = p.missing ?? [];
  if (missing.includes('qa')) return { detail: `no ${missing.join(' or ')} proof for code ${code}${missing.length === 1 ? ': QA never passed this code' : ''}`, hint: `QA checks the reviewed code, then the proofs are minted: mirai run ${ticket}` };
  return { detail: `no ${missing.join(' or ')} proof for code ${code}`, hint: `mint them after the review: mirai gate record ${ticket}` };
}

// The proofs a pass matched, named: "review, gate and qa".
export const proofNames = (p) => {
  const k = (p.required ?? ['review', 'gate']).filter((x) => p.matched?.[x]);
  return k.length > 1 ? `${k.slice(0, -1).join(', ')} and ${k.at(-1)}` : k.join('');
};
