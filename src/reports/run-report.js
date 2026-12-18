import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { readBaseline } from '../baseline/store.js';
import { redTeamStatus } from '../redteam/run.js';
import { showData } from '../run/show.js';
import { branchKeys } from '../sign/keys.js';
import { atomicWrite, checkPrivateDir, ensurePrivateDir, readPrivateFile } from '../store/files.js';
import { openStore } from '../store/home.js';
import { allTicketFacts, readJournal } from '../store/journal.js';
import { readRunLog, runIds } from '../store/run-log.js';
import { buildRecordPath } from '../agent/build.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';
import { classifyTicket } from './m1.js';
import { renderRunReport } from './render.js';
import { personaOf } from '../agent/names.js';
import { wordsFor } from '../ship/words.js';
import { remotes } from '../store/git.js';
import { runInvestigations } from '../investigate/summary.js';
import { reviewTimeOf } from '../review/review-time.js';
import { testsReplaced } from '../agent/replace-tests.js';

// The run report (unit 29a, Jet's decision 4; PM2-17; the Milestone A exit evidence): one run's
// tickets, each with its whole path so far (an earlier run's steps marked), its rounds of the cap,
// its MR and M1 class and your feedback; the run's usage and limit share; the red team's state.
// Read from the run logs, the journal, the loop counters and the baseline; saved once in
// `<store>/reports/<run-id>.md` and `.json`, and printed by `mirai report`.

export const REPORTS = 'reports';
const RUN_ID = /^r-\d{8}-\d{6}-[0-9a-f]{4}$/;
const baselineShas = (store) => {
  const dir = join(store.dir, 'baseline');
  if (!checkPrivateDir(dir)) return [];
  return readdirSync(dir).map((f) => /^([0-9a-f]{40})\.json$/.exec(f)?.[1]).filter(Boolean);
};
const reportPaths = (store, runId) => ({ md: join(store.dir, REPORTS, `${runId}.md`), json: join(store.dir, REPORTS, `${runId}.json`) });
const sum = (xs, k) => xs.reduce((t, x) => t + (typeof x[k] === 'number' ? x[k] : 0), 0);
const round1 = (n) => Math.round(n * 10) / 10;
const iso = (ts) => (typeof ts === 'string' ? ts : undefined);
const tokensOf = (l) => (l.tokens_in ?? 0) + (l.tokens_out ?? 0) + (l.tokens_cached ?? 0);
const VERDICT_TEXT = { pass: 'pass', fail: 'fail', blocked: 'blocked', 'needs-human': 'needs you', error: 'error' };

// The step's name as you read it: Kai's plan, Kai's build, Rex's review, … (the persona from the
// registry, unit 38b; the renderer names the agent in full the first time).
function launchText(l) {
  const who = personaOf(l.agent) ?? l.agent ?? l.role ?? 'an agent';
  const what = { plan: 'plan', replan: 're-plan', build: 'build', fix: 'fix', review: 'review', 'review-high-risk': 'high-risk review', verify: 'check', qa: 'QA' }[l.step] ?? l.step ?? 'launch';
  return `${who}'s ${what}`;
}

// The report's data for `runId` (the newest run when null).
// Unit 56 (C3): `partial` builds a running run's report (state `running`) instead of refusing it.
export async function runReportData({ cwd, env, runId = null, host = null, redTeam = redTeamStatus, partial = false }) {
  const store = openStore({ cwd, env });
  const ids = runIds(store);
  if (ids.length === 0) throw Object.assign(new MiraiError('no run here yet', EXIT.FAILURE), { code: 'no-run', hint: 'mirai run <ticket>' });
  const id = runId ?? ids.at(-1);
  if (!RUN_ID.test(id) || !ids.includes(id)) throw Object.assign(new MiraiError(`no run ${String(id).slice(0, 40)}`, EXIT.USAGE), { code: 'no-run', hint: 'mirai report, for the last run' });
  const lines = readRunLog(store, id).lines;
  const started = lines.find((l) => l.event === 'run_started');
  const states = lines.filter((l) => l.event === 'run_state').map((l) => l.to);
  const ended = lines.some((l) => l.event === 'run_finished');
  const last = states.at(-1);
  const going = !ended && (last === 'running' || last === undefined);
  if (going && !partial) throw Object.assign(new MiraiError(`run ${id} is still going`, EXIT.BLOCKED), { code: 'run-going', hint: 'mirai status' });
  const state = going ? 'running' : ['finished', 'stopped', 'paused'].includes(last) ? last : 'stopped';
  const startSeq = started?.seq ?? lines[0]?.seq ?? 0;
  const endSeq = lines.at(-1)?.seq ?? startSeq;
  const endTs = lines.at(-1)?.ts ?? null;
  const touched = [...new Set(lines.map((l) => l.item).filter((x) => x && x !== 'run'))];

  let config = {};
  try {
    config = trustedConfig(snapshot({ cwd, env }));
  } catch {
    config = {};
  }
  const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
  const events = readJournal(store, { keys }).events;
  const facts = allTicketFacts(events);
  // The host's word (unit 38b): "pull request" on GitHub.
  const words = wordsFor({ config, remoteUrl: remotes(store.checkout, store.gitEnv).get('origin') ?? null });

  // Every run's launch lines, for each ticket's whole path (earlier runs' marked).
  const launches = [];
  for (const rid of ids) {
    if (rid > id) continue;
    let ls;
    try {
      ls = readRunLog(store, rid).lines;
    } catch {
      continue;
    }
    for (const l of ls) if ((l.event === 'agent_run' || l.event === 'over_reserve') && touched.includes(l.item)) launches.push({ ...l, run: rid });
  }

  const tickets = [];
  const usage = [];
  const done = [];
  const parked = [];
  const followups = [];
  const inbox = [];
  for (const ticket of touched) {
    let page = null;
    try {
      page = showData({ cwd, env, ticket });
    } catch {
      page = null;
    }
    const steps = [];
    for (const l of launches.filter((x) => x.item === ticket)) {
      // Unit 51o (F127): your yes in the session to go past the usage reserve.
      if (l.event === 'over_reserve') {
        steps.push({ seq: l.seq, kind: 'approval', earlier: l.run !== id, ...(iso(l.ts) ? { at: l.ts } : {}), text: overReserveText(l) });
        continue;
      }
      steps.push({
        seq: l.seq, kind: 'launch', earlier: l.run !== id, ...(iso(l.ts) ? { at: l.ts } : {}), text: launchText(l), ...(typeof l.agent === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(l.agent) ? { agent: l.agent } : {}), ...(l.step ? { step: l.step } : {}),
        ...(Number.isInteger(l.round) ? { round: l.round } : {}), ...(l.model ? { model: l.model } : {}), ...(l.model_used ? { model_used: l.model_used } : {}),
        turns: l.turns ?? 0, tokens: tokensOf(l), minutes: round1(l.minutes ?? 0), ...(typeof l.limit_share === 'number' ? { limit_share: l.limit_share } : {}),
        ...(l.verdict ? { verdict: VERDICT_TEXT[l.verdict] ?? l.verdict } : l.outcome && l.outcome !== 'ok' ? { verdict: l.outcome } : {}),
      });
    }
    for (const e of events) {
      if ((e.ticket ?? e.item) !== ticket) continue;
      const at = iso(e.ts) ? { at: e.ts } : {};
      const earlier = e.seq < startSeq;
      const later = e.seq > endSeq ? { later: true } : {};
      if (e.type === 'approval') steps.push({ seq: e.seq, kind: 'approval', earlier, ...later, ...at, text: e.kind === 'merge' ? `${words.short} merged by you from MIRAI${e.by === 'human' ? ', signed' : ''}` : `${e.kind === 'plan' ? 'plan' : 'ticket'} ${e.decision === 'accepted' ? 'approved' : e.decision} by you${e.by === 'human' ? ', signed' : ''}` });
      else if (e.type === 'pushed') steps.push({ seq: e.seq, kind: 'push', earlier, ...later, ...at, text: `${e.proofs === 'pass' ? 'proofs checked, ' : ''}pushed ${e.sha.slice(0, 7)}` });
      else if (e.type === 'mr_opened') steps.push({ seq: e.seq, kind: 'mr', earlier, ...later, ...at, text: `${words.short} ${e.number ? `${words.ref(e.number)} ` : ''}opened` });
      else if (e.type === 'mr_merged') steps.push({ seq: e.seq, kind: 'mr', earlier, ...later, ...at, text: `${words.short} merged into ${e.target === 'epic' ? `feature/${e.epic}` : 'the integration branch'}` });
      else if (e.type === 'mr_closed') steps.push({ seq: e.seq, kind: 'mr', earlier, ...later, ...at, text: `${words.short} closed without merge` });
    }
    steps.sort((a, b) => a.seq - b.seq);
    const f = facts.get(ticket) ?? { mr: 'none' };
    let mr;
    if (f.mr !== 'none') {
      const cls = config.gate?.code_paths && config.git?.integration_branch ? classifyTicket({ root: store.checkout, env: store.gitEnv, ticket, facts: f, codePaths: config.gate.code_paths, integration: config.git.integration_branch, host, words, events }) : null;
      mr = { state: f.mr, ...(f.url ? { url: f.url } : {}), ...(cls ? { m1: cls.class, ...(cls.why ? { m1_why: cls.why.slice(0, 300) } : {}) } : {}) };
    }
    const feedback = events.filter((e) => e.type === 'feedback' && e.ticket === ticket).map((e) => ({ by: e.by === 'human' ? 'you' : e.by === 'script' ? 'your terminal' : 'your session', ...(iso(e.ts) ? { at: e.ts } : {}), text: e.text }));
    const title = page?.title ?? '(no title)';
    // Unit 23's facts from the build record, when the build had them.
    let tdd = null;
    try {
      const b = JSON.parse(String(readPrivateFile(buildRecordPath(store, ticket), { maxBytes: 4 * 1024 * 1024, optional: true }) ?? 'null'));
      const rows = b?.tdd?.rows;
      if (rows) tdd = { red: rows.red ?? 0, after: rows.after ?? 0, characterization: rows.characterization ?? 0, no_test: rows.no_test ?? 0, confirmed: Boolean(b.red?.commit), ...(b.red ? { rounds: Math.min(10, b.red.rounds ?? 0) } : {}) };
    } catch {
      tdd = null;
    }
    // Unit 30c: how often the plan step ran, and every park by reason (the B checkpoint reads them).
    const planLaunches = launches.filter((x) => x.item === ticket && x.step === 'plan').length;
    const parkCounts = new Map();
    for (const e of events) if (e.type === 'status_written' && e.ticket === ticket && e.state === 'blocked' && typeof e.park_reason === 'string') parkCounts.set(e.park_reason, (parkCounts.get(e.park_reason) ?? 0) + 1);
    // Unit 46 (What's logged 6): your park rulings by choice, their dispute causes, and the park
    // interview's decision questions by type and your answer.
    const tally = (list, keyOf) => {
      const m = new Map();
      for (const x of list) m.set(keyOf(x), (m.get(keyOf(x)) ?? 0) + 1);
      return [...m];
    };
    const rulings = events.filter((e) => e.type === 'park_ruling' && e.ticket === ticket);
    const answers = new Map(events.filter((e) => e.type === 'park_answer' && e.ticket === ticket).map((e) => [`${e.park_seq}:${e.question_id}`, e.answer_type]));
    const questions = events.filter((e) => e.type === 'park_question' && e.ticket === ticket).map((e) => ({ decision_type: e.decision_type, answer_type: answers.get(`${e.park_seq}:${e.question_id}`) ?? 'unanswered', repeat: e.repeat_of !== undefined }));
    const parkData = {
      ...(rulings.length ? { rulings: tally(rulings, (e) => e.choice).map(([choice, n]) => ({ choice, count: Math.min(100, n) })) } : {}),
      ...(rulings.some((e) => e.dispute_cause) ? { dispute_causes: tally(rulings.filter((e) => e.dispute_cause), (e) => e.dispute_cause).map(([cause, n]) => ({ cause, count: Math.min(100, n) })) } : {}),
      ...(questions.length ? { questions: tally(questions, (q) => `${q.decision_type}\0${q.answer_type}`).slice(0, 40).map(([k, n]) => ({ decision_type: k.split('\0')[0], answer_type: k.split('\0')[1], count: Math.min(100, n) })), repeated_questions: Math.min(100, questions.filter((q) => q.repeat).length) } : {}),
    };
    // Unit 48: your review time in mirai review-mr, for a ticket with an MR: its sessions until the
    // merge ("so far" while it isn't merged); none timed is incomplete, never 0.
    const rt = f.mr !== 'none' ? reviewTimeOf(events, ticket) : undefined;
    // Unit 56c (56c-5): the tests MIRAI's re-plan replaced.
    const replaced = testsReplaced(events, ticket).slice(-5).map((r) => ({ files: r.files.slice(0, 5), reason: r.reason }));
    const reviewTime = rt === undefined ? null : rt === null ? { state: 'incomplete', sessions: 0 } : { state: rt.merged ? 'final' : 'so-far', seconds: Math.min(1e7, rt.seconds), sessions: Math.min(1000, rt.sessions) };
    tickets.push({
      ticket, title, state: page?.state ?? 'unknown', ...(page?.risk ? { risk: page.risk } : {}), ...(reviewTime ? { review_time: reviewTime } : {}),
      plan_launches: Math.min(1000, planLaunches), parks: [...parkCounts].map(([reason, count]) => ({ reason: reason.slice(0, 64), count: Math.min(100, count) })), ...parkData,
      rounds: { used: page?.rounds.used ?? 0, of: page?.rounds.of ?? 0, replans: page?.rounds.replans ?? 0, replans_of: page?.rounds.replans_of ?? 1 },
      steps: steps.map(({ seq: _seq, ...s }) => s), ...(mr ? { mr } : {}), feedback, ...(tdd ? { tdd } : {}),
      ...(replaced.length ? { tests_replaced: replaced } : {}),
    });
    const mine = launches.filter((x) => x.item === ticket && x.run === id);
    if (mine.length) {
      const shares = mine.filter((x) => typeof x.limit_share === 'number');
      usage.push({ ticket, turns: sum(mine, 'turns'), tokens: mine.reduce((t, l) => t + tokensOf(l), 0), minutes: round1(sum(mine, 'minutes')), ...(shares.length === mine.length ? { limit_share: round1(sum(shares, 'limit_share')) } : {}), ...(mine.every((x) => typeof x.cost_usd === 'number') ? { cost_usd: sum(mine, 'cost_usd') } : {}) });
    }
    // Done: an MR this run opened, whatever became of it since.
    const opened = events.filter((e) => e.type === 'mr_opened' && e.ticket === ticket && e.seq >= startSeq && e.seq <= endSeq && e.url).at(-1);
    if (opened) done.push({ ticket, title, mr: opened.url });
    if (page?.state === 'blocked') parked.push({ ticket, reason: page.park_reason ?? 'parked', note: String(page.note ?? 'no note').slice(0, 500) });
    if (page?.state === 'in-progress' && page.plan && !page.plan.approved) inbox.push({ kind: 'plan', item: ticket, text: `the plan waits for your approval: mirai approve ${ticket} --plan` });
    for (const r of page?.reviews?.slice(-1) ?? []) for (const fu of r.followups) followups.push({ ticket, text: String(fu.claim ?? fu.id).slice(0, 200) });
  }

  // The red team's state for the Claude Code agents run.
  let red = { state: 'unknown' };
  try {
    const s = await redTeam({ cwd, env });
    red = { state: s.state, ...(s.result?.created_at ? { at: s.result.created_at } : {}), ...(s.parts?.claude_code?.version ? { claude_code: s.parts.claude_code.version } : {}) };
  } catch (err) {
    red = { state: 'unknown', note: String(err.message ?? err).replace(/\s+/g, ' ').slice(0, 300) };
  }
  // The known failures the run was judged against: the newest signed baseline recorded before it
  // ended (the integration branch may have moved since).
  const known = [];
  let baseline = null;
  for (const sha of baselineShas(store)) {
    try {
      const b = readBaseline(store, sha, { keys });
      if (b && (!endTs || b.created_at <= endTs) && (!baseline || b.created_at > baseline.created_at)) baseline = b;
    } catch {
      // one that doesn't verify is never used
    }
  }
  for (const [level, v] of Object.entries(baseline?.levels ?? {})) for (const k of v.known_failures ?? []) known.push(`${level}: ${String(k.id).slice(0, 200)} (${k.state})`);
  // Unit 42b: each investigation this run ran (at night too): its answer, or why it failed.
  const investigations = runInvestigations(events, id).slice(0, 200);
  const templateGaps = events.filter((e) => e.type === 'template_gap' && e.seq >= startSeq).map((e) => ({ template: e.template.slice(0, 80), section: e.section.slice(0, 120), message: e.message.slice(0, 300) }));
  return {
    run: { id, date: `${id.slice(2, 6)}-${id.slice(6, 8)}-${id.slice(8, 10)}`, preset: started?.preset ?? 'supervised', state },
    tickets, done, investigations, parked, paused: [], followups: followups.slice(0, 500), usage, inbox, template_gaps: templateGaps.slice(0, 100), known_failures: known.slice(0, 200), branch_warnings: [], clean_due: false, red_team: red, ...(words.host ? { host: words.host } : {}),
  };
}

// Saves the report (Markdown, every value escaped, and the data as JSON). Returns the paths.
export function saveRunReport(store, data) {
  const p = reportPaths(store, data.run.id);
  ensurePrivateDir(join(store.dir, REPORTS));
  atomicWrite(p.md, renderRunReport(data, { format: 'markdown' }));
  atomicWrite(p.json, `${JSON.stringify(data, null, 2)}\n`);
  return p;
}

// The saved report's data, or null.
export function readSavedReport(store, runId) {
  if (!checkPrivateDir(join(store.dir, REPORTS))) return null;
  const text = readPrivateFile(reportPaths(store, runId).json, { optional: true, maxBytes: 8 * 1024 * 1024 });
  if (text === null) return null;
  try {
    return JSON.parse(String(text));
  } catch {
    return null;
  }
}

// Builds and saves a run's report (at a run's end; a failure is a note, never the run's).
export async function writeRunReport({ cwd, env, runId, redTeam }) {
  const store = openStore({ cwd, env });
  const data = await runReportData({ cwd, env, runId, ...(redTeam ? { redTeam } : {}) });
  return saveRunReport(store, data);
}

// Unit 51o (F127): "went past the reserve for BKT-59 (23% left, reserve 40%), your yes in the session at 10:42".
export function overReserveText(l) {
  const d = new Date(l.ts);
  const at = Number.isFinite(d.getTime()) ? ` at ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '';
  return `went past the reserve for ${l.ticket} (${l.left ?? '?'}% left, reserve ${l.reserve ?? '?'}%), your yes in the session${at}`;
}
