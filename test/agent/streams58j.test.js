import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, utimesSync } from 'node:fs';
import { join } from 'node:path';

import { keepStream } from '../../src/agent/streams.js';
import { appendEvent, withSeq } from '../../src/store/journal.js';
import { startRun } from '../../src/store/run.js';
import { writeTicketStatus } from '../../src/store/tickets.js';
import { bkt60 } from '../helpers/bkt60.js';

// Unit 58j: an agent's transcript stays for retention.days, under one cap on the folder, and never
// goes while its ticket isn't finished. Before, the last 50 stayed: in a 19-ticket epic, the last few
// tickets of about 280 launches.
const DAY = 86_400_000;

async function epic() {
  const f = await bkt60({ keys: ['BKT-61', 'BKT-62'] });
  const { run_id: runId } = startRun(f.store, { preset: 'supervised' });
  let n = 0;
  const launch = (item, o = {}, { age = 0, text = '{"type":"result"}\n' } = {}) => {
    const id = `20261224080000-${String(++n).padStart(8, '0')}`;
    withSeq(f.store, ({ take, runLine }) => runLine(runId, take(), { item, event: 'agent_run', launch_id: id, step: 'build', role: 'developer', round: 1, tier: 'standard', model: 'm', tokens_in: 1, tokens_out: 1, turns: 1, minutes: 1, limit_share_source: 'unknown', verdict: 'pass' }));
    keepStream(f.store, id, text, o);
    const path = join(f.store.dir, 'agent-runs', `${id}.jsonl`);
    if (age) utimesSync(path, new Date(Date.now() - age), new Date(Date.now() - age));
    return path;
  };
  const merged = (ticket) => appendEvent(f.store, { type: 'mr_merged', by: 'script', ticket, target: 'integration' });
  return { ...f, launch, merged };
}

test('58j: after 60 launches in one epic the first transcript is still there', async () => {
  const f = await epic();
  const first = f.launch('BKT-61');
  for (let i = 0; i < 59; i++) f.launch('BKT-62');
  assert.ok(existsSync(first));
});

test('58j: a finished ticket\'s transcript goes after retention.days; an unfinished one\'s stays, however old', async () => {
  const f = await epic();
  writeTicketStatus(f.store, { ticket: 'BKT-61', state: 'in-progress' });
  const [done, open] = [f.launch('BKT-61', {}, { age: 91 * DAY }), f.launch('BKT-62', {}, { age: 91 * DAY })];
  f.launch('BKT-62');
  assert.ok(existsSync(done) && existsSync(open), 'neither is finished');
  f.merged('BKT-61');
  f.launch('BKT-62', { days: 100 });
  assert.ok(existsSync(done), 'younger than the setting');
  f.launch('BKT-62');
  assert.deepEqual([existsSync(done), existsSync(open)], [false, true]);
});

test('58j: over the folder\'s cap the oldest finished ones go, only until it fits', async () => {
  const f = await epic();
  const text = `${'x'.repeat(999)}\n`;
  const old = [3, 2, 1].map((d) => f.launch(d === 2 ? 'BKT-62' : 'BKT-61', {}, { age: d * DAY, text }));
  f.merged('BKT-61');
  f.launch('BKT-62', { maxBytes: 3000 }, { text });
  assert.deepEqual(old.map((p) => existsSync(p)), [false, true, true]);
});
