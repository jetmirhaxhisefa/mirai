import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { readBuild } from '../store/attempt.js';
import { planPath } from '../agent/plan.js';
import { reviewsOf } from '../agent/review.js';
import { familyNote } from '../agent/tiers.js';
import { readFrontmatter } from '../lint/frontmatter.js';
import { ROUND_DEFAULTS, readLoop } from '../loop/guard.js';
import { m1, m1Rate, mergedMrs } from '../reports/m1.js';
import { qaSummary } from '../reports/qa-summary.js';
import { codeMap } from '../review/packet.js';
import { autoApprovalOf } from '../run/autonomy.js';
import { ticketFileOf } from '../ship/ship.js';
import { hostWords } from '../ship/words.js';
import { personaOf } from '../agent/names.js';

// The verifier's name, from MIRAI's registry (unit 38b: no agent name in src).
const VERIFIER = personaOf('mirai-verifier') ?? 'mirai-verifier';
import { allTicketFacts, ticketsInJournal } from '../store/journal.js';
import { blobAt, commitOf, mergeBase } from '../store/git.js';
import { readRunLines } from './runs.js';
import { launchRows, ticketUsage } from './usage.js';
import { ticketFacts } from './ticket-facts.js';
import { judgedMarks } from '../judge/marks.js';
import { inWindow, mrReviewTimeOf, mrUpperBound } from './week.js';

// Unit 56 (56-16..56-23, C11; design/13 §2, design/00 M1–M9): `mirai metrics`' model, schema
// `metrics/1`. One `tickets[]` row per ticket with every raw field design/13 §2 asks the MVP to log
// (and row 57's sizes), and the computed metrics M1–M7 (M8's raw part is `mirai metrics --qa`, M9
// the gate bypasses). Read-only: the journal, the run logs, the store's records, git. No pass marks
// and nothing judged good or bad (`marks: null`, C11). No clock decides anything (56-41): the window
// is passed in.

export const METRICS_SCHEMA = 'metrics/1';

// The metric definitions (design/00, lines 117-125), as the text view prints them.
export const DEFINITIONS = Object.freeze({
  M1: 'Human acceptance rate: how often output is approved without changes',
  M2: 'Escape rate: bugs found after a PASS (QA, you, production)',
  M3: 'Loop rate: average rounds and share of tickets parked',
  M4: 'Cost per finished ticket: spend per ticket, by size and risk',
  M5: 'Reviewer precision: share of blocking findings that were real (not false, not disputed-and-upheld)',
  M6: `Human review time: minutes you spend per merged ${hostWords(null).short} (approvals in seconds are rubber stamps, not trust)`,
  M7: `Verifier recall: documents ${VERIFIER} passed, and how many had a problem caught after the pass`,
  M8: 'Acceptance-criteria evidence coverage: the raw part is mirai metrics --qa',
  M9: `Gate bypasses: red mirai-verify on a MIRAI-scoped ${hostWords(null).short}'s head`,
});

// Unit 56 (56-20): design/13 §2's table, row by row, and the `tickets[]` field(s) that carry each
// row (plus row 57's sizes, C11, and the rest of 56-20). The guard test checks every one is in
// `--json` for a seeded run.
export const RAW_FIELDS = Object.freeze({
  'Unnecessary code': ['unnecessary'],
  'Ticket decisions': ['ticket_decisions'],
  'Park cause': ['parks', 'dispute_causes', 'rulings', 'park_findings'],
  [`${VERIFIER}'s misses`]: ['escapes'],
  'Agent tool calls': ['tool_calls'],
  'Decision questions': ['decision_questions'],
  'Store kind': ['store_kind'],
  Cost: ['steps', 'usage', 'rounds'],
  // 56-20's other fields and C11.
  'Size and risk (57)': ['size', 'risk', 'tdd'],
  'Gate bypasses (M9)': ['ci_bypass'],
  'Automatic plan approvals (55-16)': ['plan_auto_approved'],
  'Review unread and not given (55-31)': ['review'],
  'Queue skips (55)': ['queue_skips'],
  'Judgement model (C10)': ['judgement'],
  'M1 and M6': ['m1', 'review_time'],
  // Unit 57 (57-10): each launch's numbers, and what the ticket's file declares (one reader with
  // --judged's mix); `judged`, the ticket's judged mode (the cost review's default set).
  'Cost per launch (57)': ['launches'],
  'Declared size, type and e2e (57)': ['size_declared', 'ticket_type', 'e2e', 'judged'],
  // Unit 57 (57-12): MIRAI's own recoveries, the cost review's "MIRAI's fault?" check items.
  'Recoveries (57)': ['recoveries'],
});
export const TICKET_FIELDS = Object.freeze(['ticket', ...new Set(Object.values(RAW_FIELDS).flat())]);

// The document types the registry names (registry/document-types/*.toml), for `mirai escape --doc`.
const REGISTRY = fileURLToPath(new URL('../../registry/document-types/', import.meta.url));
export function documentTypes(dir = REGISTRY) {
  try {
    return readdirSync(dir).filter((f) => f.endsWith('.toml')).map((f) => f.slice(0, -5)).sort();
  } catch {
    return [];
  }
}

const tally = (list, keyOf) => {
  const m = new Map();
  for (const x of list) {
    const k = keyOf(x);
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m];
};
const round1 = (n) => Math.round(n * 10) / 10;
const round2 = (n) => Math.round(n * 100) / 100;
const share = (a, b) => (b ? round2(a / b) : null);
const JUDGEMENT_STEPS = new Set(['review-high-risk']);
const DOC_STAGE = Object.freeze({ brief: 'brief', prd: 'prd', 'tech-note': 'tech-note', epic: 'tickets', ticket: 'tickets' });
const RUN_OF_STAGE = Object.freeze({ brief: 'nora_run', prd: 'nora_run', 'tech-note': 'design_run', tickets: 'tess_run' });

// A document's identity for M7: its type and its initiative (the folder it lives in; a ticket's
// initiative for an escape). "prd:checkout".
const initiativeOf = (path, depth = 1) => {
  let d = String(path ?? '').split('#')[0];
  for (let i = 0; i < depth; i += 1) d = dirname(d);
  const b = basename(d);
  return b && b !== '.' ? b : null;
};
const docTypeOfPath = (path, types) => {
  const name = basename(String(path ?? '').split('#')[0]).replace(/\.(md|toml)$/i, '');
  return types.includes(name) ? name : null;
};

// The run-log lines' per-launch facts for one ticket.
function launchesOf(lines, ticket) {
  return lines.filter((l) => l.event === 'agent_run' && l.item === ticket).sort((a, b) => a.seq - b.seq);
}

// One ticket's raw fields. `info`: what the store and git said about it ({ risk, size, review,
// rounds, tdd }); `events`, `lines`: the whole journal and run logs.
export function ticketRow({ ticket, events, lines, info = {}, m1Row = null, storeKind = 'repo', types = documentTypes(), judged = null }) {
  const mine = (e) => e.ticket === ticket;
  const launches = launchesOf(lines, ticket);
  const findings = lines.filter((l) => l.event === 'finding' && l.item === ticket);
  const marks = events.filter((e) => e.type === 'finding_mark' && mine(e));
  const markOf = (f) => marks.filter((m) => m.fingerprint === f.fingerprint || m.finding === f.id).at(-1)?.mark ?? null;
  const unnecessary = findings.filter((f) => f.category === 'unnecessary');
  const rulings = events.filter((e) => e.type === 'park_ruling' && mine(e));
  const parkFindings = rulings.flatMap((r) => r.findings ?? []);
  const questions = events.filter((e) => e.type === 'park_question' && mine(e));
  const answers = new Map(events.filter((e) => e.type === 'park_answer' && mine(e)).map((e) => [`${e.park_seq}:${e.question_id}`, e.answer_type]));
  const tools = lines.filter((l) => l.event === 'agent_tools' && l.item === ticket);
  const usage = ticketUsage(lines, ticket);
  const auto = autoApprovalOf(events, ticket);
  const autoLines = events.filter((e) => e.type === 'plan_auto_approved' && mine(e));
  const rt = mrReviewTimeOf(events, { ticket });
  return {
    ticket,
    store_kind: storeKind,
    risk: info.risk ?? null,
    tdd: info.tdd ?? null,
    size: info.size ?? { files: null, lines_changed: null, acs: null, code_map_rows: null },
    steps: usage.steps,
    usage: { launches: usage.launches, turns: usage.turns, tokens: usage.tokens, minutes: usage.minutes, limit_share: usage.limit_share, incomplete: usage.incomplete },
    rounds: info.rounds ?? { used: Math.max(0, ...launches.map((l) => l.round ?? 0)), replans: launches.filter((l) => l.step === 'replan').length },
    parks: tally(events.filter((e) => e.type === 'status_written' && mine(e) && e.state === 'blocked' && typeof e.park_reason === 'string'), (e) => e.park_reason).map(([reason, count]) => ({ reason, count })),
    dispute_causes: tally(rulings.filter((r) => r.dispute_cause), (r) => r.dispute_cause).map(([cause, count]) => ({ cause, count })),
    rulings: tally(rulings, (r) => r.choice).map(([choice, count]) => ({ choice, count })),
    park_findings: {
      count: parkFindings.length,
      lines_changed: parkFindings.filter((f) => f.lines_changed === true).length,
      test_could_decide: parkFindings.filter((f) => f.test_could_decide === true).length,
      by_ruling: tally(parkFindings, (f) => f.ruling).map(([ruling, count]) => ({ ruling, count })),
      documents_at_fault: tally(parkFindings.filter((f) => f.document_at_fault && f.document_at_fault !== 'none'), (f) => docTypeOfPath(f.document_at_fault, types) ?? 'other').map(([type, count]) => ({ type, count })),
    },
    unnecessary: tally(unnecessary, (f) => f.kind ?? 'no kind').map(([kind, count]) => {
      const of = unnecessary.filter((f) => (f.kind ?? 'no kind') === kind);
      return { kind, count, agree: of.filter((f) => markOf(f) === 'agree').length, disagree: of.filter((f) => markOf(f) === 'disagree').length, unmarked: of.filter((f) => markOf(f) === null).length };
    }),
    // Unit 45: the reason is your one line, kept in the journal; here the decision and its count.
    ticket_decisions: tally(events.filter((e) => e.type === 'ticket_decision' && mine(e)), (e) => e.decision).map(([decision, count]) => ({ decision, count })),
    decision_questions: tally(questions, (q) => `${q.decision_type}\0${answers.get(`${q.park_seq}:${q.question_id}`) ?? 'unanswered'}`).map(([k, count]) => ({ decision_type: k.split('\0')[0], answer_type: k.split('\0')[1], count })),
    tool_calls: tools.map((t) => ({ launch_id: t.launch_id, calls: t.calls.length, ...(t.truncated ? { truncated: true } : {}) })),
    escapes: events.filter((e) => e.type === 'escape' && mine(e)).map((e) => ({ found_by: e.found_by, doc: e.doc ?? null })),
    ci_bypass: events.filter((e) => e.type === 'ci_bypass' && mine(e)).length,
    plan_auto_approved: { count: autoLines.length, current: Boolean(auto), on_behalf_of: [...new Set(autoLines.map((e) => e.on_behalf_of))] },
    review: info.review ?? { unread: null, not_given: null },
    queue_skips: tally(lines.filter((l) => l.event === 'queue_skip' && l.ticket === ticket), (l) => l.code).map(([code, count]) => ({ code, count })),
    judgement: launches.filter((l) => JUDGEMENT_STEPS.has(l.step)).map((l) => judgementOf(l.step, l.tier, l.model_used ?? l.model, l.escalated_from)),
    m1: m1Row ? m1Row.class : null,
    review_time: rt ? { seconds: rt.seconds, sessions: rt.sessions } : null,
    // Unit 57 (57-10).
    launches: launchRows(lines, ticket),
    size_declared: info.size_declared ?? null,
    ticket_type: info.ticket_type ?? null,
    e2e: info.e2e ?? null,
    judged,
    // Unit 57 (57-12): 56c's automatic re-plans out of a wrong locked test (`test_replaced`), the
    // steps MIRAI ran once more for a passing cause (58j-T1, `step_again`) and F191's QA re-runs.
    recoveries: {
      red_test_wrong: events.filter((e) => e.type === 'test_replaced' && mine(e)).length,
      again: lines.filter((l) => l.event === 'step_again' && (l.ticket === ticket || l.item === ticket)).map((l) => ({ step: l.step ?? null, cause: l.cause ?? null })),
      // F382: the disputed findings an agent decided, not you.
      disputes_judged: tally(events.filter((e) => e.type === 'dispute_judged' && mine(e)), (e) => e.ruling).map(([ruling, count]) => ({ ruling, count })),
      qa_screen_reruns: events.filter((e) => e.type === 'qa_run' && mine(e) && e.no_screen_evidence === true).length,
    },
  };
}

// C10: the judgement model of a step, flagged against the tier it ran on (never the step's default
// tier, so an escalation reads as escalated, not as a family warning).
function judgementOf(step, tier, model, escalatedFrom = undefined) {
  return { step, tier: tier ?? null, model: model ?? null, family_note: tier && model ? familyNote(tier, model) : null, ...(escalatedFrom ? { escalated_from: escalatedFrom } : {}) };
}

// The pure model: the journal (`events`), the run logs (`lines`), each ticket's store facts
// (`infos`: Map ticket → info), M1's rows, the window (null: everything).
export function metricsModel({ events, lines, infos = new Map(), m1Rows = [], window = null, config = {}, types = documentTypes(), qa = null, generated = null }) {
  const storeKind = config.docs?.store ?? 'repo';
  const evIn = events.filter((e) => inWindow(e.ts, window));
  const linesIn = lines.filter((l) => inWindow(l.ts, window));
  const allTickets = new Set([...ticketsInJournal(events), ...lines.filter((l) => l.event === 'agent_run' && /^[A-Za-z][A-Za-z0-9]*-[0-9]+$/.test(l.item ?? '')).map((l) => l.item)]);
  const tickets = [...allTickets].filter((t) => !window || evIn.some((e) => e.ticket === t) || linesIn.some((l) => l.item === t)).sort();
  // A merged epic's key is in the journal as a ticket too (its review time, its epic merge); it isn't a ticket row.
  const epics = new Set(events.filter((e) => e.type === 'epic_merged' || e.type === 'epic_branch_made').map((e) => e.epic));
  const rowsByTicket = new Map(m1Rows.map((r) => [r.ticket, r]));
  // Unit 57 (57-10): a judged ticket's mode (mirai, docs, or skipped), else null.
  const marks = judgedMarks(events);
  const judgedOf = (t) => (marks.has(t) ? (marks.get(t).skipped ? 'skipped' : marks.get(t).mode) : null);
  const rows = tickets.filter((t) => !epics.has(t)).map((t) => ticketRow({ ticket: t, events, lines, info: infos.get(t) ?? {}, m1Row: rowsByTicket.get(t) ?? null, storeKind, types, judged: judgedOf(t) }));

  // M1 over the window's merges.
  const mergedIn = new Set(evIn.filter((e) => ((e.type === 'mr_merged' && e.target === 'integration') || e.type === 'mr_closed') && e.ticket).map((e) => e.ticket));
  const m1In = m1Rows.filter((r) => mergedIn.has(r.ticket));
  const rate = m1Rate(m1In);
  const mrs = mergedMrs(m1In);
  const mergedTickets = mrs.flatMap((mr) => mr.tickets);

  // M2 (56-17): escapes per merged ticket, by who found them.
  const escapes = evIn.filter((e) => e.type === 'escape');
  const by = Object.fromEntries(['qa', 'you', 'production'].map((k) => [k, escapes.filter((e) => e.found_by === k).length]));

  // M3 (56-14).
  const launched = rows.filter((r) => r.usage.launches > 0);
  const parked = launched.filter((r) => r.parks.length > 0);
  const parkReasons = new Map();
  for (const r of launched) for (const p of r.parks) parkReasons.set(p.reason, (parkReasons.get(p.reason) ?? 0) + p.count);

  // M4 (56-13): per ticket, measured; incomplete named; by risk.
  const complete = launched.filter((r) => !r.usage.incomplete && r.usage.limit_share !== null);
  const avgShare = (list) => (list.length ? round2(list.reduce((s, r) => s + r.usage.limit_share, 0) / list.length) : null);
  const risks = [...new Set(launched.map((r) => r.risk ?? 'unknown'))].sort();

  // M5 (56-18): Rex's blocking findings, judged real unless you marked them disagree, a park ruling
  // ruled them reviewer-wrong, or the high-risk check found them false. A finding with none of these
  // (and not fixed) is unmarked, counted apart.
  const blocking = new Map();
  for (const l of linesIn.filter((x) => x.event === 'finding' && x.severity === 'blocking')) blocking.set(`${l.item}:${l.fingerprint}`, l);
  const outcomes = new Map(lines.filter((l) => l.event === 'finding_outcome').map((l) => [`${l.item}:${l.id}`, l.outcome]));
  const rulingOf = new Map();
  for (const r of events.filter((e) => e.type === 'park_ruling')) {
    for (const f of r.findings ?? []) rulingOf.set(`${r.ticket}:${f.fingerprint}`, f.ruling);
    if (r.dispute_cause === 'reviewer-wrong' && !(r.findings ?? []).length) rulingOf.set(`${r.ticket}:*`, 'reviewer-wrong');
  }
  const markOf = new Map(events.filter((e) => e.type === 'finding_mark').map((e) => [`${e.ticket}:${e.fingerprint}`, e.mark]));
  // Unit 56d (56d-3, K7): your verdict in review-mr on a judged ticket (`finding_verdict`, signed)
  // decides when there is one: a `false` is a false alarm, a `real` is real (the newest counts).
  const verdictOf = new Map(events.filter((e) => e.type === 'finding_verdict').map((e) => [`${e.ticket}:${e.fingerprint}`, e.verdict]));
  let real = 0;
  let marked = 0;
  for (const [key, f] of blocking) {
    const ruling = rulingOf.get(key) ?? rulingOf.get(`${f.item}:*`) ?? null;
    const mark = markOf.get(key) ?? null;
    const outcome = outcomes.get(`${f.item}:${f.id}`) ?? null;
    const verdict = verdictOf.get(key) ?? null;
    const judged = verdict !== null || ruling !== null || mark !== null || outcome === 'fixed' || outcome === 'false';
    if (!judged) continue;
    marked += 1;
    if (verdict !== null ? verdict === 'real' : (mark !== 'disagree' && ruling !== 'reviewer-wrong' && outcome !== 'false')) real += 1;
  }

  // M6 (56-11): per merged MR.
  const times = mrs.map((mr) => ({ key: mr.key, time: mrReviewTimeOf(events, mr.epic ? { epic: mr.epic, tickets: mr.tickets } : { ticket: mr.key }), upper: mrUpperBound(events, mr) }));
  const timed = times.filter((t) => t.time);

  // M7 (56-19): per document type, the documents Vera passed and how many had a problem caught
  // after her pass, by source; each document counted once whatever its sources.
  const m7 = veraMisses({ events: evIn, allEvents: events, types, config });

  // 56-22: template gaps by template and section (the messages stay in `mirai log`).
  const gaps = tally(evIn.filter((e) => e.type === 'template_gap'), (e) => `${e.template}\0${e.section}`).map(([k, count]) => ({ template: k.split('\0')[0], section: k.split('\0')[1], count }));

  // M9: red mirai-verify on a MIRAI-scoped MR's head.
  const bypasses = evIn.filter((e) => e.type === 'ci_bypass');

  return {
    schema: METRICS_SCHEMA,
    window: window ?? { from: null, to: null, source: 'all' },
    ...(generated ? { generated } : {}),
    tickets: rows,
    metrics: {
      m1: { as_is: rate.asIs, edited: rate.edited, handed_back: rate.handedBack, closed: rate.closed, unknown: rate.unknown, merged: rate.merged, rate: rate.rate, mrs: mrs.length },
      m2: { escapes: escapes.length, merged_tickets: mergedTickets.length, per_merged_ticket: share(escapes.length, mergedTickets.length), by_found_by: by },
      m3: { tickets: launched.length, avg_rounds: launched.length ? round1(launched.reduce((s, r) => s + r.rounds.used, 0) / launched.length) : null, rounds_cap: config.loop?.rounds ?? ROUND_DEFAULTS.rounds, replans: launched.reduce((s, r) => s + r.rounds.replans, 0), parked: parked.length, parked_share: share(parked.length, launched.length), parks_by_reason: [...parkReasons].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || (a.reason < b.reason ? -1 : 1)) },
      m4: { tickets: launched.length, measured: complete.length, avg_limit_share: avgShare(complete), incomplete: launched.filter((r) => r.usage.incomplete).map((r) => r.ticket), by_risk: risks.map((risk) => { const of = complete.filter((r) => (r.risk ?? 'unknown') === risk); return { risk, tickets: launched.filter((r) => (r.risk ?? 'unknown') === risk).length, avg_limit_share: avgShare(of) }; }) },
      m5: { blocking: blocking.size, marked, unmarked: blocking.size - marked, real, precision: share(real, marked) },
      m6: { mrs: times.length, timed: timed.length, untimed: times.length - timed.length, avg_seconds: timed.length ? Math.round(timed.reduce((s, t) => s + t.time.seconds, 0) / timed.length) : null, upper_bound_avg_seconds: (() => { const u = times.map((t) => t.upper).filter((n) => typeof n === 'number'); return u.length ? Math.round(u.reduce((s, n) => s + n, 0) / u.length) : null; })() },
      m7,
      m8: qa ? { tickets: qa.types?.reduce?.((s, t) => s + (t.tickets ?? 0), 0) ?? null, note: 'mirai metrics --qa' } : { note: 'mirai metrics --qa' },
      m9: { bypasses: bypasses.length, by_rule: tally(bypasses, (e) => e.rule).map(([rule, count]) => ({ rule, count })) },
    },
    template_gaps: gaps,
    documents: documentStages({ events: evIn, allEvents: events }),
    marks: null,
  };
}

// M7's per-type counts. Sources: `verifier_miss` (you rejected what Vera passed), `template_gap`
// (a gap in that type's template), a park ruling's `document_at_fault`, and `mirai escape --doc`.
export function veraMisses({ events, allEvents = events, types = documentTypes(), config = {} }) {
  const docsRoot = config.docs?.root ?? 'docs/mirai';
  const passed = new Map();
  const missed = new Map();
  const key = (type, init) => `${type}:${init ?? '?'}`;
  const pass = (type, init) => {
    if (!passed.has(type)) passed.set(type, new Set());
    passed.get(type).add(key(type, init));
  };
  const miss = (type, init, source) => {
    if (!type) return;
    if (!missed.has(type)) missed.set(type, new Map());
    const k = key(type, init);
    const m = missed.get(type);
    if (!m.has(k)) m.set(k, new Set());
    m.get(k).add(source);
  };
  const kindType = (kind) => (kind === 'epic' ? 'epic' : kind);
  for (const e of events) {
    if (e.type === 'approval' && e.verifier && typeof e.path === 'string') pass(kindType(e.kind), initiativeOf(e.path));
    if (e.type === 'verifier_miss') {
      pass(e.kind, initiativeOf(e.path));
      miss(e.kind, initiativeOf(e.path), 'verifier_miss');
    }
    if (e.type === 'template_gap') miss(types.includes(e.template) ? e.template : null, e.item ?? null, 'template_gap');
    if (e.type === 'park_ruling') for (const f of e.findings ?? []) if (f.document_at_fault && f.document_at_fault !== 'none') miss(docTypeOfPath(f.document_at_fault, types), initiativeOf(f.document_at_fault), 'park_ruling');
    if (e.type === 'escape' && e.doc) {
      const path = ticketFileOf(allEvents, e.ticket, docsRoot);
      miss(e.doc, initiativeOf(path, 2), 'escape');
    }
  }
  const typesSeen = [...new Set([...passed.keys(), ...missed.keys()])].sort();
  return typesSeen.map((type) => {
    const p = passed.get(type) ?? new Set();
    const m = missed.get(type) ?? new Map();
    const inPassed = [...m.keys()].filter((k) => p.has(k));
    const sources = Object.fromEntries(['verifier_miss', 'template_gap', 'park_ruling', 'escape'].map((s) => [s, [...m.values()].filter((v) => v.has(s)).length]));
    return { type, passed: p.size, missed: inPassed.length, not_passed_with_problem: m.size - inPassed.length, sources };
  });
}

// 56-23 (F48's rest): the owner's time in the document stages. Per document (brief, PRD, technical
// note, tickets): from "ready for you" (Vera's pass: the writer's last `done` run before your
// approval) to your approval, as an upper bound (else the approval screen's `answered_after_s`),
// the rounds (your rejections before it) and the decision questions asked on it.
export function documentStages({ events, allEvents = events }) {
  const out = [];
  for (const a of events.filter((e) => e.type === 'approval' && Object.hasOwn(DOC_STAGE, e.kind) && e.decision !== 'rejected' && (e.kind !== 'ticket' || e.verifier))) {
    const stage = DOC_STAGE[a.kind];
    const init = a.kind === 'ticket' ? initiativeOf(a.path, 2) : initiativeOf(a.path);
    const runType = RUN_OF_STAGE[stage];
    const ready = allEvents.filter((e) => e.type === runType && e.state === 'done' && e.seq < a.seq && (e.item === a.item || e.item === init)).at(-1) ?? null;
    const t0 = ready ? Date.parse(ready.ts ?? '') : NaN;
    const t1 = Date.parse(a.ts ?? '');
    const upper = Number.isFinite(t0) && Number.isFinite(t1) && t1 >= t0 ? Math.round((t1 - t0) / 1000) : typeof a.answered_after_s === 'number' ? Math.round(a.answered_after_s) : null;
    const rounds = allEvents.filter((e) => e.type === 'approval' && e.kind === a.kind && e.item === a.item && e.decision === 'rejected' && e.seq < a.seq).length;
    const questions = allEvents.filter((e) => e.type === 'decision_question' && e.choice === undefined && (e.item === a.item || e.initiative === init) && e.seq < a.seq).length;
    out.push({ document: stage, item: a.item, initiative: init, upper_bound_seconds: upper, from: ready ? 'vera-pass' : upper === null ? null : 'approval-screen', rounds, decision_questions: questions });
  }
  return out;
}

// What the store and git say about one ticket (sizes, risk, tdd, the review's unread files). Each
// part that can't be read is null, never a guess.
export function ticketInfo({ store, ticket, events, lines, config = {}, trustBase = null, trust = null }) {
  const info = { risk: null, tdd: null, size: { files: null, lines_changed: null, acs: null, code_map_rows: null }, review: { unread: null, not_given: null }, rounds: null };
  // Unit 57 (57-10): the ticket file's declared size, type and e2e flag (src/metrics/ticket-facts.js).
  const declared = ticketFacts({ store, trust, config, ticket, events });
  Object.assign(info, { size_declared: declared.size_declared, ticket_type: declared.ticket_type, e2e: declared.e2e });
  let planText = null;
  try {
    planText = readFileSync(planPath(store, ticket), 'utf8');
  } catch {
    planText = null;
  }
  if (planText) {
    try {
      info.risk = readFrontmatter(planText)?.value?.risk ?? null;
    } catch {
      info.risk = null;
    }
    try {
      info.size.code_map_rows = codeMap(planText).length;
    } catch {
      info.size.code_map_rows = null;
    }
  }
  try {
    const reviews = reviewsOf(store, ticket);
    const last = reviews.at(-1)?.record ?? null;
    if (last) {
      info.risk ??= last.risk ?? null;
      info.review = { unread: Array.isArray(last.unread) ? last.unread.length : 0, not_given: Array.isArray(last.not_given) ? last.not_given.length : 0 };
    }
  } catch {
    // stays null
  }
  // tdd on (a red check confirmed the plan's red rows: `tdd_applied: first`) or off.
  const checks = lines.filter((l) => l.event === 'checks' && l.item === ticket).at(-1);
  if (checks) info.tdd = (checks.tdd_applied ?? checks.tdd) === 'first' ? 'on' : 'off';
  try {
    const l = readLoop(store, ticket);
    info.rounds = { used: l.rounds_used ?? 0, replans: l.replans_used ?? 0 };
  } catch {
    info.rounds = null;
  }
  if (trustBase) {
    try {
      const text = blobAt(store.checkout, trustBase, ticketFileOf(events, ticket, config.docs?.root ?? 'docs/mirai'), store.gitEnv)?.toString('utf8') ?? null;
      if (text !== null) info.size.acs = (text.match(/^\s*[-*+][ \t]+(?:\*\*)?AC-[A-Za-z0-9._-]+\.[0-9]+/gm) ?? []).length;
    } catch {
      // stays null
    }
  }
  // Files and lines changed: the land's range, else the branch from where it left the integration branch.
  const land = events.filter((e) => e.type === 'landed' && e.ticket === ticket).at(-1);
  let base = land?.parent ?? null;
  let head = land?.head ?? null;
  if (!head) {
    try {
      const b = readBuild(store, ticket);
      head = b?.branch ? commitOf(store.checkout, `refs/heads/${b.branch}`, store.gitEnv) : null;
    } catch {
      head = null;
    }
    head ??= allTicketFacts(events).get(ticket)?.lastPush ?? null;
    const integration = config.git?.integration_branch ?? store.branch;
    base = head && integration ? mergeBase(store.checkout, head, integration, store.gitEnv) : null;
  }
  if (base && head) Object.assign(info.size, diffSize(store.checkout, store.gitEnv, base, head));
  return info;
}

// `git diff --numstat` between two commits: { files, lines_changed } (binary files count as files).
export function diffSize(root, env, base, head) {
  if (![base, head].every((s) => /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(s ?? ''))) return {};
  const r = spawnSync('git', ['diff', '--numstat', '--no-renames', base, head, '--'], { cwd: root, env, encoding: 'utf8', timeout: 30_000, maxBuffer: 16 * 1024 * 1024 });
  if (r.status !== 0) return {};
  let files = 0;
  let changed = 0;
  for (const line of r.stdout.split('\n').filter(Boolean)) {
    const [a, d] = line.split('\t');
    files += 1;
    changed += (Number(a) || 0) + (Number(d) || 0);
  }
  return { files, lines_changed: changed };
}

// The whole model from a store (the CLI's path): reads, then calls metricsModel.
export function collectMetrics({ store, events, config = {}, host = null, words = hostWords(host?.name ?? null), window = null, trustBase = null, trust = null, generated = null }) {
  const lines = readRunLines(store);
  let m1Rows = [];
  try {
    m1Rows = m1({ root: store.checkout, env: store.gitEnv, events, codePaths: config.gate?.code_paths ?? ['**'], integration: config.git?.integration_branch ?? store.branch, host, words }).rows;
  } catch {
    m1Rows = [];
  }
  const infos = new Map();
  const tickets = new Set([...ticketsInJournal(events), ...lines.filter((l) => l.event === 'agent_run' && /^[A-Za-z][A-Za-z0-9]*-[0-9]+$/.test(l.item ?? '')).map((l) => l.item)]);
  for (const t of tickets) infos.set(t, ticketInfo({ store, ticket: t, events, lines, config, trustBase, trust }));
  let qa = null;
  try {
    qa = qaSummary({ events, store });
  } catch {
    qa = null;
  }
  return metricsModel({ events, lines, infos, m1Rows, window, config, qa, generated });
}

// The text view: one block per metric, its definition and the counts it rests on (56-16).
export function metricsText(model, words = hostWords(null)) {
  const m = model.metrics;
  const pct = (x) => (x === null || x === undefined ? 'n/a' : `${Math.round(x * 100)}%`);
  const mins = (s) => (s === null ? 'n/a' : s >= 60 ? `${Math.round(s / 60)} min` : `${s} s`);
  const w = model.window;
  const out = [`MIRAI metrics (${METRICS_SCHEMA}) · ${w.source === 'all' ? 'all time' : `${w.from.slice(0, 10)} to ${w.to.slice(0, 10)}${w.source === 'ledger' ? ' (the subscription week)' : w.source === '168h' ? ' (the last 168 hours)' : ''}`} · ${model.tickets.length} ticket${model.tickets.length === 1 ? '' : 's'}`, ''];
  // The definitions in the project's host word (a PR on GitHub).
  const def = (id) => DEFINITIONS[id].replace(new RegExp(`\\b${hostWords(null).short}\\b`, 'g'), words.short);
  const block = (id, lines) => out.push(`${id} ${def(id)}`, ...lines.map((l) => `  ${l}`), '');
  block('M1', m.m1.merged || m.m1.closed ? [`${m.m1.as_is} of ${m.m1.merged} merged as is (${pct(m.m1.rate)}) · ${m.m1.edited} edited · ${m.m1.handed_back} handed back · ${m.m1.closed} closed · ${m.m1.unknown} unknown`, `${m.m1.mrs} ${words.short}${m.m1.mrs === 1 ? '' : 's'} merged (an epic counts once)`] : [`no ${words.short} merged or closed in this window`]);
  block('M2', [`${m.m2.escapes} escape${m.m2.escapes === 1 ? '' : 's'} over ${m.m2.merged_tickets} merged ticket${m.m2.merged_tickets === 1 ? '' : 's'}${m.m2.per_merged_ticket === null ? '' : ` (${m.m2.per_merged_ticket} per merged ticket)`} · found by QA ${m.m2.by_found_by.qa}, you ${m.m2.by_found_by.you}, production ${m.m2.by_found_by.production}`]);
  block('M3', m.m3.tickets ? [`${m.m3.tickets} ticket${m.m3.tickets === 1 ? '' : 's'} with launches · ${m.m3.avg_rounds} rounds on average (cap ${m.m3.rounds_cap}) · ${m.m3.replans} re-plan${m.m3.replans === 1 ? '' : 's'} · ${m.m3.parked} parked at least once (${pct(m.m3.parked_share)})`, ...(m.m3.parks_by_reason.length ? [`parks: ${m.m3.parks_by_reason.map((p) => `${p.reason} ${p.count}`).join(', ')}`] : [])] : ['no ticket with launches in this window']);
  block('M4', m.m4.tickets ? [`${m.m4.measured} of ${m.m4.tickets} ticket${m.m4.tickets === 1 ? '' : 's'} measured · ${m.m4.avg_limit_share === null ? 'n/a' : `${m.m4.avg_limit_share}%`} of the weekly limit per ticket`, ...m.m4.by_risk.map((r) => `risk ${r.risk}: ${r.tickets} ticket${r.tickets === 1 ? '' : 's'}, ${r.avg_limit_share === null ? 'n/a' : `${r.avg_limit_share}%`} each`), ...(m.m4.incomplete.length ? [`incomplete (a launch unmeasured): ${m.m4.incomplete.join(', ')}`] : [])] : ['no ticket with launches in this window']);
  block('M5', [`${m.m5.real} of ${m.m5.marked} judged blocking findings were real (${pct(m.m5.precision)}) · ${m.m5.marked} of ${m.m5.blocking} marked, ${m.m5.unmarked} unmarked`]);
  block('M6', m.m6.mrs ? [`${mins(m.m6.avg_seconds)} per ${words.short} (${m.m6.timed} of ${m.m6.mrs} timed, ${m.m6.untimed} not timed)`, `upper bound (the ${words.short}'s timeline): ${mins(m.m6.upper_bound_avg_seconds)} per ${words.short}`] : [`no ${words.short} merged in this window`]);
  block('M7', m.m7.length ? m.m7.map((r) => `${r.type}: ${r.missed} of ${r.passed} passed had a problem later (rejection ${r.sources.verifier_miss}, template gap ${r.sources.template_gap}, park ruling ${r.sources.park_ruling}, escape ${r.sources.escape})`) : [`no document ${VERIFIER} passed in this window`]);
  block('M8', ['the raw part: mirai metrics --qa (the computed share waits for the review data pack)']);
  block('M9', [`${m.m9.bypasses} red mirai-verify on a MIRAI-scoped head${m.m9.by_rule.length ? ` (${m.m9.by_rule.map((r) => `${r.rule} ${r.count}`).join(', ')})` : ''}`]);
  if (model.template_gaps.length) {
    out.push('Template gaps (by template and section; the messages: mirai log)');
    for (const g of model.template_gaps) out.push(`  ${g.template} · ${g.section}: ${g.count}`);
    out.push('');
  }
  if (model.documents.length) {
    out.push(`Documents (your time from ${VERIFIER}'s pass to your approval, an upper bound)`);
    for (const d of model.documents) out.push(`  ${d.document} ${d.item}: ${mins(d.upper_bound_seconds)} · ${d.rounds} round${d.rounds === 1 ? '' : 's'} · ${d.decision_questions} decision question${d.decision_questions === 1 ? '' : 's'}`);
    out.push('');
  }
  out.push('Every raw field per ticket: mirai metrics --json · each launch\'s tool calls: mirai metrics --tools <launch-id|ticket>');
  return `${out.join('\n')}\n`;
}

// Unit 56 (56-26): a launch's tool calls in order, "12 Read src/app.ts" (no content: describeTool's
// tool and target only). `which`: a launch id, or a ticket (every launch of it, one block each).
export function toolsText(lines, which) {
  const all = lines.filter((l) => l.event === 'agent_tools').sort((a, b) => a.seq - b.seq);
  const one = all.filter((l) => l.launch_id === which);
  const list = one.length ? one : all.filter((l) => l.item === which);
  if (!list.length) return null;
  const out = [];
  for (const l of list) {
    if (out.length) out.push('');
    out.push(`launch ${l.launch_id}${l.item && l.item !== 'run' ? ` (${l.item})` : ''}: ${l.calls.length} call${l.calls.length === 1 ? '' : 's'}${l.truncated ? ', truncated' : ''}`);
    for (const c of l.calls) out.push(`${String(c.i).padStart(4)} ${c.tool}${c.target ? ` ${c.target}` : ''}${c.sub ? ' (subagent)' : ''}`);
  }
  return `${out.join('\n')}\n`;
}
