import { CACHED_WEIGHT } from './usage.js';

// Unit 57 (57-12..57-14, 57-24; Q-2 A, Q-5 A): the cost review, the document Jet approves after the
// 15 judged tickets. Built from a `metrics/1` model (the store's, or an export with `--from`), the
// marks file (src/metrics/cost-set.js) and, from the store only, each judged ticket's result as
// `mirai metrics --judged --json` gives it (shown as a column, never recomputed). Its sections:
//   1. the set: counted and excluded tickets with their reasons, and the "MIRAI's fault?" list you
//      mark (Q-5 A): 56c's re-plans out of a wrong locked test apart from the other re-plans, 56d's
//      `repeat` parks and second tries for a passing cause, F191's QA re-runs;
//   2. per step × declared size: launches, rounds, and per launch the median and max of turns,
//      weighted tokens (in, out, cached apart), minutes and limit share; Thudos and sample-app apart;
//   3. per ticket: each step's share of its weighted tokens;
//   4. `tdd` on vs off;
//   5. cold starts: each ticket's first launch, its minutes and run_tests calls;
//   6. the top 3 sources of waste, by a fixed rule (57-13), and every other candidate below;
//   7. proposed values per step and size (57-14), each a P54 proposal Jet approves;
//   8. the e2e step's run → edit → run cycles (57-24, F106).
// Keys, step names, numbers and reason codes only (56-29's rule); the one path is 57-24's file
// name of a cycle, as describeTool keeps it. A ticket not counted is in no number. No clock decides
// anything (56-41): the date is given.

export const COST_REVIEW_SCHEMA = 'cost-review/1';
const SIZES = ['S', 'M', 'L', 'unknown'];
const CYCLES_WASTE = 3;
const SHARE_WASTE = 0.25;
const TURNS_WASTE = 2;
const MARGIN = 1.25;
const MIN_LAUNCHES = 3;

const median = (xs) => {
  const s = xs.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round(((s[m - 1] + s[m]) / 2) * 100) / 100;
};
const max = (xs) => {
  const s = xs.filter((x) => typeof x === 'number' && Number.isFinite(x));
  return s.length ? Math.max(...s) : null;
};
const sum = (xs) => xs.reduce((t, x) => t + (typeof x === 'number' ? x : 0), 0);
const dash = (v) => (v === null || v === undefined ? '-' : String(v));
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '-');
const sizeOf = (t) => (SIZES.includes(t.size_declared) ? t.size_declared : 'unknown');
const KEY = /^[A-Z][A-Z0-9]{0,9}-[0-9]{1,6}$/;
const WORD = /^[a-z][a-z0-9-]{0,40}$/;
const safe = (s, re) => (typeof s === 'string' && re.test(s) ? s : '?');

// The tickets the review covers: the judged ones (not skipped), else, with nothing judged, every
// ticket with a launch (said so). Each with { counted, mark, source }.
export function reviewSet(model, set) {
  const rows = (model.tickets ?? []).filter((t) => KEY.test(t.ticket ?? ''));
  const judged = rows.filter((t) => t.judged === 'mirai' || t.judged === 'docs');
  const window = judged.length ? 'judged' : 'launched';
  const list = judged.length ? judged : rows.filter((t) => (t.launches ?? []).length);
  return {
    window,
    tickets: list.map((t) => {
      const mark = set.marks.get(t.ticket) ?? null;
      return { row: t, key: t.ticket, counted: mark ? mark.counted : true, mark, source: mark?.source ?? set.source };
    }),
  };
}

// 57-13: the waste candidates by the fixed rule, ranked by the weighted tokens they account for.
export function wasteCandidates(counted) {
  const out = new Map();
  const add = (rule, step, size, tokens, ticket, what) => {
    const k = `${rule}|${step}|${size}`;
    if (!out.has(k)) out.set(k, { rule, step, size, tokens: 0, tickets: new Set(), what });
    const c = out.get(k);
    c.tokens += tokens;
    c.tickets.add(ticket);
  };
  const all = counted.flatMap((t) => (t.row.launches ?? []).map((l) => ({ ...l, ticket: t.key, size: sizeOf(t.row) })));
  const stepMedian = new Map([...new Set(all.map((l) => l.step))].map((s) => [s, median(all.filter((l) => l.step === s).map((l) => l.turns))]));
  for (const t of counted) {
    const ls = t.row.launches ?? [];
    const total = sum(ls.map((l) => l.weighted_tokens));
    const size = sizeOf(t.row);
    const steps = [...new Set(ls.map((l) => l.step))];
    for (const step of steps) {
      const of = ls.filter((l) => l.step === step);
      const w = sum(of.map((l) => l.weighted_tokens));
      // (a) a step that takes 25% or more of a small ticket's weighted tokens.
      if (size === 'S' && total && w / total >= SHARE_WASTE) add('a', step, size, w, t.key, `${step} takes ${SHARE_WASTE * 100}% or more of a small ticket`);
      // (c) the same step launched again on one ticket (fix rounds, retries, re-runs).
      if (of.length > 1) add('c', step, size, sum(of.slice(1).map((l) => l.weighted_tokens)), t.key, `${step} launched more than once on a ticket`);
    }
    for (const l of ls) {
      // (b) a launch with 2 × or more of its step's median turns.
      const m = stepMedian.get(l.step);
      if (m && l.turns >= TURNS_WASTE * m) add('b', l.step, size, l.weighted_tokens, t.key, `a ${l.step} launch with ${TURNS_WASTE} × its step's median turns or more`);
      // (d) a run → edit → run loop on one file (57-24), 3 cycles or more.
      if ((l.cycles ?? []).some((c) => c.cycles >= CYCLES_WASTE)) add('d', l.step, size, l.weighted_tokens, t.key, `a ${l.step} launch looping run → edit → run on one file (${CYCLES_WASTE} cycles or more)`);
    }
  }
  return [...out.values()].map((c) => ({ ...c, tickets: [...c.tickets].sort() })).sort((a, b) => b.tokens - a.tokens || (a.rule < b.rule ? -1 : 1));
}

// 57-14: a proposal per step and size from the counted launches; fewer than 3: none. Never below the
// sample-app column's median.
export function proposals(counted, sample) {
  const out = [];
  const keyOf = (l) => `${l.step}|${l.size}`;
  const groups = new Map();
  for (const l of counted) {
    if (!groups.has(keyOf(l))) groups.set(keyOf(l), []);
    groups.get(keyOf(l)).push(l);
  }
  for (const [k, ls] of [...groups].sort()) {
    const [step, size] = k.split('|');
    if (ls.length < MIN_LAUNCHES) {
      out.push({ step, size, launches: ls.length, proposal: null, why: 'keep today\'s: not enough data' });
      continue;
    }
    const s = sample.filter((l) => l.step === step && l.size === size);
    const floor = (key) => median(s.map((l) => l[key])) ?? 0;
    const turns = Math.max(Math.ceil(MARGIN * max(ls.map((l) => l.turns))), Math.ceil(floor('turns')));
    // The allowances (the cold-start allowance) are P54's (57-6); none are added in Phase 1a.
    const minutes = Math.max(Math.ceil(MARGIN * max(ls.map((l) => l.minutes))), Math.ceil(floor('minutes')));
    const tokens = Math.max(Math.ceil(MARGIN * max(ls.map((l) => l.weighted_tokens))), Math.ceil(floor('weighted_tokens')));
    out.push({ step, size, launches: ls.length, proposal: { turns, minutes, tokens }, why: 'P54 proposal, Jet approves' });
  }
  return out;
}

// The model. `model`: metrics/1; `set`: the checked marks; `judged`: Map ticket → { result, why }
// (null with --from: the column says so); `date`: YYYY-MM-DD.
export function costReviewModel({ model, set, judged = null, date, from = null }) {
  const s = reviewSet(model, set);
  const counted = s.tickets.filter((t) => t.counted);
  const launches = (list) => list.flatMap((t) => (t.row.launches ?? []).map((l) => ({ ...l, ticket: t.key, size: sizeOf(t.row), source: t.source })));
  const all = launches(counted);
  const steps = [...new Set(all.map((l) => l.step))];
  const table = [];
  for (const source of ['thudos', 'sample-app']) {
    for (const step of steps) {
      for (const size of SIZES) {
        const ls = all.filter((l) => l.source === source && l.step === step && l.size === size);
        if (!ls.length) continue;
        const stat = (k) => ({ median: median(ls.map((l) => l[k])), max: max(ls.map((l) => l[k])) });
        table.push({
          source, step, size, launches: ls.length, rounds: new Set(ls.map((l) => `${l.ticket}:${l.round ?? 0}`)).size,
          turns: stat('turns'), weighted_tokens: stat('weighted_tokens'), tokens_in: stat('tokens_in'), tokens_out: stat('tokens_out'), tokens_cached: stat('tokens_cached'), minutes: stat('minutes'), limit_share: stat('limit_share'),
        });
      }
    }
  }
  const perTicket = counted.map((t) => {
    const ls = t.row.launches ?? [];
    const total = sum(ls.map((l) => l.weighted_tokens));
    return { ticket: t.key, size: sizeOf(t.row), weighted_tokens: total, steps: [...new Set(ls.map((l) => l.step))].map((step) => ({ step, share: total ? Math.round((100 * sum(ls.filter((l) => l.step === step).map((l) => l.weighted_tokens))) / total) : null })) };
  });
  const tdd = ['on', 'off', null].map((v) => {
    const of = counted.filter((t) => (t.row.tdd ?? null) === v);
    return { tdd: v ?? 'unknown', tickets: of.length, weighted_tokens_median: median(of.map((t) => sum((t.row.launches ?? []).map((l) => l.weighted_tokens)))), rounds_median: median(of.map((t) => t.row.rounds?.used ?? null)) };
  }).filter((x) => x.tickets);
  const cold = counted.map((t) => {
    const first = (t.row.launches ?? [])[0] ?? null;
    return first ? { ticket: t.key, step: first.step, minutes: first.minutes, run_tests: first.run_tests } : null;
  }).filter(Boolean);
  const waste = wasteCandidates(counted);
  const sample = launches(s.tickets.filter((t) => t.counted && t.source === 'sample-app'));
  const props = proposals(all.filter((l) => l.source === 'thudos'), sample);
  const loops = all.filter((l) => l.step === 'e2e').map((l) => ({ ticket: l.ticket, launch_id: l.launch_id, turns: l.turns, cycles: l.cycles ?? null }));
  const check = [];
  for (const t of counted) {
    const r = t.row.recoveries ?? {};
    const replans = t.row.rounds?.replans ?? 0;
    if (r.red_test_wrong) check.push({ ticket: t.key, item: 're-plan red-test-wrong', count: r.red_test_wrong });
    if (replans - (r.red_test_wrong ?? 0) > 0) check.push({ ticket: t.key, item: 're-plan other', count: replans - (r.red_test_wrong ?? 0) });
    const repeat = (t.row.parks ?? []).filter((p) => p.reason === 'repeat').reduce((n, p) => n + p.count, 0);
    if (repeat) check.push({ ticket: t.key, item: 'park repeat', count: repeat });
    for (const p of (t.row.parks ?? []).filter((x) => x.reason !== 'repeat')) check.push({ ticket: t.key, item: `park ${safe(p.reason, WORD)}`, count: p.count });
    const again = new Map();
    for (const e of r.again ?? []) again.set(`${safe(e.step, WORD)} ${safe(e.cause, WORD)}`, (again.get(`${safe(e.step, WORD)} ${safe(e.cause, WORD)}`) ?? 0) + 1);
    for (const [k, n] of again) check.push({ ticket: t.key, item: `step_again ${k}`, count: n });
    if (r.qa_screen_reruns) check.push({ ticket: t.key, item: 'qa re-run qa-no-screen-evidence', count: r.qa_screen_reruns });
  }
  return {
    schema: COST_REVIEW_SCHEMA, date, from: from ? 'export' : 'store', window: s.window,
    set: s.tickets.map((t) => ({ ticket: t.key, counted: t.counted, size: sizeOf(t.row), type: t.row.ticket_type ?? null, e2e: t.row.e2e ?? null, source: t.source, calibration: t.mark?.calibration ?? null, concurrent_use: t.mark?.concurrent_use ?? null, excluded_because: t.mark?.excluded_because ?? null, judged: judged ? judged.get(t.key) ?? null : undefined })),
    check, table, per_ticket: perTicket, tdd, cold, waste, proposals: props, loops,
    weight: CACHED_WEIGHT,
  };
}

// The document (Markdown): numbers, codes and keys only.
export function costReviewMarkdown(m) {
  const out = [`# Cost review, ${m.date}`, '', `Schema \`${m.schema}\`, from the ${m.from === 'export' ? 'metrics/1 export' : 'store'}. Weighted tokens = input + output + ${m.weight} × cached input. Every number is per launch unless it says otherwise.`, ''];
  const counted = m.set.filter((t) => t.counted);
  out.push('## 1. The set', '');
  out.push(m.window === 'judged' ? `The judged tickets: ${m.set.length}, ${counted.length} counted.` : `No ticket is judged: every ticket with a launch, ${m.set.length}, ${counted.length} counted.`, '');
  out.push('| ticket | counted | size | type | e2e | source | calibration | concurrent use | excluded because | judged |', '|---|---|---|---|---|---|---|---|---|---|');
  for (const t of m.set) out.push(`| ${t.ticket} | ${t.counted ? 'yes' : 'no'} | ${t.size} | ${dash(t.type)} | ${t.e2e === null ? '-' : t.e2e ? 'yes' : 'no'} | ${t.source} | ${dash(t.calibration)} | ${dash(t.concurrent_use)} | ${t.excluded_because ? `${t.excluded_because.code} (${t.excluded_because.findings.join(', ')})` : '-'} | ${t.judged === undefined ? 'not in an export' : t.judged ? `${t.judged.result}: ${t.judged.why}` : '-'} |`);
  out.push('', '### Check: MIRAI\'s fault? (yours to mark, Q-5 A)', '');
  if (!m.check.length) out.push('Nothing to check.');
  for (const c of m.check) out.push(`- [ ] ${c.ticket}: ${c.item} × ${c.count}: MIRAI's fault? yes / no`);
  out.push('', '## 2. Per step and declared size', '');
  out.push('| source | step | size | launches | rounds | turns med/max | weighted med/max | in med/max | out med/max | cached med/max | minutes med/max | limit share med/max |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
  const mm = (x) => `${dash(x.median)} / ${dash(x.max)}`;
  for (const r of m.table) out.push(`| ${r.source} | ${r.step} | ${r.size} | ${r.launches} | ${r.rounds} | ${mm(r.turns)} | ${mm(r.weighted_tokens)} | ${mm(r.tokens_in)} | ${mm(r.tokens_out)} | ${mm(r.tokens_cached)} | ${mm(r.minutes)} | ${mm(r.limit_share)} |`);
  if (!m.table.length) out.push('| - | - | - | 0 | 0 | - | - | - | - | - | - | - |');
  out.push('', '## 3. Per ticket: each step\'s share of its weighted tokens', '');
  for (const t of m.per_ticket) out.push(`- ${t.ticket} (${t.size}, ${t.weighted_tokens} weighted): ${t.steps.map((s) => `${s.step} ${dash(s.share)}%`).join(', ') || 'no launch'}`);
  out.push('', '## 4. tdd on and off', '');
  for (const x of m.tdd) out.push(`- tdd ${x.tdd}: ${x.tickets} ticket${x.tickets === 1 ? '' : 's'}, median ${dash(x.weighted_tokens_median)} weighted per ticket, median ${dash(x.rounds_median)} rounds`);
  out.push('', '## 5. Cold starts (each ticket\'s first launch)', '');
  for (const c of m.cold) out.push(`- ${c.ticket}: ${c.step}, ${c.minutes} min, ${dash(c.run_tests)} run_tests call${c.run_tests === 1 ? '' : 's'}`);
  out.push(`- median ${dash(median(m.cold.map((c) => c.minutes)))} min, max ${dash(max(m.cold.map((c) => c.minutes)))} min`);
  out.push('', '## 6. Waste (57-13\'s rule, by weighted tokens)', '');
  const RULE = { a: '(a) share of a small ticket', b: '(b) turns over 2 × the median', c: '(c) repeated launches', d: '(d) run → edit → run loop' };
  m.waste.slice(0, 3).forEach((w, i) => out.push(`${i + 1}. ${RULE[w.rule]}: ${w.step}, size ${w.size}: ${w.tokens} weighted tokens (${w.tickets.join(', ')}); ${pct(w.tokens, sum(m.per_ticket.map((t) => t.weighted_tokens)))} of the counted total`));
  if (!m.waste.length) out.push('No candidate.');
  if (m.waste.length > 3) {
    out.push('', 'Every other candidate:');
    for (const w of m.waste.slice(3)) out.push(`- ${RULE[w.rule]}: ${w.step}, size ${w.size}: ${w.tokens} (${w.tickets.join(', ')})`);
  }
  out.push('', '## 7. Proposed values (P54 proposal, Jet approves)', '');
  out.push('| step | size | counted launches | turns | minutes | weighted tokens | note |', '|---|---|---|---|---|---|---|');
  for (const p of m.proposals) out.push(`| ${p.step} | ${p.size} | ${p.launches} | ${dash(p.proposal?.turns)} | ${dash(p.proposal?.minutes)} | ${dash(p.proposal?.tokens)} | ${p.why} |`);
  out.push('', '## 8. The e2e step\'s loops (F106)', '');
  if (!m.loops.length) out.push('No e2e launch.');
  for (const l of m.loops) {
    const top = (l.cycles ?? [])[0];
    out.push(`- ${l.ticket} ${l.launch_id}: ${l.turns} turns; ${l.cycles === null ? 'no tool calls recorded' : top ? `${top.cycles} run-edit cycle${top.cycles === 1 ? '' : 's'} on ${top.file} (calls per cycle: ${top.calls.join(', ')})` : 'no run-edit cycle'}`);
  }
  out.push('');
  return out.join('\n');
}
