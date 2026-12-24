import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { SIZE, TICKETS, isProbeHome } from '../probes/rehearsal58i/config.mjs';
import { seedFiles, shape } from '../probes/rehearsal58i/docs.mjs';
import { jetTick, ticketsLeft, terminalStep } from '../probes/rehearsal58i/run.mjs';
import { setupSteps } from '../probes/rehearsal58i/setup.mjs';

// Unit 58i's rehearsal scripts (spec "Done when" 2b): their pure parts. No home, no launch, no network.
const dir = fileURLToPath(new URL('../probes/rehearsal58i/', import.meta.url));

test('58i: the seeded epic is Thudos-sized, synthetic, and the same on every run', () => {
  const files = seedFiles();
  const s = shape(files);
  assert.equal(s.documents, SIZE.documents);
  assert.equal(s.tickets, TICKETS.length);
  assert.ok(s.documents_kib > 300, `${s.documents_kib} KiB`);
  assert.deepEqual(seedFiles(), files);
  assert.equal(Object.values(files).some((t) => /thudos|BKT-/i.test(t)), false);
  assert.ok(isProbeHome('/Users/x/.mirai-probes-u58i-aB3dE9'));
});

test('58i: the ticket graph is BKT-60\'s, and the harness dry runs pass', () => {
  for (const script of ['tickets.mjs --check', 'run.mjs --dry-run', 'checks.mjs --dry-run']) {
    const [f, ...a] = script.split(' ');
    execFileSync(process.execPath, [`${dir}${f}`, ...a], { stdio: 'pipe' });
  }
});

test('58i: Jet\'s side never unparks, never approves a plan with a product question; setup approves all 19', () => {
  assert.ok(terminalStep('mirai unpark SAMPLE-620 --retry').refused);
  assert.ok(terminalStep('mirai drop SAMPLE-606').refused);
  const w = { waitingPlans: [{ ticket: 'SAMPLE-614', since: 0, question: true }], runState: 'waiting', needsSetup: [], landed: new Set(), paused: false, resumed: false, launches: [], share: 0 };
  assert.deepEqual(jetTick(w, {}, { now: 3600_000 }).actions.map((x) => x.kind), ['note']);
  assert.deepEqual(ticketsLeft({ states: {}, landed: new Set(TICKETS.map((t) => t[0])) }), []);
  assert.equal(setupSteps('/w').filter((s) => s.group === 'approve-tickets').length, TICKETS.length);
});
