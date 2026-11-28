import { hasTokenShape } from '../config/credentials.js';
import { findingSections } from '../lint/finding.js';

// An investigation's answer in one line (unit 42b, Scope 7): the first sentence of its finding's
// "Finding" section, for `mirai status` and the run's report. Its citations ([C-1], [S-2]) and
// Markdown marks go; at most 200 characters. Null when there's none, or when it holds something
// shaped like a token (the report refuses one; the ticket keeps the whole finding).

const MAX = 200;

export function answerOf(findingText) {
  const sec = findingSections(findingText).sections.get('Finding');
  if (!sec) return null;
  const prose = sec.lines.map((l) => l.text.trim()).filter((t) => t && !/^<!--.*-->$/.test(t) && !/^Not reviewed:/i.test(t)).join(' ');
  const flat = prose
    .replace(/[ \t]*\[(?:C|T|S)-[0-9]+\]/g, '')
    .replace(/^[-*+][ \t]+/, '')
    .replace(/[`*_]/g, '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u2069\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!flat) return null;
  const end = /[.!?](?=\s|$)/.exec(flat);
  let first = end ? flat.slice(0, end.index + 1) : flat;
  if (first.length > MAX) first = `${first.slice(0, MAX - 1).trimEnd()}…`;
  return hasTokenShape(first) ? null : first;
}

export const decideCommand = (key) => `mirai investigate ${key} --decide`;

// The investigations waiting for your choice: tickets in-review whose latest investigation run is
// done. `rows`: [{ ticket, state }] (status's rows); `events`: the journal. Returns
// [{ ticket, answer, command }], in the rows' order.
export function waitingInvestigations(rows, events) {
  const last = new Map();
  for (const e of events) if (e.type === 'investigation' && typeof e.item === 'string' && e.state !== 'running') last.set(e.item, e);
  return rows
    .filter((r) => r.state === 'in-review' && last.get(r.ticket)?.state === 'done')
    .map((r) => ({ ticket: r.ticket, answer: last.get(r.ticket).answer ?? null, command: decideCommand(r.ticket) }));
}

// The investigations run in one run, for its report: [{ ticket, state: done|failed, text, command }].
export function runInvestigations(events, runId) {
  const out = [];
  for (const e of events) {
    if (e.type !== 'investigation' || e.run_id !== runId || !['done', 'failed'].includes(e.state)) continue;
    const prior = out.findIndex((x) => x.ticket === e.item);
    if (prior >= 0) out.splice(prior, 1);
    const why = typeof e.why === 'string' ? e.why : null;
    const raw = e.state === 'done' ? (e.answer ?? 'its finding is in the ticket') : `failed: ${why ?? 'no reason recorded'}`;
    const text = hasTokenShape(raw) ? (e.state === 'done' ? 'its finding is in the ticket' : 'failed; the journal says why') : raw.slice(0, 300);
    out.push({ ticket: e.item, state: e.state, text, command: e.state === 'done' ? decideCommand(e.item) : `mirai investigate ${e.item}` });
  }
  return out;
}
