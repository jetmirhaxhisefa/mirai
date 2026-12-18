import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { byKey } from '../lint/graph.js';
import { readTicketFolder } from '../lint/lint.js';
import { runPick } from './pick.js';
import { deriveTicketState } from '../status/derive.js';
import { allTicketFacts, readJournal, ticketsInJournal } from '../store/journal.js';
import { readTicketStatus, ticketsInStore } from '../store/tickets.js';
import { projectInputs } from '../install/render.js';

// Unit 51i (Jet, 2026-12-07: "a way to see the ticket list … grouped by initiatives", and "what is
// next"): the tickets the docs root holds, grouped by initiative, and the one next ticket. Reads
// the checkout's files and the states it's given; no model, no trust root (status stays fast).

export const NO_INITIATIVE = 'No initiative';
const FINISHED = new Set(['done', 'dropped']);
const IN_FLIGHT = new Set(['in-progress', 'in-review', 'built', 'blocked', 'taken-over']);

// { key → { initiative, path, value } } for every ticket file under the docs root: an initiative's
// `<root>/<name>/tickets/`, and the lone tickets' `<root>/tickets/`.
export function ticketFiles(checkout, docsRoot = 'docs/mirai') {
  const out = new Map();
  const rootDir = join(checkout, docsRoot);
  const add = (fromDir, initiative, prefix) => {
    for (const t of readTicketFolder(fromDir, { root: checkout }).all) {
      if (typeof t.value?.id !== 'string' || out.has(t.value.id)) continue;
      out.set(t.value.id, { initiative, path: `${prefix}/${t.path}`, value: t.value });
    }
  };
  let names = [];
  try {
    names = readdirSync(rootDir).filter((n) => n !== 'tickets' && !n.startsWith('.')).sort();
  } catch {
    names = [];
  }
  for (const name of names) {
    try {
      if (!lstatSync(join(rootDir, name)).isDirectory()) continue;
    } catch {
      continue;
    }
    add(join(rootDir, name), name, `${docsRoot}/${name}`);
  }
  add(rootDir, NO_INITIATIVE, docsRoot);
  return out;
}

// The groups for `mirai status`: [{ initiative, tickets: [key], done, total }], initiatives by
// name, "No initiative" last. `states`: Map key → state; a key with no file goes to "No initiative".
export function groupTickets(keys, files, states) {
  const groups = new Map();
  for (const key of keys) {
    const initiative = files.get(key)?.initiative ?? NO_INITIATIVE;
    if (!groups.has(initiative)) groups.set(initiative, []);
    groups.get(initiative).push(key);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === NO_INITIATIVE) - (b === NO_INITIATIVE) || a.localeCompare(b))
    .map(([initiative, tickets]) => {
      const sorted = tickets.sort(byKey);
      return { initiative, tickets: sorted, done: sorted.filter((k) => FINISHED.has(states.get(k))).length, total: sorted.length };
    });
}

// The one next ticket: { ticket, why, command } or null. In order: a stopped run (it blocks every
// other run since 56c; it comes first because it needs you); a ticket in flight (MIRAI won't start another well while one is half done, and it
// may need you); the first ready ticket in the run's pick order; the first approvable draft whose
// `after` tickets are done (it needs its own approval first, F94).
// `stopped`: the open stopped run's { ticket } or null. `nextFor(key)`: that ticket's own next
// command (from its state), or null.
// Unit 53 (F133): `stopped` may be `stoppedRunView`'s ({ ticket, view: 'waits' | 'gives-up' |
// 'gate', gate }), the run's own rule: a run of a ticket with no status is given up by the next run
// (said in `note`, and the pick goes on); a run waiting at a gate blocks nothing.
export function nextTicket({ files, states, stopped = null, nextFor = () => null, flowOf = null }) {
  if (stopped?.ticket && stopped.view === 'gives-up') {
    const rest = nextTicket({ files, states, nextFor, flowOf });
    const note = `a stopped run of ${stopped.ticket} (no such ticket): the next mirai run gives it up`;
    return rest ? { ...rest, note } : null;
  }
  if (stopped?.ticket && stopped.view === 'gate') return { ticket: stopped.ticket, why: `${stopped.ticket} waits for your ${stopped.gate === 'gate-qa' ? 'QA approval' : 'plan approval'}; it blocks nothing`, command: nextFor(stopped.ticket) ?? `mirai show ${stopped.ticket}` };
  // Unit 56c (56c-11, F176): a run stopped for you blocks no other run; it waits for `mirai run <it>`.
  if (stopped?.ticket) return { ticket: stopped.ticket, why: 'its run stopped for you and still waits', command: stopped.command ?? `mirai run ${stopped.ticket}` };
  const known = [...states.keys()].sort(byKey);
  const flying = known.find((k) => IN_FLIGHT.has(states.get(k)));
  if (flying) return { ticket: flying, why: `${states.get(flying)}, not finished`, command: nextFor(flying) ?? `mirai show ${flying}` };
  const tickets = [...files.entries()].map(([key, f]) => ({ value: f.value, state: states.get(key) ?? 'draft' }));
  // A ready ticket MIRAI knows whose file isn't in this checkout's docs root still counts.
  for (const [key, state] of states) if (!files.has(key) && state === 'ready-for-dev') tickets.push({ value: { id: key }, state });
  const picked = runPick(tickets, { flowOf });
  if (picked.length) {
    const t = picked[0];
    // Unit 51j (F98, F113): a lone ticket not on the integration branch yet goes through its docs
    // merge request first; a run before that only refuses.
    const own = nextFor(t.value.id);
    const command = typeof own === 'string' && own.startsWith('mirai docs ') ? own : `mirai run ${t.value.id}`;
    // Unit 53 (F132): the words only for a docs step (a ready ticket's own next command is its run).
    return { ticket: t.value.id, why: `ready${t.blocks ? `, blocks ${t.blocks}` : ''}${typeof own === 'string' && own.startsWith('mirai docs ') ? ', its file isn\'t on the integration branch yet' : ''}`, command };
  }
  const doneIds = new Set(tickets.filter((t) => FINISHED.has(t.state)).map((t) => String(t.value.id).toLowerCase()));
  const draft = runPick(tickets.map((t) => ({ ...t, state: t.state === 'draft' ? 'ready-for-dev' : t.state === 'ready-for-dev' ? 'other' : t.state })))
    .find((t) => (Array.isArray(t.value.after) ? t.value.after : []).every((a) => doneIds.has(String(a).toLowerCase())));
  if (draft && files.has(draft.value.id)) return { ticket: draft.value.id, why: 'approved with its set, it still needs its own approval', command: `mirai approve ${draft.value.id} --file ${files.get(draft.value.id).path}` };
  return null;
}

// Every known ticket's effective state (as `mirai status` derives it): Map key → state.
export function ticketStates(store) {
  const { events } = readJournal(store);
  const facts = allTicketFacts(events);
  const out = new Map();
  for (const key of new Set([...ticketsInStore(store), ...ticketsInJournal(events)])) {
    try {
      out.set(key, deriveTicketState(readTicketStatus(store, key)?.status ?? null, facts.get(key) ?? { mr: 'none' }).state);
    } catch {
      // a status MIRAI can't read: status and doctor say so
    }
  }
  return out;
}

// The project's docs root, from its config, else the default.
export function docsRootOf(checkout) {
  try {
    return projectInputs(checkout).config?.docs?.root ?? 'docs/mirai';
  } catch {
    return 'docs/mirai';
  }
}
