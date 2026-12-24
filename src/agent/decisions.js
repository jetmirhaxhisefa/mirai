import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { parkTicket } from '../loop/park.js';
import { plain } from '../status/text.js';
import { appendEvent } from '../store/journal.js';

// Unit 58i (58i-7, decision style A): what an agent decides and what it asks. Documents answer →
// it follows them. A reversible engineering choice inside the ticket (kind 2) → it decides, says so
// in `decisions`, and you see the list at `mirai review-mr <EPIC>` and in the epic's MR. A product
// or intent question (kind 3) → `questions`: at plan time the plan waits for you (the always-wait
// list's "an open product question"); at build time the hand-over parks the ticket
// (`product-question`). Hard to undo or protected (kind 4) parks in a run (src/run/queue.js).
// At most 20 of each per hand-over; MIRAI's own words around them, the agent's text kept plain.

export const DECISIONS_MAX = 20;
export const DECISION_TYPES = Object.freeze(['scope', 'audience', 'money-legal', 'number', 'conflict', 'trade-off', 'other']);

// The schema parts the plan's and the build's hand-overs share.
export const DECISIONS_SCHEMA = Object.freeze({ type: 'array', maxItems: DECISIONS_MAX, items: { type: 'object', properties: { choice: { type: 'string', maxLength: 300 }, why: { type: 'string', maxLength: 300 }, reversible: { type: 'boolean' } }, required: ['choice', 'why', 'reversible'], additionalProperties: false }, description: 'engineering choices you made inside the ticket that the documents don\'t settle, each with why and whether it is easy to undo (at most 20)' });
export const QUESTIONS_SCHEMA = Object.freeze({ type: 'array', maxItems: DECISIONS_MAX, items: { type: 'object', properties: { question: { type: 'string', maxLength: 500 }, why: { type: 'string', maxLength: 300 }, decision_type: { type: 'string', enum: DECISION_TYPES } }, required: ['question', 'why'], additionalProperties: false }, description: 'product or intent questions only the owner can answer (who it is for, what it should do, money or legal); never an engineering choice (at most 20)' });

const line = (v, max) => (typeof v === 'string' ? plain(v.replace(/[\r\n\t]+/g, ' ')).trim().slice(0, max) : '');

export function decisionsFrom(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((d) => d && typeof d === 'object').map((d) => ({ choice: line(d.choice, 300), why: line(d.why, 300), reversible: d.reversible !== false })).filter((d) => d.choice).slice(0, DECISIONS_MAX);
}

export function questionsFrom(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((q) => q && typeof q === 'object').map((q) => ({ question: line(q.question, 500), why: line(q.why, 300), decision_type: DECISION_TYPES.includes(q.decision_type) ? q.decision_type : 'other' })).filter((q) => q.question).slice(0, DECISIONS_MAX);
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
    return { plan_sha256: typeof v.plan_sha256 === 'string' ? v.plan_sha256 : null, decisions: decisionsFrom(v.decisions), questions: questionsFrom(v.questions), planned_on: /^[0-9a-f]{40,64}$/.test(v.planned_on ?? '') ? v.planned_on : null };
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
    const b = JSON.parse(readFileSync(join(store.dir, 'tickets', ticket, 'build.json'), 'utf8'));
    out.push(...decisionsFrom(b.decisions ?? b.handover?.decisions).map((d) => ({ ...d, step: 'build' })));
  } catch {
    // no build yet
  }
  return out.slice(0, DECISIONS_MAX * 2);
}

// The lines for `mirai review-mr <EPIC>` and the epic MR: one per decision, by ticket.
export function decisionLines(store, tickets) {
  const lines = [];
  for (const t of tickets) for (const d of decisionsOf(store, t)) lines.push(`${t} (${d.step}): ${d.choice}; why: ${d.why || 'not given'}${d.reversible ? '' : ' (hard to undo)'}`);
  return lines;
}
