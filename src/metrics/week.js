import { latestWeekly } from '../loop/ledger.js';
import { ROUND_DEFAULTS, readLoop } from '../loop/guard.js';
import { m1, m1Rate, mergedMrs } from '../reports/m1.js';
import * as reviewTime from '../review/review-time.js';
import { usageSince } from '../store/global.js';
import { hostWords } from '../ship/words.js';
import { readRunLines } from './runs.js';
import { ticketUsage } from './usage.js';

// Unit 56 (56-10..56-15, 56-42; Jet's Q-3 B): the week's numbers that head the end-of-run report.
//
// "The week" (56-42) is the subscription's weekly window: the usage ledger's latest weekly reading
// names when the window resets (`resets_at`, as 55's usage check reads it, src/loop/ledger.js), so
// the window is the 7 × 24 hours before that reset. Without a reading it is the last 168 hours.
// Never a calendar week, a weekday or a time of day (56-41): `now` is passed in, and only compared
// with other instants.
//
// A ticket counts in the week when its MR was merged in the window (M1, M6) or its launches ran in
// it (M3, M4) (56-15).

const WEEK_MS = 7 * 24 * 3600_000;
const iso = (ms) => new Date(ms).toISOString();
const msOf = (now) => (now instanceof Date ? now.getTime() : typeof now === 'number' ? now : Date.parse(now));
const round1 = (n) => Math.round(n * 10) / 10;

// { from, to (ISO), source: 'ledger' | '168h' }. A reading whose window has already reset still
// names the window's phase: its reset is moved on by whole weeks to the first one after `now` (mine:
// the windows repeat every 7 days, so that is the current one).
export function weekWindow({ env, now }) {
  const at = msOf(now);
  let reading = null;
  try {
    reading = latestWeekly(env, { before: new Date(at) });
  } catch {
    reading = null;
  }
  const resets = Number.isFinite(reading?.resets_at) ? reading.resets_at * 1000 : null;
  if (resets !== null) {
    const weeks = Math.ceil((at - resets) / WEEK_MS);
    let end = resets + Math.max(0, weeks) * WEEK_MS;
    if (end <= at) end += WEEK_MS;
    return { from: iso(end - WEEK_MS), to: iso(at), source: 'ledger', resets_at: iso(end) };
  }
  return { from: iso(at - WEEK_MS), to: iso(at), source: '168h' };
}

// Whether an ISO time falls in a window ({ from, to }); a missing window lets everything in.
export function inWindow(ts, window) {
  if (!window) return true;
  const t = Date.parse(ts ?? '');
  if (!Number.isFinite(t)) return false;
  return (!window.from || t >= Date.parse(window.from)) && (!window.to || t <= Date.parse(window.to));
}

// Unit 56 (56-11): one MR's review time, the review clock's sessions summed: an epic MR is its own
// sessions plus its tickets'. src/review/review-time.js's `mrReviewTime` when it is there; this
// stands in with the same rule (sessions before the merge) until then.
export function mrReviewTimeOf(events, { epic = null, ticket = null, tickets = [] } = {}) {
  if (typeof reviewTime.mrReviewTime === 'function') return reviewTime.mrReviewTime(events, { epic, ticket, tickets });
  const keys = new Set([epic, ticket, ...tickets].filter(Boolean));
  const mergedSeq = events.filter((e) => e.type === 'mr_merged' && e.target === 'integration' && keys.has(e.ticket)).map((e) => e.seq).sort((a, b) => a - b)[0] ?? null;
  const sessions = events.filter((e) => e.type === 'review_time' && keys.has(e.ticket) && (mergedSeq === null || e.seq < mergedSeq));
  if (!sessions.length) return null;
  return { seconds: sessions.reduce((s, e) => s + e.active_seconds, 0), sessions: sessions.length, merged: mergedSeq !== null };
}

// The MR's timeline as an upper bound of your time on it (56-11): opened → merged, in seconds; else
// 53's `answered_after_s` (the packet opened → your answer), summed; else null.
export function mrUpperBound(events, mr) {
  const keys = new Set([mr.epic, ...mr.tickets].filter(Boolean));
  const opened = events.filter((e) => e.type === 'mr_opened' && (mr.epic ? e.item === mr.epic || (!e.item && keys.has(e.ticket)) : e.ticket === mr.key)).map((e) => Date.parse(e.ts ?? '')).filter(Number.isFinite).sort((a, b) => a - b)[0];
  const merged = events.filter((e) => e.type === 'mr_merged' && e.target === 'integration' && keys.has(e.ticket)).map((e) => Date.parse(e.ts ?? '')).filter(Number.isFinite).sort((a, b) => a - b)[0];
  if (Number.isFinite(opened) && Number.isFinite(merged) && merged >= opened) return Math.round((merged - opened) / 1000);
  const answered = events.filter((e) => (e.type === 'ticket_reviewed' && keys.has(e.ticket)) || (e.type === 'approval' && e.kind === 'epic-merge' && e.item === mr.epic)).map((e) => e.answered_after_s).filter((n) => typeof n === 'number');
  return answered.length ? Math.round(answered.reduce((s, n) => s + n, 0)) : null;
}

// The week's numbers, as plain JSON (the model's header and `mirai metrics --week`). Reads the
// journal (`events`), the run logs (`runLines`, read from the store when not given), git (M1, through
// m1()) and the usage ledger. `rows` (optional) stands in for M1's rows (already classified).
export function weekNumbers({ store = null, cwd = null, env, events, config = {}, host = null, words = hostWords(host?.name ?? null), now, runLines = null, rows = null, window = null }) {
  const win = window ?? weekWindow({ env, now });
  const lines = runLines ?? (store ? readRunLines(store) : []);
  // M1 (56-10): the tickets whose MR merged into the integration branch, or closed, in the window.
  const mergedIn = new Set(events.filter((e) => ((e.type === 'mr_merged' && e.target === 'integration') || e.type === 'mr_closed') && e.ticket && inWindow(e.ts, win)).map((e) => e.ticket));
  let m1Rows = rows;
  if (!m1Rows) {
    m1Rows = [];
    if (store && mergedIn.size) {
      try {
        m1Rows = m1({ root: store.checkout, env: store.gitEnv, events, codePaths: config.gate?.code_paths ?? ['**'], integration: config.git?.integration_branch ?? store.branch, host, tickets: [...mergedIn], words }).rows;
      } catch {
        m1Rows = [];
      }
    }
  }
  m1Rows = m1Rows.filter((r) => mergedIn.has(r.ticket));
  const rate = m1Rate(m1Rows);
  const mrs = mergedMrs(m1Rows);
  const mergedTickets = mrs.reduce((n, mr) => n + mr.tickets.length, 0);

  // M6 (56-11): your active review time per merged MR; untimed MRs counted apart, never 0.
  const times = mrs.map((mr) => ({ mr, time: mrReviewTimeOf(events, mr.epic ? { epic: mr.epic, tickets: mr.tickets } : { ticket: mr.key }), upper: mrUpperBound(events, mr) }));
  const timed = times.filter((t) => t.time);
  const uppers = times.map((t) => t.upper).filter((n) => typeof n === 'number');
  const totalSeconds = timed.reduce((s, t) => s + t.time.seconds, 0);

  // M4 (56-13): MIRAI's share of the weekly limit since the window began (the ledger), and the
  // average share of a merged ticket (its launches, measured only).
  let weekShare = null;
  try {
    weekShare = round1(usageSince(env, new Date(win.from)));
  } catch {
    weekShare = null;
  }
  const launchedIn = new Set(lines.filter((l) => l.event === 'agent_run' && l.item && l.item !== 'run' && inWindow(l.ts, win)).map((l) => l.item));
  const incomplete = [...launchedIn].filter((t) => lines.some((l) => l.event === 'agent_run' && l.item === t && inWindow(l.ts, win) && l.limit_share_source === 'unknown')).sort();
  const mergedUsage = mrs.flatMap((mr) => mr.tickets).map((t) => ticketUsage(lines, t)).filter((u) => u.launches > 0 && !u.incomplete);
  const perMerged = mergedUsage.length ? round1(mergedUsage.reduce((s, u) => s + u.limit_share, 0) / mergedUsage.length) : null;

  // M3 (56-14): rounds used per ticket (of the cap), re-plans, the share parked at least once, and
  // parks by reason, over the tickets whose launches ran in the window.
  const loopTickets = [...launchedIn].sort();
  const roundsOf = (t) => {
    if (store) {
      try {
        const l = readLoop(store, t);
        return { used: l.rounds_used ?? 0, replans: l.replans_used ?? 0 };
      } catch {
        // falls back to the launches below
      }
    }
    const mine = lines.filter((l) => l.event === 'agent_run' && l.item === t);
    return { used: Math.max(0, ...mine.map((l) => l.round ?? 0)), replans: mine.filter((l) => l.step === 'replan').length };
  };
  const loops = loopTickets.map((t) => ({ ticket: t, ...roundsOf(t) }));
  const parks = events.filter((e) => e.type === 'status_written' && e.state === 'blocked' && typeof e.park_reason === 'string' && inWindow(e.ts, win) && loopTickets.includes(e.ticket));
  const parkedTickets = new Set(parks.map((e) => e.ticket));
  const byReason = new Map();
  for (const e of parks) byReason.set(e.park_reason, (byReason.get(e.park_reason) ?? 0) + 1);

  return {
    window: win,
    merged_mrs: mrs.length,
    merged_tickets: mergedTickets,
    m1: { as_is: rate.asIs, edited: rate.edited, handed_back: rate.handedBack, closed: rate.closed, unknown: rate.unknown, rate: rate.rate },
    review: { timed: timed.length, untimed: times.length - timed.length, avg_seconds: timed.length ? Math.round(totalSeconds / timed.length) : null, total_seconds: totalSeconds, upper_bound_avg_seconds: uppers.length ? Math.round(uppers.reduce((s, n) => s + n, 0) / uppers.length) : null },
    usage: { week_share: weekShare, per_merged_ticket: perMerged, incomplete },
    loops: {
      avg_rounds: loops.length ? round1(loops.reduce((s, l) => s + l.used, 0) / loops.length) : null,
      rounds_cap: config.loop?.rounds ?? ROUND_DEFAULTS.rounds,
      replans: loops.reduce((s, l) => s + l.replans, 0),
      parked_share: loops.length ? Math.round((parkedTickets.size / loops.length) * 100) / 100 : null,
      parks_by_reason: [...byReason].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || (a.reason < b.reason ? -1 : 1)),
    },
  };
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pct = (n) => `${round1(n)}%`;
const minutes = (s) => (s >= 60 ? `${Math.round(s / 60)} min` : `${s} s`);

// At most two lines (56-4): the value line, then your review time and usage. Pure: the numbers and
// the host's words only. "no MR merged via MIRAI this week yet" with nothing merged, never 0%.
export function weekLines(numbers, words = hostWords(null)) {
  const n = numbers;
  const mr = (k) => (k === 1 ? words.short : `${words.short}s`);
  const first = [];
  if (!n.merged_mrs) first.push(`no ${words.short} merged via MIRAI this week yet`);
  else {
    first.push(`${n.merged_mrs} ${mr(n.merged_mrs)} merged via MIRAI this week (${plural(n.merged_tickets, 'ticket')})`);
    const judged = n.m1.as_is + n.m1.edited + n.m1.handed_back;
    if (judged) first.push(`${n.m1.as_is} of ${judged} without edits (${Math.round((n.m1.as_is / judged) * 100)}%)`);
    if (n.m1.handed_back) first.push(`${n.m1.handed_back} handed back`);
    if (n.m1.unknown) first.push(`${n.m1.unknown} unknown`);
  }
  const second = [];
  if (n.merged_mrs) {
    const total = n.review.timed + n.review.untimed;
    if (n.review.timed) second.push(`your review: ${minutes(n.review.avg_seconds)} per ${words.short}${n.review.untimed ? ` (${n.review.untimed} of ${total} not timed)` : ''}`);
    else second.push(`your review: not timed (${n.review.untimed} of ${total})`);
  }
  if (n.usage.week_share !== null) {
    const parts = [`usage: ${pct(n.usage.week_share)} of the week`];
    if (n.usage.per_merged_ticket !== null) parts.push(`${pct(n.usage.per_merged_ticket)} per merged ticket`);
    second.push(`${parts.join(', ')}${n.usage.incomplete.length ? ` (${n.usage.incomplete.length} incomplete)` : ''}`);
  }
  return [first.join(' · '), ...(second.length ? [second.join(' · ')] : [])];
}
