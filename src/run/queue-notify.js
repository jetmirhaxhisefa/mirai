import { sendNotification } from './notify.js';
import { parkedLine, pausedLine, runEndedLine, waitLine } from './notify-text.js';

// Unit 55 (55-24): the queue run's two notifications, one line each from keys, counts and fixed
// words: a ticket waits for you (gate-plan, gate-qa, needs-you, a park), and the run ended. Sent
// in the background: a slow phone push never holds the run, and nothing here throws.
export function queueNotifier({ store, env, send = sendNotification }) {
  return (e) => {
    let line;
    if (e.event === 'waits') line = waitLine(e);
    // Unit 56 (56-47, K6): the counts as the report has them (landed, MRs open, parked, skipped).
    else if (e.event === 'run-ended') line = runEndedLine({ reason: e.reason, faultCode: e.faultCode ?? null, landed: e.landed, mrs: e.mrs, parked: e.parked, skipped: Array.isArray(e.skipped) ? e.skipped.length : e.skipped, waits: e.waits, short: e.short, ticket: e.stop?.ticket ?? null });
    // Unit 58i (58i-11): a run paused, a ticket parked.
    else if (e.event === 'paused') line = pausedLine(e);
    else if (e.event === 'parked') line = parkedLine(e);
    // F307: a start refused after a waiting run stepped aside for it.
    else if (e.event === 'start-refused' && typeof e.line === 'string') line = e.line.slice(0, 300);
    else return null;
    // Unit 56 (56-46, K2): the report page's file:// link, never part of the shown text.
    const open = typeof e.open === 'string' && e.open.startsWith('file:///') ? e.open : null;
    return Promise.resolve()
      .then(() => send({ store, env, event: e.event, ticket: e.ticket ?? null, line, ...(open ? { open } : {}) }))
      .catch(() => null);
  };
}
