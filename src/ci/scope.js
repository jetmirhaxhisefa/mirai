import { checkProofs, proofNames, proofsMessage } from '../proofs/check.js';
import { TICKET_ID } from '../status/ticket-file.js';
import { handoverState } from '../store/handover-record.js';
import { changedNames, rangeCommits } from '../store/git.js';

// Unit 54 (54-1; design/12 §1): the push check's scope and ticket rules, shared by the pre-push
// hook (`prePushCheck`) and CI (`verifyMr`), so the two can't disagree. Nothing here opens a store,
// reads `~/` or runs anything but git: the caller passes the range (54-60: the hook and CI each
// choose where a branch's own commits start) and everything trusted (keys, config, rules) read from
// the integration branch's commit.

export const MAX_COMMITS = 10_000;

// The trailer lines of a message: its last paragraph's `<trailer>: <value>` values.
export function trailerValues(message, trailer) {
  const last = String(message).trim().split(/\n[ \t]*\n/).at(-1) ?? '';
  const prefix = `${trailer}: `;
  return last.split('\n').filter((l) => l.startsWith(prefix)).map((l) => l.slice(prefix.length).trim());
}

// What the commits `base..head` show: { commits | null (more than MAX_COMMITS, or unreadable),
// hasTrailer, miraiCommitter, touched (paths changed base..head), hasBranchRecord, named (the
// tickets the trailers name), only (the one ticket, when exactly one) }.
export function rangeSigns({ root, env, base, head, trailer, committerEmail }) {
  const commits = rangeCommits(root, base ? `${base}..${head}` : head, env, { max: MAX_COMMITS + 1 });
  if (commits === null || commits.length > MAX_COMMITS) return { commits: null };
  const touched = base ? (changedNames(root, base, head, env) ?? []) : [];
  const named = new Set(commits.flatMap((c) => trailerValues(c.message, trailer)));
  return {
    commits,
    hasTrailer: commits.some((c) => trailerValues(c.message, trailer).length > 0),
    miraiCommitter: commits.some((c) => c.committerEmail === committerEmail),
    touched,
    hasBranchRecord: touched.some((p) => p.startsWith('.mirai/records/')),
    named,
    only: named.size === 1 ? [...named][0] : null,
  };
}

// Whether MIRAI's rules apply (D-15, fail closed): every reason that does. `registered`: the
// branch is in this machine's registry (the hook only; CI has none, so it reads the repo's signs).
// `handedOver`: a verified handover's `at_sha`. { scope: 'in-scope' | 'handed-over' | 'untouched', reasons }.
export function scopeOf({ hasTrailer = false, hasBranchRecord = false, miraiCommitter = false, registered = false, handedOver = null }) {
  const reasons = [
    ...(hasTrailer ? ['a commit has the Mirai-Ticket trailer'] : []),
    ...(hasBranchRecord ? ['a branch.json record exists'] : []),
    ...(miraiCommitter ? ["the committer is MIRAI's git identity"] : []),
    ...(registered ? ['the branch is in the registry'] : []),
  ];
  if (reasons.length > 0 && typeof handedOver === 'string' && /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(handedOver)) return { scope: 'handed-over', reasons: [...reasons, `handed over at ${handedOver.slice(0, 12)}`], at: handedOver };
  if (reasons.length > 0) return { scope: 'in-scope', reasons };
  return { scope: 'untouched', reasons: ['a human branch'] };
}

// The handover records of the one ticket the trailers name, checked where they sit (unit 46).
export function handOf({ root, env, only, head, keys, repoId, branch = null }) {
  return only && TICKET_ID.test(only) ? handoverState({ root, env, ticket: only, head, keys, repoId, branch }) : { handover: null, owner: null };
}

// The ticket rules on a range MIRAI's rules apply to (the hook's, since 26a; CI's since 54):
// a bad handover record, a handed-over branch's MIRAI part, no merge commit, one ticket's trailer
// on every commit (your taken-back range aside), the branch record, and the proofs at `head`.
// Returns { outcome, why, hint?, ticket?, handedOver?, proofs?, diffCoverage?, missing? }.
export function judgeMiraiRange({ root, env, base, head, signs, scope, hand, trailer, keys, repoId, integration, config, rules }) {
  const { commits, touched, only } = signs;
  const r = (outcome, why, hint, extra = {}) => ({ outcome, why, ...(hint ? { hint } : {}), ...extra });
  const badHand = [hand.handover, hand.owner].find((x) => x && !x.ok);
  if (badHand) return r('bad-record', `${only}: a handover record that isn't valid (${badHand.reason})`, `look at .mirai/records/${only}/: only MIRAI's signed records belong there, on the commit MIRAI made them`, { ticket: only });
  if (scope.scope === 'handed-over') {
    // MIRAI's part, up to the handover commit, is checked as any MIRAI branch's; yours after it isn't.
    const ours = rangeCommits(root, base ? `${base}..${hand.handover.sha}` : hand.handover.sha, env, { max: MAX_COMMITS + 1 }) ?? [];
    const mixed = ours.find((c) => c.parents.length > 1 || trailerValues(c.message, trailer).join() !== only);
    const record = base ? (changedNames(root, base, hand.handover.sha, env) ?? []) : [];
    if (mixed || !record.includes(`.mirai/records/${only}/branch.json`)) {
      return r('trailer-mix', `${only}: the commits up to the handover (${hand.handover.sha.slice(0, 12)}) aren't all MIRAI's${mixed ? ` (such as ${mixed.sha.slice(0, 12)})` : ', or its branch record is missing'}`, 'a handover covers what MIRAI committed before it; push the branch as mirai handover left it, with your commits on top');
    }
    return r('pass', `${only}: handed over to you at ${hand.handover.record.at_sha.slice(0, 12)}: beyond it only the secret scan applies`, undefined, { ticket: only, handedOver: hand.handover.record.at_sha });
  }
  const why = scope.reasons.join('; ');
  const merge = commits.find((c) => c.parents.length > 1);
  if (merge) return r('merge-commit', `a MIRAI branch (${why}) with a merge commit (${merge.sha.slice(0, 12)})`, 'MIRAI branches take no merge commits: rebase onto the integration branch instead', { mergeSha: merge.sha, ticket: only });
  // Taken back (unit 46): your signed range carries no trailer; every other commit does.
  const yours = hand.owner?.ok ? hand.owner.commits : new Set();
  const tickets = new Set(commits.filter((c) => !yours.has(c.sha)).flatMap((c) => trailerValues(c.message, trailer)));
  const without = commits.filter((c) => !yours.has(c.sha) && trailerValues(c.message, trailer).length === 0);
  if (tickets.size !== 1 || without.length) {
    return r('trailer-mix', `a MIRAI branch (${why}) where ${without.length ? `${without.length} commit(s) lack the ${trailer} trailer (such as ${without[0].sha.slice(0, 12)})` : `the commits name ${tickets.size} tickets`}`,
      `a MIRAI branch takes MIRAI's commits only; to finish it by hand, have it handed to you first: mirai handover ${only && TICKET_ID.test(only) ? only : '<ticket>'}`);
  }
  const ticket = [...tickets][0];
  if (!TICKET_ID.test(ticket) || !touched.includes(`.mirai/records/${ticket}/branch.json`)) {
    return r('no-branch-record', `a MIRAI branch for ${ticket.slice(0, 40)} without its branch record`, 'a MIRAI branch starts with its signed record: start it with mirai build');
  }
  const p = checkProofs({ root, env, ticket, commit: head, integration, codePaths: config.gate?.code_paths, keys, repoId, rules, docsRoot: config.docs?.root });
  if (p.outcome === 'pass' || p.outcome === 'nothing-to-prove') {
    // Unit 26b: the gate proof's diff coverage (a warning; 54-45 makes it block where the project sets a minimum).
    return r('pass', p.outcome === 'pass' ? `${ticket}: the ${proofNames(p)} proofs match code ${p.hash.slice(7, 19)}` : `${ticket}: no code changed`, undefined, { ticket, proofs: p, ...(p.outcome === 'pass' ? { diffCoverage: p.matched.gate.diffCoverage ?? null } : {}) });
  }
  // Unit 51: one message for every caller; a missing qa proof names QA's command.
  const m = proofsMessage(p, ticket);
  const hint = p.outcome === 'bad-record' || p.missing?.includes('qa') ? m.hint : `mint them after the review: mirai gate record ${ticket}`;
  const detail = p.outcome === 'no-trace' ? `no ${p.missing.join(' or ')} proof for code ${p.hash.slice(7, 19)}` : m.detail;
  return r(p.outcome, `${ticket}: ${detail}`, hint, { ticket, proofs: p, ...(p.missing?.includes('qa') ? { missing: p.missing } : {}) });
}

// Unit 54 (54-45): a gate proof's diff coverage as a percentage, or null when it measured nothing.
export function coveragePercent(dc) {
  const t = dc?.total;
  if (!t || !Number.isFinite(t.measurable) || t.measurable <= 0 || !Number.isFinite(t.covered)) return null;
  return Math.round((t.covered / t.measurable) * 1000) / 10;
}
