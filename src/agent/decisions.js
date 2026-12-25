import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { readBuild } from '../store/attempt.js';
import { parkTicket } from '../loop/park.js';
import { plain } from '../status/text.js';
import { appendEvent, readJournal } from '../store/journal.js';

// What an agent decides and what it asks (unit 58i, 58i-7; unit 58j, T3: Jet's Q-3 A). Where a document
// answers, the agent follows it. Otherwise it decides, and lists the choice, why, and the document that
// should have said it (`decisions`); for access it takes the narrower choice. You see the list at
// `mirai review-mr <EPIC>` and in the epic's MR. It asks (`questions`) in two cases only (HARD): the
// choice can't be undone (it deletes or rewrites data, changes something outside the app, commits money
// or a legal position), or two approved documents contradict each other, with a quote of each that a
// script finds there. Any other question goes back to be decided. At plan time a taken question makes
// the plan wait for you; at build time it parks the ticket (`product-question`).
// At most 20 of each per hand-over; MIRAI's own words around them, the agent's text kept plain.

export const DECISIONS_MAX = 20;
export const DECISION_TYPES = Object.freeze(['scope', 'audience', 'money-legal', 'number', 'conflict', 'trade-off', 'other']);

// The two hard cases: a choice that can't be undone, by what it touches, and a contradiction.
export const HARD = Object.freeze(['rewrites-data', 'outside-app', 'money-legal', 'contradiction']);

// The schema parts the plan's and the build's hand-overs share.
export const DECISIONS_SCHEMA = Object.freeze({ type: 'array', maxItems: DECISIONS_MAX, items: { type: 'object', properties: { choice: { type: 'string', maxLength: 300 }, why: { type: 'string', maxLength: 300 }, reversible: { type: 'boolean' }, document: { type: 'string', maxLength: 200, description: 'the document that should have said it, and its section' } }, required: ['choice', 'why', 'reversible'], additionalProperties: false }, description: 'choices you made inside the ticket that the documents don\'t settle, each with why, whether it is easy to undo, and the document that should have said it (at most 20)' });
export const QUESTIONS_SCHEMA = Object.freeze({ type: 'array', maxItems: DECISIONS_MAX, items: { type: 'object', properties: { question: { type: 'string', maxLength: 500 }, why: { type: 'string', maxLength: 300 }, decision_type: { type: 'string', enum: DECISION_TYPES }, because: { type: 'string', enum: HARD, description: 'rewrites-data: the choice deletes or rewrites data; outside-app: it changes something outside the app; money-legal: it commits money or a legal position; contradiction: two approved documents say opposite things (quote both)' }, quotes: { type: 'array', maxItems: 2, description: 'with contradiction: the two passages, copied exactly, from two files of the input folder', items: { type: 'object', properties: { file: { type: 'string', maxLength: 100 }, text: { type: 'string', maxLength: 400 } }, required: ['file', 'text'], additionalProperties: false } } }, required: ['question', 'why', 'because'], additionalProperties: false }, description: 'only a choice that can\'t be undone, or two approved documents that contradict each other; anything else you decide yourself and list in decisions (at most 20)' });

const line = (v, max) => (typeof v === 'string' ? plain(v.replace(/[\r\n\t]+/g, ' ')).trim().slice(0, max) : '');

export function decisionsFrom(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((d) => d && typeof d === 'object').map((d) => ({ choice: line(d.choice, 300), why: line(d.why, 300), reversible: d.reversible !== false, ...(line(d.document, 200) ? { document: line(d.document, 200) } : {}) })).filter((d) => d.choice).slice(0, DECISIONS_MAX);
}

export function questionsFrom(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((q) => q && typeof q === 'object').map((q) => ({
    question: line(q.question, 500), why: line(q.why, 300), decision_type: DECISION_TYPES.includes(q.decision_type) ? q.decision_type : 'other', ...(HARD.includes(q.because) ? { because: q.because } : {}),
    ...(Array.isArray(q.quotes) && q.quotes.length ? { quotes: q.quotes.slice(0, 2).map((x) => ({ file: line(x?.file, 100), text: line(x?.text, 400) })) } : {}),
  })).filter((q) => q.question).slice(0, DECISIONS_MAX);
}

// Why a question isn't one of the two hard cases, or null when it is. `documents`: the launch's input
// files ({ name: text }): a contradiction's two quotes are looked up there, in two approved documents.
const squash = (t) => String(t ?? '').replace(/[`*_]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const NOT_APPROVED = new Set(['index.json', 'epic-now.json', 'branch-files.json', 'last-plan.md', 'plan-template.md', 'plan.md']);
export function softQuestion(q, documents = {}) {
  if (!HARD.includes(q.because)) return 'it can be undone, so it is yours to decide';
  if (q.because !== 'contradiction') return null;
  const quotes = q.quotes ?? [];
  if (quotes.length !== 2 || quotes[0].file === quotes[1].file) return 'a contradiction needs a quote from each of two documents';
  const missing = quotes.find((x) => squash(x.text).length < 12 || NOT_APPROVED.has(x.file) || !squash(documents[x.file]).includes(squash(x.text)));
  return missing ? `the quote from ${missing.file} isn't in it` : null;
}

// The ticket's initiative (its folder under the docs root), for the decision_question line.
const initiativeOf = (path) => {
  const m = /(?:^|\/)([a-z0-9][a-z0-9._-]{0,63})\/tickets\/[^/]+$/.exec(String(path ?? ''));
  return m ? m[1] : 'tickets';
};

// The questions as `decision_question` lines (design/13 §2), Q-1 … Q-n; your answer at unpark
// writes `decision_answer`.
export function recordQuestions(store, ticket, questions, { path = null } = {}) {
  questions.forEach((q, i) => {
    try {
      appendEvent(store, { type: 'decision_question', by: 'script', item: ticket, initiative: initiativeOf(path), version: 1, question_id: `Q-${i + 1}`, decision_type: q.decision_type, source: 'mirai' });
    } catch {
      // a record only: the park and its note say the questions
    }
  });
}

// The choices the agent made by itself, as `decision_question` lines with their `choice` (T3): each once
// per ticket, numbered after its other questions.
export function recordDecisions(store, ticket, decisions, { path = null } = {}) {
  if (!decisions?.length) return;
  try {
    const mine = readJournal(store).events.filter((e) => e.type === 'decision_question' && e.item === ticket);
    let n = Math.max(0, ...mine.map((e) => Number(String(e.question_id).slice(2)) || 0));
    for (const d of decisions) {
      if (mine.some((e) => e.choice === d.choice)) continue;
      appendEvent(store, { type: 'decision_question', by: 'script', item: ticket, initiative: initiativeOf(path), version: 1, question_id: `Q-${++n}`, decision_type: 'other', source: 'mirai', choice: d.choice });
    }
  } catch {
    // a record only: the list at the merge comes from the plan's and the build's records
  }
}

// A build hand-over that asks a product question: the ticket parks `product-question`, the questions
// in its note and the journal. Returns the park's words.
export function parkForQuestions(store, ticket, questions, { path = null } = {}) {
  const words = questions.map((q, i) => `Q-${i + 1}: ${q.question}`).join(' ').slice(0, 300);
  parkTicket(store, ticket, { reason: 'product-question', why: words });
  recordQuestions(store, ticket, questions, { path });
  return `parked: product-question (${questions.length} question${questions.length === 1 ? '' : 's'}: ${words})`;
}

// The plan's decisions and questions, beside the plan (plan-decisions.json; the plan's own hash),
// and the commit whose code it was written on (58j-P3).
export const planDecisionsPath = (store, ticket) => join(store.dir, 'tickets', ticket, 'plan-decisions.json');
export function readPlanDecisions(store, ticket) {
  try {
    const v = JSON.parse(readFileSync(planDecisionsPath(store, ticket), 'utf8'));
    return { plan_sha256: typeof v.plan_sha256 === 'string' ? v.plan_sha256 : null, decisions: decisionsFrom(v.decisions), questions: questionsFrom(v.questions), planned_on: /^[0-9a-f]{40,64}$/.test(v.planned_on ?? '') ? v.planned_on : null, ...(typeof v.migration === 'string' ? { migration: v.migration.slice(0, 300) } : {}) };
  } catch {
    return null;
  }
}

// Every decision of a ticket: its plan's, then its build's and fix rounds' (the build record).
export function decisionsOf(store, ticket) {
  const out = [];
  const p = readPlanDecisions(store, ticket);
  if (p) out.push(...p.decisions.map((d) => ({ ...d, step: 'plan' })));
  try {
    const b = readBuild(store, ticket);
    out.push(...decisionsFrom(b.decisions ?? b.handover?.decisions).map((d) => ({ ...d, step: 'build' })));
  } catch {
    // no build yet
  }
  return out.slice(0, DECISIONS_MAX * 2);
}

// The lines for `mirai review-mr <EPIC>` and the epic MR: one per decision, by ticket.
export function decisionLines(store, tickets) {
  const lines = [];
  for (const t of tickets) for (const d of decisionsOf(store, t)) lines.push(`${t} (${d.step}): ${d.choice}; why: ${d.why || 'not given'}${d.document ? `; should have been in: ${d.document}` : ''}${d.reversible ? '' : ' (hard to undo)'}`);
  return lines;
}
