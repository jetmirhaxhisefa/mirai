import { lstatSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';

import { readApprovedFile } from '../../cli/human-move.js';
import { MiraiError } from '../../cli/errors.js';
import { EXIT } from '../../cli/exit-codes.js';
import { contentHash } from '../../sign/sign.js';
import { blobAt, commitOf, fetchBranch, lsTree, mergeBase, symbolicBranch, workTreeChanges } from '../git.js';
import { landCheckout } from './lone.js';

// The two files under .mirai/ that MIRAI may publish and merge itself with an initiative's documents
// (58j; decided by Jet, 24 December 2026). The limits are part of the permission:
// - exactly these two paths, compared as they are: no pattern, no link, a regular file;
// - only when your last signed approval of that path names a document of this initiative as its source
//   (`proposal`), and the file in the request has the signed hash;
// - checked at publish, and again at the merge, on the commit that gets merged;
// - never over a change: when the integration branch changed the file meanwhile, it stops and says so.
// Everything else under .mirai/ stays refused, also beside one of these two.
export const CONTEXT_PATHS = Object.freeze(['.mirai/context/journeys.md', '.mirai/context/business.md']);

const refuse = (path, why, hint) => Object.assign(new MiraiError(`${path} can't go with these documents: ${why}`, EXIT.BLOCKED), { code: 'context-not-approved', path, hint });

// The hash you signed for `path` with a document right in `folder`, or null.
export function signedHash(events, path, folder) {
  const last = events.filter((e) => e.type === 'approval' && e.by === 'human' && e.kind === 'context' && e.path === path).at(-1);
  return last && last.decision !== 'rejected' && typeof last.proposal === 'string' && posix.dirname(last.proposal) === folder ? last.content_hash : null;
}
const same = (a, b) => (a === null || b === null ? a === b : a.equals(b));

// The files of the work tree to publish with `folder`: [{ path, bytes }]. One you signed for it that isn't
// as you signed it is refused; one the integration branch (`tip`) already has is left out.
export function contextFilesFor({ store, events, folder, tip }) {
  const out = [];
  for (const path of CONTEXT_PATHS) {
    const hash = signedHash(events, path, folder);
    if (hash === null) continue;
    const at = (rev) => blobAt(store.checkout, rev, path, store.gitEnv);
    const there = at(tip);
    if (there && contentHash(there) === hash) continue;
    let bytes = null;
    try {
      // The exact name (a file system may take another case for it), and no link on the way.
      const dir = join(store.checkout, posix.dirname(path));
      const plainDirs = [join(store.checkout, '.mirai'), dir].every((d) => lstatSync(d).isDirectory());
      if (plainDirs && readdirSync(dir).includes(posix.basename(path))) bytes = readApprovedFile(store.checkout, store.checkout, path).bytes;
    } catch {
      bytes = null;
    }
    if (!bytes || contentHash(bytes) !== hash) throw refuse(path, `it isn't the regular file you signed${bytes ? ': it changed since' : ''}; nothing was pushed`, 'put it back as you signed it, or approve it again');
    // Your checkout's own starting point: a change on the integration branch since then would be lost.
    const from = mergeBase(store.checkout, 'HEAD', tip, store.gitEnv);
    if (!from || !same(at(from), there)) throw refuse(path, 'the integration branch changed it since your checkout started; nothing was pushed', 'bring your branch up to date, then approve the change again');
    out.push({ path, bytes });
  }
  return out;
}

// The paths of `names` (what `head` changes against `base`) this permission covers, each checked at
// `head`; the first that breaks a limit is refused.
export function checkedContextPaths({ store, events, folder, names, head, base, tip }) {
  const paths = names.filter((n) => CONTEXT_PATHS.includes(n));
  for (const path of paths) {
    const hash = signedHash(events, path, folder);
    if (hash === null) throw refuse(path, 'no approval you signed names a document of this initiative as its source', 'take it off the docs branch');
    const entry = (lsTree(store.checkout, head, path, store.gitEnv) ?? []).find((e) => e.path === path);
    const bytes = entry?.type === 'blob' && entry.mode === '100644' ? blobAt(store.checkout, head, path, store.gitEnv) : null;
    if (!bytes || contentHash(bytes) !== hash) throw refuse(path, 'the request doesn\'t hold the regular file you signed', 'approve it as it is now, then publish again');
    if (!tip || !commitOf(store.checkout, tip, store.gitEnv)) throw refuse(path, 'this clone doesn\'t have the integration branch as it is on the host', 'git fetch origin, then run it again');
    const there = blobAt(store.checkout, tip, path, store.gitEnv);
    if (!(there && there.equals(bytes)) && !same(blobAt(store.checkout, base, path, store.gitEnv), there)) throw refuse(path, 'the integration branch changed it meanwhile; nothing was overwritten', 'bring your branch up to date, then approve the change again');
  }
  return paths;
}

// ---- After the merge ----------------------------------------------------------------------------

const hashAt = (store, rev, path) => {
  const b = blobAt(store.checkout, rev, path, store.gitEnv);
  return b ? contentHash(b) : null;
};
const carried = (published) => (published?.files ?? []).filter((f) => CONTEXT_PATHS.includes(f.path));

// The host pins a merge to the request's commit, not to the integration branch: a change to the same file
// in the seconds between may be combined with yours. Such a file, still so on `tip` and not approved as it
// is: { path, head, merge }, or null. The next run doesn't start on it (`refuseUnsignedContext`).
export function unsignedAfterMerge({ store, events, tip }) {
  for (const m of events.filter((e) => e.type === 'docs_merged')) {
    for (const f of carried(events.findLast((e) => e.type === 'docs_published' && e.item === m.item && e.head === m.head))) {
      const merged = commitOf(store.checkout, m.merge_sha, store.gitEnv) ? hashAt(store, m.merge_sha, f.path) : f.content_hash;
      const approved = events.findLast((e) => e.type === 'approval' && e.by === 'human' && e.kind === 'context' && e.path === f.path && e.decision !== 'rejected')?.content_hash;
      if (merged !== f.content_hash && merged !== approved && hashAt(store, tip, f.path) === merged) return { path: f.path, head: m.head, merge: m.merge_sha };
    }
  }
  return null;
}
const unsignedWords = (p) => `${p.path} on the integration branch isn't the text you signed: it went in as ${p.head.slice(0, 12)}, and the merge ${p.merge.slice(0, 12)} combined it with another change`;
const unsignedWay = (p) => `read it (git show ${p.merge.slice(0, 12)}:${p.path}); then pull and approve it as it is, or correct it and approve that: mirai approve --file ${p.path}`;
export function refuseUnsignedContext({ store, events, tip }) {
  const p = unsignedAfterMerge({ store, events, tip });
  if (p) throw Object.assign(new MiraiError(`${unsignedWords(p)}; nothing was started`, EXIT.BLOCKED), { code: 'context-not-approved', hint: unsignedWay(p) });
}

// Right after a merge that carried them: what landed is checked, and MIRAI's own change in your checkout
// goes back to what HEAD has, so your next pull isn't blocked; a file you touched since stays. On the
// integration branch your checkout then goes forward, as after a lone ticket's merge. Returns the notes.
export function settleContext({ store, events, host, integration, published, mergeSha }) {
  const files = carried(published);
  if (!files.length) return [];
  const notes = [];
  try {
    const tip = fetchBranch(store.checkout, host.pushUrl, integration, store.gitEnv, { helper: host.helper ?? null, ca: host.ca ?? null, into: `refs/mirai/host/${integration}` });
    const p = unsignedAfterMerge({ store, events, tip });
    if (p) notes.push(`${unsignedWords(p)}. No run starts until that's settled: ${unsignedWay(p)}`);
    for (const f of files.filter((x) => hashAt(store, mergeSha, x.path) === x.content_hash)) {
      const abs = join(store.checkout, f.path);
      const entry = workTreeChanges(store.checkout, store.gitEnv).find((e) => e.endsWith(` ${f.path}`));
      if (!entry) continue;
      if (!/^(?:\?|1 \.M) /.test(entry) || !lstatSync(abs).isFile() || contentHash(readApprovedFile(store.checkout, store.checkout, f.path).bytes) !== f.content_hash) {
        notes.push(`${f.path} in your checkout isn't as MIRAI wrote it any more, so it's left as it is; ${integration} has the text you signed`);
        continue;
      }
      const before = blobAt(store.checkout, 'HEAD', f.path, store.gitEnv);
      if (before) writeFileSync(abs, before);
      else rmSync(abs);
      notes.push(`${f.path} is on ${integration} as you signed it; your checkout has it with your next pull`);
    }
    if (symbolicBranch(store.checkout, 'HEAD', store.gitEnv) === integration) notes.push(...landCheckout({ store, host, integration }));
  } catch (err) {
    notes.push(`the context files of this merge weren't checked (${String(err.message).slice(0, 160)}): mirai docs merge again does it`);
  }
  return notes;
}
