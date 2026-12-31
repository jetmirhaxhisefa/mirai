import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseJsonStrict } from '../findings/schema.js';
import { readFrontmatter } from '../lint/frontmatter.js';
import { noTestRows, testRows } from '../agent/tdd.js';
import { ticketTypeNamed } from '../tickets/types.js';
import { verifySigned } from '../sign/sign.js';
import { resultContext } from '../tests/run.js';

// `mirai trace <ticket>`, the code's scope (unit 43; Jet's decisions 1–4, 2026-11-21). Every
// acceptance criterion of the ticket (AC-<ticket>.n) has a test that ran and passed in the gate's
// own run, named with its ID (decision 2); an `e2e: true` ticket also has a passing test named
// with its journey (J-n) and an AC ID; each row of the plan's test list is a test in the results,
// named with its AC. Read from the gate's results (the signed result and its cases.json, whose
// hash the result holds), never from the work tree. No model runs.
//
// `tests: optional` drops the test link, but then QA evidence is needed (decision 3): unit 50 (Ivy)
// gives it, as an AC that passed in a QA run of this code (`qa`, src/agent/qa.js qaPassOf). The ticket's behaviour comes from its `runs_as` (its
// ticket_type's, or its document type's), never a type's name: an investigation has no code scope.

export const QA_NONE = 'no QA pass of this code';
// Who writes the E2E test (unit 51): the QA agent's E2E step, by its id (trace runs in MIRAI's MCP
// server and reads no registry for personas).
const e2eAuthor = 'mirai-qa-e2e';
export const QA_NEEDED = 'QA evidence is needed: no QA pass of this code for it';
const qaState = (qa) => (qa ? `pass (QA run ${qa.n} at ${String(qa.commit).slice(0, 7)})` : QA_NONE);
const ID = String.raw`(?:AC-[A-Za-z0-9][A-Za-z0-9._-]{0,63}?\.[0-9]+|J-[0-9]+)`;
// A name that starts with one ID or a list of them, then a colon: "AC-53.2: …", "AC-53.2, AC-53.3: …",
// "J-1, AC-53.1: …".
const LEADING = new RegExp(`^\\s*(${ID}(?:\\s*,\\s*${ID})*)\\s*:`);
const RUNS_AS_OF_DOC = Object.freeze({ story: 'change', bug: 'bug', investigation: 'investigation' });
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// An ID as a method name spells it (P1's finding, 2026-11-25): lower case, every run of other
// characters one underscore. AC-SAMPLE-1.2 → ac_sample_1_2; J-1 → j_1.
export const snakeId = (id) => String(id).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

// The IDs a test's name starts with: [] when it starts with none.
// - A free name (Vitest, Playwright, Pest): the ID or a list of them, then a colon, "AC-53.2: …",
//   "AC-53.2, AC-53.3: …", "J-1, AC-53.1: …". A runner that prefixes the name with its describe
//   blocks ("Reminders › AC-53.2: …", "file > AC-53.2: …") is read at its last part.
// - A method name (PHPUnit: its JUnit report names a test by its method, never by its TestDox text):
//   the method starts with the IDs in snake case, after an optional `test_`, each followed by `_`
//   (or `_and_`) or the end: `test_ac_sample_1_2_a_day_is_sent_once`,
//   `test_ac_sample_1_2_and_ac_sample_1_3_…`. Only `candidates` are read this way (the ticket's own
//   ACs, the ACs its plan names, the journeys), so `ac_sample_1_1` is never read as AC-SAMPLE-1.12.
export function namedIds(name, candidates = []) {
  const text = String(name ?? '');
  const parts = [text, text.split(/\s+(?:›|>)\s+/).at(-1)];
  for (const p of parts) {
    const m = LEADING.exec(p);
    if (m) return m[1].split(',').map((x) => x.trim());
  }
  if (!candidates.length || !/^[A-Za-z0-9_]+$/.test(text)) return [];
  const snakes = [...new Set(candidates)].map((id) => [snakeId(id), id]).sort((a, b) => b[0].length - a[0].length);
  let rest = text.toLowerCase().replace(/^test_?/, '');
  const out = [];
  for (;;) {
    const hit = snakes.find(([s]) => rest === s || rest.startsWith(`${s}_`));
    if (!hit) break;
    out.push(hit[1]);
    rest = rest.slice(hit[0].length).replace(/^_(?:and_)?/, '');
  }
  return out;
}

// The ticket's behaviour: its ticket_type's runs_as when the project names one, else its document type's.
export function runsAsOf(fm, config = null) {
  const t = ticketTypeNamed(config, fm?.ticket_type);
  return t?.runs_as ?? RUNS_AS_OF_DOC[fm?.type] ?? 'change';
}

// The ticket's own ACs (AC-<key>.n, bullets in its body), in order.
export function ownAcs(ticket) {
  const id = String(ticket.fm?.id ?? '');
  const re = new RegExp(`^\\s*[-*+]\\s+(?:\\*\\*)?(AC-${escapeRe(id)}\\.[0-9]+)\\b`, 'gim');
  const out = [];
  for (const m of String(ticket.text ?? '').matchAll(re)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

// The journeys a ticket names (J-n in its text) that journeys.md defines; with none named, every
// journey journeys.md defines (the ticket's e2e test names the one it changes).
export function journeysOf(ticketText, journeysText) {
  const defined = [...String(journeysText ?? '').matchAll(/^ {0,3}###[ \t]+(J-[0-9]+)\b/gm)].map((m) => m[1]);
  const named = [...new Set([...String(ticketText ?? '').matchAll(/(?<![A-Za-z0-9-])(J-[0-9]+)(?![0-9])/g)].map((m) => m[1]))].filter((j) => defined.includes(j));
  return { defined, named, wanted: named.length ? named : defined };
}

// The gate's cases, from its results: { cases: [{ level, id, file, name, outcome }], problems,
// levels: [{ name, cases }] }. Each result: { name, signed result fields (cases_sha256), dir }; its
// cases.json is read beside it and must hash to the result's cases_sha256, so a case list can't be
// swapped after the run. A level with no test adapter has no cases: it can't name a test.
export function gateCases(results) {
  const cases = [];
  const problems = [];
  const levels = [];
  for (const r of results) {
    if (!r) continue;
    const level = r.level ?? r.name ?? null;
    if (typeof r.cases_sha256 !== 'string') {
      levels.push({ name: level, cases: null });
      continue;
    }
    let bytes = null;
    try {
      bytes = readFileSync(join(r.dir, 'cases.json'));
    } catch {
      bytes = null;
    }
    if (!bytes) {
      problems.push(`${level}'s case list (cases.json) isn't in the store any more: run the gate again (mirai gate record)`);
      levels.push({ name: level, cases: null });
      continue;
    }
    if (createHash('sha256').update(bytes).digest('hex') !== r.cases_sha256) {
      problems.push(`${level}'s case list doesn't match its signed result: it changed after the run`);
      levels.push({ name: level, cases: null });
      continue;
    }
    let list = [];
    try {
      list = parseJsonStrict(bytes.toString('utf8'), { maxBytes: 64 * 1024 * 1024 }).cases ?? [];
    } catch {
      problems.push(`${level}'s case list can't be read`);
      list = [];
    }
    let n = 0;
    for (const c of Array.isArray(list) ? list : []) {
      if (!c || typeof c !== 'object') continue;
      const id = typeof c.id === 'string' ? c.id : null;
      const sep = id ? id.indexOf('::') : -1;
      const name = sep >= 0 ? id.slice(sep + 2) : typeof c.name === 'string' ? c.name : id;
      cases.push({ level, id, file: sep >= 0 ? id.slice(0, sep) : null, name: name ?? '', outcome: c.outcome });
      n += 1;
    }
    levels.push({ name: level, cases: n });
  }
  return { cases, problems, levels };
}

// The trace of one ticket: { result: 'pass' | 'fail' | 'n/a', scope: 'ticket', item, runs_as,
// links: [{ from, to, state, where, why? }] (state 'no-test' since unit 51n, with its reason as why), missing: [{ id, what, where, kind }], qa, why? }.
// `qa` (unit 50): the QA pass that covers this code, { n, commit, passed }, or null.
// `ticket`: { fm, text, path }; `plan`: the approved plan's text or null; `cases`: gateCases'
// cases (passing or not); `journeys`: journeys.md's text or null; `problems`: the results' own.
// `e2e` (unit 51): Ivy's latest written E2E run of this code, { n, files, tests }, or null: the e2e
// line then names who wrote the test that covers the journey.
export function traceTicket({ ticket, plan = null, cases = [], journeys = null, problems = [], config = null, ranGate = true, qa = null, e2e = null }) {
  const key = String(ticket.fm?.id ?? '');
  const where = ticket.path ?? `tickets/${key}.md`;
  const runsAs = runsAsOf(ticket.fm, config);
  const base = { scope: 'ticket', item: key, runs_as: runsAs, qa: qaState(qa) };
  if (runsAs === 'investigation') return { ...base, result: 'n/a', why: `${key} is an investigation: research and a written finding, with no code merge, so it has no tests to trace`, links: [], missing: [] };
  const links = [];
  const missing = [];
  const miss = (id, what, at, kind) => {
    missing.push({ id, what, where: at, kind });
    links.push({ from: id, to: null, state: 'missing', where: at, what });
  };
  let planFm = {};
  try {
    planFm = plan ? readFrontmatter(plan)?.value ?? {} : {};
  } catch {
    planFm = {};
  }
  const tests = ['required', 'optional'].includes(ticket.fm?.tests) ? ticket.fm.tests : ['required', 'optional'].includes(planFm.tests) ? planFm.tests : 'required';
  const acs = ownAcs(ticket);
  if (!acs.length) miss(key, `${key} has no acceptance criterion (AC-${key}.n) to trace`, where, 'ac');
  for (const p of problems) miss(key, p, 'the gate\'s results', 'results');
  // The IDs a method name may spell (snakeId): the ticket's own ACs, the ACs its plan names, the journeys.
  let planRows = [];
  try {
    planRows = plan ? testRows(plan) : [];
  } catch {
    planRows = [];
  }
  // Unit 56c (F177, found in R2): a journey the plan's e2e rows name (a new one the ticket creates,
  // not yet in journeys.md) is one of the ticket's journeys too, as Ivy's step takes it.
  const planJourneys = [...new Set(planRows.filter((r) => r.kind === 'e2e').flatMap((r) => (r.symbols ?? []).map((x) => String(x).replace(/`/g, '').trim())).filter((x) => /^J-[0-9]+$/.test(x)))];
  const candidates = [...acs, ...planRows.flatMap((r) => r.acs), ...journeysOf(ticket.text, journeys).defined, ...planJourneys];
  const ids = (c) => namedIds(c.name, candidates);
  const passed = cases.filter((c) => c.outcome === 'pass');
  const shown = (c) => c.id ?? c.name;
  if (tests === 'optional') {
    // Decision 3: no test link; QA evidence instead (unit 50): the AC passed in QA of this code.
    for (const ac of acs) {
      if (qa?.passed?.includes(ac)) links.push({ from: ac, to: `QA run ${qa.n}`, state: 'pass', where: 'QA' });
      else miss(ac, `${ac}: ${QA_NEEDED}`, where, 'qa');
    }
    return { ...base, tests, result: missing.length ? 'fail' : 'pass', links, missing };
  }
  // Unit 51n (pilot F119, Q-1 A): an AC whose rows in the approved plan are all `no-test: <reason>`
  // (a review or diff fact you signed at the plan gate, G1, and the reviewer checks) is a no-test
  // link, not a missing one. One with a test row beside it still needs that test to pass; a no-test
  // row with no reason (the lint refuses it) counts for nothing.
  const noTestOf = (ac) => {
    const rows = planRows.filter((r) => r.acs.includes(ac));
    const none = noTestRows(rows);
    return rows.length && none.length === rows.length && none.every((n) => n.reason) ? none[0] : null;
  };
  for (const ac of acs) {
    const hit = passed.find((c) => ids(c).includes(ac));
    const noTest = hit ? null : noTestOf(ac);
    if (hit) links.push({ from: ac, to: shown(hit), state: 'pass', where: hit.level });
    else if (noTest) links.push({ from: ac, to: null, state: 'no-test', where: `plan.md, Test list, line ${noTest.line}`, why: noTest.reason });
    else {
      const failed = cases.find((c) => ids(c).includes(ac));
      miss(ac, failed ? `${ac} has no passing test: ${shown(failed)} ${failed.outcome === 'skip' ? 'was skipped' : 'failed'} in the gate's run` : `${ac} has no passing test named with its ID in the gate's run${ranGate ? '' : ' (no gate run yet)'}`, 'plan.md, Test list', 'test');
    }
  }
  // An e2e ticket: a passing test named with its journey and one of its AC IDs.
  if (ticket.fm?.e2e === true) {
    const j0 = journeysOf(ticket.text, journeys);
    const j = { ...j0, wanted: [...new Set([...j0.wanted, ...planJourneys])] };
    // F350: the journey the approved plan names counts by itself, as it does beside others (one of the feature map's).
    if (!j.wanted.length) miss(key, `${key} is e2e: true, but .mirai/context/journeys.md defines no journey (J-n) to name its end-to-end test with`, '.mirai/context/journeys.md', 'e2e');
    else {
      const hit = passed.find((c) => {
        const named = ids(c);
        return named.some((x) => j.wanted.includes(x)) && named.some((x) => acs.includes(x));
      });
      const label = j.wanted.length === 1 ? j.wanted[0] : `one of ${j.wanted.join(', ')}`;
      // Unit 51: who wrote it: Ivy's E2E run, when the test is in one of its files.
      const by = hit && e2e && (e2e.files ?? []).some((f) => hit.file && (hit.file === f || f.endsWith(`/${hit.file}`) || hit.file.endsWith(`/${f}`))) ? `${e2eAuthor} (E2E run ${e2e.n})` : null;
      if (hit) links.push({ from: `${key} (e2e)`, to: shown(hit), state: 'pass', where: hit.level, ...(hit.file ? { file: hit.file } : {}), ...(by ? { by } : {}) });
      else miss(`${key} (e2e)`, `${key} is e2e: true, but no passing test is named with its journey (${label}) and an AC ID, such as "${j.wanted[0]}, ${acs[0] ?? `AC-${key}.1`}: …"`, 'plan.md, Test list', 'e2e');
    }
  }
  // The plan's test list: each row's test is in the results, passing, named with its AC.
  if (plan) {
    for (const row of planRows) {
      if (row.kind === null || !row.id || !row.acs.length) continue;
      // The row's test by its Test ID; for PHPUnit, whose report names the method, a row written with
      // the test's TestDox text ("…::AC-SAMPLE-1.2: …") is the method in the same file that carries
      // the same IDs.
      let found = cases.filter((c) => (row.name === null ? c.file === row.path : c.id === row.id));
      // Unit 51 (P1 run 5): a Kind e2e row is the journey's end-to-end test, which Ivy writes, in the
      // journey's file (often one that already exists) and named by the runner from its report folder.
      // Its test is any case named with the row's journey and one of its ACs, whatever the file.
      if (row.kind === 'e2e') {
        const journeys = row.symbols.map((x) => String(x).replace(/`/g, '').trim()).filter((x) => /^J-[0-9]+$/.test(x));
        found = cases.filter((c) => ids(c).some((x) => journeys.includes(x)) && ids(c).some((x) => row.acs.includes(x)));
      }
      const rowIds = row.name === null ? [] : namedIds(row.name, candidates);
      if (!found.length && rowIds.length) found = cases.filter((c) => c.file === row.path && ids(c).length && ids(c).every((x) => rowIds.includes(x)) && rowIds.every((x) => ids(c).includes(x)));
      const at = `plan.md, Test list, line ${row.line}`;
      if (!found.length) {
        miss(row.acs[0], `the plan's test "${row.test || row.id}" (${row.id}, for ${row.acs.join(', ')}) isn't in the gate's results: missing, or renamed`, at, 'plan');
        // Unit 56c (56c-9, F174): a Kind e2e row's miss is Ivy's (her next E2E round), never Kai's.
        if (row.kind === 'e2e') missing.at(-1).row = 'e2e';
        continue;
      }
      const named = found.filter((c) => ids(c).some((x) => row.acs.includes(x)));
      if (!named.length) miss(row.acs[0], `the plan's test ${row.id} doesn't start its name with its AC (${row.acs.join(', ')}): name it "${row.acs[0]}: …"`, at, 'plan');
      else if (!named.some((c) => c.outcome === 'pass')) miss(row.acs[0], `the plan's test ${row.id} (${row.acs.join(', ')}) didn't pass in the gate's run`, at, 'plan');
      else links.push({ from: `plan: ${row.id}`, to: row.acs.join(', '), state: 'pass', where: at });
    }
  }
  return { ...base, tests, result: missing.length ? 'fail' : 'pass', links, missing };
}

// The proof's `trace` field for a pass (Scope 4): signed with the rest of the proof.
export function proofTrace(t) {
  const noTest = t.links.filter((l) => l.state === 'no-test').length;
  return { result: t.result, scope: 'ticket', links: t.links.filter((l) => l.state === 'pass').length, ...(noTest ? { no_test: noTest } : {}), qa: t.qa ?? QA_NONE };
}

// One must-fix finding per missing link (09a's schema, a review finding's fields), for Kai's fix round.
export function traceFindings(t) {
  const file = (m) => (m.kind === 'plan' || m.kind === 'test' || m.kind === 'e2e' ? 'plan.md' : m.where && !/\s/.test(m.where) ? m.where : 'plan.md');
  return t.missing.map((m, i) => ({
    id: `trace-${i + 1}`,
    severity: 'blocking',
    category: 'trace',
    file: file(m),
    symbol: m.id,
    basis: { kind: 'ac', ref: String(m.id).replace(/ \(e2e\)$/, '') },
    claim: String(m.what).slice(0, 1000),
  }));
}

// The newest signed gate result of each level for a ticket's branch head, from the store's kept
// gate results (src/tests/run.js keeps them in tests/gate/): [{ name, ...result, dir }]. Each one's
// signature is checked with the integration branch's keys; one that doesn't verify is left out.
export function keptGateResults(store, { branch, head, keys }) {
  const kept = join(store.dir, 'tests', 'gate');
  let names = [];
  try {
    names = readdirSync(kept).filter((n) => /^t-[0-9]{8}-[0-9]{6}-[0-9a-f]{6}\.json$/.test(n)).sort();
  } catch {
    names = [];
  }
  const byLevel = new Map();
  for (const n of names) {
    let r;
    try {
      r = JSON.parse(readFileSync(join(kept, n), 'utf8'));
    } catch {
      continue;
    }
    if (r?.gate?.branch !== branch || r.gate.head !== head) continue;
    if (!verifySigned({ ...r }, keys, { context: resultContext(store.repoId) }).ok) continue;
    byLevel.set(r.name ?? n, { ...r, level: r.name, dir: join(store.dir, 'tests', n.replace(/\.json$/, '')) });
  }
  return [...byLevel.values()];
}
