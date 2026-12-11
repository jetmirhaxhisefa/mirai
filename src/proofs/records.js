import { parseJsonStrict } from '../findings/schema.js';
import { signObject, verifySigned } from '../sign/sign.js';
import { TICKET_ID } from '../status/ticket-file.js';

// Proof records (unit 25a; D-16, AR-22, Q9): one immutable file per record, committed on the
// ticket's branch, `.mirai/records/<ticket>/<kind>-r<n>-<hash12>.json`: the kind, the round (review)
// or attempt (gate), and the first 12 hex of the code hash it is bound to (the full hash inside).
// Canonical JSON signed with your key (Ed25519, a key id; unit 06), context `mirai/proof/1:<repo-id>`
// with the kind inside the signed body, so a proof can't pass as another kind or another repo's.
// A proof says "this passed for exactly this code", never what was found (Q9: no findings).

export const PROOF_SCHEMA = 'mirai-proof/1';
export const PROOF_KINDS = Object.freeze(['review', 'gate', 'qa']);
export const proofContext = (repoId) => `mirai/proof/1:${repoId}`;
export const RECORDS_DIR = '.mirai/records';
const HASH = /^sha256:[0-9a-f]{64}$/;
const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
export const PROOF_NAME = /^(review|gate|qa)-r([1-9][0-9]{0,3})-([0-9a-f]{12})\.json$/;
export const MAX_PROOF_BYTES = 256 * 1024;
// Unit 43 (Scope 7): a proof carries `mirai trace`'s result. One minted before trace was built says
// `trace: "n/a"`; it's still accepted when it was minted before this cut-off, and never after.
// Jet's answer 2 ("A", 2026-11-25): the day unit 43 merges, set in its approval commit; this line
// is the only place it's written (the check, its messages and the tests all read it).
export const TRACE_CUTOFF = '2026-11-26T00:00:00.000Z'; // the end of 2026-11-25 (UTC), the day 43 merged

// Unit 51 (Decision 4; Jet's Q-4 "A"): the QA proof's cut-off. A branch whose signed branch record
// (created_at) is on or after it needs a `qa` proof beside `review` and `gate`; one created before
// needs `review` and `gate` only (its tickets never had a QA step to mint one). Set in unit 51's
// approval commit, as TRACE_CUTOFF was; this line is the only place it's written. Until then it lies
// far ahead, so no branch needs the QA proof yet (what checks it is built and tested with a cut-off
// given explicitly).
export const QA_CUTOFF = '2026-12-02T00:00:00.000Z'; // the end of 2026-12-01 (UTC), the day 51 was approved and merged
// The proof kinds a branch created at `createdAt` needs. A branch whose creation time can't be read
// (no branch record that verifies) counts as created now: once the cut-off is in force it needs
// them all (fail closed), and before, as every other branch, review and gate.
export function requiredProofs(createdAt, cutoff = QA_CUTOFF, now = () => new Date()) {
  const at = typeof createdAt === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(createdAt) ? createdAt : now().toISOString();
  return at < cutoff ? ['review', 'gate'] : ['review', 'gate', 'qa'];
}

// Whether a proof's trace lets it count: { ok } or { ok: false, why }.
export function traceAccepted(p) {
  if (p?.trace === 'n/a') {
    return typeof p.minted_at === 'string' && p.minted_at < TRACE_CUTOFF
      ? { ok: true, old: true }
      : { ok: false, why: `its trace is "n/a", which only a proof minted before ${TRACE_CUTOFF.slice(0, 10)} (when mirai trace was built) may carry` };
  }
  if (p?.trace && typeof p.trace === 'object' && p.trace.result === 'pass') return { ok: true };
  return { ok: false, why: `its trace result is ${p?.trace && typeof p.trace === 'object' ? String(p.trace.result ?? 'missing').slice(0, 20) : 'missing'}, not pass` };
}

export const proofName = ({ kind, round, codeHash }) => `${kind}-r${round}-${codeHash.slice('sha256:'.length, 'sha256:'.length + 12)}.json`;
// Unit 53 (53-27): a fix round's proofs sit in its own folder, `<ticket>/fix-<n>/`.
export const proofPath = (ticket, proof, fixRound = null) => `${RECORDS_DIR}/${ticket}/${fixRound ? `${fixRound}/` : ''}${proofName(proof)}`;
export const proofText = (proof) => `${JSON.stringify(proof, null, 2)}\n`;

// A proof's fields, checked before signing and after reading: a problem (string) or null.
export function proofProblem(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'not an object';
  if (p.schema !== PROOF_SCHEMA) return 'not a proof record';
  if (!PROOF_KINDS.includes(p.kind)) return `an unknown kind (${String(p.kind).slice(0, 20)})`;
  if (typeof p.ticket !== 'string' || !TICKET_ID.test(p.ticket)) return 'no ticket';
  if (!Number.isSafeInteger(p.round) || p.round < 1 || p.round > 9999) return 'no round';
  if (typeof p.code_hash !== 'string' || !HASH.test(p.code_hash)) return 'no code hash';
  for (const f of ['base_sha', 'head_sha']) if (typeof p[f] !== 'string' || !SHA.test(p[f])) return `no ${f}`;
  if (typeof p.trust_root_hash !== 'string' || !/^[0-9a-f]{64}$/.test(p.trust_root_hash)) return 'no trust root hash';
  if (typeof p.framework_version !== 'string' || p.framework_version === '') return 'no framework version';
  if (p.trace !== 'n/a' && (typeof p.trace !== 'object' || p.trace === null)) return 'no trace';
  if (typeof p.minted_at !== 'string') return 'no minting time';
  if (p.outcome !== 'pass') return 'a proof is of a pass only';
  // A proof never carries findings (Q9).
  if (Object.hasOwn(p, 'findings') || Object.hasOwn(p, 'followups')) return 'a proof holds no findings';
  return null;
}

// Signs a proof: the signed object.
export function signProof(proof, signer, { repoId, now = () => new Date() }) {
  const problem = proofProblem(proof);
  if (problem) throw new TypeError(`not a proof: ${problem}`);
  return signObject(proof, signer, { context: proofContext(repoId), now });
}

// A proof file's bytes, checked: { ok, proof?, keyId?, reason? }. `name`: the file's name, which
// must be the one its fields give; `ticket`: the folder's ticket.
export function readProof(bytes, { name, ticket, keys, repoId }) {
  if (bytes.length > MAX_PROOF_BYTES) return { ok: false, reason: 'larger than a proof can be' };
  let proof;
  try {
    proof = parseJsonStrict(bytes.toString('utf8'), { maxBytes: MAX_PROOF_BYTES });
  } catch (err) {
    return { ok: false, reason: `not JSON MIRAI reads (${String(err.message).slice(0, 80)})` };
  }
  const problem = proofProblem(proof);
  if (problem) return { ok: false, reason: problem };
  if (proof.ticket !== ticket) return { ok: false, reason: `a proof for ${proof.ticket}, in ${ticket}'s folder` };
  if (proofName({ kind: proof.kind, round: proof.round, codeHash: proof.code_hash }) !== name) return { ok: false, reason: 'its name isn\'t the one its fields give' };
  const v = verifySigned({ ...proof }, keys, { context: proofContext(repoId) });
  if (!v.ok) return { ok: false, reason: v.reason };
  return { ok: true, proof, keyId: v.keyId };
}
