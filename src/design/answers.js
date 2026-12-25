import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';

import { MiraiError, UsageError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { readApprovedFile } from '../cli/human-move.js';
import { adrSettings, listAdrs, workTreeReader } from '../adr/adr.js';
import { personaOf } from '../agent/names.js';
import { brief } from '../brainstorm/engine.js';
import { documentApproval } from '../documents/approval.js';
import { readFrontmatter } from '../lint/frontmatter.js';
import { parseDocument } from '../lint/lint.js';
import { contentHash } from '../sign/sign.js';
import { plain } from '../status/text.js';
import { docsStoreFor } from '../store/connectors/index.js';
import { atomicWrite, ensurePrivateDir } from '../store/files.js';
import { openStore } from '../store/home.js';
import { readJournal } from '../store/journal.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';
import { decisionLinks, decisionsForYou, notesText, sittingRound } from './sitting.js';

// Unit 58j: the design set's questions (each "Decision for you" of the HLD, each proposed ADR it
// links) answered in your session, before the approval. An answer is a draft: unsigned, in the store,
// bound to the hash of the document it answers, so changed text voids it. The approval of the HLD
// shows them in words and signs them; nothing else takes one for your decision. One that asks for
// another design becomes design-notes.md, which the architect's next run takes.

const refuse = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, hint });
const fileOf = (store, initiative) => join(store.dir, 'sittings', 'design', `${initiative}.json`);

// { answers: { <id>: { hash, pick, left, reason? } }, notes: [{ hld, round, seq, events, rows }] }; `notes`:
// the answers already given to the architect, for the same signature, and their words for its screen.
export function readAnswers(store, initiative) {
  const path = fileOf(store, initiative);
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : { answers: {}, notes: [] };
}
function writeAnswers(store, initiative, record) {
  ensurePrivateDir(join(store.dir, 'sittings'));
  ensurePrivateDir(join(store.dir, 'sittings', 'design'));
  atomicWrite(fileOf(store, initiative), `${JSON.stringify({ schema_version: 1, ...record }, null, 2)}\n`);
}
export const clearAnswers = (store, initiative) => rmSync(fileOf(store, initiative), { force: true });

// The questions of the set as it is now: [{ id, ref, question, options, recommended, writtenFor, hash,
// path }]. `proposed`: the proposed ADRs the HLD's Decisions link.
export function setQuestions({ path, bytes, doc, proposed }) {
  return [
    ...decisionsForYou(doc).map((d) => ({ id: `Decision-${d.n}`, ref: `Decision ${d.n}`, question: d.question, options: d.options, recommended: d.recommended ?? d.writtenFor, writtenFor: d.writtenFor, hash: contentHash(bytes), path })),
    ...proposed.map((a) => ({ id: a.id, ref: a.id, question: `Accept ${a.id}, "${a.title}"?`, options: { yes: 'accept it with the design', no: 'reject it, with a reason for the architect' }, recommended: 'yes', writtenFor: 'yes', hash: contentHash(a.bytes), path: a.path, adr: true })),
  ];
}

// Answers signed before 58j asked for another design, and neither a run of the architect nor an approval
// of the HLD came after them.
function signedPending(events, initiative) {
  const last = events.filter((e) => e.type === 'design_decision' && e.item === initiative && (e.decision === 'reject' || (e.decision === 'answer' && e.answer !== e.written_for))).at(-1);
  return Boolean(last) && !events.some((e) => e.seq > last.seq && ((e.type === 'design_run' && e.item === initiative && e.state === 'done') || (e.type === 'approval' && e.by === 'human' && e.kind === 'hld' && e.item === last.hld && e.decision !== 'rejected')));
}

// Where the answers stand: { rows: [{ q, a }], open: [ids], differ: [rows], pending }. `pending`: your
// last answers went to the architect, and no run of his has finished since.
export function answerState({ store, initiative, questions, events = readJournal(store).events }) {
  const rec = readAnswers(store, initiative);
  const rows = questions.map((q) => ({ q, a: rec.answers[q.id]?.hash === q.hash ? rec.answers[q.id] : null }));
  const run = events.filter((e) => e.type === 'design_run' && e.item === initiative && e.state === 'done').at(-1);
  return { rows, notes: rec.notes, open: rows.filter((r) => !r.a).map((r) => r.q.id), differ: rows.filter((r) => r.a && r.a.pick !== r.q.writtenFor), pending: (rec.notes.at(-1)?.seq ?? -1) >= (run?.seq ?? 0) || signedPending(events, initiative) };
}

// The answers as the journal's design_decision fields.
export const answerEvents = (rows) => rows.map(({ q, a }) => (!q.adr ? { ref: q.ref, decision: 'answer', answer: a.pick, written_for: q.writtenFor, ...(a.reason ? { reason: a.reason } : {}) }
  : a.pick === 'yes' ? { ref: q.ref, decision: 'accept' } : { ref: q.ref, decision: 'reject', reason: a.reason }));

export const nextRound = (events, hld, notes) => sittingRound(events, hld) + notes.length;

// The set on `full`, as the session answers it: { store, conn, config, hld, questions, state, approved }
// or null when no HLD is there to answer.
export function designAnswers({ cwd, env, initiative, store = openStore({ cwd, env }) }) {
  const { conn } = docsStoreFor({ cwd, env, store });
  const path = conn.pathOf('hld', initiative);
  if (!existsSync(path)) return null;
  const read = readApprovedFile(conn.base, conn.base, path);
  const doc = parseDocument(read.bytes.toString('utf8').replace(/\r\n?/g, '\n'), read.path);
  const track = existsSync(conn.pathOf('prd', initiative)) ? readFrontmatter(readApprovedFile(conn.base, conn.base, conn.pathOf('prd', initiative)).bytes)?.value?.track : null;
  if (track !== 'full') return null;
  const config = trustedConfig(snapshot({ cwd, env }));
  const links = new Set(decisionLinks(doc, read.path).map((l) => l.rel));
  const proposed = listAdrs(workTreeReader(conn.base), adrSettings(config)).filter((a) => a.mirai && a.status === 'proposed' && links.has(a.path));
  const questions = setQuestions({ path: read.path, bytes: read.bytes, doc, proposed });
  return { store, conn, config, hld: { id: String(doc.value.id), path: read.path }, questions, state: answerState({ store, initiative, questions }), approved: documentApproval(store, String(doc.value.id), read.bytes).approved };
}

function openSet(o) {
  const s = designAnswers(o);
  if (!s) throw refuse(`${o.initiative} has no HLD with decisions to take (they come with the full track's design)`, 'no-decisions', `mirai show ${o.initiative}`);
  if (s.approved) throw refuse(`the design of ${o.initiative} is approved as it is now: its decisions are signed`, 'already-approved', `a change to it: mirai design ${o.initiative} --change "<what changes>"`);
  if (s.state.pending) throw refuse('your last answers are with the architect: his next run takes them into the design, and the questions come again for the new text', 'answers-pending', `mirai design ${o.initiative}`);
  return s;
}

export function answersBrief(o) {
  const { questions, state, hld } = openSet(o);
  return brief({
    topic: `The decisions of ${o.initiative}'s design`,
    persona: `${personaOf('mirai-architect')}, the architect,`,
    purpose: `The owner settles each here, before the signature. Read ${hld.path} and each ADR named below first.`,
    items: questions.map((q, i) => ({ id: q.id, text: `${q.question}${q.adr ? ` (${q.path})` : ''}`, options: Object.entries(q.options).map(([letter, text]) => ({ letter, text })), recommendation: { letter: q.recommended, why: q.recommended === q.writtenFor ? 'the design is written for it' : `the architect's own; the design is written for ${q.writtenFor}` }, settled: state.rows[i].a ? said(state.rows[i]) : null })),
    record: `\`mcp__mirai__mirai_command\` with \`design decide\`, \`initiative\` ${o.initiative}, \`question\` (${questions[0]?.id ?? 'Decision-1'}) and \`pick\` (the option's letter, or yes/no for an ADR; \`recommended\` only when the owner leaves it to you). An ADR's no needs \`reason\`, in the owner's words`,
    rules: ['Never record an answer the owner didn\'t give. The approval shows each one to them in words, before they sign.', 'To change an answer, record it again.'],
    after: `Follow the "Next:" line of the last answer: the owner's signature (\`mirai approve\`, in their terminal), or, when an answer asks for another design, \`/mirai design ${o.initiative}\`.`,
  });
}
const said = ({ q, a }) => `${a.pick}, ${q.options[a.pick]}${a.left ? ' (left to MIRAI)' : ''}`;

// One answer recorded: { q, a, state }. Refuses a question or an option the set doesn't have.
export function recordAnswer({ question, pick, reason = '', now = () => new Date(), ...o }) {
  const s = openSet(o);
  const q = s.questions.find((x) => x.id.toLowerCase() === String(question).toLowerCase());
  if (!q) throw new UsageError(`${plain(String(question)).slice(0, 40)} isn't a decision of this design; nothing was recorded`, `one of: ${s.questions.map((x) => x.id).join(', ') || 'none'}`);
  const left = pick === 'recommended';
  const choice = left ? q.recommended : Object.keys(q.options).find((k) => k.toLowerCase() === String(pick).toLowerCase());
  if (!choice) throw new UsageError(`${JSON.stringify(String(pick).slice(0, 20))} isn't an option of ${q.id}; nothing was recorded`, `one of: ${Object.keys(q.options).join(', ')}, recommended`);
  const why = reason.trim();
  if (q.adr && choice === 'no' && !why) throw new UsageError(`rejecting ${q.id} needs the owner's reason, in one line; nothing was recorded`, 'give --reason');
  if (/[\u0000-\u001f\u007f]/.test(why) || why.length > 500) throw new UsageError('the reason is one line, at most 500 characters; nothing was recorded', 'shorten it');
  const rec = readAnswers(s.store, o.initiative);
  const a = { hash: q.hash, pick: choice, left, ...(why ? { reason: why } : {}), at: now().toISOString() };
  // Only answers to the text as it is now are kept.
  const kept = Object.fromEntries(s.state.rows.filter((r) => r.a).map((r) => [r.q.id, r.a]));
  writeAnswers(s.store, o.initiative, { ...rec, answers: { ...kept, [q.id]: a } });
  return { q, a, state: answerState({ store: s.store, initiative: o.initiative, questions: s.questions }) };
}

// At the start of the architect's run: answers that ask for another design, every question answered,
// become design-notes.md beside the HLD. They stay drafts: the signature on the set they lead to signs
// them too. Returns whether it wrote one.
export function takeAnswers({ cwd, env, initiative, store, now }) {
  const s = designAnswers({ cwd, env, initiative, store });
  if (!s || s.approved || s.state.pending || s.state.open.length || !s.state.differ.length) return false;
  const { events } = readJournal(store);
  const rec = readAnswers(store, initiative);
  const round = nextRound(events, s.hld.id, rec.notes);
  const notes = answerEvents(s.state.differ);
  writeFileSync(join(s.conn.base, posix.dirname(s.hld.path), 'design-notes.md'), notesText({ initiative, hld: s.hld.id, round, notes, date: now().toISOString().slice(0, 10) }));
  writeAnswers(store, initiative, { answers: {}, notes: [...rec.notes, { hld: s.hld.id, round, seq: events.at(-1)?.seq ?? 0, events: answerEvents(s.state.rows), rows: setRows(s.state.rows) }] });
  return true;
}

// ---- What the approval shows, for the design set and for an epic -------------------------------------

// `rows`: [{ id, question, chosen, recommended (its text when it isn't what was chosen, else null), left, lines? (what it wrote) }].
export function answerLines(rows, title = 'your decisions, as your session recorded them (this signature makes them yours):') {
  if (!rows.length) return '';
  return [title,
    ...rows.flatMap((r) => [`  ${plain(r.id)}: ${plain(r.question)}`, `    -> ${plain(r.chosen)}`, ...(r.lines ?? []).map((l) => `       ${plain(l)}`),
      ...(r.recommended ? [`    ! NOT the recommendation, which was: ${plain(r.recommended)}`] : []),
      ...(r.left ? ['    ! left to MIRAI: you did not choose this one yourself'] : [])]), ''].join('\n');
}
export const setRows = (rows) => rows.map(({ q, a }) => ({ id: q.ref, question: q.question, chosen: `${a.pick}: ${q.options[a.pick]}${a.reason ? ` (your reason: ${a.reason})` : ''}`, recommended: a.pick === q.recommended ? null : `${q.recommended}: ${q.options[q.recommended]}`, left: a.left }));
export const BACK = ' (s: back to your session to change an answer; nothing is signed)';
