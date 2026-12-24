import { parseCriteria, parseEvidence } from '../tickets/evidence.js';
import { tableIn } from './checks.js';
import { openMarks } from './open.js';

// Unit 58j (58j-P1): what a ticket needs, and who makes it. A ticket's "## Needs" has one row per
// criterion a person sees or calls (Evidence `screen` or `endpoint`); "Made by" cites the criterion
// or the file that delivers each named part. The checks here are what a script can know: the row is
// there, its cells say something, and the citation really holds the name. Whether it is true is
// Vera's (epic-checklist.md). The PRD's, the HLD's, the LLD's and the note's new tables share the
// same cell rules.

export const CELL_WORDS = 15;
const FILLER = /^(?:n\/?a|tb[dc]|todo|existing|exists|as needed|as usual|see (?:above|below)|as above|same|various|unknown|[?.…–—-]+)\.?$/i;
const NONE = /^none$/i;
export const PARTS = Object.freeze(['way in', 'calls', 'data', 'permission']);
export const NEEDS_COLUMNS = Object.freeze(['ac', ...PARTS, 'made by']);
const plain = (s) => String(s ?? '').replace(/`/g, '').trim();

// Whether a document's template is `type` at `from` or later: older approved ones stay valid.
export function templateFrom(value, type, from) {
  const m = new RegExp(`^${type}@v([0-9]+)$`).exec(String(value?.template ?? ''));
  return Boolean(m) && Number(m[1]) >= from;
}
export const hasNeeds = (value) => templateFrom(value, 'story', 5) || templateFrom(value, 'bug', 4);

// A section's table with `columns`, every cell filled, none filler, none over 15 words. Returns the
// table, or null. `line`: a one-line section (such as "Not applicable — <why>") that stands for it.
export function filledTable(doc, section, columns, add, { code, line = null }) {
  const h = doc.scan.headings.find((x) => x.level === 2 && x.text === section);
  if (!h) return null;
  const next = doc.scan.headings.find((x) => x.line > h.line && x.level <= 2);
  const text = doc.scan.lines.filter((l) => l.line > h.line && (!next || l.line < next.line) && l.kind === 'text' && (l.visible ?? l.text).trim());
  if (line && text.length === 1 && line.test((text[0].visible ?? text[0].text).trim())) return null;
  const t = tableIn(doc, section);
  const missing = columns.filter((c) => !t?.columns.includes(c));
  if (missing.length) {
    add({ code, line: h.line, column: 1, reason: `"${section}" needs a table with the columns: ${columns.join(', ')}` });
    return null;
  }
  for (const p of t.problems) add({ code, line: p.line, column: 1, reason: p.reason });
  for (const r of t.rows) for (const c of columns) checkCell(r, c, `${section}: ${plain(r.cells[columns[0]]) || 'a row'}`, add, code);
  return t;
}

// Whether the type, as this project's templates have it, has the section: a project's own template may
// have been approved before MIRAI's asked for it, and is never made unusable by an update.
const inType = (def, name) => [...(def.required_sections ?? []), ...(def.optional_sections ?? [])].includes(name);
// A section that every document of the type has from template v<from> on: a problem when it's gone.
export function sectionFrom(doc, def, from, name, hint, add, code) {
  if (!templateFrom(doc.value, def.name, from) || !inType(def, name)) return false;
  const has = doc.scan.headings.some((h) => h.level === 2 && h.text === name);
  if (!has) add({ code, line: doc.scan.headings.find((h) => h.level === 1)?.line ?? 1, column: 1, reason: `it has no "## ${name}"`, hint });
  return has;
}
export const SCREEN_COLUMNS = Object.freeze(['screen', 'route', 'reached from', 'shows', 'fr']);

export function checkCell(row, column, what, add, code) {
  const cell = plain(row.cells[column]);
  const at = { code, line: row.line, column: 1 };
  if (!cell) add({ ...at, reason: `${what}: "${column}" is empty`, hint: 'say it, or "none" where nothing is needed' });
  else if (FILLER.test(cell)) add({ ...at, reason: `${what}: "${column}" says "${cell}", which names nothing`, hint: 'name the thing itself: a route, a permission, a record, a file' });
  // "Made by" holds up to four citations, so it is as long as they are.
  else if (column !== 'made by' && cell.split(/\s+/).length > CELL_WORDS) add({ ...at, reason: `${what}: "${column}" has ${cell.split(/\s+/).length} words; a cell has at most ${CELL_WORDS}`, hint: 'the cell names the thing; the criterion says the rest' });
}

// ---- Names and citations -----------------------------------------------------------------------

// The names in a cell: what it puts in quotes or backticks. ['Roles'] for: link "Roles" on Team.
export const namesIn = (raw) => [...String(raw ?? '').matchAll(/`([^`]+)`|"([^"]+)"|“([^”]+)”/g)].map((m) => (m[1] ?? m[2] ?? m[3]).trim()).filter(Boolean);

const METHOD = /^(get|post|put|patch|delete)\s+/;
const same = (s) => String(s ?? '').replace(/[`"“”]/g, '').replace(/\{[^}/]*\}|<[^>/]*>|(?<=\/):[A-Za-z_]\w*/g, '{}').replace(/\s+/g, ' ').trim().toLowerCase();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Whether `text` holds the name whole: `/api/teams` isn't in `/api/teams/{id}/roles`, and a route
// named with another method isn't this one.
export function holdsName(text, name) {
  const n = same(name);
  const method = METHOD.exec(n)?.[1] ?? null;
  const bare = n.replace(METHOD, '');
  if (!bare) return false;
  const re = new RegExp(`(?:\\b(get|post|put|patch|delete)\\s+)?(?<![\\w./{-])${esc(bare)}(?![\\w/{-]|\\.\\w)`, 'g');
  return [...same(text).matchAll(re)].some((m) => !method || !m[1] || m[1] === method);
}

// "Made by": [{ part: one of PARTS or null (every part), ac } | { part, path, name } | { part, bad }].
export function citations(raw) {
  return String(raw ?? '').split(';').map((x) => x.trim()).filter(Boolean).map((x) => {
    const m = /^(way in|calls|data|permission)\s*:\s*(.+)$/i.exec(x);
    const part = m ? m[1].toLowerCase() : null;
    const rest = (m ? m[2] : x).trim();
    const ac = /^(AC-[A-Za-z0-9._-]+\.[0-9]+)$/i.exec(plain(rest));
    if (ac) return { part, ac: ac[1] };
    const f = /^(.+?)\s*›\s*(.+)$/.exec(rest);
    const path = f ? plain(f[1]) : '';
    if (f && /^[^\s].*[./]/.test(path)) return { part, path, name: plain(f[2]).replace(/^["“]|["”]$/g, '') };
    return { part, bad: plain(rest).slice(0, 80) };
  });
}

// A ticket's Needs rows: [{ ac, line, raw: { <column>: text } }].
export const needsRows = (doc) => (tableIn(doc, 'Needs')?.rows ?? []).map((r) => ({ ac: plain(r.cells.ac), line: r.line, raw: r.raw, cells: r.cells }));

// What a criterion promises. Its Given is what it starts from, so a name found only there is needed
// by it, not made by it. `calls` may be in its When: that is where an endpoint is named.
export function promises(criterion, part) {
  const said = { given: '', when: '', then: '' };
  let clause = null;
  const parts = [criterion.head, ...criterion.body].flatMap((l) => l.replace(/^\s*[-*+]\s+/, '').split(/(?<=^|[\s,;])(?=(?:given|when|then)\b)/i));
  for (const p of parts) {
    const m = /^(given|when|then)\b/i.exec(p);
    if (m) clause = m[1].toLowerCase();
    if (clause) said[clause] += ` ${p}`;
  }
  return part === 'calls' ? `${said.when} ${said.then}` : said.then;
}

// ---- One ticket (rule 1) -----------------------------------------------------------------------

export function checkNeeds(doc, def, add) {
  if (!hasNeeds(doc.value) || !inType(def, 'Needs')) return;
  const text = doc.scan.lines.map((l) => l.text ?? '').join('\n');
  const kinds = new Map(parseCriteria(text).map((c) => [c.ac.toLowerCase(), { ac: c.ac, kind: c.evidence === null ? null : parseEvidence(c.evidence)?.kind ?? null }]));
  if (!kinds.size) return; // no criterion at all: the ID rule says so
  const shown = [...kinds.values()].filter((k) => k.kind === 'screen' || k.kind === 'endpoint');
  const h = doc.scan.headings.find((x) => x.level === 2 && x.text === 'Needs');
  const at = { code: 'ticket-needs', line: h?.line ?? 1, column: 1 };
  if (!shown.length && !h) return;
  if (shown.length && !h) {
    add({ ...at, reason: `it has no "## Needs", and ${shown.map((k) => k.ac).join(', ')} ${shown.length === 1 ? 'is' : 'are'} proven on a screen or an endpoint`, hint: 'add ## Needs after ## Acceptance criteria: one row per such criterion' });
    return;
  }
  const t = filledTable(doc, 'Needs', NEEDS_COLUMNS, add, { code: 'ticket-needs', ...(shown.length ? {} : { line: /^Not applicable — \S/ }) });
  if (!t) return;
  const rows = needsRows(doc);
  for (const k of shown) {
    const n = rows.filter((r) => r.ac.toLowerCase() === k.ac.toLowerCase()).length;
    if (n !== 1) add({ ...at, reason: n ? `${k.ac} has ${n} rows in Needs` : `${k.ac} has no row in Needs, and its evidence is ${k.kind}`, hint: 'one row per criterion with Evidence screen or endpoint' });
  }
  for (const r of rows) {
    const where = { code: 'ticket-needs', line: r.line, column: 1 };
    const k = kinds.get(r.ac.toLowerCase());
    if (!k) {
      add({ ...where, reason: `Needs names ${r.ac || 'no criterion'}, which isn't one of the ticket's criteria` });
      continue;
    }
    if (k.kind === 'screen' && NONE.test(plain(r.raw['way in']))) add({ ...where, reason: `${r.ac} is proven on a screen, but nobody gets there: its way in is "none"`, hint: 'name the link, the menu item or the route a person uses, in quotes' });
    const cites = citations(r.raw['made by']);
    for (const c of cites.filter((x) => x.bad)) add({ ...where, reason: `${r.ac}: made by "${c.bad}" is neither a criterion nor a file with a name in it`, hint: 'write AC-<ticket>.<n>, or <path> › <the name in that file>; a part each: "way in: …; data: …"' });
    for (const part of PARTS) {
      const cell = String(r.raw[part] ?? '');
      if (!plain(cell) || NONE.test(plain(cell)) || FILLER.test(plain(cell))) continue;
      if (!namesIn(cell).length) add({ ...where, reason: `${r.ac}: "${part}" puts no name in quotes or backticks, so nothing can be looked up`, hint: 'for example: link "Roles" on the Team page; `POST /api/teams/{team}/roles`; `roles.manage`' });
      else if (!cites.some((c) => !c.bad && (c.part === null || c.part === part))) add({ ...where, reason: `${r.ac}: nothing in "Made by" says who makes its ${part}`, hint: `add "${part}: AC-<ticket>.<n>" or "${part}: <path> › <name>"` });
    }
  }
}

// ---- The set (rules 2 to 4 and 6; rule 5 is the graph lint's graph-files) ----------------------

// PRD "Who may do what": Map FR → true when some row limits it (its "who may" isn't everyone).
export function limitedFrs(prdDoc) {
  const out = new Map();
  for (const r of (prdDoc ? tableIn(prdDoc, 'Who may do what')?.rows : null) ?? []) {
    const limited = !/^everyone\b/i.test(plain(r.cells['who may']));
    for (const id of plain(r.cells.action).match(/\bFR-[0-9]+\b/g) ?? []) out.set(id, (out.get(id) ?? false) || limited);
  }
  return out;
}

// The line a shared file's two tickets both carry when their changes can't clash (rule 5).
const SHARED = /^\s*(?:[-*+]\s+)?Shared file:\s*(.+?):\s*only adds its own lines\.?\s*$/i;
export const sharedFiles = (text) => String(text ?? '').split('\n').map((l) => SHARED.exec(l)).filter(Boolean).map((m) => plain(m[1]).replace(/^\.\//, ''));

// `tickets`: the epic's, `all`: the folder's ({ value, doc, path }); `prd`: the parsed PRD or null;
// `repo`: repoReader, or null (what needs the code isn't checked); `adrTitle(id)`: an ADR's title.
// Problems: { code, severity, reason, hint }. A `graph-question` is a warning, given to Vera: a
// missing `after` that would close a cycle.
export function needsProblems({ tickets, all, prd = null, repo = null, adrTitle = () => '' }) {
  const out = [];
  const fail = (code, reason, hint) => out.push({ code, severity: 'error', reason, hint });
  const lower = (s) => String(s).toLowerCase();
  const byId = new Map(all.map((t) => [lower(t.value.id), t]));
  const chain = (t) => {
    const seen = new Set();
    const walk = (x) => {
      for (const a of Array.isArray(x?.value.after) ? x.value.after : []) {
        if (seen.has(lower(a))) continue;
        seen.add(lower(a));
        walk(byId.get(lower(a)));
      }
    };
    walk(t);
    return seen;
  };
  const criteria = new Map();
  for (const t of all) for (const c of parseCriteria(t.doc.text ?? '')) criteria.set(lower(c.ac), { ...c, ticket: t });
  // `t` needs `dep`: an error, or a question for Vera when dep already waits for t.
  const needAfter = (t, dep, why) => {
    const [a, b] = [String(t.value.id), String(dep.value.id)];
    if (chain(dep).has(lower(a))) out.push({ code: 'graph-question', severity: 'warning', reason: `${a} ${why}, which ${b} makes, but ${b} waits for ${a}: which of the two is wrong?`, hint: 'the ticket planner can\'t settle this with an after: it would close a cycle' });
    else fail('graph-needs-after', `${a} ${why}, which ${b} makes, but ${b} isn't in its after`, `add ${b} to ${t.path}'s after (its own after chain counts)`);
  };
  const limited = limitedFrs(prd);
  const gone = new Map(); // a cited file that isn't there → the rows citing it: said once
  const mine = tickets.filter((t) => hasNeeds(t.value));
  for (const t of mine) {
    const key = String(t.value.id);
    const before = chain(t);
    const rows = needsRows(t.doc);
    for (const r of rows) {
      const cites = citations(r.raw['made by']).filter((c) => !c.bad);
      for (const part of PARTS) {
        const cell = String(r.raw[part] ?? '');
        const names = NONE.test(plain(cell)) ? [] : namesIn(cell);
        const forPart = cites.filter((c) => c.part === null || c.part === part);
        if (!names.length || !forPart.length) continue;
        const found = new Set();
        for (const c of forPart) {
          if (c.ac) {
            const hit = criteria.get(lower(c.ac));
            if (!hit) {
              fail('graph-needs-cite', `${r.ac}: its ${part} is made by ${c.ac}, which no ticket has`, 'cite a criterion that exists, or add it to the ticket that makes this');
              names.forEach((n) => found.add(n));
              continue;
            }
            const owner = hit.ticket;
            const has = names.filter((n) => holdsName(promises(hit, part), n));
            has.forEach((n) => found.add(n));
            if (has.length && lower(owner.value.id) !== lower(key) && !before.has(lower(owner.value.id))) needAfter(t, owner, `needs ${has.map((n) => `"${n}"`).join(', ')} (${c.ac})`);
          } else if (repo) {
            const text = repo.text(c.path);
            const about = names.filter((n) => holdsName(n, c.name) || same(n).includes(same(c.name)) || same(c.name).includes(same(n)));
            if (text === null) gone.set(c.path, [...(gone.get(c.path) ?? []), r.ac]);
            else if (!text.includes(c.name)) fail('graph-needs-cite', `${r.ac}: ${c.path} doesn't contain "${c.name}"`, 'name it exactly as the file has it');
            about.forEach((n) => found.add(n));
          } else names.forEach((n) => found.add(n));
        }
        const lost = names.filter((n) => !found.has(n));
        if (lost.length) fail('graph-needs-cite', `${r.ac}: ${lost.map((n) => `"${n}"`).join(', ')} (its ${part}) isn't what ${forPart.map((c) => c.ac ?? c.path).join(', ')} delivers`, 'the cited criterion has to name it in its Then (an endpoint: in its When or Then), not only start from it in its Given; add that criterion where none does');
      }
    }
    // Rule 3: a limited requirement names its permission. When only some of the ticket's
    // requirements are limited, one row that names one is enough: which row it is, is Vera's.
    const frs = new Set([...(t.value.covers_fr ?? []), ...(t.value.covers_ac ?? []).map((a) => /^AC-(FR-[0-9]+)\./.exec(a)?.[1])].filter((x) => /^FR-/.test(x ?? '')));
    const strict = [...frs].filter((x) => limited.get(x));
    const none = rows.filter((r) => NONE.test(plain(r.raw.permission)));
    if (strict.length && none.length && (strict.length === frs.size || none.length === rows.length)) fail('graph-needs-permission', `${none.map((r) => r.ac).join(', ')} need${none.length === 1 ? 's' : ''} no permission, but the PRD limits ${strict.join(', ')} ("Who may do what")`, 'name the permission or the role that allows it, and who gives it to the person');
    // Rule 4: a part this ticket (or an ADR it follows) names, that isn't in the code and that
    // another ticket makes.
    if (repo) {
      const said = `${t.doc.scan.lines.filter((l) => l.kind === 'text').map((l) => l.text).join('\n')} ${(t.value.governed_by ?? []).map((a) => adrTitle(a) ?? '').join(' ')}`;
      const makers = new Map();
      for (const o of all) for (const f of Array.isArray(o.value.files_likely) ? o.value.files_likely : []) {
        const name = String(f).split('/').at(-1).replace(/\..*$/, '');
        if (/^[A-Z][a-z0-9]+[A-Z]/.test(name) && !repo.exists(f)) makers.set(name, [...(makers.get(name) ?? []), o]);
      }
      for (const [name, owners] of makers) {
        const ids = owners.map((o) => lower(o.value.id));
        if (ids.includes(lower(key)) || ids.some((i) => before.has(i)) || !new RegExp(`(?<!\\w)${esc(name)}(?!\\w)`).test(said)) continue;
        needAfter(t, owners[0], `names ${name}`);
      }
    }
    // Rule 6: nothing left open.
    const open = [...openMarks(t.doc).map((m) => m.line), ...t.doc.scan.lines.filter((l) => l.kind === 'text' && /^\W*Open:/i.test(l.text)).map((l) => l.line)];
    if (open.length) fail('graph-open', `${key} still has an open point (${t.path}, line ${[...new Set(open)].join(', ')})`, 'settle it from the documents, or put it to the owner as a decision; a builder has nobody to ask');
  }
  for (const [path, acs] of gone) fail('graph-needs-cite', `${[...new Set(acs)].join(', ')}: made by ${path}, which isn't in the project`, 'a file a ticket will add isn\'t there yet: cite that ticket\'s criterion');
  return out;
}
