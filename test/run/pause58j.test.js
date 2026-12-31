import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:net';

import { MiraiError } from '../../src/cli/errors.js';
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

// ---- F372: the internet gone during an unattended run ----

test('F372: outages of hours, three on one ticket: the run waits and goes on by itself, parks nothing, launches little', { timeout: 120_000 }, async () => {
  const f = await bkt60({ keys: KEYS });
  let down = 0;
  let launches = 0;
  // Each outage: the step's two launches fail, then the network check says no for 5 hours.
  const flaky = { network: async () => (down += 1) % 151 === 0 };
  const { r, seen, events, notified, clock, started } = await runBkt60(f, {
    you: approveAll, extra: { causes: flaky },
    wrap: (steps) => ({ ...steps, runBuild: async (o) => {
      if (o.ticket === 'BKT-61' && (launches += 1) <= 6) return { outcome: 'env-fault', why: 'no internet', launch: { id: 'l-1', outcome: 'env-fault', fault_code: 'offline', why: 'no internet: Claude\'s API can\'t be reached' } };
      return steps.runBuild(o);
    } }),
  });
  assert.equal(launches, 7, 'two per outage, then the one that works');
  assert.deepEqual(linesOf(f, r, 'run_paused').map((l) => [l.code, l.resumes]), Array(3).fill(['offline', 'auto']));
  assert.equal(linesOf(f, r, 'run_resumed').length, 3);
  assert.deepEqual(linesOf(f, r, 'queue_park'), [], 'nothing parked');
  assert.ok(clock() - started >= 15 * 3_600_000, 'three times 5 hours');
  assert.equal(seen.plan.filter((t) => t === 'BKT-61').length, 1, 'the finished plan is kept');
  assert.ok(seen.build.includes('BKT-61') && seen.build.includes('BKT-62'), 'both were built');
  assert.ok(events.some((e) => /^run paused: no internet: Claude's API can't be reached; MIRAI checks every 2 min and goes on when the network answers/.test(e.line ?? '')));
  assert.ok(notified.some((e) => e.event === 'paused' && e.reason === 'offline' && e.cause === 'network'));
});

test('F372: "no internet" again and again while the network answers: the ticket parks with a clear message, the run goes on', { timeout: 120_000 }, async () => {
  const f = await bkt60({ keys: KEYS });
  let launches = 0;
  const why = 'no internet: Claude\'s API can\'t be reached: Claude Code started without a network and named no folders';
  const { r } = await runBkt60(f, {
    you: approveAll, extra: { causes },
    wrap: (steps) => ({ ...steps, runBuild: async (o) => {
      if (o.ticket !== 'BKT-61') return steps.runBuild(o);
      launches += 1;
      return { outcome: 'env-fault', why, launch: { id: 'l-1', outcome: 'env-fault', fault_code: 'offline', why } };
    } }),
  });
  assert.equal(launches, 6, 'two launches, three times');
  assert.deepEqual(linesOf(f, r, 'queue_park').map((l) => [l.ticket, l.reason, l.code]), [['BKT-61', 'refused', 'offline']]);
  assert.match(readTicketStatus(f.store, 'BKT-61').status.note, /the network answers, but Claude Code still .*named no folders/);
  assert.equal(r.stopReason, 'waiting', 'the run itself went on; what is left waits for you (BKT-62 comes after BKT-61)');
});

test('F372: the network check opens a connection: a name that resolves isn\'t enough', async (t) => {
  const { reaches } = await import('../../src/run/causes.js');
  const server = createServer().listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const { port } = server.address();
  assert.equal(await reaches('localhost', port), true);
  server.close();
  await once(server, 'close');
  assert.equal(await reaches('localhost', port), false, 'localhost resolves, nothing answers');
});

test('F372: three outages of hours at one host or git call: the run waits each time and parks nothing', { timeout: 240_000 }, async () => {
  for (const code of ['host-transient', 'host-failed', 'git-timeout']) {
    const f = await bkt60({ keys: KEYS });
    let asked = 0;
    let calls = 0;
    // Three outages of 5 hours, each found by the call that failed.
    const { r, clock, started } = await runBkt60(f, {
      you: approveAll, extra: { causes: { network: async () => (asked += 1) % 151 === 0 } },
      wrap: (steps) => ({ ...steps, runBuild: async (o) => {
        // `host-failed` has one more try of its own first (src/run/again.js).
        if (o.ticket === 'BKT-61' && (calls += 1) <= (code === 'host-failed' ? 4 : 3)) throw Object.assign(new MiraiError('gh api failed: timed out after 60 s', 4), { code });
        return steps.runBuild(o);
      } }),
    });
    assert.deepEqual(linesOf(f, r, 'queue_park'), [], code);
    assert.equal(linesOf(f, r, 'run_resumed').length, 3, code);
    assert.ok(clock() - started >= 15 * 3_600_000, code);
  }
});

test('F372: a host or git call that fails while the network answers still parks its ticket at once', { timeout: 120_000 }, async () => {
  const f = await bkt60({ keys: KEYS });
  const { r } = await runBkt60(f, { idleWait: false, forced: { 'BKT-61': 'git-timeout' }, extra: { causes } });
  assert.deepEqual(linesOf(f, r, 'queue_park').map((l) => [l.ticket, l.code]), [['BKT-61', 'git-timeout']]);
  assert.deepEqual(linesOf(f, r, 'run_paused'), []);
});
