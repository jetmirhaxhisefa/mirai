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
// - `test-change`: a test file that a landed normal-risk ticket of this epic added, or one the ticket's
//   `tests_change` names exactly, shown to you with its reason before you sign (F326); never one of those
//   that a landed high-risk ticket of this epic added or changed.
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

// What a start signature gives `ticket`: { seq, sha256, keyId, reasons, packages, likely, tests(),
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
    // The test files it covers: those the ticket names, and those this epic's landed normal-risk tickets
    // added, without any that a landed high-risk ticket touched (a merge of one that git can't read: none).
    tests() {
      const out = new Set(testsChange(mine[0].fm).map((t) => t.path));
      const locked = new Set();
      for (const e of events) {
        if (e.type !== 'mr_merged' || e.target !== 'epic' || !sameKey(e.epic ?? '', epic)) continue;
        const before = typeof e.merge_sha === 'string' ? commitOf(store.checkout, `${e.merge_sha}^1`, store.gitEnv) : null;
        const names = before && changedNames(store.checkout, before, e.merge_sha, store.gitEnv);
        if (!normal(e.ticket)) {
          if (!names) return new Set();
          for (const p of names) locked.add(p);
        } else for (const p of names || []) if (!has(store, before, p)) out.add(p);
      }
      return new Set([...out].filter((p) => !locked.has(p)));
    },
    existed: (path) => !plannedOn || !commitOf(store.checkout, plannedOn, store.gitEnv) || has(store, plannedOn, path),
  };
}
// A ticket's `tests_change`: [{ path, why }].
export const testsChange = (fm) => (Array.isArray(fm?.tests_change) ? fm.tests_change : []).map(String).filter((t) => t.includes(': ')).map((t) => ({ path: posix.normalize(t.slice(0, t.indexOf(': '))), why: t.slice(t.indexOf(': ') + 2).trim() }));

const has = (store, commit, path) => (lsTree(store.checkout, commit, path, store.gitEnv) ?? []).some((e) => e.path === path);

// Whether the signature covers one always-wait reason ({ code, items }), wholly. `items`: the plan's
// paths ({ path, change }) or packages behind it.
export function startCovers(start, { code, items = [] }) {
  if (!start || !START_REASONS.includes(code) || !start.reasons.includes(code) || !items.length) return false;
  if (code === 'dependency') return items.every((i) => start.packages.includes(i));
  if (code === 'test-change') {
    const tests = start.tests();
    return items.every((i) => tests.has(i));
  }
  return items.every(({ path, change }) => start.likely.includes(path) || (change === 'add' && !start.existed(path) && start.likely.some((l) => path.startsWith(`${l.replace(/\/+$/, '')}/`))));
}

// What the sitting shows before you sign, one line each. `tickets`: their frontmatter.
export function startOffer(tickets, sensitive) {
  const normal = tickets.filter((t) => t.risk !== 'high');
  const files = normal.flatMap((t) => {
    const paths = (Array.isArray(t.files_likely) ? t.files_likely : []).map(String).filter((p) => sensitive(p));
    return paths.length ? [`${t.id}: ${paths.join(', ')}`] : [];
  });
  const tests = normal.flatMap((t) => testsChange(t).map((x) => `${t.id} changes ${x.path}: ${x.why}`));
  const list = (head, lines) => (lines.length ? [`${head}:`, ...lines.map((l) => `      ${l}`)] : [`${head} (none here)`]);
  return [
    'the start signature (optional): once autonomy is on, MIRAI goes on without asking you again for the normal-risk tickets\' plans that change',
    ...list('  - the auth, permission, migration or secret files their files_likely name', files),
    '    (a migration that drops, renames or rewrites something still waits for you, once it is built)',
    ...list('  - a test this epic\'s own normal-risk tickets added, and these older tests', tests),
    '    (one that a high-risk ticket of this epic changes first still waits for you)',
    '  - the packages you list next',
    'High-risk tickets, protected paths, install scripts and everything else still wait.',
  ];
}
