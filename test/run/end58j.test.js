import { test } from 'node:test';
import { chmodSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

import { endFields } from '../../src/run/queue.js';
import { buildRunLine, readRunLog } from '../../src/store/run-log.js';
import { approveAll, bkt60, runBkt60 } from '../helpers/bkt60.js';

// Unit 58j (F313): every end of a queue run says why, by which rule and what's next. Before, only a
// refusal said why, and a run that found nothing ready said none of the three.

const ends = {
  'nothing ready, a plan waits': [null, { waits: [{ ticket: 'BKT-68', kind: 'gate-plan' }, { ticket: 'BKT-61', kind: 'parked' }], skipped: [{ ticket: 'BKT-70', code: 'ticket-busy' }] }],
  'nothing ready, all ended': [null, {}],
  'interrupted': [{ kind: 'interrupted', why: 'stopped by you', next: 'continue: mirai resume' }],
  'waiting': [{ kind: 'waiting', code: 'waiting', why: 'nothing was ready for 24 h (run.idle_hours); the queue is kept', next: 'mirai inbox, then mirai resume' }],
  'refused': [{ kind: 'refused', code: 'dirty-tree', why: 'the work tree has uncommitted changes', next: 'commit them' }],
  'max-hours': [{ kind: 'max-hours', code: 'max-hours', why: 'the run reached run.max_hours', next: 'continue: mirai resume' }],
  'error': [{ kind: 'error', code: 'unexpected-error', why: 'run stopped: an unexpected error', next: 'mirai resume' }],
};
for (const [name, args] of Object.entries(ends)) {
  test(`58j (F313): a run that ended (${name}) says why, the rule and the next step, in words the run log takes`, () => {
    const f = endFields(...args);
    for (const k of ['stop_why', 'stop_scope', 'stop_rule', 'stop_next']) assert.ok(f[k], `${k} in ${JSON.stringify(f)}`);
    buildRunLine('r-20261224-120000-abcd', 9, { item: 'run', event: 'run_finished', tickets_done: 0, tickets_parked: 0, limit_share: 0, ...f });
  });
}

test('58j (F313): the tickets an ended run leaves are named, a queue\'s end line carries it all', { timeout: 120_000 }, async () => {
  assert.equal(endFields(...ends['nothing ready, a plan waits']).stop_why, 'nothing more is ready; not finished: BKT-68 (gate-plan), BKT-61 (parked), BKT-70 (ticket-busy)');
  const f = await bkt60({ keys: ['BKT-61'] });
  const { r } = await runBkt60(f, { idleWait: false, you: approveAll });
  const fin = readRunLog(f.store, r.runId).lines.find((l) => l.event === 'run_finished');
  assert.deepEqual([fin.stop_reason, fin.stop_rule, fin.stop_next], ['nothing-ready', 'end: nothing-ready', 'mirai inbox']);
  assert.match(fin.stop_why, /not finished: BKT-61 \(gate-plan\)/);
  // One that waits for a ticket that isn't there is named too, never "every ticket ended".
  const g = await bkt60({ keys: ['BKT-68'] });
  const end = await runBkt60(g, { idleWait: false });
  assert.match(readRunLog(g.store, end.r.runId).lines.find((l) => l.event === 'run_finished').stop_why, /not finished: BKT-68 \(after BKT-61\)/);
});

// 58j-S1 (seed 1215): git couldn't switch to the integration branch, and the store took no writes, so the
// ticket stayed ready and was picked again at once, for ever, at full speed.
test('58j-S1: a ready ticket that can neither start nor be parked is picked once, and the run ends', { timeout: 60_000 }, async () => {
  const f = await bkt60({ keys: ['BKT-62'].concat('BKT-61') });
  f.git('switch', '-qc', 'side');
  const lock = join(f.root, '.git', 'index.lock');
  const dir = join(f.store.dir, 'tickets', 'BKT-61');
  writeFileSync(lock, '');
  chmodSync(dir, 0o500);
  try {
    const { r, seen } = await runBkt60(f, { idleWait: false });
    assert.equal(readRunLog(f.store, r.runId).lines.filter((l) => l.event === 'queue_pick' && l.ticket === 'BKT-61').length, 1);
    assert.deepEqual(seen.plan, []);
  } finally {
    chmodSync(dir, 0o700);
    rmSync(lock);
  }
});
