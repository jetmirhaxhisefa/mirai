// New critical journeys from an epic (unit 42, Scope 7; design/01 §10, unit 36). When a feature
// creates a critical journey, the ticket planner writes it under the epic's "## New critical
// journeys" in journeys.md's own form (### J-n, Steps, "Why critical:", "E2E test: none yet"), and
// lists it under "Decisions for you". Approving the set adds each block to
// .mirai/context/journeys.md, before its "## Sources", as a change you approve with it: a second
// signed line, journeys.md's own (kind context), in the same step.

import { tableIn } from '../lint/checks.js';
import { scanMarkdown } from '../lint/markdown.js';

export const NEW_JOURNEYS = 'New critical journeys';

// The journey blocks under the epic's section: [{ id, title, text }], `text` the block as written
// (its ### heading line to the next ### or ## heading). Empty when the section holds none.
export function newJourneys(text, section = NEW_JOURNEYS) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let inSection = false;
  let fence = null;
  let cur = null;
  const close = () => {
    if (cur) {
      while (cur.lines.length && cur.lines.at(-1).trim() === '') cur.lines.pop();
      out.push({ id: cur.id, title: cur.title, text: cur.lines.join('\n') });
    }
    cur = null;
  };
  for (const l of lines) {
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(l);
    if (f) fence = fence ? (l.trim().startsWith(fence) ? null : fence) : f[1];
    if (!fence && /^ {0,3}#{1,2}[ \t]/.test(l)) {
      close();
      inSection = /^ {0,3}##[ \t]+(.*?)[ \t]*#*[ \t]*$/.exec(l)?.[1] === section;
      continue;
    }
    if (!inSection) continue;
    const h = !fence && /^ {0,3}###[ \t]+(J-[0-9]+)\b[: \t—-]*(.*)$/.exec(l);
    if (h) {
      close();
      cur = { id: h[1], title: h[2].trim(), lines: [l.trim()] };
      continue;
    }
    if (cur) cur.lines.push(l);
  }
  close();
  return out;
}

// The feature map's journeys: { J-n: name }. It numbers them in journeys.md's own series.
export const mapJourneys = (mapText) => Object.fromEntries([...String(mapText ?? '').matchAll(/^[ \t]*\|[ \t]*(J-[0-9]+):[ \t]*([^|\n]*?)[ \t]*\|/gm)].map((m) => [m[1], m[2]]));

// F367: the source row of journeys.md that is this PRD, or the next free number for it: { id, there, table }.
export function prdSource(text, prd) {
  const table = tableIn({ scan: scanMarkdown(text) }, 'Sources');
  const row = table?.rows.find((r) => Object.values(r.raw).some((c) => c.split(/[`()[\]<>\s]+/).includes(prd)));
  const last = Math.max(0, ...[...text.matchAll(/\bS-([0-9]+)\b/g)].map((m) => Number(m[1])));
  return { id: row ? row.cells.id : `S-${last + 1}`, there: Boolean(row), table };
}

// The text with the PRD's row, when a block cites its number and it has none yet: { text, row? } or { problem }
// when a block's only sources are other epics' PRDs, as after another set took the number she was given.
// `here`: the PRD is in the repo; one in your own document store is named, as approved by you.
function withPrdRow(text, blocks, { prd, date, here }) {
  const { id, there, table } = prdSource(text, prd);
  const others = (table?.rows ?? []).filter((r) => r.cells.id !== id && /^The approved PRD\b/.test(r.cells.source ?? '')).map((r) => r.cells.id);
  const cited = blocks.map((b) => ({ b, ids: b.text.match(/\bS-[0-9]+\b/g) ?? [] }));
  const wrong = cited.find((c) => c.ids.length && c.ids.every((s) => others.includes(s)));
  if (wrong) return { problem: `${wrong.b.id} cites ${wrong.ids[0]}, another epic's PRD: cite ${id} as well, this one's${there ? '' : ', whose row the approval adds'}` };
  if (there || !table || !cited.some((c) => c.ids.includes(id))) return { text };
  const cells = { id, source: here ? 'The approved PRD' : `The approved PRD ${prd}`, where: here ? `\`${prd}\`` : 'you said', date };
  const row = `| ${table.columns.map((c) => cells[c] ?? '').join(' | ')} |`;
  const lines = text.split('\n');
  lines.splice(table.rows.at(-1)?.line ?? table.line + 1, 0, row);
  return { text: lines.join('\n'), row };
}

// journeys.md with the blocks added before its "## Sources" (or at its end), and this PRD's source row: { text, blocks, row? } or { problem }
// when a J-n is already in it, or names another journey in the feature map (58j). A block an earlier approval
// of the set wrote there is left out of `blocks`: the same text, but for its test, which may be named since.
export function addJourneys(journeysText, all, mapText = '', source = null) {
  let text = String(journeysText).replace(/\r\n?/g, '\n');
  const bare = (b) => b.text.replace(/^E2E test:.*$/m, '').trim();
  const there = newJourneys(text, 'Journeys').map(bare);
  const blocks = all.filter((b) => !there.includes(bare(b)));
  if (!blocks.length) return { text, blocks };
  const map = mapJourneys(mapText);
  const same = (a, b) => a.toLowerCase().replace(/\s+/g, ' ').trim() === b.toLowerCase().replace(/\s+/g, ' ').trim();
  const free = 1 + Math.max(0, ...[...Object.keys(map), ...[...text.matchAll(/^ {0,3}###[ \t]+(J-[0-9]+)\b/gm)].map((m) => m[1])].map((id) => Number(id.slice(2))));
  for (const b of blocks) if (Object.hasOwn(map, b.id) && !same(map[b.id], b.title)) return { problem: `feature-map.md already has ${b.id} for another journey ("${map[b.id].slice(0, 60)}"), and both files share one series: the next free number is J-${free}` };
  for (const b of blocks) {
    if (new RegExp(`^ {0,3}###[ \\t]+${b.id}\\b`, 'm').test(text)) return { problem: `journeys.md already has ${b.id}: number the new journey on from the last one` };
  }
  const sourced = source ? withPrdRow(text, blocks, source) : { text };
  if (sourced.problem) return sourced;
  const { row } = sourced;
  text = sourced.text;
  const add = blocks.map((b) => b.text).join('\n\n');
  const at = text.search(/^## Sources[ \t]*$/m);
  if (at < 0) return { text: `${text.replace(/\n+$/, '')}\n\n${add}\n`, blocks, row };
  return { text: `${text.slice(0, at).replace(/\n+$/, '')}\n\n${add}\n\n${text.slice(at)}`, blocks, row };
}

// A new journeys.md (unit 58j), in its template's form: no journey and no source yet.
export const firstJourneys = ({ project, date }) => `---
id: critical-journeys
type: journeys
template: journeys@v1
owner: product-owner
updated: "${date}"
---
# Critical journeys: ${project}

## Journeys

## Sources

| ID | Source | Where | Date |
|---|---|---|---|
`;
