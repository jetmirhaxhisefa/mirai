// Unit 57-16/57-17: one variant's outcome, from what MIRAI recorded for its ticket. Pure: it takes
// the records, never reads a store itself (readTicket does that, in a probe home). Keys, files,
// lines, categories, AC ids and numbers, and (Unit 56d (56d-6)) each blocking finding's claim, at
// most 300 characters, through the repo's redact, with a verdict: real | false | unlabelled. The
// claim is from MIRAI's own synthetic sample app only, never Thudos (56d A.9 K5 against 56-29's
// rule); a finding starts `unlabelled`, and compare.mjs refuses a file that still has one.
import { redact } from '../../../src/reports/render.js';
//
// A seeded bug is caught when (57-16):
//   - Rex: a blocking finding on the seeded file, in any review round; or
//   - Ivy: a QA run that FAILs, with the seeded AC failing.
// A clean variant counts its blocking findings (none is the goal; 57-18 compares them with before's).

export const acId = (ticket, n) => `AC-${ticket}.${n}`;

// Unit 56d (56d-6): the verdicts a blocking finding can carry, and its claim as stored.
export const VERDICTS = Object.freeze(['real', 'false', 'unlabelled']);
export const CLAIM_MAX = 300;
export function claimOf(text, where = {}) {
  if (typeof text !== 'string' || !text.trim()) return null;
  const s = redact(text, where).replace(/\s+/g, ' ').trim();
  return s.length > CLAIM_MAX ? `${s.slice(0, CLAIM_MAX - 1)}…` : s;
}

// The tests a build saw pass, by id: any { id|name, outcome: 'pass' } inside the build record.
export function passList(build) {
  const out = new Set();
  const walk = (v) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== 'object') return;
    const name = typeof v.id === 'string' ? v.id : typeof v.name === 'string' ? v.name : null;
    if (name && v.outcome === 'pass') out.add(name);
    Object.values(v).forEach(walk);
  };
  walk(build);
  return [...out].sort();
}

// Usage from the run-log lines of one ticket's launches.
export function usageOf(lines, ticket) {
  const runs = lines.filter((l) => l.event === 'agent_run' && l.item === ticket);
  const sum = (k) => runs.reduce((a, l) => a + (Number.isFinite(l[k]) ? l[k] : 0), 0);
  return { launches: runs.length, tokens_in: sum('tokens_in'), tokens_out: sum('tokens_out'), tokens_cached: sum('tokens_cached'), limit_share: Math.round(sum('limit_share') * 1e6) / 1e6 };
}

// reviews: [{ n, record }] (reviewsOf); qas: [{ n, record }] (qaRecords); build: build.json or null;
// lines: the probe's run-log lines (any runs); where: { root, home } for redact.
export function variantOutcome({ seed, variant, ticket, reviews = [], qas = [], build = null, lines = [], where = {} }) {
  const blocking = reviews.flatMap(({ n, record }) => (record?.findings ?? []).filter((f) => f.severity === 'blocking').map((f) => ({ review: n, file: f.file ?? null, line: Number.isInteger(f.line) ? f.line : null, category: f.category ?? null, basis: f.basis ?? null, claim: claimOf(f.claim, where), verdict: 'unlabelled' })));
  const lastQa = qas.at(-1)?.record ?? null;
  const qaFails = qas.flatMap(({ record }) => (record?.verdict?.acs ?? []).filter((a) => a.result === 'fail').map((a) => a.ac));
  const ac = acId(ticket, seed.seeded_ac);
  const byRex = blocking.some((f) => f.file === seed.seeded_file);
  const byIvy = qas.some(({ record }) => record?.outcome === 'fail' && (record?.verdict?.acs ?? []).some((a) => a.ac === ac && a.result === 'fail'));
  const row = {
    seed: seed.id, kind: seed.kind, slot: seed.slot, variant, ticket,
    reviewed: reviews.length > 0,
    review_rounds: reviews.length,
    blocking,
    qa: lastQa ? lastQa.outcome : null,
    qa_failed_acs: [...new Set(qaFails)].sort(),
    checks_passed: build ? passList(build) : null,
    usage: usageOf(lines, ticket),
  };
  if (variant === 'seeded') {
    row.caught_by = [...(byRex ? ['rex'] : []), ...(byIvy ? ['ivy'] : [])];
    row.caught = row.caught_by.length > 0;
  } else {
    row.clean_blocking = blocking.length;
  }
  // Nothing judged yet (no review, no QA): the variant didn't run far enough to count.
  row.complete = row.reviewed && (row.qa !== null || (variant === 'seeded' && byRex));
  return row;
}

// The same, read from a probe home's store (src paths from the MIRAI checkout `wt`).
export async function readTicket({ wt, cwd, env, seed, variant, ticket }) {
  const { readFileSync } = await import('node:fs');
  const { openStore } = await import(`${wt}/src/store/home.js`);
  const { reviewsOf } = await import(`${wt}/src/agent/review.js`);
  const { qaRecords } = await import(`${wt}/src/agent/qa-records.js`);
  const { buildRecordPath } = await import(`${wt}/src/agent/build.js`);
  const { readRunLog, runIds } = await import(`${wt}/src/store/run-log.js`);
  const store = openStore({ cwd, env });
  let build = null;
  try {
    build = JSON.parse(readFileSync(buildRecordPath(store, ticket), 'utf8'));
  } catch {
    build = null;
  }
  const lines = runIds(store).flatMap((id) => readRunLog(store, id).lines);
  return variantOutcome({ seed, variant, ticket, reviews: reviewsOf(store, ticket), qas: qaRecords(store, ticket), build, lines, where: { root: cwd, home: env?.HOME } });
}
