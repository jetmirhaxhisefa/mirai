import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';

import { personaOf } from '../agent/names.js';
import { planPath } from '../agent/plan.js';
import { reviewsOf } from '../agent/review.js';
import { familyNote } from '../agent/tiers.js';
import { epicHost } from '../epic/branch.js';
import { epicTitle, registeredEpics } from '../epic/flow.js';
import { planForApproval } from '../cli/commands/approve.js';
import { allLanded, epicMrFacts, epicRows } from '../epic/mr.js';
import { epicBlocked } from '../epic/sync.js';
import { collectInbox } from '../inbox/collect.js';
import { weekLines, weekNumbers } from '../metrics/week.js';
import { autoApprovalOf } from '../run/autonomy.js';
import { stopKey, stopNext, stopWords, waitWords } from '../run/notify-text.js';
import { queueScope, readQueueWorld } from '../run/queue-pick.js';
import { HELD, readNeeds } from '../run/needs.js';
import { remoteHost } from '../ship/host.js';
import { mergeMethodProblem } from '../ship/verify-check.js';
import { hostWords, wordsFor } from '../ship/words.js';
import { branchKeys } from '../sign/keys.js';
import { TICKET_ID } from '../status/ticket-file.js';
import { remotes } from '../store/git.js';
import { openStore } from '../store/home.js';
import { readJournal } from '../store/journal.js';
import { readRunLog } from '../store/run-log.js';
import { readTicketStatus } from '../store/tickets.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';
import { redact } from './render.js';
import { runReportData } from './run-report.js';
import { teamSection } from './team.js';

// Unit 56 (56-1, Jet's Q-2 C): the end-of-run report's one model (schema `report/2`), built from the
// store, git and the host with no model call. Two views render it (src/reports/views/), so they
// can't disagree. Two layers: `gatherFacts` reads the store (async, the only part that does), and
// `buildModel(facts)` is pure, so a test can build a model from facts alone (parity, any time).
//
// What a model may hold (56-29, C13): keys checked against the key pattern, counts, reason codes and
// fixed words, relative project paths, host URLs, ticket and epic titles (plain, ≤ 120 chars).
// Never a file's content, a diff, a code span, an agent's note or claim, a handover summary, a
// secret or an absolute path: those are reached through the command an item names.

export const REPORT_SCHEMA = 'report/2';
export const WAITING = Object.freeze(['gate-plan', 'gate-qa', 'needs-you', 'parked']);

// 56-2: the order of Needs you, by the step an item blocks (a plan before QA before a park), then age.
const NEEDS_RANK = Object.freeze({ plan: 0, qa: 1, land: 2, 'needs-you': 3, park: 4, landed: 5, 'epic-sync': 6, document: 7, investigation: 8, redteam: 9, broken: 10 });
const KIND_OF_WAIT = Object.freeze({ 'gate-plan': 'plan', 'gate-qa': 'qa', parked: 'park' });

// 56-2 (K8): a skip by its code's fixed words, never its `why` (another laptop's branch, a SHA).
export const SKIP_WORDS = Object.freeze({
  'epic-busy': 'its epic is being built on another machine',
  'epic-blocked': 'its epic waits for a sync to be accepted',
  'ticket-busy': 'in progress on another machine',
  'landed-elsewhere': 'already built on another machine',
  'merge-method': 'the host doesn\'t allow merge commits',
});

// 56-3: the command a stop needs, as the Next line says it (one command).
const STOP_COMMAND = Object.freeze({
  'redteam-stale': 'mirai redteam run --kept',
  breaker: 'mirai resume',
  'usage-reserve': 'mirai resume',
  'usage-week-max': 'mirai resume',
  'usage-night-max': 'mirai resume',
  'usage-unknown': 'mirai resume',
  'usage-stale': 'mirai resume',
  interrupted: 'mirai resume',
  limit: 'mirai resume',
  'docker-down': 'start Docker, then mirai resume',
});
// The stop's whole step in the rest section ("…, then mirai resume").
const STOP_STEP = Object.freeze({ 'redteam-stale': 'mirai redteam run --kept in your terminal, then mirai resume', 'docker-down': 'start Docker, then mirai resume', power: 'plug in, then mirai resume' });

const TITLE_MAX = 120;
const KEY = (k) => (typeof k === 'string' && TICKET_ID.test(k) ? k : null);
const ctl = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, ' ');
export const titleOf = (t) => {
  const s = ctl(t).replace(/\s+/g, ' ').trim();
  return s.length > TITLE_MAX ? `${s.slice(0, TITLE_MAX - 1)}…` : s;
};
// A relative project path, or null (an absolute path, `..`, or anything odd is dropped).
export const relPath = (p) => (typeof p === 'string' && p && !p.startsWith('/') && !p.startsWith('~') && !/^[A-Za-z]:/.test(p) && !p.split(/[\\/]/).includes('..') && /^[A-Za-z0-9._@+/ -]{1,300}$/.test(p) ? p : null);
const count = (n) => (Number.isFinite(n) && n > 0 ? n : 0);
const int = (n) => (Number.isFinite(n) ? Math.round(n) : 0);
const round1 = (n) => Math.round(n * 10) / 10;

// 56-30: an MR link: https on the origin's host only; its diff (GitHub /files, GitLab /diffs).
export function mrLinks(url, { originHost = null, host = null } = {}) {
  if (typeof url !== 'string' || !/^https:\/\/[^\s"'<>\\]{1,500}$/.test(url)) return { shown: null, links: {} };
  let u;
  try {
    u = new URL(url);
  } catch {
    return { shown: null, links: {} };
  }
  const same = Boolean(originHost) && u.host.toLowerCase() === originHost;
  if (!same) return { shown: url, links: {} };
  const base = url.replace(/\/+$/, '');
  return { shown: url, links: { mr: url, diff: `${base}/${host === 'gitlab' ? 'diffs' : 'files'}` } };
}

const fileLink = (path) => {
  try {
    return pathToFileURL(path).href;
  } catch {
    return null;
  }
};

// The merge setting's words (55-47), when a land stopped on it; null when unknown.
function mergeSetting({ store, env, config, hostOf }) {
  try {
    const h = epicHost({ store, env, config, ...(hostOf ? { hostOf } : {}) });
    return h ? mergeMethodProblem(h)?.setting ?? null : null;
  } catch {
    return null;
  }
}

// A one-ticket run's stop reason from its run_finished line (K10: it logs `stop_code`, no
// `stop_reason`).
export function reasonOfFinished(fin) {
  if (!fin) return null;
  if (typeof fin.stop_reason === 'string') return fin.stop_reason;
  // Unit 58h (58h-4): a refused stop keeps its why.
  if (typeof fin.stop_why === 'string') return 'refused';
  const code = String(fin.stop_code ?? '');
  if (/^usage-/.test(code)) return code.replace(/_/g, '-');
  if (/^redteam-/.test(code)) return 'redteam-stale';
  if (code === 'max-hours') return 'max-hours';
  if (fin.fault_code) return 'fault';
  // Unit 56b (B2): an unexpected throw.
  if (code === 'unexpected-error') return 'error';
  if (!code) return 'nothing-ready';
  return null;
}

// Everything the model needs, from the store (and the host for the team section).
// `extra`: what only the run's end knows: { notes, waits } (driveQueue's); `hostOf`: a stand-in host.
export async function gatherFacts({ cwd, env, runId = null, hostOf = null, now = () => new Date(), extra = {}, redTeam = undefined, team = teamSection, week = weekNumbers, partial = true }) {
  const store = openStore({ cwd, env });
  const data = await runReportData({ cwd, env, runId, partial, ...(redTeam ? { redTeam } : {}) });
  const id = data.run.id;
  const lines = readRunLog(store, id).lines;
  const startSeq = lines[0]?.seq ?? 0;
  const endSeq = lines.at(-1)?.seq ?? startSeq;
  const fin = lines.filter((l) => l.event === 'run_finished').at(-1) ?? null;
  const qs = lines.find((l) => l.event === 'queue_started') ?? null;
  const going = data.run.state === 'running';
  let trust = null;
  let config = {};
  try {
    trust = snapshot({ cwd, env });
    config = trustedConfig(trust);
  } catch {
    trust = null;
  }
  const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
  const events = readJournal(store, { keys }).events;
  const origin = remotes(store.checkout, store.gitEnv).get('origin') ?? null;
  const words = wordsFor({ config, remoteUrl: origin });
  const originHost = origin ? remoteHost(origin) : null;
  const touched = new Set(data.tickets.map((t) => t.ticket));

  // The scope: every ticket MIRAI knows, with its epic, state and the stop its next run would meet.
  let scope = [];
  try {
    scope = queueScope({ store, world: readQueueWorld({ store, cwd, env }) });
  } catch {
    scope = [];
  }
  const epicOf = new Map(scope.map((t) => [t.ticket, t.epic]));
  const statusOf = (t) => {
    try {
      return readTicketStatus(store, t)?.status ?? null;
    } catch {
      return null;
    }
  };

  // Waits: this run's (driveQueue's, at its end), a land stopped on a condition (the run log's `land`),
  // and the stop each other ticket's next run would meet (56-2, K9).
  const waits = new Map();
  const landedNow = new Set(events.filter((e) => e.type === 'landed').map((e) => e.ticket));
  for (const w of extra.waits ?? []) {
    if (!KEY(w.ticket) || !WAITING.includes(w.kind)) continue;
    waits.set(w.ticket, { ticket: w.ticket, kind: w.kind, reasons: Array.isArray(w.reasons) ? w.reasons.filter((r) => typeof r === 'string') : [], condition: typeof w.condition === 'string' ? w.condition : null, step: typeof w.step === 'string' ? w.step : null, parkReason: typeof w.parkReason === 'string' ? w.parkReason : null, thisRun: true });
  }
  for (const l of lines.filter((x) => x.event === 'land' && ['refused', 'waiting'].includes(x.outcome) && x.condition)) {
    const later = lines.some((x) => x.event === 'land' && x.ticket === l.ticket && x.outcome === 'landed' && x.seq > l.seq);
    if (!later && KEY(l.ticket)) waits.set(l.ticket, { ticket: l.ticket, kind: 'needs-you', reasons: [], condition: l.condition, step: 'land', parkReason: null, thisRun: true });
  }
  for (const t of scope) {
    if (waits.has(t.ticket) || !t.stop || !WAITING.includes(t.stop.kind) || ['draft', 'done', 'dropped'].includes(t.state)) continue;
    // A landed ticket waits on its epic, not here.
    if (t.state === 'integrated' && landedNow.has(t.ticket)) continue;
    waits.set(t.ticket, { ticket: t.ticket, kind: t.stop.kind, reasons: [], condition: null, step: t.stop.step ?? null, parkReason: null, thisRun: touched.has(t.ticket) });
  }
  for (const w of waits.values()) {
    w.epic = epicOf.get(w.ticket) ?? null;
    const st = statusOf(w.ticket);
    w.age = st?.seq ?? 0;
    if (w.kind === 'parked') w.parkReason = w.parkReason ?? (typeof st?.park_reason === 'string' ? st.park_reason : null);
    // Unit 58i (58i-19 (6)): an `after-missing` park's ticket it waits for, and whether that one can land.
    if (w.kind === 'parked' && w.parkReason === 'after-missing') {
      const r = readNeeds(store, w.ticket);
      if (r) {
        w.needs = r.needs;
        const depState = scope.find((x) => x.ticket === r.needs)?.state ?? null;
        w.needsHeld = r.cycle ? 'cycle' : Object.hasOwn(HELD, depState ?? '') ? HELD[depState] : null;
      }
    }
    if (w.kind === 'gate-plan') {
      // F147's re-read: the always-wait codes from the gate, when the run didn't hand them over.
      if (!w.reasons.length) {
        try {
          w.reasons = (planForApproval(store, w.ticket, { cwd, env }, { quiet: true }).gate?.waits ?? []).map((x) => x.code).filter((c) => typeof c === 'string');
        } catch {
          w.reasons = [];
        }
      }
      if (existsSync(planPath(store, w.ticket))) w.plan = fileLink(planPath(store, w.ticket));
    }
  }

  // The inbox (46, 53): what isn't a ticket's wait (documents, investigations, the red team, …).
  let inbox = { needs: [] };
  try {
    inbox = await collectInbox({ cwd, env, ...(redTeam ? { redTeam } : {}), hostOf });
  } catch {
    inbox = { needs: [] };
  }

  // Epics (53): each with its rows, its MR and whether every ticket is landed.
  const epics = [];
  for (const [epic, reg] of registeredEpics(store)) {
    if (reg.flow !== 'epic' || !trust) continue;
    let rows = [];
    try {
      rows = epicRows({ store, trust, config, keys, epic, events });
    } catch {
      rows = [];
    }
    if (!rows.length) continue;
    const merged = rows.every((r) => r.state === 'done' || r.state === 'dropped') && rows.some((r) => r.state === 'done');
    const mr = epicMrFacts(events, epic);
    const verify = [...events].reverse().find((e) => e.type === 'ci_checked' && e.item === epic) ?? null;
    epics.push({
      epic, title: epicTitle({ store, trust, config, epic }) ?? null, total: rows.length, landed: rows.filter((r) => r.state === 'integrated' || r.state === 'done').length,
      complete: allLanded(rows), merged, blocked: Boolean(epicBlocked(events, epic)), mr: mr?.url ?? null, verify: verify?.host ?? null,
      notReviewed: rows.filter((r) => r.state === 'integrated' && !r.reviewed).map((r) => r.key), planAuto: rows.filter((r) => r.planAuto).map((r) => r.key),
      unread: rows.filter((r) => r.unread?.length).map((r) => ({ ticket: r.key, files: r.unread })),
    });
  }

  // Lone MRs open and built (`built`): Ready to merge.
  const mrs = [];
  for (const n of inbox.needs.filter((x) => x.kind === 'mr')) {
    const t = data.tickets.find((x) => x.ticket === n.item);
    const opened = [...events].reverse().find((e) => e.type === 'mr_opened' && e.ticket === n.item);
    const verify = [...events].reverse().find((e) => e.type === 'ci_checked' && e.item === n.item) ?? null;
    let unread = [];
    try {
      const rec = reviewsOf(store, n.item).at(-1)?.record ?? null;
      unread = Array.isArray(rec?.unread) ? rec.unread.filter((x) => typeof x === 'string') : [];
    } catch {
      unread = [];
    }
    mrs.push({ ticket: n.item, title: t?.title ?? scope.find((x) => x.ticket === n.item)?.title ?? null, mr: opened?.url ?? null, verify: verify?.host ?? null, planAuto: Boolean(autoApprovalOf(events, n.item)), unread });
  }

  // This run's tickets and what became of them.
  const skips = new Map(lines.filter((l) => l.event === 'queue_skip').map((l) => [l.ticket, l.code]));
  const untouched = Array.isArray(fin?.untouched) ? fin.untouched : [];
  const runLaunches = lines.filter((l) => l.event === 'agent_run');
  const tickets = [];
  for (const t of data.tickets) {
    const landedEv = events.find((e) => e.type === 'landed' && e.ticket === t.ticket && e.seq >= startSeq && e.seq <= endSeq);
    const opened = events.find((e) => e.type === 'mr_opened' && e.ticket === t.ticket && e.seq >= startSeq && e.seq <= endSeq);
    const steps = new Map();
    for (const l of runLaunches.filter((x) => x.item === t.ticket)) {
      const k = String(l.step ?? 'launch');
      const s = steps.get(k) ?? { step: k, turns: 0, tokens: 0, minutes: 0, launches: 0 };
      s.turns += count(l.turns);
      s.tokens += count(l.tokens_in) + count(l.tokens_out) + count(l.tokens_cached);
      s.minutes += count(l.minutes);
      s.launches += 1;
      steps.set(k, s);
    }
    tickets.push({
      ticket: t.ticket, title: t.title, state: t.state, epic: epicOf.get(t.ticket) ?? null, skip: skips.get(t.ticket) ?? null, landed: Boolean(landedEv), mr: opened?.url ?? null, mrState: t.mr?.state ?? null,
      wait: waits.get(t.ticket)?.thisRun ? waits.get(t.ticket).kind : null, parkReason: t.parks?.at(-1)?.reason ?? null, needs: waits.get(t.ticket)?.needs ?? null, steps: [...steps.values()].map((s) => ({ ...s, minutes: round1(s.minutes) })),
    });
  }
  for (const [ticket, code] of skips) if (!tickets.some((t) => t.ticket === ticket)) tickets.push({ ticket, title: scope.find((x) => x.ticket === ticket)?.title ?? null, state: null, epic: epicOf.get(ticket) ?? null, skip: code, landed: false, mr: null, steps: [] });
  for (const ticket of untouched) if (!tickets.some((t) => t.ticket === ticket)) tickets.push({ ticket, title: null, state: null, epic: epicOf.get(ticket) ?? null, skip: null, notStarted: true, landed: false, mr: null, steps: [] });

  // The judgement model (D-58, C10): the model each judgement launch ran, against the tier it ran on.
  const judgement = runLaunches.filter((l) => ['review-high-risk', 'prd', 'design', 'tech-note', 'technical-note'].includes(l.step)).map((l) => ({ ticket: KEY(l.item), step: l.step, tier: l.tier ?? null, model: l.model_used ?? l.model ?? null, flag: l.tier && (l.model_used ?? l.model) ? (familyNote(l.tier, l.model_used ?? l.model) ? 'outside-family' : null) : null, ...(l.escalated_from ? { escalated_from: l.escalated_from } : {}) }));

  // 56-22: template gaps by template and section (counts; the message is reached through mirai log).
  const gaps = new Map();
  for (const g of data.template_gaps ?? []) {
    const k = `${g.template}\u0000${g.section}`;
    gaps.set(k, (gaps.get(k) ?? 0) + 1);
  }
  // C8: the merge gate as of this run's preflight (55's doctor_night line).
  const night = events.filter((e) => e.type === 'doctor_night' && e.seq <= endSeq).at(-1) ?? null;

  // The week's numbers (56-10..56-14) and the team (56-31..56-34); a failure is named, never the report's.
  let weekFacts = null;
  let weekError = null;
  try {
    weekFacts = await week({ store, cwd, env, events, config, host: null, words, now: now() });
  } catch (err) {
    weekError = String(err?.message ?? err).slice(0, 200);
  }
  let teamFacts = null;
  try {
    teamFacts = team ? await team({ store, cwd, env, config, hostOf, window: weekFacts?.window ?? null }) : null;
  } catch (err) {
    teamFacts = { state: 'unreadable', why: String(err?.message ?? err).slice(0, 200) };
  }
  const readyTickets = scope.filter((t) => t.state === 'ready-for-dev').length;
  const setting = [...waits.values()].some((w) => w.condition === 'merge-method') ? mergeSetting({ store, env, config, hostOf }) : null;
  return {
    run: {
      id, state: data.run.state, partial: going, preset: qs?.preset ?? data.run.preset ?? 'supervised', queue: Boolean(qs), reason: going ? null : reasonOfFinished(fin), fault_code: fin?.fault_code ?? null,
      // Unit 58h (58h-4; F242): a refused stop's why, the refusing rule's code and its way forward.
      stop_why: typeof fin?.stop_why === 'string' ? fin.stop_why : null, stop_code: typeof fin?.stop_code === 'string' ? fin.stop_code : null, stop_next: typeof fin?.stop_next === 'string' ? fin.stop_next : null,
      // Unit 58i (58i-1): the stop record's scope and the rule that fired.
      stop_scope: typeof fin?.stop_scope === 'string' ? fin.stop_scope : null, stop_rule: typeof fin?.stop_rule === 'string' ? fin.stop_rule : null,
      // Unit 56b: the ticket the run stopped on (its last run_state line to stopped), for the error stop's command.
      stop_ticket: KEY(lines.filter((l) => l.event === 'run_state' && l.to === 'stopped').at(-1)?.item) ?? null,
      auto_approved: count(fin?.auto_approved), limit_share: typeof fin?.limit_share === 'number' ? fin.limit_share : null, ended_at: lines.at(-1)?.ts ?? null,
    },
    host: words.host ?? null, short: words.short, long: words.long, originHost, reviewer: personaOf('mirai-reviewer') ?? 'mirai-reviewer',
    waits: [...waits.values()], inbox: inbox.needs.filter((n) => !['mr', 'plan', 'park'].includes(n.kind)).map((n) => ({ kind: n.kind, item: n.item, argv: n.argv, state: n.kind === 'redteam' ? /^[a-z-]+/.exec(String(n.text))?.[0] ?? 'unknown' : null })),
    epics, mrs, tickets, usage: data.usage, judgement, gaps: [...gaps].map(([k, n]) => ({ template: k.split('\u0000')[0], section: k.split('\u0000')[1], count: n })),
    red_team: { state: data.red_team?.state ?? 'unknown', ...(data.red_team?.claude_code ? { claude_code: data.red_team.claude_code } : {}) },
    merge_gate: night?.merge_gate ?? null, notes: (extra.notes ?? []).map(String), setting, week: weekFacts, week_error: weekError, team: teamFacts, ready_tickets: readyTickets,
    root: store.checkout, home: env?.HOME ?? homedir(),
  };
}

// A note or setting as the views may show it: MIRAI's own words, the repo root and home replaced,
// secrets masked, any absolute path left dropped (56-29).
const safeLine = (s, where) => ctl(redact(String(s), where)).replace(/(^|[\s(:'"])\/[^\s)'"]+/g, '$1<path>').replace(/\s+/g, ' ').trim().slice(0, 300);

// "14:02, 11 Dec" (56-43: the developer's local time, in words; the model keeps ISO).
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function timeWords(iso) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '?';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

// Unit 58h (58h-4, 58h-6): a refused stop's way forward: { line, command }. Its own next (the refusing
// rule's hint), else a look at the ticket it stopped on. `command`: the first mirai command in it.
function refusedNext(run, where) {
  const line = run.stop_next ? safeLine(run.stop_next, where) : run.stop_ticket ? `mirai show ${run.stop_ticket}` : 'mirai status';
  const command = /\bmirai [a-z][a-z-]*(?: (?!(?:then|and|or)\b)[A-Za-z0-9._@/+-]+)*/.exec(line)?.[0] ?? null;
  return { line, command };
}

// The model, from facts. Pure: the same facts and `now` give the same model.
export function buildModel(f, { now = new Date() } = {}) {
  const where = { root: f.root, home: f.home };
  const linkOf = (url) => mrLinks(url, { originHost: f.originHost, host: f.host });
  const short = f.short ?? hostWords(null).short;
  const reviewer = typeof f.reviewer === 'string' && /^[A-Za-z][A-Za-z -]{0,40}$/.test(f.reviewer) ? f.reviewer : 'the reviewer';

  // Needs you (56-2).
  const needs = [];
  for (const w of f.waits) {
    const key = KEY(w.ticket);
    if (!key) continue;
    // Unit 58i (58i-19 (6), (7)): a ticket that waits for another ticket of its epic to land doesn't
    // wait for you; said under its ticket below. Only one whose ticket can't land by itself is yours.
    if (w.parkReason === 'after-missing' && KEY(w.needs)) {
      if (w.needsHeld) needs.push({ id: `needs:park:${key}`, kind: 'park', key, ...(w.epic && KEY(w.epic) ? { epic: w.epic } : {}), words: `${key} waits for ${KEY(w.needs)}, ${w.needsHeld === 'cycle' ? 'which waits for it (a cycle)' : `which is ${w.needsHeld}`}: it won't land by itself`, earlier: !w.thisRun, command: `mirai show ${KEY(w.needs)}`, links: {}, age: int(w.age) });
      continue;
    }
    const kind = KIND_OF_WAIT[w.kind] ?? (w.condition || w.step === 'land' ? 'land' : 'needs-you');
    const command = w.kind === 'gate-plan' ? `mirai approve ${key} --plan` : w.kind === 'gate-qa' ? `mirai approve ${key} --qa` : w.condition === 'merge-method' ? `mirai run ${key}` : `mirai show ${key}`;
    needs.push({ id: `needs:${kind}:${key}`, kind, key, ...(w.epic && KEY(w.epic) ? { epic: w.epic } : {}), words: `${key} ${waitWords(w)}`, ...(w.condition ? { condition: w.condition } : {}), ...(w.reasons?.length ? { reasons: w.reasons } : {}), earlier: !w.thisRun, command, links: w.plan ? { plan: w.plan } : {}, age: int(w.age) });
  }
  // Q-1 (check 2) A: landed tickets you haven't reviewed fold into their epic's item: one Ready item
  // when the epic is complete, else one Needs you line per epic.
  for (const e of f.epics) {
    if (e.merged) continue;
    if (e.blocked) needs.push({ id: `needs:epic-sync:${e.epic}`, kind: 'epic-sync', key: e.epic, words: `${e.epic}: a sync conflict waits for your accept`, earlier: false, command: `mirai epic sync ${e.epic} --accept`, links: {}, age: 0 });
    if (!e.complete && e.notReviewed.length) needs.push({ id: `needs:landed:${e.epic}`, kind: 'landed', key: e.epic, words: `${e.epic}: ${e.notReviewed.length} landed ticket${e.notReviewed.length === 1 ? '' : 's'} you haven't reviewed`, earlier: false, command: `mirai review-mr ${e.notReviewed[0]}`, links: {}, age: 0 });
  }
  const stopKeyNow = stopKey(f.run.reason, f.run.fault_code);
  for (const n of f.inbox) {
    const key = n.kind === 'document' ? relPath(n.item) : n.kind === 'redteam' ? 'red team' : KEY(n.item);
    if (!key) continue;
    // A landed ticket outside an epic MIRAI knows keeps the inbox's own line.
    if (n.kind === 'landed' && f.epics.some((e) => e.notReviewed.includes(n.item))) continue;
    // A stale red team that stopped this run is said by the stop (its command is Next's).
    if (n.kind === 'redteam' && stopKeyNow === 'redteam-stale') continue;
    const words = {
      landed: `${key}: MIRAI landed it; you haven't reviewed it yet`,
      document: `a document waits for you: ${key}`,
      investigation: `${key}: its finding waits for your choice`,
      redteam: `the red team is ${/^[a-z-]{1,20}$/.test(String(n.state)) ? n.state : 'not green'}: agents can't start until it's green`,
      broken: `${key}: its status can't be read`,
    }[n.kind];
    if (!words) continue;
    const argv = (Array.isArray(n.argv) ? n.argv : []).map(String).filter((a) => /^[A-Za-z0-9._@/+-]{1,200}$/.test(a));
    needs.push({ id: `needs:${n.kind}:${key}`, kind: n.kind, key, words, earlier: false, command: `mirai ${argv.join(' ')}`, links: {}, age: 0 });
  }
  needs.sort((a, b) => (NEEDS_RANK[a.kind] ?? 99) - (NEEDS_RANK[b.kind] ?? 99) || a.age - b.age || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  for (const n of needs) delete n.age;

  // Ready to merge (56-2): complete epics, then lone MRs, each with its mirai-verify state, the
  // plans approved automatically (55-21) and the files Rex didn't read (55-31).
  const ready = [];
  for (const e of f.epics.filter((x) => x.complete && !x.merged)) {
    const l = linkOf(e.mr);
    const unreadFiles = e.unread.flatMap((u) => u.files).map(relPath).filter(Boolean);
    ready.push({
      id: `ready:epic:${e.epic}`, kind: 'epic', key: e.epic, ...(e.title ? { title: titleOf(e.title) } : {}), words: `${e.epic}: ${e.landed} of ${e.total} landed${e.notReviewed.length ? ` · ${e.notReviewed.length} not reviewed by you` : ''}`,
      verify: e.verify ?? null, plan_auto: e.planAuto.filter(KEY), unread: { count: unreadFiles.length, files: unreadFiles.slice(0, 5), by: reviewer }, mr_shown: l.shown, links: l.links, command: `mirai review-mr ${e.epic}`,
    });
  }
  for (const m of f.mrs) {
    const key = KEY(m.ticket);
    if (!key) continue;
    const l = linkOf(m.mr);
    const unreadFiles = (m.unread ?? []).map(relPath).filter(Boolean);
    ready.push({ id: `ready:mr:${key}`, kind: 'mr', key, ...(m.title ? { title: titleOf(m.title) } : {}), words: `${key}: its ${short} is built`, verify: m.verify ?? null, plan_auto: m.planAuto ? [key] : [], unread: { count: unreadFiles.length, files: unreadFiles.slice(0, 5), by: reviewer }, mr_shown: l.shown, links: l.links, command: `mirai review-mr ${key}` });
  }

  // The rest (56-2, 56-22, 56-24).
  const rest = [];
  for (const t of f.tickets) {
    const key = KEY(t.ticket);
    if (!key) continue;
    let words;
    if (t.notStarted) words = `${key}: not started`;
    else if (t.skip) words = `${key}: skipped: ${SKIP_WORDS[t.skip] ?? 'skipped'}`;
    else if (t.landed) words = `${key}: landed into ${t.epic && KEY(t.epic) ? `${t.epic}'s branch` : 'its epic branch'}`;
    else if (t.mr) words = `${key}: ${short} ${t.mrState === 'merged' ? 'merged' : t.mrState === 'closed' ? 'closed' : 'open'}`;
    else if (t.state === 'blocked' && t.parkReason === 'after-missing' && KEY(t.needs)) words = `${key}: waits for ${KEY(t.needs)} to land (not in its after:), then builds again by itself`;
    else if (t.wait) words = `${key}: waits for you (above)`;
    else if (t.state === 'blocked') words = `${key}: parked${t.parkReason && /^[a-z][a-z-]{0,30}$/.test(t.parkReason) ? ` (${t.parkReason})` : ''}`;
    else words = `${key}: ${/^[a-z-]{1,30}$/.test(String(t.state)) ? t.state : 'ran'}`;
    const l = t.mr ? linkOf(t.mr) : { shown: null, links: {} };
    rest.push({ id: `rest:${key}`, kind: 'ticket', key, ...(t.title ? { title: titleOf(t.title) } : {}), words, mr_shown: l.shown, links: l.links, steps: (t.steps ?? []).map((s) => ({ step: /^[a-z][a-z0-9-]{0,40}$/.test(s.step) ? s.step : 'launch', turns: int(s.turns), tokens: int(s.tokens), minutes: s.minutes })) });
  }
  const costliest = rest.flatMap((r) => r.steps.map((s) => ({ key: r.key, ...s }))).sort((a, b) => b.tokens - a.tokens || b.turns - a.turns).slice(0, 3);
  const reason = f.run.reason;
  const sk = stopKey(reason, f.run.fault_code);
  const stopped = !f.run.partial && reason && reason !== 'nothing-ready';
  // Unit 56b (B2): an unexpected error's step names the ticket it stopped on.
  const errorStep = sk === 'error' ? stopNext('error', f.run.stop_ticket ?? null) : null;
  // Unit 58h (58h-4; F242): a refused stop says why, the rule that refused it, and its own way forward.
  const refusedStep = stopped && sk === 'refused' ? refusedNext(f.run, where) : null;
  const stop = {
    reason: reason ?? null, ...(f.run.fault_code ? { fault_code: f.run.fault_code } : {}), words: f.run.partial ? 'the run is still going' : stopWords(reason, f.run.fault_code),
    // Unit 58j (F313): so does an end by you, one that waited, and one with nothing ready.
    ...(!f.run.partial && ['refused', 'interrupted', 'waiting', 'nothing-ready'].includes(sk) && f.run.stop_why ? { why: safeLine(f.run.stop_why, where) } : {}), ...(stopped && sk === 'refused' && f.run.stop_code && /^[a-z][a-z0-9_-]{0,63}$/.test(f.run.stop_code) ? { code: f.run.stop_code } : {}),
    ...(stopped && (refusedStep?.line ?? errorStep ?? STOP_STEP[sk] ?? STOP_COMMAND[sk]) ? { step: refusedStep?.line ?? errorStep ?? STOP_STEP[sk] ?? STOP_COMMAND[sk] } : {}),
    // Unit 58i (58i-1): the stop record, as the run logged it (scope, rule; resumes by its step).
    ...(stopped && f.run.stop_scope ? { scope: f.run.stop_scope } : {}), ...(stopped && f.run.stop_rule ? { rule: safeLine(f.run.stop_rule, where) } : {}),
  };
  if (stopped && !stop.step && f.run.stop_next) stop.step = safeLine(f.run.stop_next, where);
  const usage = (f.usage ?? []).filter((u) => KEY(u.ticket)).map((u) => ({ key: u.ticket, turns: int(u.turns), tokens: int(u.tokens), minutes: u.minutes ?? 0, ...(typeof u.limit_share === 'number' ? { limit_share: u.limit_share } : { limit_share: null }) }));

  // Counts of this run (56-47: the notification's line takes these).
  const counts = {
    landed: rest.filter((r) => r.words.includes(': landed into')).length,
    mrs: f.tickets.filter((t) => !t.landed && t.mr && t.mrState !== 'merged' && t.mrState !== 'closed').length,
    waiting: needs.filter((n) => !n.earlier && !['park'].includes(n.kind) && ['plan', 'qa', 'land', 'needs-you'].includes(n.kind)).length,
    parked: needs.filter((n) => !n.earlier && n.kind === 'park').length,
    skipped: f.tickets.filter((t) => t.skip).length,
  };

  // The header (56-4): the week's numbers (at most two lines), then this run's outcome.
  const header = [];
  if (f.week) header.push(...weekLines(f.week, hostWords(f.host)).slice(0, 2));
  else header.push(`the week's numbers can't be read${f.week_error ? ` (${safeLine(f.week_error, where).slice(0, 120)})` : ''}`);
  const asOf = now.toISOString();
  const outcomeParts = [];
  if (counts.landed) outcomeParts.push(`${counts.landed} landed`);
  if (counts.mrs) outcomeParts.push(`${counts.mrs} ${short}${counts.mrs === 1 ? '' : 's'} open`);
  const waitingAll = counts.waiting + counts.parked;
  if (waitingAll) outcomeParts.push(`${waitingAll} wait${waitingAll === 1 ? 's' : ''} for you`);
  if (counts.skipped) outcomeParts.push(`${counts.skipped} skipped`);
  // Unit 58h (58h-4): a refused stop's why is in the header, so the first screen says it.
  const head = f.run.partial ? 'still going' : `${stop.words.replace(/^run /, '')}${stop.why ? `: ${stop.why}` : ''}${stop.scope && stop.scope !== 'ticket' ? ` (${stop.scope === 'run' ? 'run-wide' : stop.scope})` : ''}`;
  header.push(`run ${f.run.id}: ${head}${ready.length ? '' : ', nothing ready to merge'}${outcomeParts.length ? `; ${outcomeParts.join(', ')}` : ''} (as of ${timeWords(asOf)})`);

  // Next (56-3, K11): the first Needs you item's command; the stop's; the first Ready item's; a
  // plan of the ready tickets; else nothing waits.
  // Unit 58h (58h-6; F242): a refused stop's own way forward comes before what waited already (the
  // inbox's documents, earlier waits); a gate this run reached still comes first.
  let next;
  const thisRunWait = needs.length && !needs[0].earlier && ['plan', 'qa', 'land', 'park', 'needs-you'].includes(needs[0].kind);
  if (refusedStep && !thisRunWait) next = { command: refusedStep.command, line: refusedStep.line };
  else if (needs.length) next = { command: needs[0].command, line: needs[0].command };
  else if (stopped && errorStep) next = { command: f.run.stop_ticket ? `mirai show ${f.run.stop_ticket}` : 'mirai resume', line: errorStep };
  else if (stopped && STOP_COMMAND[sk]) next = { command: STOP_COMMAND[sk], line: STOP_COMMAND[sk] };
  else if (ready.length) next = { command: ready[0].command, line: ready[0].command };
  else if (f.ready_tickets > 0) next = { command: 'mirai run --plan --all', line: 'mirai run --plan --all' };
  else next = { command: null, line: 'nothing waits for you' };

  return {
    schema: REPORT_SCHEMA,
    as_of: asOf,
    partial: Boolean(f.run.partial),
    run: { id: f.run.id, queue: Boolean(f.run.queue), preset: f.run.preset === 'autonomous' ? 'autonomous' : 'supervised', auto_approved: int(f.run.auto_approved), ended_at: f.run.ended_at ?? null, limit_share: f.run.limit_share },
    host: f.host === 'github' || f.host === 'gitlab' ? f.host : null,
    // R4: the number's sign, as the host writes it (PR #4, MR !4).
    words: { short, long: f.long ?? hostWords(null).long, sign: short === hostWords('github').short ? hostWords('github').ref('') : hostWords(null).ref('') },
    // The week's window ends at as_of (56-44: the model differs by as_of only, at any hour).
    header: { lines: header, week: f.week ? { ...f.week, window: f.week.window ? { ...f.week.window, to: undefined } : f.week.window } : null },
    counts,
    needs_you: needs,
    ready,
    rest: {
      tickets: rest, stop, costliest, usage, judgement: [...new Map(f.judgement.filter((j) => j.ticket || j.ticket === null).map((j) => [JSON.stringify(j), j])).values()], template_gaps: f.gaps.map((g) => ({ template: ctl(g.template).slice(0, 80), section: ctl(g.section).slice(0, 120), count: g.count })),
      red_team: f.red_team, merge_gate: typeof f.merge_gate === 'string' && /^[a-z-]{1,30}$/.test(f.merge_gate) ? f.merge_gate : null, notes: [...new Set(f.notes.map((n) => safeLine(n, where)).filter(Boolean))],
      setting: f.setting ? safeLine(f.setting, where) : null,
    },
    team: f.team ?? null,
    next,
    marks: null,
  };
}

// 56-1: the report model for a run (the newest when `runId` is null).
export async function reportModel(opts) {
  const facts = await gatherFacts(opts);
  return buildModel(facts, { now: (opts.now ?? (() => new Date()))() });
}

export { safeLine };
