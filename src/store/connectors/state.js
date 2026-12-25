import { lstatSync, readdirSync } from 'node:fs';
import { designNotesNotSigned } from '../../design/sitting.js';
import { interviewAsBound } from '../../design/hard.js';
import { join } from 'node:path';

import { readApprovedFile } from '../../cli/human-move.js';
import { briefFiles, documentApproval, epicApproval } from '../../cli/commands/approve.js';
import { contentHash } from '../../sign/sign.js';
import { readJournal } from '../journal.js';
import { readTicketFolder } from '../../lint/lint.js';
import { ticketsOf } from '../../lint/graph.js';
import { fieldsOf } from './common.js';
import { hostWords } from '../../ship/words.js';
import { adrState, signedCopyOf } from '../../adr/adr.js';

// The state of a store's documents (unit 38): for `query`, `mirai show <initiative>` and a docs
// merge request's description, from your signed approvals in the journal (D-34), and the gaps that
// keep a docs merge request from merging (Scope 4). Nothing here reads a store's own status: that
// is advisory (D-36).

// An initiative's documents in the store, each with its type, id, state and full path (unit 32's
// `mirai show <initiative>`, now through the store): [{ file, type, id, track, state, path, rel,
// tickets? }]. An epic is approved with its tickets (unit 33); an interview has its own state (35).
export function documentRows({ store, conn, initiative }) {
  const base = conn.base;
  const dir = conn.dir(initiative);
  const rels = `${conn.docsRoot}/${initiative}`;
  const docs = [];
  let names = [];
  try {
    if (lstatSync(dir).isDirectory()) names = readdirSync(dir).filter((f) => /\.md$/i.test(f)).sort();
  } catch {
    names = [];
  }
  for (const file of names) {
    const rel = `${rels}/${file}`;
    let value = {};
    let bytes = null;
    try {
      bytes = readApprovedFile(base, base, rel).bytes;
      value = fieldsOf(bytes);
    } catch {
      value = {};
    }
    const id = typeof value.id === 'string' ? value.id : null;
    let tickets = null;
    if (value.type === 'epic' && id) {
      tickets = [];
      for (const t of ticketsOf(readTicketFolder(dir, { root: base }).all, id)) {
        try {
          tickets.push({ path: `${rels}/${t.path}`, ...readApprovedFile(base, base, `${rels}/${t.path}`) });
        } catch {
          tickets.push({ path: `${rels}/${t.path}`, bytes: Buffer.alloc(0) });
        }
      }
    }
    const a = !id || !bytes ? { approved: false, stale: false } : tickets ? epicApproval(store, id, bytes, tickets) : !OWN_CHECK.has(value.type) ? { approved: signedAs(readJournal(store).events, { path: rel, content_hash: contentHash(bytes) }), stale: false } : documentApproval(store, id, bytes, value.type === 'brief' ? briefFiles(base, rel, bytes) : undefined);
    const interview = value.type === 'interview';
    docs.push({
      file, rel, type: typeof value.type === 'string' ? value.type : null, id, track: typeof value.track === 'string' ? value.track : null,
      state: bytes === null ? 'unreadable' : interview ? (typeof value.state === 'string' ? value.state : 'no state') : a.approved ? 'approved' : a.stale ? 'changed since approval' : 'not approved',
      path: join(dir, file),
      ...(tickets ? { tickets: tickets.length } : {}),
    });
  }
  return docs;
}

// The store's own state name for a row's state (the status map's keys).
export const storeStateOf = (state) => (state === 'approved' ? 'approved' : state === 'changed since approval' ? 'changed_since_approval' : 'not_approved');

// The types with a check of their own below (F236). Every other document of the folder (research, the
// design questions and picks, a change to business.md, one a project adds) is signed with the ticket set.
const OWN_CHECK = new Set(['brief', 'prd', 'epic', 'tech-note', 'hld', 'lld', 'adr', 'story', 'bug', 'interview', 'ticket-notes', 'design-notes']);
// Those files, of an initiative's (`files`: [{ path, bytes }]): [{ path, content_hash }].
export const signedWithSet = (files) => files.filter((f) => /\.md$/i.test(f.path) && !OWN_CHECK.has(fieldsOf(f.bytes).type)).map((f) => ({ path: f.path, content_hash: contentHash(f.bytes) })).sort((a, b) => (a.path < b.path ? -1 : 1));
// Whether your last decision on exactly this path accepted exactly these bytes.
export function approvedAlone(events, { path, content_hash }) {
  const a = events.filter((e) => e.type === 'approval' && e.by === 'human' && e.path === path).at(-1);
  return Boolean(a) && a.decision !== 'rejected' && a.content_hash === content_hash;
}

// The same, or signed with a ticket set, for the documents' states.
const signedAs = (events, file) => approvedAlone(events, file) || events.some((e) => e.type === 'approval' && e.by === 'human' && e.kind === 'epic' && e.decision !== 'rejected' && (e.files ?? []).some((f) => f.path === file.path && f.content_hash === file.content_hash));

// The gaps between an initiative's documents as they are (`docs`: [{ rel, bytes }], every file of
// the folder at the docs merge request's head) and your signed approvals: [{ path, gap, hint }].
// Empty means every document is approved as it is, and the epic's approval covers the ticket set
// (Scope 4; decision 1). Only your signed lines count (readJournal verifies them). `set: true` on a gap:
// a file the set's signature covers changed, or one came in that it doesn't cover (publish refuses those).
export function approvalGaps({ store, docs, events = null, words = hostWords(null) }) {
  const journal = events ?? readJournal(store).events;
  const all = journal.filter((e) => e.type === 'approval' && e.by === 'human');
  const last = (kind, id) => all.filter((e) => e.kind === kind && e.item === id).at(-1) ?? null;
  const byRel = new Map(docs.map((d) => [d.rel, d]));
  const hashOf = (rel) => (byRel.has(rel) ? contentHash(byRel.get(rel).bytes) : null);
  const gaps = [];
  const parsed = docs.map((d) => ({ ...d, fm: /\.md$/i.test(d.rel) ? fieldsOf(d.bytes) : null }));
  const covered = new Set();
  const withSets = []; // the files your set approvals signed
  const epics = parsed.filter((d) => d.fm?.type === 'epic');
  for (const d of parsed) {
    if (!d.fm) {
      gaps.push({ path: d.rel, gap: `isn't a document: a docs ${words.long} carries the initiative's Markdown documents only`, hint: 'remove it from the folder, then publish again', set: true });
      continue;
    }
    const { type } = d.fm;
    const id = typeof d.fm.id === 'string' ? d.fm.id : null;
    // Unit 62b: the technical note is approved as the PRD is.
    if (type === 'brief' || type === 'prd' || type === 'epic' || type === 'tech-note' || type === 'hld' || type === 'lld') {
      const a = id ? last(type, id) : null;
      if (!a) gaps.push({ path: d.rel, gap: `a missing approval: the ${type} ${id ?? '(no id)'} has none${type === 'epic' ? ', so there is no ticket-set approval' : ''}`, hint: `mirai approve ${id ?? '<id>'} --file ${d.rel}` });
      else if (a.decision === 'rejected') gaps.push({ path: d.rel, gap: `the ${type} ${id} was rejected`, hint: `fix it, then mirai approve ${id} --file ${d.rel}` });
      else if (a.content_hash !== contentHash(d.bytes) || a.path !== d.rel) gaps.push({ path: d.rel, gap: `changed after its approval: the ${type} ${id} isn't the file you approved`, hint: `mirai approve ${id} --file ${d.rel}` });
      else {
        if (type === 'epic') withSets.push(...(a.files ?? []));
        for (const f of a.files ?? []) {
          // A file signed with the set that is no ticket: below, against every epic's signature.
          if (type === 'epic' && byRel.has(f.path) && !OWN_CHECK.has(parsed.find((x) => x.rel === f.path).fm?.type)) continue;
          // Unit 65: an interview read without MIRAI's own early-pause questions, as the brief bound it.
          const asBound = byRel.has(f.path) ? contentHash(interviewAsBound(byRel.get(f.path).bytes, journal, f.path.split('/').at(-2) ?? '')) : null;
          if (hashOf(f.path) !== f.content_hash && asBound !== f.content_hash) gaps.push({ path: f.path, gap: `changed after its approval: it was signed with the ${type} ${id}, and isn't that file now`, hint: `mirai approve ${id} --file ${d.rel}`, ...(type === 'epic' ? { set: true } : {}) });
          else covered.add(f.path);
        }
        if (type === 'epic') {
          const mine = parsed.filter((t) => (t.fm?.type === 'story' || t.fm?.type === 'bug') && t.fm.epic === id).map((t) => t.rel).sort();
          const signed = (a.files ?? []).map((f) => f.path).sort();
          const extra = mine.filter((p) => !signed.includes(p));
          if (extra.length) gaps.push({ path: d.rel, gap: `no ticket-set approval for ${extra.join(', ')}: the epic ${id}'s approval doesn't cover ${extra.length === 1 ? 'it' : 'them'}`, hint: `mirai approve ${id} --file ${d.rel}`, set: true });
        }
      }
      continue;
    }
    // Unit 61: an ADR the docs merge request carries: as you last signed it (its approval, or
    // marked superseded by a newer one's approval), never proposed.
    if (type === 'adr') {
      const st = adrState({ events: journal, path: d.rel, bytes: d.bytes, approvedTextOf: signedCopyOf(store) });
      const last = st.last;
      if (!last) gaps.push({ path: d.rel, gap: `a missing approval: the ADR ${id ?? '(no id)'} is ${typeof d.fm.status === 'string' ? d.fm.status : 'not decided'}, with no signed line of yours`, hint: `mirai approve ${id ?? '<id>'} --file ${d.rel}` });
      else if (st.state === 'changed') gaps.push({ path: d.rel, gap: `changed after your signature: the ADR ${id} isn't the file you signed (seq ${last.seq}): ${st.why}`, hint: d.fm.status === 'accepted' ? 'an accepted ADR changes by typo and link fixes only, and is merged as you signed it: restore it, or supersede it with a new ADR' : `mirai approve ${id} --file ${d.rel}` });
      continue;
    }
    if (type === 'story' || type === 'bug') continue; // below, once every epic is read
    if (type === 'interview') continue; // below: its brief's approval binds it
    // Unit 45: your notes from a set's screen are never approved; each line must be one of your
    // signed ticket_decision lines (the ticket, the decision, your words), so nothing else rides in.
    if (type === 'ticket-notes') {
      const bad = notesNotSigned(d.bytes.toString('utf8'), journal);
      if (bad.length) gaps.push({ path: d.rel, gap: `${bad.length} note${bad.length === 1 ? '' : 's'} not from your signed ticket decisions (${bad.slice(0, 3).join('; ')})`, hint: 'MIRAI writes this file from the set\'s approval screen: take the hand-written lines out' });
      continue;
    }
    // Unit 65: your notes from the design set's sitting, line by line against your signed answers.
    if (type === 'design-notes') {
      const bad = designNotesNotSigned(d.bytes.toString('utf8'), journal);
      if (bad.length) gaps.push({ path: d.rel, gap: `${bad.length} note${bad.length === 1 ? '' : 's'} not from your signed design decisions (${bad.slice(0, 3).join('; ')})`, hint: 'MIRAI writes this file from the design\'s decisions: take out a line written by hand, or taken in another developer\'s session (then they approve the design, or your approval stands without the line)' });
      continue;
    }
  }
  // F236: every other document: signed with the set, or approved by itself, as it is now.
  for (const d of parsed.filter((x) => x.fm && !OWN_CHECK.has(x.fm.type))) {
    const file = { path: d.rel, content_hash: contentHash(d.bytes) };
    const mine = withSets.filter((f) => f.path === d.rel);
    if (mine.some((f) => f.content_hash === file.content_hash) || approvedAlone(journal, file)) continue;
    gaps.push({ path: d.rel, gap: mine.length ? 'changed after you signed it with the ticket set' : 'not signed: your approval of the ticket set doesn\'t cover it', hint: epics.length ? `approve the set again (mirai approve ${epics[0].fm.id} --file ${epics[0].rel}), or take the file out of the folder` : 'the ticket set\'s approval signs it', set: true });
  }
  for (const d of parsed.filter((x) => x.fm && (x.fm.type === 'story' || x.fm.type === 'bug' || x.fm.type === 'interview'))) {
    if (covered.has(d.rel)) continue;
    if (d.fm.type === 'interview') {
      gaps.push({ path: d.rel, gap: 'a missing approval: the interview isn\'t bound by its brief\'s approval as it is now', hint: 'link it from the brief ("Interview:" line), then approve the brief again' });
      continue;
    }
    const epic = epics.find((e) => e.fm.id === d.fm.epic);
    // A changed or uncovered ticket under an epic already has its gap on the epic's line.
    if (epic && gaps.some((g) => g.path === epic.rel || g.path === d.rel)) continue;
    gaps.push({ path: d.rel, gap: `no ticket-set approval: the ticket ${d.fm.id ?? ''} isn't covered by an epic's signed approval`.replace('  ', ' '), hint: epic ? `mirai approve ${epic.fm.id} --file ${epic.rel}` : 'its epic, approved with its tickets (mirai approve <epic-id> --file <epic.md>)' });
  }
  if (!epics.length) gaps.unshift({ path: '(the initiative)', gap: `no ticket-set approval: the initiative has no epic approved with its tickets yet, and the docs ${words.long} merges after it (decision 1)`, hint: 'write the epic and its tickets, publish again, then mirai approve <epic-id> --file <epic.md>' });
  return gaps;
}

// Where the repo store's document is in the docs merge request flow, from the journal: the last
// docs_published line for the initiative that lists the file with these bytes, and a docs_merged
// after it. { state: 'in_docs_mr' | 'merged', branch } or null.
export function publishedState(events, initiative, rel, hash) {
  let state = null;
  for (const e of events) {
    if (e.item !== initiative) continue;
    if (e.type === 'docs_published') state = (e.files ?? []).some((f) => f.path === rel && f.content_hash === hash) ? { state: 'in_docs_mr', branch: e.branch } : null;
    if (e.type === 'docs_merged' && state) state = { state: 'merged', branch: null };
  }
  return state;
}

// The lines of ticket-notes.md ("- KEY (decision, date): note") that no signed ticket_decision of
// yours matches (unit 45): [the line's start].
export function notesNotSigned(text, events) {
  const signed = new Set(events.filter((e) => e.type === 'ticket_decision' && e.by === 'human').map((e) => `${e.ticket}\u0000${e.decision}\u0000${e.reason}`));
  const bad = [];
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const m = /^- ([A-Za-z0-9][A-Za-z0-9._-]{0,63}) \((merge|split|change), \d{4}-\d{2}-\d{2}\): (.+)$/.exec(line);
    if (m) {
      if (!signed.has(`${m[1]}\u0000${m[2]}\u0000${m[3]}`)) bad.push(line.slice(0, 60));
    } else if (/^- /.test(line)) bad.push(line.slice(0, 60));
  }
  return bad;
}
