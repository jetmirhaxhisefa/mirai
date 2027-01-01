import { posix } from 'node:path';

import { fullName } from '../agent/names.js';
import { plain } from '../status/text.js';
import { openQuestions, questionsOf } from '../lint/interview.js';
import { parseDocument } from '../lint/lint.js';
import { contentHash } from '../sign/sign.js';

// Nora's state for an initiative (unit 41, Scope 6 and 7), from the journal only: the last
// `nora_run` line, and every `template_gap` line filed under the initiative. `mirai show
// <initiative>` prints these lines, and so does `mirai write` at its end, so your session tells you
// exactly what `mirai show` would (decision 4).

const AGENT = 'mirai-product-manager';

export function noraStateOf(events, initiative, { runState = null } = {}) {
  const runs = events.filter((e) => e.type === 'nora_run' && e.item === initiative);
  const last = runs.at(-1) ?? null;
  const gaps = events.filter((e) => e.type === 'template_gap' && e.item === initiative).map((e) => ({ template: e.template, section: e.section, message: e.message, at: e.ts ?? null }));
  if (!last) return { state: null, gaps };
  // A run whose start line is the last one, while no run of that id is going, ended without its
  // record (a crash, a reboot).
  const lost = last.state === 'running' && runState !== null && !(runState?.state === 'running' && runState.run_id === last.run_id);
  return { state: lost ? 'lost' : last.state, last, started: runs.findLast((e) => e.run_id === last.run_id && e.state === 'running')?.ts ?? null, gaps };
}

const DOC = { brief: 'the brief', prd: 'the PRD' };

// What your last decision rejected of `initiative`'s documents of these `kinds`: the signed lines.
const SENT = { ...DOC, 'business-change': 'the change to business.md', 'tech-note': 'the technical note', hld: 'the HLD', lld: 'the LLD' };
const WRITING = [...Object.keys(DOC), 'business-change'];
export const DESIGN = ['tech-note', 'hld', 'lld'];
export const rejections = (events, initiative, kinds = WRITING) => kinds
  .map((kind) => events.filter((e) => e.type === 'approval' && e.by === 'human' && e.kind === kind && posix.basename(posix.dirname(e.path)) === initiative).at(-1))
  .filter((e) => e?.decision === 'rejected');
// A rejection starts a new cycle of the verifier's rounds, as your new answers do.
export const rejectionMark = (...of) => rejections(...of).map((r) => `\n--- rejected ${r.seq} ---`).join('');

// Those the run `done` hadn't seen, in words for the author, while the rejected text is still there or a
// launch has started on it; or null. `read(type)`: the document as it is now.
function rejectedSince({ events, initiative, kinds, runs, done, read }) {
  const since = runs.find((e) => e.run_id === done?.run_id)?.seq ?? -1;
  const no = rejections(events, initiative, kinds).filter((r) => r.seq > since && (contentHash(read(r.kind)?.bytes ?? '') === r.content_hash || runs.some((e) => e.seq > r.seq && e.launches)));
  return no.length ? `The owner rejected ${no.map((r) => SENT[r.kind]).join(' and ')}. Their reason: ${[...new Set(no.map((r) => plain(r.reason ?? 'none given; look for what does not match the documents it is written from')))].join('; ')}` : null;
}
const fenced = (said) => (said.length ? `\`\`\`text\n${said.join('\n')}\n\`\`\`\n` : null);

// The same for the design, which has one signature: the architect's owner.md, or null.
export function designSentBack(events, initiative, read) {
  const runs = events.filter((e) => e.type === 'design_run' && e.item === initiative);
  const no = rejectedSince({ events, initiative, kinds: DESIGN, runs, done: runs.findLast((e) => e.state === 'done' && e.launches), read });
  return fenced(no ? [no] : []);
}

// The interview's answers, each as "Q-7:<hash of its text>": a run's record keeps the ones it started with.
export const answerMarks = (doc) => (doc ? questionsOf(doc).filter((q) => q.answer?.text).map((q) => `${q.id}:${contentHash(Buffer.from(q.answer.text)).slice(7, 19)}`) : []);

// What you said after her last run that finished each document, for her next one: { brief, prd }, each
// her owner.md or null. A rejection of any goes to both (the PRD derives from the brief).
export function sentBack(events, initiative, read, pausedOn = null) {
  const runs = events.filter((e) => e.type === 'nora_run' && e.item === initiative);
  const marks = answerMarks(read('interview')?.doc);
  return Object.fromEntries(Object.keys(DOC).map((type) => {
    const done = runs.findLast((e) => e.finished?.includes(type));
    // The answers to a pause on the PRD reach the brief through the PRD's own continue step.
    const fresh = done && !(type === 'brief' && pausedOn === 'prd') ? marks.filter((m) => !done.answers.includes(m)).map((m) => m.split(':')[0]) : [];
    const no = rejectedSince({ events, initiative, kinds: WRITING, runs, done, read });
    return [type, fenced([...(no ? [no] : []), ...(fresh.length ? [`New or changed answers of the owner in interview.md: ${fresh.join(', ')}`] : [])])];
  }));
}

// What a done run left open (its record's `open`), as "1 must-fix finding from Vera on the PRD".
// The journal is read as data: only known documents and whole counts are shown.
function openParts(open, who) {
  if (!Array.isArray(open)) return [];
  return open.filter((o) => o && Object.hasOwn(DOC, o.document)).map((o) => {
    const what = [
      ...(Number.isInteger(o.vera) && o.vera > 0 ? [`${o.vera} must-fix finding${o.vera === 1 ? '' : 's'} from ${who('mirai-verifier')}`] : []),
      ...(o.reader === true ? ['a reader test not passed'] : []),
    ];
    return what.length ? `${what.join(' and ')} on ${DOC[o.document]}` : null;
  }).filter(Boolean);
}

export function noraStateLines(events, initiative, { who = (id) => fullName(id), runState = null } = {}) {
  const n = noraStateOf(events, initiative, { runState });
  const name = who(AGENT);
  const out = [];
  const l = n.last;
  const record = l ? [`run ${l.run_id}`, ...(l.rounds ? [`rounds: lint ${l.rounds.lint}, ${who('mirai-verifier')} ${l.rounds.verify}, reader test ${l.rounds.reader}`] : []), ...(Number.isInteger(l.launches) ? [`${l.launches} launch${l.launches === 1 ? '' : 'es'}`] : []), ...(l.model ? [`${l.tier ? `${l.tier}, ` : ''}${plain(l.model)}`] : [])].join('; ') : '';
  if (n.state === null) out.push(`${name}: not started for this initiative (mirai write ${plain(initiative)} starts her)`);
  else if (n.state === 'running') out.push(`${name}: running (run ${l.run_id}, since ${plain(String(l.ts ?? '').slice(0, 16))})`);
  else if (n.state === 'lost') out.push(`${name}: her run ${l.run_id} stopped without its record (since ${plain(String(l.ts ?? '').slice(0, 16))}); start her again: mirai write ${plain(initiative)}`);
  else if (n.state === 'done' && rejections(events, initiative).some((r) => r.seq > l.seq)) out.push(`${name}: done; you rejected her work or the change to business.md since (${record})`);
  else if (n.state === 'done') {
    const open = openParts(l.open, who);
    out.push(open.length
      ? `${name}: done, with ${open.join('; ')} open after the last round: the brief and the PRD are ready for your approval, which shows each one (${record})`
      : `${name}: done: the brief and the PRD are ready for your approval (${record})`);
  }
  else if (n.state === 'paused') out.push(`${name}: paused on ${DOC[l.document] ?? 'a document'}, waiting for your answer to ${l.question_id} in interview.md: ${plain(l.question)}${l.why ? `; ${plain(l.why)}` : ''} (${record})`);
  else out.push(`${name}: stopped on ${DOC[l.document] ?? 'her run'}: ${plain(l.why ?? 'no reason recorded')} (${record})`);
  if (n.gaps.length) {
    out.push(`template gaps: ${n.gaps.length} (the templates are unchanged; each went into an existing section)`);
    for (const g of n.gaps) out.push(`  ${plain(g.template)}: ${plain(g.message)} (put in ${plain(g.section)})`);
  }
  return out;
}

// A document's "park" (unit 44, decision 2): no state of its own, an interview waiting for you.
// From interview.md as it is (its text): "waiting for you: 3 questions in interview.md (Q-7…Q-9)",
// or null when it isn't paused with an open question.
export function waitingLine(text) {
  let doc;
  try {
    doc = parseDocument(String(text ?? '').replace(/\r\n?/g, '\n'), 'interview.md');
  } catch {
    return null;
  }
  if (doc?.value?.state !== 'paused') return null;
  const open = openQuestions(doc);
  if (!open.length) return null;
  const span = open.length === 1 ? open[0] : `${open[0]}…${open.at(-1)}`;
  return `waiting for you: ${open.length} question${open.length === 1 ? '' : 's'} in interview.md (${span}): answer them in your session, then start the writer again`;
}
