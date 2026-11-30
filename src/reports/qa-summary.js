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
  return { types, total: { runs: runs.length, fails: types.reduce((s, r) => s + r.fails, 0) } };
}

const hours = (min) => (min >= 90 ? `${(min / 60).toFixed(1)} h` : `${Math.round(min)} min`);

// The summary as text, one block per ticket type.
export function qaSummaryText(s) {
  if (!s.types.length) return 'QA: no QA run yet\n';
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
  return `${out.join('\n')}\n`;
}
