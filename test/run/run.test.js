import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';

import { runBuild } from '../../src/agent/build.js';
import { runFix } from '../../src/agent/fix.js';
import { writeBaseline } from '../../src/baseline/store.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { recordProofs } from '../../src/proofs/record.js';
import { afterStep, blockingStoppedRun, driveTicket, nextStep, STEPS, stayAwake } from '../../src/run/drive.js';
import { waitForReset } from '../../src/run/pause.js';
import { showData, showText } from '../../src/run/show.js';
import { loadSigner } from '../../src/sign/signer.js';
import { branchKeys } from '../../src/sign/keys.js';
import { commitOf, symbolicBranch } from '../../src/store/git.js';
import { openStore } from '../../src/store/home.js';
import { appendEvent, readJournal } from '../../src/store/journal.js';
import { readLoop } from '../../src/loop/guard.js';
import { readRunLog } from '../../src/store/run-log.js';
import { readRunState, recordProgress, startRun, writeRunState } from '../../src/store/run.js';
import { writeTicketStatus } from '../../src/store/tickets.js';
import { readTicketStatus } from '../../src/store/tickets.js';
import { snapshot, trustedConfig } from '../../src/trust/snapshot.js';
import { approvedTicket, claudeWith, done, PASSED, passed, passing, PLANNED, PLAN_TEXT, qaPass, qaStep, tty, watch } from '../proofs/fixture.js';
import { buildRecordPath, keepBuild } from '../../src/agent/build.js';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installHooks } from '../../src/hooks/install.js';
import { readSavedReport, writeRunReport } from '../../src/reports/run-report.js';
import { renderRunReport } from '../../src/reports/render.js';
import { runSummary } from '../../src/cli/commands/run.js';
import { existsSync } from 'node:fs';
import logEvent from '../../src/mcp/tools/log-event.js';
import { LOG_TYPES, SESSION_LOG_TYPES } from '../../src/store/journal.js';
import { createMachineKey, protectKey, writePublicKeyFile } from '../../src/sign/keys.js';
import { approvalPath, planApproval } from '../../src/agent/plan.js';
import { needsTest } from '../helpers/needs.js';
import { agentNamer } from '../../src/agent/names.js';
import { progressLine } from '../../src/agent/progress.js';

// Unit 30a: tests of macOS-only code, left out (and listed) where it can't run.
const launchTest = needsTest('macos', 'an agent launch: its scratch folder is macOS\'s /private/tmp (src/launch/strict.js; P01)');

// Unit 28: `mirai run`, supervised, one ticket. The real steps with a stand-in claude and test
// run; stand-ins only for the baseline refresh, the host (ship) and the usage probe.

const MR_URL = 'https://github.com/acme/app/pull/7';
// MIRAI's ship as far as the journal knows it: the push with its proofs, the MR.
async function fakeShip({ cwd, env, ticket }) {
  const store = openStore({ cwd, env });
  const branch = JSON.parse(readFileSync(buildRecordPath(store, ticket), 'utf8')).branch;
  const head = commitOf(store.checkout, `refs/heads/${branch}`, store.gitEnv);
  appendEvent(store, { type: 'pushed', by: 'script', ticket, branch, sha: head, proofs: 'pass' });
  appendEvent(store, { type: 'mr_opened', by: 'script', ticket, head, target: 'main', number: 7, url: MR_URL });
  return { ticket, outcome: 'opened', mr: { number: 7, url: MR_URL }, head, pushed: true, branch };
}
const awake = () => {
  const s = { started: 0, stopped: 0 };
  return { s, fn: () => { s.started++; return { stop: () => { s.stopped++; }, note: null }; } };
};
const steps = (extra = {}) => ({
  ...STEPS,
  probeUsage: async () => ({ outcome: 'ok' }),
  recordBaseline: async () => ({ baseline: { complete: true }, reused: true }),
  runBuild: (o) => runBuild({ ...o, testRun: passing }),
  runFix: (o) => runFix({ ...o, testRun: passing }),
  recordProofs: (o) => recordProofs({ ...o, run: passing }),
  // Unit 50: Ivy's QA after the review, as a stand-in pass (these tests aren't about QA).
  runQa: qaStep,
  shipTicket: fakeShip,
  // Unit 29a: the report at a run's end, with a stand-in red team (no Docker, no binary hash).
  writeRunReport: (o) => writeRunReport({ ...o, redTeam: async () => ({ state: 'green', result: { created_at: '2026-11-14T10:23:12.723Z' }, parts: { claude_code: { version: '2.1.319' } } }) }),
  ...extra,
});
const baselineFor = (f) => {
  const store = openStore(f.io);
  writeBaseline(store, { schema_version: 1, sha: snapshot(f.io).baseSha, levels: { unit: PASSED, feature: PASSED } }, loadSigner(f.env, store));
};
// Unit 47: these runs aren't about doctor's check before a run (test/doctor/night.test.js is).
// Unit 52: the machine's own readers stood in (on power, no sleep, a recheck that passes).
const MACHINE = { recheck: async () => ({ ok: true, line: 'ok' }), power: () => ({ source: 'ac', percent: 100 }), wake: () => null };
const drive = (f, o = {}) => driveTicket({ cwd: f.root, env: f.env, ticket: 'PMT-31', caffeinate: o.caffeinate ?? awake().fn, steps: o.steps ?? steps(), launchOptions: o.launchOptions ?? {}, preflight: null, ...MACHINE, ...o.extra });
const resumeTty = (argv, io) => tty(argv, io, [], { preflight: null });

// Unit 50: a reviewed ticket with QA passed too (Ivy's step comes before the proofs); these tests
// are about what comes after.
const passedQa = async (o = {}) => {
  const f = await passed(o);
  if (o.reviewed !== false) qaPass(openStore(f.io));
  return f;
};

launchTest('28: one ticket to its MR: the run stops at the plan gate; after your approval it builds, reviews, signs the proofs and opens the MR under one lock; again, it changes nothing', async () => {
  const f = await approvedTicket();
  const a = awake();
  const r1 = await drive(f, { caffeinate: a.fn, launchOptions: watch(claudeWith(PLANNED)) });
  assert.equal(r1.outcome, 'stopped');
  assert.equal(r1.stop.kind, 'gate-plan');
  assert.match(r1.stop.next, /mirai approve PMT-31 --plan/);
  assert.match(r1.stop.next, /less '[^']*\/tickets\/PMT-31\/plan\.md'/, 'how to read the plan, one shell word');
  assert.deepEqual(r1.steps.map((s) => [s.step, s.outcome]), [['plan', 'waiting']]);
  const store = openStore(f.io);
  assert.equal(readRunState(store).state, 'stopped');
  assert.deepEqual([a.s.started, a.s.stopped], [1, 1], 'caffeinate for the run, ended with it');
  // The gate is yours: the run never approves.
  assert.equal(readTicketStatus(store, 'PMT-31').status.state, 'in-progress');
  const again = await drive(f);
  assert.equal(again.stop.kind, 'gate-plan', 'still waiting, nothing launched');
  assert.match(again.stop.next, /less '[^']*\/tickets\/PMT-31\/plan\.md'/);
  assert.deepEqual(again.steps, []);
  // Unit 51k (pilot F112): a run stopped at an approval doesn't block another ticket's run; the
  // waiting ticket keeps its state. Unit 52 (F131): PMT-99 has no status here, so it's refused as
  // unknown-ticket before any run starts.
  assert.equal(blockingStoppedRun(store, { cwd: f.root, env: f.env }), null);
  const before99 = readRunState(store);
  await assert.rejects(driveTicket({ cwd: f.root, env: f.env, ticket: 'PMT-99', caffeinate: awake().fn, steps: steps(), preflight: null }), (e) => e.code === 'unknown-ticket');
  assert.deepEqual(readRunState(store), before99, 'no run for PMT-99');
  assert.equal(readTicketStatus(store, 'PMT-31').status.state, 'in-progress');

  assert.equal((await tty(['approve', 'PMT-31', '--plan'], f.io, ['a', 'PMT-31'])).code, EXIT.OK);
  baselineFor(f);
  const events = [];
  const claude = claudeWith([done, { verdict: 'pass', findings: [] }], ['printf "// renamed\\n" >> app/Team.php']);
  const r2 = await drive(f, { launchOptions: watch(claude), extra: { onEvent: (e) => events.push(e) } });
  assert.equal(r2.outcome, 'finished', JSON.stringify(r2.stop));
  assert.deepEqual(r2.steps.map((s) => [s.step, s.outcome]), [['build', 'handed-over'], ['review', 'pass'], ['qa', 'pass'], ['proofs', 'recorded'], ['ship', 'opened']]);
  assert.equal(r2.mr, MR_URL);
  assert.ok(events.some((e) => e.type === 'step' && e.step === 'baseline'), 'the baseline before the build');
  // One run for every step: its id on each launch line, and the run finished.
  const log = readRunLog(store, r2.runId).lines;
  assert.equal(log.filter((l) => l.event === 'run_started').length, 1);
  assert.equal(log.filter((l) => l.event === 'agent_run').length, 2);
  assert.ok(log.some((l) => l.event === 'run_finished' && l.tickets_done === 1));
  assert.equal(readRunState(store).state, 'finished');
  assert.equal(symbolicBranch(store.checkout, 'HEAD', store.gitEnv), snapshot(f.io).branch, 'back on the integration branch');

  const r3 = await drive(f);
  assert.equal(r3.outcome, 'finished');
  assert.deepEqual(r3.steps, [], 'built: nothing to do');
  assert.equal(r3.mr, MR_URL);

  // Unit 51i (pilot F81): merged into the integration branch, the ticket is done: run says so.
  appendEvent(store, { type: 'mr_merged', by: 'script', ticket: 'PMT-31', target: 'integration', head: 'a'.repeat(40), merge_sha: 'b'.repeat(40) });
  const trust = snapshot(f.io);
  assert.deepEqual(nextStep({ store, ticket: 'PMT-31', trust, config: trustedConfig(trust), keys: branchKeys(store.checkout, store.branch, store.gitEnv) }), { merged: { mr: MR_URL, mergeSha: 'b'.repeat(40) } });
  const r4 = await drive(f);
  assert.equal(r4.outcome, 'finished');
  assert.deepEqual(r4.steps, []);
  assert.equal(r4.merged.mergeSha, 'b'.repeat(40));
  assert.match(runSummary(r4, 'PMT-31'), /PMT-31: done, merged as bbbbbbb/);
  // Unit 53 (rehearsal R1): an epic ticket MIRAI landed isn't "built, merge it on the host".
  const landedText = runSummary({ outcome: 'finished', steps: [{ step: 'land', outcome: 'landed' }], mr: 'https://github.com/acme/app/pull/9', landed: { epic: 'BKT-50', branch: 'epic/BKT-50', mergeSha: 'c'.repeat(40) } }, 'BKT-52');
  assert.match(landedText, /BKT-52: landed in epic\/BKT-50 as ccccccc/);
  assert.match(landedText, /mirai review-mr BKT-50/);
  assert.doesNotMatch(landedText, /your merge is the gate/);
});

launchTest('28: from your session the run stops before the proofs, with the terminal command; the terminal then signs and ships', async () => {
  const f = await passedQa();
  const s = await drive(f, { extra: { via: 'session' } });
  assert.equal(s.outcome, 'stopped');
  assert.equal(s.stop.kind, 'gate-proofs');
  assert.match(s.stop.next, /in your terminal: mirai gate record PMT-31; then \/mirai run PMT-31/);
  assert.deepEqual(s.steps, [], 'nothing signed');
  const t = await drive(f);
  assert.deepEqual(t.steps.map((x) => [x.step, x.outcome]), [['proofs', 'recorded'], ['ship', 'opened']]);
});

launchTest('28: the next step is read from the ticket: review, proofs, ship; refused states; a park stops with the unpark command', async () => {
  const f = await passedQa({ reviewed: false });
  const store = openStore(f.io);
  const ctx = () => {
    const trust = snapshot(f.io);
    return { store, ticket: 'PMT-31', trust, config: trustedConfig(trust), keys: branchKeys(store.checkout, store.branch, store.gitEnv) };
  };
  assert.equal(nextStep(ctx()).step, 'review');
  // Unit 53 (53-33, rehearsal fix): after mirai restart (in-progress, a clean branch), the build.
  {
    const last = JSON.parse(readFileSync(buildRecordPath(store, 'PMT-31'), 'utf8'));
    const cur = readTicketStatus(store, 'PMT-31').status;
    writeTicketStatus(store, { ticket: 'PMT-31', state: 'in-progress' }, { expectSeq: cur.seq });
    keepBuild(store, 'PMT-31', { ...last, outcome: 'restarted', restarted_from: 'old-branch' });
    assert.equal(nextStep(ctx()).step, 'build');
  }
  const g = await passedQa();
  const gs = openStore(g.io);
  const gctx = () => {
    const trust = snapshot(g.io);
    return { store: gs, ticket: 'PMT-31', trust, config: trustedConfig(trust), keys: branchKeys(gs.checkout, gs.branch, gs.gitEnv) };
  };
  assert.equal(nextStep(gctx()).step, 'proofs');
  assert.equal((await g.record()).outcome, 'recorded');
  assert.equal(nextStep(gctx()).step, 'ship');
  // An unknown ticket, and the states a run refuses.
  assert.throws(() => nextStep({ ...gctx(), ticket: 'PMT-99' }), (e) => e.code === 'unknown-ticket');
  // The outcome words: what goes on and what stops.
  assert.deepEqual(afterStep('build', { outcome: 'checks-failed' }, 'T-1'), { go: true });
  assert.deepEqual(afterStep('review', { outcome: 'changes' }, 'T-1'), { go: true });
  assert.deepEqual(afterStep('fix', { outcome: 'replan' }, 'T-1'), { go: true });
  assert.deepEqual(afterStep('build', { outcome: 'env-fault' }, 'T-1'), { go: true }, 'a fault runs the step again; the breaker stops the run');
  assert.equal(afterStep('build', { outcome: 'needs-you', why: 'a protected path' }, 'T-1').stop.kind, 'needs-you');
  assert.equal(afterStep('fix', { outcome: 'parked' }, 'T-1').stop.kind, 'parked');
  assert.match(afterStep('fix', { outcome: 'parked' }, 'T-1').stop.next, /mirai unpark T-1 --retry$/);
  assert.match(afterStep('plan', { outcome: 'bad-plan' }, 'T-1').stop.next, /mirai unpark T-1 --retry \(back to ready-for-dev; then mirai plan T-1, which reads your note\)$/);
  assert.equal(afterStep('build', { outcome: 'killed' }, 'T-1').stop.kind, 'interrupted');
  assert.deepEqual(afterStep('plan', { outcome: 'usage-limit' }, 'T-1'), { limit: true });
  assert.equal(afterStep('ship', { outcome: 'unchanged' }, 'T-1').shipped, true);
});

launchTest('28, 52-5: the breaker stops the run after loop.breaker environment faults in a row; a good step in between resets it', async () => {
  const f = await passedQa({ reviewed: false });
  const fast = { sleep: async () => {} };
  // A step that needs you stops at once (58j, T1: an agent failure is tried once more), so the good
  // step's reset is shown with one.
  const seq = ['env-fault', 'pass-ok'];
  let m = 0;
  const flaky = async () => {
    const o = seq[m++];
    if (o === 'pass-ok') return { outcome: 'needs-you', why: 'stop here', launch: { outcome: 'ok' } };
    return { outcome: 'env-fault', why: 'Claude Code said nothing to check in time', launch: { outcome: 'env-fault', why: 'Claude Code said nothing to check in time' } };
  };
  const r0 = await drive(f, { steps: steps({ runReview: flaky }), extra: fast });
  assert.equal(r0.stop.kind, 'needs-you', 'a fault then a good step: no breaker');
  assert.equal(r0.steps.length, 2);
  const r = await drive(f, { steps: steps({ runReview: async () => ({ outcome: 'env-fault', why: 'Claude Code said nothing to check in time', launch: { outcome: 'env-fault', why: 'Claude Code said nothing to check in time' } }) }), extra: fast });
  assert.equal(r.stop.kind, 'breaker');
  assert.equal(r.steps.length, 2, 'loop.breaker defaults to 2');
  assert.match(r.stop.why, /^2 environment faults in a row: Claude Code didn't start as MIRAI launched it/);
  assert.equal(readRunState(openStore(f.io)).state, 'stopped');
});

launchTest('28: a 5-hour usage limit pauses and the same step runs again after the reset, no round used; on_limit "stop", max_wait_minutes, run.max_hours and a weekly limit stop', async () => {
  const f = await passedQa({ reviewed: false });
  const store = openStore(f.io);
  const reset = new Date('2026-11-12T12:00:00Z');
  let clock = new Date('2026-11-12T10:00:00Z').getTime();
  const now = () => new Date(clock);
  const sleep = async (ms) => { clock += ms; };
  let calls = 0;
  const lines = [];
  const runReview = async () => {
    calls++;
    if (calls === 1) return { outcome: 'usage-limit', why: 'limit', launch: { outcome: 'usage-limit', line: { limit_window: 'five_hour', resets_at: reset.toISOString() } } };
    return { outcome: 'needs-you', why: 'stop here', launch: { outcome: 'ok' } };
  };
  const roundsBefore = readLoop(store, 'PMT-31').rounds_used;
  const r = await drive(f, { steps: steps({ runReview }), extra: { now, sleep, onEvent: (e) => { if (e.line) lines.push(e.line); } } });
  assert.equal(calls, 2, 'the same step again after the reset');
  assert.ok(clock >= reset.getTime() + 60_000, 'waited past the reset, with the grace');
  assert.ok(lines.some((l) => /^paused: usage limit until \d\d:\d\d \(in 2 h \d+ min\)\. Ctrl-C stops; mirai resume continues later$/.test(l)), lines.join('\n'));
  const moves = readRunLog(store, r.runId).lines.filter((l) => l.event === 'run_state').map((l) => `${l.from}>${l.to}`);
  assert.ok(moves.includes('running>paused') && moves.includes('paused>running'), moves.join(' '));
  assert.equal(readLoop(store, 'PMT-31').rounds_used, roundsBefore);

  // The settings that stop instead.
  const line = { limit_window: 'five_hour', resets_at: reset.toISOString() };
  const at = () => new Date('2026-11-12T10:00:00Z');
  startRun(store, { preset: 'supervised' });
  const base = { store, runId: readRunState(store).run_id, ticket: 'PMT-31', step: 'review', line, now: at, sleep: async () => {} };
  assert.match((await waitForReset({ ...base, config: { run: { on_limit: 'stop' } } })).stop.why, /run.on_limit is "stop"/);
  assert.match((await waitForReset({ ...base, config: { run: { max_wait_minutes: 60 } } })).stop.why, /longer than run.max_wait_minutes \(60\)/);
  // Unit 55 (55-5): a reset after the run's deadline (run.max_hours from its start) stops the run.
  const late = await waitForReset({ ...base, config: { run: { max_hours: 1 } }, deadline: new Date('2026-11-12T11:00:00Z').getTime() });
  assert.equal(late.stop.code, 'max-hours');
  assert.match(late.stop.why, /after the run's run\.max_hours \(1 h\)/);
  assert.match((await waitForReset({ ...base, line: { limit_window: 'seven_day', resets_at: reset.toISOString() }, config: {} })).stop.why, /weekly limit/);
  // Ctrl-C while paused: stopped, resumable.
  const ac = new AbortController();
  ac.abort();
  const stopped = await waitForReset({ ...base, config: {}, signal: ac.signal });
  assert.equal(stopped.stop.kind, 'interrupted');
  assert.equal(readRunState(store).state, 'stopped');
});

launchTest('28: resume after a crash: the dead run is taken over, your signed move continues the same ticket, rounds unchanged; --abandon; another ticket waits while a run is open', async () => {
  const f = await passedQa({ reviewed: false });
  const store = openStore(f.io);
  // A run that crashed mid-review: its state still says running, nobody holds the lock.
  startRun(store, { preset: 'supervised' });
  recordProgress(store, { ticket: 'PMT-31', step: 'review' });
  const crashed = readRunState(store).run_id;
  const loopBefore = readLoop(store, 'PMT-31');
  installHooks({ store, env: f.env, node: process.execPath, launcher: fileURLToPath(new globalThis.URL('../../bin/launch.js', import.meta.url)) });
  const io = { ...f.io, runSteps: steps({ runReview: async () => ({ outcome: 'pass', launch: { outcome: 'ok' } }), shipTicket: fakeShip }), caffeinate: awake().fn };
  const res = await resumeTty(['resume'], io);
  assert.match(res.out, new RegExp(`last run: ${crashed}, running \\(its process is gone: it crashed\\)`));
  assert.match(res.out, /note: an earlier run .* had crashed/, `${res.code} ${res.err}`);
  assert.match(res.out, /in progress: PMT-31/);
  // Unit 56 (56-8, Q-2 (check 2) A): a one-ticket run keeps its block, plus one line before Next.
  assert.match(res.out, /\nthe run's report: mirai report\n(Next:|\s*$)/);
  const ev = readJournal(store).events.filter((e) => e.type === 'run_resumed');
  assert.equal(ev.length, 1);
  assert.deepEqual([ev[0].by, ev[0].via, ev[0].run_id], ['human', 'terminal', crashed]);
  assert.ok(ev[0].signature?.key_id, 'signed with your key');
  assert.equal(readRunState(store).run_id, crashed, 'the same run');
  const after = readLoop(store, 'PMT-31');
  assert.deepEqual([after.rounds_used, after.replans_used, after.granted], [loopBefore.rounds_used, loopBefore.replans_used, loopBefore.granted]);

  // A crash that left uncommitted work: the takeover stops the run, the dirty tree refuses, and the
  // run keeps its ticket, so the next `mirai resume` (after mirai discard) continues it (R2).
  const h = await passedQa({ reviewed: false });
  const hs = openStore(h.io);
  startRun(hs, { preset: 'supervised' });
  recordProgress(hs, { ticket: 'PMT-31', step: 'review' });
  const crashedH = readRunState(hs).run_id;
  installHooks({ store: hs, env: h.env, node: process.execPath, launcher: fileURLToPath(new globalThis.URL('../../bin/launch.js', import.meta.url)) });
  const hio = { ...h.io, runSteps: steps({ runReview: async () => ({ outcome: 'pass', launch: { outcome: 'ok' } }), shipTicket: fakeShip }), caffeinate: awake().fn };
  writeFileSync(join(h.root, 'half-done.txt'), 'a step cut short\n');
  const refused = await resumeTty(['resume'], hio);
  assert.notEqual(refused.code, EXIT.OK);
  assert.match(refused.err, /uncommitted changes/);
  assert.deepEqual([readRunState(hs).state, readRunState(hs).ticket, readRunState(hs).run_id], ['stopped', 'PMT-31', crashedH], 'the taken-over run keeps its ticket');
  rmSync(join(h.root, 'half-done.txt'));
  const again = await resumeTty(['resume'], hio);
  assert.match(again.out, /in progress: PMT-31/, `${again.code} ${again.err}`);
  assert.equal(readJournal(hs).events.filter((e) => e.type === 'run_resumed' && e.run_id === crashedH).length, 1);

  // --abandon: given up, recorded; nothing to resume after.
  const g = await passedQa({ reviewed: false });
  const gs = openStore(g.io);
  startRun(gs, { preset: 'supervised' });
  writeRunState(gs, 'stopped', { ticket: 'PMT-31' });
  // Unit 56c (56c-11, F176): another ticket's stopped run no longer refuses `mirai run`: the new run
  // sets it aside (named in set_aside) and stops for its own reason (a draft can't be run).
  writeTicketStatus(gs, { ticket: 'PMT-40', state: 'draft' });
  const other = await driveTicket({ cwd: g.root, env: g.env, ticket: 'PMT-40', caffeinate: awake().fn, steps: steps(), preflight: null }).catch((e) => e);
  assert.notEqual(other?.code, 'run-open');
  assert.equal(other.outcome, 'stopped');
  assert.deepEqual([readRunState(gs).state, readRunState(gs).ticket, readRunState(gs).set_aside?.ticket], ['stopped', 'PMT-40', 'PMT-31']);
  const ab = await resumeTty(['resume', '--abandon'], { ...g.io });
  assert.equal(ab.code, EXIT.OK, ab.out + ab.err);
  assert.match(ab.out, /given up/);
  assert.equal(readRunState(gs).abandoned, true);
  assert.equal(readJournal(gs).events.filter((e) => e.type === 'run_resumed' && e.abandon === true).length, 1);
  assert.notEqual((await resumeTty(['resume'], { ...g.io })).code, EXIT.OK);
});

launchTest('28: mirai show prints the ticket\'s page from the store and writes nothing; --json; --full', async () => {
  const f = await passedQa();
  const store = openStore(f.io);
  const before = readJournal(store).events.length;
  const d = showData({ cwd: f.root, env: f.env, ticket: 'PMT-31' });
  assert.equal(d.state, 'in-review');
  assert.equal(d.title, 'Renaming a team hides its members');
  assert.equal(d.plan.approved, true);
  assert.equal(d.reviews.length, 1);
  assert.equal(d.reviews[0].outcome, 'pass');
  const text = showText(d);
  for (const re of [/^PMT-31: Renaming a team hides its members\s+in-review/m, /^Plan\s+round 1, approved by you/m, /^Build\s+handed-over/m, /^Review 1\s+PASS/m, /^Rounds\s+0 of 2 used · new plans by MIRAI 0 of 2 · no parks$/m, /^Parked\s+—$/m, /^QA 1\s+PASS$/m]) assert.match(text, re);
  const j = await tty(['show', 'PMT-31', '--json'], f.io);
  assert.equal(j.code, EXIT.OK);
  const parsed = JSON.parse(j.out);
  assert.equal(parsed.ticket, 'PMT-31');
  assert.equal(parsed.plan.text, undefined, 'the plan text only with --full');
  const full = await tty(['show', 'PMT-31', '--full'], f.io);
  assert.match(full.out, /--- plan ---/);
  assert.equal(readJournal(store).events.length, before, 'show writes nothing');
  assert.notEqual((await tty(['show', 'PMT-31', '--full', '--json'], f.io)).code, EXIT.OK);
});

test('28: caffeinate watches the run\'s own process and ends with it', () => {
  const seen = [];
  const child = Object.assign(new EventEmitter(), { pid: 4242, unref() {}, kill(sig) { seen.push(['kill', sig]); } });
  const a = stayAwake({ path: '/bin/sh', spawnFn: (path, args) => { seen.push([path, ...args]); return child; } });
  assert.deepEqual(seen[0], ['/bin/sh', '-i', '-w', String(process.pid)]);
  a.stop();
  assert.deepEqual(seen[1], ['kill', 'SIGTERM']);
  assert.match(stayAwake({ path: '/nowhere/caffeinate' }).note, /may sleep/);
});

test('28: a launch\'s progress goes to the run log as a summary: each tool and how often, never each call', async () => {
  const { progressTracker } = await import('../../src/agent/progress.js');
  const t = progressTracker({ root: '/w', tools: ['Read', 'Edit', 'Bash'] });
  const msg = (id, ...names) => ({ type: 'assistant', message: { id, content: names.map((name) => ({ type: 'tool_use', name, input: { file_path: '/w/a.php' } })) } });
  t.seen(msg('m1', 'Read', 'Read'));
  t.seen(msg('m2', 'Edit'));
  t.seen(msg('m3', 'WebFetch'));
  assert.deepEqual(t.toolCalls(), [{ tool: 'Edit', n: 1 }, { tool: 'other', n: 1 }, { tool: 'Read', n: 2 }], 'a tool outside the launch\'s list is "other"; sorted by name');
  const { buildRunLine } = await import('../../src/store/run-log.js');
  assert.doesNotThrow(() => buildRunLine('r-20261112-000000-abcd', 1, { item: 'T-1', event: 'agent_run', launch_id: 'l1', step: 'build', role: 'developer', round: 1, tier: 'standard', model: 'm', tokens_in: 0, tokens_out: 0, turns: 1, minutes: 0, limit_share_source: 'unknown', verdict: 'pass', tool_calls: t.toolCalls() }));
});

launchTest('28: a build killed before its record: the run names mirai discard; discard works from the registered branch; then the run builds again', async () => {
  const f = await passedQa({ reviewed: false });
  const store = openStore(f.io);
  // As if Kai was killed mid-build: no build record yet, his edit uncommitted, the ticket in progress.
  const { rmSync, appendFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { writeTicketStatus } = await import('../../src/store/tickets.js');
  rmSync(buildRecordPath(store, 'PMT-31'));
  appendFileSync(join(f.root, 'app', 'Team.php'), '// half done\n');
  const cur = readTicketStatus(store, 'PMT-31');
  writeTicketStatus(store, { ticket: 'PMT-31', state: 'in-progress' }, { expectSeq: cur.seq });
  await assert.rejects(drive(f), (e) => e.code === 'dirty-tree' && /mirai discard PMT-31; then mirai resume/.test(e.hint));
  const d = await tty(['discard', 'PMT-31'], f.io, ['PMT-31']);
  assert.equal(d.code, EXIT.OK, d.err);
  let built = 0;
  const r = await drive(f, { steps: steps({ runBuild: async () => { built++; return { outcome: 'needs-you', why: 'stop here' }; } }) });
  assert.equal(built, 1, 'the next step is the build again');
  assert.equal(r.stop.kind, 'needs-you');
});

launchTest('38b T6: one mirai run introduces Kai and Rex once each, "persona (id)", then by the persona', async () => {
  const f = await approvedTicket();
  const lines1 = [];
  const r1 = await drive(f, { launchOptions: { ...watch(claudeWith(PLANNED)), who: agentNamer(), onProgress: (p) => lines1.push(progressLine(p)) } });
  assert.equal(r1.stop.kind, 'gate-plan');
  assert.equal(lines1.filter((l) => l.startsWith('Kai (mirai-developer)')).length, 1, lines1.join('\n'));
  assert.equal((await tty(['approve', 'PMT-31', '--plan'], f.io, ['a', 'PMT-31'])).code, EXIT.OK);
  baselineFor(f);
  const lines = [];
  const claude = claudeWith([done, { verdict: 'pass', findings: [] }], ['printf "// renamed\\n" >> app/Team.php']);
  const r2 = await drive(f, { launchOptions: { ...watch(claude), who: agentNamer(), onProgress: (p) => lines.push(progressLine(p)) } });
  assert.equal(r2.outcome, 'finished', JSON.stringify(r2.stop));
  const kai = lines.filter((l) => /^Kai\b/.test(l));
  const rex = lines.filter((l) => /^Rex\b/.test(l));
  assert.equal(kai[0], 'Kai (mirai-developer): preparing the launch (MIRAI\'s checks and the red team\'s gate)', lines.join('\n'));
  assert.equal(kai.filter((l) => l.includes('mirai-developer')).length, 1, 'introduced once');
  assert.ok(kai.length > 1 && kai.slice(1).every((l) => /^Kai \(Sonnet\)|^Kai:/.test(l)), kai.join('\n'));
  assert.equal(rex[0], 'Rex (mirai-reviewer): preparing the launch (MIRAI\'s checks and the red team\'s gate)', lines.join('\n'));
  assert.equal(rex.filter((l) => l.includes('mirai-reviewer')).length, 1, 'introduced once');
  assert.ok(rex.length > 1, rex.join('\n'));
  // The run log names the build's role as developer.
  const log = readRunLog(openStore(f.io), r2.runId).lines.filter((l) => l.event === 'agent_run');
  assert.deepEqual(log.map((l) => [l.agent, l.role, l.step]), [['mirai-developer', 'developer', 'build'], ['mirai-reviewer', 'reviewer', 'review']]);
});

launchTest('29a: each run saves its report: the ticket\'s whole path (an earlier run\'s steps marked), usage, the MR, the red team; mirai report prints it; feedback from you and your session', async () => {
  const f = await approvedTicket();
  const r1 = await drive(f, { launchOptions: watch(claudeWith(PLANNED)) });
  assert.equal(r1.stop.kind, 'gate-plan');
  const store = openStore(f.io);
  const first = readSavedReport(store, r1.runId);
  assert.ok(first, 'saved at the run\'s end');
  assert.deepEqual(first.tickets[0].steps.map((x) => [x.kind, x.text, x.earlier]), [['approval', 'ticket approved by you, signed', true], ['launch', "Kai's plan", false], ['launch', "Kai's plan", false], ['launch', "Vera's check", false]]);
  assert.equal(first.inbox[0].kind, 'plan');

  assert.equal((await tty(['approve', 'PMT-31', '--plan'], f.io, ['a', 'PMT-31'])).code, EXIT.OK);
  baselineFor(f);
  const claude = claudeWith([done, { verdict: 'pass', findings: [] }], ['printf "// renamed\\n" >> app/Team.php']);
  const r2 = await drive(f, { launchOptions: watch(claude) });
  assert.equal(r2.outcome, 'finished', JSON.stringify(r2.stop));
  const d = readSavedReport(store, r2.runId);
  const k = d.tickets[0];
  assert.deepEqual(k.steps.map((x) => [x.kind, x.text, x.earlier]), [
    ['approval', 'ticket approved by you, signed', true], ['launch', "Kai's plan", true], ['launch', "Kai's plan", true], ['launch', "Vera's check", true], ['approval', 'plan approved by you, signed', true],
    ['launch', "Kai's build", false], ['launch', "Rex's review", false], ['push', `proofs checked, pushed ${k.steps[7].text.slice(-7)}`, false], ['mr', 'MR !7 opened', false],
  ]);
  assert.ok(k.steps.filter((x) => x.kind === 'launch').every((x) => x.model && Number.isInteger(x.turns) && x.round === 1));
  assert.deepEqual([k.rounds.of, k.rounds.replans_of, k.mr.state, k.mr.url], [2, 2, 'open', MR_URL]);
  assert.deepEqual(d.done, [{ ticket: 'PMT-31', title: k.title, mr: MR_URL }]);
  assert.deepEqual(d.usage.map((u) => u.ticket), ['PMT-31'], 'this run\'s launches only');
  assert.equal(d.red_team.state, 'green');
  assert.ok(existsSync(join(store.dir, 'reports', `${r2.runId}.md`)));
  const md = readFileSync(join(store.dir, 'reports', `${r2.runId}.md`), 'utf8');
  assert.match(md, /^## Tickets$/m);
  // Unit 38b: the report names Kai in full the first time, the id in backticks; then "Kai".
  assert.match(md, /Kai \(`mirai-developer`\)'s plan: .*\(earlier run\)$/m);
  assert.match(md, /^- .*Kai's build: /m);
  assert.match(md, /^- .*Rex \(`mirai-reviewer`\)'s review: /m);
  assert.match(md, /^green \(2026-11-14T10:23:12\.723Z\) for the Claude Code agents run, 2\.1\.319\.$/m);

  // mirai report: the last run, as text; --json; an unknown run id.
  const out = await tty(['report'], f.io, []);
  assert.equal(out.code, EXIT.OK, out.err);
  // Unit 56 (56-7): the report/2 text view, rebuilt now (29a's view stays for report/1 files).
  assert.match(out.out, new RegExp(`\\nrun ${r2.runId}: ended: [^\\n]*\\(as of \\d\\d:\\d\\d, \\d{1,2} [A-Z][a-z]{2}\\)\\n\\nNeeds you\\n`));
  assert.match(out.out, /\n {2}PMT-31: MR open · /);
  assert.equal((out.out.match(/^Next:/gm) ?? []).length, 1);
  assert.equal(JSON.parse((await tty(['report', '--json'], f.io, [])).out).run.id, r2.runId);
  assert.equal((await tty(['report', r1.runId], f.io, [])).code, EXIT.OK);
  assert.notEqual((await tty(['report', 'r-20200101-000000-0000'], f.io, [])).code, EXIT.OK);
  assert.notEqual((await tty(['report', 'nope'], f.io, [])).code, EXIT.OK);

  // Feedback from your terminal: unsigned since unit 29b (no decision), marked as your terminal's.
  assert.equal((await tty(['log', 'feedback', 'PMT-31', '--message', 'Kai planned the 404 case well'], f.io, [])).code, EXIT.OK);
  assert.notEqual((await tty(['log', 'feedback', 'PMT-31', '--message', '   '], f.io, [])).code, EXIT.OK);
  assert.notEqual((await tty(['log', 'feedback', 'PMT-31', '--message', 'x'.repeat(2001)], f.io, [])).code, EXIT.OK);
  const human = readJournal(store, { keys: branchKeys(store.checkout, store.branch, store.gitEnv) }).events.filter((e) => e.type === 'feedback');
  assert.deepEqual(human.map((e) => [e.by, e.text, Boolean(e.signature)]), [['script', 'Kai planned the 404 case well', false]]);
  // Your session's: through log_event's feedback type, marked as the session's.
  appendEvent(store, { type: 'feedback', by: 'session', registration_id: 's-0123456789ab', item: 'PMT-31', ticket: 'PMT-31', text: 'Rex was too quick' });
  // Never an agent's.
  assert.throws(() => appendEvent(store, { type: 'feedback', by: 'agent', launch_id: '20261114124501-56ec4465', item: 'PMT-31', ticket: 'PMT-31', text: 'all good' }), /written only by MIRAI/);
  assert.throws(() => appendEvent(store, { type: 'feedback', by: 'unverified', item: 'PMT-31', ticket: 'PMT-31', text: 'all good' }), /written only by MIRAI/);
  const page = showText(showData({ cwd: f.root, env: f.env, ticket: 'PMT-31' }));
  assert.match(page, /^Feedback {3}2$/m);
  assert.match(page, /from your terminal .*: Kai planned the 404 case well/);
  assert.match(page, /from your session .*: Rex was too quick/);
  const again = renderRunReport(await (await import('../../src/reports/run-report.js')).runReportData({ cwd: f.root, env: f.env, runId: r2.runId, redTeam: async () => ({ state: 'green' }) }), { format: 'text' });
  assert.match(again, /Feedback from your terminal, .*: Kai planned the 404 case well/);
  assert.match(again, /Feedback from your session, .*: Rex was too quick/);

  // log_event: feedback is on your session's list only, and never in an agent run.
  const policy = (kind, types) => ({ kind, tools: { log_event: { types, max_message: 4000, max_events: 10 } } });
  assert.ok(!LOG_TYPES.includes('feedback') && SESSION_LOG_TYPES.includes('feedback'));
  assert.ok(logEvent.check({ type: 'feedback', ticket: 'PMT-31', message: 'x' }, policy('headless', [...LOG_TYPES])).refused);
  assert.match(logEvent.check({ type: 'feedback', ticket: 'PMT-31', message: 'x' }, policy('headless', [...SESSION_LOG_TYPES])).refused, /own session/);
  assert.deepEqual(logEvent.check({ type: 'feedback', ticket: 'PMT-31', message: ' Fine work ' }, policy('interactive', [...SESSION_LOG_TYPES])).args, { type: 'feedback', item: 'PMT-31', ticket: 'PMT-31', text: 'Fine work' });
  assert.ok(logEvent.check({ type: 'feedback', ticket: 'PMT-31', message: 'two\nlines' }, policy('interactive', [...SESSION_LOG_TYPES])).refused);
  assert.ok(logEvent.check({ type: 'feedback', message: 'no ticket' }, policy('interactive', [...SESSION_LOG_TYPES])).refused);
  assert.ok(logEvent.check({ type: 'note', ticket: 'PMT-31', message: 'x' }, policy('interactive', [...SESSION_LOG_TYPES])).refused);
});

launchTest('29b: with the machine key set up, a session run signs the proofs with it and reaches the MR; your key, protected, is never asked; a plan approval signed by the machine key never counts', async () => {
  const f = await passedQa();
  const m = createMachineKey(f.env);
  writePublicKeyFile(f.root, m.keyId, m.publicPem, { machine: true });
  const here = f.git('branch', '--show-current').trim();
  f.git('switch', '-q', 'main');
  f.git('add', '.mirai/keys');
  f.git('commit', '-qm', 'the machine key');
  f.git('switch', '-q', here);
  protectKey(f.env, 'correct horse battery staple');
  const s = await drive(f, { extra: { via: 'session' } });
  assert.equal(s.outcome, 'finished', JSON.stringify(s.stop));
  assert.deepEqual(s.steps.map((x) => [x.step, x.outcome]), [['proofs', 'recorded'], ['ship', 'opened']]);
  // The proofs on the branch are the machine key's.
  const store = openStore(f.io);
  const branch = JSON.parse(readFileSync(buildRecordPath(store, 'PMT-31'), 'utf8')).branch;
  const files = f.git('ls-tree', '-r', '--name-only', branch, '.mirai/records/PMT-31').split('\n').filter((x) => /review-r1-|gate-r1-/.test(x));
  assert.ok(files.length === 2, files.join(','));
  for (const p of files) assert.equal(JSON.parse(f.git('show', `${branch}:${p}`)).signature.key_id, m.keyId);
  // A plan approval re-signed with the machine key: it doesn't count.
  const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
  const file = approvalPath(store, 'PMT-31');
  const approval = JSON.parse(readFileSync(file, 'utf8'));
  const { signObject } = await import('../../src/sign/sign.js');
  const { loadMachineKey } = await import('../../src/sign/keys.js');
  const mk = loadMachineKey(f.env);
  const { signature: _s, ...body } = approval;
  writeFileSync(file, `${JSON.stringify(signObject(body, { privateKey: mk.privateKey, keyId: mk.keyId }, { context: `mirai/plan-approval/1:${store.repoId}` }), null, 2)}\n`, { mode: 0o600 });
  assert.equal(planApproval(store, 'PMT-31', keys).ok, false);
});

test('51f F68: a login that fails stops the run before the ticket is planned', async () => {
  const f = await approvedTicket();
  let planned = 0;
  const counting = { ...steps(), runPlan: async () => { planned += 1; return { outcome: 'waiting' }; } };
  await assert.rejects(
    drive(f, { steps: counting, extra: { preflight: async () => {}, loginCheck: async () => ({ ok: false, why: 'the app refused the login' }) } }),
    (e) => e.code === 'qa-login' && /refused the login/.test(e.message) && /mirai run PMT-31/.test(e.hint),
  );
  assert.equal(planned, 0);
});

// Unit 52 (F131): these need no launch, so the Ubuntu job runs them.
const gatePlan = () => steps({ runPlan: async () => ({ outcome: 'waiting', path: null }) });

test('52-1: a key MIRAI has no status for is refused before the lock and any run state; nothing is left stopped; another ticket then runs', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  // Another ticket in progress, so the hint lists it first.
  writeTicketStatus(store, { ticket: 'PMT-40', state: 'draft' });
  const before = readRunState(store);
  await assert.rejects(
    driveTicket({ cwd: f.root, env: f.env, ticket: 'PMT-99', caffeinate: awake().fn, steps: gatePlan(), preflight: null }),
    (e) => e.code === 'unknown-ticket' && e.message === "PMT-99 isn't a ticket MIRAI knows" && /^check the key: mirai status lists the tickets \(known: PMT-31, PMT-40\)$/.test(e.hint),
  );
  assert.deepEqual(readRunState(store), before, 'no run id, no stopped run');
  assert.equal(blockingStoppedRun(store, { cwd: f.root, env: f.env }), null);
  const r = await driveTicket({ cwd: f.root, env: f.env, ticket: 'PMT-31', caffeinate: awake().fn, steps: gatePlan(), preflight: null });
  assert.equal(r.stop.kind, 'gate-plan');
  assert.deepEqual(r.steps.map((x) => x.step), ['plan']);
  // In progress first, at most five.
  const { unknownTicketError } = await import('../../src/run/drive.js');
  writeTicketStatus(store, { ticket: 'PMT-31', state: 'in-progress' }, { expectSeq: readTicketStatus(store, 'PMT-31').seq });
  assert.match(unknownTicketError(store, 'PMT-98').hint, /\(in progress: PMT-31\)$/);
});

test('52-2: a stopped run whose ticket has no status (left by an older MIRAI) never blocks; it is given up with one note', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  startRun(store, { preset: 'supervised' });
  writeRunState(store, 'stopped', { ticket: 'PMT-99' });
  const old = readRunState(store).run_id;
  const r = await driveTicket({ cwd: f.root, env: f.env, ticket: 'PMT-31', caffeinate: awake().fn, steps: gatePlan(), preflight: null });
  assert.equal(r.stop.kind, 'gate-plan');
  assert.deepEqual(r.notes.filter((n) => /given up/.test(n)), ['a stopped run of PMT-99 (no such ticket) was given up']);
  const log = readRunLog(store, old).lines.filter((l) => l.event === 'run_state');
  assert.ok(log.length >= 1);
  // The old run's state, before the new run replaced it, read abandoned: the run log has no new
  // move for it; and a second run says nothing more.
  const r2 = await driveTicket({ cwd: f.root, env: f.env, ticket: 'PMT-31', caffeinate: awake().fn, steps: gatePlan(), preflight: null });
  assert.equal(r2.notes.filter((n) => /given up/.test(n)).length, 0);
});

test('52-2: blockingStoppedRun writes abandoned: true for a stopped run of an unknown ticket; mirai resume refuses it, given up', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  startRun(store, { preset: 'supervised' });
  writeRunState(store, 'stopped', { ticket: 'PMT-99' });
  const notes = [];
  assert.equal(blockingStoppedRun(store, { cwd: f.root, env: f.env, notes }), null);
  assert.equal(readRunState(store).abandoned, true);
  assert.deepEqual(notes, ['a stopped run of PMT-99 (no such ticket) was given up']);
  const g = await approvedTicket();
  const gs = openStore(g.io);
  startRun(gs, { preset: 'supervised' });
  writeRunState(gs, 'stopped', { ticket: 'PMT-98' });
  const res = await resumeTty(['resume'], g.io);
  assert.notEqual(res.code, EXIT.OK);
  assert.match(res.err, /PMT-98 isn't a ticket MIRAI knows/);
  assert.equal(readRunState(gs).abandoned, true);
});

// ---- Unit 52: environment faults, the breaker, the API backoff, power and sleep (no launch) ----

// A fake clock and sleep, a recheck that answers from a list, power and wake readers.
const env52 = ({ rechecks = [], power = () => ({ source: 'ac', percent: 100 }), wake = () => null } = {}) => {
  let clock = new Date('2026-12-10T10:00:00Z').getTime();
  const waits = [];
  const calls = { recheck: 0 };
  return {
    waits, calls, at: () => clock,
    extra: {
      now: () => new Date(clock),
      sleep: async (ms) => { waits.push(ms); clock += ms; },
      recheck: async () => { const r = rechecks[calls.recheck] ?? { ok: true, line: 'ok' }; calls.recheck += 1; return r; },
      power, wake: () => wake(clock), random: () => 0.5,
    },
  };
};
const planSeq = (outcomes) => {
  let i = 0;
  const fn = async () => outcomes[Math.min(i++, outcomes.length - 1)]();
  return { fn, count: () => i };
};
const docker = () => ({ outcome: 'env-fault', why: 'Docker Desktop isn\'t running', fault: { code: 'docker-down', why: 'Docker Desktop isn\'t running' } });
const waiting = () => ({ outcome: 'waiting', path: null });
const api529 = () => ({ outcome: 'env-fault', why: 'Claude\'s API failed: API Error: 529 Overloaded', launches: [{ id: 'l-1', outcome: 'env-fault', fault_code: 'api', api_status: 529, why: 'Claude\'s API failed: API Error: 529 Overloaded' }] });
const run52 = (f, plan, e, more = {}) => driveTicket({ cwd: f.root, env: f.env, ticket: 'PMT-31', caffeinate: awake().fn, steps: steps({ runPlan: plan.fn }), preflight: null, ...e.extra, ...more });

test('52-6: a fault once, then the step passes: one 60 s wait, the recheck, the step run twice, the run goes on', async () => {
  const f = await approvedTicket();
  const e = env52();
  const plan = planSeq([docker, waiting]);
  const r = await run52(f, plan, e);
  assert.equal(r.stop.kind, 'gate-plan');
  assert.equal(plan.count(), 2, 'the same step again, never the next ticket');
  assert.equal(e.calls.recheck, 1);
  assert.equal(e.waits.reduce((a, b) => a + b, 0), 60_000, 'one 60 s wait');
  const log = readRunLog(openStore(f.io), r.runId).lines;
  assert.deepEqual(log.filter((l) => l.event === 'env_fault').map((l) => [l.code, l.count, l.where, l.step]), [['docker-down', 1, 'step', 'plan']]);
});

test('54-66 (F140): Ctrl-C during a step stops git\'s child: the run says you stopped it, not "git took longer than 10 s"', async () => {
  const { StoreError } = await import('../../src/cli/errors.js');
  const f = await approvedTicket();
  const e = env52();
  // The step's own git call ended by the SIGINT Ctrl-C sends to the whole group (git.js's words).
  const interrupted = () => { throw new StoreError('git was stopped (SIGINT)', { code: 'git-interrupted', hint: 'continue: mirai resume' }); };
  const r = await run52(f, planSeq([interrupted]), e);
  assert.equal(r.stop.kind, 'interrupted');
  assert.equal(r.stop.next, 'continue: mirai resume');
  assert.doesNotMatch(r.stop.why, /longer than/);
  const { runStateWords } = await import('../../src/run/end-report.js');
  assert.equal(runStateWords(r, 'PMT-31').state, 'stopped: you stopped it');
  // The timeout itself stays a refusal with its own words.
  const g = await approvedTicket();
  const timeout = () => { throw new StoreError('git took longer than 10 s', { code: 'git-timeout' }); };
  const r2 = await run52(g, planSeq([timeout]), env52());
  assert.equal(r2.stop.kind, 'refused');
  assert.match(r2.stop.why, /longer than 10 s/);
});

test('52-5, 52-9: two faults in a row stop the run (breaker), a passing recheck between them doesn\'t reset it; the words, the fix, mirai resume', async () => {
  const f = await approvedTicket();
  const e = env52();
  const r = await run52(f, planSeq([docker, docker, waiting]), e);
  assert.equal(r.stop.kind, 'breaker');
  assert.equal(r.stop.fault_code, 'docker-down');
  assert.equal(r.stop.why, '2 environment faults in a row: Docker doesn\'t answer (during plan of PMT-31, and during plan of PMT-31)');
  assert.equal(r.stop.next, 'start Docker Desktop and wait until it says "Engine running"; then mirai resume');
  const { runStateWords } = await import('../../src/run/end-report.js');
  assert.equal(runStateWords(r, 'PMT-31').state, 'stopped: 2 environment faults in a row: Docker doesn\'t answer (during plan of PMT-31, and during plan of PMT-31)');
  const store = openStore(f.io);
  assert.equal(readRunState(store).state, 'stopped');
  const fin = readRunLog(store, r.runId).lines.find((l) => l.event === 'run_finished');
  assert.equal(fin.fault_code, 'docker-down');
  // A recheck that fails is the next fault: fault, failed recheck → stop, "again 60 s later".
  const g = await approvedTicket();
  const e2 = env52({ rechecks: [{ ok: false, fault: { code: 'docker-down', why: 'Docker Desktop isn\'t running' } }] });
  const r2 = await run52(g, planSeq([docker, waiting]), e2);
  assert.equal(r2.stop.why, '2 environment faults in a row: Docker doesn\'t answer (during plan of PMT-31, and again 60 s later)');
  // loop.breaker = 3 in the config still means 3.
  const h = await approvedTicket({ config: `${(await import('../proofs/fixture.js')).CONFIG}\n[loop]\nbreaker = 3\n` });
  const r3 = await run52(h, planSeq([docker, docker, waiting]), env52());
  assert.equal(r3.stop.kind, 'gate-plan', 'two faults under a breaker of 3 go on');
});

test('52-13: Claude\'s API: 529, 529, ok waits about 1 and 4 min with its lines and goes on, the breaker untouched; four 529s are one fault; eight stop the run; run.max_hours; Ctrl-C', async () => {
  const f = await approvedTicket();
  const e = env52();
  const lines = [];
  const r = await run52(f, planSeq([api529, api529, waiting]), e, { onEvent: (x) => { if (x.line) lines.push(x.line); } });
  assert.equal(r.stop.kind, 'gate-plan');
  assert.deepEqual(e.waits.filter((w) => w > 0).reduce((acc, w) => acc + w, 0), (60 + 240) * 1000, 'random 0.5: exactly 1 and 4 min');
  assert.ok(lines.includes('waiting 1 min: Claude\'s API is overloaded (529); retry 1 of 3. Ctrl-C stops; mirai resume continues later'), lines.join('\n'));
  assert.ok(lines.includes('waiting 4 min: Claude\'s API is overloaded (529); retry 2 of 3. Ctrl-C stops; mirai resume continues later'));
  const store = openStore(f.io);
  const log = readRunLog(store, r.runId).lines;
  assert.deepEqual(log.filter((l) => l.event === 'api_retry').map((l) => [l.attempt, l.wait_s, l.status]), [[1, 60, 529], [2, 240, 529]]);
  assert.equal(log.filter((l) => l.event === 'env_fault').length, 0, 'the breaker count stays 0');
  // ±20%: the jitter's bounds.
  const lo = env52();
  lo.extra.random = () => 0;
  await run52(await approvedTicket(), planSeq([api529, waiting]), lo);
  assert.equal(lo.waits.reduce((a, b) => a + b, 0), 48_000);
  // Four 529s: one fault (a 60 s wait and a recheck after the three retries); then it goes on.
  const g = await approvedTicket();
  const e4 = env52();
  const r4 = await run52(g, planSeq([api529, api529, api529, api529, waiting]), e4);
  assert.equal(r4.stop.kind, 'gate-plan');
  assert.deepEqual(readRunLog(openStore(g.io), r4.runId).lines.filter((l) => l.event === 'env_fault').map((l) => [l.code, l.count]), [['api', 1]]);
  assert.equal(e4.calls.recheck, 1);
  // Eight: the breaker, code api.
  const h = await approvedTicket();
  const r8 = await run52(h, planSeq([api529]), env52());
  assert.equal(r8.stop.kind, 'breaker');
  assert.equal(r8.stop.fault_code, 'api');
  assert.match(r8.stop.why, /^2 environment faults in a row: Claude's API kept failing/);
  // Unit 55 (55-5): a wait that would end after the run's deadline (run.max_hours from its start)
  // stops at once, saying so. The run starts at 10:00 with max_hours 1; its first launch is at 10:59.
  const k = await approvedTicket();
  const ek = env52();
  ek.extra.random = () => 1; // a 72 s wait, past the deadline
  const at = ek.extra.now;
  ek.extra.now = () => (readRunState(openStore(k.io))?.deadline ? new Date(at().getTime() + 59 * 60_000) : at());
  const rk = await run52(k, planSeq([api529, waiting]), ek, { configOverride: { ...trustedConfig(snapshot(k.io)), run: { max_hours: 1 } } });
  assert.equal(rk.stop.kind, 'fault');
  assert.equal(rk.stop.code, 'max-hours');
  assert.match(rk.stop.why, /would be after the run's run\.max_hours \(1 h\)/);
  assert.equal(ek.waits.length, 0);
  // Ctrl-C during a wait: interrupted.
  const m = await approvedTicket();
  const ac = new AbortController();
  const em = env52();
  em.extra.sleep = async () => { ac.abort(); };
  const rm = await run52(m, planSeq([api529, waiting]), em, { launchOptions: { signal: ac.signal } });
  assert.equal(rm.stop.kind, 'interrupted');
});

test('F372: no internet in a lone run waits as an API fault does, and says so', async () => {
  const offline = () => ({ outcome: 'env-fault', why: 'no internet: Claude\'s API can\'t be reached: API Error: x', launches: [{ id: 'l-1', outcome: 'env-fault', fault_code: 'offline', why: 'no internet' }] });
  const e = env52();
  const lines = [];
  const r = await run52(await approvedTicket(), planSeq([offline, offline, waiting]), e, { onEvent: (x) => { if (x.line) lines.push(x.line); } });
  assert.equal(r.stop.kind, 'gate-plan');
  assert.equal(e.waits.reduce((a, b) => a + b, 0), (60 + 240) * 1000);
  assert.ok(lines.includes('waiting 1 min: Claude\'s API is not reachable (no internet); retry 1 of 3. Ctrl-C stops; mirai resume continues later'), lines.join('\n'));
});

test('52-22: on battery under 20%: a clean stop before the next step, with the words; 25% goes on; on AC at 5% goes on; under 20% at the start, the run doesn\'t start', async () => {
  const f = await approvedTicket();
  let n = 0;
  const e = env52({ power: () => (n++ === 0 ? { source: 'battery', percent: 64 } : { source: 'battery', percent: 18 }) });
  const r = await run52(f, planSeq([waiting]), e);
  assert.equal(r.stop.kind, 'power');
  assert.equal(r.stop.why, 'stopped before plan: the battery is at 18% (on battery)');
  assert.equal(r.stop.next, 'Plug in, then mirai resume');
  assert.ok(r.notes.some((x) => x.startsWith('on battery (64%): MIRAI stops before a step if it falls under 20%')));
  const { runStateWords } = await import('../../src/run/end-report.js');
  assert.equal(runStateWords(r, 'PMT-31').state, 'stopped before plan: the battery is at 18% (on battery). Plug in, then mirai resume');
  assert.equal(readRunState(openStore(f.io)).state, 'stopped', 'resumable');
  const ok25 = await run52(await approvedTicket(), planSeq([waiting]), env52({ power: () => ({ source: 'battery', percent: 25 }) }));
  assert.equal(ok25.stop.kind, 'gate-plan');
  const ac5 = await run52(await approvedTicket(), planSeq([waiting]), env52({ power: () => ({ source: 'ac', percent: 5 }) }));
  assert.equal(ac5.stop.kind, 'gate-plan');
  const g = await approvedTicket();
  await assert.rejects(run52(g, planSeq([waiting]), env52({ power: () => ({ source: 'battery', percent: 12 }) })), (err) => err.code === 'power' && /the battery is at 12%/.test(err.message));
  assert.equal(readRunState(openStore(g.io)), null, 'no run started');
});

test('52-23: a 47-minute sleep during a step: one note and the run goes on when Docker answers; Docker dead for 3 min: stop sleep with its fix', async () => {
  const f = await approvedTicket();
  // The reader says the Mac slept right after the step began (a stand-in sysctl).
  const slept = (clock) => ({ sleep: clock + 1000, wake: clock + 1000 + 47 * 60_000 });
  const e = env52({ wake: slept });
  const r = await run52(f, planSeq([waiting]), e);
  assert.equal(r.stop.kind, 'gate-plan');
  assert.deepEqual(r.notes.filter((x) => /slept/.test(x)), ['the Mac slept 47 min during plan (lid closed?); Docker came back']);
  const log = readRunLog(openStore(f.io), r.runId).lines;
  assert.deepEqual(log.filter((l) => l.event === 'wake_gap').map((l) => [l.step, l.recheck]), [['plan', 'ok']]);
  const g = await approvedTicket();
  const dead = { ok: false, fault: { code: 'docker-down', why: 'Docker Desktop isn\'t running' } };
  const e2 = env52({ wake: slept, rechecks: Array(30).fill(dead) });
  const r2 = await run52(g, planSeq([waiting]), e2);
  assert.equal(r2.stop.kind, 'fault');
  assert.equal(r2.stop.fault_code, 'sleep');
  assert.match(r2.stop.why, /^the Mac slept 47 min during plan \(lid closed\?\), and Docker didn't come back in 3 minutes$/);
  assert.equal(r2.stop.next, 'start Docker Desktop; then mirai resume');
  assert.equal(e2.waits.reduce((a, b) => a + b, 0), 180_000, 'waited 3 minutes, polling');
});

launchTest('52-8: a build whose unit level ends stack-down: the run waits, rechecks MIRAI\'s checks on the same tree (no second launch) and goes on to the review; two stack-downs in a row stop breaker with the build record kept', async () => {
  const f = await approvedTicket();
  await drive(f, { launchOptions: watch(claudeWith(PLANNED)) });
  assert.equal((await tty(['approve', 'PMT-31', '--plan'], f.io, ['a', 'PMT-31'])).code, EXIT.OK);
  baselineFor(f);
  let n = 0;
  const down = async (o) => (o.name === 'unit' && n++ === 0 ? { outcome: 'env-fault', code: 'stack-down', id: 't-down', message: 'the services didn\'t start: db exited (1)' } : passing(o));
  const claude = claudeWith([done, { verdict: 'pass', findings: [] }], ['printf "// renamed\\n" >> app/Team.php']);
  const waits = [];
  let shift = 0;
  const clock = { now: () => new Date(Date.now() + shift), sleep: async (ms) => { waits.push(ms); shift += ms; } };
  const r = await drive(f, { launchOptions: watch(claude), steps: steps({ runBuild: (o) => runBuild({ ...o, testRun: down }) }), extra: clock });
  assert.deepEqual(r.steps.slice(0, 3).map((s) => [s.step, s.outcome]), [['build', 'env-fault'], ['recheck', 'handed-over'], ['review', 'pass']]);
  assert.ok(waits.reduce((a, b) => a + b, 0) >= 59_000, 'the 60 s wait (the real clock moves a little too)');
  const store = openStore(f.io);
  assert.equal(readRunLog(store, r.runId).lines.filter((l) => l.event === 'agent_run' && l.step === 'build').length, 1, 'no second launch');
  assert.equal(readLoop(store, 'PMT-31').rounds_used, 0);

  // Two stack-downs in a row: the breaker, the build record kept for a later recheck.
  const g = await approvedTicket();
  await drive(g, { launchOptions: watch(claudeWith(PLANNED)) });
  assert.equal((await tty(['approve', 'PMT-31', '--plan'], g.io, ['a', 'PMT-31'])).code, EXIT.OK);
  baselineFor(g);
  const always = async (o) => (o.name === 'unit' ? { outcome: 'env-fault', code: 'stack-down', id: 't-down', message: 'the services didn\'t start: db exited (1)' } : passing(o));
  const r2 = await drive(g, { launchOptions: watch(claudeWith([done], ['printf "// renamed\\n" >> app/Team.php'])), steps: steps({ runBuild: (o) => runBuild({ ...o, testRun: always }) }), extra: { sleep: async () => {} } });
  assert.equal(r2.stop.kind, 'breaker');
  assert.equal(r2.stop.fault_code, 'stack-down');
  const gs = openStore(g.io);
  const kept = JSON.parse(readFileSync(buildRecordPath(gs, 'PMT-31'), 'utf8'));
  assert.equal(kept.outcome, 'env-fault');
  assert.equal(kept.fault.code, 'stack-down');
  const trust = snapshot(g.io);
  assert.equal(nextStep({ store: gs, ticket: 'PMT-31', trust, config: trustedConfig(trust), keys: branchKeys(gs.checkout, gs.branch, gs.gitEnv) }).step, 'recheck', 'a later resume rechecks');
});

// Unit 53 (F82): MIRAI brings the integration branch up to date and switches to it itself.
import { execFileSync } from 'node:child_process';
import { prepareCheckout } from '../../src/run/checkout.js';
import { tempDir } from '../tests/run-fixture.js';

// A host whose git is a bare repo, `main` pushed; `ahead` commits only the host has. `calls` counts
// the host lookups (a fetch needs one).
function bareHost(f, { ahead = 0 } = {}) {
  const bare = join(tempDir('host53'), 'app.git');
  execFileSync('/usr/bin/git', ['init', '-q', '--bare', '-b', 'main', bare]);
  f.git('push', '-q', bare, 'main');
  if (ahead) {
    const tmp = join(tempDir('clone53'), 'c');
    execFileSync('/usr/bin/git', ['clone', '-q', bare, tmp]);
    for (let i = 0; i < ahead; i++) {
      writeFileSync(join(tmp, `host-${i}.txt`), `${i}\n`);
      execFileSync('/usr/bin/git', ['-C', tmp, 'add', '-A']);
      execFileSync('/usr/bin/git', ['-C', tmp, '-c', 'user.email=h@example.com', '-c', 'user.name=h', 'commit', '-qm', `host ${i}`]);
    }
    execFileSync('/usr/bin/git', ['-C', tmp, 'push', '-q', 'origin', 'main']);
  }
  const calls = { n: 0 };
  const hostOf = () => {
    calls.n++;
    return { pushUrl: bare, helper: null, ca: null };
  };
  const tip = () => execFileSync('/usr/bin/git', ['--git-dir', bare, 'rev-parse', 'main']).toString().trim();
  return { bare, hostOf, calls, tip };
}
const refsOf = (f) => f.git('for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads');

test('53-1: on another branch with a clean tree and the host one commit ahead: switched, fast-forwarded, one note; the run goes on to the plan', async () => {
  const f = await approvedTicket();
  const h = bareHost(f, { ahead: 1 });
  f.git('checkout', '-qb', 'feature-x');
  const r = await drive(f, { steps: steps({ runPlan: async () => ({ outcome: 'waiting' }) }), launchOptions: { hostOf: h.hostOf } });
  assert.ok(r.notes.includes('switched from feature-x to main and brought it up to date (1 new commit)'), r.notes.join('\n'));
  assert.equal(r.stop.kind, 'gate-plan', 'the run reached the plan gate');
  const store = openStore(f.io);
  assert.equal(symbolicBranch(store.checkout, 'HEAD', store.gitEnv), 'main');
  assert.equal(commitOf(store.checkout, 'refs/heads/main', store.gitEnv), h.tip());
});

test('53-1: a ticket in flight goes to its own branch, with no fetch; with the host out of reach the local refs are used with a note', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  // In flight: on its registered branch.
  const h = bareHost(f);
  f.git('checkout', '-qb', 'feature/PMT-31-x');
  f.git('commit', '-q', '--allow-empty', '-m', 'x');
  const { registerBranch } = await import('../../src/store/branches.js');
  registerBranch(store, { branch: 'feature/PMT-31-x', creation_sha: f.git('rev-parse', 'HEAD'), ticket: 'PMT-31', base_sha: f.git('rev-parse', 'main') });
  writeTicketStatus(store, { ticket: 'PMT-31', state: 'in-progress' }, { expectSeq: readTicketStatus(store, 'PMT-31').status.seq });
  f.git('checkout', '-q', 'main');
  const own = prepareCheckout({ store, cwd: f.root, env: f.env, ticket: 'PMT-31', hostOf: h.hostOf });
  assert.equal(symbolicBranch(store.checkout, 'HEAD', store.gitEnv), 'feature/PMT-31-x');
  assert.equal(h.calls.n, 0, 'no fetch for a ticket in flight');
  assert.match(own.notes[0], /switched from main to feature\/PMT-31-x/);
  // Out of reach: a ready ticket on main, the host refuses.
  const g = await approvedTicket();
  const gs = openStore(g.io);
  const off = prepareCheckout({ store: gs, cwd: g.root, env: g.env, ticket: 'PMT-31', hostOf: () => { throw new Error('no network'); } });
  assert.deepEqual(off.notes, ['couldn\'t reach the host (no network): using the local refs']);
  assert.equal(symbolicBranch(gs.checkout, 'HEAD', gs.gitEnv), 'main');
});

test('53-2: what\'s in the way, said exactly; nothing switched or moved', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  const h = bareHost(f, { ahead: 1 });
  f.git('checkout', '-qb', 'feature-x');
  writeFileSync(join(f.root, 'x.txt'), 'x\n');
  writeFileSync(join(f.root, 'app/Team.php'), '<?php\n// changed\n');
  const before = [refsOf(f), f.git('rev-parse', 'HEAD')];
  assert.throws(() => prepareCheckout({ store, cwd: f.root, env: f.env, ticket: 'PMT-31', hostOf: h.hostOf }), (e) => e.code === 'dirty-tree' && e.message === '2 uncommitted changes: modified: app/Team.php, untracked: x.txt: commit or stash them, then run it again');
  assert.deepEqual([refsOf(f), f.git('rev-parse', 'HEAD')], before);
  assert.equal(symbolicBranch(store.checkout, 'HEAD', store.gitEnv), 'feature-x');
  f.git('checkout', '-q', '--', 'app/Team.php');
  rmSync(join(f.root, 'x.txt'));
  // The local main has a commit the host's doesn't (and the host none of its own).
  const g = await approvedTicket();
  const gs = openStore(g.io);
  const gh = bareHost(g);
  g.git('commit', '-q', '--allow-empty', '-m', 'mine');
  g.git('commit', '-q', '--allow-empty', '-m', 'mine too');
  const gBefore = refsOf(g);
  assert.throws(() => prepareCheckout({ store: gs, cwd: g.root, env: g.env, ticket: 'PMT-31', hostOf: gh.hostOf }), (e) => e.message === 'your main has 2 commits the host\'s doesn\'t: push them: git push origin main');
  assert.equal(refsOf(g), gBefore);
  // Both moved: the counts.
  const b = await approvedTicket();
  const bs = openStore(b.io);
  const bh = bareHost(b, { ahead: 1 });
  b.git('commit', '-q', '--allow-empty', '-m', 'mine');
  assert.throws(() => prepareCheckout({ store: bs, cwd: b.root, env: b.env, ticket: 'PMT-31', hostOf: bh.hostOf }), (e) => /^your main \(1 commit the host's doesn't have\) and the host's \(1 you don't have\) have both moved on: bring them together first$/.test(e.message));
  // checkStart no longer prints git switch … && git pull.
  const src = readFileSync(join(fileURLToPath(new URL('../../src/run/drive.js', import.meta.url))), 'utf8');
  assert.doesNotMatch(src, /git pull --ff-only/);
});
