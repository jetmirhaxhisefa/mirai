import { readdirSync } from 'node:fs';
import { basename, isAbsolute, join, posix, relative } from 'node:path';

import { adrSettings, listAdrs, workTreeReader } from '../adr/adr.js';
import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { readApprovedFile } from '../cli/human-move.js';
import { CONTEXT_DIR, contextKindOf } from '../lint/context.js';
import { INPUT_LIMITS } from '../launch/strict.js';
import { repoReader } from '../lint/repo.js';
import { plain } from '../status/text.js';
import { quoteLine } from './findings.js';

// Unit 58j: the plain reader. A fresh agent with a neutral prompt gets everything the builder will get
// (every document, the app's code) and one plain question. It replaced a checklist, a vocabulary and
// narrow inputs, which found 3 to 5 of 16 planted gaps where this found 16 (the blind check's first
// round, 24 December 2026). MIRAI asks for no form an honest answer could miss: a point whose quote
// isn't in its file is dropped, alone. What it does check is that the reader really read (`opened`).

export const READER_AGENT = 'mirai-reader';
export const READ_EPIC_STEP = 'read-epic';
export const READER_TURNS = 60;
export const READER_TIMEOUT_MS = 30 * 60_000;

// Compared on real documents before it was fixed, like PLAN_QUESTION (src/agent/plan-check.js): neither
// changes by a word without a new comparison run.
export const SET_QUESTION = 'You will build these tickets in this app with nobody to ask. A ticket may be started as soon as the tickets in its `after:` have landed, in any order. Read all the documents and the code they touch. Where would you have to stop, ask or guess, or where would you build something that turns out wrong or incomplete? List only points that matter for the result, not wording, format or style. For each: file, line, an exact quote, what is missing or wrong, what would go wrong in the product, and whether you\'re sure or it\'s only possible. If something looks odd but the documents or the code explain it, leave it out.';

export const said = (description) => ({ type: 'string', description });
export const POINT_SCHEMA = Object.freeze({
  type: 'object', required: ['file', 'quote', 'problem'],
  properties: { file: said('the file it is about'), line: said('its line, when you know it'), quote: said('the exact words there'), problem: said('what is missing or wrong'), consequence: said('what would go wrong in the product'), certainty: said('sure or possible') },
});
export const POINTS_SCHEMA = Object.freeze({ type: 'object', required: ['points'], properties: { points: { type: 'array', items: POINT_SCHEMA, description: 'every point, or [] when you found none' } } });

export const words = (v, max = 1000) => (typeof v === 'string' || typeof v === 'number' ? plain(String(v).replace(/\s+/g, ' ')).trim().slice(0, max) : '');
// One raw point as MIRAI keeps it, or null when it says nothing.
export const pointOf = (p) => (words(p?.problem) ? { file: words(p.file, 300).replace(/^`|`$/g, '').replace(/^\.\//, '').replace(/:\d+(?:[-–]\d+)?$/, ''), line: Number(/\d+/.exec(words(p.line, 20))?.[0]) || null, quote: words(p.quote, 2000), problem: words(p.problem), consequence: words(p.consequence), certainty: /^sure/i.test(words(p.certainty)) ? 'sure' : 'possible' } : null);

// The points of an answer: { points, dropped }, or null when there is no list. `textOf(file)`: the text
// of a file however the reader named it, or null. Markdown's own marks around a quote don't count.
const bare = (s) => s.replace(/[*_`"'“”‘’]/g, '');
export function pointsOf(answer, textOf) {
  if (!Array.isArray(answer?.points)) return null;
  const points = [];
  const dropped = [];
  for (const p of answer.points.map(pointOf).filter(Boolean)) {
    const text = textOf(p.file);
    const line = text === null ? null : quoteLine(text, p.quote, p.line ?? 1) ?? quoteLine(bare(text), bare(p.quote), p.line ?? 1);
    if (line === null) dropped.push({ id: `-${dropped.length + 1}`, why: 'its quote isn\'t in the file it names', quote: p.quote.slice(0, 200), what: p.problem });
    else points.push({ ...p, line });
  }
  return { points, dropped };
}

// Whether every one of `needed` was opened, and one of `code` when there is any: the names not opened,
// [] when it read enough. `opened`: the paths its Read calls named (a launch's `opened`).
export function notRead({ opened, root, needed, code = null }) {
  const names = opened.map((p) => (isAbsolute(p) && !relative(root, p).startsWith('..') ? relative(root, p) : p));
  const has = (d) => names.some((n) => n === d.path || (isAbsolute(n) && basename(n) === d.name));
  const missing = needed.filter((d) => !has(d)).map((d) => d.name);
  if (code && !names.some((n) => !isAbsolute(n) && code(n))) missing.push('any of the code');
  return missing;
}

// ---- A ticket set -------------------------------------------------------------------------------

// Unit 58h (58h-2): no file count; the bytes (with room for the index) only.
export function inputsFit(path, texts) {
  const bytes = Object.values(texts).reduce((n, t) => n + Buffer.byteLength(t), 0);
  const max = INPUT_LIMITS.bytes * 0.9;
  if (bytes > max) throw Object.assign(new MiraiError(`${path} and what it's checked against are ${Object.keys(texts).length + 1} files (${Math.round(bytes / 1024)} KiB): more than one check takes (${Math.round(max / 1024)} KiB)`, EXIT.BLOCKED), { code: 'verify-too-large', hint: 'split the epic, or check the document yourself' });
}

// Everything the builder of an epic's tickets gets: { inputs, docs: [{ name, path, needed }], textOf, code }. `subject`:
// verifySubject's, of an epic.
export function setInputs(subject) {
  const { store, base, path } = subject;
  const dir = posix.dirname(path);
  const docs = [];
  const texts = {};
  // `needed`: what a reading has to have opened. Good readers skip an ADR or a context file (the runs of
  // 24 December), never one of these.
  const add = (name, rel, text, needed = false) => {
    texts[name] = text;
    docs.push({ name, path: rel, needed });
  };
  add('epic.md', path, subject.text, true);
  for (const t of subject.files) add(`ticket-${String(t.id).toLowerCase()}.md`, t.path, t.bytes.toString('utf8'), true);
  for (const n of ['prd', 'hld', 'lld', 'tech-note', 'brief', 'interview', 'requirements']) {
    try {
      const d = readApprovedFile(base, base, posix.join(dir, `${n}.md`));
      add(`${n}.md`, d.path, d.bytes.toString('utf8'), ['prd', 'hld', 'lld', 'tech-note', 'brief'].includes(n));
    } catch {
      // this initiative has none
    }
  }
  const cited = new Set(subject.files.flatMap((t) => t.bytes.toString('utf8').match(/\bADR-[0-9]+\b/gi) ?? []).map((x) => x.toUpperCase()));
  for (const a of listAdrs(workTreeReader(store.checkout), adrSettings(subject.config))) if (a.initiative === posix.basename(dir) || cited.has(String(a.id).toUpperCase())) add(`${String(a.id).toLowerCase()}.md`, a.path, a.text);
  let context = [];
  try {
    context = readdirSync(join(store.checkout, CONTEXT_DIR)).filter((n) => contextKindOf(n)).sort();
  } catch {
    context = [];
  }
  const repo = repoReader(store.checkout);
  for (const n of context) add(`context-${n}`, `${CONTEXT_DIR}/${n}`, repo.text(`${CONTEXT_DIR}/${n}`) ?? '');
  inputsFit(path, texts);
  const inputs = { ...texts, 'index.json': `${JSON.stringify({ schema: 'mirai-inputs/1', files: docs.map(({ name, path: from }) => ({ name, path: from })) }, null, 2)}\n` };
  // However it is named: the input file, its path in the project, the end of that path, or a code file.
  const textOf = (file) => {
    const d = docs.find((x) => x.name === file || x.path === file) ?? docs.find((x) => file && (x.path.endsWith(`/${file}`) || file.endsWith(`/${x.name}`) || file.endsWith(`/${x.path}`)));
    return d ? texts[d.name] : repo.text(file);
  };
  // A new project has no code to open yet.
  const code = repo.sources(['.']).length ? (n) => !n.startsWith('.mirai/') && !docs.some((d) => d.path === n) : null;
  return { inputs, docs, textOf, code };
}

// The points as the verifier's record holds findings, so the approval, the rounds and the owner's answers
// work on them as they are: each is the author's to change or answer, and what stays open is the owner's.
export const findingsOfPoints = (points, docs) => points.map((p, i) => ({
  id: `P-${i + 1}`, layer: 'checklist', kind: 'decision', kind_reason: 'a point of the plain reader', decision_type: 'other', grade: p.certainty === 'sure' ? 'must-fix' : 'suggestion',
  where: { file: p.file, path: docs.find((d) => d.name === p.file)?.path ?? p.file, line: p.line, quote: p.quote }, what: p.problem, fix: p.consequence, consequence: p.consequence,
}));

// The job of a set's reading for runVerify's launch: what to ask with, and how the answer is judged.
// `read(r)`: { findings, dropped } or { problem }.
export function setReading(subject) {
  const { inputs, docs, textOf, code } = setInputs(subject);
  const root = subject.store.checkout;
  const read = (r) => {
    const got = pointsOf(r.structured, textOf);
    if (!got) return { problem: 'no list of points came back' };
    const missing = notRead({ opened: r.opened ?? [], root, needed: docs.filter((d) => d.needed), code });
    if (missing.length) return { problem: `it didn't open ${missing.slice(0, 6).join(', ')}${missing.length > 6 ? ` and ${missing.length - 6} more` : ''}` };
    return { findings: findingsOfPoints(got.points, docs), dropped: got.dropped };
  };
  return { agent: READER_AGENT, step: READ_EPIC_STEP, prompt: SET_QUESTION, inputs, schema: POINTS_SCHEMA, turns: READER_TURNS, timeoutMs: READER_TIMEOUT_MS, read };
}
