import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { INPUT_LIMITS } from '../launch/strict.js';

// Unit 58h (58h-1, 58h-2; F231, F242): the one input fitter every ticket launch goes through.
//
// BKT-61's review was refused before its second lens launched: the ticket's documents were fitted
// to the launch's 32 files first, then the review added its own files on top (review.diff,
// review-files.json, related-tests.json, intent.md, …). Now a launch's files are fitted once, all
// together, to one budget: the launch's bytes (INPUT_LIMITS.bytes, 4 MiB). There is no file count.
//
// Each file has a rank. Required files (the ticket, the plan, the diff, the step's own files) never
// leave: if they alone don't fit, the step is refused before any launch, by name (inputs-too-large).
// The rest leave by name, lowest priority first (within a rank the last listed first; the changed
// files the largest first), until the folder and its index.json fit. What left is named in index.json's `left_out`, with its bytes; the agent can
// read it in the checkout or ask for it. The launch's own check (strict.js) stays as a backstop only:
// if it is ever hit on size, that is a MIRAI bug, with its own stop code.

// The order A.1 of the 58h spec sets: what the reviewer (or the developer) is asked to check first.
export const RANK = Object.freeze({
  required: 0,
  // The ADRs the ticket names (governed_by).
  adrNamed: 1,
  // The approved HLD, LLD and technical note.
  design: 2,
  // The epic, and the documents that define what the ticket covers.
  epic: 3,
  // The project's signed rules (.mirai/context/conventions-*.md, unit 56b: they win at the cap).
  context: 4,
  // A root CONTRIBUTING.md or CONVENTIONS.md.
  conventions: 5,
  // Other ADRs (the ADR context: the index, the last accepted ones, those for the initiative).
  adrOther: 6,
  // The approved plans of the epic's other tickets.
  sibling: 7,
  // The existing tests of the changed code (the review).
  related: 8,
  // The changed files whole (the review): the first to leave, the largest first.
  changed: 9,
});

// A file's rank from its name, for files a caller doesn't rank itself: the step's own files (any
// name not below) are required.
export function rankOf(name) {
  const n = String(name);
  if (/^changed-\d+\.txt$/.test(n)) return RANK.changed;
  if (/^related-\d+\.txt$/.test(n) || n === 'related-tests.json') return RANK.related;
  if (/^plan-.+\.md$/.test(n) && n !== 'plan-template.md') return RANK.sibling;
  if (n === 'adr-index.md' || /^adr-.+\.md$/.test(n)) return RANK.adrOther;
  if (/^context-conventions-.+\.md$/.test(n)) return RANK.context;
  if (/^conventions-.+\.md$/.test(n)) return RANK.conventions;
  if (n === 'epic.md' || /^doc-.+\.md$/.test(n)) return RANK.epic;
  if (['hld.md', 'lld.md', 'tech-note.md'].includes(n)) return RANK.design;
  return RANK.required;
}

const fail = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, hint });
const MIB = (b) => `${Math.round((b / 1024 / 1024) * 10) / 10} MiB`;
const bytesOf = (s) => Buffer.byteLength(String(s));

// The words a left-out file gets in index.json.
export const leftOutWhy = (budget) => `over the input cap (${MIB(budget)} for the whole folder): left out whole, by priority; read it in the checkout, or ask for it`;

// Fits `files` ([{ name, text, from?, path?, why?, rank?, required? }], in the order they should be
// listed) to `bytes`, index.json included. `index`: the index's other fields (schema, ticket, …);
// its `left_out` is kept and the fitter's own are added. With `index: null`, no index.json is written
// (a caller that writes its own) and `reserve` bytes are kept for it.
// Returns { inputs: { name: text } (index.json included unless index is null), index, files: [entry],
// left_out: [entry], dropped: [name] }. An entry: { name, from?, path?, why?, bytes }.
export function fitInputs(files, { bytes = INPUT_LIMITS.bytes, index = {}, reserve = 0 } = {}) {
  const seen = new Set();
  const list = [];
  for (const f of files) {
    if (!f || typeof f.name !== 'string' || typeof f.text !== 'string' || f.name === 'index.json') continue;
    // One file per name: the first wins (a caller's later copy of the same file is no second file).
    if (seen.has(f.name)) continue;
    seen.add(f.name);
    const rank = f.required ? RANK.required : Number.isInteger(f.rank) ? f.rank : rankOf(f.name);
    list.push({ ...f, rank, size: bytesOf(f.text) });
  }
  const required = list.filter((f) => f.rank === RANK.required);
  const requiredBytes = required.reduce((s, f) => s + f.size, 0);
  if (requiredBytes + reserve > bytes) {
    const big = [...required].sort((a, b) => b.size - a.size).slice(0, 3).map((f) => `${f.name} ${Math.round(f.size / 1024)} KiB`).join(', ');
    throw fail(`the launch's required inputs are ${MIB(requiredBytes)}, more than a launch takes (${MIB(bytes)}): ${big}`, 'inputs-too-large', 'split the ticket, or do this step yourself');
  }
  // The leaving order: the highest rank first; within a rank the last listed first (callers list in
  // order of need), but the changed files the largest first (A.1).
  const order = list.map((f, i) => ({ f, i })).filter((x) => x.f.rank !== RANK.required).sort((a, b) => b.f.rank - a.f.rank || (a.f.rank === RANK.changed ? b.f.size - a.f.size : 0) || b.i - a.i).map((x) => x.f.name);
  const out = new Set();
  const entry = (f) => ({ name: f.name, ...(f.from !== undefined ? { from: f.from } : {}), ...(f.path !== undefined ? { path: f.path } : {}), ...(f.why !== undefined ? { why: f.why } : {}), bytes: f.size });
  const build = () => {
    const kept = list.filter((f) => !out.has(f.name));
    const dropped = list.filter((f) => out.has(f.name));
    const left = dropped.map((f) => ({ ...(f.path !== undefined ? { path: f.path } : f.from !== undefined ? { path: f.from } : {}), name: f.name, why: leftOutWhy(bytes), bytes: f.size }));
    const idx = index === null ? null : { ...index, files: kept.map(entry), left_out: [...(Array.isArray(index.left_out) ? index.left_out : []), ...left] };
    const text = idx === null ? '' : `${JSON.stringify(idx, null, 2)}\n`;
    const total = kept.reduce((s, f) => s + f.size, 0) + (idx === null ? reserve : bytesOf(text));
    return { kept, dropped, left, idx, text, total };
  };
  let b = build();
  for (const name of order) {
    if (b.total <= bytes) break;
    out.add(name);
    b = build();
  }
  if (b.total > bytes) throw fail(`the launch's required inputs and their index are more than a launch takes (${MIB(bytes)})`, 'inputs-too-large', 'split the ticket, or do this step yourself');
  const inputs = Object.fromEntries(b.kept.map((f) => [f.name, f.text]));
  if (b.idx !== null) inputs['index.json'] = b.text;
  return { inputs, index: b.idx, files: b.kept.map(entry), left_out: b.left, dropped: b.dropped.map((f) => f.name) };
}

// A ticket's fitted inputs (planInputs's result) with a step's own files added, fitted again as one
// folder: the step's files are required unless they say otherwise; the documents given before keep
// their ranks and leave first. `added`: [{ name, text, why?, from?, path?, rank?, required? }].
// `index`: fields to set on the index (they replace the given index's). Returns fitInputs's result.
export function withStepFiles(given, added = [], { bytes = INPUT_LIMITS.bytes, index = {}, drop = [] } = {}) {
  const ranks = given.ranks ?? {};
  const base = (given.index?.files ?? []).filter((e) => !drop.includes(e.name) && typeof given.inputs?.[e.name] === 'string').map((e) => ({ ...e, text: given.inputs[e.name], rank: ranks[e.name] ?? rankOf(e.name) }));
  const step = added.map((a) => ({ from: 'MIRAI', ...a, required: a.required ?? a.rank === undefined }));
  const { files: _files, ...rest } = given.index ?? {};
  return fitInputs([...base, ...step], { bytes, index: { ...rest, ...index } });
}

// What the fitter left out of a launch, from its index.json, for the launch's run-log line (58h's
// What's logged): [{ name, why, bytes }], at most 40.
export function leftOutOf(inputs) {
  try {
    const idx = JSON.parse(inputs?.['index.json'] ?? 'null');
    return (Array.isArray(idx?.left_out) ? idx.left_out : []).filter((x) => x && typeof x.name === 'string' && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(x.name) && Number.isSafeInteger(x.bytes)).slice(0, 40).map((x) => ({ name: x.name, why: 'over the input cap', bytes: x.bytes }));
  } catch {
    return [];
  }
}

// The last fit before any launch (src/agent/run.js, right before the launch is prepared): a folder
// that already fits is passed as it is (every ticket step fits its own above); one that doesn't
// (a builder that adds files on its own: a document step, a research round) is fitted here, its
// index.json kept and told what left. So no launch is ever refused for its size; a required file too
// large is refused before the launch, by name (inputs-too-large).
export function fitLaunch(inputs, { bytes = INPUT_LIMITS.bytes } = {}) {
  if (inputs === null || typeof inputs !== 'object' || Array.isArray(inputs)) return inputs;
  const entries = Object.entries(inputs);
  if (entries.some(([, t]) => typeof t !== 'string')) return inputs;
  if (entries.reduce((s, [, t]) => s + bytesOf(t), 0) <= bytes) return inputs;
  let index = null;
  try {
    index = typeof inputs['index.json'] === 'string' ? JSON.parse(inputs['index.json']) : null;
  } catch {
    index = null;
  }
  const own = index && typeof index === 'object' && !Array.isArray(index) ? index : {};
  const known = new Map((Array.isArray(own.files) ? own.files : []).map((e) => (typeof e === 'string' ? { name: e } : e)).filter((e) => e && typeof e.name === 'string').map((e) => [e.name, e]));
  const files = entries.filter(([n]) => n !== 'index.json').map(([name, text]) => {
    const e = known.get(name) ?? {};
    return { name, text, ...(e.from !== undefined ? { from: e.from } : {}), ...(e.path !== undefined ? { path: e.path } : {}), ...(e.why !== undefined ? { why: e.why } : {}) };
  });
  const { files: _files, ...rest } = own;
  return fitInputs(files, { bytes, index: rest }).inputs;
}
