import { test } from 'node:test';
import { reportModel } from '../../src/reports/model.js';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { withSeq } from '../../src/store/journal.js';

import { readRunLog } from '../../src/store/run-log.js';
import { readRunState, requestStepAside, startRun, takeStepAside, writeRunState } from '../../src/store/run.js';
import { acquireRunLock, runLockHolder } from '../../src/store/global.js';
import { readTicketStatus } from '../../src/store/tickets.js';
import { PreflightError } from '../../src/doctor/preflight.js';
import { approveAll, approvePlan, bkt60, dockerDown, planWaits, runBkt60 } from '../helpers/bkt60.js';

// Unit 58i (58i-3, 58i-4, 58i-5, 58i-9, 58i-10, 58i-11): the queue run by scope, on BKT-60's shape
// (test/helpers/bkt60.js: 19 tickets in a real store, stub steps, no tokens).

const linesOf = (f, r, event) => readRunLog(f.store, r.runId).lines.filter((l) => l.event === event);
const state = (f, t) => readTicketStatus(f.store, t)?.status ?? null;
const blocked = (f) => Object.fromEntries(['BKT-61', 'BKT-62', 'BKT-63', 'BKT-64', 'BKT-65', 'BKT-66', 'BKT-67', 'BKT-68', 'BKT-69', 'BKT-70', 'BKT-71', 'BKT-72', 'BKT-73', 'BKT-74', 'BKT-75', 'BKT-76', 'BKT-77', 'BKT-78', 'BKT-79'].filter((t) => state(f, t)?.state === 'blocked').map((t) => [t, state(f, t).park_reason]));

test('58i-3: Docker down at a preflight: the run is paused, nothing parked; Docker back: the same ticket goes on, no command', { timeout: 120_000 }, async () => {
  const f = await bkt60();
  let preflights = 0;
  let rechecks = 0;
  const { r, seen, states, notified } = await runBkt60(f, {
    idleWait: false,
    preflight: async () => {
      if (++preflights === 1) throw dockerDown();
    },
    // Down for the 60 s check and the breaker's; back at the pause's first 2-minute check.
    recheck: async () => (++rechecks <= 1 ? { ok: false, fault: { code: 'docker-down', why: 'Docker Desktop isn\'t running' } } : { ok: true, line: 'Docker answers' }),
  });
  assert.ok(states.includes('paused'), 'the run was paused while it waited for Docker');
  const p = linesOf(f, r, 'run_paused');
  assert.deepEqual(p.map((l) => [l.code, l.scope, l.resumes]), [['docker-down', 'run', 'auto']]);
  const back = linesOf(f, r, 'run_resumed');
  assert.equal(back.length, 1);
  assert.equal(back[0].who, 'mirai');
  assert.ok(Number.isInteger(back[0].minutes) && back[0].minutes >= 2, JSON.stringify(back[0]));
  assert.deepEqual(blocked(f), {}, 'nothing parked');
  assert.equal(seen.plan[0], 'BKT-61', 'the same ticket went on after the pause');
  assert.ok(notified.some((e) => e.event === 'paused' && e.reason === 'docker-down' && e.cause === 'docker'));
});

test('58i-3: a stale red team pauses the run for a command: it says the command, parks nothing, and ends resumable', { timeout: 120_000 }, async () => {
  const f = await bkt60();
  const stale = new PreflightError('red team', { hint: 'mirai redteam run --kept', items: [{ id: 'redteam', title: 'Red team', state: 'red', night: true, detail: 'the red team is stale (changed: framework)' }] });
  const { r, notified } = await runBkt60(f, { idleWait: false, preflight: async () => { throw stale; } });
  assert.equal(r.outcome, 'stopped');
  assert.equal(r.stopReason, 'redteam-stale');
  assert.deepEqual(linesOf(f, r, 'run_paused').map((l) => [l.code, l.resumes]), [['redteam-stale', 'manual']]);
  assert.deepEqual(blocked(f), {});
  assert.equal(readRunState(f.store).state, 'stopped');
  assert.ok(notified.some((e) => e.event === 'paused' && e.manual === true));
});

test('58i-4: BKT-72 refused for itself parks with its own code; 73, 74, 75, 77, 78 wait; 76 and 79 still land', { timeout: 120_000 }, async () => {
  const f = await bkt60();
  const { r, seen, notified } = await runBkt60(f, { forced: { 'BKT-72': 'inputs-too-large' }, you: approveAll });
  assert.deepEqual(blocked(f), { 'BKT-72': 'refused' });
  assert.match(state(f, 'BKT-72').note, /inputs-too-large/);
  for (const t of ['BKT-73', 'BKT-74', 'BKT-75', 'BKT-77', 'BKT-78']) {
    assert.equal(state(f, t).state, 'ready-for-dev', `${t} waits`);
    assert.ok(!seen.plan.includes(t), `${t} never started`);
  }
  for (const t of ['BKT-76', 'BKT-79', 'BKT-62', 'BKT-71']) assert.ok(seen.build.includes(t), `${t} landed`);
  const park = linesOf(f, r, 'queue_park');
  assert.deepEqual(park.map((l) => [l.ticket, l.reason, l.code, l.scope, l.known]), [['BKT-72', 'refused', 'inputs-too-large', 'ticket', 'known']]);
  const n = notified.find((e) => e.event === 'parked');
  assert.deepEqual([n.ticket, n.reason, n.waiting], ['BKT-72', 'inputs-too-large', 5]);
  // Only waits left (the park and its chain): the run waits for you, then ends `waiting` at run.idle_hours.
  assert.equal(r.stopReason, 'waiting');
  assert.deepEqual(readRunState(f.store).queue, { names: ['BKT-60'] }, 'the queue is kept');
});

test('58i-5: an unknown stop parks its ticket (unknown, the code kept); the ticket tried next ends otherwise: the run goes on', { timeout: 120_000 }, async () => {
  const f = await bkt60();
  const { r, seen } = await runBkt60(f, { forced: { 'BKT-67': 'mystery-one' }, you: approveAll });
  assert.deepEqual(blocked(f), { 'BKT-67': 'unknown' });
  assert.match(state(f, 'BKT-67').note, /mystery-one/);
  const probes = linesOf(f, r, 'unknown_probe');
  assert.equal(probes.length, 1);
  assert.deepEqual([probes[0].parked, probes[0].result], ['BKT-67', 'other']);
  assert.notEqual(probes[0].tried, 'BKT-67');
  assert.ok(['BKT-72', 'BKT-73', 'BKT-74', 'BKT-78', 'BKT-79'].every((t) => seen.build.includes(t)), 'the run went on');
  assert.deepEqual(linesOf(f, r, 'queue_park').map((l) => [l.ticket, l.reason, l.code, l.known]), [['BKT-67', 'unknown', 'mystery-one', 'unknown']]);
});

test('58i-5: the same unknown stop again: that ticket keeps its state and the run pauses for you (manual resume)', { timeout: 120_000 }, async () => {
  const f = await bkt60();
  // The second and the third plan after BKT-61's meet the same unknown stop.
  const forced = (ticket, n) => (n === 1 || n === 2 ? 'mystery-two' : null);
  const { r, seen } = await runBkt60(f, { forced, you: approveAll });
  const [first, second] = [seen.plan[1], seen.plan[2]];
  assert.equal(state(f, first).park_reason, 'unknown');
  assert.equal(state(f, second).state, 'ready-for-dev', 'the second keeps its state');
  const probes = linesOf(f, r, 'unknown_probe');
  assert.deepEqual(probes.map((l) => [l.parked, l.tried, l.result]), [[first, second, 'same']]);
  assert.equal(r.outcome, 'stopped');
  assert.equal(r.stopReason, 'paused-out');
  assert.equal(readRunState(f.store).state, 'stopped');
  const fin = linesOf(f, r, 'run_finished').at(-1);
  assert.deepEqual([fin.stop_reason, fin.stop_code, fin.stop_scope], ['paused-out', 'mystery-two', 'unknown']);
  assert.ok(fin.stop_next.includes('mirai resume'));
  assert.equal(seen.plan.length, 3, 'nothing ran after the pause');
  // 58i-1: mirai report prints from the same record: its scope, and the way on.
  const m = await reportModel({ cwd: f.root, env: f.env, runId: r.runId, redTeam: null, team: () => null, week: () => null, partial: false });
  assert.equal(m.rest.stop.scope, 'unknown');
  assert.match(m.rest.stop.step, /mirai resume/);
  assert.ok(m.header.lines.some((l) => /\(unknown\)/.test(l)), m.header.lines.join(" / "));
});

test('58i-9: BKT-61\'s plan waits; after its approval the run goes on to BKT-62 with no second command, within 30 s', { timeout: 120_000 }, async () => {
  const f = await bkt60();
  let approvedAt = null;
  const { r, seen, states, events } = await runBkt60(f, {
    you: ({ store, state: s, marks, approve, clock: now }) => {
      if (s === 'waiting' && planWaits(store, 'BKT-61', marks)) {
        approve('BKT-61');
        approvedAt = now;
      }
    },
  });
  assert.ok(states.includes('waiting'));
  const waiting = linesOf(f, r, 'queue_waiting');
  assert.deepEqual([waiting[0].waits, waiting[0].plans], [1, 1]);
  const woke = linesOf(f, r, 'queue_woke')[0];
  assert.deepEqual([woke.ticket, woke.woke_by], ['BKT-61', 'approval']);
  // The fake clock's (a run log line's ts is the wall clock): the run said it goes on within 30 s.
  const resumed = events.find((e) => e.type === 'resumed');
  assert.ok(resumed && Number.isFinite(approvedAt), 'the run said it goes on');
  assert.ok(resumed.at >= approvedAt && resumed.at - approvedAt <= 30_000, `picked up within 30 s (${resumed.at - approvedAt} ms)`);
  assert.ok(seen.build.includes('BKT-61') && seen.plan.includes('BKT-62'), 'it went on to BKT-62');
  assert.equal(new Set(readRunLog(f.store, r.runId).lines.filter((l) => l.event === 'run_started').map((l) => l.run_id)).size, 1, 'one run');
});

test('58i-9: with nothing ready and only waits left, the run ends `waiting` at run.idle_hours, the queue kept; a run you start meanwhile sets it aside', { timeout: 120_000 }, async () => {
  const f = await bkt60();
  const { r, clock, started } = await runBkt60(f, {});
  assert.equal(r.stopReason, 'waiting');
  assert.equal(readRunState(f.store).state, 'stopped');
  const idle = clock() - started;
  assert.ok(idle >= 24 * 3_600_000 && idle < 25 * 3_600_000, `run.idle_hours (24) by default (${idle} ms)`);
  // A second run asks the waiting one to step aside: it ends `waiting`, set aside by that run.
  const g = await bkt60();
  let asked = false;
  const s = await runBkt60(g, {
    you: ({ state: st }) => {
      if (st === 'waiting' && !asked) {
        requestStepAside(g.store, 'r-20261222-210000-abcd');
        asked = true;
      }
    },
  });
  assert.equal(s.r.stopReason, 'waiting');
  assert.deepEqual(linesOf(g, s.r, 'run_set_aside').map((l) => l.set_aside_by), ['r-20261222-210000-abcd']);
});

// F307 (58i rehearsal, 2026-12-24 14:00): the start's own checks (the unattended preflight and its
// smoke launch, which takes the run lock) ran before the waiting run was asked to step aside, so
// the smoke launch found the lock held and the start was refused. The ask now comes once the night
// checks pass, just before the smoke launch (doctorNight's beforeSmoke).
const waitingRun = (f) => {
  const old = 'r-20261224-130138-d7f6';
  startRun(f.store, { runId: old, preset: 'autonomous', queue: { names: ['BKT-60'] } });
  writeRunState(f.store, 'waiting');
  return { old, held: acquireRunLock(f.store, old, f.env) };
};
// The waiting run: it takes the request at its next poll and lets go of the lock.
const yields = (f, held) => () => {
  if (takeStepAside(f.store)) held.release();
};

test('F307: a run waiting in this repo is asked to step aside before the smoke launch, so the lock is free for it', { timeout: 120_000 }, async () => {
  const f = await bkt60();
  const { held } = waitingRun(f);
  let atSmoke = 'not reached';
  const stop = new Error('stop after the smoke launch');
  try {
    await assert.rejects(runBkt60(f, {
      you: yields(f, held),
      extra: {
        check: async ({ beforeSmoke }) => {
          await beforeSmoke();
          atSmoke = runLockHolder(f.env)?.run_id ?? 'free';
          throw stop;
        },
      },
    }), (e) => e === stop);
  } finally {
    held.release();
  }
  assert.equal(atSmoke, 'free', 'the lock was free when the smoke launch ran');
});

test('F307: a start refused after the waiting run stepped aside says so (nothing runs now) and the one command to start again, in the refusal and a notification', { timeout: 120_000 }, async () => {
  const f = await bkt60();
  const { old, held } = waitingRun(f);
  const sent = [];
  try {
    await assert.rejects(runBkt60(f, {
      you: yields(f, held),
      extra: {
        notify: (e) => sent.push(e),
        check: async ({ beforeSmoke }) => {
          await beforeSmoke();
          throw Object.assign(new Error('the unattended run didn\'t start: Smoke launch: the smoke launch failed: it timed out'), { code: 'unattended-preflight', hint: 'mirai doctor --smoke' });
        },
      },
    }), (e) => {
      assert.match(e.message, new RegExp(`the run ${old} that waited was set aside for this start, so nothing runs now`));
      assert.match(e.message, /start again: mirai run BKT-60/);
      assert.equal(e.hint, 'mirai run BKT-60');
      return true;
    });
  } finally {
    held.release();
  }
  const n = sent.filter((e) => e.event === 'start-refused');
  assert.equal(n.length, 1);
  assert.match(n[0].line, /set aside.*nothing runs now.*mirai run BKT-60/);
});

test('F307: a red Docker check refuses the start and leaves the waiting run alone (not asked, still holds the lock)', { timeout: 120_000 }, async () => {
  const f = await bkt60();
  const { old, held } = waitingRun(f);
  const docker = Object.assign(new Error('the unattended run didn\'t start: Docker disk: Docker didn\'t answer'), { code: 'unattended-preflight', hint: 'start Docker Desktop' });
  try {
    await assert.rejects(runBkt60(f, {
      you: yields(f, held),
      // doctorNight returns no-go before beforeSmoke on a red check (night.test "F307").
      extra: { check: async () => { throw docker; } },
    }), (e) => e === docker && !/set aside/.test(e.message));
    assert.equal(runLockHolder(f.env)?.run_id, old, 'the waiting run still holds the lock');
    assert.equal(takeStepAside(f.store), null, 'it was never asked');
  } finally {
    held.release();
  }
});

test('58i-10: BKT-68 and BKT-70 wait together: one block, one command; after the batch the run goes on', { timeout: 120_000 }, async () => {
  const f = await bkt60();
  const { r, seen, events, notified } = await runBkt60(f, {
    forced: { 'BKT-72': 'inputs-too-large' },
    you: ({ store, state: s, marks, approve }) => {
      if (s !== 'waiting') return;
      if (planWaits(store, 'BKT-61', marks)) approve('BKT-61');
      else if (planWaits(store, 'BKT-68', marks) && planWaits(store, 'BKT-70', marks)) {
        approve('BKT-68');
        approve('BKT-70');
      }
    },
  });
  const sit = events.filter((e) => e.type === 'sitting');
  assert.equal(sit.length, 1, 'one block');
  assert.deepEqual(sit[0].plans.map((p) => p.ticket).sort(), ['BKT-68', 'BKT-70']);
  for (const p of sit[0].plans) {
    assert.equal(p.risk, 'high');
    assert.ok(p.why.includes('high risk'), JSON.stringify(p));
    assert.ok(Array.isArray(p.declared));
  }
  assert.equal((sit[0].line.match(/mirai inbox/g) ?? []).length, 1, sit[0].line);
  assert.match(sit[0].line, /BKT-68/);
  assert.match(sit[0].line, /BKT-70/);
  assert.ok(linesOf(f, r, 'queue_waiting').some((l) => l.plans === 2));
  assert.ok(seen.build.includes('BKT-69') && seen.build.includes('BKT-71'), 'after the batch the run went on');
  // The second plan's notification says how many wait.
  const waits = notified.filter((e) => e.event === 'waits' && e.kind === 'gate-plan');
  assert.ok(waits.some((e) => e.plans === 2), JSON.stringify(waits.map((e) => [e.ticket, e.plans])));
});

test('58i-10: the session run end shows one sitting block for two waiting plans, with one command (mirai inbox)', async () => {
  const { sessionQueueEnd } = await import('../../src/cli/commands/run.js');
  const r = { runId: 'r-20261222-200000-aaaa', outcome: 'finished', stopReason: 'nothing-ready', tickets: {}, skipped: [], waits: [{ ticket: 'BKT-68', kind: 'gate-plan', reasons: ['high-risk'] }, { ticket: 'BKT-70', kind: 'gate-plan', reasons: ['high-risk'] }, { ticket: 'BKT-72', kind: 'park' }], sitting: { plans: [{ ticket: 'BKT-68', risk: 'high', why: 'high risk', declared: [] }, { ticket: 'BKT-70', risk: 'high', why: 'high risk', declared: [] }], line: '2 plans wait for your approval, one sitting:\n  BKT-68 (risk high): high risk; declares nothing\n  BKT-70 (risk high): high risk; declares nothing\nin your terminal: mirai inbox' } };
  const end = sessionQueueEnd(r, null, null);
  const commands = end.you.map((y) => y.command);
  assert.deepEqual(commands.filter((c) => c === 'mirai inbox'), ['mirai inbox'], 'one command for the plans');
  assert.ok(!commands.some((c) => /approve BKT-(68|70) --plan/.test(c)), 'no per-plan approve');
  assert.ok(commands.includes('mirai show BKT-72'), 'the park keeps its own');
  assert.match(end.sitting, /^2 plans wait for your approval, one sitting:/);
});

// F277 (58i rehearsal, 2026-12-23): `[run] idle_hours = 1` in the personal file (store/
// config.user.toml, which docs/config.md lists for run.idle_hours) was never read: the probe's
// waiting run waited 10 h instead of 1.
test('F277: your personal file\'s run.idle_hours ends a waiting run at that time, not main\'s 24 h', { timeout: 120_000 }, async () => {
  const { writeFileSync } = await import('node:fs');
  const { personalFileOf, personalRun } = await import('../../src/config/personal-models.js');
  const f = await bkt60();
  writeFileSync(personalFileOf(f.store), 'schema_version = 1\n\n[run]\nidle_hours = 2\n', { mode: 0o600 });
  assert.deepEqual(personalRun(f.store), { idle_hours: 2 });
  const { r, clock, started } = await runBkt60(f, {});
  assert.equal(r.stopReason, 'waiting');
  const idle = clock() - started;
  assert.ok(idle >= 2 * 3_600_000 && idle < 3 * 3_600_000, `your run.idle_hours (2) (${idle} ms)`);
  writeFileSync(personalFileOf(f.store), 'schema_version = 1\n\n[run]\nidle_hours = 0\n', { mode: 0o600 });
  assert.throws(() => personalRun(f.store), /run\.idle_hours = 0 is out of range/);
});

// F288 (the 58i rehearsal, 2026-12-24): SAMPLE-604, 606 and 612's plans were approved while the run
// built SAMPLE-619; an approval keeps the status seq, so the run kept them as "ran" and, with other
// waits left, waited for a change that had already come. The run never built them.
test('F288: a plan approved while the run builds another ticket is built in the same run, with no second command', { timeout: 120_000 }, async () => {
  const f = await bkt60({ keys: ['BKT-61', 'BKT-68', 'BKT-69', 'BKT-72'] });
  let whileBusy = null;
  const { seen } = await runBkt60(f, {
    you: ({ store, marks, state, approve }) => {
      if (state === 'waiting' && planWaits(store, 'BKT-61', marks)) approve('BKT-61');
    },
    onBuild: (ticket, store) => {
      if (ticket !== 'BKT-68' && planWaits(store, 'BKT-68', {}) && !whileBusy) {
        approvePlan(f, 'BKT-68');
        whileBusy = ticket;
      }
    },
  });
  assert.ok(whileBusy, `BKT-68's plan was approved while ${whileBusy ?? 'another ticket'} built (plans: ${seen.plan.join(', ')}; builds: ${seen.build.join(', ')})`);
  assert.ok(seen.build.includes('BKT-68'), `BKT-68 built after its approval: builds ${seen.build.join(', ')}`);
  assert.ok(seen.build.includes('BKT-69'), `and BKT-69 after it: builds ${seen.build.join(', ')}`);
});

// F288's second case: the only thing left is that approved plan (no other wait): the run builds it
// rather than ending (before the fix, pendingWaits saw no wait and the run ended).
test('F288: when the only wait left is a plan approved while the run was busy, the run builds it instead of ending', { timeout: 120_000 }, async () => {
  const f = await bkt60({ keys: ['BKT-61', 'BKT-68', 'BKT-72'] });
  let whileBusy = null;
  const { r, seen } = await runBkt60(f, {
    you: ({ store, marks, state, approve }) => {
      if (state === 'waiting' && planWaits(store, 'BKT-61', marks)) approve('BKT-61');
    },
    onBuild: (ticket, store) => {
      if (ticket !== 'BKT-68' && planWaits(store, 'BKT-68', {}) && !whileBusy) {
        approvePlan(f, 'BKT-68');
        whileBusy = ticket;
      }
    },
  });
  assert.ok(whileBusy, `BKT-68's plan was approved during another build (plans: ${seen.plan.join(', ')}; builds: ${seen.build.join(', ')})`);
  assert.deepEqual([...seen.build].sort(), ['BKT-61', 'BKT-68', 'BKT-72'], 'all three built in the one run');
  // F353: they waited and finished in this run, so its end names none of them as left over.
  assert.equal(linesOf(f, r, 'run_finished')[0].stop_why, 'nothing more is ready: every ticket of the queue ended');
  assert.deepEqual([linesOf(f, r, 'run_finished')[0].waits, r.waits], [0, []], 'nor its count, its report and its notification');
});

// F288's bound (the hang of f46c6fc6): a gate that keeps stopping although nextStep says it doesn't
// wait, with your approval recorded after its first stop. It is asked again once for that approval,
// then its second stop waits as any wait: the run ends, no loop (the plan step ran twice).
test('F288: a gate that stops again after its one re-ask waits as any wait: bounded picks, no loop', { timeout: 120_000 }, async () => {
  const f = await bkt60({ keys: ['BKT-61', 'BKT-62'] });
  const { appendEvent } = await import('../../src/store/journal.js');
  const { STEPS } = await import('../../src/run/drive.js');
  const { driveQueue } = await import('../../src/run/queue.js');
  const seen = { plan: [], build: [] };
  const base = (await import('../helpers/bkt60.js')).stubSteps(f, seen);
  let plans61 = 0;
  const steps = {
    ...base,
    async runPlan(o) {
      if (o.ticket === 'BKT-61') {
        plans61 += 1;
        if (plans61 > 5) throw new Error('looped: BKT-61 planned more than 5 times');
        // No plan written: nextStep says "plan", not a wait (as end-words' stand-in plan step).
        return { outcome: 'waiting', path: null, gate: { gate: 'human', why: [], waits: [] } };
      }
      // While BKT-62 plans: your approval of a BKT-61 plan, after BKT-61's first stop.
      appendEvent(f.store, { type: 'approval', by: 'human', item: 'BKT-61', kind: 'plan', path: 'tickets/BKT-61/plan.md', content_hash: `sha256:${'a'.repeat(64)}`, decision: 'accepted', answered_after_s: 1 }, { signer: f.signer });
      return base.runPlan(o);
    },
  };
  const order = ['BKT-61', 'BKT-62'];
  const r = await driveQueue({
    cwd: f.root, env: f.env, queue: { names: ['BKT-60'] }, idleWait: false,
    next: ({ exclude = new Set() } = {}) => {
      const t = order.find((k) => !exclude.has(k));
      return t ? { ticket: t, why: 'stand-in', epic: 'BKT-60' } : null;
    },
    steps: { ...STEPS, ...steps, probeUsage: null, writeRunReport: null, recordBaseline: async () => ({ baseline: { complete: true } }) },
    usage: () => ({ go: true }), preflight: async () => {}, recheck: async () => ({ ok: true }), power: () => ({ source: 'ac', percent: 100 }), wake: () => null, caffeinate: () => ({ stop: () => {}, note: null }), notify: () => null, sleep: async () => { await new Promise((res) => setImmediate(res)); },
  });
  assert.ok(r, 'the run ended');
  assert.equal(plans61, 2, `BKT-61's plan step: once, then once more for your approval, then a wait (ran ${plans61})`);
  assert.ok(seen.build.includes('BKT-62'));
});

// F288's rule for every gate of yours: plan and QA by your approval after the wait began; proofs
// (mirai gate record commits them on the branch, no status move) by the branch head moving.
test('F288: answeredSince: plan and QA approvals after the wait, proofs by a new head; nothing older, rejected or unchanged', async () => {
  const { answeredSince } = await import('../../src/run/queue.js');
  const ev = (seq, kind, extra = {}) => ({ type: 'approval', item: 'BKT-61', kind, decision: 'accepted', content_hash: `sha256:${String(seq).padStart(64, '0')}`, seq, ...extra });
  assert.equal(answeredSince({ ticket: 'BKT-61', kind: 'gate-plan', seq: 10 }, { events: [ev(5, 'plan')] }), null, 'an approval before the wait');
  assert.match(answeredSince({ ticket: 'BKT-61', kind: 'gate-plan', seq: 10 }, { events: [ev(5, 'plan'), ev(12, 'plan')] }), /^BKT-61:gate-plan:sha256:0+12$/);
  assert.equal(answeredSince({ ticket: 'BKT-61', kind: 'gate-plan', seq: 10 }, { events: [ev(12, 'plan', { decision: 'rejected' })] }), null, 'a rejection');
  assert.equal(answeredSince({ ticket: 'BKT-61', kind: 'gate-plan', seq: 10 }, { events: [ev(12, 'qa')] }), null, 'another gate\'s approval');
  assert.match(answeredSince({ ticket: 'BKT-61', kind: 'gate-qa', seq: 10 }, { events: [ev(12, 'qa')] }), /^BKT-61:gate-qa:/);
  assert.equal(answeredSince({ ticket: 'BKT-61', kind: 'gate-proofs', head: 'a'.repeat(40) }, { headNow: 'a'.repeat(40) }), null, 'no proofs committed yet');
  assert.equal(answeredSince({ ticket: 'BKT-61', kind: 'gate-proofs', head: 'a'.repeat(40) }, { headNow: 'b'.repeat(40) }), `BKT-61:gate-proofs:${'b'.repeat(40)}`);
  assert.equal(answeredSince({ ticket: 'BKT-61', kind: 'gate-proofs', head: null }, { headNow: 'b'.repeat(40) }), null, 'no head known at the wait');
});

// F298 (58i rehearsal, SAMPLE-605, 08:58): one ticket's step left uncommitted changes, the next
// ticket refused the dirty tree, and the whole epic stopped. The queue's net keeps what this
// ticket's own launches wrote (their agent_tools lines) as its patch, puts those files back and goes
// on; anything else (an edit from outside during the ticket's steps) is never touched.
const launchWrote = (store, ticket, files) => withSeq(store, ({ take, runLine }) => runLine(readRunState(store).run_id, take(), { item: ticket, event: 'agent_tools', launch_id: `20261222200000-stub${ticket.slice(-2)}`, calls: files.map((target, i) => ({ i: i + 1, tool: i % 2 ? 'Edit' : 'Write', target })) }));

test('F298: files a ticket\'s own launch wrote and left are kept as its patch, put back, and the run goes on', { timeout: 120_000 }, async () => {
  const f = await bkt60();
  const onBuild = (ticket, store) => {
    if (ticket !== 'BKT-62') return;
    writeFileSync(join(store.checkout, 'left-by-the-step.txt'), 'half-done work\n');
    launchWrote(store, ticket, ['left-by-the-step.txt']);
  };
  const { r, seen } = await runBkt60(f, { onBuild, you: approveAll });
  const i = seen.build.indexOf('BKT-62');
  assert.ok(i >= 0 && seen.build.length > i + 1, 'the run went on past BKT-62');
  assert.equal(existsSync(join(f.root, 'left-by-the-step.txt')), false, 'the file put back');
  const cut = linesOf(f, r, 'cut_short').filter((l) => l.ticket === 'BKT-62');
  assert.equal(cut.length, 1);
  assert.equal(cut[0].cause, 'left-by-step');
  assert.match(readFileSync(join(f.store.dir, cut[0].patch), 'utf8'), /half-done work/, 'the work is kept');
  assert.ok(!linesOf(f, r, 'run_paused').some((l) => l.code === 'dirty-tree'), 'no dirty-tree stop');
});

// The side that must not break: an edit from outside during a ticket's steps (no launch of it wrote
// the file) is never cleaned or moved; the run stops on dirty-tree as before. With a file the launch
// did write beside it, only that one is kept.
test('F298: an edit from outside during a ticket\'s steps is never touched; the run stops on dirty-tree', { timeout: 120_000 }, async () => {
  const f = await bkt60();
  const onBuild = (ticket, store) => {
    if (ticket !== 'BKT-62') return;
    writeFileSync(join(store.checkout, 'my-own-work.txt'), 'the developer\'s own edit\n');
    writeFileSync(join(store.checkout, 'left-by-the-step.txt'), 'half-done work\n');
    launchWrote(store, ticket, ['left-by-the-step.txt']);
  };
  const { r, seen } = await runBkt60(f, { onBuild, you: approveAll });
  assert.equal(readFileSync(join(f.root, 'my-own-work.txt'), 'utf8'), 'the developer\'s own edit\n', 'never cleaned');
  assert.equal(existsSync(join(f.root, 'left-by-the-step.txt')), false, 'the launch\'s own file is kept and put back');
  const cut = linesOf(f, r, 'cut_short');
  assert.equal(cut.length, 1);
  assert.doesNotMatch(readFileSync(join(f.store.dir, cut[0].patch), 'utf8'), /own edit/, 'your edit isn\'t in MIRAI\'s patch');
  assert.equal(seen.build.at(-1), 'BKT-62', 'nothing built after it on a tree that isn\'t clean');
  assert.ok(linesOf(f, r, 'run_paused').some((l) => l.code === 'dirty-tree') || /dirty-tree|uncommitted/.test(JSON.stringify(r)), 'the run stops on dirty-tree');
});

test('F298: changes already in the tree before a ticket\'s steps stop the run and are never touched', { timeout: 120_000 }, async () => {
  const f = await bkt60();
  writeFileSync(join(f.root, 'my-own-work.txt'), 'the developer\'s own edit\n');
  const { r, seen } = await runBkt60(f, { you: approveAll });
  assert.equal(readFileSync(join(f.root, 'my-own-work.txt'), 'utf8'), 'the developer\'s own edit\n', 'never cleaned');
  assert.deepEqual(seen.build, [], 'nothing built on a tree that wasn\'t clean');
  assert.equal(linesOf(f, r, 'cut_short').length, 0, 'nothing kept as MIRAI\'s');
});
