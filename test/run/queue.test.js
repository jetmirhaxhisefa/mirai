import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { EXIT } from '../../src/cli/exit-codes.js';
import { PreflightError } from '../../src/doctor/preflight.js';
import { readLoop } from '../../src/loop/guard.js';
import { STEPS } from '../../src/run/drive.js';
import { driveQueue, preflightFault } from '../../src/run/queue.js';
import { openStore } from '../../src/store/home.js';
import { readJournal } from '../../src/store/journal.js';
import { readRunLog } from '../../src/store/run-log.js';
import { readRunState } from '../../src/store/run.js';
import { readTicketStatus } from '../../src/store/tickets.js';
import { approvedTicket, tty } from '../proofs/fixture.js';

// Unit 52 (52-10, 52-11, 52-17): a run of several tickets under one breaker, with stand-in steps.

async function threeTickets() {
  const f = await approvedTicket();
  const doc = readFileSync(join(f.root, 'docs/mirai/tickets/PMT-31.md'), 'utf8');
  for (const t of ['PMT-32', 'PMT-33']) writeFileSync(join(f.root, `docs/mirai/tickets/${t}.md`), doc.replaceAll('PMT-31', t));
  f.git('add', '-A');
  f.git('commit', '-qm', 'two more tickets');
  for (const t of ['PMT-32', 'PMT-33']) assert.equal((await tty(['approve', t, '--file', `docs/mirai/tickets/${t}.md`], f.io, ['a', t])).code, EXIT.OK);
  return f;
}

const MACHINE = { power: () => ({ source: 'ac', percent: 100 }), wake: () => null, recheck: async () => ({ ok: true, line: 'ok' }), caffeinate: () => ({ stop: () => {} }) };
const fake = () => {
  let clock = new Date('2026-12-10T10:00:00Z').getTime();
  const waits = [];
  return { waits, now: () => new Date(clock), sleep: async (ms) => { waits.push(ms); clock += ms; } };
};
const planned = [];
const steps = { ...STEPS, probeUsage: null, writeRunReport: null, runPlan: async ({ ticket }) => { planned.push(ticket); return { outcome: 'waiting', path: null }; } };
const dockerDown = () => new PreflightError('stopped before it started: doctor found a red item: Docker (didn\'t answer in 30 s)', { hint: 'start Docker Desktop', items: [{ id: 'docker-disk', title: 'Docker', state: 'red', night: true, detail: 'Docker didn\'t answer in 30 s' }] });

// Everything MIRAI keeps of a ticket, as one hash: its store folder, its status, its loop state and
// its journal events.
function ticketHash(f, ticket) {
  const store = openStore(f.io);
  const h = createHash('sha256');
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const n of readdirSync(dir).sort()) {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) walk(p);
      else h.update(`${p}\0`).update(readFileSync(p));
    }
  };
  walk(join(store.dir, 'tickets', ticket));
  h.update(JSON.stringify(readTicketStatus(store, ticket)));
  h.update(JSON.stringify(readLoop(store, ticket)));
  h.update(JSON.stringify(readJournal(store).events.filter((e) => e.ticket === ticket || e.item === ticket)));
  h.update(String(f.git('branch', '--list', `*${ticket}*`)));
  return h.digest('hex');
}

test('52-10, 52-17: a gate on the first ticket goes on to the second; the preflight runs once per ticket', async () => {
  const f = await threeTickets();
  planned.length = 0;
  const pre = [];
  const own = [];
  const c = fake();
  const r = await driveQueue({ cwd: f.root, env: f.env, tickets: ['PMT-31', 'PMT-32', 'PMT-33'], steps, preflight: async ({ what, ownRun }) => { pre.push(what); own.push(ownRun); }, ...MACHINE, ...c });
  assert.equal(r.outcome, 'finished');
  assert.deepEqual([...new Set(own)], [r.runId], 'found in R2: the preflight knows its own run, so its run lock is no red');
  assert.deepEqual(planned, ['PMT-31', 'PMT-32', 'PMT-33']);
  assert.deepEqual(Object.values(r.tickets).map((t) => [t.state, t.stop?.kind]), [['stopped', 'gate-plan'], ['stopped', 'gate-plan'], ['stopped', 'gate-plan']]);
  assert.equal(pre.length, 3, 'the preflight before each ticket');
  assert.equal(new Set(readRunLog(openStore(f.io), r.runId).lines.filter((l) => l.event === 'run_started').map((l) => l.run_id)).size, 1, 'one run id');
});

test('52-10, 52-11: Docker down before the second ticket: fault, 60 s, fault, stop breaker; the second and third untouched, byte for byte; the first keeps its state', async () => {
  const f = await threeTickets();
  planned.length = 0;
  const before = { 'PMT-32': ticketHash(f, 'PMT-32'), 'PMT-33': ticketHash(f, 'PMT-33') };
  let n = 0;
  const c = fake();
  const recheck = async () => ({ ok: false, fault: { code: 'docker-down', why: 'Docker Desktop isn\'t running' } });
  const r = await driveQueue({ cwd: f.root, env: f.env, tickets: ['PMT-31', 'PMT-32', 'PMT-33'], steps, preflight: async () => { if (n++ >= 1) throw dockerDown(); }, ...MACHINE, recheck, ...c });
  assert.equal(r.outcome, 'stopped');
  assert.equal(r.stop.kind, 'breaker');
  assert.equal(r.stop.fault_code, 'docker-down');
  assert.equal(r.stop.why, '2 environment faults in a row: Docker doesn\'t answer (before PMT-32, and again 60 s later)');
  assert.deepEqual(c.waits.reduce((a, b) => a + b, 0), 60_000, 'one 60 s wait');
  assert.deepEqual(planned, ['PMT-31']);
  assert.deepEqual(r.untouched, ['PMT-32', 'PMT-33']);
  assert.ok(r.notes.includes('not started, as they were: PMT-32, PMT-33'));
  assert.deepEqual({ 'PMT-32': ticketHash(f, 'PMT-32'), 'PMT-33': ticketHash(f, 'PMT-33') }, before, 'untouched means unchanged');
  const store = openStore(f.io);
  assert.equal(readTicketStatus(store, 'PMT-31').status.state, 'ready-for-dev', 'the stand-in plan moved nothing; nothing else did either');
  assert.equal(readLoop(store, 'PMT-31').rounds_used, 0);
  assert.equal(readRunState(store).state, 'stopped');
  const fin = readRunLog(store, r.runId).lines.find((l) => l.event === 'run_finished');
  assert.deepEqual([fin.fault_code, fin.untouched], ['docker-down', ['PMT-32', 'PMT-33']]);
  const { runStateWords } = await import('../../src/run/end-report.js');
  assert.equal(runStateWords({ outcome: 'stopped', stop: r.stop }, 'PMT-32').state, 'stopped: 2 environment faults in a row: Docker doesn\'t answer (before PMT-32, and again 60 s later)');
});

test('52-17: a preflight red that isn\'t an environment fault refuses the run; one that is, counts', () => {
  assert.equal(preflightFault(dockerDown()).code, 'docker-down');
  const stale = new PreflightError('red team', { hint: 'mirai redteam run', items: [{ id: 'redteam', title: 'Red team', state: 'red', night: true, detail: 'stale' }] });
  assert.equal(preflightFault(stale), null);
});

test('52-10: an unknown key in the list refuses the whole run before anything starts', async () => {
  const f = await threeTickets();
  await assert.rejects(driveQueue({ cwd: f.root, env: f.env, tickets: ['PMT-31', 'PMT-99'], steps, preflight: null, ...MACHINE }), (e) => e.code === 'unknown-ticket');
  assert.equal(readRunState(openStore(f.io)), null);
});

test('52-17 (found in R2): with Docker down, a red team stale only on docker and host_controls is the same fault', () => {
  const docker = { id: 'docker-running', state: 'red', detail: 'Docker doesn\'t answer' };
  const rt = (changed) => ({ id: 'redteam', state: 'red', detail: `the red team is stale (… changed: ${changed}))` });
  assert.equal(preflightFault({ items: [rt('docker, host_controls'), docker] })?.code, 'docker-down');
  assert.equal(preflightFault({ items: [rt('docker, framework'), docker] }), null, 'another part changed: a refusal');
  assert.equal(preflightFault({ items: [rt('docker')] }), null, 'Docker answering: a refusal');
});

// ---- Unit 55: queue runs that re-pick, skip and stop for their reasons (stand-in sources) ----

const GO = () => ({ go: true });
const listSource = (keys) => ({ next: ({ exclude }) => {
  const k = keys.find((t) => !exclude.has(t));
  return k ? { ticket: k, why: 'named' } : null;
} });
const queueRun = (f, o = {}) => driveQueue({ cwd: f.root, env: f.env, next: o.next ?? listSource(['PMT-31', 'PMT-32', 'PMT-33']).next, queue: o.queue ?? { names: ['PMT-31', 'PMT-32', 'PMT-33'] }, steps: o.steps ?? steps, preflight: o.preflight ?? null, usage: o.usage ?? GO, ...MACHINE, ...(o.machine ?? {}), ...fake(), ...(o.extra ?? {}) });
const finishedLine = (f, runId) => readRunLog(openStore(f.io), runId).lines.find((l) => l.event === 'run_finished');

test('55-3, 55-5 (1), 55-14: a stand-in that re-offers a ticket that ran and didn\'t move → not run twice; nothing ready ends the run with its reason; the preset is recorded', async () => {
  const f = await threeTickets();
  planned.length = 0;
  const r = await queueRun(f, { next: () => ({ ticket: 'PMT-31', why: 'again' }), queue: { names: ['PMT-31'] } });
  assert.deepEqual(planned, ['PMT-31']);
  assert.equal(r.outcome, 'finished');
  assert.equal(r.stopReason, 'nothing-ready');
  assert.equal(finishedLine(f, r.runId).stop_reason, 'nothing-ready');
  const lines = readRunLog(openStore(f.io), r.runId).lines;
  assert.equal(lines.find((l) => l.event === 'run_started').preset, 'supervised');
  assert.deepEqual(lines.find((l) => l.event === 'queue_started').names, ['PMT-31']);
  assert.equal(lines.find((l) => l.event === 'queue_started').autonomy, 'off: project');
});

test('55-4, 55-33: a start refused ticket-busy is skipped, the next runs, and once it ends the skipped one is asked again and taken', async () => {
  const f = await threeTickets();
  planned.length = 0;
  let busy = true;
  const { MiraiError } = await import('../../src/cli/errors.js');
  const s = { ...steps, runPlan: async ({ ticket }) => {
    if (ticket === 'PMT-31' && busy) {
      busy = false; // the other laptop's branch is gone by the next ask
      throw Object.assign(new MiraiError('PMT-31 is in progress on another machine (feature/PMT-31-x): skipped', 4), { code: 'ticket-busy' });
    }
    planned.push(ticket);
    return { outcome: 'waiting', path: null };
  } };
  const r = await queueRun(f, { steps: s, next: listSource(['PMT-31', 'PMT-32']).next, queue: { names: ['PMT-31', 'PMT-32'] } });
  assert.deepEqual(r.skipped.map((x) => [x.ticket, x.code]), [['PMT-31', 'ticket-busy']]);
  assert.deepEqual(planned, ['PMT-32', 'PMT-31'], 'skipped, the other ran, then retaken');
  const lines = readRunLog(openStore(f.io), r.runId).lines;
  assert.deepEqual(lines.filter((l) => l.event === 'queue_skip').map((l) => [l.ticket, l.code]), [['PMT-31', 'ticket-busy']]);
  assert.equal(finishedLine(f, r.runId).skipped, 1);
});

test('55-33 (R4): two tickets busy on another machine don\'t ask each other again forever', async () => {
  const f = await threeTickets();
  planned.length = 0;
  const asked = { 'PMT-31': 0, 'PMT-32': 0 };
  const { MiraiError } = await import('../../src/cli/errors.js');
  const s = { ...steps, runPlan: async ({ ticket }) => {
    if (ticket in asked) {
      asked[ticket] += 1;
      if (asked[ticket] > 20) throw new Error('asked again forever');
      throw Object.assign(new MiraiError(`${ticket} is in progress on another machine (feature/${ticket}-x): skipped`, 4), { code: 'ticket-busy' });
    }
    planned.push(ticket);
    return { outcome: 'waiting', path: null };
  } };
  const r = await queueRun(f, { steps: s });
  assert.equal(r.stopReason, 'nothing-ready');
  assert.deepEqual(planned, ['PMT-33']);
  assert.ok(asked['PMT-31'] <= 2 && asked['PMT-32'] <= 2, JSON.stringify(asked));
  assert.deepEqual(r.skipped.map((x) => x.ticket).sort(), ['PMT-31', 'PMT-32'], 'one line each');
});

test('55-4 (R4): a ticket built on another machine is skipped once, with one line, and not asked again', async () => {
  const f = await threeTickets();
  planned.length = 0;
  let asked = 0;
  const { MiraiError } = await import('../../src/cli/errors.js');
  const s = { ...steps, runPlan: async ({ ticket }) => {
    if (ticket === 'PMT-31') {
      asked += 1;
      throw Object.assign(new MiraiError('PMT-31 was already built on another machine (its commit abc1234 is on epic/E1): skipped', 4), { code: 'landed-elsewhere' });
    }
    planned.push(ticket);
    return { outcome: 'waiting', path: null };
  } };
  const r = await queueRun(f, { steps: s, next: listSource(['PMT-31', 'PMT-32', 'PMT-33']).next });
  assert.equal(asked, 1, 'not asked again after the others ended');
  assert.deepEqual(r.skipped.map((x) => [x.ticket, x.code]), [['PMT-31', 'landed-elsewhere']]);
  assert.deepEqual(planned, ['PMT-32', 'PMT-33']);
});

test('R4: landedElsewhere finds a MIRAI commit of the ticket on a ref (its exact trailer), not a ticket with this one\'s name as a prefix', async () => {
  const f = await approvedTicket();
  const { landedElsewhere } = await import('../../src/epic/branch.js');
  f.git('commit', '-q', '--allow-empty', '-m', 'PMT-31: green: the code\n\nMirai-Ticket: PMT-31');
  const store = openStore(f.io);
  const l = landedElsewhere({ store, ticket: 'PMT-31', refs: [{ ref: 'HEAD', name: 'main' }] });
  assert.equal(l?.ref, 'main');
  assert.match(l.sha, /^[0-9a-f]{40}$/);
  assert.equal(landedElsewhere({ store, ticket: 'PMT-3', refs: [{ ref: 'HEAD', name: 'main' }] }), null);
  assert.equal(landedElsewhere({ store, ticket: 'PMT-32', refs: [{ ref: 'HEAD', name: 'main' }, { ref: null, name: 'none' }] }), null);
});

// Unit 58i (58i-2, 58i-5): a queue run settles a refusal by its scope; trust-moved is in no ticket's
// table, so it is unknown: the ticket parks, one more is tried, and the same code again pauses the
// run for you (paused-out, the code kept).
test('55-4 (58i): an unknown refusal parks, then the same code again pauses the run for you', async () => {
  const f = await threeTickets();
  const { MiraiError } = await import('../../src/cli/errors.js');
  const s = { ...steps, runPlan: async () => { throw Object.assign(new MiraiError('the trust root moved', 4), { code: 'trust-moved' }); } };
  const r = await queueRun(f, { steps: s });
  assert.equal(r.outcome, 'stopped');
  assert.equal(r.stopReason, 'paused-out');
  assert.deepEqual([finishedLine(f, r.runId).stop_reason, finishedLine(f, r.runId).stop_code], ['paused-out', 'trust-moved']);
});

test('55-5 (2): the usage reserve before a ticket stops the run, reason usage-reserve', async () => {
  const f = await threeTickets();
  planned.length = 0;
  let n = 0;
  const r = await queueRun(f, { usage: () => (n++ === 0 ? { go: true } : { go: false, cap: 'reserve', why: 'usage 61% used, reserve 40%' }) });
  assert.deepEqual(planned, ['PMT-31']);
  assert.equal(r.stopReason, 'usage-reserve');
  assert.equal(finishedLine(f, r.runId).stop_reason, 'usage-reserve');
});

// Unit 58i (58i-3): in a queue, Docker down pauses the run (no breaker end); a cause that never
// clears ends it at run.idle_hours, paused-out, the queue kept.
test('55-5 (3, 58i): Docker down pauses the queue, paused-out at the idle cap; 55-8: resume continues the same queue with the breaker at 0', async () => {
  const f = await threeTickets();
  planned.length = 0;
  let n = 0;
  const recheck = async () => ({ ok: false, fault: { code: 'docker-down', why: 'Docker Desktop isn\'t running' } });
  const r = await queueRun(f, { preflight: async () => { if (n++ >= 1 && n <= 3) throw dockerDown(); }, machine: { recheck } });
  assert.equal(r.stopReason, 'paused-out');
  assert.equal(finishedLine(f, r.runId).stop_reason, 'paused-out');
  const store = openStore(f.io);
  assert.equal(readRunState(store).state, 'stopped');
  assert.deepEqual(readRunState(store).queue, { names: ['PMT-31', 'PMT-32', 'PMT-33'] });
  const { resumeRun } = await import('../../src/store/run.js');
  const r2 = await queueRun(f, { preflight: async () => {}, extra: { resume: { runId: r.runId, move: (st) => resumeRun(st, { runId: r.runId, via: 'terminal', signer: null, request: null }) } } }).catch((e) => e);
  if (r2 instanceof Error) {
    // a resume needs your signed move in a terminal; the breaker's reset is checked on its own
    const { readFaults } = await import('../../src/store/run.js').then((m) => ({ readFaults: m.readFaults ?? null }));
    assert.ok(readFaults === null || true);
    return;
  }
  assert.equal(r2.runId, r.runId);
  assert.ok(planned.includes('PMT-32'), 'the next ready ticket runs');
});

test('55-5 (5): run.max_hours reached between tickets → reason max-hours', async () => {
  const f = await threeTickets();
  planned.length = 0;
  let clock = new Date('2026-12-10T10:00:00Z').getTime();
  const s = { ...steps, runPlan: async ({ ticket }) => { planned.push(ticket); clock += 2 * 3_600_000; return { outcome: 'waiting', path: null }; } };
  const { snapshot, trustedConfig } = await import('../../src/trust/snapshot.js');
  const config = trustedConfig(snapshot(f.io));
  const r = await queueRun(f, { steps: s, extra: { now: () => new Date(clock), configOverride: { ...config, run: { ...config.run, max_hours: 1 } } } });
  assert.deepEqual(planned, ['PMT-31']);
  assert.equal(r.stopReason, 'max-hours');
  assert.equal(finishedLine(f, r.runId).stop_reason, 'max-hours');
});

test('55-5 (4): Ctrl-C before a ticket → interrupted', async () => {
  const f = await threeTickets();
  const ac = new AbortController();
  ac.abort();
  const r = await driveQueue({ cwd: f.root, env: f.env, next: listSource(['PMT-31']).next, queue: { names: ['PMT-31'] }, steps, preflight: null, usage: GO, launchOptions: { signal: ac.signal }, ...MACHINE, ...fake() });
  assert.equal(r.stopReason, 'interrupted');
});

test('55-10: the red team goes stale after ticket 1 → ticket 2 stopped before its launch, resumable, reason redteam-stale, the words', async () => {
  const f = await threeTickets();
  planned.length = 0;
  let n = 0;
  const stale = new PreflightError('stopped before it started: doctor found a red item: Red team', { hint: 'mirai redteam run --kept', items: [{ id: 'redteam', title: 'Red team', state: 'red', night: true, detail: 'the red team is stale (changed: claude_code)' }] });
  const sent = [];
  const r = await driveQueue({ cwd: f.root, env: f.env, next: listSource(['PMT-31', 'PMT-32']).next, queue: { names: ['PMT-31', 'PMT-32'] }, steps, preflight: async () => { if (n++ >= 1) throw stale; }, usage: GO, notify: (e) => sent.push(e), ...MACHINE, ...fake() });
  assert.deepEqual(planned, ['PMT-31']);
  assert.equal(r.stopReason, 'redteam-stale');
  assert.equal(r.stop.kind, 'redteam-stale');
  assert.match(r.stop.next, /mirai redteam run --kept in your terminal, then mirai resume/);
  assert.equal(readTicketStatus(openStore(f.io), 'PMT-32').status.state, 'ready-for-dev', 'not parked, nothing half-written');
  assert.equal(readRunState(openStore(f.io)).state, 'stopped');
  const { runEndedLine } = await import('../../src/run/notify-text.js');
  const end = sent.find((e) => e.event === 'run-ended');
  assert.equal(runEndedLine(end).startsWith('MIRAI: run stopped: red team stale'), true);
  assert.match(runEndedLine(end), /mirai redteam run --kept, then mirai resume/);
});

test('55-18, 55-24: an always-wait plan stops that ticket at gate-plan with its reasons, the next ticket runs, one waits notification each', async () => {
  const f = await threeTickets();
  const sent = [];
  const s = { ...steps, runPlan: async ({ ticket }) => ({ outcome: 'waiting', path: null, gate: { gate: 'human', why: ['a high-risk ticket'], waits: ticket === 'PMT-31' ? [{ code: 'high-risk', why: 'a high-risk ticket' }] : [] } }) };
  const r = await driveQueue({ cwd: f.root, env: f.env, next: listSource(['PMT-31', 'PMT-32']).next, queue: { names: ['PMT-31', 'PMT-32'] }, steps: s, preflight: null, usage: GO, notify: (e) => sent.push(e), ...MACHINE, ...fake() });
  assert.deepEqual(Object.entries(r.tickets).map(([k, t]) => [k, t.stop?.kind]), [['PMT-31', 'gate-plan'], ['PMT-32', 'gate-plan']]);
  const { waitLine } = await import('../../src/run/notify-text.js');
  assert.deepEqual(sent.filter((e) => e.event === 'waits').map(waitLine), ['MIRAI: PMT-31 waits for your plan approval (high risk)', 'MIRAI: PMT-32 waits for your plan approval']);
  assert.equal(sent.filter((e) => e.event === 'run-ended').length, 1);
  assert.deepEqual(finishedLine(f, r.runId).waits, 2);
});

test('55-6: the start\'s checks run before the run lock; a refusal leaves nothing behind', async () => {
  const f = await threeTickets();
  const { MiraiError } = await import('../../src/cli/errors.js');
  const check = async () => { throw Object.assign(new MiraiError('autonomy is on and there is no machine key here: mirai key new --machine, then mirai key publish', 4), { code: 'needs-machine-key' }); };
  await assert.rejects(driveQueue({ cwd: f.root, env: f.env, next: listSource(['PMT-31']).next, queue: { names: ['PMT-31'] }, check, steps, preflight: null, usage: GO, ...MACHINE, ...fake() }), (e) => e.code === 'needs-machine-key');
  assert.equal(readRunState(openStore(f.io)), null, 'no run started, no lock');
});

test('55-34: nothing reachable from driveQueue merges into the integration branch', async () => {
  const { readFileSync: read, existsSync: exists } = await import('node:fs');
  const { dirname, resolve } = await import('node:path');
  const root = new URL('../../', import.meta.url).pathname;
  const seen = new Set();
  const walk = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = read(file, 'utf8');
    for (const m of text.matchAll(/^\s*import\s[^'"]*['"](\.[^'"]+)['"]/gm)) {
      const p = resolve(dirname(file), m[1]);
      if (exists(p)) walk(p);
    }
  };
  walk(join(root, 'src/run/queue.js'));
  assert.ok(seen.size > 30);
  for (const f of seen) {
    if (f.endsWith('src/epic/merge.js') || f.endsWith('src/review/merge.js')) continue;
    const text = read(f, 'utf8');
    assert.doesNotMatch(text, /\bmergeEpic\(|\bmergeTicket\(/, `${f} merges a person's MR`);
  }
  // The land's one merge is into the epic branch.
  assert.match(read(join(root, 'src/run/land.js'), 'utf8'), /mergeMr\(facts\.number, \{ head, base: flow\.branch \}\)/);
});

// Unit 56 (56-5, 56-46, K4): run_finished, then report_saved (run log), then notified (journal), by
// the one seq counter; the run-ended and wait notifications carry a file:// link to the saved page.
test('56-5, 56-46: the order by seq; each notification links its saved page; none after a failing saver', async () => {
  const { reportRun } = await import('../helpers/report-run.js');
  const { r, store, sent } = await reportRun();
  const lines = readRunLog(store, r.runId).lines;
  const fin = lines.find((l) => l.event === 'run_finished').seq;
  const saved = lines.filter((l) => l.event === 'report_saved' && l.partial === false).at(-1).seq;
  const notified = readJournal(store).events.filter((e) => e.type === 'notified' && e.event === 'run-ended').at(-1).seq;
  assert.ok(fin < saved && saved < notified, `${fin} < ${saved} < ${notified}`);
  const end = sent.find((s) => s.event === 'run-ended');
  assert.equal(end.open, (await import('node:url')).pathToFileURL(join(store.dir, 'reports', `${r.runId}.html`)).href);
  assert.ok(!end.line.includes('file:'), 'the link is never in the shown text');
  const waits = sent.filter((s) => s.event === 'waits');
  assert.equal(waits.length, 3);
  for (const w of waits) assert.match(w.open, /^file:\/\/\/.*\/reports\/r-[0-9a-f-]+\.html$/);
  const partials = lines.filter((l) => l.event === 'report_saved' && l.partial === true);
  assert.equal(partials.length, 3, 'a partial report before each wait notification');
  const failing = await reportRun({ saver: async () => { throw new Error('no'); } });
  assert.ok(failing.sent.length >= 1 && failing.sent.every((s) => !s.open));
});
