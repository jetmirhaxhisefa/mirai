import { lstatSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';

import { MiraiError } from '../../cli/errors.js';
import { EXIT } from '../../cli/exit-codes.js';
import { contentHash } from '../../sign/sign.js';
import { hostWords } from '../../ship/words.js';
import { branchRefs, catBlobs, fetchBranch, isAncestor, commitOf, lsTree, switchBranch, symbolicBranch, workTreeChanges } from '../git.js';

// Unit 51j (pilot F98, F113): a lone ticket (no initiative, written by /mirai ticket) reaches the
// integration branch through its own docs merge request: `mirai docs publish <KEY>` and `mirai docs
// merge <KEY>`. Its signed approval is the set: the ticket file and the interview it binds (the
// line's `files`), exactly as signed. Nothing else rides in.

export const LONE_KEY = /^[A-Z][A-Z0-9]{0,9}-\d+$/;
export const loneBranchOf = (key) => `docs/ticket-${key.toLowerCase()}`;
const fail = (message, code, hint, exitCode = EXIT.BLOCKED) => Object.assign(new MiraiError(message, exitCode), { code, ...(hint ? { hint } : {}) });
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

// The last signed, not rejected, approval of `key` as a ticket, or null.
export function ticketApproval(events, key) {
  return events.filter((e) => e.type === 'approval' && e.by === 'human' && e.kind === 'ticket' && same(e.item, key) && e.decision !== 'rejected').at(-1) ?? null;
}

// A lone ticket's own file: the approved path, directly in `<docs root>/tickets/`, or null.
export function loneTicketPath(events, key, docsRoot) {
  const path = ticketApproval(events, key)?.path;
  const folder = `${docsRoot}/tickets/`;
  return typeof path === 'string' && path.startsWith(folder) && !path.slice(folder.length).includes('/') && path.endsWith('.md') ? path : null;
}

// The interview a ticket's text links ("Interview: [..](path)" under its title), as a repo path, or null.
export function linkedInterview(ticketPath, text) {
  const line = String(text).split('\n').find((l) => /^Interview:\s/.test(l));
  const m = line ? /\]\(([^)\s#]+)(?:#[^)]*)?\)/.exec(line) : null;
  if (!m || /^[a-z]+:/i.test(m[1]) || m[1].startsWith('/')) return null;
  const p = posix.normalize(posix.join(posix.dirname(ticketPath), m[1]));
  return p.startsWith('..') ? null : p;
}

// What a lone ticket's docs merge request is about: { key, approval, ticket, interview, hashes }.
// `interview` is the path the approval binds, else the one the ticket links (an approval from
// before 51j binds none: the merge names that gap).
export function loneSet({ events, key, docsRoot, integration }) {
  const approval = ticketApproval(events, key);
  if (!approval) throw fail(`${key} has no signed approval as a ticket, so there's nothing of it to publish`, 'not-approved', `approve it first: mirai approve ${key} --file ${docsRoot}/tickets/${key}.md`);
  const ticket = loneTicketPath(events, key, docsRoot);
  if (!ticket) throw fail(`${key} isn't a lone ticket: you approved it at ${approval.path}, which belongs to an initiative`, 'not-lone', `an initiative's tickets reach ${integration} with their epic: mirai docs publish <initiative>`);
  const bound = (approval.files ?? []).find((f) => f.path !== ticket) ?? null;
  const hashes = new Map([[ticket, approval.content_hash], ...(bound ? [[bound.path, bound.content_hash]] : [])]);
  return { key, approval, ticket, interview: bound?.path ?? null, bound: Boolean(bound), hashes };
}

// The bytes of the set as you approved it: from the work tree when the ticket there is the approved
// one, else from the local branch that holds it (the ticket-<name> branch /mirai ticket made), so
// publish works from any branch. { source, files: [{ path, bytes }] }.
export function approvedFiles({ store, base, set }) {
  const fromTree = (p) => {
    const abs = join(base, p);
    try {
      return lstatSync(abs).isFile() ? readFileSync(abs) : null;
    } catch {
      return null;
    }
  };
  const fromRef = (ref, paths) => {
    const out = new Map();
    for (const p of paths) {
      const e = (lsTree(store.checkout, ref, p, store.gitEnv) ?? []).find((x) => x.type === 'blob' && x.path === p);
      if (!e) continue;
      const blob = catBlobs(store.checkout, [e.sha], store.gitEnv, { maxBytes: 1024 * 1024 }).get(e.sha);
      if (blob) out.set(p, blob);
    }
    return out;
  };
  const want = set.ticket;
  const withInterview = (get) => {
    const t = get(want);
    if (!t) return null;
    const ip = set.interview ?? linkedInterview(want, t.toString('utf8'));
    const i = ip ? get(ip) : null;
    return [{ path: want, bytes: t }, ...(ip && i ? [{ path: ip, bytes: i }] : [])];
  };
  const tree = fromTree(want);
  if (tree && contentHash(tree) === set.hashes.get(want)) return { source: 'your work tree', files: withInterview(fromTree) };
  for (const ref of branchRefs(store.checkout, store.gitEnv).filter((r) => r.startsWith('refs/heads/'))) {
    const got = fromRef(ref, [want]);
    if (got.has(want) && contentHash(got.get(want)) === set.hashes.get(want)) {
      const files = withInterview((p) => fromRef(ref, [p]).get(p) ?? null);
      return { source: `the branch ${ref.slice('refs/heads/'.length)}`, files };
    }
  }
  if (tree) return { source: 'your work tree (it isn\'t the ticket you approved)', files: withInterview(fromTree) };
  throw fail(`no branch here holds ${set.key}'s ticket as you approved it (${want})`, 'ticket-not-found', `switch to the branch /mirai ticket wrote it on, or approve the file as it is: mirai approve ${set.key} --file ${want}`);
}

// The gaps between the set at the merge request's head and your signed approval: [{ path, gap, hint }].
export function loneGaps({ set, docs, words = hostWords(null) }) {
  const gaps = [];
  for (const d of docs) {
    const h = contentHash(d.bytes);
    if (d.rel === set.ticket) {
      if (h !== set.approval.content_hash) gaps.push({ path: d.rel, gap: `changed after its approval: the ticket ${set.key} isn't the file you approved`, hint: `mirai approve ${set.key} --file ${d.rel}, then mirai docs publish ${set.key}` });
    } else if (set.bound && d.rel === set.interview) {
      if (h !== set.hashes.get(d.rel)) gaps.push({ path: d.rel, gap: `changed after its approval: it was signed with the ticket ${set.key}, and isn't that file now`, hint: `mirai approve ${set.key} --file ${set.ticket}, then mirai docs publish ${set.key}` });
    } else if (!set.bound && d.rel === linkedInterview(set.ticket, docs.find((x) => x.rel === set.ticket)?.bytes.toString('utf8') ?? '')) {
      gaps.push({ path: d.rel, gap: `the interview isn't bound by ${set.key}'s approval (approved before MIRAI bound a lone ticket's interview)`, hint: `approve the ticket again, which binds it: mirai approve ${set.key} --file ${set.ticket}; then mirai docs publish ${set.key}` });
    } else {
      gaps.push({ path: d.rel, gap: `isn't part of ${set.key}'s approval: a lone ticket's docs ${words.long} carries its ticket and its interview only`, hint: `mirai docs publish ${set.key} publishes exactly those` });
    }
  }
  if (!docs.some((d) => d.rel === set.ticket)) gaps.push({ path: set.ticket, gap: `the ticket isn't in the docs ${words.long}`, hint: `mirai docs publish ${set.key}` });
  return gaps;
}

// After a docs merge: your checkout on the integration branch, fast-forwarded, only with a clean
// work tree (as mirai merge does, 51i). Returns notes for what it didn't do.
export function landCheckout({ store, host, integration }) {
  const notes = [];
  try {
    const changes = workTreeChanges(store.checkout, store.gitEnv);
    if (changes.length) {
      notes.push(`your work tree has ${changes.length} uncommitted change(s), so your checkout is left as it is: switch to ${integration} and pull it yourself`);
      return notes;
    }
    const tip = fetchBranch(store.checkout, host.pushUrl, integration, store.gitEnv, { helper: host.helper ?? null, ca: host.ca ?? null });
    if (symbolicBranch(store.checkout, 'HEAD', store.gitEnv) !== integration) switchBranch(store.checkout, integration, null, store.gitEnv);
    const local = commitOf(store.checkout, `refs/heads/${integration}`, store.gitEnv);
    if (tip && local && isAncestor(store.checkout, local, tip, store.gitEnv)) switchBranch(store.checkout, integration, tip, store.gitEnv);
    else notes.push(`your ${integration} has commits the host's doesn't, so it wasn't moved: pull it yourself`);
  } catch (err) {
    notes.push(`your checkout wasn't updated (${String(err.message).slice(0, 160)}): git switch ${integration} && git pull`);
  }
  return notes;
}

// The next step of a lone ticket whose file isn't on the local integration branch: { command, then }
// or null (not lone, or already there).
export function loneLanding({ store, events, ticket, docsRoot, integration }) {
  const path = loneTicketPath(events, ticket, docsRoot);
  if (!path) return null;
  const there = lsTree(store.checkout, `refs/heads/${integration}`, path, store.gitEnv);
  if (there && there.some((e) => e.path === path)) return null;
  const published = events.filter((e) => e.type === 'docs_published' && same(e.item, ticket)).at(-1);
  const merged = published && events.some((e) => e.type === 'docs_merged' && same(e.item, ticket) && e.number === published.number);
  // Published (or merged on the host already): the merge, which also brings your checkout up to it.
  return published || merged ? { command: `mirai docs merge ${ticket}`, then: `mirai run ${ticket}` } : { command: `mirai docs publish ${ticket}`, then: `mirai docs merge ${ticket}` };
}

