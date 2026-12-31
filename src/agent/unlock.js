import { join } from 'node:path';

import { atomicWrite, ensurePrivateDir, readPrivateFile } from '../store/files.js';

// Unit 51f (pilot findings F61, F63): the two ways out of the red lock that need no re-plan.
// 1. A fix round that answers a blocking finding about a locked test file may change that file, in
//    that round and in the failing-test rounds that follow it until the checks are green. The floor
//    guard's other rules stay (no new skip or focus marker, no fewer tests, a test of the branch's
//    base still only grows), the plan's tests must still be there, and the change is recorded and
//    shown to the reviewer, in the MR description and in `mirai review-mr`.
// 2. The rows MIRAI confirmed red are remembered per ticket, so a re-plan on a branch that already
//    has the code isn't refused for a test that now passes.

const MAX_BYTES = 1024 * 1024;
const dirOf = (store, ticket) => join(store.dir, 'tickets', ticket);
const readList = (store, ticket, name, key) => {
  const text = readPrivateFile(join(dirOf(store, ticket), name), { optional: true, maxBytes: MAX_BYTES });
  if (text === null) return [];
  try {
    const v = JSON.parse(String(text))[key];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const writeList = (store, ticket, name, key, list) => {
  ensurePrivateDir(join(store.dir, 'tickets'));
  ensurePrivateDir(dirOf(store, ticket));
  atomicWrite(join(dirOf(store, ticket), name), `${JSON.stringify({ schema: 1, [key]: list }, null, 2)}\n`);
};

// The recorded changes to locked tests: [{ path, round, source, review, commit, findings: [{ id, claim }] }].
export const readUnlocks = (store, ticket) => readList(store, ticket, 'test-unlocks.json', 'unlocks');
export const addUnlocks = (store, ticket, entries) => {
  if (entries.length) writeList(store, ticket, 'test-unlocks.json', 'unlocks', [...readUnlocks(store, ticket), ...entries]);
};

// The rows confirmed red (or, characterization, passing) earlier on this ticket: [{ id, kind, level, commit }].
export const readConfirmedRed = (store, ticket) => readList(store, ticket, 'red-confirmed.json', 'rows');
export function addConfirmedRed(store, ticket, { commit, rows }) {
  const byId = new Map(readConfirmedRed(store, ticket).map((r) => [r.id, r]));
  for (const r of rows ?? []) if (r.verdict === 'ok' && r.kind === 'red' && !byId.has(r.id)) byId.set(r.id, { id: r.id, kind: r.kind, level: r.level, commit });
  if (byId.size) writeList(store, ticket, 'red-confirmed.json', 'rows', [...byId.values()]);
}

// F341: a rebase makes the branch's commits again, so the rows confirmed on it are on its new head. Else the
// next build finds their tests passing "before the code" and stops for you.
export function moveConfirmedRed(store, ticket, { onBranch, to }) {
  const rows = readConfirmedRed(store, ticket);
  if (rows.some((r) => onBranch(r.commit))) writeList(store, ticket, 'red-confirmed.json', 'rows', rows.map((r) => (onBranch(r.commit) ? { ...r, commit: to } : r)));
}

const named = (finding, path) => finding?.file === path || [finding?.claim, finding?.suggestion].some((t) => typeof t === 'string' && new RegExp(`(^|[^A-Za-z0-9_./-])${path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Za-z0-9_/-])`).test(t));

// What a round from `findings` may change of the red-locked files (`redFiles`): a file is unlocked
// only when a finding names it, as its `file` or by its full path in its claim or suggestion.
// `counts`: the last green run's test counts per level, which the round may not fall below.
// Returns { paths, findings, counts } or null.
export function unlockFor({ findings, redFiles, lastTests, source, review }) {
  const paths = [];
  const by = [];
  for (const path of redFiles ?? []) {
    const hits = (findings ?? []).filter((f) => named(f, path));
    if (!hits.length) continue;
    paths.push(path);
    for (const f of hits) if (!by.some((x) => x.id === f.id)) by.push({ id: String(f.id), claim: String(f.claim ?? '').replace(/\s+/g, ' ').slice(0, 300) });
  }
  if (!paths.length) return null;
  const counts = {};
  for (const r of lastTests?.runs ?? []) if (r.tests) counts[r.name] = { total: r.tests.total ?? 0, skipped: r.tests.skipped ?? 0 };
  return { paths, findings: by, counts, source, review: review ?? null };
}

// Levels that ran fewer tests, or skipped more, than before the round: [{ path, why }].
export function fewerTests(unlock, tests) {
  const stops = [];
  for (const run of tests?.runs ?? []) {
    const then = unlock.counts?.[run.name];
    if (!then || !run.tests) continue;
    if ((run.tests.total ?? 0) < then.total || (run.tests.skipped ?? 0) > then.skipped) {
      stops.push({ path: run.name, why: `fewer tests ran (${run.tests.total ?? 0} against ${then.total}) or more were skipped (${run.tests.skipped ?? 0} against ${then.skipped}) than before this round changed a locked test` });
    }
  }
  return stops;
}

// The plan's tests in a changed locked file are still there: each runs (passing or failing is the
// level run's word), none is gone, renamed or skipped.
export async function plannedTestsKept({ rows, paths, run, cwd, env, store, trust, signal = null }) {
  const stops = [];
  for (const row of rows ?? []) {
    const path = String(row.id).split('::')[0];
    if (!paths.includes(path)) continue;
    let result;
    try {
      result = await run({ cwd, env, name: row.level, ...(row.id.includes('::') ? { test: row.id } : { path }), store, trust, by: 'build', signal });
    } catch (err) {
      result = err.result ?? null;
    }
    const t = result?.tests;
    const gone = !t || (t.total ?? 0) - (t.skipped ?? 0) < 1 || (result.failing ?? []).some((f) => f.kind === 'not-found');
    if (gone) stops.push({ path, why: `the plan's test ${row.id} no longer runs (removed, renamed or skipped)` });
  }
  return stops;
}
