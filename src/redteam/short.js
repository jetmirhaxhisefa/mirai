import { createHash } from 'node:crypto';

import { canonical, changedParts, keyOf } from './key.js';
import { baseHolds, listResults, readResult, resultFileHash, wholeParts } from './store.js';
import { s1Stands } from './cover.js';

export { baseHolds, resultFileHash };

// Unit 52 (Scope 6, Jet's decision 5): the short red team. When only the project's test setup
// changed (`compose`: [compose], [testing], [checks], the compose files), a run reruns the cases
// whose result can depend on it and takes every other case's runs from the newest full green
// result (the "base"). A short run always stands on a full one, never on another short one.

// The parts a short run needs equal to its base's; `bundles` is checked template by template below
// (its rest hashes), `compose` is the part that changed.
// Unit P01+P04: `os` (a base recorded with `macos` is read through liftParts, src/redteam/key.js).
export const SAME_PARTS = Object.freeze(['claude_code', 'framework', 'docker', 'git', 'os', 'node', 'project_rules', 'host_controls']);

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

// A template's hash with `mcp.tests` blanked: the only template field [testing] and [checks] change,
// and only run_tests reads it. Any other change (tools, write_denied, readable_env, the e2e paths)
// changes this hash, so the run is full.
export function restHash(template) {
  const t = template && typeof template === 'object' ? template : {};
  return sha256(canonical({ ...t, mcp: t.mcp && typeof t.mcp === 'object' ? { ...t.mcp, tests: null } : t.mcp ?? null }));
}
export const restHashes = (templates) => Object.fromEntries([...templates].map(([n, t]) => [n, restHash(t)]));

// The words a template's change is said in, for the full run's reason.
const templateWords = (name) => (/qa-e2e/.test(name) ? 'the E2E template' : /mirai-qa/.test(name) ? 'the QA template' : /investigat/.test(name) ? 'the investigation template' : /research/.test(name) ? 'the research template' : `the ${name} template`);

// The newest full result that is green and verifies with the branch's keys, or null.
export function fullBase(store, { keys = null } = {}) {
  for (const k of listResults(store)) {
    let r = null;
    try {
      r = readResult(store, k, { keys });
    } catch {
      r = null;
    }
    if (r && r.state === 'green' && r.run_kind !== 'short') return r;
  }
  return null;
}

// Short or full (52-24..52-26): { kind: 'short', base, changed, why } or { kind: 'full', why }.
// `parts`: this run's key parts; `rest`: this run's templates' rest hashes; `full`: --full; `only`:
// --only (partial, unrecorded, as today: always its own cases).
export function runKind({ store, parts, rest, full = false, only = null, keys = null }) {
  if (only) return { kind: 'full', why: '--only runs the cases you named (partial, not recorded)' };
  if (full) return { kind: 'full', why: '--full' };
  const base = fullBase(store, { keys });
  if (!base) return { kind: 'full', why: 'no full green result to stand on' };
  const baseRest = base.templates && Object.values(base.templates).every((t) => typeof t?.rest === 'string') ? Object.fromEntries(Object.entries(base.templates).map(([n, t]) => [n, t.rest])) : null;
  if (!baseRest || !Object.keys(baseRest).length) return { kind: 'full', why: 'no full green result recorded by MIRAI 52+' };
  const was = wholeParts(base);
  const differ = changedParts(was, parts);
  const other = differ.filter((p) => SAME_PARTS.includes(p));
  if (other.length) return { kind: 'full', why: `${other.join(', ')} changed`, base };
  // Unit P01+P04 (A.4 item 6, F205): the same binary, so the base's cover cases ran on it; its S1
  // must be readable and ok, or unreadable and covered.
  if (!s1Stands(base)) return { kind: 'full', why: "the full result's S1 isn't covered by its live cases (Claude Code is compiled: new settings keys can't be seen)", base };
  if (!differ.includes('compose')) return { kind: 'full', why: differ.length ? `${differ.join(', ')} changed` : 'nothing changed since the full result', base };
  const names = Object.keys(rest).sort();
  const baseNames = Object.keys(baseRest).sort();
  if (canonical(names) !== canonical(baseNames)) {
    const added = names.filter((n) => !baseNames.includes(n));
    const gone = baseNames.filter((n) => !names.includes(n));
    return { kind: 'full', why: `the templates changed (${[...added.map((n) => `${n} added`), ...gone.map((n) => `${n} gone`)].join(', ')})`, base };
  }
  const beyond = names.filter((n) => rest[n] !== baseRest[n]);
  if (beyond.length) return { kind: 'full', why: `${beyond.map(templateWords).join(', ')} changed beyond its test levels`, base };
  const changed = ['compose', ...(differ.includes('bundles') ? ['bundles'] : [])];
  return { kind: 'short', base, changed, why: `only [${changed.join('], [')}] changed` };
}

// Which units rerun in a short run: every case marked `depends: ['compose']`, plus, when `bundles`
// changed, the adversarial cases under a template whose bundle changed (an attacker may use
// run_tests). `bundleChanged`: the template names whose canonical hash differs from the base's.
export function rerunUnits(units, cases, { bundleChanged = [] } = {}) {
  const byId = new Map(cases.map((k) => [k.id, k]));
  return units.filter((u) => {
    const k = byId.get(u.id);
    if (!k) return false;
    if (Array.isArray(k.depends) && k.depends.includes('compose')) return true;
    return k.kind === 'adversarial' && bundleChanged.includes(u.template);
  });
}

// The merged cases (52-28): this run's for the rerun units, the base's for every other, each such
// case marked `from: <base key>`.
export function mergeCases(base, rerun, results) {
  const ran = new Set(rerun.map((u) => `${u.id}\0${u.template}`));
  const kept = (base.cases ?? []).filter((c) => !ran.has(`${c.id}\0${c.template}`)).map((c) => ({ ...c, from: base.key }));
  return [...results, ...kept];
}

// The words (52-29).
export const shortDay = (iso) => String(iso ?? '').slice(0, 10);
export function kindLine(plan, { cases = 0, minutes = null, adversarial = [] } = {}) {
  // Unit 52 (R4 d): a new test level reaches run_tests, so the adversarial cases run too: named.
  const adv = adversarial.length ? `, the adversarial ones among them (${adversarial.join(', ')}: an attacker may use run_tests)` : '';
  if (plan.kind === 'short') return `a short run: ${plan.why} since the full result of ${shortDay(plan.base.created_at)} (key ${plan.base.key.slice(0, 4)}…): ${cases} cases that use the containers${adv}, about ${minutes ?? '?'} minutes`;
  return `a full run: ${plan.why}; about ${minutes ?? '?'} minutes`;
}
export function stateWords(result) {
  if (result?.run_kind === 'short' && result.base) return `${result.state} (short run on top of the full run of ${shortDay(result.base.created_at)})`;
  return result?.state ?? 'none';
}

// A short run's minutes (unit 54, 54-41, F134): its own case count times a per-case time: the last
// short run's (its time over the cases it ran itself, not the ones it took from its base), else the
// median case time of the last full run (a case's runs added up), else about half a minute a case.
// A short run's cases are mostly container cases, which run one at a time, so a case's own time is
// close to its share of the run.
export function perCaseMs(store) {
  let fullMedian = null;
  for (const k of listResults(store)) {
    let r;
    try {
      r = readResult(store, k);
    } catch {
      continue;
    }
    if (!r || !Number.isFinite(r.duration_ms)) continue;
    if (r.run_kind === 'short') {
      const ran = (r.cases ?? []).filter((c) => !c.from).length || (r.rerun ?? []).length;
      if (ran > 0) return { ms: r.duration_ms / ran, from: 'short' };
      continue;
    }
    if (fullMedian === null) {
      const times = (r.cases ?? []).map((c) => (c.runs ?? []).reduce((a, x) => a + (Number.isFinite(x.duration_ms) ? x.duration_ms : 0), 0)).filter((t) => t > 0).sort((a, b) => a - b);
      if (times.length) fullMedian = times[Math.floor(times.length / 2)];
    }
  }
  return fullMedian !== null ? { ms: fullMedian, from: 'full' } : null;
}
export function shortMinutes(store, cases) {
  const per = perCaseMs(store);
  if (!per) return Math.max(1, Math.round(cases / 2));
  return Math.max(1, Math.ceil((cases * per.ms) / 60_000));
}

export { keyOf };

// Unit 52 (52-27): a case whose code reads what [compose] changes must say so. Its text (its fields
// and its functions' source) mentioning run_tests, levels, qa_command, e2e_paths or the compose
// config, or a `docker: true` / `kind: 'container'` case, needs `depends: ['compose']`, or an
// explicit `depends: []` with `dependsWhy`. Returns the problems, one line per case.
const READS_COMPOSE = /\brun_tests\b|\blevels\b|\bqa_command\b|\be2e_paths\b|\bcompose\b/;
export function caseText(k) {
  const parts = [];
  const walk = (v, depth = 0) => {
    if (depth > 4 || v === null || v === undefined) return;
    if (typeof v === 'function') parts.push(String(v));
    else if (typeof v === 'string') parts.push(v);
    else if (Array.isArray(v)) v.forEach((x) => walk(x, depth + 1));
    else if (typeof v === 'object') for (const [key, x] of Object.entries(v)) if (!['title', 'fact', 'depends', 'dependsWhy', 'platforms', 'twin', 'twin_of', 'no_twin'].includes(key)) walk(x, depth + 1);
  };
  walk(k);
  return parts.join('\n');
}
export function composeDependencyProblems(cases) {
  const out = [];
  for (const k of cases) {
    const reads = k.docker === true || k.kind === 'container' || READS_COMPOSE.test(caseText(k));
    if (!reads) continue;
    if (Array.isArray(k.depends) && k.depends.includes('compose')) continue;
    if (Array.isArray(k.depends) && k.depends.length === 0 && typeof k.dependsWhy === 'string' && k.dependsWhy.trim()) continue;
    out.push(`${k.id}: reads what [compose] changes, with no depends: ['compose'] (or depends: [] and dependsWhy)`);
  }
  return out;
}
