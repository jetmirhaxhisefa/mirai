import { withPersonalRun } from '../config/personal-models.js';
import { usageCheck } from '../loop/ledger.js';
import { readRunState, writeHeartbeat, writeRunState } from '../store/run.js';

// A usage limit inside `mirai run` (unit 28, decision 5; D-18): a 5-hour limit pauses the run and it
// continues by itself after the reset; a weekly limit stops it. Every limit is your config's:
// `run.on_limit` ("wait" | "stop"), `run.max_wait_minutes` (300), and the run's deadline (unit 55,
// 55-37: `run.max_hours` from the run's start; no time-of-day rule).
// The cut launch's round was given back by the loop guard (unit 20); the same step runs again.

export const MAX_WAIT_DEFAULT = 300;
// After the reset, a minute's grace: the limit lifts on the server's clock, not ours.
export const RESET_GRACE_MS = 60_000;
const BEAT_MS = 30_000;

export const defaultSleep = (ms, signal) => new Promise((done) => {
  const t = setTimeout(done, ms);
  signal?.addEventListener?.('abort', () => {
    clearTimeout(t);
    done();
  }, { once: true });
});

// The words of the run's deadline (run.max_hours), for a stop's why.
export const DEADLINE_WORDS = "the run's run.max_hours";

const local = (d) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const span = (ms) => {
  const min = Math.max(1, Math.round(ms / 60_000));
  return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`;
};

// Decides and, when it's a wait, waits. Returns { stop } or { resumed: true }.
// Unit 52 (52-15; design/01 §8, step 2): a 5-hour limit whose reset time Claude Code didn't give
// is waited out by probing: one usage launch (`probe`) every 30 minutes, within
// run.max_wait_minutes and the run's deadline; the first probe that isn't a usage limit resumes.
export const PROBE_EVERY_MS = 30 * 60_000;

// `deadline`: the run's end in ms (run.max_hours), or null.
export async function waitForReset({ store, runId, ticket, step, line, config: given, signal = null, now = () => new Date(), sleep = defaultSleep, say = () => {}, env = null, probe = null, deadline = null }) {
  // F277: your personal file's run settings (run.on_limit, run.max_wait_minutes) on top of main's.
  const config = withPersonalRun(given, store);
  const window = line?.limit_window ?? null;
  const resetsAt = line?.resets_at ? Date.parse(line.resets_at) : NaN;
  const resume = 'continue: mirai resume';
  const until = Number.isFinite(resetsAt) ? ` (it resets at ${local(new Date(resetsAt))})` : '';
  if (window !== 'five_hour') return { stop: { kind: 'limit', why: `your ${window === 'seven_day' ? 'weekly' : 'usage'} limit was reached${until}`, next: `after the reset: ${resume}` } };
  if ((config.run?.on_limit ?? 'wait') === 'stop') return { stop: { kind: 'limit', why: `your 5-hour usage limit was reached${until}; run.on_limit is "stop"`, next: `after the reset: ${resume}` } };
  if (!Number.isFinite(resetsAt)) {
    if (!probe) return { stop: { kind: 'limit', why: 'your 5-hour usage limit was reached, and Claude Code didn\'t say when it resets', next: resume } };
    return await probeUntilReset({ store, runId, ticket, step, config, signal, now, sleep, say, probe, resume, deadline });
  }
  const t0 = now();
  const wake = resetsAt + RESET_GRACE_MS;
  const waitMs = wake - t0.getTime();
  const maxMin = config.run?.max_wait_minutes ?? MAX_WAIT_DEFAULT;
  if (waitMs > maxMin * 60_000) return { stop: { kind: 'limit', why: `your 5-hour usage limit resets in ${span(waitMs)}${until}, longer than run.max_wait_minutes (${maxMin})`, next: `after the reset: ${resume}` } };
  if (Number.isFinite(deadline) && wake > deadline) return { stop: { kind: 'limit', code: 'max-hours', why: `your 5-hour usage limit resets after ${DEADLINE_WORDS} (${config.run?.max_hours ?? '?'} h)${until}`, next: `after the reset: ${resume}` } };
  writeRunState(store, 'paused', { ticket, step });
  say({ type: 'paused', until: new Date(resetsAt).toISOString(), line: `paused: usage limit until ${local(new Date(resetsAt))} (in ${span(waitMs)}). Ctrl-C stops; mirai resume continues later` });
  // The wait, in short sleeps: the heartbeat stays fresh, so `mirai status` shows a live, paused run.
  while (now().getTime() < wake) {
    if (signal?.aborted) {
      writeRunState(store, 'stopped', { ticket, step });
      return { stop: { kind: 'interrupted', why: 'stopped by you while paused for the usage limit', next: `after ${local(new Date(resetsAt))}: ${resume}`, already: true } };
    }
    try {
      writeHeartbeat(store, { runId, ticket, step, progress: `paused: usage limit until ${local(new Date(resetsAt))}` });
    } catch {
      // a status detail
    }
    await sleep(Math.min(BEAT_MS, Math.max(0, wake - now().getTime())), signal);
  }
  if (readRunState(store)?.state === 'paused') writeRunState(store, 'running', { ticket, step });
  // The caps again before going on: the window reset, the week may not have.
  if (env) {
    const u = usageCheck({ env, unattended: false, store, ticket });
    if (!u.go) return { stop: { kind: 'limit', why: u.why ?? 'your usage caps', next: resume, ...(u.cap ? { code: `usage-${u.cap}` } : {}), ...(u.numbers && Object.keys(u.numbers).length ? { usage: u.numbers } : {}) } };
  }
  say({ type: 'resumed', line: `the usage limit reset: ${step} again` });
  return { resumed: true };
}

// The wait without a reset time: a probe every 30 minutes until one isn't a usage limit.
async function probeUntilReset({ store, runId, ticket, step, config, signal, now, sleep, say, probe, resume, deadline = null }) {
  const t0 = now().getTime();
  const maxMin = config.run?.max_wait_minutes ?? MAX_WAIT_DEFAULT;
  const by = Number.isFinite(deadline) ? deadline : Infinity;
  const stopAt = Math.min(t0 + maxMin * 60_000, by);
  writeRunState(store, 'paused', { ticket, step });
  say({ type: 'paused', line: `paused: usage limit, and Claude Code didn't say when it resets: checking every 30 min (one small launch). Ctrl-C stops; mirai resume continues later` });
  for (let next = t0 + PROBE_EVERY_MS; ; next += PROBE_EVERY_MS) {
    if (next > stopAt) {
      if (readRunState(store)?.state === 'paused') writeRunState(store, 'stopped', { ticket, step });
      const why = next > by ? `the next check would be after ${DEADLINE_WORDS} (${config.run?.max_hours ?? '?'} h)` : `longer than run.max_wait_minutes (${maxMin})`;
      return { stop: { kind: 'limit', ...(next > by ? { code: 'max-hours' } : {}), why: `your 5-hour usage limit was reached, Claude Code didn't say when it resets, and ${why}`, next: resume, already: true } };
    }
    while (now().getTime() < next) {
      if (signal?.aborted) {
        writeRunState(store, 'stopped', { ticket, step });
        return { stop: { kind: 'interrupted', why: 'stopped by you while paused for the usage limit', next: resume, already: true } };
      }
      try {
        writeHeartbeat(store, { runId, ticket, step, progress: 'paused: usage limit, checking every 30 min' });
      } catch {
        // a status detail
      }
      await sleep(Math.min(BEAT_MS, Math.max(0, next - now().getTime())), signal);
    }
    let p;
    try {
      p = await probe();
    } catch {
      p = { outcome: 'usage-limit' };
    }
    if (p?.outcome !== 'usage-limit') {
      if (readRunState(store)?.state === 'paused') writeRunState(store, 'running', { ticket, step });
      say({ type: 'resumed', line: `the usage limit lifted: ${step} again` });
      return { resumed: true };
    }
  }
}
