import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';

import { personaOf } from '../agent/names.js';
import { MiraiError, UsageError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { picked, recorded, recordWith, talk } from '../design/answers.js';
import { documentApproval } from '../documents/approval.js';
import { readFrontmatter } from '../lint/frontmatter.js';
import { lintPaths } from '../lint/lint.js';
import { contentHash } from '../sign/sign.js';
import { plain } from '../status/text.js';
import { atomicWrite, ensurePrivateDir } from '../store/files.js';

// Unit 58j (58j-P2): one list, one sitting, one signature. The ticket planner finishes the set and
// lists what only the owner can decide: the question, two or three options, one recommended, and for
// each option the exact lines it changes in which document. In a ticket her recommended line stands
// with the mark "(open) Q-n", so the set can't be approved by accident. You choose, in your session
// (your answers are unsigned drafts, bound to the set's text); a script writes the lines (never an
// agent); the lint and a fresh reader check once more; and one signature covers the
// changed documents, the epic and its tickets. More than MAX_ITEMS, and there is nothing to sign:
// the PRD needs another pass.

export const MAX_ITEMS = 10;
const FILE = /^(?:(?:prd|hld|lld|tech-note)\.md|tickets\/[A-Za-z0-9][A-Za-z0-9._-]{0,63}\.md|epic\.md)$/;
const refuse = (message, code, hint, next) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, ...(hint ? { hint } : {}), ...(next ? { next } : {}) });

const say = (max, description) => ({ type: 'string', minLength: 1, maxLength: max, description });
const list = (minItems, maxItems, item, description) => ({ type: 'array', minItems, maxItems, description, items: { type: 'object', additionalProperties: false, required: Object.keys(item), properties: item } });
const CHANGE = { file: { type: 'string', pattern: FILE.source, description: 'prd.md, hld.md, lld.md, tech-note.md, epic.md or tickets/<KEY>.md' }, find: say(2000, 'the text it replaces, copied exactly, once in the file'), replace: { type: 'string', maxLength: 2000 } };
export const ITEMS_SCHEMA = Object.freeze(list(0, 40, {
  id: { type: 'string', pattern: '^Q-[0-9]{1,4}$' },
  question: say(400, 'one question, in the owner\'s words, with what depends on it'),
  options: list(2, 3, { label: say(300, 'the choice and its main cost'), changes: list(0, 12, CHANGE, 'the exact edits this choice makes; [] when the documents already say it') }, 'the choices'),
  recommended: { type: 'integer', minimum: 1, maximum: 3, description: 'the option you recommend, counted from 1' },
}, 'on set: every question only the owner can answer, the whole list each time ([] when there is none)'));

// Her list, checked again here (a script writes files from it): null when it holds, else what is wrong.
export function itemsProblem(items) {
  if (!Array.isArray(items)) return 'has no items list';
  const text = (v, max) => typeof v === 'string' && v.length <= max;
  const change = (c) => FILE.test(c?.file ?? '') && text(c.find, 2000) && c.find.trim() !== '' && text(c.replace, 2000);
  const bad = items.find((i, n) => !/^Q-[0-9]{1,4}$/.test(i?.id ?? '') || items.findIndex((x) => x?.id === i.id) !== n || !text(i.question, 400)
    || !Array.isArray(i.options) || i.options.length < 2 || i.options.length > 3 || !i.options[i.recommended - 1]
    || !i.options.every((o) => text(o?.label, 300) && Array.isArray(o.changes) && o.changes.every(change)));
  return bad ? `has an item (${plain(String(bad?.id ?? 'no id')).slice(0, 20)}) that isn't its own Q-n, a question, two or three options with exact changes in the set's documents, and a recommendation` : null;
}

// The marks of `ids` taken out: "(open) Q-3" on a line she wrote for that item.
export const withoutMarks = (body, ids) => ids.reduce((t, id) => t.replace(new RegExp(`[ \\t]*\\(open\\)[ \\t]*${id}(?![0-9])`, 'gi'), ''), body);

// What the list and the documents don't agree on, as lint problems for her next launch: a change
// whose text isn't there once, and a mark with no item. `files`: { name: text }.
export function listProblems(items, files) {
  const out = [];
  const add = (file, reason) => out.push({ severity: 'error', file, line: 1, code: 'decision-list', reason });
  for (const i of items) {
    for (const [n, o] of i.options.entries()) for (const c of o.changes) {
      const times = files[c.file] === undefined ? null : files[c.file].split(c.find).length - 1;
      if (times !== 1) add(c.file, `${i.id}, option ${n + 1}: its text to replace is ${times === null ? 'in a document that isn\'t there' : times ? `there ${times} times` : 'not there'}: "${c.find.slice(0, 80)}"`);
    }
  }
  const known = new Set(items.map((i) => i.id));
  for (const [name, body] of Object.entries(files)) for (const m of body.matchAll(/\(open\)[ \t]*(Q-[0-9]+)/gi)) if (name.startsWith('tickets/') && !known.has(m[1])) add(name, `it is marked (open) ${m[1]}, which isn't in your list of decisions`);
  return out;
}

// The documents with your choices written in: { files: { name: text } (the changed ones), lost: [ids] }.
// `choices`: { Q-n: the option's number, from 1 }. Pure: two choices that need the same text lose the second.
export function applyChoices(items, choices, files) {
  const now = { ...files };
  const lost = [];
  for (const i of items) {
    const changes = i.options[choices[i.id] - 1].changes;
    const next = { ...now };
    if (!changes.every((c) => {
      if (next[c.file] === undefined || next[c.file].split(c.find).length !== 2) return false;
      next[c.file] = next[c.file].split(c.find).join(c.replace);
      return true;
    })) lost.push(i.id);
    else Object.assign(now, next);
  }
  const ids = items.map((i) => i.id);
  for (const n of Object.keys(now)) now[n] = withoutMarks(now[n], ids);
  return { files: Object.fromEntries(Object.entries(now).filter(([n, t]) => t !== files[n])), lost };
}

// Two questions whose answers can't both be written in, as lint problems for her: they are one question.
export function clashes(items, files) {
  const both = (a, b) => a.options.every((_, m) => b.options.every((__, n) => !applyChoices([a, b], { [a.id]: m + 1, [b.id]: n + 1 }, files).lost.length));
  // One whose own text isn't there clashes with nothing: listProblems names it.
  const sound = items.filter((a) => a.options.every((_, m) => !applyChoices([a], { [a.id]: m + 1 }, files).lost.length));
  return sound.flatMap((a, i) => sound.slice(i + 1).filter((b) => !both(a, b)).map((b) => ({ severity: 'error', file: 'epic.md', line: 1, code: 'decision-list', reason: `${a.id} and ${b.id} have options that change the same line: make them one question, or change lines apart` })));
}

// F360: the lint your answers are written in against, on the files the approval signs; `texts` ({ path:
// text }) is tried in place of what the files hold.
export const writtenLint = ({ base, epicPath, signing, registry, config, conn, project, repo, texts }) => lintPaths({ root: base, paths: [join(base, posix.dirname(epicPath))], registry, docsRoot: conn?.docsRoot ?? config.docs?.root ?? 'docs/mirai', project, repo, texts }).problems.filter((p) => p.severity === 'error' && signing.has(p.file));

// F360: every option written in before you are asked, in memory, each on top of the other items'
// recommended ones, as lint problems for her. `lint`: the errors of { name: text }, the changed files.
export function optionProblems(items, files, lint) {
  if (!items.length) return [];
  const pick = Object.fromEntries(items.map((i) => [i.id, i.recommended]));
  const attempt = (choices) => lint(applyChoices(items, choices, files).files);
  // What `was` doesn't hold already; the line may have moved.
  const added = (found, was) => {
    const left = was.map((p) => `${p.file} ${p.reason}`);
    return found.filter((p) => {
      const n = left.indexOf(`${p.file} ${p.reason}`);
      return n < 0 || !left.splice(n, 1);
    });
  };
  const say = (found, what) => found.map((p) => ({ ...p, reason: `${what} written in, line ${p.line} fails: ${p.reason}`, hint: `change the option's text in your list${p.hint ? ` (${p.hint})` : ''}` }));
  const base = attempt(pick);
  return [
    ...say(added(base, lint({})), `the options you recommend (${items.map((i) => `${i.id}, option ${i.recommended}`).join('; ')})`),
    ...items.flatMap((i) => i.options.flatMap((_, n) => (n + 1 === i.recommended ? [] : say(added(attempt({ ...pick, [i.id]: n + 1 }), base), `${i.id}, option ${n + 1}`)))),
  ];
}

// ---- The record, in the store (no agent reaches it) ---------------------------------------------

const sittingPath = (store, initiative) => join(store.dir, 'sittings', `${initiative}.json`);
export function readSitting(store, initiative) {
  const path = sittingPath(store, initiative);
  if (!existsSync(path)) return null;
  const r = JSON.parse(readFileSync(path, 'utf8'));
  if (itemsProblem(r?.items) !== null) throw refuse(`the list of decisions for ${initiative} doesn't read`, 'store-unreadable', `run the ticket planner again: mirai tickets ${initiative}`);
  return { answered: null, carried: [], points: [], earlier: [], ...r };
}
// The documents your choices changed that no signature covers yet, newest per path: { path: { item,
// kind, path, hash } }. They are yours: the set goes on from them.
export function yourDocs(store, initiative) {
  const r = readSitting(store, initiative);
  return Object.fromEntries([...(r?.carried ?? []), ...(r?.answered?.docs ?? [])].map((d) => [d.path, d]));
}
export const isYours = (store, initiative, bytes) => Object.values(yourDocs(store, initiative)).some((d) => d.hash === contentHash(bytes));
// The choices, as the approval shows them (answerLines), each with the very lines it took out (-) and wrote (+).
const linesOf = ({ changes }, id) => {
  const lines = changes.flatMap((c) => {
    const [was, is] = [c.replace ? c.find : c.find.replace(/\n$/, ''), c.replace].map((t) => (t ? withoutMarks(t, [id]).split('\n') : []));
    // Only what both begin and end with is left out: a line that moved, or one of two alike, is a change.
    while (was.length && is.length && was[0] === is[0]) [was, is].forEach((l) => l.shift());
    while (was.length && is.length && was.at(-1) === is.at(-1)) [was, is].forEach((l) => l.pop());
    return [...was.map((l) => `${c.file}: - ${l || '(an empty line)'}`), ...is.map((l) => `${c.file}: + ${l || '(an empty line)'}`)];
  });
  return lines.length ? lines : ['no line changes: the documents say it already'];
};
export const choiceRows = ({ items, choices, left = [] }) => items.map((i) => ({ id: i.id, question: i.question, chosen: i.options[choices[i.id] - 1].label, lines: linesOf(i.options[choices[i.id] - 1], i.id), recommended: choices[i.id] === i.recommended ? null : i.options[i.recommended - 1].label, left: left.includes(i.id) }));
// The items still waiting for you.
export function openItems(store, initiative) {
  const r = readSitting(store, initiative);
  return r && !r.answered ? r.items : [];
}
// The list of a finished run of the ticket planner, in place of the last one.
// `points`: the last reading's, each with the ticket planner's answer.
// The answers written in before she went over the set again are still shown to you at the signature.
export function newList(store, initiative, items, points = []) {
  const was = readSitting(store, initiative);
  const earlier = [...(was?.earlier ?? []), ...(was?.answered ? choiceRows({ items: was.items, ...was.answered }) : [])];
  writeSitting(store, initiative, { items, points, earlier, carried: Object.values(yourDocs(store, initiative)), answered: null });
}
export function writeSitting(store, initiative, record) {
  if (!record || !(record.items.length || record.carried?.length || record.points?.length || record.earlier?.length)) {
    rmSync(sittingPath(store, initiative), { force: true });
    return;
  }
  ensurePrivateDir(join(store.dir, 'sittings'));
  atomicWrite(sittingPath(store, initiative), `${JSON.stringify({ schema_version: 1, ...record }, null, 2)}\n`);
}

// ---- The sitting --------------------------------------------------------------------------------

// The initiative's documents a choice may change: { name: { path, text } }.
export function sittingFiles({ base, epicPath, tickets }) {
  const dir = posix.dirname(epicPath);
  const out = {};
  const add = (name, path) => {
    if (existsSync(join(base, path))) out[name] = { path, text: readFileSync(join(base, path), 'utf8') };
  };
  for (const n of ['prd.md', 'hld.md', 'lld.md', 'tech-note.md']) add(n, posix.join(dir, n));
  add('epic.md', epicPath);
  for (const t of tickets) add(`tickets/${posix.basename(t.path)}`, t.path);
  return out;
}

const setHash = (texts) => contentHash(Buffer.from(JSON.stringify(Object.entries(texts).sort(([a], [b]) => (a < b ? -1 : 1)))));
const textsOf = (files) => Object.fromEntries(Object.entries(files).map(([n, f]) => [n, f.text]));
const again = (initiative) => `run the ticket planner again: mirai tickets ${initiative}`;

// Where the list stands: null with no list, else { rec, files, texts, drafts, open, whole }. `drafts`: the
// answers your session recorded for the set as it is now ({ Q-n: { pick, left } }), unsigned; a changed
// document voids them. `whole`: the list still fits the documents, or, once the choices are written in,
// nothing changed them since (`changed`: the files that did).
export function sittingState({ store, initiative, base, epicPath, tickets }) {
  const rec = readSitting(store, initiative);
  if (!rec) return null;
  const files = sittingFiles({ base, epicPath, tickets });
  const texts = textsOf(files);
  const same = rec.drafts?.hash === setHash(texts);
  if (rec.writing && !same) throw refuse('MIRAI was stopped while it wrote your decisions into the documents', 'set-not-whole', `put them back, then run the same command again: git restore ${rec.writing.map(plain).join(' ')}`);
  const drafts = same ? rec.drafts.choices : {};
  const changed = Object.entries(rec.answered?.written ?? {}).filter(([path, w]) => !isAt(base, path, w.hash)).map(([path]) => path);
  return { rec, files, texts, drafts, changed, open: rec.answered ? [] : rec.items.filter((i) => !drafts[i.id]).map((i) => i.id), whole: rec.answered ? !changed.length : !listProblems(rec.items, texts).length };
}
const isAt = (base, path, hash) => existsSync(join(base, path)) && contentHash(readFileSync(join(base, path))) === hash;
const notWhole = (s, initiative) => refuse(s.changed.length ? `${s.changed.map(plain).join(', ')} changed after your choices were written` : 'the documents changed since the list of decisions was made', 'set-not-whole', s.changed.length ? `put it back as it was, or ${again(initiative)}` : again(initiative), `mirai tickets ${initiative}`);

// One answer recorded from your session. Choices already written into the documents are taken out first,
// when nothing changed them since (`ready()` before, `commit(paths)` after, as in `sitting`). Returns the line that says so.
export function recordChoice({ question, pick, ready, commit, ...at }) {
  const { store, initiative, base } = at;
  let s = sittingState(at);
  if (!s?.rec.items.length) throw refuse(`${initiative} has no open decisions`, 'no-decisions', `mirai show ${initiative}`);
  const { q: item, choice, left } = picked(s.rec.items, question, pick, 'on the list of decisions', (i) => i.options.map((_, k) => String(k + 1)));
  if (!s.whole) throw notWhole(s, initiative);
  const { written = {}, choices, left: by = [] } = s.rec.answered ?? {};
  if (choices) {
    ready();
    for (const [path, w] of Object.entries(written)) writeFileSync(join(base, path), w.before);
    s = { ...s, drafts: Object.fromEntries(Object.entries(choices).map(([id, p]) => [id, { pick: p, left: by.includes(id) }])), texts: textsOf(sittingFiles(at)) };
  }
  writeSitting(store, initiative, { ...s.rec, answered: null, drafts: { hash: setHash(s.texts), choices: { ...s.drafts, [item.id]: { pick: Number(choice), left } } } });
  if (choices) commit(Object.keys(written));
  return recorded(item.id, choice, item.options[choice - 1].label, left, sittingState(at).open);
}

export function decisionsBrief(at) {
  const { initiative } = at;
  const s = sittingState(at);
  if (!s?.rec.items.length) throw refuse(`${initiative} has no open decisions`, 'no-decisions', `mirai show ${initiative}`);
  if (s.rec.items.length > MAX_ITEMS) throw tooMany(s.rec.items.length, initiative);
  if (!s.whole) throw notWhole(s, initiative);
  const picks = s.rec.answered ? s.rec.answered.choices : Object.fromEntries(Object.entries(s.drafts).map(([k, d]) => [k, d.pick]));
  return talk({
    topic: `The decisions of ${initiative}'s ticket set`,
    persona: `${personaOf('mirai-ticket-planner')}, the ticket planner,`,
    purpose: `The epic and its tickets are written; these are the choices only the owner can make. Read the epic (${at.epicPath}) first. Under each option: the lines it takes out (-) and writes (+); show them to the owner with it.`,
    items: s.rec.items.map((i) => ({ id: i.id, text: i.question, options: i.options.map((o, k) => ({ letter: String(k + 1), text: o.label, lines: linesOf(o, i.id) })), recommendation: { letter: String(i.recommended), why: 'the ticket planner\'s own' }, settled: picks[i.id] ? `${picks[i.id]}, ${i.options[picks[i.id] - 1].label}` : null })),
    record: recordWith('tickets', initiative, 'Q-n', 'the option\'s number'),
    rules: s.rec.failed ? [`An answer couldn't be written in (${s.rec.failed}). When no other option is right, the owner has the ticket planner change the options: \`/mirai tickets ${initiative}\`.`] : [],
    after: `Start \`/mirai tickets ${initiative}\`: MIRAI writes the choices into the documents, and a fresh agent reads the result once (up to half an hour). Then the owner signs, in their terminal: \`mirai approve\`, as its "Next:" line says.`,
  });
}

const tooMany = (n, initiative) => refuse(`the set has ${n} open decisions; a sitting takes at most ${MAX_ITEMS}, so there is nothing to sign: the PRD needs another pass`, 'too-many', `settle them in the PRD (/mirai write ${initiative}), approve it, then: mirai tickets ${initiative}`);

// The choices written in and read once. null when no list waits; else { items, choices, left, docs: [{
// item, kind, path, hash }] (the PRD, HLD, LLD or note your choices changed) }.
// `write`: null for the approval, which writes nothing; else { ready, check, commit }. `ready()`: throws on
// the integration branch or with other changes in the work tree. `check(paths)`: renders the epic and lints
// the files this approval will sign, and throws when they can't stand (the files go back, and the answers
// behind it are open again). `commit(paths)`: these alone. `verify()`: one reading of the result; the
// same text isn't read again.
export async function sitting({ io, write, verify, now, ...at }) {
  const { store, initiative, base, epicPath, tickets } = at;
  const s = sittingState(at);
  if (!s) return null;
  const { rec, files, texts } = s;
  if (rec.items.length > MAX_ITEMS) throw tooMany(rec.items.length, initiative);
  if (rec.items.length && !s.whole) throw notWhole(s, initiative);
  let done = rec.answered ?? (rec.items.length ? null : { choices: {}, docs: [] });
  if (!done) {
    if (s.open.length) throw refuse(`${s.open.length} of the set's ${rec.items.length} decisions ${s.open.length === 1 ? 'has' : 'have'} no answer of yours for the text as it is now (${s.open.join(', ')}); nothing was written`, 'decisions-open', null, `mirai tickets --decisions ${initiative}`);
    if (!write) throw refuse('your decisions are recorded, but not written into the documents yet; nothing was signed', 'decisions-not-written', null, `mirai tickets ${initiative}`);
    const choices = Object.fromEntries(Object.entries(s.drafts).map(([id, d]) => [id, d.pick]));
    const r = applyChoices(rec.items, choices, texts);
    // The answers that change one of `names` (or every one) are open again; the next command names them.
    const reopen = (names, err, why) => {
      const changing = (some) => rec.items.filter((i) => i.options[choices[i.id] - 1].changes.some((c) => some.includes(c.file)));
      const ids = (changing(names).length ? changing(names) : rec.items).map((i) => i.id);
      writeSitting(store, initiative, { ...rec, writing: null, drafts: { ...rec.drafts, choices: Object.fromEntries(Object.entries(s.drafts).filter(([id]) => !ids.includes(id))) }, failed: `${ids.map((id) => `${id}, option ${choices[id]}`).join('; ')}: ${why}` });
      return Object.assign(err, { hint: `answer ${ids.join(' and ')} again; or, when no other option is right, have the ticket planner change the options: mirai tickets ${initiative}`, next: `mirai tickets --decisions ${initiative}` });
    };
    if (r.lost.length) throw reopen(rec.items.filter((i) => r.lost.includes(i.id)).flatMap((i) => i.options[choices[i.id] - 1].changes.map((c) => c.file)), refuse(`${r.lost.join(', ')}: your choices change the same line in two ways; nothing was written`, 'set-not-whole'), 'they change the same line in two ways');
    const docs = [];
    for (const [name, body] of Object.entries(r.files)) {
      const v = readFrontmatter(Buffer.from(files[name].text))?.value ?? {};
      if (!['prd', 'hld', 'lld', 'tech-note'].includes(v.type)) continue;
      // A choice changes a document you approved, never one you haven't.
      if (!documentApproval(store, v.id, Buffer.from(files[name].text)).approved && !isYours(store, initiative, Buffer.from(files[name].text))) throw refuse(`${files[name].path} isn't approved as it is now, so a choice can't change it`, 'input-not-approved', `read it, then: mirai approve ${v.id} --file ${files[name].path}`);
      docs.push({ item: v.id, kind: v.type, path: files[name].path, hash: contentHash(Buffer.from(body)) });
    }
    write.ready();
    const names = [...new Set(['epic.md', ...Object.keys(r.files)])];
    const paths = names.map((n) => files[n].path);
    writeSitting(store, initiative, { ...rec, writing: paths });
    try {
      for (const [name, body] of Object.entries(r.files)) writeFileSync(join(base, files[name].path), body);
      await write.check(new Set([...tickets.map((t) => t.path), ...paths]));
    } catch (err) {
      for (const n of names) writeFileSync(join(base, files[n].path), files[n].text);
      io.stderr.write('your choices were taken back: the documents are as they were\n');
      const found = err.found ?? [];
      throw reopen(Object.keys(files).filter((n) => found.some((p) => p.file === files[n].path)), err, found.map((p) => `${p.file}, line ${p.line}: ${p.reason}`).join('; ').slice(0, 1000) || err.message);
    }
    // What was there before, so an answer can still be changed in your session.
    const written = Object.fromEntries(names.map((n) => [files[n].path, { before: files[n].text, hash: contentHash(readFileSync(join(base, files[n].path))) }]));
    done = { choices, docs, written, left: Object.keys(choices).filter((id) => s.drafts[id].left), at: now().toISOString() };
    writeSitting(store, initiative, { ...rec, drafts: null, writing: null, failed: null, answered: done });
    io.stdout.write(`\nwritten: ${Object.keys(r.files).map((n) => plain(n)).join(', ') || 'nothing had to change'}\n`);
  }
  // Here, so that a commit that failed is made by the next run.
  if (write && done.written) write.commit(Object.keys(done.written));
  // What the last reader still saw, and what the ticket planner said to it: nothing she settled alone is
  // hidden from you.
  const shown = rec.points.filter((p) => p.answer !== 'listed');
  if (shown.length) io.stdout.write(`\npoints of the last reading, and what the ticket planner did with them:\n${shown.map((p) => `  ${p.answer === 'open' ? 'OPEN, no answer' : p.answer === 'changed' ? 'changed' : 'answered, no change'}${p.reason ? `: ${plain(p.reason)}` : ''}\n    ${plain(p.file)}:${p.line} (${p.certainty}) ${plain(p.problem)}`).join('\n')}\n`);
  // One you changed since an earlier list is no longer signed with this one: it has its own approval.
  const docs = Object.values(yourDocs(store, initiative)).filter((d) => isAt(base, d.path, d.hash));
  await verify();
  return { items: rec.items, choices: done.choices, left: done.left ?? [], earlier: rec.earlier, docs };
}
