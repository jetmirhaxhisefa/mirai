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
