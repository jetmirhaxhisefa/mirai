// count.mjs <work> | --logs <folder> --set <set.json> [--until <ISO>] [--json]
//   The proof's count: MIRAI's own counter (src/metrics/touches.js, `mirai metrics --touches`), plus what
//   only the harness knows: its list of commands, which plans waited for a question alone, and the
//   two readers' serious choices (rule C, proposed). A signed step the harness didn't make means that somebody stepped in.
//   With <work>: the result goes to results/count.json. With --logs: a copy of journal.jsonl and runs/;
//   set.json is { "epic": "...", "tickets": [{ "id": "...", "risk": "high" }] }.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BAR, CLAUDE, MODELS, WT, gapLimit, needed, openHome } from './config.mjs';
import { epicTip } from './shape.mjs';
import { loadBefore, readLoad } from './machine.mjs';
import { readRequests, touchesModel, touchesText } from '../../../src/metrics/touches.js';

// A run may be appending: a half line at the end is left out.
const jsonl = (path) => readFileSync(path, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
export const readLogs = (dir) => ({ journal: jsonl(join(dir, 'journal.jsonl')), runs: readdirSync(join(dir, 'runs')).filter((f) => f.endsWith('.jsonl')).flatMap((f) => jsonl(join(dir, 'runs', f))) });

// Why a ticket didn't land, with one next step (bar 6): { ticket: { why, next } }. From the run's report
// (its "needs you" item, then the run's own stop), and for a ticket that never started from what it
// waits for. A ticket with neither has no entry, and the bar fails.
export function reasonsFor({ tickets, landed, parked = {}, report = null }) {
  const by = Object.fromEntries(tickets.map((t) => [t.id, t]));
  const out = {};
  const go = (id, seen = []) => {
    if (out[id]) return out[id];
    if (seen.includes(id) || !by[id]) return null;
    const need = report?.needs_you?.find((n) => n.key === id && n.kind !== 'landed');
    if (need) return (out[id] = { why: need.words, next: need.command });
    if (parked[id]) return (out[id] = { why: `parked: ${parked[id]}`, next: `mirai show ${id}` });
    const waits = (by[id].after ?? []).filter((a) => !landed.includes(a));
    if (waits.length) {
      const first = waits.map((w) => go(w, [...seen, id])).find(Boolean);
      return first ? (out[id] = { why: `waits for ${waits.join(', ')}`, next: first.next }) : null;
    }
    const stop = report?.rest?.stop;
    const words = report?.rest?.tickets?.find((r) => r.key === id)?.words ?? `${id}: not started`;
    return stop?.reason && stop.step ? (out[id] = { why: `${words}; the run stopped: ${stop.words}`, next: stop.step }) : null;
  };
  for (const t of tickets) if (!landed.includes(t.id)) go(t.id);
  return out;
}

// Rule C (proposed): the serious choices of each ticket, from the two readers' answers. One yes counts, and
// so does a doubt. `given`: the numbered list they got; `current`: the choices as they are now; `open`: what
// is missing before that. Whatever has no verdict of both is open, never "not serious".
export function seriousOf({ given = null, current = [], answers = [], open = [] } = {}) {
  const out = { tickets: {}, open: [...open], read: current.length };
  if (!given) return { ...out, open: [...out.open, 'the two readers haven\'t got the choices'] };
  const lists = [0, 1].map((i) => (Array.isArray(answers[i]?.choices) ? answers[i].choices : null));
  lists.forEach((l, i) => { if (!l) out.open.push(`reader ${i + 1}: no answer that can be read`); });
  for (const c of current) {
    const k = given.find((g) => g.ticket === c.ticket && g.text === c.text)?.k;
    if (!k) { out.open.push(`${c.ticket}: a choice the readers didn't get: ${c.text}`); continue; }
    const said = lists.map((l) => l?.filter((x) => x?.k === k).map((x) => x.serious));
    if (said.some((s) => s?.some((x) => x === 'yes' || x === 'doubt'))) (out.tickets[c.ticket] ??= []).push(`${k}: ${c.text}`);
    said.forEach((s, i) => { if (s && !(s.length === 1 && ['yes', 'doubt', 'no'].includes(s[0]))) out.open.push(`reader ${i + 1}: no clear verdict on ${k}`); });
  }
  return out;
}

const within = (e, a) => Date.parse(e.ts) >= Date.parse(a.start) - 1000 && Date.parse(e.ts) <= Date.parse(a.end) + 1000;
export function count({ journal, runs, set, requests = [], foreign = [], actions = null, reader = null, load = [], report = null, until = null }) {
  const cut = (list) => list.filter((e) => !until || e.ts <= until);
  const events = cut(journal);
  const typed = (actions ?? []).filter((a) => a.kind === 'terminal');
  const asked = typed.filter((a) => a.why === 'question');
  const questionOnly = new Set(events.filter((e) => e.type === 'approval' && e.kind === 'plan' && asked.some((a) => within(e, a) && a.command.split(' ').includes(e.item))).map((e) => `${e.item}:${e.seq}`));
  const m = touchesModel({ epic: set.epic, tickets: set.tickets, events, lines: cut(runs), requests, foreign, questionOnly });
  // Every launch of this home, the planning's too. The epic's reading is Opus's (`read-epic`, 58j).
  const launched = cut(runs).filter((l) => l.event === 'agent_run' && l.outcome !== 'refused').map((l) => ({ step: l.step, model: l.model_used ?? l.model }));
  const used = [...new Set(launched.map((l) => l.model))].sort();
  const readings = launched.filter((l) => l.step === 'read-epic');
  // The two lists have to agree: each step on a ticket belongs to a command of the harness.
  const outside = actions === null ? [] : m.steps.filter((s) => s.ticket && s.ts && !typed.some((a) => within(s, a) && a.command.split(' ').includes(s.ticket)));
  const again = (actions ?? []).filter((a) => a.kind === 'session' && a.typed).slice(1);
  const gaps = { ...m.gaps };
  const serious = reader ?? seriousOf();
  for (const t of Object.keys(serious.tickets)) gaps[t] = [...(gaps[t] ?? []), 'a serious open choice'];
  const withGap = Object.keys(gaps).length;
  const limit = gapLimit(set.tickets.length);
  const clean = m.clean.filter((t) => !outside.some((s) => s.ticket === t));
  const why = reasonsFor({ tickets: set.tickets, landed: m.landed, parked: Object.fromEntries(m.not_landed.filter((t) => t.state === 'blocked' && t.why).map((t) => [t.ticket, t.why])), report });
  const need = needed(set.tickets.length);
  const unknown = [...m.attempts.filter((a) => a.by === 'unknown').map((a) => `${a.ticket}: new attempt (${a.cause ?? 'no cause'})`), ...m.plan_checks.filter((c) => !c.known).map((c) => `${c.ticket}: plan check at line ${c.seq}`)];
  const bars = {
    1: { pass: clean.length >= need, words: `${clean.length} of ${set.tickets.length} landed with no manual step (needed: ${need})` },
    2: { pass: m.runs === 1 && m.manual.run === 0 && !again.length, words: `${m.runs} run(s) of the epic, ${m.manual.run + again.length} manual step(s) on the run` },
    4: { pass: m.questions.length <= BAR.questions, words: `${m.questions.length} question(s) reached the owner (at most ${BAR.questions})` },
    // Too many gaps fail whatever is still unread; otherwise an unread choice leaves the bar open.
    5: { pass: withGap <= limit && !serious.open.length, open: withGap <= limit && serious.open.length > 0, words: `${withGap} ticket(s) with a planning gap (at most ${limit}), ${Object.keys(serious.tickets).length} of them with a serious open choice${serious.open.length ? `; not judged: ${serious.open.join(' | ')}` : ''}` },
    6: { pass: m.not_landed.every((t) => why[t.ticket]), words: m.not_landed.length ? m.not_landed.map((t) => (why[t.ticket] ? `${t.ticket}: ${why[t.ticket].why}; next: ${why[t.ticket].next}` : `${t.ticket}: no reason in the journal or the run's report`)).join(' | ') : 'every ticket landed' },
    causes: { pass: !unknown.length, words: unknown.length ? `lines MIRAI's counter can't explain: ${unknown.join(', ')}` : `${m.attempts.length} new attempt(s) and ${m.plan_checks.length} plan check(s), all explained` },
    lists: { pass: actions !== null && !outside.length, words: actions === null ? 'no harness list to compare' : `${outside.length} step(s) the harness didn't make${outside.map((s) => `; ${s.ticket} at journal line ${s.seq}`).join('')}` },
    claude: { pass: m.claude_code.length === 1 && m.claude_code[0] === CLAUDE, words: `Claude Code ${m.claude_code.join(', ') || 'not named'}` },
    models: { pass: used.length > 0 && used.every((x) => MODELS.agents.includes(x)) && readings.length > 0 && readings.every((l) => l.model === MODELS.reader), words: `models: ${used.join(', ') || 'none named'}; the epic was read ${readings.length} time(s)${readings.length ? ` by ${[...new Set(readings.map((l) => l.model))].join(', ')}` : ''}` },
  };
  // Bar 5 alone: the running part is proven, the planning isn't (A.5).
  const failed = Object.entries(bars).filter(([, b]) => !b.pass).map(([k]) => k);
  // A park after a busy quarter of an hour may be the machine's fault. It still counts; this says where to look.
  const parks = events.filter((e) => e.type === 'status_written' && e.state === 'blocked' && set.tickets.some((t) => t.id === e.ticket)).map((e) => ({ seq: e.seq, ts: e.ts, ticket: e.ticket, reason: e.park_reason ?? null, machine: loadBefore(load, e.ts) }));
  return { by_hand: (actions ?? []).filter((a) => a.kind === 'by-hand').map((a) => a.what), tip: epicTip(events, set.epic), parks, pass: !failed.length, only_planning: failed.length === 1 && failed[0] === '5' && !bars[5].open, bars, clean, gaps, serious, outside, touches: m };
}
export const render = (c) => [`${c.pass ? 'PASS' : c.only_planning ? 'the running part passes, the planning doesn\'t' : 'FAIL'} (bar 3, wrong work, is finish.mjs verdict's)`, ...Object.entries(c.bars).map(([k, b]) => `  ${b.pass ? 'ok ' : 'NOT'} ${/^\d$/.test(k) ? `bar ${k}` : k}: ${b.words}`), ...c.by_hand.map((b) => `  BY HAND BEFORE THE START: ${b}`), ...c.parks.filter((p) => p.machine?.slow).map((p) => `  look: ${p.ticket} parked (${p.reason}) on a busy machine: load ${p.machine.per_core} per core${p.machine.others ? ', other work beside it' : ''}`), '', touchesText(c.touches)].join('\n');

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opt = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
  let c;
  if (opt('--logs')) c = count({ ...readLogs(opt('--logs')), set: JSON.parse(readFileSync(opt('--set'), 'utf8')), until: opt('--until') });
  else {
    const { storeOf, epicFacts } = await import('./world.mjs');
    const { readActions } = await import('./proc.mjs');
    const { work } = openHome(args);
    const read = (n) => (existsSync(join(work, 'results', n)) ? JSON.parse(readFileSync(join(work, 'results', n), 'utf8')) : null);
    const set = read('freeze.json');
    const { env, store } = await storeOf(work);
    const facts = await epicFacts(work, set.epic);
    const q = read('quality.json');
    const logs = readLogs(store.dir);
    // The report of the epic's last run, read as `mirai report` reads it. Without it the journal's reasons stand.
    let report = null;
    try {
      const { reportModel } = await import(`${WT}/src/reports/model.js`);
      report = await reportModel({ cwd: join(work, 'repo'), env, runId: logs.runs.filter((l) => l.event === 'queue_started' && (l.names ?? []).includes(set.epic)).sort((a, b) => a.seq - b.seq).at(-1)?.run_id ?? null });
    } catch (err) { console.log(`note: the run's report can't be read: ${err.message}`); }
    c = count({ ...logs, report, set: { ...set, tickets: set.tickets.map((t) => ({ ...t, risk: facts.risks.get(t.id) ?? t.risk })) }, requests: readRequests(store), foreign: facts.foreign, actions: readActions(work), load: readLoad(work), reader: q ? seriousOf(q.choices) : null });
    writeFileSync(join(work, 'results', 'count.json'), `${JSON.stringify(c, null, 2)}\n`);
  }
  console.log(args.includes('--json') ? JSON.stringify(c, null, 2) : render(c));
}
