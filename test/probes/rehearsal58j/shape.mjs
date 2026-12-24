// The planned set: read from the documents MIRAI wrote, checked against the shape, and frozen. Pure
// but for readSet.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WT, mode, sha256 } from './config.mjs';

export async function readSet(root, initiative = null) {
  const { readFrontmatter } = await import(`${WT}/src/lint/frontmatter.js`);
  const base = join(root, 'docs', 'mirai');
  const found = readdirSync(base).filter((d) => initiative === null || d === initiative).flatMap((d) => (existsSync(join(base, d, 'tickets')) ? readdirSync(join(base, d)).filter((f) => /^epic-.*\.md$/.test(f)).map((f) => ({ d, f })) : []));
  // The sample app keeps a finished epic of its own (due dates): with several, name the initiative.
  if (found.length !== 1) throw new Error(`${found.length} epics under docs/mirai: ${found.map((x) => `${x.d}/${x.f}`).join(', ') || 'none'}; name the initiative`);
  const dir = join(base, found[0].d);
  const text = readFileSync(join(dir, found[0].f), 'utf8');
  const files = readdirSync(join(dir, 'tickets')).filter((f) => f.endsWith('.md')).sort();
  const tickets = files.map((f) => {
    const t = readFileSync(join(dir, 'tickets', f), 'utf8');
    const v = readFrontmatter(t).value;
    return { id: String(v.id), risk: v.risk, after: v.after ?? [], covers_fr: v.covers_fr ?? [], files: v.files_likely ?? [], order: v.order ?? null, title: /^# (.+)$/m.exec(t)?.[1] ?? '', path: `docs/mirai/${found[0].d}/tickets/${f}`, sha256: sha256(t), criteria: criteriaOf(t), text: t };
  });
  return { initiative: found[0].d, epic: String(readFrontmatter(text).value.id), path: `docs/mirai/${found[0].d}/${found[0].f}`, sha256: sha256(text), text, tickets };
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

export function shapeOf(tickets) {
  const ev = tickets.flatMap((t) => t.criteria.map((c) => c.evidence ?? ''));
  return {
    tickets: tickets.length, high: tickets.filter((t) => t.risk === 'high').length, criteria: ev.length,
    screens: ev.filter((e) => /^screen/.test(e)).length, endpoints: ev.filter((e) => /^endpoint/.test(e)).length,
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

// What the owner has to decide in the sitting, from the epic's summary (today's place for it).
export function sittingItems(epicText) {
  const part = /^### Decisions for you\s*$([\s\S]*?)^#{2,3} /m.exec(epicText)?.[1] ?? '';
  return part.split('\n').filter((l) => /^\d+\.\s/.test(l)).map((l) => l.trim());
}
export const freezeOf = (set, extra) => ({ epic: set.epic, epic_path: set.path, epic_sha256: set.sha256, tickets: set.tickets.map(({ id, risk, after, order, criteria, sha256: h }) => ({ id, risk, after, order, evidence: criteria.map((c) => c.evidence), sha256: h })), ...extra });

// The six tickets of the comparison (A.5), by a rule written down before the proof: the first ticket,
// one high-risk, two with screens, two with endpoints, each the earliest in order whose `after` is
// picked already. Null when that finds no six: then the separate set in compare/ is used.
export function pickSix(tickets) {
  const list = [...tickets].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id, 'en', { numeric: true }));
  const has = (kind) => (t) => (t.evidence ?? []).some((e) => new RegExp(`^${kind}`).test(e ?? ''));
  const wants = [(t) => !t.after.length, (t) => t.risk === 'high', has('endpoint'), has('endpoint'), has('screen'), has('screen')];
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

// The page for the sitting: what the owner reads, short enough for 20 to 30 minutes.
export function sittingPage({ set, shape, items, documents, command }) {
  const evidence = (t) => Object.entries(t.criteria.reduce((o, c) => { const k = (c.evidence ?? '?').split(' ')[0]; o[k] = (o[k] ?? 0) + 1; return o; }, {})).map(([k, n]) => `${n} ${k}`).join(', ');
  const high = set.tickets.filter((t) => t.risk === 'high');
  return [
    `# The sitting: ${set.epic}`, '',
    `${shape.tickets} tickets, ${shape.high} high-risk. You need 20 to 30 minutes. Your minutes are measured, so stay with it, or say when you break off.`, '',
    `## 1. Your decisions (${items.length}, about 10 minutes)`, '', ...(items.length ? items : ['None.']), '',
    '## 2. The high-risk tickets (about 8 minutes)', '', 'Read each one whole. You will read their plans later, too.', '', ...high.map((t) => `- ${t.id}: ${t.title} (${t.path})`), '',
    '## 3. The others (about 5 minutes)', '', 'Read the titles. Is something missing, or here that you did not ask for?', '', '| Ticket | What exists when it is done | After | Proven by |', '|---|---|---|---|',
    ...set.tickets.filter((t) => t.risk !== 'high').map((t) => `| ${t.id} | ${t.title} | ${t.after.join(', ') || '-'} | ${evidence(t)} |`), '',
    '## 4. Sign or send back (about 2 minutes)', '', `In this terminal, the next screen is MIRAI's: \`${command}\`. "a" signs, "r" sends it back with one line.`, '',
    '## If you want to look something up', '', ...documents.map((d) => `- ${d.path} (${d.words} words)`), '',
  ].join('\n');
}
