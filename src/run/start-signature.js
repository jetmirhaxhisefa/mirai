import { posix } from 'node:path';

import { documentsAt } from '../agent/inputs.js';
import { parseToml } from '../config/toml.js';
import { sameKey } from '../lint/checks.js';
import { contentHash } from '../sign/sign.js';
import { changedNames, commitOf, fileAt, lsTree } from '../store/git.js';
import { integrationRef } from '../sign/keys.js';
import { optInHash, optInOk, PROJECT_CONFIG_PATH } from './autonomy.js';

// Unit 58j (T2, Jet's Q-1 A and Q-2 A): the start signature. In the sitting you may sign, with the set,
// that MIRAI goes on without asking you again for three of the always-wait reasons, on this epic's
// normal-risk tickets and within limits a script checks:
// - `sensitive-path`: files the ticket's `files_likely` names exactly; a folder there covers only files
//   the plan adds and that weren't in the code it was planned on. The built migration is read again
//   (src/agent/migrations.js).
// - `test-change`: only a test file that a landed normal-risk ticket of this epic added.
// - `dependency`: exactly the packages, with their versions, listed in the sitting.
// It is an `autonomy_set` line with `epic`: your key's, for the tickets as they were then (their
// hashes). It ends when the epic is merged, when you withdraw it (`mirai autonomous off <EPIC>`), and
// for a ticket edited later. Your standing opt-in and the project's autonomous_allowed are still needed.

export const START_REASONS = Object.freeze(['sensitive-path', 'test-change', 'dependency']);

// The latest start signature line of an epic, or null.
export const startLineOf = (events, epic) => events.filter((e) => e.type === 'autonomy_set' && e.epic !== undefined && sameKey(e.epic, epic)).at(-1) ?? null;

// The project's documents on the integration branch, with no trust root needed: an approval is checked
// again in places that have none.
function ticketsNow(store) {
  const ref = integrationRef(store.checkout, store.branch, store.gitEnv);
  if (!ref) return [];
  let root = 'docs/mirai';
  try {
    root = parseToml(fileAt(store.checkout, ref, PROJECT_CONFIG_PATH, store.gitEnv) ?? '', { source: PROJECT_CONFIG_PATH }).docs?.root ?? root;
  } catch {
    // the default folder
  }
  return documentsAt(store.checkout, integrationRef(store.checkout, store.branch, store.gitEnv), root, store.gitEnv).filter((d) => ['story', 'bug'].includes(d.fm?.type) && typeof d.fm.id === 'string');
}

// One ticket's file on the integration branch, or null.
export function ticketDocNow(store, ticket) {
  const hits = ticketsNow(store).filter((d) => sameKey(d.fm.id, ticket));
  return hits.length === 1 ? hits[0] : null;
}

// What a start signature gives `ticket`: { seq, sha256, keyId, reasons, packages, likely, addedTests,
// existed(path) }, or null: none, ended, not yours, edited since, or a high-risk ticket.
// `plannedOn`: the commit the plan was written on (plan-decisions.json).
export function startFor({ store, keys, events, ticket, plannedOn = null }) {
  if (!events.some((e) => e.type === 'autonomy_set' && e.epic !== undefined)) return null;
  const docs = ticketsNow(store);
  const mine = docs.filter((d) => sameKey(d.fm.id, ticket));
  const epic = mine.length === 1 && typeof mine[0].fm.epic === 'string' ? mine[0].fm.epic : null;
  if (!epic || mine[0].fm.risk === 'high') return null;
  const line = startLineOf(events, epic);
  if (!line || !optInOk(line, { keys, store }).ok) return null;
  if (events.some((e) => e.type === 'epic_merged' && sameKey(e.epic, epic))) return null;
  const signed = (line.tickets ?? []).find((t) => sameKey(t.ticket, ticket));
  if (!signed || signed.content_hash !== contentHash(mine[0].bytes ?? Buffer.from(mine[0].text))) return null;
  const normal = (key) => docs.some((d) => sameKey(d.fm.id, key) && sameKey(d.fm.epic ?? '', epic) && d.fm.risk !== 'high');
  return {
    seq: line.seq, sha256: optInHash(line), keyId: line.signature.key_id, reasons: line.reasons ?? [], packages: line.packages ?? [],
    likely: (Array.isArray(mine[0].fm.files_likely) ? mine[0].fm.files_likely : []).map((p) => posix.normalize(String(p).replace(/^\.\//, ''))),
    // The files this epic's landed normal-risk tickets added, from the merges MIRAI made.
    addedTests() {
      const out = new Set();
      for (const e of events) {
        if (e.type !== 'mr_merged' || e.target !== 'epic' || !sameKey(e.epic ?? '', epic) || typeof e.merge_sha !== 'string' || !normal(e.ticket)) continue;
        const before = commitOf(store.checkout, `${e.merge_sha}^1`, store.gitEnv);
        for (const p of (before && changedNames(store.checkout, before, e.merge_sha, store.gitEnv)) || []) if (!has(store, before, p)) out.add(p);
      }
      return out;
    },
    existed: (path) => !plannedOn || !commitOf(store.checkout, plannedOn, store.gitEnv) || has(store, plannedOn, path),
  };
}
const has = (store, commit, path) => (lsTree(store.checkout, commit, path, store.gitEnv) ?? []).some((e) => e.path === path);

// Whether the signature covers one always-wait reason ({ code, items }), wholly. `items`: the plan's
// paths ({ path, change }) or packages behind it.
export function startCovers(start, { code, items = [] }) {
  if (!start || !START_REASONS.includes(code) || !start.reasons.includes(code) || !items.length) return false;
  if (code === 'dependency') return items.every((i) => start.packages.includes(i));
  if (code === 'test-change') {
    const added = start.addedTests();
    return items.every((i) => added.has(i));
  }
  return items.every(({ path, change }) => start.likely.includes(path) || (change === 'add' && !start.existed(path) && start.likely.some((l) => path.startsWith(`${l.replace(/\/+$/, '')}/`))));
}

// What the sitting shows before you sign: what these tickets' files would make wait. One line each.
export function startOffer(tickets, sensitive) {
  return tickets.filter((t) => t.risk !== 'high').flatMap((t) => {
    const paths = t.likely.filter((p) => sensitive(p));
    return paths.length ? [`${t.id}: ${paths.join(', ')}`] : [];
  });
}
