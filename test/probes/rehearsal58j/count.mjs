// count.mjs <work> | --logs <folder> --set <set.json> [--until <ISO>] [--json]
//   The proof's count: MIRAI's own counter (src/metrics/touches.js, `mirai metrics --touches`), plus what
//   only the harness knows: its list of commands, which plans waited for a question alone, and the
//   reader's list. A signed step the harness didn't make means that somebody stepped in.
//   With <work>: the result goes to results/count.json. With --logs: a copy of journal.jsonl and runs/;
//   set.json is { "epic": "...", "tickets": [{ "id": "...", "risk": "high" }] }.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BAR, CLAUDE, needed } from './config.mjs';
import { loadBefore, readLoad } from './machine.mjs';
import { readRequests, touchesModel, touchesText } from '../../../src/metrics/touches.js';

// A run may be appending: a half line at the end is left out.
const jsonl = (path) => readFileSync(path, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
export const readLogs = (dir) => ({ journal: jsonl(join(dir, 'journal.jsonl')), runs: readdirSync(join(dir, 'runs')).filter((f) => f.endsWith('.jsonl')).flatMap((f) => jsonl(join(dir, 'runs', f))) });

const within = (e, a) => Date.parse(e.ts) >= Date.parse(a.start) - 1000 && Date.parse(e.ts) <= Date.parse(a.end) + 1000;
export function count({ journal, runs, set, requests = [], foreign = [], actions = null, reader = null, load = [], until = null }) {
  const cut = (list) => list.filter((e) => !until || e.ts <= until);
  const events = cut(journal);
  const typed = (actions ?? []).filter((a) => a.kind === 'terminal');
  const asked = typed.filter((a) => a.why === 'question');
  const questionOnly = new Set(events.filter((e) => e.type === 'approval' && e.kind === 'plan' && asked.some((a) => within(e, a) && a.command.split(' ').includes(e.item))).map((e) => `${e.item}:${e.seq}`));
  const m = touchesModel({ epic: set.epic, tickets: set.tickets, events, lines: cut(runs), requests, foreign, questionOnly });
  // The two lists have to agree: each step on a ticket belongs to a command of the harness.
  const outside = actions === null ? [] : m.steps.filter((s) => s.ticket && s.ts && !typed.some((a) => within(s, a) && a.command.split(' ').includes(s.ticket)));
  const again = (actions ?? []).filter((a) => a.kind === 'session' && a.typed).slice(1);
  const gaps = { ...m.gaps };
  for (const [t, list] of Object.entries(reader ?? {})) if (list.length) gaps[t] = [...(gaps[t] ?? []), 'the reader\'s list'];
  const clean = m.clean.filter((t) => !outside.some((s) => s.ticket === t));
  const need = needed(set.tickets.length);
  const bars = {
    1: { pass: clean.length >= need, words: `${clean.length} of ${set.tickets.length} landed with no manual step (needed: ${need})` },
    2: { pass: m.runs === 1 && m.manual.run === 0 && !again.length, words: `${m.runs} run(s) of the epic, ${m.manual.run + again.length} manual step(s) on the run` },
    4: { pass: m.questions.length <= BAR.questions, words: `${m.questions.length} question(s) reached the owner (at most ${BAR.questions})` },
    5: { pass: reader !== null && Object.keys(gaps).length <= BAR.gaps, words: `${Object.keys(gaps).length} ticket(s) with a planning gap (at most ${BAR.gaps})${reader === null ? '; the reader\'s list is missing' : ''}` },
    6: { pass: m.not_landed.every((t) => t.why), words: m.not_landed.length ? m.not_landed.map((t) => `${t.ticket}: ${t.why ?? 'no reason'}`).join('; ') : 'every ticket landed' },
    lists: { pass: actions !== null && !outside.length, words: actions === null ? 'no harness list to compare' : `${outside.length} step(s) the harness didn't make${outside.map((s) => `; ${s.ticket} at journal line ${s.seq}`).join('')}` },
    claude: { pass: m.claude_code.length === 1 && m.claude_code[0] === CLAUDE, words: `Claude Code ${m.claude_code.join(', ') || 'not named'}` },
  };
  // Bar 5 alone: the running part is proven, the planning isn't (A.5).
  const failed = Object.entries(bars).filter(([, b]) => !b.pass).map(([k]) => k);
  // A park after a busy quarter of an hour may be the machine's fault. It still counts; this says where to look.
  const parks = events.filter((e) => e.type === 'status_written' && e.state === 'blocked' && set.tickets.some((t) => t.id === e.ticket)).map((e) => ({ seq: e.seq, ts: e.ts, ticket: e.ticket, reason: e.park_reason ?? null, machine: loadBefore(load, e.ts) }));
  return { parks, pass: !failed.length, only_planning: failed.length === 1 && failed[0] === '5', bars, clean, gaps, outside, touches: m };
}
export const render = (c) => [`${c.pass ? 'PASS' : c.only_planning ? 'the running part passes, the planning doesn\'t' : 'FAIL'} (bar 3, wrong work, is quality.mjs's)`, ...Object.entries(c.bars).map(([k, b]) => `  ${b.pass ? 'ok ' : 'NOT'} ${/^\d$/.test(k) ? `bar ${k}` : k}: ${b.words}`), ...c.parks.filter((p) => p.machine?.slow).map((p) => `  look: ${p.ticket} parked (${p.reason}) on a busy machine: load ${p.machine.per_core} per core${p.machine.others ? ', other work beside it' : ''}`), '', touchesText(c.touches)].join('\n');

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opt = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
  let c;
  if (opt('--logs')) c = count({ ...readLogs(opt('--logs')), set: JSON.parse(readFileSync(opt('--set'), 'utf8')), until: opt('--until') });
  else {
    const { probeHomes } = await import('../rehearsal-r7/token.mjs');
    const { storeOf, epicFacts } = await import('./world.mjs');
    const { readActions } = await import('./proc.mjs');
    const [work] = probeHomes(args.slice(0, 1));
    const read = (n) => (existsSync(join(work, 'results', n)) ? JSON.parse(readFileSync(join(work, 'results', n), 'utf8')) : null);
    const set = read('freeze.json');
    const { store } = await storeOf(work);
    const facts = await epicFacts(work, set.epic);
    const q = read('quality.json');
    c = count({ ...readLogs(store.dir), set: { ...set, tickets: set.tickets.map((t) => ({ ...t, risk: facts.risks.get(t.id) ?? t.risk })) }, requests: readRequests(store), foreign: facts.foreign, actions: readActions(work), load: readLoad(work), reader: q ? Object.fromEntries(Object.entries(q.tickets).map(([t, r]) => [t, r.unreported ?? []])) : null });
    writeFileSync(join(work, 'results', 'count.json'), `${JSON.stringify(c, null, 2)}\n`);
  }
  console.log(args.includes('--json') ? JSON.stringify(c, null, 2) : render(c));
}
