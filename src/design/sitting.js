// The design set's sitting (unit 65, decision 3): what `mirai approve <hld-id> --file …/hld.md`
// shows and asks on `full`, beside the screen code in src/cli/commands/approve-tech-note.js.
//
//   decisionItems / decisionsForYou: the HLD summary's numbered "Decisions for you", each with its lettered options,
//     the one marked (recommended) and the one the HLD is "Written for:" (62's lint holds the form);
//   arloCalls: the D-n lines the architect decided alone, "(Arlo's call)";
//   notesText / designNotesNotSigned: design-notes.md, written from your answers when they don't
//     match what's written, and checked line by line against your signed design_decision lines.

import { posix } from 'node:path';

function summarySection(doc, name) {
  const h = doc.scan.headings.find((x) => x.level === 3 && x.text === name);
  if (!h) return [];
  const next = doc.scan.headings.find((x) => x.line > h.line && x.level <= 3);
  return doc.scan.lines.filter((l) => l.kind === 'text' && l.line > h.line && (!next || l.line < next.line));
}

// Each numbered item under "Decisions for you", its wrapped lines joined: [{ n, question, options:
// { A: text, … }, letters, marks (how many are (recommended)), recommended, writtenFor, line }]. The lint
// (src/lint/hld.js) reads them here too, so what it lets through is what you are asked. Two items with
// the same number count by their place, as Markdown shows them.
export function decisionItems(doc) {
  const items = [];
  for (const l of summarySection(doc, 'Decisions for you')) {
    const t = l.visible ?? l.text;
    const m = /^ {0,3}([0-9]{1,3})[.)][ \t]+(.*)$/.exec(t);
    if (m) items.push({ n: Number(m[1]), text: m[2].trim(), line: l.line });
    else if (items.length && t.trim()) items.at(-1).text += ` ${t.trim()}`;
  }
  const own = new Set(items.map((x) => x.n)).size === items.length && items.every((x) => x.n < 100);
  return items.map(({ n, text: body, line }, at) => {
    const parts = body.split(/(?<=^|[\s.?(])([A-E]):\s+/);
    const letters = parts.filter((_, i) => i % 2 === 1);
    const texts = letters.map((_, i) => parts[2 * i + 2].replace(/\s*Written for:\s*[A-E]\.?\s*$/, '').replace(/[.;]\s*$/, '').trim());
    return {
      n: own ? n : at + 1, question: parts[0].trim(), letters, line,
      options: Object.fromEntries(letters.map((k, i) => [k, texts[i].replace(/\s*\(recommended\)/i, '')])),
      marks: (body.match(/\(recommended\)/gi) ?? []).length,
      recommended: letters.find((_, i) => /\(recommended\)/i.test(texts[i])) ?? null,
      writtenFor: /Written for:\s*([A-E])\b/.exec(body)?.[1] ?? null,
    };
  });
}
export const decisionsForYou = (doc) => decisionItems(doc).filter((d) => Object.keys(d.options).length >= 2 && d.writtenFor);

// The D-n lines marked "(Arlo's call)": [{ id, text, line }].
export function arloCalls(doc) {
  const h = doc.scan.headings.find((x) => x.level === 2 && x.text === 'Decisions');
  if (!h) return [];
  const next = doc.scan.headings.find((x) => x.line > h.line && x.level <= 2);
  return doc.scan.lines
    .filter((l) => l.kind === 'text' && l.line > h.line && (!next || l.line < next.line))
    .map((l) => ({ l, m: /^ {0,3}[-*+][ \t]+(?:\*\*)?(D-[0-9]+)(?:\*\*)?:\s*(.*\(Arlo's call\).*)$/.exec(l.visible ?? l.text) }))
    .filter((x) => x.m)
    .map((x) => ({ id: x.m[1], text: x.m[2].trim(), line: x.l.line }));
}

// The D-n lines' links to files: [{ d, link, rel }], `rel` the repo path.
export function decisionLinks(doc, path) {
  const h = doc.scan.headings.find((x) => x.level === 2 && x.text === 'Decisions');
  if (!h) return [];
  const next = doc.scan.headings.find((x) => x.line > h.line && x.level <= 2);
  const out = [];
  for (const l of doc.scan.lines) {
    if (l.line <= h.line || (next && l.line >= next.line) || l.kind !== 'text') continue;
    const m = /^ {0,3}[-*+][ \t]+(?:\*\*)?(D-[0-9]+)(?:\*\*)?:(.*)$/.exec(l.visible ?? l.text);
    if (!m) continue;
    for (const x of m[2].matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)) {
      if (/^[a-z]+:/i.test(x[1])) continue;
      out.push({ d: m[1], link: x[1], rel: posix.normalize(posix.join(posix.dirname(path), x[1])) });
    }
  }
  return out;
}

// The line for one note: "- Decision 2 (answer, 2026-11-27): B, where the HLD is written for A." or
// "- ADR-0002 (reject, 2026-11-27): <your reason>".
export function noteLine(n, date) {
  const one = (s) => String(s).replace(/[\r\n]+/g, ' ').trim();
  return n.decision === 'answer' ? `- ${n.ref} (answer, ${date}): ${n.answer}, where the HLD is written for ${n.written_for}.${n.reason ? ` Reason: ${one(n.reason)}` : ''}` : `- ${n.ref} (reject, ${date}): ${one(n.reason)}`;
}

export function notesText({ initiative, hld, round, notes, date }) {
  return [
    '---',
    `id: ${initiative}-design-notes`,
    'type: design-notes',
    'template: design-notes@v1',
    'owner: you',
    `created: "${date}"`,
    `hld: ${hld}`,
    `round: ${round}`,
    '---',
    `# Design notes: ${initiative}'s design set`,
    '',
    '## Notes',
    '',
    ...notes.map((n) => noteLine(n, date)),
    '',
  ].join('\n');
}

// The note lines that aren't one of your signed design_decision lines (the docs merge's check).
export function designNotesNotSigned(text, events) {
  const signed = new Set(events.filter((e) => e.type === 'design_decision' && e.by === 'human' && e.decision !== 'accept' && !(e.decision === 'answer' && e.answer === e.written_for)).map((e) => noteLine(e, '').replace(/, \)/, ')')));
  const bad = [];
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (!/^- /.test(line)) continue;
    const bare = line.replace(/, \d{4}-\d{2}-\d{2}\)/, ')');
    if (!signed.has(bare)) bad.push(line.slice(0, 60));
  }
  return bad;
}

// The sitting's round: one more than the last round your design decisions on this HLD had.
export function sittingRound(events, hld) {
  const last = events.filter((e) => e.type === 'design_decision' && e.hld === hld).map((e) => e.round).reduce((a, b) => Math.max(a, b), 0);
  return last + 1;
}
