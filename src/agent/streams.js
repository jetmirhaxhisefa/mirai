import { readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { deriveTicketState } from '../status/derive.js';
import { atomicWrite, ensurePrivateDir } from '../store/files.js';
import { allTicketFacts, readJournal } from '../store/journal.js';
import { readRunLog, runIds } from '../store/run-log.js';
import { readTicketStatus } from '../store/tickets.js';

// The agents' transcripts (`<store>/agent-runs/<launch>.jsonl`, already redacted), kept for later
// reading (unit 58j; Jet: what real projects' agents did is worth learning from). Until 58j only the
// last 50 stayed: the last few tickets of an epic. Now each stays `retention.days` (90), under one
// cap on the whole folder; the oldest go first, and never one of a ticket that isn't finished (an
// epic's tickets are finished once the epic is merged).
export const STREAMS_MAX_BYTES = 1024 * 1024 * 1024;
const DAY_MS = 86_400_000;

// Launch id → ticket, from the run logs; a log that can't be read names none.
function ticketsOfLaunches(store) {
  const out = new Map();
  for (const id of runIds(store)) {
    try {
      for (const l of readRunLog(store, id).lines) if (l.event === 'agent_run') out.set(l.launch_id, l.item);
    } catch {
      // its transcripts go by age, as one of no ticket
    }
  }
  return out;
}

// Whether a ticket's transcripts may go. One that can't be read is kept.
function finishedFn(store) {
  let facts = null;
  const known = new Map();
  return (ticket) => {
    if (ticket === undefined || ticket === 'run') return true;
    if (!known.has(ticket)) {
      try {
        facts ??= allTicketFacts(readJournal(store).events);
        known.set(ticket, ['done', 'dropped'].includes(deriveTicketState(readTicketStatus(store, ticket)?.status ?? null, facts.get(ticket) ?? { mr: 'none' }).state));
      } catch {
        known.set(ticket, false);
      }
    }
    return known.get(ticket);
  };
}

export function keepStream(store, launchId, text, { days = 90, maxBytes = STREAMS_MAX_BYTES, now = Date.now() } = {}) {
  const dir = join(store.dir, 'agent-runs');
  ensurePrivateDir(dir);
  atomicWrite(join(dir, `${launchId}.jsonl`), text);
  const all = readdirSync(dir).filter((n) => n.endsWith('.jsonl')).map((n) => ({ id: n.slice(0, -'.jsonl'.length), ...(({ mtimeMs, size }) => ({ t: mtimeMs, size }))(statSync(join(dir, n))) })).sort((a, b) => a.t - b.t);
  let bytes = all.reduce((s, x) => s + x.size, 0);
  const due = (x) => x.id !== launchId && (now - x.t > days * DAY_MS || bytes > maxBytes);
  if (!all.some(due)) return;
  const of = ticketsOfLaunches(store);
  const finished = finishedFn(store);
  for (const x of all) {
    if (!due(x) || !finished(of.get(x.id))) continue;
    rmSync(join(dir, `${x.id}.jsonl`), { force: true });
    // What the launch changed outside its role goes with it.
    rmSync(join(dir, `${x.id}.scope.json`), { force: true });
    bytes -= x.size;
  }
}
