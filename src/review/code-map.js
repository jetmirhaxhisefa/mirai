import { e2eRecords } from '../agent/e2e-records.js';
import { testRows } from '../agent/tdd.js';
import { isE2ePath } from '../config/e2e.js';
import { tableIn } from '../lint/checks.js';
import { readFrontmatter } from '../lint/frontmatter.js';
import { scanMarkdown } from '../lint/markdown.js';
import { isAncestor } from '../store/git.js';

// The changed files against the plan's Code map (unit 29d's flag, moved here by unit 56 so that
// `review-mr` and the MR description use one function: 56-36, 56-37). Plain reads, no host.

export const NOT_IN_MAP = 'not in the plan\'s Code map';
export const ONLY_READ = 'the plan only reads it';
// Unit 56 (56-37, F107): a file Ivy's e2e step wrote, said as hers instead of flagged.
export const E2E_FILE = 'Ivy\'s e2e test';

// The plan's Code map: [{ path, change }] (`add` | `change` | `read` | …), from its table.
export function codeMap(planText) {
  if (!planText) return [];
  let fm = null;
  try {
    fm = readFrontmatter(planText);
  } catch {
    fm = null;
  }
  const body = fm ? fm.body : planText;
  const t = tableIn({ scan: scanMarkdown(body, { firstLine: fm?.bodyLine ?? 1 }) }, 'Code map');
  return (t?.rows ?? []).map((r) => ({ path: (r.cells.path ?? '').trim(), change: (r.cells.change ?? '').trim().toLowerCase() })).filter((r) => r.path);
}

// Unit 56 (56-37): the files the ticket's e2e step committed, from its E2E records: each record
// with a commit at `head` or before it names its files. A Set, or null when no record names a
// commit (then any file under e2e_paths counts, the spec's fallback).
export function e2eCommitted(store, ticket, head) {
  let list = [];
  try {
    list = e2eRecords(store, ticket);
  } catch {
    return null;
  }
  const out = new Set();
  let any = false;
  for (const { record } of list) {
    if (typeof record?.commit !== 'string') continue;
    if (head && record.commit !== head && !isAncestor(store.checkout, record.commit, head, store.gitEnv)) continue;
    any = true;
    for (const f of record.files ?? []) if (typeof f === 'string') out.add(f.replace(/^\.\//, ''));
  }
  return any ? out : null;
}

// Each changed file against the plan: { path, change, flag, by? }. `flag` is NOT_IN_MAP or
// ONLY_READ, else null. Unit 56 (56-37, F107): on a ticket whose plan has an `e2e` row, a file
// under `[testing] e2e_paths` that the e2e step committed (`e2eFiles`; null: any such file) is
// `by: 'e2e'`, not flagged.
export function filesAgainstPlan({ files, planText, e2ePaths = [], e2eFiles = null }) {
  const map = codeMap(planText);
  const e2eRow = Boolean(planText) && testRows(planText).some((r) => r.kind === 'e2e');
  return files.map((p) => {
    const row = map.find((r) => r.path === p);
    if (!row && e2eRow && isE2ePath(e2ePaths, p) && (e2eFiles === null || e2eFiles.has(p))) return { path: p, change: null, flag: null, by: 'e2e' };
    return { path: p, change: row?.change ?? null, flag: !row ? NOT_IN_MAP : row.change === 'read' ? ONLY_READ : null };
  });
}
