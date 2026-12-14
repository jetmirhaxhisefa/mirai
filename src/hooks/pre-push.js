import { COMMITTER_EMAIL } from '../agent/commit.js';
import { coveragePercent, handOf, judgeMiraiRange, rangeSigns, trailerValues } from '../ci/scope.js';
import { committedKeys } from '../sign/keys.js';
import { readToken } from '../sign/token.js';
import { TICKET_ID } from '../status/ticket-file.js';
import { pushScope } from '../store/branches.js';
import { blobAt, commitOf, hasTrackingRefs, isAncestor, mergeBase, rangeCommits } from '../store/git.js';
import { recordPath, ticketStart } from '../store/branch-record.js';
import { openStore } from '../store/home.js';
import { protectionRules } from '../trust/protected.js';
import { snapshot, trustedConfig, trustedRegistry } from '../trust/snapshot.js';
import { hooksState } from './install.js';
import { scanPush } from './secrets.js';

// The push check (unit 26a; D-15, D-16, Q3, R3-C2): one function, called by the pre-push hook
// (`mirai hook pre-push`) and, from unit 27, by MIRAI right before its own push (Jet's decision
// 5; MIRAI's git keeps hooks off). Everything it trusts comes from the integration branch's
// commit as a push sees it (pushBase): its config, its secret patterns, its public keys. For each
// ref the push updates:
// - a delete passes;
// - the hooks folder must be as MIRAI wrote it (`hooks-changed`; the hook's own call only);
// - the secret scan over what the push adds, on every branch (decision 3): `secret`,
//   `too-large-to-scan`;
// - a tag, or the integration branch itself, gets only the scan: your merge is the final gate;
// - scope (D-15, fail closed): only the branch's own commits since its merge-base count (D-15's
//   update from unit 22): the trailer, MIRAI's committer, a records file it changes, or the
//   registry. A human branch passes. In scope: no merge commit (`merge-commit`), every commit
//   carries the same ticket's trailer (`trailer-mix`), the ticket's branch record is there
//   (`no-branch-record`), and `gate check`'s proofs for the pushed commit (`no-proof`, `stale`,
//   `bad-record`).
// - a handed-over branch (unit 46; D-50): its signed handover.json, where it sits, stops MIRAI's
//   rules beyond `at_sha`: the commits up to the handover commit are still checked as MIRAI's (no
//   merge, the trailer, the branch record), yours after it get only the secret scan, and no proof is
//   needed. A handover record that doesn't verify (forged, edited, moved) is `bad-record`. Once you
//   took it back (owner-commits.json), the branch is MIRAI's again: your signed range needs no
//   trailer, every other commit does, and the proofs apply as on any MIRAI branch.
// Returns { ok, base, refs: [{ ref, remoteRef, sha, scope, outcome, why, hint, findings? }] }.

const ZERO = /^0+$/;
const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
const REMOTE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,100}$/;

// git's lines on the hook's stdin: [{ localRef, localSha, remoteRef, remoteSha }].
export function parseUpdates(text) {
  const out = [];
  for (const line of String(text).split('\n')) {
    if (line.trim() === '') continue;
    const [localRef, localSha, remoteRef, remoteSha, extra] = line.split(' ');
    if (extra !== undefined || !SHA.test(localSha ?? '') || !SHA.test(remoteSha ?? '') || !localRef || !remoteRef) throw new TypeError(`not a line git gives a pre-push hook: ${line.slice(0, 120)}`);
    out.push({ localRef, localSha, remoteRef, remoteSha });
  }
  return out;
}

export { trailerValues };

// Unit 38: the push check's secret scan for a docs branch (`mirai docs publish`): the same
// patterns from the integration branch, your token, and the same "what the remote already has",
// over what pushing `head` would add. The scope and proof rules are for ticket branches; a docs
// merge request has its own gate (your signed approvals) and the docs-only check. Returns
// { outcome: 'pass' | 'secret' | 'too-large-to-scan', findings, why }. A finding names the
// pattern, the file and the commit, never the secret.
export function docsPushScan({ cwd, env, remote = 'origin', head, remoteSha = null }) {
  const store = openStore({ cwd, env });
  const root = store.checkout;
  const genv = store.gitEnv;
  const trust = snapshot({ cwd, env, forPush: true });
  const registry = trustedRegistry(trust);
  const patterns = Object.values(registry.secrets ?? {}).flatMap((d) => d.patterns.map((p) => ({ name: p.name, regex: p.regex })));
  const token = readToken(env);
  const tracked = REMOTE_NAME.test(remote) && hasTrackingRefs(root, remote, genv);
  const exclude = [tracked ? `--remotes=${remote}` : trust.baseSha];
  if (remoteSha && SHA.test(remoteSha) && commitOf(root, remoteSha, genv)) exclude.push(remoteSha);
  const scan = scanPush({ root, env: genv, head, exclude, patterns, token });
  if (scan.tooLarge) return { outcome: 'too-large-to-scan', findings: [], why: 'what this push adds is more than the secret scan reads (64 MB)' };
  if (!scan.findings.length) return { outcome: 'pass', findings: [] };
  const f = scan.findings[0];
  const where = f.file === null ? `the message of ${f.commit.slice(0, 12)}` : `${f.file} in ${f.commit.slice(0, 12)}`;
  return { outcome: 'secret', findings: scan.findings.map((x) => ({ pattern: x.pattern, file: x.file, commit: x.commit })), why: `a secret (${f.pattern}) in ${where}${scan.findings.length > 1 ? `, and ${scan.findings.length - 1} more` : ''}` };
}

export { epicParentOf };

export function prePushCheck({ cwd, env, remote, updates, checkHooks = true }) {
  const store = openStore({ cwd, env });
  const root = store.checkout;
  const genv = store.gitEnv;
  const trust = snapshot({ cwd, env, forPush: true });
  const config = trustedConfig(trust);
  const registry = trustedRegistry(trust);
  const keys = committedKeys(root, trust.baseSha, genv);
  const rules = protectionRules(registry, config).rules;
  const patterns = Object.values(registry.secrets ?? {}).flatMap((d) => d.patterns.map((p) => ({ name: p.name, regex: p.regex })));
  // A token file that can't be read fails closed: the push can't be checked for it.
  const token = readToken(env);
  const trailer = config.git?.trailer ?? 'Mirai-Ticket';
  const committerEmail = typeof config.git?.committer_email === 'string' ? config.git.committer_email : COMMITTER_EMAIL;
  const hooks = checkHooks ? hooksState({ store, env }) : null;
  const tracked = typeof remote === 'string' && REMOTE_NAME.test(remote) && hasTrackingRefs(root, remote, genv);

  const refs = [];
  for (const u of updates) {
    const r = { ref: u.localRef, remoteRef: u.remoteRef, sha: u.localSha, scope: null };
    const done = (outcome, why, hint, extra = {}) => refs.push({ ...r, outcome, why, hint, ...extra });
    if (ZERO.test(u.localSha)) {
      done('pass', 'a delete');
      continue;
    }
    if (hooks && hooks.state !== 'ok') {
      done('hooks-changed', hooks.why, 'run: mirai init --refresh (in a terminal)');
      continue;
    }
    // What the remote already has: its tracking refs, else the integration branch's commit; and
    // the commit the ref has there, when it's here.
    const exclude = [tracked ? `--remotes=${remote}` : trust.baseSha];
    if (!ZERO.test(u.remoteSha) && commitOf(root, u.remoteSha, genv)) exclude.push(u.remoteSha);
    const scan = scanPush({ root, env: genv, head: u.localSha, exclude, patterns, token });
    if (scan.tooLarge) {
      done('too-large-to-scan', 'what this push adds is more than the secret scan reads (64 MB)', 'push fewer commits at a time; to push anyway: git push --no-verify');
      continue;
    }
    if (scan.findings.length) {
      const f = scan.findings[0];
      const where = f.file === null ? `the message of ${f.commit.slice(0, 12)}` : `${f.file} in ${f.commit.slice(0, 12)}`;
      done('secret', `a secret (${f.pattern}) in ${where}${scan.findings.length > 1 ? `, and ${scan.findings.length - 1} more` : ''}`,
        'take it out of every commit (it stays in the history otherwise), and replace it if it was real; a false alarm: git push --no-verify', { findings: scan.findings });
      continue;
    }
    if (!u.remoteRef.startsWith('refs/heads/')) {
      done('pass', 'not a branch: only the secret scan applies');
      continue;
    }
    const branch = u.remoteRef.slice('refs/heads/'.length);
    if (branch === store.branch) {
      r.scope = 'integration';
      done('pass', `the integration branch: only the secret scan applies (your merge is the gate)`);
      continue;
    }
    // Unit 53 (53-12, found in rehearsal R2a): a ticket on an epic branch starts at its parent (an
    // epic tip, with the epic's own merges under it): its commits are the ones after that parent.
    const base = epicParentOf({ root, genv, branch, head: u.localSha, keys, repoId: store.repoId, integration: trust.baseSha, trailer }) ?? mergeBase(root, trust.baseSha, u.localSha, genv);
    const signs = rangeSigns({ root, env: genv, base, head: u.localSha, trailer, committerEmail });
    if (signs.commits === null) {
      done('too-many-commits', 'the branch\'s commits can\'t all be read', 'push from a branch closer to the integration branch');
      continue;
    }
    const hand = handOf({ root, env: genv, only: signs.only, head: u.localSha, keys, repoId: store.repoId, branch });
    const handedOver = hand.handover?.ok && hand.owner === null ? hand.handover.record.at_sha : null;
    const scope = pushScope(store, { branch, hasTrailer: signs.hasTrailer, hasBranchRecord: signs.hasBranchRecord, miraiCommitter: signs.miraiCommitter, handedOver, isAncestor: (sha) => isAncestor(root, sha, u.localSha, genv) });
    r.scope = scope.scope;
    if (scope.scope === 'untouched') {
      done('pass', 'a human branch: only the secret scan applies');
      continue;
    }
    if (scope.scope === 'blocked') {
      done('registry', scope.error.message, scope.error.hint);
      continue;
    }
    // Unit 54 (54-1): the ticket rules are CI's too (src/ci/scope.js).
    const j = judgeMiraiRange({ root, env: genv, base, head: u.localSha, signs, scope, hand, trailer, keys, repoId: store.repoId, integration: trust.baseSha, config, rules });
    const { outcome, why, hint, proofs: _p, mergeSha: _m, ...extra } = j;
    // Unit 54 (54-45): diff coverage blocks only where the project sets [gate] diff_coverage_min.
    const min = config.gate?.diff_coverage_min;
    const pct = outcome === 'pass' && Number.isFinite(min) && Object.hasOwn(extra, 'diffCoverage') ? coveragePercent(extra.diffCoverage) : null;
    if (pct !== null && pct < min) {
      done('coverage', `${extra.ticket}: the gate proof's diff coverage is ${pct}%, under the project's minimum of ${min}%`, `test the changed lines, then mint the proofs again: mirai run ${extra.ticket}`, { ticket: extra.ticket });
      continue;
    }
    done(outcome, why, hint, extra);
  }
  return { ok: refs.every((x) => x.outcome === 'pass'), base: trust.baseSha, refs };
}

// The parent a ticket branch's signed record names (an epic tip), when the record names this
// branch and the parent is under the head; null for any other branch. The ticket is read from the
// trailers of the commits after the integration branch.
function epicParentOf({ root, genv, branch, head, keys, repoId, integration, trailer }) {
  const mb = mergeBase(root, integration, head, genv);
  const all = rangeCommits(root, mb ? `${mb}..${head}` : head, genv, { max: 2000 }) ?? [];
  const named = [...new Set(all.flatMap((c) => trailerValues(c.message, trailer)))].filter((t) => TICKET_ID.test(t));
  for (const t of named) {
    const st = ticketStart({ root, env: genv, ticket: t, head, keys, repoId, integration });
    if (st.parent?.sha && branchNamedBy(root, genv, head, recordPath(t, st.round), branch)) return st.parent.sha;
  }
  return null;
}
function branchNamedBy(root, genv, head, path, branch) {
  const bytes = blobAt(root, head, path, genv, { maxBytes: 64 * 1024 });
  try {
    return JSON.parse(bytes.toString('utf8'))?.branch === branch;
  } catch {
    return false;
  }
}
