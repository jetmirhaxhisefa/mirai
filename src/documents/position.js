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
import { readTicketFolder } from '../lint/lint.js';
import { exploreSettled, exploreState } from '../design/explore.js';
import { lastDesignRun, lldWaits, readDoc as readDesign } from '../design/run.js';
import { readDoc } from '../nora/run.js';
import { DESIGN, designSentBack, sentBack, signedAsNow } from './sent-back.js';
import { notesPending } from '../tess/run.js';
import { DESIGN_INPUTS, inputStates, missingOf, readInput, wordsOf } from '../tickets/inputs.js';
import { effectiveRegistry } from '../trust/overlays.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';
import { adrSettings, listAdrs, workTreeReader } from '../adr/adr.js';
import { personaOf } from '../agent/names.js';
import { epicTicketFiles, VERIFY_AGENT, verifierFor } from '../verify/gate.js';
import { readerFor } from '../write/reader.js';
import { isYours, sittingState } from '../tickets/sitting.js';
import { designAnswers } from '../design/answers.js';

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
  const approved = (d) => d?.state === 'approved' || (d && signedWithSet({ store, conn, initiative, d }));
  const epic = row('epic');
  const fileArg = (d) => plain(conn.kind === 'repo' ? d.rel : d.path);
  const approveOf = (d) => `mirai approve ${plain(String(d.id ?? '<id>'))} --file ${fileArg(d)}`;
  // What comes before your approval of `d`: a check it would refuse without, else the approval itself.
  const before = (d) => checkFirst({ cwd, env, store, conn, initiative, docs, d });
  const approveStep = (d, then = '') => before(d) ?? { next: approveOf(d), say: `read ${DOC_WORD[d.type]} (${plain(d.path)}${d.type === 'epic' ? '; its summary is the page you approve from' : ''}), then approve${then}` };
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
    if (!prd) next = `mirai write ${initiative}`;
    else ({ next, say } = approveStep(prd)); // its approval signs an unsigned brief too (58j)
  } else if (key === 'design') {
    const waiting = design.map(row).find((d) => d && !approved(d));
    const paused = pausedStep(readJournal(store).events, initiative, prd.id);
    if (full && !waiting && !settled({ cwd, env, initiative })) {
      next = `mirai design --explore ${initiative}`;
      say = 'the design questions come first, one at a time in your session';
    } else if (paused) ({ next, say } = paused);
    else if (!waiting) next = `mirai design ${initiative}`;
    else ({ next, say } = approveStep(waiting, '; the tickets wait for it'));
  } else if (key === 'tickets') {
    const missing = epic ? null : ticketsWaitFor({ cwd, env, store, conn, initiative, track, before });
    if (missing) ({ next, say } = missing);
    else if (!epic) next = `mirai tickets ${initiative}`;
    else ({ next, say } = approveStep(epic, ' the set'));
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

// What can't be read is said by the command that needs it.
const orElse = (other, read) => {
  try {
    return read();
  } catch {
    return other;
  }
};

// Unit 58j: a document your choices on the tickets changed waits for the set's signature, not one of its own.
export const signedWithSet = ({ store, conn, initiative, d }) => orElse(false, () => d.type !== 'epic' && isYours(store, initiative, readApprovedFile(conn.base, conn.base, d.rel).bytes));

// The check your approval of `d` would refuse without, as { next, say }, or null: approval's own two
// checks (Vera's result, the reader test's), on each document that approval signs. Vera's first: the
// reader test comes after her.
const VERA = personaOf(VERIFY_AGENT) ?? VERIFY_AGENT;
const RUN_OF = Object.freeze({ brief: 'write', prd: 'write', epic: 'tickets' });
export function checkFirst({ cwd, env, store, conn, initiative, docs: all, d }) {
  const row = (type) => all.find((x) => x.type === type) ?? null;
  const full = (row('prd')?.track ?? row('brief')?.track) === 'full';
  const fileArg = (x) => plain(conn.kind === 'repo' ? x.rel : x.path);
  const yours = (n, what) => `${n} decision${n === 1 ? '' : 's'} on the ${what} ${n === 1 ? 'is' : 'are'} yours, one at a time in your session, before you sign`;
  return orElse(null, () => {
    const read = (type) => readDoc({ conn, initiative }, type);
    if (RUN_OF[d.type] === 'write' && Object.values(sentBack(readJournal(store).events, initiative, read, signedAsNow(store, initiative, read))).some(Boolean)) return { next: `mirai write ${initiative}`, say: 'you rejected something the brief and the PRD say, or answered something new, after they were checked; the next command has the writer take that in' };
    if (DESIGN.includes(d.type) && designSentBack(readJournal(store).events, initiative, (type) => readDesign({ conn, initiative }, type))) return { next: `mirai design ${initiative}`, say: 'you rejected the design; the next command has the architect change it for your reason' };
    if (d.type === 'epic' && notesPending({ store, initiative, notes: row('ticket-notes') })) return { next: `mirai tickets ${initiative}`, say: 'you sent the tickets back; the next command has the ticket planner change them as you said' };
    const answers = d.type === 'hld' && full ? designAnswers({ cwd, env, initiative, store })?.state : null;
    if (answers?.pending || (answers?.differ.length && !answers.open.length)) return { next: `mirai design ${initiative}`, say: 'your answers ask for another design; the next command has the architect change it, then the decisions come again' };
    const trust = snapshot({ cwd, env });
    const config = trustedConfig(trust);
    const registry = effectiveRegistry(trust, store);
    const signs = [d];
    if (d.type === 'prd' && row('brief') && (!full || row('brief').state !== 'approved')) signs.unshift(row('brief'));
    const adrs = ['hld', 'tech-note'].includes(d.type) ? listAdrs(workTreeReader(conn.base), adrSettings(config)).filter((a) => a.mirai && a.initiative === initiative && a.status === 'proposed') : [];
    signs.push(...adrs.map((a) => ({ type: 'adr', id: a.id, rel: a.path })));
    if (d.type === 'hld' && full && readFrontmatter(readApprovedFile(conn.base, conn.base, d.rel).bytes)?.value?.lld === 'required') {
      if (!row('lld')) return { next: `mirai design ${initiative}`, say: 'the LLD isn\'t written yet, and it is approved with the HLD' };
      if (lldWaits({ store, initiative, rel: posix.dirname(d.rel), adr: adrSettings(config) })) return { next: `mirai design ${initiative}`, say: 'the HLD or an ADR changed after the LLD was written for it; the next command has the architect bring the LLD in line' };
      signs.push(row('lld'));
    }
    const docs = signs.map((x) => {
      const { path, bytes } = readApprovedFile(conn.base, conn.base, x.rel);
      const text = bytes.toString('utf8');
      return { x, path, bytes, text, value: readFrontmatter(bytes)?.value ?? {}, def: registry.documentTypes[x.type], store, config, id: x.id, files: x.type === 'epic' ? epicTicketFiles(conn.base, path, x.id) : [] };
    });
    // Unit 58j: the set's list. Its decisions are taken in your session, then written in and read once;
    // the approval then needs no reader test of a summary your own choices changed.
    const epic = d.type === 'epic' ? docs[0] : null;
    const list = epic ? sittingState({ store, initiative, base: conn.base, epicPath: epic.path, tickets: epic.files }) : null;
    if (list) {
      const run = (say) => ({ next: `mirai tickets ${initiative}`, say });
      if (!list.whole) return run('the documents changed since the list of your decisions was made; the ticket planner goes over the set again');
      if (list.open.length) return { next: `mirai tickets --decisions ${initiative}`, say: yours(list.open.length, 'tickets') };
      if (!list.rec.answered && list.rec.items.length) return run(list.rec.back ? 'a small case MIRAI chose can\'t be written in; the ticket planner changes it' : 'MIRAI writes the decisions into the documents, and a fresh agent reads the result once');
      return orElse(run('a fresh agent reads the set as it is now, before you sign'), () => verifierFor(epic) && null);
    }
    for (const check of [verifierFor, readerFor]) {
      for (const o of docs) {
        const what = o.x.type === 'adr' ? plain(o.x.id) : DOC_WORD[o.x.type] ?? `the ${wordsOf(o.x.type)}`;
        // The brief on full is signed with its PRD only when nothing of Vera's is open on it.
        try {
          const r = check(o);
          if (check === verifierFor && full && o.x.type === 'brief' && r?.entry?.must_fix > 0) return { next: `mirai approve ${plain(o.id)} --file ${fileArg(o.x)}`, say: `${VERA}'s findings are still open on the brief, so you decide it on its own first: read it (${plain(o.x.path)}), then approve` };
        } catch (err) {
          if (err.code === 'no-verify') return { next: `mirai verify ${fileArg(o.x)}`, say: `${VERA} hasn't checked ${what} as it is now; your approval needs her result` };
          if (err.code === 'no-reader-test') return { next: `mirai reader-test ${fileArg(o.x)}`, say: `${what} has no reader test of its summary as it is now; your approval needs its result` };
          if (err.code === 'verify-open') return { next: `mirai ${RUN_OF[o.x.type] ?? 'design'} ${initiative}`, say: `${VERA}'s findings on ${what} are fixed first; the next command does it` };
          throw err;
        }
      }
    }
    if (answers?.open.length) return { next: `mirai design --decisions ${initiative}`, say: yours(answers.open.length, 'design') };
    return null;
  });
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
const settled = (at) => orElse(true, () => exploreSettled(exploreState(at)));

// The first document the tickets still need (as `mirai tickets` checks it): { next, say }, or null.
function ticketsWaitFor({ cwd, env, store, conn, initiative, track, before }) {
  return orElse(null, () => {
    const trust = snapshot({ cwd, env });
    const m = missingOf(inputStates({ store, registry: effectiveRegistry(trust, store), config: trustedConfig(trust), track, readDoc: (type) => readInput(conn, initiative, type), initiative }))[0];
    if (!m) return null;
    const say = `the tickets wait for the ${wordsOf(m.type)}`;
    if (m.state === 'unapproved') return before({ type: m.type, id: m.id, rel: m.shown, path: m.shown }) ?? { next: `mirai approve ${plain(m.id ?? '<id>')} --file ${plain(m.shown)}`, say: `${say}: read it (${plain(m.shown)}), then approve` };
    return DESIGN_INPUTS.includes(m.type) ? { next: `mirai design ${initiative}`, say } : { next: null, say: `${say}, which isn't written yet` };
  });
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
