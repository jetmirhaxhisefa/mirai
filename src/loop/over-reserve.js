import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { atomicWrite, ensurePrivateDir } from '../store/files.js';
import { readTicketStatus } from '../store/tickets.js';

// Unit 51o (F127; Jet's decision 2026-12-09, Q-1 "B" 2026-12-10): going past the usage reserve for
// one ticket, on your yes in your Claude Code session. The grant is a file in the store (the store
// is denied to sessions and agents): `tickets/<KEY>/over-reserve.json`, with the numbers at the
// stop, the session request that carried your yes, and the weekly window's reset. It lasts for that
// ticket until it is done or dropped, or until the weekly window resets, whichever comes first.
// It lifts only the reserve: night_max and week_max are always checked, and a night run
// (`unattended`) never reads a grant.

export const GRANT_FILE = 'over-reserve.json';
const TICKET = /^[A-Z][A-Z0-9]{0,9}-\d+$/;

export const grantPath = (store, ticket) => join(store.dir, 'tickets', ticket, GRANT_FILE);

export function writeGrant(store, ticket, { numbers, request, resetsAt = null, now = new Date() }) {
  if (!TICKET.test(String(ticket))) throw new TypeError('not a ticket key');
  ensurePrivateDir(join(store.dir, 'tickets'));
  ensurePrivateDir(join(store.dir, 'tickets', ticket));
  const grant = { schema_version: 1, ticket, granted_at: now.toISOString(), request: request ?? null, resets_at: resetsAt, numbers };
  atomicWrite(grantPath(store, ticket), `${JSON.stringify(grant, null, 2)}\n`);
  return grant;
}

export function readGrant(store, ticket) {
  if (!store || !TICKET.test(String(ticket ?? ''))) return null;
  try {
    const g = JSON.parse(readFileSync(grantPath(store, ticket), 'utf8'));
    return g?.ticket === ticket && g.schema_version === 1 ? g : null;
  } catch {
    return null;
  }
}

// The grant for `ticket` that still holds now, or null: the weekly window it was given in hasn't
// reset, and the ticket isn't done or dropped.
export function activeGrant(store, ticket, now = Date.now()) {
  const g = readGrant(store, ticket);
  if (!g) return null;
  if (typeof g.resets_at === 'number' && g.resets_at * 1000 <= now) return null;
  if (typeof g.resets_at !== 'number') {
    // A grant with no known reset lasts at most a week from your yes.
    const at = Date.parse(g.granted_at);
    if (!Number.isFinite(at) || now - at >= 7 * 86_400_000) return null;
  }
  try {
    const state = readTicketStatus(store, ticket)?.status?.state;
    if (state === 'done' || state === 'dropped') return null;
  } catch {
    return null;
  }
  return g;
}

// Which tickets' last usage check in this process went on because of a grant: the launch's
// agent_run line carries `over_reserve: true` then. One command is one process.
const wentOver = new Set();
export const markOverReserve = (ticket, yes) => (yes ? wentOver.add(ticket) : wentOver.delete(ticket));
export const wentOverReserve = (ticket) => wentOver.has(ticket);
