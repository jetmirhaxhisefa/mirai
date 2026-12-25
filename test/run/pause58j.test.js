import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readRunLog } from '../../src/store/run-log.js';
import { readTicketStatus } from '../../src/store/tickets.js';
import { approveAll, bkt60, runBkt60 } from '../helpers/bkt60.js';

// Unit 58j: the sequence test's first find (test/state/). A host that failed for a moment paused the
// run; its cause cleared, and the ticket it had stopped was never taken again: the run ended as
// "nothing ready", exit 0, with the whole epic behind that ticket.

const KEYS = ['BKT-62', 'BKT-61'];
const causes = { network: async () => true };
const linesOf = (f, r, event) => readRunLog(f.store, r.runId).lines.filter((l) => l.event === event);

for (const idleWait of [false, true]) test(`58j: after a pause whose cause cleared, the ticket it stopped is taken again (${idleWait ? 'a run that waits' : 'a run that ends'})`, { timeout: 120_000 }, async () => {
  const f = await bkt60({ keys: KEYS });
  const { seen } = await runBkt60(f, {
    idleWait, forced: (ticket, n) => (ticket === 'BKT-61' && n === 0 ? 'host-transient' : null),
    you: ({ state, approve, marks }) => {
      if (state === 'waiting' && seenPlans(f) && !marks['BKT-61']) approve('BKT-61');
    },
    extra: { causes },
  });
  assert.equal(seen.plan.filter((t) => t === 'BKT-61').length, 2, 'planned again after the pause');
});
const seenPlans = (f) => readTicketStatus(f.store, 'BKT-61')?.status?.state === 'in-progress';

test('58j: a host that keeps failing the same ticket parks it after two more tries, and the run goes on', { timeout: 120_000 }, async () => {
  const f = await bkt60({ keys: KEYS });
  const { r, seen } = await runBkt60(f, { idleWait: false, forced: { 'BKT-61': 'host-transient' }, extra: { causes } });
  assert.equal(seen.plan.length, 3, 'the first try and two more');
  assert.deepEqual(linesOf(f, r, 'queue_park').map((l) => [l.ticket, l.reason, l.code]), [['BKT-61', 'refused', 'host-transient']]);
  assert.equal(readTicketStatus(f.store, 'BKT-61').status.state, 'blocked');
});

// Seed 27219: while main and the epic conflict, the epic's flow reads `blocked`.
test('58j: a ticket that stops for you while its epic is blocked by a conflict is parked too, so it holds nothing after your merge', { timeout: 120_000 }, async () => {
  const f = await bkt60({ keys: KEYS });
  const { r } = await runBkt60(f, { epicFlow: true, you: approveAll, blocks: (ticket, n) => (ticket === 'BKT-61' && n === 0 ? { needs: 'BKT-62' } : null), extra: { flowOf: () => 'blocked' } });
  assert.ok(linesOf(f, r, 'queue_park').some((l) => l.ticket === 'BKT-61'), JSON.stringify([r.stop, r.notes]));
});
