import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { EXIT } from '../../src/cli/exit-codes.js';
import { writeEndReport } from '../../src/reports/save.js';
import { STEPS } from '../../src/run/drive.js';
import { sendNotification } from '../../src/run/notify.js';
import { queueNotifier } from '../../src/run/queue-notify.js';
import { driveQueue } from '../../src/run/queue.js';
import { openStore } from '../../src/store/home.js';
import { approvedTicket, tty } from '../proofs/fixture.js';

// Unit 56: a three-ticket queue run (55's shape, PMT-31..33) with stand-in steps, whose end saves
// the report (56-5) and notifies through 55's notifier with a stand-in desktop channel.

export const GREEN = async () => ({ state: 'green', result: { created_at: '2026-12-10T09:00:00.000Z' }, parts: { claude_code: { version: '2.1.340' } } });

export async function threeTickets() {
  const f = await approvedTicket();
  const doc = readFileSync(join(f.root, 'docs/mirai/tickets/PMT-31.md'), 'utf8');
  for (const t of ['PMT-32', 'PMT-33']) writeFileSync(join(f.root, `docs/mirai/tickets/${t}.md`), doc.replaceAll('PMT-31', t));
  f.git('add', '-A');
  f.git('commit', '-qm', 'two more tickets');
  for (const t of ['PMT-32', 'PMT-33']) assert.equal((await tty(['approve', t, '--file', `docs/mirai/tickets/${t}.md`], f.io, ['a', t])).code, EXIT.OK);
  return f;
}

// `start`: the clock's start (a Date). `saver`: STEPS.writeRunReport's stand-in (default: 56's, with
// a green red team and no team section). Returns { f, r, sent (notifier calls), clock() }.
export async function reportRun({ f = null, start = new Date(2026, 11, 10, 14, 0, 0), saver = undefined, desktop = async () => ({ ok: true }) } = {}) {
  f ??= await threeTickets();
  let clock = start.getTime();
  const now = () => new Date(clock);
  const keys = ['PMT-31', 'PMT-32', 'PMT-33'];
  const sent = [];
  const store = openStore(f.io);
  const notifier = queueNotifier({ store, env: f.env, send: (o) => { sent.push(o); return sendNotification({ ...o, settings: { desktop: true }, deps: { desktop } }); } });
  const writeRunReport = saver === undefined ? (o) => writeEndReport({ ...o, redTeam: GREEN, team: null, now }) : saver;
  const steps = { ...STEPS, probeUsage: null, writeRunReport, runPlan: async ({ ticket }) => { clock += 60_000; return { outcome: 'waiting', path: null, gate: { gate: 'human', why: ticket === 'PMT-32' ? ['a high-risk ticket'] : [], waits: ticket === 'PMT-32' ? [{ code: 'high-risk' }] : [] } }; } };
  const r = await driveQueue({
    cwd: f.root, env: f.env, next: ({ exclude }) => { const k = keys.find((t) => !exclude.has(t)); return k ? { ticket: k, why: 'named' } : null; }, queue: { names: keys }, steps, preflight: null, usage: () => ({ go: true }), notify: notifier,
    now, sleep: async (ms) => { clock += ms; }, recheck: async () => ({ ok: true }), power: () => ({ source: 'ac', percent: 100 }), wake: () => null, caffeinate: () => ({ stop: () => {} }),
  });
  return { f, r, sent, store, now };
}
