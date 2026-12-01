import { readRunLog } from '../store/run-log.js';
import { plain } from '../status/text.js';

// `mirai report --qa` (unit 50, Scope 9; Jet's Decision 6): every QA run so far, added up per ticket
// type, from the journal's `qa_run` lines and the run logs' `agent_run` lines of their launches, so a
// later evaluation can tell whether QA is called for nothing on some kind of ticket ("QA on
// migrations: 38 runs, 0 failures found, 2.1 h"). No model, read-only.

const SURFACES = ['screen', 'endpoint', 'internal'];
const CAUSES = ['needs-command', 'unclear-ac', 'unreachable-data'];

// { types: [{ ticket_type, runs, reruns, tickets, criteria: { screen, endpoint, internal }, fails,
// fail_kinds: { 'surface:<surface>' | 'issue:<category>': n }, inconclusive: { <cause>: n }, parks:
// { app-down, blocked, bad-verdict }, rounds, minutes, cost_usd, cost_known }], total }.
export function qaSummary({ events, store = null, runLog = readRunLog }) {
  const runs = events.filter((e) => e.type === 'qa_run');
  const logs = new Map();
  const launchLines = (runId) => {
    if (!store || !runId) return [];
    if (!logs.has(runId)) {
      try {
        logs.set(runId, runLog(store, runId).lines.filter((l) => l.event === 'agent_run'));
      } catch {
        logs.set(runId, []);
      }
    }
    return logs.get(runId);
  };
  const byType = new Map();
  const row = (t) => {
    if (!byType.has(t)) byType.set(t, { ticket_type: t, runs: 0, reruns: 0, tickets: new Set(), criteria: Object.fromEntries(SURFACES.map((s) => [s, 0])), fails: 0, fail_kinds: {}, inconclusive: Object.fromEntries(CAUSES.map((c) => [c, 0])), parks: { 'app-down': 0, blocked: 0, 'bad-verdict': 0 }, rounds: 0, minutes: 0, cost_usd: 0, cost_known: true });
    return byType.get(t);
  };
  for (const e of runs) {
    const r = row(e.ticket_type ?? 'unknown');
    r.runs += 1;
    if (e.rerun > 0) r.reruns += 1;
    r.tickets.add(e.ticket);
    for (const c of e.criteria ?? []) {
      if (Object.hasOwn(r.criteria, c.surface)) r.criteria[c.surface] += 1;
      if (c.result === 'inconclusive' && Object.hasOwn(r.inconclusive, c.cause ?? '')) r.inconclusive[c.cause] += 1;
      if (c.result === 'fail' && e.verdict === 'fail') r.fail_kinds[`surface:${c.surface}`] = (r.fail_kinds[`surface:${c.surface}`] ?? 0) + 1;
    }
    if (e.verdict === 'fail') {
      r.fails += 1;
      // Each QA FAIL sends one fix round back to the developer, in the review's budget.
      r.rounds += 1;
      for (const x of e.issues ?? []) if (x.severity === 'critical' || x.severity === 'high') r.fail_kinds[`issue:${x.category}`] = (r.fail_kinds[`issue:${x.category}`] ?? 0) + x.count;
    }
    if (Object.hasOwn(r.parks, e.verdict)) r.parks[e.verdict] += 1;
    const ids = e.launch_ids ?? (e.launch ? [e.launch] : []);
    for (const id of ids) {
      const line = launchLines(e.run_id).find((l) => l.launch_id === id);
      if (!line) {
        r.cost_known = false;
        continue;
      }
      r.minutes += Number.isFinite(line.minutes) ? line.minutes : 0;
      if (Number.isFinite(line.cost_usd)) r.cost_usd += line.cost_usd;
      else r.cost_known = false;
    }
  }
  const types = [...byType.values()].map((r) => ({ ...r, tickets: r.tickets.size, minutes: Math.round(r.minutes * 10) / 10, cost_usd: Math.round(r.cost_usd * 100) / 100 })).sort((a, b) => b.runs - a.runs || a.ticket_type.localeCompare(b.ticket_type));
  // Unit 51 (Scope 10): the E2E step's authoring, per ticket type, from the `e2e_run` lines: its runs
  // and results, the rounds its findings used (an app-fail or missing-selector sends one fix round;
  // the reviewer's findings on the test ride in his review's round, counted apart here), minutes, cost.
  const e2eRuns = events.filter((e) => e.type === 'e2e_run');
  const e2eByType = new Map();
  for (const e of e2eRuns) {
    const t = e.ticket_type ?? 'unknown';
    if (!e2eByType.has(t)) e2eByType.set(t, { ticket_type: t, runs: 0, reruns: 0, tickets: new Set(), results: { written: 0, 'app-fail': 0, 'missing-selector': 0, blocked: 0 }, parks: {}, rounds: { 'app-fail': 0, 'missing-selector': 0, review: 0 }, tests: 0, minutes: 0, cost_usd: 0, cost_known: true });
    const r = e2eByType.get(t);
    r.runs += 1;
    if (e.rerun > 0) r.reruns += 1;
    r.tickets.add(e.ticket);
    if (Object.hasOwn(r.results, e.result)) r.results[e.result] += 1;
    else r.parks[e.result] = (r.parks[e.result] ?? 0) + 1;
    if (e.result === 'app-fail' || e.result === 'missing-selector') r.rounds[e.result] += 1;
    if (e.why === 'review-findings') r.rounds.review += 1;
    r.tests += Number.isSafeInteger(e.tests) ? e.tests : 0;
    for (const id of e.launch_ids ?? (e.launch ? [e.launch] : [])) {
      const line = launchLines(e.run_id).find((l) => l.launch_id === id);
      if (!line) {
        r.cost_known = false;
        continue;
      }
      r.minutes += Number.isFinite(line.minutes) ? line.minutes : 0;
      if (Number.isFinite(line.cost_usd)) r.cost_usd += line.cost_usd;
      else r.cost_known = false;
    }
  }
  const e2e = [...e2eByType.values()].map((r) => ({ ...r, tickets: r.tickets.size, minutes: Math.round(r.minutes * 10) / 10, cost_usd: Math.round(r.cost_usd * 100) / 100 })).sort((a, b) => b.runs - a.runs || a.ticket_type.localeCompare(b.ticket_type));
  return { types, total: { runs: runs.length, fails: types.reduce((s, r) => s + r.fails, 0) }, ...(e2e.length ? { e2e } : {}) };
}

const hours = (min) => (min >= 90 ? `${(min / 60).toFixed(1)} h` : `${Math.round(min)} min`);

// The summary as text, one block per ticket type.
export function qaSummaryText(s) {
  const e2eText = e2eSummaryLines(s.e2e ?? []);
  if (!s.types.length) return `QA: no QA run yet\n${e2eText}`;
  const out = [`QA, every run so far (${s.total.runs} run${s.total.runs === 1 ? '' : 's'}, ${s.total.fails} FAIL${s.total.fails === 1 ? '' : 's'}):`];
  for (const r of s.types) {
    out.push('', `QA on ${plain(r.ticket_type)}: ${r.runs} run${r.runs === 1 ? '' : 's'} (${r.reruns} re-run${r.reruns === 1 ? '' : 's'}) on ${r.tickets} ticket${r.tickets === 1 ? '' : 's'}, ${r.fails} failure${r.fails === 1 ? '' : 's'} found, ${hours(r.minutes)}${r.cost_usd ? `, $${r.cost_usd.toFixed(2)} (estimate${r.cost_known ? '' : ', some unknown'})` : ''}`);
    out.push(`  criteria by surface: ${Object.entries(r.criteria).map(([k, v]) => `${k} ${v}`).join(', ')}`);
    const kinds = Object.entries(r.fail_kinds);
    out.push(`  FAILs: ${r.fails}${kinds.length ? ` (${kinds.map(([k, v]) => `${k} ${v}`).join(', ')})` : ''}; rounds used by QA FAILs: ${r.rounds}`);
    out.push(`  inconclusive by cause: ${Object.entries(r.inconclusive).map(([k, v]) => `${k} ${v}`).join(', ')}`);
    const parks = Object.entries(r.parks).filter(([, v]) => v);
    if (parks.length) out.push(`  other parks: ${parks.map(([k, v]) => `${k} ${v}`).join(', ')}`);
  }
  return `${out.join('\n')}\n${e2eText}`;
}

// Unit 51: the E2E authoring block, after QA's; nothing when no E2E run happened yet.
function e2eSummaryLines(list) {
  if (!list.length) return '';
  const out = ['', 'E2E authoring (the QA agent\'s E2E step), every run so far:'];
  for (const r of list) {
    out.push(`E2E on ${plain(r.ticket_type)}: ${r.runs} run${r.runs === 1 ? '' : 's'} (${r.reruns} re-run${r.reruns === 1 ? '' : 's'}) on ${r.tickets} ticket${r.tickets === 1 ? '' : 's'}, ${r.tests} test${r.tests === 1 ? '' : 's'} written, ${hours(r.minutes)}${r.cost_usd ? `, $${r.cost_usd.toFixed(2)} (estimate${r.cost_known ? '' : ', some unknown'})` : ''}`);
    out.push(`  results: ${Object.entries(r.results).map(([k, v]) => `${k} ${v}`).join(', ')}`);
    out.push(`  rounds its findings used: app-fail ${r.rounds['app-fail']}, missing-selector ${r.rounds['missing-selector']}; runs for the reviewer's findings on the test: ${r.rounds.review}`);
    const parks = Object.entries(r.parks).filter(([, v]) => v);
    if (parks.length) out.push(`  stopped: ${parks.map(([k, v]) => `${k} ${v}`).join(', ')}`);
  }
  return `${out.join('\n')}\n`;
}
