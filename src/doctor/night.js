import { usageCheck } from '../loop/ledger.js';
import { openStore } from '../store/home.js';
import { appendEvent } from '../store/journal.js';
import { runChecks } from './checks.js';
import { GATE_STATES } from './merge-gate.js';
import { runSmoke } from './smoke.js';

// `mirai doctor --night` (unit 47, Scope 2; Jet's decisions 1–3): may a night start? The night
// checks (checks.js, NIGHT_CHECKS), held to what an unattended night needs, then the smoke launch.
// Go only when no night check is red and the smoke launch passed; otherwise no-go, with each reason
// and its fix. Unit 55's night runner calls it and refuses to start on a no-go.
//
// It only refuses: it never starts a red-team run (18a: only your [y/N] does), never repairs,
// and spends no launch when a check already says no-go (the launch would be refused, or unsafe).
// An old usage reading isn't a no-go by itself: the smoke launch reads your usage like any launch,
// and the caps are checked again after it.
//
// `checks`: options for runChecks (the stand-ins tests give it); `smoke`: runSmoke;
// `smokeOptions`: what the smoke launch gets (tests: a stand-in claude).

// Unit 55: `horizonHours` (55-49: run.max_hours for a queue run), `notBlocking` (55-46: ids whose red
// is a note for this start, such as the merge method for a queue with no epic ticket).
// F307: `beforeSmoke`, called once every night check passed and before the smoke launch (a queue
// start asks a waiting run to step aside there, so it gives the run up only when the rest is fine).
export async function doctorNight({ cwd, env, checks = {}, smoke = runSmoke, smokeOptions = {}, now = () => new Date(), record = true, horizonHours = null, notBlocking = [], beforeSmoke = null }) {
  const items = await runChecks({ cwd, env, now, ...checks, mode: 'night', ...(horizonHours ? { horizonHours } : {}) });
  const reason = (i) => ({ id: i.id, title: i.title, detail: i.detail, hint: i.hint ?? null });
  const blocking = items.filter((i) => i.night && i.state === 'red' && !notBlocking.includes(i.id)).map(reason);
  const notes = items.filter((i) => i.night && i.state === 'red' && notBlocking.includes(i.id)).map(reason);
  let s = null;
  if (!blocking.length) {
    if (beforeSmoke) await beforeSmoke();
    s = await smoke({ cwd, env, ...smokeOptions });
    if (!s.pass) blocking.push({ id: 'smoke', title: 'Smoke launch', detail: `the smoke launch failed: ${s.why ?? s.outcome}`, hint: s.hint ?? 'run it by itself to see it again: mirai doctor --smoke; then fix what it names' });
    // The reading the smoke launch took: the caps, as a night checks them.
    const usage = items.find((i) => i.id === 'usage');
    if (usage?.refresh) {
      const c = usageCheck({ env, unattended: true, now: now().getTime() });
      if (!c.go) blocking.push({ id: 'usage', title: usage.title, detail: c.why, hint: c.probe ? 'no fresh usage reading even after the smoke launch: run any launch in your terminal, then mirai doctor --night' : 'wait for the week to reset, or raise usage.week_max in ~/.config/mirai/config.toml' });
    }
  }
  const outcome = blocking.length ? 'no-go' : 'go';
  const result = { outcome, blocking, notes, items, smoke: s ? { pass: s.pass, launch_id: s.launchId, outcome: s.outcome, why: s.why, checks: s.checks } : null };
  if (record) {
    // What's logged (unit 47): MIRAI's line, for unit 55's report. A store that can't take it is
    // already a blocking item (the Store item), never a reason to change the answer.
    try {
      // Unit 54 (56 clash C8): the merge gate's state as of this run's check, a per-run value.
      const gate = items.find((i) => i.id === 'merge-gate')?.gate;
      appendEvent(openStore({ cwd, env }), { type: 'doctor_night', by: 'script', outcome, blocking: [...new Set(blocking.map((b) => b.id))], smoke: s ? (s.pass ? 'pass' : 'fail') : 'not-run', ...(s?.launchId ? { smoke_launch: s.launchId } : {}), ...(GATE_STATES.includes(gate) ? { merge_gate: gate } : {}) });
    } catch (err) {
      result.note = `the journal line wasn't written: ${String(err.message).slice(0, 200)}`;
    }
  }
  return result;
}
