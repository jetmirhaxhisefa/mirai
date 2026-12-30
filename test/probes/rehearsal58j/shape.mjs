// The planned set: read from the documents MIRAI wrote, checked against the shape, and frozen. Pure
// but for readSet.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WT, mode, sha256 } from './config.mjs';

// The initiatives on the commit the setup ended with, or none when nobody wrote it down.
function atSetup(root) {
  const p = join(root, '..', 'results', 'setup.json');
  const head = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')).head : null;
  if (!head) return [];
  const r = spawnSync('/usr/bin/git', ['ls-tree', '--name-only', head, 'docs/mirai/'], { cwd: root, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.split('\n').filter(Boolean).map((x) => x.split('/').at(-1)) : [];
}
export async function readSet(root, initiative = null) {
  const { readFrontmatter } = await import(`${WT}/src/lint/frontmatter.js`);
  const base = join(root, 'docs', 'mirai');
  let found = readdirSync(base).filter((d) => initiative === null || d === initiative).flatMap((d) => (existsSync(join(base, d, 'tickets')) ? readdirSync(join(base, d)).filter((f) => /^epic-.*\.md$/.test(f)).map((f) => ({ d, f })) : []));
  // The sample app keeps a finished epic of its own (due dates): with several, name the initiative.
  // Or it's the one that wasn't there when the setup ended: a home may be used for a second trial.
  if (found.length > 1) { const old = atSetup(root); const fresh = found.filter((x) => !old.includes(x.d)); if (fresh.length === 1) found = fresh; }
  if (found.length !== 1) throw new Error(`${found.length} epics under docs/mirai: ${found.map((x) => `${x.d}/${x.f}`).join(', ') || 'none'}; name the initiative`);
  const dir = join(base, found[0].d);
  const text = readFileSync(join(dir, found[0].f), 'utf8');
  const files = readdirSync(join(dir, 'tickets')).filter((f) => f.endsWith('.md')).sort();
  const tickets = files.map((f) => {
    const t = readFileSync(join(dir, 'tickets', f), 'utf8');
    const v = readFrontmatter(t).value;
    return { id: String(v.id), risk: v.risk, after: v.after ?? [], covers_fr: v.covers_fr ?? [], files: v.files_likely ?? [], order: v.order ?? null, title: /^# (.+)$/m.exec(t)?.[1] ?? '', path: `docs/mirai/${found[0].d}/tickets/${f}`, sha256: sha256(t), criteria: criteriaOf(t), text: t };
  });
  return { initiative: found[0].d, epic: String(readFrontmatter(text).value.id), path: `docs/mirai/${found[0].d}/${found[0].f}`, sha256: sha256(text), track: readFrontmatter(text).value.track ?? null, text, tickets };
}

export function criteriaOf(text) {
  const out = [];
  for (const line of text.split('\n')) {
    const c = /^- (AC-[A-Z0-9-]+\.\d+):\s*(.*)$/.exec(line);
    if (c) out.push({ id: c[1], title: c[2].trim(), evidence: null });
    const e = /^\s+-\s*Evidence:\s*(.+)$/.exec(line);
    if (e && out.length) out.at(-1).evidence = e[1].trim();
  }
  return out;
}

export function chainOf(tickets) {
  const by = Object.fromEntries(tickets.map((t) => [t.id, t]));
  const depth = (id, seen = []) => (seen.includes(id) || !by[id] ? 0 : 1 + Math.max(0, ...by[id].after.map((a) => depth(a, [...seen, id]))));
  return Math.max(0, ...tickets.map((t) => depth(t.id)));
}

// A criterion that proves the API: evidence `endpoint`, or a test in a ticket that works on the API's routes
// or controllers. The ticket planner proves most of the API with tests (the trial, 25 December 2026: seven
// tickets, not one `endpoint`), so counting that word alone called a good set wrong.
const API_FILE = /^backend\/(routes(\/|$)|app\/Http\/Controllers(\/|$))/;
export const apiCriteria = (t) => t.criteria.filter((c) => /^endpoint/.test(c.evidence ?? '') || (/^test/.test(c.evidence ?? '') && (t.files ?? []).some((f) => API_FILE.test(f)))).length;

export function shapeOf(tickets) {
  const ev = tickets.flatMap((t) => t.criteria.map((c) => c.evidence ?? ''));
  return {
    tickets: tickets.length, high: tickets.filter((t) => t.risk === 'high').length, criteria: ev.length,
    screens: ev.filter((e) => /^screen/.test(e)).length, endpoints: tickets.reduce((n, t) => n + apiCriteria(t), 0),
    commands: [...new Set(ev.map((e) => /^command\s+`?([a-z0-9-]+)/.exec(e)?.[1]).filter(Boolean))], first: tickets.filter((t) => !t.after.length).length, chain: chainOf(tickets),
    // Proven by a test or a command, in a ticket that writes a migration: the app's tests run on MySQL.
    database: tickets.filter((t) => (t.files ?? []).some((f) => /migrations/.test(f))).flatMap((t) => t.criteria).filter((c) => /^(test|command)/.test(c.evidence ?? '')).length,
  };
}
export function shapeProblems(s, SHAPE = mode().shape) {
  const out = [];
  if (s.tickets < SHAPE.tickets[0]) out.push(`too few tickets (${s.tickets})`);
  if (s.tickets > SHAPE.tickets[1]) out.push(`too many tickets (${s.tickets})`);
  if (s.high < SHAPE.high[0] || s.high > SHAPE.high[1]) out.push(`${s.high} high-risk tickets`);
  if (SHAPE.first !== null && s.first !== SHAPE.first) out.push(`${s.first} tickets wait for none, wanted ${SHAPE.first}`);
  for (const k of ['screens', 'endpoints', 'chain', 'database']) if (s[k] < SHAPE[k]) out.push(`${k}: ${s[k]}, wanted at least ${SHAPE[k]}`);
  return out;
}

// The epic branch's last commit, from the journal: a landed ticket's merge, or a sync after it.
export const epicTip = (journal, epic) => journal.filter((e) => e.epic === epic && (e.type === 'epic_synced' || (e.type === 'mr_merged' && e.target === 'epic'))).sort((a, b) => a.seq - b.seq).at(-1)?.merge_sha ?? null;

// What the owner has to decide with the tickets, as the epic's summary lists it. MIRAI's own list
// (src/tickets/sitting.js) counts where it is there.
export function sittingItems(epicText) {
  const part = /^### Decisions for you\s*$([\s\S]*?)^#{2,3} /m.exec(epicText)?.[1] ?? '';
  return part.split('\n').filter((l) => /^\d+\.\s/.test(l)).map((l) => l.trim());
}
export const freezeOf = (set, extra) => ({ epic: set.epic, epic_path: set.path, epic_sha256: set.sha256, tickets: set.tickets.map((t) => ({ id: t.id, risk: t.risk, after: t.after, order: t.order, evidence: t.criteria.map((c) => c.evidence), api: apiCriteria(t), sha256: t.sha256 })), ...extra });

// The six tickets of the comparison (A.5), by a rule written down before the proof: the first ticket,
// one high-risk, two with screens, two that prove the API, each the earliest in order whose `after` is
// picked already. Null when that finds no six: then the separate set in compare/ is used.
export function pickSix(tickets) {
  const list = [...tickets].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id, 'en', { numeric: true }));
  const has = (kind) => (t) => (t.evidence ?? []).some((e) => new RegExp(`^${kind}`).test(e ?? ''));
  const api = (t) => t.api > 0;
  const wants = [(t) => !t.after.length, (t) => t.risk === 'high', api, api, has('screen'), has('screen')];
  const go = (picked, i) => {
    if (i === wants.length) return picked;
    for (const t of list) {
      if (picked.includes(t) || !wants[i](t) || !t.after.every((a) => picked.some((p) => p.id === a))) continue;
      const r = go([...picked, t], i + 1);
      if (r) return r;
    }
    return null;
  };
  return go([], 0)?.map((t) => t.id) ?? null;
}

// The ticket part of the last approval's page: the high-risk tickets whole, the others by title.
export function ticketLines({ set, shape, items }) {
  const evidence = (t) => Object.entries(t.criteria.reduce((o, c) => { const k = (c.evidence ?? '?').split(' ')[0]; o[k] = (o[k] ?? 0) + 1; return o; }, {})).map(([k, n]) => `${n} ${k}`).join(', ');
  const high = set.tickets.filter((t) => t.risk === 'high');
  return [
    `${shape.tickets} tickets, ${shape.high} high-risk, ${items} decision(s) for you on MIRAI's screen.`, '', '### High risk: read them whole', '', ...(high.length ? high.map((t) => `- ${t.id}: ${t.title} (${t.path})`) : ['None.']), '',
    '### The others', '', '| Ticket | What exists when it is done | After | Proven by |', '|---|---|---|---|',
    ...set.tickets.filter((t) => t.risk !== 'high').map((t) => `| ${t.id} | ${t.title} | ${t.after.join(', ') || '-'} | ${evidence(t)} |`), '',
  ];
}
