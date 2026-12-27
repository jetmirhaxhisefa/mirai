import { existsSync, lstatSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { BASELINE_FOLDER, readBaseline } from '../baseline/store.js';
import { StatusError, StoreError } from '../cli/errors.js';
import { planApproval, planPath, readPlan } from '../agent/plan.js';
import { seeHandMerges } from '../handover/host-merge.js';
import { waitingInvestigations } from '../investigate/summary.js';
import { waitingLine } from '../nora/state.js';
import { redTeamStatus } from '../redteam/run.js';
import { branchKeys } from '../sign/keys.js';
import { wordsFor } from '../ship/words.js';
import { BY_HAND, deriveTicketState } from '../status/derive.js';
import { plain } from '../status/text.js';
import { docsStoreFor } from '../store/connectors/index.js';
import { documentRows } from '../store/connectors/state.js';
import { readApprovedFile } from '../cli/human-move.js';
import { openStore } from '../store/home.js';
import { needsLine } from '../run/needs.js';
import { parkWay } from '../run/session-retry.js';
import { allTicketFacts, readJournal, ticketsInJournal } from '../store/journal.js';
import { checkStatusAgainstJournal, readTicketStatus, ticketsInStore } from '../store/tickets.js';
import { checkFirst, signedWithSet } from '../documents/position.js';
import { mapDrift } from './map-drift.js';
import { latestQa } from '../agent/qa-records.js';
import { e2eRecords } from '../agent/e2e-records.js';
import { blobAt, remotes } from '../store/git.js';

// What waits on you (unit 46, Scope 7; Jet's decision 8 "B"): everything, from the store, the
// journal and the docs folder, with no model. Two lists:
// - `needs`: what needs a decision of yours, each with the command that opens it (`argv`, as
//   `mirai <argv>` runs it): a parked ticket, a plan at the gate, a built MR, a document waiting
//   for your approval or for answers to its open questions, an investigation's finding, a red-team
//   result that isn't green (it blocks every build);
// - `fyi`: what you should know: template gaps the agents logged, the known baseline failures,
//   the agents' and your sessions' notes (shown as theirs, never yours), and (unit 49, Decision 3)
//   a feature map out of date with the code, with the command that drafts it again.
// Every text read from a file or the journal is shown, not acted on (`plain`). Cleanup due comes
// with `mirai clean` (unit 69).
// K-2 (Jet 2026-11-29): before anything, the host is asked about each taken-over ticket's MR: one
// you merged there by hand is recorded (`mr_merged`, `by_hand`) and shows `done`; a host that
// can't be asked is an FYI note, never a failure. `hostOf` (tests): a stand-in host.
const FYI_MAX = 20;
const TICKET_DOC_TYPES = new Set(['story', 'bug', 'task', 'investigation', 'spike', 'technical']);

// Unit 53 (53-26): whether you reviewed the ticket's latest land (a signed ticket_reviewed at its head).
export function landedReviewed(events, ticket) {
  const last = [...events].reverse().find((e) => e.type === 'landed' && e.ticket === ticket);
  return Boolean(last && events.some((e) => e.type === 'ticket_reviewed' && e.ticket === ticket && e.head === last.head));
}

export async function collectInbox({ cwd, env, redTeam = redTeamStatus, hostOf = null }) {
  const store = openStore({ cwd, env });
  const seen = seeHandMerges({ cwd, env, store, hostOf });
  const { events } = readJournal(store);
  const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
  const words = wordsFor({ remoteUrl: remotes(store.checkout, store.gitEnv).get('origin') ?? null });
  const facts = allTicketFacts(events);
  const known = [...new Set([...ticketsInStore(store), ...ticketsInJournal(events)])].sort();
  const rows = [];
  for (const ticket of known) {
    const status = readTicketStatus(store, ticket)?.status ?? null;
    try {
      if (status) checkStatusAgainstJournal(status, events);
      const { state } = deriveTicketState(status, facts.get(ticket) ?? { mr: 'none' }, words);
      rows.push({ ticket, state, park_reason: status?.park_reason ?? null, note: status?.note ?? null });
    } catch (err) {
      if (!(err instanceof StatusError) && !(err instanceof StoreError)) throw err;
      rows.push({ ticket, state: 'unreadable', error: plain(err.message).slice(0, 200) });
    }
  }

  const needs = [];
  for (const r of rows) {
    // Unit 58i (58i-19 (2), (6)): an `after-missing` park says what it waits for, and whether that
    // ticket can land by itself (parked, dropped or set aside: said, never waited on silently).
    if (r.state === 'blocked' && r.park_reason === 'after-missing') {
      const line = needsLine({ store, ticket: r.ticket, stateOf: (k) => rows.find((x) => x.ticket === k)?.state ?? null });
      needs.push({ kind: 'park', item: r.ticket, text: `parked (after-missing): ${plain(line ?? r.note ?? 'no note')}`, argv: line && !/by itself once/.test(line) ? ['unpark', r.ticket] : ['show', r.ticket] });
    } else if (r.state === 'blocked') needs.push({ kind: 'park', item: r.ticket, text: `parked (${plain(r.park_reason ?? '?')}): ${plain(r.note ?? 'no note')}`, argv: ['unpark', r.ticket], details: [...(r.park_reason === 'qa-blocked' ? qaDetails(store, r.ticket) : []), `next: ${plain(parkWay(store, r.ticket)?.text ?? `mirai show ${r.ticket}`)}`] });
    else if (r.state === 'built') needs.push({ kind: 'mr', item: r.ticket, text: `its ${words.short} is built and waits for your review`, argv: ['review-mr', r.ticket] });
    // Unit 53 (53-26): a ticket MIRAI landed in its epic branch that you haven't reviewed yet.
    else if (r.state === 'integrated' && !landedReviewed(events, r.ticket)) needs.push({ kind: 'landed', item: r.ticket, text: `MIRAI landed it in its epic branch; you haven't reviewed it yet`, argv: ['review-mr', r.ticket] });
    else if (r.state === 'in-progress' && readPlan(store, r.ticket) !== null && !planApproval(store, r.ticket, keys).ok) needs.push({ kind: 'plan', item: r.ticket, text: `its plan waits for your approval; read it first: ${planPath(store, r.ticket)}`, argv: ['approve', r.ticket, '--plan'] });
    else if (r.state === 'unreadable') needs.push({ kind: 'broken', item: r.ticket, text: `its status can't be read: ${r.error}`, argv: ['doctor'] });
  }
  for (const w of waitingInvestigations(rows, events)) needs.push({ kind: 'investigation', item: w.ticket, text: w.answer ? `its finding: ${plain(w.answer)}` : 'its finding waits for your choice', argv: ['investigate', w.ticket, '--decide'] });
  needs.push(...documentsWaiting({ cwd, env, store }));
  needs.push(...loneTicketsWaiting({ cwd, env, store, events, known: new Set(rows.filter((r) => r.state !== 'unreadable' && readTicketStatus(store, r.ticket)?.status).map((r) => r.ticket)) }));
  let red;
  try {
    red = await redTeam({ cwd, env });
  } catch (err) {
    red = { state: 'unknown', why: plain(err.message ?? String(err)).slice(0, 200) };
  }
  if (red?.state !== 'green') needs.push({ kind: 'redteam', item: 'red team', text: `${plain(red?.state ?? 'unknown')}${red?.why ? `: ${plain(red.why)}` : ''}; agents can't start until it's green`, argv: ['redteam', 'status'] });

  const fyi = [];
  for (const t of seen.recorded) fyi.push({ kind: 'merged-by-hand', item: t, text: `merged on the host by hand: done, ${BY_HAND}`, by: 'MIRAI' });
  for (const n of seen.notes) fyi.push({ kind: 'host', item: n.ticket, text: n.text, by: 'MIRAI' });
  for (const e of events.filter((x) => x.type === 'template_gap').slice(-FYI_MAX)) fyi.push({ kind: 'template-gap', item: plain(e.template), text: `${plain(e.section)}: ${plain(e.message)}`, by: byOf(e) });
  fyi.push(...knownFailures(store, keys));
  for (const e of events.filter((x) => x.type === 'note' && (x.by === 'agent' || x.by === 'session')).slice(-FYI_MAX)) fyi.push({ kind: 'note', item: plain(e.ticket ?? e.item ?? '—'), text: plain(e.message), by: byOf(e) });
  fyi.push(...mapDrift(store));
  fyi.push(...journeyNotes(store, rows));
  return { needs, fyi, tickets: rows };
}

// Unit 51 (Decision 6, Scope 9): what Ivy saw about the critical journeys, under FYI, never acted on:
// - a journey she proposes (her E2E result's or her QA verdict's `journey_proposals`): yours to write
//   into journeys.md and approve; she never edits a context file;
// - the first E2E test of a journey whose "E2E test:" line still reads "none yet": the file to name.
export const JOURNEYS_FILE = '.mirai/context/journeys.md';
const JOURNEY_NEXT = `edit ${JOURNEYS_FILE}, then mirai approve --file ${JOURNEYS_FILE}`;
export function journeyNotes(store, rows) {
  const out = [];
  let text = '';
  try {
    text = blobAt(store.checkout, store.branch, JOURNEYS_FILE, store.gitEnv)?.toString('utf8') ?? '';
  } catch {
    text = '';
  }
  const noneYet = new Set();
  let cur = null;
  for (const l of text.split('\n')) {
    const h = /^ {0,3}###[ \t]+(J-[0-9]+)\b/.exec(l);
    if (h) cur = h[1];
    else if (/^ {0,3}#{1,3}[ \t]/.test(l)) cur = null;
    else if (cur && /^\s*E2E test:\s*none yet\b/i.test(l)) noneYet.add(cur);
  }
  for (const r of rows) {
    if (['done', 'dropped', 'unreadable'].includes(r.state)) continue;
    const proposals = [];
    let runs = [];
    try {
      runs = e2eRecords(store, r.ticket);
    } catch {
      runs = [];
    }
    for (const x of runs) for (const p of x.record.journey_proposals ?? []) proposals.push(p);
    try {
      for (const p of latestQa(store, r.ticket)?.record?.verdict?.journey_proposals ?? []) proposals.push(p);
    } catch {
      // an unreadable QA record: mirai show says why
    }
    const seen = new Set();
    for (const p of proposals) {
      const key = String(p?.name ?? '').toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push({ kind: 'journey-proposal', item: r.ticket, text: `a new critical journey proposed: "${plain(p.name)}": ${(p.steps ?? []).slice(0, 8).map((x) => plain(x)).join(' → ')}${p.why ? ` (why: ${plain(p.why)})` : ''}; ${JOURNEY_NEXT}`, by: 'MIRAI' });
    }
    const written = runs.filter((x) => x.record.result === 'written');
    for (const j of noneYet) {
      const hit = written.find((x) => (x.record.journeys ?? []).includes(j) && (x.record.files ?? []).length);
      if (hit) out.push({ kind: 'journey-test', item: r.ticket, text: `${j}'s "E2E test:" line reads none yet, and ${r.ticket}'s E2E run ${hit.n} wrote its first test: name ${plain(hit.record.files[0])} there; ${JOURNEY_NEXT}`, by: 'MIRAI' });
    }
  }
  return out.slice(0, FYI_MAX);
}

// Unit 52 (52-33, F130): a needs-command proposal that writes a path of the repo. A heuristic,
// said as one: test runs work on MIRAI's own copy of the tree, so your checkout is never written
// either way. A write is fine under /tmp, $TMPDIR or a mktemp variable.
export const EDITS_REPO = 'this proposal edits a repo file: rewrite it to work on a copy before you add it';
// The commands of a shell line, split on && || ; and new lines outside quotes; quoted text is kept
// as it is, so a sed expression holding a ; stays whole.
function shellParts(text) {
  const out = [];
  let cur = '';
  let q = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === q) q = null;
      cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      q = ch;
      cur += ch;
      continue;
    }
    const two = text.slice(i, i + 2);
    if (two === '&&' || two === '||') {
      out.push(cur);
      cur = '';
      i += 1;
      continue;
    }
    if (ch === ';' || ch === '\n' || ch === '⏎') {
      out.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out;
}

export function editsRepo(proposal) {
  const text = String(proposal ?? '');
  const temps = new Set([...text.matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)=["']?\$\(mktemp\b/g)].map((m) => m[1]));
  const safe = (path) => {
    const p = String(path ?? '').replace(/^["']|["']$/g, '');
    if (!p || /^\/(private\/)?tmp(\/|$)/.test(p) || /^\$\{?TMPDIR\b/.test(p) || /^\$\(mktemp\b/.test(p) || p === '/dev/null') return true;
    const v = /^\$\{?([A-Za-z_][A-Za-z0-9_]*)/.exec(p)?.[1];
    return Boolean(v && temps.has(v));
  };
  for (const cmd of shellParts(text)) {
    const c = cmd.trim();
    if (/\bgit\s+(checkout|restore)\b/.test(c)) return true;
    let m = /\b(?:sed|perl)\s+(?:-[A-Za-z]*\s+)*-[A-Za-z]*i[A-Za-z]*\b.*?\s(\S+)\s*$/.exec(c);
    if (m && !safe(m[1])) return true;
    for (const r of c.matchAll(/(?:^|[^0-9&>])>>?\s*(\S+)/g)) if (!safe(r[1])) return true;
    m = /\btee\s+(?:-a\s+)?(\S+)/.exec(c);
    if (m && !safe(m[1])) return true;
    m = /\b(?:cp|mv)\s+(?:-\S+\s+)*\S+\s+(\S+)\s*$/.exec(c);
    if (m && !safe(m[1])) return true;
    m = /\btruncate\b.*\s(\S+)\s*$/.exec(c);
    if (m && !safe(m[1])) return true;
  }
  return false;
}

// Unit 50 (Scope 7): a qa-blocked park's criteria, each with its cause and Ivy's proposal (the
// command's config lines, the criterion rewritten, the data it needs), shown, never acted on.
export function qaDetails(store, ticket) {
  let q = null;
  try {
    q = latestQa(store, ticket);
  } catch {
    return ['its QA record can\'t be read: mirai show ' + ticket];
  }
  const acs = (q?.record?.verdict?.acs ?? []).filter((a) => a.result === 'inconclusive');
  // Unit 52 (52-33, 52-34; F130): every inconclusive criterion, up to 20, then "and N more"; a
  // needs-command proposal that writes a repo file is said to be one.
  const lines = acs.slice(0, 20).map((a) => `${plain(a.ac)} (${plain(a.cause ?? 'inconclusive')}): ${plain(String(a.proposal ?? 'no proposal').replace(/\r?\n/g, ' ⏎ ')).slice(0, 400)}${a.cause === 'needs-command' && editsRepo(a.proposal) ? ` (${EDITS_REPO})` : ''}`);
  if (acs.length > 20) lines.push(`and ${acs.length - 20} more`);
  return lines;
}

// Whose line it is (15a, 15b): an agent's, with its launch, or your session's, never yours.
function byOf(e) {
  if (e.by === 'agent') return `an agent${e.launch_id ? ` (launch ${plain(e.launch_id)})` : ''}`;
  if (e.by === 'session') return `your session${e.registration ? ` (${plain(e.registration)})` : ''}`;
  return 'MIRAI';
}

// Documents waiting on you: not approved as they are, or an interview paused on open questions
// (44: a document's park is an interview). Every folder under the docs root is an initiative.
function documentsWaiting({ cwd, env, store }) {
  const out = [];
  let conn;
  try {
    ({ conn } = docsStoreFor({ cwd, env, store }));
  } catch {
    return out;
  }
  const root = dirname(conn.dir('x'));
  let names = [];
  try {
    names = readdirSync(root).filter((n) => !n.startsWith('.') && lstatSync(join(root, n)).isDirectory()).sort();
  } catch {
    names = [];
  }
  // Ticket files have their own approval (and their own lines above, from the ticket's state);
  // `tickets/` holds the lone ones.
  for (const initiative of names.filter((n) => n !== 'tickets')) {
    const docs = documentRows({ store, conn, initiative });
    for (const d of docs) {
      if (TICKET_DOC_TYPES.has(d.type)) continue;
      if (d.type === 'interview') {
        try {
          const w = waitingLine(readApprovedFile(conn.base, conn.base, d.rel).bytes.toString('utf8'));
          if (w) out.push({ kind: 'document', item: d.rel, text: plain(w), argv: ['show', initiative] });
        } catch {
          // unreadable: mirai show says why
        }
      } else if (d.type && d.state !== 'approved' && d.state !== 'unreadable' && !signedWithSet({ store, conn, initiative, d })) {
        // Unit 58j: a step your approval would refuse without comes first, as `mirai show` says it.
        const first = checkFirst({ cwd, env, store, conn, initiative, docs, d });
        out.push({ kind: 'document', item: d.rel, text: `${plain(d.type)}${d.id ? ` ${plain(d.id)}` : ''}: ${d.state}${first ? `; first: ${first.say}` : ''}`, argv: first ? first.next.split(' ').slice(1) : ['approve', '--file', d.rel], ...(first && !first.next.startsWith('mirai approve ') ? { session: true } : {}) });
      }
    }
  }
  return out;
}

// Unit 57 (57-59, F190): a lone ticket `/mirai ticket` wrote and Vera passed (the session's ticket
// request: its last `tess_run`, mode one or fix, done), not approved yet: its file is on the
// session's docs branch, not in the store, so no status names it. Listed with its approve command.
export function loneTicketsWaiting({ cwd, env, store, events, known = new Set() }) {
  const out = [];
  const last = new Map();
  for (const e of events) if (e.type === 'tess_run' && (e.mode === 'one' || e.mode === 'fix') && typeof e.ticket === 'string' && e.state !== 'running') last.set(e.ticket, e);
  const approved = new Set(events.filter((e) => e.type === 'approval' && e.by === 'human' && e.kind === 'ticket' && e.decision !== 'rejected').map((e) => String(e.item).toLowerCase()));
  let conn = null;
  for (const [key, e] of last) {
    if (e.state !== 'done' || known.has(key) || approved.has(key.toLowerCase())) continue;
    try {
      conn ??= docsStoreFor({ cwd, env, store }).conn;
      const abs = join(dirname(conn.pathOf('story', null, 'X.md')), `${key}.md`);
      if (!existsSync(abs)) continue;
      const rel = conn.relOf(abs) ?? abs;
      const open = Number.isInteger(e.open?.vera) && e.open.vera > 0 ? `, with ${e.open.vera} must-fix finding${e.open.vera === 1 ? '' : 's'} open` : '';
      out.push({ kind: 'ticket', item: key, text: `a lone ticket written and checked${open}: it waits for your approval (read it first: ${plain(rel)})`, argv: ['approve', key, '--file', rel] });
    } catch {
      // no docs store here: nothing to list
    }
  }
  return out;
}

// The newest signed baseline's known failures (17b): what the tests already fail on main.
function knownFailures(store, keys) {
  let newest = null;
  let dir = [];
  try {
    dir = readdirSync(join(store.dir, BASELINE_FOLDER)).filter((f) => /^[0-9a-f]{40,64}\.json$/.test(f)).map((f) => f.slice(0, -5));
  } catch {
    dir = [];
  }
  for (const sha of dir) {
    try {
      const b = readBaseline(store, sha, { keys });
      if (b && (!newest || b.created_at > newest.created_at)) newest = b;
    } catch {
      // one that doesn't verify is never used
    }
  }
  const out = [];
  for (const [level, v] of Object.entries(newest?.levels ?? {})) for (const k of v.known_failures ?? []) out.push({ kind: 'known-failure', item: plain(level), text: `${plain(String(k.id))} (${plain(String(k.state))})`, by: 'MIRAI' });
  return out.slice(0, FYI_MAX);
}
