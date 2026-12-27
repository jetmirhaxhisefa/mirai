import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { documentsAt } from '../agent/inputs.js';
import { planPath } from '../agent/plan.js';
import { epicChain, provenWith } from '../epic/chain.js';
import { epicTickets, registeredEpics } from '../epic/flow.js';
import { plain } from '../status/text.js';

// Unit 58j (58j-M1): `mirai metrics --touches <EPIC>`, every step a person took in an epic's run, from
// the journal, the run logs, the session's requests and git. Read-only. The rules are 58j's A.5:
//   allowed   your three approvals before the run (the brief and PRD; the design; the tickets with the
//             start) and one run command; signing a high-risk plan, or refusing it once; the
//             answer to a question; the review and merge at the end. Shown, not counted.
//   manual    everything else: on its ticket, or on the run (a second run or resume command, a stop, an
//             update of MIRAI, a commit MIRAI didn't make).
// A signed line this file doesn't know counts as manual, so a new kind of step can't go unnoticed.
// It can't see an edit that leaves no line in these places; the proof's harness compares its own list.
//
// Planning gaps, per ticket: a question, a plan the check refused, a new plan by MIRAI.

export const TOUCHES_SCHEMA = 'touches/1';
const TICKET = /^[A-Z][A-Z0-9]*-\d+$/;
const END = new Set(['ticket_reviewed', 'finding_mark', 'finding_verdict', 'review_time', 'feedback']);
// Why a new attempt began (`attempt_started`, 58j-S3), by whose doing:
//   person   the step itself has its own signed or typed line, which is counted; without such a line
//            nobody knows who did it, so the attempt is shown as unknown
//   replan   MIRAI wrote a new plan (58j-T4, P3): a planning gap (A.5, bar 5)
//   wake     the ticket waited for one its `after` didn't name: a planning gap, once per ticket
//   moved    another ticket landed in the plan's files: a new plan, but the old one was right when it
//            was written, so no gap; shown on its own line
// A cause that isn't here is unknown: shown as that and counted as a gap, never left out.
export const ATTEMPT_CAUSES = Object.freeze({
  rejected: 'person', retry: 'person', restart: 'person',
  wake: 'wake',
  'epic-moved': 'moved',
  'same-problem': 'replan', 'red-test-wrong': 'replan', 'missing-in-plan': 'replan', 'qa-unreachable': 'replan', 'old-test-changes': 'replan', 'blocked-by-plan': 'replan', 'rounds-used': 'replan', 'no-rebase': 'replan', 'session-replan': 'replan',
});
const AFTER_GAP = 'its after was incomplete';
// The lists of 58j-P4's `plan_check` line: its result, and why the plan was checked. `faults`: how many it found.
export const PLAN_CHECK = Object.freeze({ results: ['pass', 'no', 'needs', 'unusable'], causes: ['plan', 'epic-moved'] });
const sentBack = (e) => ['park_ruling', 'session_retried', 'ticket_restarted'].includes(e.type) || (e.type === 'approval' && e.kind === 'plan' && e.decision === 'rejected');
const ms = (v) => Date.parse(v?.ts ?? v);
const round1 = (n) => Math.round(n * 10) / 10;
const bySeq = (a, b) => a.seq - b.seq;
const tally = (list, key) => list.reduce((o, x) => { const k = key(x); o[k] = (o[k] ?? 0) + 1; return o; }, {});

// The minutes of the runs that worked on tickets: waiting, paused, and the rest is active. `agents`:
// the launches' own minutes, which are part of the active ones.
export function runMinutes(lines) {
  const runs = new Map();
  for (const l of lines) runs.set(l.run_id, [...(runs.get(l.run_id) ?? []), l]);
  const t = { active: 0, waiting: 0, paused: 0, agents: 0 };
  for (const list of runs.values()) {
    if (!list.some((l) => l.event === 'queue_started' || (l.event === 'agent_run' && ['plan', 'build', 'qa'].includes(l.step)))) continue;
    list.sort(bySeq);
    const end = ms(list.find((l) => l.event === 'run_finished') ?? list.at(-1));
    let state = 'running';
    let last = ms(list[0]);
    const add = (to) => {
      const until = Math.max(last, Math.min(to, end));
      t[state === 'waiting' ? 'waiting' : state === 'paused' ? 'paused' : 'active'] += (until - last) / 60_000;
      last = until;
    };
    for (const l of list) {
      if (l.event === 'run_state') {
        add(ms(l));
        state = l.to;
      }
      if (l.event === 'agent_run') t.agents += Number(l.minutes) || 0;
    }
    add(end);
  }
  return Object.fromEntries(Object.entries(t).map(([k, v]) => [k, round1(v)]));
}

// Your approvals of an epic before its run (three are meant: Jet, 24 December 2026). One screen signs its
// lines together, so lines a few seconds apart are one. `more`: screens beyond one for each of the three:
// a refusal, or two documents asked one after the other.
export const APPROVALS = Object.freeze({ 1: 'the brief and the PRD', 2: 'the design', 3: 'the tickets with the start' });
const STAGE_OF = { brief: 1, prd: 1, 'business-change': 1, hld: 2, lld: 2, adr: 2, 'tech-note': 2, epic: 3 };
export function approvalsBefore({ events, epic, start }) {
  const all = events.filter((e) => e.type === 'approval' && e.by === 'human' && (start === null || e.ts <= start)).sort(bySeq);
  const set = all.filter((e) => e.kind === 'epic' && e.item === epic).at(-1);
  const folder = set?.path?.replace(/\/[^/]*$/, '') ?? null;
  const screens = [];
  for (const e of all.filter((x) => STAGE_OF[x.kind] && (x.kind === 'adr' || (folder && x.path?.startsWith(`${folder}/`))))) {
    const last = screens.at(-1);
    if (last && ms(e) - last.end < 5000) { last.kinds.push(e.kind); last.end = ms(e); last.stage = Math.max(last.stage, STAGE_OF[e.kind]); }
    else screens.push({ stage: STAGE_OF[e.kind], kinds: [e.kind], seq: e.seq, ts: e.ts, decision: e.decision, end: ms(e) });
  }
  const by = { 1: 0, 2: 0, 3: 0 };
  for (const x of screens) by[x.stage] += 1;
  return { screens: screens.map(({ end: _e, ...x }) => x), by_approval: by, more: Object.values(by).reduce((n, x) => n + Math.max(0, x - 1), 0) };
}

// Pure. `tickets`: [{ id, risk }]; `events`: the journal; `lines`: the run logs; `requests`: [{ id, at,
// command }] of the session; `foreign`: the epic branch's commits MIRAI can't account for;
// `questionOnly`: a Set of "<ticket>:<journal seq>" of plan decisions whose one reason to wait was an
// open question (the journal doesn't hold a plan's reasons; without the set such a plan is manual).
export function touchesModel({ epic, tickets, events, lines, requests = [], foreign = [], questionOnly = new Set() }) {
  const J = [...events].sort(bySeq);
  const R = [...lines].sort(bySeq);
  const ids = new Set(tickets.map((t) => t.id));
  const high = new Set(tickets.filter((t) => t.risk === 'high').map((t) => t.id));
  const starts = R.filter((l) => l.event === 'queue_started' && (l.names ?? []).includes(epic));
  const start = starts[0]?.ts ?? null;
  const after = (e) => start !== null && e.ts > start;
  const steps = [];
  const step = (e, kind, ticket, what, why) => steps.push({ seq: e.seq ?? null, ts: e.ts ?? null, kind, ticket, what, why });

  const said = new Set(J.map((e) => e.move_seq).filter(Boolean));
  const signed = J.filter((e) => after(e) && (e.by === 'human' || e.type === 'session_retried'));
  const refusals = new Map();
  for (const e of signed) {
    const about = e.ticket ?? e.item ?? null;
    const t = ids.has(about) ? about : null;
    if (e.type === 'status_written') {
      // The line that made the move (an approval, a ruling, a restart) says it already.
      const told = said.has(e.seq) || signed.some((x) => x.type !== 'status_written' && (x.ticket ?? x.item) === about && Math.abs(x.seq - e.seq) <= 2);
      if (!told) step(e, 'manual', t, `${t ? '' : `${about} `}moved to ${e.state}`, 'a signed move');
      continue;
    }
    // The ruling after them, or the plans' own lines, count these.
    if (['park_question', 'park_answer', 'inbox_batch'].includes(e.type)) continue;
    if (TICKET.test(about ?? '') && !t && about !== epic) {
      step(e, 'manual', null, `${e.type.replaceAll('_', ' ')} for ${about}`, 'a ticket outside the signed set');
      continue;
    }
    if (e.type === 'approval' && e.kind === 'plan') {
      const no = e.decision === 'rejected';
      if (no) refusals.set(t, (refusals.get(t) ?? 0) + 1);
      if (no && refusals.get(t) > 1) step(e, 'manual', t, 'a plan refused again', 'a second refusal');
      else if (high.has(t)) step(e, 'allowed', t, no ? 'a high-risk plan refused' : 'a high-risk plan signed', 'high risk');
      else if (questionOnly.has(`${t}:${e.seq}`)) step(e, 'allowed', t, 'a question answered at the plan', 'open question');
      else step(e, 'manual', t, no ? 'a normal-risk plan refused' : 'a normal-risk plan signed', 'plan-waits');
    } else if (e.type === 'park_ruling') {
      const park = J.find((x) => x.type === 'status_written' && x.seq === e.park_seq);
      if (e.park_reason === 'product-question' && e.choice === 'retry') step(e, 'allowed', t, 'a question answered at a park', 'open question');
      else step(e, 'manual', t, `a park settled: ${e.choice}`, `${e.park_reason}${park?.note ? `: ${plain(park.note).slice(0, 140)}` : ''}`);
    } else if (END.has(e.type) || (e.type === 'approval' && ['epic-merge', 'merge'].includes(e.kind) && !t)) step(e, 'allowed', t, 'the review and merge at the end', 'the merge');
    else step(e, 'manual', t, e.type === 'approval' ? `an approval of kind ${e.kind}` : e.type.replaceAll('_', ' '), e.park_reason ?? 'not on the list of allowed steps');
  }

  for (const s of starts.slice(1)) step(s, 'manual', null, 'the run started again', R.filter((l) => l.event === 'run_finished' && l.ts <= s.ts).at(-1)?.stop_code ?? 'no stop code');
  for (const l of R.filter(after)) {
    if ((l.event === 'run_resumed' && l.who !== 'mirai') || (l.event === 'run_state' && l.from === 'stopped')) step(l, 'manual', null, 'the run resumed by a command', 'it stopped');
    if (l.event === 'run_stop_asked') step(l, 'manual', null, 'the run stopped by a command', 'a stop');
  }
  // A sync happens only when the integration branch moved, and nothing of the run moves it.
  for (const e of J.filter((x) => x.type === 'epic_synced' && x.epic === epic && after(x))) step(e, 'manual', null, 'the integration branch moved', 'a commit the run didn\'t make, or an update of MIRAI');
  for (const c of foreign) step({ ts: null }, 'manual', null, `a commit on the epic branch that isn't MIRAI's: ${String(c.sha).slice(0, 12)}`, plain(c.why ?? 'foreign'));
  // A run or resume command that started no run left no line in the logs.
  const typed = requests.filter((q) => ['run', 'resume', 'retry', 'stop'].includes(q.command) && start !== null).sort((a, b) => ms(a.at) - ms(b.at));
  const first = typed.filter((q) => ms(q.at) <= ms(start)).at(-1);
  const counted = steps.filter((s) => !s.ticket && s.ts).map((s) => ms(s));
  for (const q of typed) {
    if (q === first || ms(q.at) <= ms(start)) continue;
    if (counted.some((c) => c >= ms(q.at) && c - ms(q.at) < 10 * 60_000)) continue; // its run is counted above
    step({ ts: q.at }, 'manual', null, `/mirai ${q.command}`, 'a second command');
  }

  const landed = [...new Set(J.filter((e) => e.type === 'landed' && ids.has(e.ticket)).map((e) => e.ticket))];
  const manual = steps.filter((s) => s.kind === 'manual');
  const touched = new Set(manual.map((s) => s.ticket).filter(Boolean));
  // With `choice` the agent decided and only says so; without it the question reached you.
  const asked = J.filter((e) => e.type === 'decision_question' && ids.has(e.item) && after(e));
  const questions = asked.filter((e) => e.choice === undefined);
  const gaps = {};
  const gap = (t, what) => { if (ids.has(t)) (gaps[t] ??= []).push(what); };
  for (const q of questions) gap(q.item, 'question');
  // The checks of each plan (58j-P4). `no` is a gap, and so is `needs` (the ticket's `after` was incomplete, as
  // at a wake). A `no` after the epic moved isn't: the plan was right when it was written. `unusable` says
  // nothing about the plan. A line with a value this list doesn't have is unknown, and a gap.
  const checks = [...J.filter((x) => x.type === 'plan_check'), ...R.filter((x) => x.event === 'plan_check')].filter((x) => ids.has(x.ticket ?? x.item) && after(x)).sort(bySeq).map((e) => {
    // A `no` has at least one fault, a pass has 0. For `needs` and `unusable` the number says nothing here.
    const faults = { pass: e.faults === 0, no: Number.isSafeInteger(e.faults) && e.faults >= 1 }[e.result] ?? (e.faults === undefined || (Number.isSafeInteger(e.faults) && e.faults >= 0));
    const known = PLAN_CHECK.results.includes(e.result) && PLAN_CHECK.causes.includes(e.cause) && faults && (e.result === 'needs') === (typeof e.needs === 'string');
    return { seq: e.seq, ticket: e.ticket ?? e.item, result: e.result ?? null, round: e.round ?? null, cause: e.cause ?? null, faults: e.faults ?? null, needs: e.needs ?? null, known };
  });
  for (const c of checks) {
    if (!c.known) gap(c.ticket, `unknown: a plan check MIRAI's counter can't read (journal line ${c.seq})`);
    else if (c.result === 'no' && c.cause === 'plan') gap(c.ticket, `plan check: ${c.faults} fault${c.faults === 1 ? '' : 's'}`);
    else if (c.result === 'needs' && !(gaps[c.ticket] ?? []).includes(AFTER_GAP)) gap(c.ticket, AFTER_GAP);
  }
  const attempts = J.filter((x) => x.type === 'attempt_started' && ids.has(x.ticket) && after(x)).map((e) => {
    const cause = e.cause ?? null;
    let by = Object.hasOwn(ATTEMPT_CAUSES, cause ?? '') ? ATTEMPT_CAUSES[cause] : 'unknown';
    // The person's line since this ticket's last attempt; it may be written just after the attempt's.
    const before = J.filter((x) => x.type === 'attempt_started' && x.ticket === e.ticket && x.seq < e.seq).at(-1)?.seq ?? -Infinity;
    if (by === 'person' && !J.some((x) => sentBack(x) && (x.ticket ?? x.item) === e.ticket && x.seq > before && x.seq <= e.seq + 2)) by = 'unknown';
    return { seq: e.seq, ticket: e.ticket, attempt: e.attempt ?? null, cause, by };
  });
  for (const a of attempts) {
    if (a.by === 'replan') gap(a.ticket, `new plan: ${a.cause}`);
    if (a.by === 'wake' && !(gaps[a.ticket] ?? []).includes(AFTER_GAP)) gap(a.ticket, AFTER_GAP);
    if (a.by === 'unknown') gap(a.ticket, `unknown: ${a.cause === null ? 'a new attempt with no cause' : Object.hasOwn(ATTEMPT_CAUSES, a.cause) ? `${a.cause}, but nobody's step is in the journal` : `a new attempt, cause "${plain(String(a.cause)).slice(0, 60)}"`}`);
  }

  const launches = R.filter((l) => l.event === 'agent_run');
  const own = launches.filter((l) => ids.has(l.item));
  const forLanded = own.filter((l) => landed.includes(l.item)).length;
  const sum = (k) => launches.reduce((n, l) => n + (Number(l[k]) || 0), 0);
  const human = (type, f = () => true) => J.filter((e) => e.type === type && f(e)).length;
  const status = (t) => J.filter((e) => e.type === 'status_written' && e.ticket === t).at(-1);
  return {
    schema: TOUCHES_SCHEMA, epic, started: start, tickets: tickets.map(({ id, risk }) => ({ id, risk: risk ?? null })),
    landed, clean: landed.filter((t) => !touched.has(t)),
    not_landed: tickets.filter((t) => !landed.includes(t.id)).map((t) => ({ ticket: t.id, state: status(t.id)?.state ?? null, why: status(t.id)?.park_reason ?? null })),
    steps, manual: { tickets: manual.filter((s) => s.ticket).length, run: manual.filter((s) => !s.ticket).length, causes: tally(manual, (s) => s.why.split(':')[0]) },
    questions: questions.map((e) => ({ seq: e.seq, ticket: e.item, type: e.decision_type })), decided: asked.length - questions.length,
    before: approvalsBefore({ events: J, epic, start }),
    gaps, attempts, plan_checks: checks, runs: starts.length,
    launches: { all: launches.length, epic: own.length, landed: forLanded, per_landed: landed.length ? round1(forLanded / landed.length) : null, by_ticket: tally(own, (l) => l.item), by_step: tally(launches, (l) => l.step) },
    minutes: runMinutes(R),
    usage: { tokens_in: sum('tokens_in'), tokens_out: sum('tokens_out'), tokens_cached: sum('tokens_cached'), limit_share: round1(sum('limit_share')) },
    models: [...new Set(launches.filter((l) => after(l) && (l.model_used ?? l.model)).map((l) => l.model_used ?? l.model))].sort(),
    claude_code: [...new Set(launches.filter((l) => l.claude_code && after(l)).map((l) => l.claude_code))].sort(),
    signed: { plans_approved: human('approval', (e) => e.kind === 'plan' && e.decision === 'accepted'), plans_rejected: human('approval', (e) => e.kind === 'plan' && e.decision === 'rejected'), rulings: human('park_ruling'), parks: human('status_written', (e) => e.state === 'blocked') },
  };
}

// The session's requests: { id, at, command }. MIRAI keeps the last 50.
export function readRequests(store) {
  const dir = join(store.dir, 'agent-requests');
  if (!existsSync(dir)) return [];
  const out = [];
  for (const f of readdirSync(dir).filter((n) => /^q-\d{14}-[0-9a-f]{8}\.(json|claimed)$/.test(n))) {
    try {
      const r = JSON.parse(readFileSync(join(dir, f), 'utf8'));
      if (r.args?.kind === 'command') out.push({ id: r.id, at: r.created_at, command: String(r.args.command ?? '') });
    } catch {
      // a request being written
    }
  }
  return out;
}

// The epic's tickets with their risk at the trust root's commit. A plan may raise its ticket's risk; it
// is then read and signed as a high-risk one.
export function epicSet({ store, trust, config, epic }) {
  const risks = new Map(documentsAt(store.checkout, trust.baseSha, config.docs?.root ?? 'docs/mirai', store.gitEnv).filter((d) => d.fm?.id).map((d) => [d.fm.id, d.fm.risk ?? null]));
  const raised = (t) => { const p = planPath(store, t); return existsSync(p) && /^risk: high$/m.test(readFileSync(p, 'utf8')); };
  return epicTickets({ store, trust, config, epic }).map((t) => ({ id: t.key, risk: raised(t.key) ? 'high' : risks.get(t.key) ?? null }));
}

// The epic branch's commits MIRAI can't account for: [{ sha, why }].
export function foreignCommits({ store, trust, config, epic, events, keys }) {
  const branch = registeredEpics(store).get(epic)?.branch;
  return branch ? epicChain({ store, epic, branch, keys, integration: trust.baseSha, events, proven: provenWith({ store, trust, config, keys }) }).foreign ?? [] : [];
}

// The model from the store. `null` when the epic has no tickets here.
export function collectTouches({ store, trust, config, events, lines, epic, keys }) {
  const tickets = epicSet({ store, trust, config, epic });
  return tickets.length ? touchesModel({ epic, tickets, events, lines, requests: readRequests(store), foreign: foreignCommits({ store, trust, config, epic, events, keys }) }) : null;
}

export function touchesText(m) {
  const out = [`${m.epic}: ${m.landed.length} of ${m.tickets.length} tickets landed, ${m.clean.length} with no manual step`];
  if (!m.started) return `${out[0]}\nno run of this epic yet\n`;
  out.push(`your approvals before the run: ${m.before.screens.length} (${[1, 2, 3].map((n) => `${APPROVALS[n]} ${m.before.by_approval[n]}`).join(', ')})${m.before.more ? `; ${m.before.more} more than the three` : ''}`);
  out.push(`manual steps: ${m.manual.tickets} on tickets, ${m.manual.run} on the run${Object.keys(m.manual.causes).length ? ` (${Object.entries(m.manual.causes).map(([k, n]) => `${k} ${n}`).join(', ')})` : ''}`);
  out.push(`questions that reached you: ${m.questions.length}; choices the agents made and listed: ${m.decided}`);
  out.push(`tickets with a planning gap: ${Object.keys(m.gaps).length}${Object.entries(m.gaps).map(([t, g]) => `\n  ${t}: ${[...new Set(g)].join(', ')}`).join('')}`);
  const why = Object.entries(tally(m.attempts, (a) => `${a.by === 'unknown' ? 'UNKNOWN ' : ''}${a.cause ?? 'no cause'}`));
  out.push(`new attempts: ${m.attempts.length}${why.length ? ` (${why.map(([k, n]) => `${plain(k).slice(0, 80)} ${n}`).join(', ')})` : ''}`);
  const results = tally(m.plan_checks, (c) => (c.known ? c.result : 'UNKNOWN'));
  out.push(`plan checks: ${m.plan_checks.length}${m.plan_checks.length ? ` (${Object.entries(results).map(([k, n]) => `${k} ${n}`).join(', ')})` : ''}`);
  const moved = m.attempts.filter((a) => a.by === 'moved');
  out.push(`new plans because the epic moved (no planning gap): ${moved.length}${moved.length ? ` (${moved.map((a) => a.ticket).join(', ')})` : ''}`);
  out.push(`launches: ${m.launches.all} (${m.launches.per_landed ?? '-'} per landed ticket); minutes: ${m.minutes.active} active, ${m.minutes.agents} of them agents, ${m.minutes.waiting} waiting, ${m.minutes.paused} paused`);
  out.push(`usage: ${m.usage.limit_share}% of a week as measured; tokens ${m.usage.tokens_in} in, ${m.usage.tokens_out} out, ${m.usage.tokens_cached} cached`);
  for (const t of m.not_landed) out.push(`not landed: ${t.ticket} (${[t.state, t.why].filter(Boolean).join(', ') || 'no state'}): mirai show ${t.ticket}`);
  out.push('', 'each step:');
  for (const s of m.steps) out.push(`  ${s.kind === 'manual' ? 'manual ' : 'allowed'} ${String(s.seq ?? '-').padStart(5)} ${s.ticket ?? 'the run'}: ${s.what} (${s.why})`);
  if (!m.steps.length) out.push('  none');
  return `${out.join('\n')}\n`;
}
