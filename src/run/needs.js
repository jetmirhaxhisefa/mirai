import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { RESUME } from '../status/machines.js';
import { atomicWrite } from '../store/files.js';
import { readTicketStatus, writeTicketStatus } from '../store/tickets.js';
import { setAsideBuild } from './set-aside.js';

// Unit 58i (58i-19, F282; the main session's A plus B's safety net, within row 58i-4): a ticket of an epic whose step stopped because it needs
// another ticket of the same epic that hasn't landed (its `after:` didn't name it: the rehearsal's
// SAMPLE-608 and 610 needed 603's service). The developer names it in the hand-over (`needs_ticket`);
// the queue checks it against the epic's tickets and parks the ticket `after-missing`, which frees
// the epic; the ticket wakes once that ticket lands, once per ticket and named dependency. The extra
// dependency lives here, in the store (the ticket file stays as you signed it), and shows in
// `mirai show`, the inbox and the report. Scripts decide, never an agent.

export const LANDED = Object.freeze(['integrated', 'done']);
// The states of a named dependency that won't land without you: said, never waited on silently.
export const HELD = Object.freeze({ blocked: 'parked', dropped: 'dropped', 'taken-over': 'set aside (taken over)' });
const KEY = /^[A-Za-z][A-Za-z0-9]{0,9}-\d{1,9}$/;

// Whether any ticket has a needs record: one folder listing, so a run's every pick stays cheap.
export function anyNeeds(store) {
  try {
    return readdirSync(join(store.dir, 'tickets')).some((t) => existsSync(join(store.dir, 'tickets', t, 'needs.json')));
  } catch {
    return false;
  }
}

export const needsPath = (store, ticket) => join(store.dir, 'tickets', ticket, 'needs.json');

// The record: { ticket, needs, at, woken: [dep…], cycle: [ticket…] | null } or null.
export function readNeeds(store, ticket) {
  const path = needsPath(store, ticket);
  if (!existsSync(path)) return null;
  try {
    const r = JSON.parse(readFileSync(path, 'utf8'));
    return r && typeof r.needs === 'string' ? { woken: [], cycle: null, ...r } : null;
  } catch {
    return null;
  }
}

function writeNeeds(store, ticket, record) {
  const path = needsPath(store, ticket);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  atomicWrite(path, `${JSON.stringify({ schema_version: 1, ...record }, null, 2)}\n`);
}

export function recordNeeds(store, ticket, { needs, at }) {
  const old = readNeeds(store, ticket);
  writeNeeds(store, ticket, { ticket, needs, at, woken: old?.woken ?? [], cycle: null });
}

export function markCycle(store, ticket, cycle) {
  const old = readNeeds(store, ticket);
  if (old) writeNeeds(store, ticket, { ...old, cycle });
}

// The epic's tickets as the queue sees them: key → { epic, after, state }.
const ticketsOf = (world) => {
  const out = new Map();
  for (const [key, f] of world.files) out.set(key, { epic: typeof f.value?.epic === 'string' ? f.value.epic.toLowerCase() : null, after: Array.isArray(f.value?.after) ? f.value.after.map(String) : [], state: world.states.get(key) ?? 'draft' });
  return out;
};
const findKey = (all, name) => [...all.keys()].find((k) => k.toLowerCase() === String(name).toLowerCase()) ?? null;

// A launch id (`20261224015357-597a6b06`, UTC) made after `iso`. A wake recorded before F286 (no
// time) counts every launch as after it, as before.
export function launchedAfter(launch, iso) {
  if (!iso) return true;
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})-/.exec(String(launch ?? ''));
  if (!m) return false;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) >= Math.floor(Date.parse(iso) / 1000) * 1000;
}

// What a `needs_ticket` stop of `ticket` becomes: { kind: 'after-missing', needs } (park, wake on
// land), or { kind: 'park', code, why } (an ordinary park for you, with the reason), and for a cycle
// `cycle: [ticket, other]` (both park for you).
export function judgeNeeds({ store, world, ticket, needs, launch = null }) {
  const all = ticketsOf(world);
  const me = all.get(ticket);
  const name = typeof needs === 'string' ? needs.trim() : '';
  const park = (code, why, extra = {}) => ({ kind: 'park', code, why, ...extra });
  if (!KEY.test(name)) return park('needs-unknown', `its step stopped for a ticket it names as "${name.slice(0, 40)}", which isn't a ticket key`);
  const key = findKey(all, name);
  if (!key) return park('needs-unknown', `its step stopped for ${name}, which isn't a ticket of this project`);
  if (key === ticket) return park('needs-unknown', `its step stopped for itself (${key})`);
  const dep = all.get(key);
  if (!me?.epic || dep.epic !== me.epic) return park('needs-foreign', `its step stopped for ${key}, which isn't a ticket of its epic: MIRAI only waits for a ticket of the same epic`);
  const old = readNeeds(store, ticket);
  // F286: "again" only from a launch made after the wake (a launch id starts with its UTC time);
  // an older stop read back is MIRAI's, never the agent's: { kind: 'stale' } (set it aside, build).
  if ((old?.woken ?? []).includes(key)) return launchedAfter(launch, old.woken_at?.[key]) ? park('needs-again', `its step stopped for ${key} again, after it woke when ${key} landed: it needs you now`) : { kind: 'stale', needs: key };
  if (LANDED.includes(dep.state)) return park('needs-landed', `its step stopped for ${key}, which has already landed: the stop is about something else`);
  // A needs B, and B needs A (by its after: or a needs record of its own).
  const back = readNeeds(store, key);
  const depParkedForMe = back && back.needs === ticket && readTicketStatus(store, key)?.status?.park_reason === 'after-missing';
  if (dep.after.some((a) => a.toLowerCase() === ticket.toLowerCase()) || depParkedForMe) {
    return park('needs-cycle', `a cycle: ${ticket} needs ${key}, and ${key} needs ${ticket} (${depParkedForMe ? 'its own stop' : 'its after:'}): neither can land first, so both wait for you`, { cycle: [ticket, key] });
  }
  return { kind: 'after-missing', needs: key, state: dep.state };
}

// The parked `after-missing` tickets and what each one's dependency is now: [{ ticket, needs,
// to, action: 'wake' | 'held' | 'wait', held? }]. A cycle never wakes by itself.
export function needsNow({ store, world }) {
  const out = [];
  for (const [key, state] of world.states) {
    if (state !== 'blocked') continue;
    const status = readTicketStatus(store, key)?.status ?? null;
    if (status?.park_reason !== 'after-missing') continue;
    const r = readNeeds(store, key);
    if (!r) continue;
    const depState = world.states.get(r.needs) ?? 'unknown';
    // Its blocked build is set aside at the wake, so it builds again (only a build or a fix round names a ticket).
    const to = RESUME.build;
    if (r.cycle) out.push({ ticket: key, needs: r.needs, to, action: 'held', held: `a cycle with ${r.cycle.filter((t) => t !== key).join(', ')}` });
    else if (LANDED.includes(depState) && !(r.woken ?? []).includes(r.needs)) out.push({ ticket: key, needs: r.needs, to, action: 'wake' });
    else if (Object.hasOwn(HELD, depState)) out.push({ ticket: key, needs: r.needs, to, action: 'held', held: `${r.needs} is ${HELD[depState]}` });
    else out.push({ ticket: key, needs: r.needs, to, action: 'wait', depState });
  }
  return out;
}

// The wake: blocked → where it stopped, by the script, once per ticket and named dependency.
export function wakeTicket(store, { ticket, needs, to }) {
  const current = readTicketStatus(store, ticket)?.status ?? null;
  if (current?.state !== 'blocked' || current.park_reason !== 'after-missing') return null;
  const r = readNeeds(store, ticket);
  if (!r || r.needs !== needs || (r.woken ?? []).includes(needs)) return null;
  // F286: its blocked build goes aside first (the shared helper), so the next build is a new launch
  // on a clean branch from the epic tip that now holds `needs`; a tree with changes wakes it later.
  if (!setAsideBuild(store, ticket, { word: 'woke' })) return null;
  // The once is written next: a crash after it never wakes it twice.
  writeNeeds(store, ticket, { ...r, woken: [...(r.woken ?? []), needs], woken_at: { ...(r.woken_at ?? {}), [needs]: new Date().toISOString() } });
  const note = `woke: ${needs} landed in the epic branch`;
  return writeTicketStatus(store, { ticket, state: to, note, ...(current.replans !== undefined ? { replans: current.replans } : {}) }, { expectSeq: current.seq, move: { choice: 'needs-landed', note } });
}

// One line for `mirai show` and the inbox, or null when the ticket doesn't wait for a ticket.
export function needsLine({ store, ticket, stateOf }) {
  const status = readTicketStatus(store, ticket)?.status ?? null;
  if (status?.state !== 'blocked' || status.park_reason !== 'after-missing') return null;
  const r = readNeeds(store, ticket);
  if (!r) return null;
  const depState = stateOf(r.needs) ?? 'unknown';
  if (r.cycle) return `waits for ${r.needs}, which waits for it (a cycle): yours to settle; mirai unpark ${ticket} --retry once one of them can go first`;
  if (Object.hasOwn(HELD, depState)) return `waits for ${r.needs} (not in its after:), and ${r.needs} is ${HELD[depState]}: it won't land by itself; settle ${r.needs} first (mirai show ${r.needs}), or mirai unpark ${ticket} --retry`;
  return `waits for ${r.needs} (not in its after:; ${r.needs} is ${depState}): it builds again by itself once ${r.needs} lands in the epic branch`;
}

// The Next line of an `after-missing` park (58i-19 (7)): what it waits for, never a build command.
export const needsNext = (ticket, needs) => `nothing to do: ${ticket} builds again by itself once ${needs ?? 'the ticket it needs'} lands in the epic branch (mirai show ${ticket}); to build it now anyway: mirai unpark ${ticket} --retry`;
