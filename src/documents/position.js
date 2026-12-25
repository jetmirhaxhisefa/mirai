import { join, posix } from 'node:path';

import { readApprovedFile } from '../cli/human-move.js';
import { documentRows } from '../store/connectors/state.js';
import { docsStoreFor } from '../store/connectors/index.js';
import { openStore } from '../store/home.js';
import { readJournal } from '../store/journal.js';
import { readFrontmatter } from '../lint/frontmatter.js';
import { plain } from '../status/text.js';
import { readyLines } from '../tickets/pick.js';
import { readTicketStatus } from '../store/tickets.js';
import { lsTree, symbolicBranch } from '../store/git.js';
import { readTicketFolder } from '../lint/lint.js';
import { exploreSettled, exploreState } from '../design/explore.js';
import { lastDesignRun } from '../design/run.js';
import { DESIGN_INPUTS, inputStates, missingOf, readInput, wordsOf } from '../tickets/inputs.js';
import { effectiveRegistry } from '../trust/overlays.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';

// Unit 51f (pilot findings F45, F46, F48): where an initiative stands on its way from your request
// to code, from its documents and your signed approvals, never from memory. Every document command
// ends with this block: the step you're on, what comes after it, what a change costs now, and (from
// the caller) the one next command.

const NAMES = Object.freeze({ interview: 'the interview', prd: 'the brief and PRD', design: 'the technical note', tickets: 'the tickets' });
const COST = Object.freeze({
  interview: 'changing your mind is cheapest now: nothing is written from it yet',
  prd: 'a change now is an edit and your approval; after the next step, that is written again too',
  design: 'a change now is an edit and your approval; after the tickets, they are cut again too',
  tickets: 'a change now re-cuts the tickets; once one is built, it costs code',
});
const DOC_WORD = Object.freeze({ brief: 'the brief', prd: 'the PRD', 'tech-note': 'the technical note', hld: 'the HLD', lld: 'the LLD', epic: 'the epic and its tickets' });

// { initiative, track, steps: [{ key, name, done }], current (index, or steps.length), next
// (a `mirai …` command, or null), say (one line) }, or null when `initiative` has no documents.
export function initiativePosition({ cwd, env, initiative }) {
  if (typeof initiative !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(initiative) || initiative === 'tickets') return null;
  const store = openStore({ cwd, env });
  const { conn } = docsStoreFor({ cwd, env, store });
  const docs = documentRows({ store, conn, initiative });
  const interview = docs.find((d) => d.type === 'interview');
  if (!docs.length) return null;
  const row = (type) => docs.find((d) => d.type === type) ?? null;
  // A folder with only a ticket interview is one ticket asked for by hand: not this road.
  const prd = row('prd');
  if (!prd && !interview) return null;
  if (!prd && interview && isForTicket(conn, interview.rel)) return null;
  const track = prd?.track ?? row('brief')?.track ?? trackOfInterview(conn, interview?.rel);
  const full = track === 'full';
  const design = full ? ['hld', 'lld'] : ['tech-note'];
  const approved = (d) => d?.state === 'approved';
  const epic = row('epic');
  const fileArg = (d) => plain(conn.kind === 'repo' ? d.rel : d.path);
  const approveOf = (d) => `mirai approve ${plain(String(d.id ?? '<id>'))} --file ${fileArg(d)}`;
  const steps = [
    { key: 'interview', name: NAMES.interview, done: Boolean(prd) || interview?.state === 'confirmed' },
    { key: 'prd', name: NAMES.prd, done: approved(prd) },
    { key: 'design', name: full ? 'the design (HLD, LLD)' : NAMES.design, done: approved(epic) || design.filter((t) => t !== 'lld' || row('lld')).every((t) => approved(row(t))) },
    { key: 'tickets', name: NAMES.tickets, done: approved(epic) },
  ];
  const at = steps.findIndex((s) => !s.done);
  const current = at < 0 ? steps.length : at;
  let next = null;
  let say = null;
  const key = steps[current]?.key;
  if (key === 'interview') say = `finish the interview in your session; it ends with your "yes"`;
  else if (interview?.state === 'paused') say = 'answer the open question in your session (it resumes the interview); then the writer runs again';
  else if (key === 'prd') {
    const waiting = prd; // its approval signs an unsigned brief too (58j)
    if (!waiting) next = `mirai write ${initiative}`;
    else {
      next = approveOf(waiting);
      say = `read ${DOC_WORD[waiting.type]} (${plain(waiting.path)}), then approve`;
    }
  } else if (key === 'design') {
    const waiting = design.map(row).find((d) => d && !approved(d));
    const paused = pausedStep(readJournal(store).events, initiative, prd.id);
    if (full && !waiting && !settled({ cwd, env, initiative })) {
      next = `mirai design --explore ${initiative}`;
      say = 'the design questions come first, one at a time in your session';
    } else if (paused) ({ next, say } = paused);
    else if (!waiting) next = `mirai design ${initiative}`;
    else {
      next = approveOf(waiting);
      say = `read ${DOC_WORD[waiting.type]} (${plain(waiting.path)}), then approve; the tickets wait for it`;
    }
  } else if (key === 'tickets') {
    const missing = epic ? null : ticketsWaitFor({ cwd, env, store, conn, initiative, track });
    if (missing) ({ next, say } = missing);
    else if (!epic) next = `mirai tickets ${initiative}`;
    else {
      next = approveOf(epic);
      say = `read the epic (${plain(epic.path)}; its summary is the page you approve from), then approve the set`;
    }
  } else {
    const { events } = readJournal(store);
    const signed = events.filter((e) => e.type === 'approval' && e.by === 'human' && e.kind === 'epic' && e.item === epic.id && e.decision !== 'rejected').at(-1);
    const merged = conn.kind !== 'repo' || events.some((e) => e.type === 'docs_merged' && e.item === initiative && e.seq > (signed?.seq ?? 0));
    const ready = readyLines({ store, dir: conn.dir(initiative), base: conn.base, events })[0];
    const first = /order: ([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(ready ?? '')?.[1] ?? null;
    if (!merged) {
      next = `mirai docs merge ${initiative}`;
      say = 'the set is approved, but its documents are not on the integration branch yet';
    } else if (first) {
      next = `mirai run ${first}`;
      say = `the documents are approved${conn.kind === 'repo' ? ' and merged' : ''}; the tickets are built one at a time`;
      // A run starts on the integration branch, and the merge happened on the host: say the one
      // line that gets your checkout there.
      const move = conn.kind === 'repo' ? switchFirst({ store, rel: `${conn.docsRoot}/${initiative}/${epic.rel ? posix.basename(epic.rel) : `epic-${initiative}.md`}` }) : null;
      if (move) say = `${say}. First: ${move}`;
    } else {
      // The set's approval signs the documents; each ticket is still approved before its run.
      const t = unstarted({ store, conn, initiative, epic: epic.id })[0];
      if (t) {
        next = `mirai approve ${plain(t.id)} --file ${fileArg(t)}`;
        say = `each ticket is approved before it is built; ${plain(t.id)} is the first`;
      }
    }
  }
  return { initiative, track, steps, current, next, say };
}

// After the architect's pause, your answer confirmed: { next, say }, or null when no run paused. The
// PRD takes the answer in first, unless it was about a decision that is hard to reverse.
function pausedStep(events, initiative, prdId) {
  const run = lastDesignRun(events, initiative);
  if (run?.state !== 'paused') return null;
  const q = plain(run.question_id ?? 'a question');
  const taken = run.hard || events.some((e) => e.type === 'approval' && e.by === 'human' && e.kind === 'prd' && e.item === prdId && e.decision !== 'rejected' && e.seq > run.seq);
  return taken
    ? { next: `mirai design ${initiative}`, say: `the design that paused on ${q} goes on with the next command` }
    : { next: `mirai write ${initiative}`, say: `your answer to ${q} goes into the PRD first, and you approve it again` };
}

// Whether the design may start: its questions decided, or skipped (as `mirai design` checks it).
function settled({ cwd, env, initiative }) {
  try {
    return exploreSettled(exploreState({ cwd, env, initiative }));
  } catch {
    return true; // `mirai design` says what is wrong
  }
}

// The first document the tickets still need (as `mirai tickets` checks it): { next, say }, or null.
function ticketsWaitFor({ cwd, env, store, conn, initiative, track }) {
  try {
    const trust = snapshot({ cwd, env });
    const m = missingOf(inputStates({ store, registry: effectiveRegistry(trust, store), config: trustedConfig(trust), track, readDoc: (type) => readInput(conn, initiative, type), initiative }))[0];
    if (!m) return null;
    const say = `the tickets wait for the ${wordsOf(m.type)}`;
    if (m.state === 'unapproved') return { next: `mirai approve ${plain(m.id ?? '<id>')} --file ${plain(m.shown)}`, say: `${say}: read it (${plain(m.shown)}), then approve` };
    return DESIGN_INPUTS.includes(m.type) ? { next: `mirai design ${initiative}`, say } : { next: null, say: `${say}, which isn't written yet` };
  } catch {
    return null; // `mirai tickets` says what is wrong
  }
}

export function positionLines(p) {
  const n = p.steps.length;
  const done = p.steps.slice(0, p.current).map((s) => s.name);
  const step = p.steps[p.current];
  const out = [step
    ? `Where you are (${p.initiative}): step ${p.current + 1} of ${n}, ${step.name}${done.length ? `. Done: ${done.join(', ')}` : ''}`
    : `Where you are (${p.initiative}): all ${n} document steps done; next is code`];
  if (step) {
    const after = p.steps.slice(p.current + 1).map((s) => s.name);
    out.push(`After this: ${[...after, 'code, one ticket at a time'].join(', then ')}. ${COST[step.key][0].toUpperCase()}${COST[step.key].slice(1)}.`);
  }
  if (p.say) out.push(`Now: ${p.say}.`);
  return out;
}

// The initiative a document's path belongs to (docs/mirai/<initiative>/…), or null.
export function initiativeOfPath(path) {
  const parts = posix.normalize(String(path ?? '')).split('/');
  const at = parts.length - 2;
  if (at < 1) return null;
  const folder = parts[at] === 'tickets' ? parts[at - 1] : parts[at];
  return folder === 'tickets' ? null : folder;
}

function switchFirst({ store, rel }) {
  try {
    if (!lsTree(store.checkout, store.branch, rel, store.gitEnv)?.length) return `git switch ${store.branch} && git pull --ff-only (your ${store.branch} doesn't have the merged documents yet)`;
    const here = symbolicBranch(store.checkout, 'HEAD', store.gitEnv);
    return here && here !== store.branch && /^docs[-/]/.test(here) ? `git switch ${store.branch}` : null;
  } catch {
    return null;
  }
}

// The set's tickets MIRAI has no status for yet, those waiting on nothing first, then the epic's order.
function unstarted({ store, conn, initiative, epic }) {
  let all = [];
  try {
    all = readTicketFolder(conn.dir(initiative), { root: conn.base }).all;
  } catch {
    return [];
  }
  const order = (t) => (Number.isInteger(t.value.order) ? t.value.order : Infinity);
  const waits = (t) => (Array.isArray(t.value.after) && t.value.after.length ? 1 : 0);
  return all
    .filter((t) => t.value.epic === epic && typeof t.value.id === 'string' && !readTicketStatus(store, t.value.id)?.status)
    .sort((a, b) => waits(a) - waits(b) || order(a) - order(b) || a.value.id.localeCompare(b.value.id, 'en', { numeric: true }))
    .map((t) => ({ id: t.value.id, rel: `${conn.docsRoot}/${initiative}/${t.path}`, path: join(conn.dir(initiative), t.path) }));
}

function textOf(conn, rel) {
  try {
    return readApprovedFile(conn.base, conn.base, rel).bytes.toString('utf8');
  } catch {
    return '';
  }
}
function isForTicket(conn, rel) {
  try {
    return readFrontmatter(Buffer.from(textOf(conn, rel)))?.value?.for === 'ticket';
  } catch {
    return false;
  }
}
const trackOfInterview = (conn, rel) => (rel ? /^Track: (quick|standard|full)\b/m.exec(textOf(conn, rel))?.[1] ?? 'standard' : 'standard');
