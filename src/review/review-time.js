import { appendEvent } from '../store/journal.js';

// Your review time (unit 48, Scope 5 and 6; Jet's decision 1): measured inside `mirai review-mr`,
// in your terminal only. A session runs from opening the screen to your decision (merge, send back,
// later) or `q`; a gap between two keys longer than `[review] idle_minutes` (default 5) is idle and
// isn't counted. Each session is one `review_time` line (MIRAI's); a ticket's review time is the
// sum of its sessions until its MR merged. A ticket with no session (reviewed on the host, or before
// unit 48) has no review time: incomplete, never 0.

export const IDLE_MINUTES = 5;

// One session's time from its key times (ms): `start` (the screen opened), `keys` (every key pressed,
// in order), `end` (the decision). Each gap (start → first key → … → end) over the idle limit is idle
// as a whole. Returns { active_seconds, idle_seconds, keys }.
export function sessionTime({ start, keys = [], end, idleMinutes = IDLE_MINUTES }) {
  const limit = idleMinutes * 60_000;
  let active = 0;
  let idle = 0;
  let prev = start;
  for (const t of [...keys, end]) {
    const gap = Math.max(0, t - prev);
    if (gap > limit) idle += gap;
    else active += gap;
    prev = Math.max(prev, t);
  }
  return { active_seconds: Math.round(active / 1000), idle_seconds: Math.round(idle / 1000), keys: keys.length };
}

// The screen's clock: started when the screen opens; `key()` for each key pressed; `stop()` at your
// decision, once (later calls return the first result).
// `start`: when the screen opened (default now).
export function reviewClock({ now = () => new Date(), idleMinutes = IDLE_MINUTES, start: opened = null } = {}) {
  const start = (opened ?? now()).getTime();
  const keys = [];
  let stopped = null;
  return {
    idleMinutes,
    key() {
      if (!stopped) keys.push(now().getTime());
    },
    stop() {
      stopped ??= sessionTime({ start, keys, end: now().getTime(), idleMinutes });
      return stopped;
    },
    get stopped() {
      return stopped !== null;
    },
  };
}

// The session's `review_time` line. `ended`: merge, send-back, later or quit.
export function logReviewTime(store, { ticket, mr = null, head, time, idleMinutes, ended }) {
  return appendEvent(store, {
    type: 'review_time', by: 'script', ticket, ...(Number.isInteger(mr) && mr > 0 ? { mr } : {}), head,
    active_seconds: time.active_seconds, idle_seconds: time.idle_seconds, keys: time.keys, idle_minutes: idleMinutes, ended,
  });
}

// A ticket's review time from the journal: null when it has no session (incomplete), else
// { seconds, idle_seconds, sessions, merged }: the sessions logged before its MR merged (all of
// them while it isn't merged: `merged: false`, the time so far).
export function reviewTimeOf(events, ticket) {
  const merged = events.find((e) => e.type === 'mr_merged' && e.ticket === ticket)?.seq ?? null;
  const sessions = events.filter((e) => e.type === 'review_time' && e.ticket === ticket && (merged === null || e.seq < merged));
  if (!sessions.length) return null;
  return {
    seconds: sessions.reduce((s, e) => s + e.active_seconds, 0),
    idle_seconds: sessions.reduce((s, e) => s + e.idle_seconds, 0),
    sessions: sessions.length,
    merged: merged !== null,
  };
}

// Unit 56 (56-11, C5): your review time per MR, for M6. A ticket MR: its own sessions until it
// merged (as reviewTimeOf). An epic MR (unit 53, the MR you actually merge): its own `review_time`
// sessions (ticket = the epic's key) plus its tickets' sessions, until the epic merged into the
// integration branch (mergeEpic's `mr_merged` lines, target integration, with the epic; or
// `epic_merged`). `tickets`: the epic's tickets; left empty, the ones the journal ties to the epic
// (its lands and merges). Returns null when no session was timed (incomplete, never 0), else
// { seconds, idle_seconds, sessions, merged }.
export function mrReviewTime(events, { epic = null, ticket = null, tickets = [] } = {}) {
  if (!epic && !ticket) return null;
  if (!epic) return reviewTimeOf(events, ticket);
  const own = tickets.length ? tickets : epicTicketsOf(events, epic);
  const keys = new Set([epic, ...own]);
  const merged = epicMergedAt(events, epic, own);
  const sessions = events.filter((e) => e.type === 'review_time' && keys.has(e.ticket) && (merged === null || e.seq < merged));
  if (!sessions.length) return null;
  return {
    seconds: sessions.reduce((s, e) => s + e.active_seconds, 0),
    idle_seconds: sessions.reduce((s, e) => s + e.idle_seconds, 0),
    sessions: sessions.length,
    merged: merged !== null,
  };
}

// The tickets the journal ties to an epic: its lands and the merges into (or with) it, in order.
function epicTicketsOf(events, epic) {
  const out = [];
  for (const e of events) {
    if ((e.type === 'landed' || e.type === 'mr_merged') && e.epic === epic && typeof e.ticket === 'string' && !out.includes(e.ticket)) out.push(e.ticket);
  }
  return out;
}

// The seq of an epic's merge into the integration branch, or null.
function epicMergedAt(events, epic, tickets = []) {
  const hit = events.find((e) => (e.type === 'epic_merged' && e.epic === epic)
    || (e.type === 'mr_merged' && e.target === 'integration' && (e.epic === epic || e.ticket === epic || (e.epic === undefined && tickets.includes(e.ticket)))));
  return hit?.seq ?? null;
}

// Unit 56 (56-11): the MR's timeline, shown beside your review time as an upper bound (labelled so;
// never summed into M6): opened → merged in seconds (null while it isn't merged or wasn't opened by
// MIRAI), and the longest `answered_after_s` of its tickets' landed-ticket oks (53's packet-open to
// answer time). `key`: an epic's key or a ticket's.
export function mrTimeline(events, key) {
  const isEpic = events.some((e) => (e.type === 'mr_opened' && e.item === key && e.ticket === undefined) || (e.type === 'epic_merged' && e.epic === key) || ((e.type === 'landed' || e.type === 'mr_merged') && e.epic === key));
  const opened = events.find((e) => e.type === 'mr_opened' && (isEpic ? e.item === key && e.ticket === undefined : e.ticket === key)) ?? null;
  const tickets = isEpic ? epicTicketsOf(events, key) : [key];
  const mergedSeq = isEpic ? epicMergedAt(events, key, tickets) : (events.find((e) => e.type === 'mr_merged' && e.ticket === key)?.seq ?? null);
  const merged = mergedSeq === null ? null : events.find((e) => e.seq === mergedSeq);
  const ms = opened && merged ? Date.parse(merged.ts) - Date.parse(opened.ts) : NaN;
  const answers = events.filter((e) => e.type === 'ticket_reviewed' && tickets.includes(e.ticket) && Number.isFinite(e.answered_after_s)).map((e) => e.answered_after_s);
  return {
    label: 'upper bound',
    key,
    epic: isEpic,
    opened_to_merged_s: Number.isFinite(ms) && ms >= 0 ? Math.round(ms / 1000) : null,
    answered_after_s: answers.length ? Math.max(...answers) : null,
    merged: merged !== null,
  };
}

// "12 min 30 s", "45 s".
export function reviewTimeText(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m ? `${m} min${s ? ` ${s} s` : ''}` : `${s} s`;
}

// Your marks on the reviewer's findings, each a signed `finding_mark` line. `marks`: [{ finding,
// fingerprint, category, kind, mark, review, round, sent_back }]. Returns their seqs.
export function logMarks(store, signer, ticket, marks) {
  return marks.map((m) => appendEvent(store, { type: 'finding_mark', by: 'human', ticket, finding: m.finding, fingerprint: m.fingerprint, category: m.category, kind: m.kind, mark: m.mark, review: m.review, round: m.round, sent_back: m.sent_back === true }, { signer }));
}
