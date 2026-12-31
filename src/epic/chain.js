import { changedNames, commitOf, HOST_INTEGRATION_REF, isAncestor, mergeTreeOf, rangeCommits, revList, treeOf } from '../store/git.js';
import { checkProofs } from '../proofs/check.js';
import { protectionRules } from '../trust/protected.js';
import { trustedRegistry } from '../trust/snapshot.js';
import { verifyEpicAt } from '../store/branch-record.js';
import { acceptCommit } from './accept.js';
import { reattestsAt } from './reattest-records.js';
import { readJournal } from '../store/journal.js';

// Unit 53 (53-25): the epic chain. Every commit on the epic branch that the integration branch
// doesn't have must be one MIRAI can account for:
//   - the epic branch record (the branch's first commit);
//   - a landed ticket's commits, from the parent its `landed` line names up to its head (the line
//     machine-signed, verified when the journal is read);
//   - the host's merge commit for a land: two parents, the second a landed head, its tree exactly
//     git's own merge of the two (merge-tree), so nothing was edited into it;
//   - a clean sync merge: an integration commit as second parent, its tree git's merge of both;
//   - a sync proof's commits (an `epic_synced` line names the tip before it and the merge after);
//   - a merge Jet accepted with `mirai epic sync <EPIC> --accept` (his signed line names it);
//   - a commit of the host's integration branch (53-41: another machine's sync brought it in).
// Anything else is foreign: the next land refuses, and `review-mr <EPIC>` can't merge. CI (unit 54)
// runs this same function. It reads, never writes. { ok, foreign: [{ sha, why }], checked }.
// 53-41 (two laptops): `proven(ticket, head)` → the commit the ticket's proofs at `head` start from,
// or null. With it, a land merge is accounted for from the repo alone (no journal line needed, so
// another machine's land verifies here, and CI can run the same): its second parent's signed proofs
// pass, and they start exactly at its first parent (a merge onto another tip than the proven one
// is foreign). The ticket is named by the record its first commit adds.
// Unit 54 (54-11; C4): callable without a store, as CI has none: `{ root, env, repoId, events: [] }`
// (no journal; the host's integration ref is `integration` itself). With `store`, as before.
export function epicChain({ store = null, root: rootIn, env: envIn, repoId: repoIdIn, integrationBranch = store?.branch ?? null, epic, branch, keys, ref = `refs/heads/${branch}`, integration, events = null, proven = null }) {
  const root = store ? store.checkout : rootIn;
  const env = store ? store.gitEnv : envIn;
  const repoId = store ? store.repoId : repoIdIn;
  if (!store && events === null) throw new TypeError('epicChain without a store needs its events (CI: [])');
  const tip = commitOf(root, ref, env);
  if (!tip) return { ok: false, foreign: [{ sha: '0'.repeat(40), why: `${branch} isn't here` }], checked: 0 };
  const commits = rangeCommits(root, `${integration}..${tip}`, env);
  if (!commits) return { ok: false, foreign: [{ sha: tip, why: 'git can\'t list the branch\'s commits' }], checked: 0 };
  const all = events ?? readJournal(store, { keys }).events;
  const mine = all.filter((e) => e.epic === epic);
  const okay = new Map();
  const add = (shas, why) => {
    for (const s of shas ?? []) if (!okay.has(s)) okay.set(s, why);
  };
  const rec = verifyEpicAt({ root, env, branch, epic, keys, repoId, ref: tip });
  if (rec.ok) okay.set(rec.creationSha, 'the epic branch record');
  const landedHeads = new Set();
  for (const e of mine.filter((x) => x.type === 'landed' && x.by === 'machine')) {
    if (!commitOf(root, e.head, env)) continue;
    landedHeads.add(e.head);
    add(revList(root, `${e.parent}..${e.head}`, env), `${e.ticket}'s landed commits`);
  }
  // 53-41: the host's integration tip too (fetched by the caller into a private ref): another
  // machine's sync may bring in integration commits this machine's trust root doesn't have yet.
  const hostIntegration = integrationBranch && store ? commitOf(root, HOST_INTEGRATION_REF(integrationBranch), env) : null;
  const integrationTips = [integration, ...(hostIntegration ? [hostIntegration] : [])];
  for (const e of mine.filter((x) => x.type === 'epic_synced' && x.by === 'machine')) {
    if (!commitOf(root, e.merge_sha, env)) continue;
    integrationTips.push(e.integration_sha);
    const pulled = new Set(revList(root, `${e.from}..${e.integration_sha}`, env) ?? []);
    add((revList(root, `${e.from}..${e.merge_sha}`, env) ?? []).filter((s) => !pulled.has(s)), 'a sync of the integration branch');
    add([...pulled], 'an integration commit a sync brought in');
  }
  const accepted = new Set(mine.filter((x) => x.type === 'epic_unblocked' && x.by === 'human').map((x) => x.merge_sha));
  for (const x of mine.filter((e) => e.type === 'epic_unblocked' && e.by === 'human' && e.record_sha)) accepted.add(x.record_sha);
  // Unit 54's C4: an accept record on the branch (signed with your key) accounts for itself and
  // the merge it names, whichever machine accepted it.
  for (const c of commits) {
    const a = acceptCommit({ root, env, c, epic, keys, repoId });
    if (a) {
      okay.set(c.sha, `your accept record ${a.path}`);
      if (!okay.has(a.record.merge_sha)) okay.set(a.record.merge_sha, `a sync merge you accepted (${a.path})`);
    }
  }
  // Unit 54 (54-50, Q-5 A): the commits that add a re-attest (your signed record and the fresh gate
  // proofs it names) account for themselves; what they re-attest is judged by verifyMr.
  for (const sha of reattestsAt({ root, env, repoId, epic, head: tip, keys }).commits) if (!okay.has(sha)) okay.set(sha, 'a re-attest of the epic\'s lands');
  const fromIntegration = (sha) => integrationTips.some((t) => commitOf(root, t, env) && isAncestor(root, sha, t, env));
  // Another machine's lands first (53-41): their merges come after their commits in the walk, so
  // they are accounted for before any commit is judged.
  if (proven) {
    for (const c of commits) {
      if (c.parents.length !== 2 || landedHeads.has(c.parents[1])) continue;
      const [a, b] = c.parents;
      const t = ticketOf(root, a, b, env);
      if (t && proven(t, b) === a) {
        landedHeads.add(b);
        for (const x of revList(root, `${a}..${b}`, env) ?? []) if (!okay.has(x)) okay.set(x, `${t}'s proven commits`);
      }
    }
  }
  const foreign = [];
  for (const c of [...commits].reverse()) {
    if (okay.has(c.sha)) continue;
    if (accepted.has(c.sha)) continue;
    if (c.parents.length < 2 && hostIntegration && isAncestor(root, c.sha, hostIntegration, env)) continue;
    if (c.parents.length === 2) {
      const [a, b] = c.parents;
      const isLand = landedHeads.has(b);
      const isSync = !isLand && fromIntegration(b);
      if (isLand || isSync) {
        const merged = mergeTreeOf(root, a, b, env);
        if (merged?.clean && merged.tree === treeOf(root, c.sha, env)) continue;
        foreign.push({ sha: c.sha, why: `a ${isLand ? 'land' : 'sync'} merge commit whose tree isn't git's own merge of its parents`, ...(isSync ? { sync: true } : {}) });
        continue;
      }
      foreign.push({ sha: c.sha, why: 'a merge commit MIRAI didn\'t make' });
      continue;
    }
    foreign.push({ sha: c.sha, why: c.sha === tip && !rec.ok ? `no epic record (${rec.reason})` : 'a commit no land, sync or record of the epic accounts for' });
  }
  return { ok: foreign.length === 0, foreign, checked: commits.length };
}

// The ticket whose branch record is the first commit after `from` on the way to `head`.
function ticketOf(root, from, head, env) {
  const first = (revList(root, `${from}..${head}`, env, { reverse: true, firstParent: true }) ?? [])[0];
  if (!first) return null;
  const names = changedNames(root, from, first, env) ?? [];
  const m = names.length === 1 ? /^\.mirai\/records\/([A-Za-z0-9][A-Za-z0-9._-]{0,63})\/(?:fix-[1-9][0-9]{0,3}\/)?branch\.json$/.exec(names[0]) : null;
  return m ? m[1] : null;
}

// The proof check epicChain takes, from the integration branch's config and keys.
// Unit 54 (54-11): storeless too: `{ root, env, repoId, base, rules }` (CI's trusted base).
export function provenWith({ store = null, trust = null, config, keys, root = store?.checkout, env = store?.gitEnv, repoId = store?.repoId, base = trust?.baseSha, rules: rulesIn = null }) {
  const rules = rulesIn ?? protectionRules(trustedRegistry(trust), config).rules;
  return (ticket, head) => {
    try {
      const p = checkProofs({ root, env, ticket, commit: head, integration: base, codePaths: config.gate?.code_paths, keys, repoId, rules, docsRoot: config.docs?.root });
      return p.outcome === 'pass' ? p.base : null;
    } catch {
      return null;
    }
  };
}
