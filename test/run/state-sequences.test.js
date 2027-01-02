import { test } from 'node:test';
import assert from 'node:assert/strict';

import { failureText, runSeeds } from '../state/run.js';
import { KNOWN, knownAs } from '../state/known.js';

// Unit 58j (S1): MIRAI's state under random orders of what agents, hosts, crashes and you do: a small
// epic and a lone ticket through the real commands, queue, steps, store and git, with stand-in agents
// (test/state/). After every step: a retry leads to something new; no old result is read as the
// current one; a rejected plan never lands; what could run, runs; MIRAI's own work is never someone
// else's; your decision stands; the way on that MIRAI names is taken; the epic comes to an end.
// 15 fixed seeds here, about two minutes; 2,000 run beside the suite (.github/workflows/sequences.yml).
// MIRAI_STATE_SEEDS=5000 for the long run, or node test/state/run.js 1 5000.
const SEEDS = Number(process.env.MIRAI_STATE_SEEDS ?? 15);

test(`58j-S1: ${SEEDS} random sequences break no rule but the known ones`, { timeout: 60 * 60_000 }, async (t) => {
  const started = performance.now();
  const results = await runSeeds(Array.from({ length: SEEDS }, (_, i) => i + 1));
  const minutes = (performance.now() - started) / 60_000;
  const broken = results.filter((r) => r.broken);
  t.diagnostic(`${results.length} sequences, ${(results.length / minutes).toFixed(0)} a minute; ${results.reduce((s, r) => s + r.launches, 0)} launches; ${broken.length} broke a known rule`);
  for (const k of KNOWN) t.diagnostic(`known, for ${k.row}: ${broken.filter((r) => k.is.test(r.broken.id)).length} × ${k.what}`);
  const fresh = new Map();
  for (const r of broken) if (!knownAs(r.broken.id) && !(fresh.get(r.broken.id)?.picked.length <= r.picked.length)) fresh.set(r.broken.id, r);
  assert.equal(results.length, SEEDS, 'every seed ran');
  assert.equal(fresh.size, 0, `${fresh.size} new kind(s) of failure:\n\n${[...fresh.values()].map(failureText).join('\n\n')}`);
});

// Part C's three ways a plan stops before it is built. Each has to end like any other sequence, and the
// trace has to show that it happened.
const PLAN_CASES = {
  'a plan its reader refuses twice, and the new one after it': [[['launch:check:SEQ-2:1', 'no'], ['launch:check:SEQ-2:2', 'no']], [/launch check SEQ-2: no/, /launch check SEQ-2: no/, /launch plan SEQ-2/]],
  'a plan that builds on a ticket that hasn\'t landed': [[['launch:check:SEQ-2:1', 'needs']], [/launch check SEQ-2: needs/, /plan SEQ-2: needs-ticket/, /launch plan SEQ-2/]],
  'an approved plan overtaken by a land, which no longer holds': [[['launch:check:SEQ-5:2', 'no']], [/plan SEQ-5: waiting/, /land SEQ-2: landed/, /launch check SEQ-5: no/, /launch plan SEQ-5/]],
};
// F372: the host merged the ticket, and its answer never came: recorded as landed, never built or merged again.
test('F372: a merge whose answer is lost', { timeout: 5 * 60_000 }, async () => {
  const [r] = await runSeeds([{ seed: 1, only: [['host:merge:1', 'lost']] }], { jobs: 1, shrink: false });
  assert.equal(r.broken, null, r.broken ? failureText(r) : '');
  const of = r.trace.filter((l) => /SEQ-4/.test(l)).map((l) => l.trim());
  const at = of.indexOf('merged SEQ-4');
  assert.deepEqual(of.slice(at), ['merged SEQ-4', 'land SEQ-4 refused: host-transient: the host failed twice with a passing fault (merge)', 'land SEQ-4: landed'], r.trace.join('\n'));
});
// F382: the developer disputes what QA found: an agent that took no part decides, and nobody is asked.
for (const [answer, then] of [['ok', 'launch review SEQ-4: ok'], ['stands', 'launch fix SEQ-4: ok'], ['unread', 'launch judge SEQ-4: ok']]) {
  test(`F382: a disputed QA finding goes to the judge (${answer}), and the ticket lands`, { timeout: 5 * 60_000 }, async () => {
    const [r] = await runSeeds([{ seed: 1, only: [['launch:qa:SEQ-4:1', 'changes'], ['launch:fix:SEQ-4:1', 'dispute'], ['launch:judge:SEQ-4:1', answer]] }], { jobs: 1, shrink: false });
    assert.equal(r.broken, null, r.broken ? failureText(r) : '');
    const of = r.trace.filter((l) => /SEQ-4/.test(l)).map((l) => l.trim());
    const at = of.indexOf(`launch judge SEQ-4: ${answer}`);
    assert.equal(of[at + 2], then, r.trace.join('\n'));
    assert.equal(of.some((l) => /is parked/.test(l)), false);
    assert.equal(of.at(-1), 'land SEQ-4: landed');
  });
}
// F312: a flaky test in the final gate, through the real proofs step.
for (const [answer, end] of [
  ['flaky-once', ['proofs SEQ-4: gate-failed', 'proofs SEQ-4: recorded', 'opened a change request for SEQ-4', 'ship SEQ-4: opened', 'merged SEQ-4', 'land SEQ-4: landed']],
  ['flaky', ['proofs SEQ-4: gate-failed', 'proofs SEQ-4: gate-failed', 'SEQ-4 is parked: needs-you (proofs-gate-failed)']],
]) test(`F312: the final gate fails (${answer}): ${answer === 'flaky' ? 'twice, parked once' : 'then passes, and it lands with nobody asked'}`, { timeout: 5 * 60_000 }, async () => {
  const [r] = await runSeeds([{ seed: 1, only: [['gate:SEQ-4:1', answer]] }], { jobs: 1, shrink: false });
  assert.equal(r.broken, null, r.broken ? failureText(r) : '');
  const of = r.trace.filter((l) => /SEQ-4/.test(l)).map((l) => l.trim());
  const at = of.indexOf('proofs SEQ-4: gate-failed');
  assert.deepEqual(of.slice(at, at + end.length), end, r.trace.join('\n'));
  assert.equal(of.filter((l) => /is parked/.test(l)).length, answer === 'flaky' ? 1 : 0);
});
for (const [name, [only, order]] of Object.entries(PLAN_CASES)) {
  test(`58j-P4: ${name}`, { timeout: 5 * 60_000 }, async () => {
    const [r] = await runSeeds([{ seed: 1, only }], { jobs: 1, shrink: false });
    assert.equal(r.broken, null, r.broken ? failureText(r) : '');
    let at = -1;
    for (const re of order) {
      const next = r.trace.findIndex((l, i) => i > at && re.test(l));
      assert.ok(next > at, `${re} after line ${at} of:\n${r.trace.join('\n')}`);
      at = next;
    }
  });
}
