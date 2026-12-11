import { commitOf, isAncestor, mergeTreeOf, rangeCommits, revList, treeOf } from '../store/git.js';
import { verifyEpicAt } from '../store/branch-record.js';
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
//   - a merge Jet accepted with `mirai epic sync <EPIC> --accept` (his signed line names it).
// Anything else is foreign: the next land refuses, and `review-mr <EPIC>` can't merge. CI (unit 54)
// runs this same function. It reads, never writes. { ok, foreign: [{ sha, why }], checked }.
export function epicChain({ store, epic, branch, keys, ref = `refs/heads/${branch}`, integration, events = null }) {
  const root = store.checkout;
  const env = store.gitEnv;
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
  const rec = verifyEpicAt({ root, env, branch, epic, keys, repoId: store.repoId, ref: tip });
  if (rec.ok) okay.set(rec.creationSha, 'the epic branch record');
  const landedHeads = new Set();
  for (const e of mine.filter((x) => x.type === 'landed' && x.by === 'machine')) {
    if (!commitOf(root, e.head, env)) continue;
    landedHeads.add(e.head);
    add(revList(root, `${e.parent}..${e.head}`, env), `${e.ticket}'s landed commits`);
  }
  const integrationTips = [integration];
  for (const e of mine.filter((x) => x.type === 'epic_synced' && x.by === 'machine')) {
    if (!commitOf(root, e.merge_sha, env)) continue;
    integrationTips.push(e.integration_sha);
    const pulled = new Set(revList(root, `${e.from}..${e.integration_sha}`, env) ?? []);
    add((revList(root, `${e.from}..${e.merge_sha}`, env) ?? []).filter((s) => !pulled.has(s)), 'a sync of the integration branch');
    add([...pulled], 'an integration commit a sync brought in');
  }
  const accepted = new Set(mine.filter((x) => x.type === 'epic_unblocked' && x.by === 'human').map((x) => x.merge_sha));
  const fromIntegration = (sha) => integrationTips.some((t) => commitOf(root, t, env) && isAncestor(root, sha, t, env));
  const foreign = [];
  for (const c of [...commits].reverse()) {
    if (okay.has(c.sha)) continue;
    if (accepted.has(c.sha)) continue;
    if (c.parents.length === 2) {
      const [a, b] = c.parents;
      const isLand = landedHeads.has(b);
      const isSync = !isLand && fromIntegration(b);
      if (isLand || isSync) {
        const merged = mergeTreeOf(root, a, b, env);
        if (merged?.clean && merged.tree === treeOf(root, c.sha, env)) continue;
        foreign.push({ sha: c.sha, why: `a ${isLand ? 'land' : 'sync'} merge commit whose tree isn't git's own merge of its parents` });
        continue;
      }
      foreign.push({ sha: c.sha, why: 'a merge commit MIRAI didn\'t make' });
      continue;
    }
    foreign.push({ sha: c.sha, why: c.sha === tip && !rec.ok ? `no epic record (${rec.reason})` : 'a commit no land, sync or record of the epic accounts for' });
  }
  return { ok: foreign.length === 0, foreign, checked: commits.length };
}
