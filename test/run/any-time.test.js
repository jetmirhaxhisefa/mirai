import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { EXIT } from '../../src/cli/exit-codes.js';
import { STEPS } from '../../src/run/drive.js';
import { runEndedLine, waitLine } from '../../src/run/notify-text.js';
import { driveQueue } from '../../src/run/queue.js';
import { openStore } from '../../src/store/home.js';
import { readRunLog } from '../../src/store/run-log.js';
import { approvedTicket, tty } from '../proofs/fixture.js';

// Unit 55 (55-40, Jet): 14:00 and 03:00 behave the same. The same three-ticket queue, with stand-in
// steps, run with the clock at 14:00 and at 03:00 local time: the same events in the same order, the
// same notifications' text, the same end.

async function threeTickets() {
  const f = await approvedTicket();
  const doc = readFileSync(join(f.root, 'docs/mirai/tickets/PMT-31.md'), 'utf8');
  for (const t of ['PMT-32', 'PMT-33']) writeFileSync(join(f.root, `docs/mirai/tickets/${t}.md`), doc.replaceAll('PMT-31', t));
  f.git('add', '-A');
  f.git('commit', '-qm', 'two more tickets');
  for (const t of ['PMT-32', 'PMT-33']) assert.equal((await tty(['approve', t, '--file', `docs/mirai/tickets/${t}.md`], f.io, ['a', t])).code, EXIT.OK);
  return f;
}

async function runAt(hour) {
  const f = await threeTickets();
  let clock = new Date(2026, 11, 10, hour, 0, 0).getTime();
  const sent = [];
  const keys = ['PMT-31', 'PMT-32', 'PMT-33'];
  const steps = { ...STEPS, probeUsage: null, writeRunReport: null, runPlan: async ({ ticket }) => { clock += 60_000; return { outcome: 'waiting', path: null, gate: { gate: 'human', why: ticket === 'PMT-32' ? ['a high-risk ticket'] : [], waits: ticket === 'PMT-32' ? [{ code: 'high-risk' }] : [] } }; } };
  const r = await driveQueue({
    cwd: f.root, env: f.env, next: ({ exclude }) => { const k = keys.find((t) => !exclude.has(t)); return k ? { ticket: k, why: 'named' } : null; }, queue: { names: keys }, steps, preflight: null, usage: () => ({ go: true }), notify: (e) => sent.push(e),
    now: () => new Date(clock), sleep: async (ms) => { clock += ms; }, recheck: async () => ({ ok: true }), power: () => ({ source: 'ac', percent: 100 }), wake: () => null, caffeinate: () => ({ stop: () => {} }),
  });
  const events = readRunLog(openStore(f.io), r.runId).lines.map((l) => [l.event, l.ticket ?? l.item ?? null, l.stop_reason ?? l.to ?? null]);
  const lines = sent.map((e) => (e.event === 'waits' ? waitLine(e) : runEndedLine(e)));
  return { outcome: r.outcome, reason: r.stopReason, order: r.order, events, lines, autoApproved: r.autoApproved };
}

test('55-40: the queue at 14:00 and at 03:00 local: the same events, order, notifications and end', async () => {
  const day = await runAt(14);
  const night = await runAt(3);
  assert.deepEqual(night, day);
  assert.equal(day.reason, 'nothing-ready');
  assert.deepEqual(day.order, ['PMT-31', 'PMT-32', 'PMT-33']);
  assert.ok(day.lines.includes('MIRAI: PMT-32 waits for your plan approval (high risk)'));
});
