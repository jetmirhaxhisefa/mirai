import { sendNotification } from './notify.js';
import { runEndedLine, waitLine } from './notify-text.js';

// Unit 55 (55-24): the queue run's two notifications, one line each from keys, counts and fixed
// words: a ticket waits for you (gate-plan, gate-qa, needs-you, a park), and the run ended. Sent
// in the background: a slow phone push never holds the run, and nothing here throws.
export function queueNotifier({ store, env, send = sendNotification }) {
  return (e) => {
    let line;
    if (e.event === 'waits') line = waitLine(e);
    else if (e.event === 'run-ended') {
      const opened = (e.waits ?? []).filter((w) => w.kind === 'needs-you' && w.condition).length;
      line = runEndedLine({ reason: e.reason, landed: e.landed, opened, parked: (e.waits ?? []).filter((w) => w.kind === 'parked').length, skipped: Array.isArray(e.skipped) ? e.skipped.length : e.skipped, waits: e.waits });
    } else return null;
    return Promise.resolve()
      .then(() => send({ store, env, event: e.event, ticket: e.ticket ?? null, line }))
      .catch(() => null);
  };
}
