import { personalNotify } from '../config/load.js';
import { notify as desktopNotify, pushPhone } from '../os/notify.js';
import { appendEvent } from '../store/journal.js';
import { NOTIFY_KEY } from './notify-text.js';

// Unit 55 (55-22..55-24): one notification on every channel you set ([notify] in your global
// file: `desktop`, default on; `phone`, off unless set), sent by the orchestrator only. Each try
// writes a `notified` journal line (event, channel, ok, the ticket when one); a failure also writes
// `notify_failed` (the channel and one line of why, no URL). Nothing here throws: a notifier that
// is missing or fails, a bad [notify] setting or a journal write that fails never stops a run.
//
// `line`: the one line from notify-text.js (runEndedLine, waitLine, TEST_LINE), already free of
// anything but keys, counts and fixed words. `open`: an optional file:// link (56's report page).
// `settings`: { desktop, phone } when the caller has them; else read from your global file.
// `deps`: { desktop(msg, opts), phone(url, line), platform, home } stand-ins for tests.

// Unit 58i (58i-11): a run paused, a ticket parked.
export const EVENTS = Object.freeze(['run-ended', 'waits', 'test', 'paused', 'parked']);

const whyLine = (why) => String(why ?? 'failed').replace(/[\r\n]+/g, ' ').replace(/[a-z][a-z0-9+.-]*:\/\/\S*/gi, '<link>').replace(/:\/\//g, ' ').trim().slice(0, 200) || 'failed';

function record(store, line) {
  if (!store) return;
  try {
    appendEvent(store, line);
  } catch {
    // a record only, never the run's
  }
}

export async function sendNotification({ store = null, env = process.env, event, ticket = null, line, open = null, settings = null, deps = {} }) {
  const results = [];
  try {
    if (!EVENTS.includes(event) || typeof line !== 'string' || !line.trim()) return { sent: results, skipped: 'nothing to send' };
    let s = settings;
    if (!s) {
      try {
        s = personalNotify(deps.home ?? env.HOME);
      } catch (err) {
        record(store, { type: 'notify_failed', by: 'script', channel: 'desktop', why: whyLine(`[notify] in your global config: ${err.reason ?? err.message}`) });
        return { sent: results, skipped: 'config' };
      }
    }
    const tk = typeof ticket === 'string' && NOTIFY_KEY.test(ticket) ? ticket : null;
    const channels = [];
    if (s.desktop !== false) channels.push(['desktop', async () => (deps.desktop ?? desktopNotify)({ title: 'MIRAI', body: line, open }, { env, ...(deps.platform ? { platform: deps.platform } : {}) })]);
    if (typeof s.phone === 'string' && s.phone) channels.push(['phone', async () => (deps.phone ?? pushPhone)(s.phone, line)]);
    for (const [channel, send] of channels) {
      let r;
      try {
        r = (await send()) ?? { ok: false, why: 'no answer' };
      } catch (err) {
        r = { ok: false, why: err?.message ?? 'failed' };
      }
      record(store, { type: 'notified', by: 'script', event, channel, ok: r.ok === true, ...(tk ? { ticket: tk } : {}) });
      if (r.ok !== true) record(store, { type: 'notify_failed', by: 'script', channel, why: whyLine(r.why) });
      results.push({ channel, ok: r.ok === true, ...(r.ok === true ? {} : { why: whyLine(r.why) }) });
    }
  } catch {
    // never the run's
  }
  return { sent: results };
}
