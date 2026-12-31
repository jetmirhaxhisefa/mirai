// The ticket planner's structured output (unit 42; as 41's, src/nora/schema.js). Passed to the
// launcher with the launch (inlined: no $ref), and checked again here, since a run's stream is
// data: MIRAI decides from its own check, never from what the reply claims.
//
// { outcome: 'written', summary, template_gaps: [{ type, what, where }], items: [the owner's decisions,
//   src/tickets/sitting.js; 58j-P2: they replace the pause at her first question],
//   documents: [{ name, text }] (the local store only: MIRAI writes them) }

import { tidyGaps } from '../findings/verdicts.js';
import { ITEMS_SCHEMA, itemsProblem } from '../tickets/sitting.js';

export const ANSWERS = Object.freeze(['changed', 'no-change', 'listed']);
export const GAP_TYPES = Object.freeze(['epic', 'story', 'bug', 'investigation']);
// epic.md or tickets/<KEY>.md.
export const DOC_NAME = /^(?:epic\.md|tickets\/[A-Za-z0-9][A-Za-z0-9._-]{0,63}\.md)$/;
const TEXT_MAX = 400_000;
const DOCS_MAX = 30;
const LINE = /^[^\n\r]{1,500}$/;

export const TESS_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['outcome', 'summary', 'template_gaps', 'documents'],
  properties: {
    outcome: { type: 'string', enum: ['written'], description: 'this launch\'s work is done' },
    summary: { type: 'string', minLength: 1, maxLength: 2000, description: 'what you did, in a few sentences' },
    template_gaps: {
      type: 'array',
      maxItems: 20,
      description: 'what a template had no section for, and where you put it instead',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['type', 'what', 'where'],
        properties: {
          type: { type: 'string', enum: [...GAP_TYPES] },
          what: { type: 'string', minLength: 1, maxLength: 500, description: 'what didn\'t fit, in one line' },
          where: { type: 'string', minLength: 1, maxLength: 200, description: 'the existing section you put it in' },
        },
      },
    },
    documents: {
      type: 'array',
      maxItems: DOCS_MAX,
      description: 'on the local store only: each document you wrote or changed, whole (epic.md, tickets/<KEY>.md); on the repo store an empty list',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'text'],
        properties: {
          name: { type: 'string', pattern: DOC_NAME.source },
          text: { type: 'string', minLength: 1, maxLength: TEXT_MAX },
        },
      },
    },
    items: ITEMS_SCHEMA,
    answers: {
      type: 'array', maxItems: 100, description: 'with points.json: what you did with every point in it; else []',
      items: { type: 'object', additionalProperties: false, required: ['point', 'answer', 'reason'], properties: { point: { type: 'string', maxLength: 20, description: 'its id' }, answer: { type: 'string', enum: [...ANSWERS], description: 'changed: the documents say it now; no-change: they or the code answer it; listed: it is an item of your list' }, reason: { type: 'string', maxLength: 300, description: 'one line: what you changed, or where it is answered' } } },
    },
  },
});

// The checked result: { value } or { problem }. `local`: whether the documents come back here;
// `one`: a lone ticket (no epic, no list of decisions).
export function checkTessResult(given, { local, one = false }) {
  const v = tidyGaps(given);
  const no = (why) => ({ problem: `her result ${why}` });
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return no('is missing (no structured output)');
  const extra = Object.keys(v).filter((k) => !Object.hasOwn(TESS_SCHEMA.properties, k));
  if (extra.length) return no(`has keys MIRAI doesn't read (${extra.slice(0, 3).join(', ')})`);
  if (v.outcome !== 'written') return no('has no outcome (written)');
  if (typeof v.summary !== 'string' || !v.summary.trim() || v.summary.length > 2000) return no('has no summary');
  if (!Array.isArray(v.template_gaps) || v.template_gaps.length > 20) return no('has no template_gaps list');
  for (const g of v.template_gaps) {
    if (g === null || typeof g !== 'object' || !GAP_TYPES.includes(g.type) || !LINE.test(g.what ?? '') || typeof g.where !== 'string' || !/^[^\n\r]{1,200}$/.test(g.where) || Object.keys(g).length !== 3) return no('has a template gap that isn\'t { type, what, where }');
  }
  if (!Array.isArray(v.documents) || v.documents.length > DOCS_MAX) return no('has no documents list');
  const names = new Set();
  for (const d of v.documents) {
    if (d === null || typeof d !== 'object' || typeof d.name !== 'string' || !DOC_NAME.test(d.name) || typeof d.text !== 'string' || !d.text || d.text.length > TEXT_MAX || Object.keys(d).length !== 2) return no('has a document that isn\'t { name, text }');
    if (names.has(d.name.toLowerCase())) return no(`returns ${d.name} twice`);
    names.add(d.name.toLowerCase());
  }
  if (!local && v.documents.length) return no('returns documents, but on the repo store she writes the files herself');
  if (one && v.documents.some((d) => !d.name.startsWith('tickets/'))) return no('returns an epic for a lone ticket');
  if (one && v.items?.length) return no('lists decisions, but a ticket asked for by hand has none (its open points go in its Notes)');
  const bad = itemsProblem(v.items ?? []);
  if (bad) return no(bad);
  const answers = (Array.isArray(v.answers) ? v.answers : []).filter((a) => typeof a?.point === 'string' && ANSWERS.includes(a.answer)).map((a) => ({ point: a.point, answer: a.answer, reason: String(a.reason ?? '').replace(/\s+/g, ' ').slice(0, 300) }));
  return { value: { ...v, items: v.items ?? [], answers } };
}
