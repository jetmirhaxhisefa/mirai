import { epicTickets } from '../epic/flow.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';

// Unit 56d (56d-1; A.2): the judged marks, read from the journal. A ticket is judged from its
// `judged_marked` line (mode `mirai` or `docs`; a later mark before the start changes the mode) until
// a `judged_skip` line after it (allowed before the start only). Once the ticket's first plan has
// launched the mark can't be removed or changed: a stop or a drop after that is a fail, never a skip.

export const MODES = Object.freeze(['mirai', 'docs']);
export const EDIT_CODES = Object.freeze(['wrong-code', 'missing-part', 'tests', 'style', 'conflict', 'other']);

// Every ticket ever marked: Map ticket → { mode, seq, skipped: null | { reason, seq } }, in journal order.
export function judgedMarks(events) {
  const out = new Map();
  for (const e of events ?? []) {
    if (e.type === 'judged_marked') out.set(e.ticket, { mode: e.mode, seq: e.seq, skipped: null });
    else if (e.type === 'judged_skip' && out.has(e.ticket)) out.get(e.ticket).skipped = { reason: e.reason, seq: e.seq };
  }
  return out;
}

// The tickets judged now (marked, not skipped): Map ticket → mode.
export function judgedNow(events) {
  const out = new Map();
  for (const [t, m] of judgedMarks(events)) if (!m.skipped) out.set(t, m.mode);
  return out;
}

export const isJudged = (events, ticket) => judgedNow(events).has(ticket);

// Has the ticket started (its first plan launched)? A launch for it in a run log, or the journal
// moving it past ready-for-dev (the plan written), either one. Returns null, or why it has.
// Only the run's own launches count (A.1: "before the ticket's first plan launch"): a launch about
// the ticket's document (Tess writing it, Vera checking it) comes before the start.
export const RUN_LAUNCH_STEPS = Object.freeze(['plan', 'build', 'fix', 'e2e', 'review', 'qa', 'recheck', 'proofs', 'ship', 'rebase', 'land', 'continue']);
export function startedWhy({ events = [], lines = [], ticket }) {
  const launch = lines.find((l) => l.event === 'agent_run' && l.item === ticket && RUN_LAUNCH_STEPS.includes(l.step));
  if (launch) return `its ${launch.step ?? 'first'} launch ran${launch.ts ? ` at ${String(launch.ts).slice(0, 16).replace('T', ' ')}` : ''}`;
  const moved = events.find((e) => e.type === 'status_written' && e.ticket === ticket && !['draft', 'ready-for-dev'].includes(e.state));
  if (moved) return `it moved to ${moved.state}`;
  if (events.some((e) => e.type === 'approval' && e.kind === 'plan' && e.item === ticket)) return 'its plan was approved';
  return null;
}

// An epic's tickets, by its key: the tickets whose file names it as their epic at the trust root's
// commit ([] when the key isn't an epic, or the docs can't be read).
export function epicTicketKeys({ cwd, env, store, key }) {
  try {
    const trust = snapshot({ cwd, env });
    return epicTickets({ store, trust, config: trustedConfig(trust), epic: key }).map((t) => t.key);
  } catch {
    return [];
  }
}
