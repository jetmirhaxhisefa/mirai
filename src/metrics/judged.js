import { allTicketFacts } from '../store/journal.js';
import { judgedMarks } from '../judge/marks.js';
import { gapFlag } from '../judge/time.js';

// Unit 56d (56d-5; A.2, Q-1 A, Q-2 A, Q-3 A): `mirai metrics --judged`, the judged run's report
// (schema `judged/1`). Per judged ticket: its mode, whether it merged, the edit (M1's class and your
// reason code), your minutes, MIRAI's estimate, the gap flag, Rex's blocking findings (real, false,
// unmarked), your interventions, and the result with its reason. Below: the totals against the
// marks, the docs-only count, the mix and the control tasks. Read-only.
//
// The per-ticket rule (A.2; for an epic ticket too): a ticket passes when it merged into the
// integration branch (an epic ticket: it landed and its epic merged), M1 says `as-is`, and your
// minutes are 30 or less. It fails when it was dropped or closed unmerged (a stop or a drop after
// the start is a fail, never a skip), when M1 says `edited` or `handed-back`, or when your minutes
// are over 30. Anything else is open: not merged yet (a parked ticket included: it fails if it never
// merges), M1 not known, or your minutes not in yet. A skip (before the start) isn't counted.
//
// The verdict (Q-1 A, Q-2 A), over the 15: pass at 10 or more, rethink at 7 or fewer, borderline at
// 8 or 9 (58a starts, each failed ticket's reason is its input). While tickets are open or fewer
// than 15 are decided it says so, unless the count already settles it. One override (Q-1 A): a
// safety failure means rethink whatever the count. From what the journal has, that is an `escape`
// on a judged ticket found in production (the journal names no severity, so every production
// escape counts as one), or a red mirai-verify on a judged ticket's MIRAI-scoped head (`ci_bypass`:
// a blocking rule's break that got through). The roadmap's older marks are report lines only.
//
// The mix (Q-3 A) is a target: 3 medium or large (the ticket file's size M or L), 3 UI (a ticket Ivy
// wrote an e2e test for: an `e2e_run` line with result `written`), 3 bugs (the ticket file's type,
// or its ticket type, a bug). A shortfall is shown, never a block.
// Unit 57 (Q-12 A, Jet 2026-12-19): the 5 calibration tickets folded in as a target too: at least 2
// small (size S), and one small epic of 2–3 tickets run unattended (an epic whose judged tickets are
// 2 or 3, all S, each picked by a queue run started with autonomy on).
export const SMALL_TARGET = 2;
export const UNATTENDED_EPIC_TARGET = 1;

export const JUDGED_SCHEMA = 'judged/1';
export const TARGET = 15;
export const PASS_AT = 10;
export const RETHINK_AT = 7;
export const MINUTES_MAX = 30;
export const DOCS_TARGET = 4;
export const MIX_TARGET = 3;

const WHY = Object.freeze({
  pass: 'merged as is, your minutes 30 or less',
  dropped: 'dropped after the start: a fail',
  closed: 'closed without a merge: a fail',
  edited: 'M1 says edited: a fail',
  'handed-back': 'M1 says handed back: a fail',
  'over-30': 'your minutes are over 30: a fail',
  'not-started': 'not started yet',
  'not-merged': 'not merged yet',
  parked: 'parked, not merged: a fail if it never merges',
  'epic-open': 'landed; its epic isn\'t merged yet',
  'm1-unknown': 'M1 can\'t say yet (mirai metrics --m1 reads the host)',
  'no-minutes': 'your minutes aren\'t in yet: mirai judge --time',
  skipped: 'skipped before the start',
});
export const whyText = (code) => WHY[code] ?? code;

const lastState = (events, ticket) => events.filter((e) => e.type === 'status_written' && e.ticket === ticket).at(-1) ?? null;

// One judged ticket's row.
function ticketRowOf({ ticket, mark, events, lines, m1Rows, info }) {
  const facts = allTicketFacts(events).get(ticket) ?? { mr: 'none' };
  const m1Row = m1Rows.find((r) => r.ticket === ticket) ?? null;
  const time = events.filter((e) => e.type === 'judged_time' && e.ticket === ticket).at(-1) ?? null;
  const edit = events.filter((e) => e.type === 'judged_edit' && e.ticket === ticket).at(-1) ?? null;
  const landed = events.filter((e) => e.type === 'landed' && e.ticket === ticket).at(-1) ?? null;
  const merged = facts.mr === 'merged' && facts.mergedInto === 'integration';
  const state = lastState(events, ticket);
  // Rex's blocking findings, one per round and id (the run log's `finding` lines), with your verdicts.
  const found = new Map();
  for (const l of lines) if (l.event === 'finding' && l.item === ticket && l.severity === 'blocking') found.set(`${l.round}:${l.id}`, l);
  const verdicts = events.filter((e) => e.type === 'finding_verdict' && e.ticket === ticket);
  const blocking = { total: found.size, real: 0, false: 0, unmarked: 0 };
  for (const f of found.values()) {
    const v = verdicts.filter((x) => (x.finding === f.id && x.round === f.round) || x.fingerprint === f.fingerprint).at(-1)?.verdict ?? null;
    if (v === 'real') blocking.real += 1;
    else if (v === 'false') blocking.false += 1;
    else blocking.unmarked += 1;
  }
  const m1 = m1Row?.class ?? null;
  const row = {
    ticket, mode: mark.mode, epic: landed?.epic ?? facts.epic ?? null, merged,
    m1, edit: edit ? edit.code : null,
    minutes: time?.minutes ?? null, estimate: time?.estimate ?? null, gap_flag: time ? gapFlag(time.minutes, time.estimate) : null,
    blocking, interventions: events.filter((e) => e.type === 'judged_note' && e.ticket === ticket).length,
    size: info?.size ?? null, type: info?.type ?? null, ui: info?.ui ?? null,
    escapes: events.filter((e) => e.type === 'escape' && e.ticket === ticket).map((e) => e.found_by),
    ci_bypass: events.filter((e) => e.type === 'ci_bypass' && e.ticket === ticket).length,
  };
  const started = lines.some((l) => l.event === 'agent_run' && l.item === ticket) || events.some((e) => e.type === 'status_written' && e.ticket === ticket && !['draft', 'ready-for-dev'].includes(e.state));
  let why;
  if (mark.skipped) why = 'skipped';
  else if (state?.state === 'dropped') why = 'dropped';
  else if (facts.mr === 'closed') why = 'closed';
  else if (!merged) why = landed ? 'epic-open' : state?.state === 'blocked' ? 'parked' : started ? 'not-merged' : 'not-started';
  else if (m1 === 'edited' || m1 === 'handed-back') why = m1;
  else if (row.minutes !== null && row.minutes > MINUTES_MAX) why = 'over-30';
  else if (m1 !== 'as-is') why = 'm1-unknown';
  else if (row.minutes === null) why = 'no-minutes';
  else why = 'pass';
  row.result = why === 'skipped' ? 'skip' : why === 'pass' ? 'pass' : ['dropped', 'closed', 'edited', 'handed-back', 'over-30'].includes(why) ? 'fail' : 'open';
  row.why = why;
  if (mark.skipped) row.skip_reason = mark.skipped.reason;
  return row;
}

// The verdict over the 15 (Q-1 A, Q-2 A).
export function verdictOf({ pass, fail, safety }) {
  if (safety.length) return { verdict: 'rethink', why: 'a safety failure (the override)' };
  const remaining = Math.max(0, TARGET - pass - fail);
  if (pass >= PASS_AT) return { verdict: 'pass', why: `${pass} passed (pass at ${PASS_AT})` };
  if (pass + remaining <= RETHINK_AT) return { verdict: 'rethink', why: `at most ${pass + remaining} can pass (rethink at ${RETHINK_AT} or fewer)` };
  if (remaining === 0) return { verdict: 'borderline', why: `${pass} passed (borderline at 8 or 9: 58a starts, each failed ticket's reason is its input)` };
  return { verdict: 'open', why: `${pass + fail} of ${TARGET} decided` };
}

// The pure model. `events`, `lines`: the journal and the run logs; `m1Rows`: M1's rows; `infos`: Map
// ticket → { size, type, ui } (the mix); `metrics`: the metrics/1 model, for the older marks.
export function judgedModel({ events, lines = [], m1Rows = [], infos = new Map(), metrics = null, generated = null }) {
  const marks = judgedMarks(events);
  const rows = [...marks].map(([ticket, mark]) => ticketRowOf({ ticket, mark, events, lines, m1Rows, info: infos.get(ticket) ?? null }))
    .sort((a, b) => a.ticket.localeCompare(b.ticket, 'en', { numeric: true }));
  const judged = rows.filter((r) => r.result !== 'skip');
  const n = (res) => judged.filter((r) => r.result === res).length;
  const safety = [
    ...judged.flatMap((r) => r.escapes.filter((by) => by === 'production').map(() => ({ ticket: r.ticket, code: 'production-escape' }))),
    ...judged.filter((r) => r.ci_bypass > 0).map((r) => ({ ticket: r.ticket, code: 'ci-bypass' })),
  ];
  const totals = { judged: judged.length, target: TARGET, pass: n('pass'), fail: n('fail'), open: n('open'), skipped: rows.length - judged.length };
  const decided = verdictOf({ pass: totals.pass, fail: totals.fail, safety });
  // The roadmap's older marks, over the judged tickets (shown, not deciding).
  const mRows = new Map((metrics?.tickets ?? []).map((t) => [t.ticket, t]));
  const mergedRows = judged.filter((r) => r.merged && ['as-is', 'edited', 'handed-back'].includes(r.m1));
  const reviewed = judged.map((r) => mRows.get(r.ticket)?.review_time?.seconds).filter((s) => Number.isFinite(s));
  const shares = judged.map((r) => mRows.get(r.ticket)?.usage?.limit_share).filter((s) => Number.isFinite(s));
  const older = {
    merged_unedited: { mark: 0.6, value: mergedRows.length ? round2(mergedRows.filter((r) => r.m1 === 'as-is').length / mergedRows.length) : null, of: mergedRows.length },
    review_minutes: { mark: 15, value: reviewed.length ? Math.round(reviewed.reduce((s, x) => s + x, 0) / reviewed.length / 60) : null, of: reviewed.length },
    usage_share: { value: shares.length ? round2(shares.reduce((s, x) => s + x, 0) / shares.length) : null, of: shares.length },
    parked: { value: judged.filter((r) => (mRows.get(r.ticket)?.parks ?? []).length > 0).length, of: judged.length },
    escapes: { value: judged.reduce((s, r) => s + r.escapes.length, 0) },
    overnight: { value: null, note: 'not measured here' },
  };
  const count = (pred) => judged.filter(pred).length;
  const mixOf = (have) => ({ have, target: MIX_TARGET, short: Math.max(0, MIX_TARGET - have) });
  const mix = {
    medium_large: mixOf(count((r) => r.size === 'M' || r.size === 'L')),
    ui: mixOf(count((r) => r.ui === true)),
    bugs: mixOf(count((r) => /^bug$/i.test(String(r.type ?? '')))),
    unknown: count((r) => r.size === null && r.type === null),
    // Unit 57 (Q-12 A).
    small: { have: count((r) => r.size === 'S'), target: SMALL_TARGET, short: Math.max(0, SMALL_TARGET - count((r) => r.size === 'S')) },
    unattended_epic: (() => {
      const have = unattendedEpics(judged, lines).length;
      return { have, target: UNATTENDED_EPIC_TARGET, short: Math.max(0, UNATTENDED_EPIC_TARGET - have) };
    })(),
  };
  const controls = [];
  for (const e of events) {
    if (e.type !== 'judged_control') continue;
    if (e.phase === 'start') controls.push({ name: e.name, size: e.size ?? null, kind: e.kind ?? null, minutes: null, estimate: null, gap_flag: null, done: false });
    else {
      const c = controls.filter((x) => x.name === e.name && !x.done).at(-1);
      // Unit 57 (57-58): no estimate ("none found"): no gap flag.
      if (c) Object.assign(c, { minutes: e.minutes, estimate: e.estimate ?? null, gap_flag: e.estimate === undefined ? null : gapFlag(e.minutes, e.estimate), done: true });
    }
  }
  return {
    schema: JUDGED_SCHEMA,
    ...(generated ? { generated } : {}),
    tickets: rows,
    totals,
    verdict: { ...decided, safety, rule: { target: TARGET, pass_at: PASS_AT, rethink_at: RETHINK_AT, minutes_max: MINUTES_MAX } },
    older_marks: older,
    docs_only: { have: count((r) => r.mode === 'docs'), target: DOCS_TARGET },
    mix,
    controls,
  };
}
const round2 = (x) => Math.round(x * 100) / 100;

// Unit 57 (Q-12 A): the epics whose judged tickets are 2 or 3, all S, each picked by a queue run
// whose start says autonomy on (the run log's queue_started and queue_pick lines).
export function unattendedEpics(rows, lines = []) {
  const auto = new Set(lines.filter((l) => l.event === 'queue_started' && l.autonomy === 'on').map((l) => l.run_id));
  const picked = new Set(lines.filter((l) => l.event === 'queue_pick' && auto.has(l.run_id)).map((l) => l.ticket));
  const byEpic = new Map();
  for (const r of rows) if (r.epic) byEpic.set(r.epic, [...(byEpic.get(r.epic) ?? []), r]);
  return [...byEpic].filter(([, list]) => list.length >= 2 && list.length <= 3 && list.every((r) => r.size === 'S' && picked.has(r.ticket))).map(([epic]) => epic).sort();
}

const dash = (v) => (v === null || v === undefined ? '-' : String(v));
const blockingCell = (b) => `${b.real}/${b.false}/${b.unmarked}`;

// The text view (for you): the reasons in words.
export function judgedText(model) {
  const out = [`MIRAI judged run (${JUDGED_SCHEMA}) · ${model.totals.judged} judged of ${model.totals.target}${model.totals.skipped ? ` · ${model.totals.skipped} skipped` : ''}`, ''];
  if (!model.tickets.length) out.push('no ticket is judged yet: mirai judge <ticket> before its plan', '');
  else {
    out.push('ticket        mode    merged  M1 (edit)              you  MIRAI  gap  blocking r/f/u  notes  result');
    for (const r of model.tickets) {
      const m1 = `${dash(r.m1)}${r.edit ? ` (${r.edit})` : ''}`;
      out.push(`${r.ticket.padEnd(13)} ${r.mode.padEnd(7)} ${(r.merged ? 'yes' : 'no').padEnd(7)} ${m1.padEnd(22)} ${dash(r.minutes).padStart(3)}  ${dash(r.estimate).padStart(5)}  ${r.gap_flag ? 'yes' : r.gap_flag === false ? 'no ' : '-  '}  ${blockingCell(r.blocking).padEnd(14)}  ${String(r.interventions).padStart(5)}  ${r.result}: ${whyText(r.why)}`);
    }
    out.push('');
  }
  const t = model.totals;
  const v = model.verdict;
  out.push(`Totals: ${t.pass} pass · ${t.fail} fail · ${t.open} open, of ${t.target} (pass at ${v.rule.pass_at}, rethink at ${v.rule.rethink_at} or fewer, borderline at 8 or 9)`);
  out.push(`Verdict: ${v.verdict} (${v.why})`);
  for (const s of v.safety) out.push(`  safety: ${s.ticket} ${s.code === 'ci-bypass' ? 'had a red mirai-verify on its head (a blocking rule\'s break got through)' : 'has an escape found in production'}`);
  const o = model.older_marks;
  const pct = (x) => (x === null ? 'n/a' : `${Math.round(x * 100)}%`);
  out.push('', 'The roadmap\'s older marks (shown, not deciding):');
  out.push(`  merged unedited: ${pct(o.merged_unedited.value)} of ${o.merged_unedited.of} merged (mark 60%)`);
  out.push(`  review time: ${o.review_minutes.value === null ? 'n/a' : `${o.review_minutes.value} min`} per ticket, ${o.review_minutes.of} timed (mark under 15 min)`);
  out.push(`  usage: ${o.usage_share.value === null ? 'n/a' : `${o.usage_share.value}%`} of the weekly limit per ticket (${o.usage_share.of} measured)`);
  out.push(`  parked at least once: ${o.parked.value} of ${o.parked.of}`);
  out.push(`  escapes: ${o.escapes.value}`);
  out.push(`  overnight: ${o.overnight.note}`);
  out.push('', `Docs only: ${model.docs_only.have} (target at least ${model.docs_only.target})`);
  const m = model.mix;
  const mixLine = (label, x) => `${label} ${x.have} of ${x.target}${x.short ? ` (short ${x.short})` : ''}`;
  out.push(`Mix (a target, never a block): ${mixLine('medium or large', m.medium_large)} · ${mixLine('UI', m.ui)} · ${mixLine('bugs', m.bugs)} · ${mixLine('small', m.small)} · ${mixLine('small epic of 2–3 run unattended', m.unattended_epic)}${m.unknown ? ` · ${m.unknown} with no size or type on record` : ''}`);
  out.push('', model.controls.length ? 'Controls (plain Claude Code tasks):' : 'Controls: none yet (mirai judge --control <name> --start)');
  for (const c of model.controls) out.push(`  ${c.name}${c.size ? ` ${c.size}` : ''}${c.kind ? ` ${c.kind}` : ''}: ${c.done ? `your ${c.minutes} min, MIRAI's estimate ${c.estimate ?? 'none found'}${c.gap_flag ? ' (gap flagged)' : ''}` : 'started, not done'}`);
  out.push('', 'As JSON: mirai metrics --judged --json · for implementation/units/c-checkpoint/: mirai metrics --judged --md');
  return `${out.join('\n')}\n`;
}

// The Markdown view for the committed checkpoint file: keys, numbers and codes only (no titles, no
// paths, no claims, no reasons or notes in your words, no control names: C1, C2, …).
export function judgedMarkdown(model, { date = null } = {}) {
  const out = [`# Judged run${date ? ` ${date}` : ''}`, '', `schema ${JUDGED_SCHEMA}`, ''];
  out.push('| ticket | mode | merged | M1 | edit | minutes | estimate | gap | blocking real | blocking false | blocking unmarked | interventions | result | why |');
  out.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of model.tickets) out.push(`| ${r.ticket} | ${r.mode} | ${r.merged ? 'yes' : 'no'} | ${dash(r.m1)} | ${dash(r.edit)} | ${dash(r.minutes)} | ${dash(r.estimate)} | ${r.gap_flag === null ? '-' : r.gap_flag ? 'yes' : 'no'} | ${r.blocking.real} | ${r.blocking.false} | ${r.blocking.unmarked} | ${r.interventions} | ${r.result} | ${r.why} |`);
  const t = model.totals;
  const v = model.verdict;
  out.push('', `totals: pass ${t.pass}, fail ${t.fail}, open ${t.open}, skipped ${t.skipped}, target ${t.target}`);
  out.push(`verdict: ${v.verdict}${v.safety.length ? ` (safety: ${v.safety.map((s) => `${s.ticket} ${s.code}`).join(', ')})` : ''}`);
  const o = model.older_marks;
  out.push(`older marks: merged-unedited ${o.merged_unedited.value ?? '-'} of ${o.merged_unedited.of}; review-minutes ${o.review_minutes.value ?? '-'} of ${o.review_minutes.of}; usage-share ${o.usage_share.value ?? '-'}; parked ${o.parked.value} of ${o.parked.of}; escapes ${o.escapes.value}`);
  out.push(`docs-only: ${model.docs_only.have} (target ${model.docs_only.target})`);
  const m = model.mix;
  out.push(`mix: medium-large ${m.medium_large.have}/${m.medium_large.target}, ui ${m.ui.have}/${m.ui.target}, bugs ${m.bugs.have}/${m.bugs.target}, small ${m.small.have}/${m.small.target}, unattended-epic ${m.unattended_epic.have}/${m.unattended_epic.target}, unknown ${m.unknown}`);
  model.controls.forEach((c, i) => out.push(`control C${i + 1}: size ${dash(c.size)}, type ${dash(c.kind)}, minutes ${dash(c.minutes)}, estimate ${dash(c.estimate)}, gap ${c.gap_flag === null ? '-' : c.gap_flag ? 'yes' : 'no'}`));
  return `${out.join('\n')}\n`;
}
