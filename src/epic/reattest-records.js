import { blobAt, changedNames, lsTree, rangeCommits } from '../store/git.js';
import { REATTEST_FILE, verifyReattestRecord } from '../ci/records.js';

// Unit 54 (54-50, Q-5 A): the re-attest records on an epic branch at `head`, verified with your
// keys (a decision: a machine key is refused), and the commits that added re-attest files only:
// { lands: Map(merge sha → { merge_sha, ticket, head, code_hash, proof, n, recordPath }), commits: Set }.
// Read by verifyMr (CI) and by the epic chain (review-mr, merge, the land).
export function reattestsAt({ root, env, repoId, epic, head, keys }) {
  const lands = new Map();
  const commits = new Set();
  const re = REATTEST_FILE(epic);
  for (const e of lsTree(root, head, `.mirai/records/${epic}/`, env) ?? []) {
    const m = re.exec(e.path);
    if (!m) continue;
    const v = verifyReattestRecord(blobAt(root, head, e.path, env, { maxBytes: 256 * 1024 }) ?? Buffer.alloc(0), { epic, keys, repoId });
    if (!v.ok) continue;
    for (const l of v.record.lands) lands.set(l.merge_sha, { ...l, n: Number(m[1]), recordPath: e.path });
  }
  // The commits that added re-attest files only (on top of the epic), accounted for by a record that verifies.
  if (lands.size) {
    for (const c of rangeCommits(root, head, env, { max: 2000 }) ?? []) {
      if (c.parents.length !== 1) continue;
      const names = changedNames(root, c.parents[0], c.sha, env) ?? [];
      if (names.length && names.every((n) => n.startsWith(`.mirai/records/${epic}/reattest-`))) commits.add(c.sha);
    }
  }
  return { lands, commits };
}

