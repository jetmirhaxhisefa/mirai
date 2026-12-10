import { test } from 'node:test';
import assert from 'node:assert/strict';

import { PROBE_EVERY_MS, waitForReset } from '../../src/run/pause.js';
import { openStore } from '../../src/store/home.js';
import { readRunState, startRun } from '../../src/store/run.js';
import { installed } from '../tests/run-fixture.js';

// Unit 52 (52-15, design/01 §8 step 2): a 5-hour limit whose reset time Claude Code didn't give: a
// probe every 30 minutes within run.max_wait_minutes and run.stop_by, on a fake clock.
function paused() {
  const f = installed();
  const store = openStore({ cwd: f.root, env: f.env });
  startRun(store, { preset: 'supervised' });
  let clock = new Date('2026-12-10T10:00:00Z').getTime();
  const probes = [];
  return {
    store, probes, at: () => clock,
    base: (answers) => ({
      store, runId: readRunState(store).run_id, ticket: 'PMT-31', step: 'review', line: { limit_window: 'five_hour' },
      now: () => new Date(clock), sleep: async (ms) => { clock += ms; },
      probe: async () => { probes.push(clock); return { outcome: answers[probes.length - 1] ?? 'ok' }; },
    }),
  };
}

test('52-15: no resets_at: probes at 30 and 60 min, the run resumes after the second passes', async () => {
  const p = paused();
  const t0 = p.at();
  const r = await waitForReset({ ...p.base(['usage-limit', 'ok']), config: {} });
  assert.deepEqual(r, { resumed: true });
  assert.equal(PROBE_EVERY_MS, 30 * 60_000);
  assert.deepEqual(p.probes.map((t) => (t - t0) / 60_000), [30, 60]);
  assert.equal(readRunState(p.store).state, 'running');
});

test('52-15: max_wait_minutes = 45: one probe at 30 min, then a stop; no probe at all: the old stop', async () => {
  const p = paused();
  const r = await waitForReset({ ...p.base(['usage-limit']), config: { run: { max_wait_minutes: 45 } } });
  assert.equal(r.stop.kind, 'limit');
  assert.match(r.stop.why, /longer than run\.max_wait_minutes \(45\)/);
  assert.equal(p.probes.length, 1);
  assert.equal(readRunState(p.store).state, 'stopped');
  const q = paused();
  const none = await waitForReset({ ...q.base([]), probe: null, config: {} });
  assert.match(none.stop.why, /didn't say when it resets/);
});
