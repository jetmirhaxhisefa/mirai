import { posix } from 'node:path';

import { interviewAsBound } from '../design/hard.js';
import { questionsOf } from '../lint/interview.js';
import { contentHash } from '../sign/sign.js';
import { plain } from '../status/text.js';
import { readJournal } from '../store/journal.js';
import { documentApproval } from './approval.js';

// What you sent back to its author, from the journal only. The rule: a document you approved is
// reopened only by a rejection, or an answer, that is newer than that approval. (The writer also opens
// an approved brief or PRD that fails the lint, as after a new requirement: src/nora/run.js.)

export const DESIGN = ['tech-note', 'hld', 'lld'];
// The documents that go back together, and the main one: its approval settles every older rejection.
const SETS = {
  writing: { kinds: ['brief', 'prd', 'business-change'], main: ['prd'] },
  design: { kinds: DESIGN, main: ['hld', 'tech-note'] },
  tickets: { kinds: ['epic'], main: ['epic'] },
};
const WORD = { brief: 'the brief', prd: 'the PRD', 'business-change': 'the change to business.md', 'tech-note': 'the technical note', hld: 'the HLD', lld: 'the LLD' };

const decisionsOn = (events, initiative, kinds) => events.filter((e) => e.type === 'approval' && e.by === 'human' && kinds.includes(e.kind) && posix.basename(posix.dirname(e.path)) === initiative);
const settledAt = (events, initiative, set) => decisionsOn(events, initiative, SETS[set].main).findLast((e) => e.decision !== 'rejected')?.seq ?? -1;
const rejections = (events, initiative, set) => SETS[set].kinds.map((kind) => decisionsOn(events, initiative, [kind]).at(-1)).filter((e) => e?.decision === 'rejected' && e.seq > settledAt(events, initiative, set));
export const rejectedAfter = (seq, ...of) => rejections(...of).some((r) => r.seq > seq);
// A rejection starts a new cycle of the verifier's rounds, as your new answers do.
export const rejectionMark = (...of) => rejections(...of).map((r) => `\n--- rejected ${r.seq} ---`).join('');

// The rejections the run `done` hadn't seen, in words for the author, while the rejected text is still
// there or a launch has started on it. `read(type)`: the document as it is now.
function rejectedSince({ events, initiative, set, runs, done, read }) {
  const since = runs.find((e) => e.run_id === done?.run_id)?.seq ?? -1;
  const no = rejections(events, initiative, set).filter((r) => r.seq > since && (contentHash(read(r.kind)?.bytes ?? '') === r.content_hash || runs.some((e) => e.seq > r.seq && e.launches)));
  return no.length ? [`The owner rejected ${no.map((r) => WORD[r.kind]).join(' and ')}. Their reason: ${[...new Set(no.map((r) => plain(r.reason ?? 'none given; look for what does not match the documents it is written from')))].join('; ')}`] : [];
}
const fenced = (said) => (said.length ? `\`\`\`text\n${said.join('\n')}\n\`\`\`\n` : null);

// The architect's owner.md, or null. A run that got a document through its checks has taken it.
export function designSentBack(events, initiative, read) {
  const runs = events.filter((e) => e.type === 'design_run' && e.item === initiative);
  return fenced(rejectedSince({ events, initiative, set: 'design', runs, done: runs.findLast((e) => e.launches && (e.state === 'done' || e.written?.length)), read }));
}

// The interview's answers, each as "Q-7:<hash of its text>": a run's record keeps the ones it started with.
export const answerMarks = (doc) => (doc ? questionsOf(doc).filter((q) => q.answer?.text).map((q) => `${q.id}:${contentHash(Buffer.from(q.answer.text)).slice(7, 19)}`) : []);

// { brief, prd }: whether each is approved as it is now, by approval's own check: the brief with the
// interview it is bound to, the PRD after that brief.
export function signedAsNow(store, initiative, read) {
  const [brief, prd, interview] = ['brief', 'prd', 'interview'].map((type) => read(type));
  const approval = (d, files) => (typeof d?.value.id === 'string' ? documentApproval(store, d.value.id, d.bytes, files) : { approved: false });
  const bound = interview ? [interview.bytes, interviewAsBound(interview.bytes, readJournal(store).events, initiative)].map((bytes) => [{ path: interview.path, bytes }]) : [[]];
  const b = bound.map((files) => approval(brief, files)).find((a) => a.approved);
  return { brief: Boolean(b), prd: Boolean(b) && approval(prd).approved && approval(prd).seq > b.seq };
}

// What you said after her last run that finished each document, for her next one: { brief, prd }, each
// her owner.md or null. A rejection of any goes to both. `signed`: signedAsNow's, which has the answers.
export function sentBack(events, initiative, read, signed = {}, pausedOn = null) {
  const runs = events.filter((e) => e.type === 'nora_run' && e.item === initiative);
  const marks = answerMarks(read('interview')?.doc);
  return Object.fromEntries(['brief', 'prd'].map((type) => {
    // A run from before `finished` was recorded: done, with a launch.
    const done = runs.findLast((e) => (e.finished ? e.finished.includes(type) : e.state === 'done' && e.launches));
    // The answers to a pause on the PRD reach the brief through the PRD's own continue step.
    const fresh = done?.answers && !signed[type] && !(type === 'brief' && pausedOn === 'prd') ? marks.filter((m) => !done.answers.includes(m)).map((m) => m.split(':')[0]) : [];
    return [type, fenced([...rejectedSince({ events, initiative, set: 'writing', runs, done, read }), ...(fresh.length ? [`New or changed answers of the owner in interview.md: ${fresh.join(', ')}`] : [])])];
  }));
}

// Your notes on the ticket set (45, decision 4: ticket_decision lines other than drops) that no
// finished run of hers has taken and no later approval of the set settled.
export function openTicketNotes(events, initiative) {
  const run = events.findLast((e) => e.type === 'tess_run' && e.item === initiative && e.mode === 'set' && (e.state === 'done' || e.state === 'paused'));
  const since = Math.max(run?.seq ?? -1, settledAt(events, initiative, 'tickets'));
  return events.filter((e) => e.type === 'ticket_decision' && e.item === initiative && e.decision !== 'drop' && e.seq > since);
}
