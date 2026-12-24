import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { readRunLog } from '../../src/store/run-log.js';
import { readTicketStatus } from '../../src/store/tickets.js';
import { readNeeds } from '../../src/run/needs.js';
import { afterStep, nextStep } from '../../src/run/drive.js';
import { showData } from '../../src/run/show.js';
import { branchKeys } from '../../src/sign/keys.js';
import { snapshot, trustedConfig } from '../../src/trust/snapshot.js';
import { approveAll, bkt60, KEYS, runBkt60 } from '../helpers/bkt60.js';

// Unit 58i (58i-19, F282; the main session's A plus B's safety net, within row 58i-4): the rehearsal's deadlock. SAMPLE-608 and 610 stopped at
// their build for 603's service (their after: named 601 only) and, in progress and waiting, held the
// epic: nothing else of it could start. On BKT-60's shape as an epic-flow epic (one at a time), with
// stub steps: a step that stops for you parks its ticket, a stop that names an unlanded ticket of the
// epic parks it `after-missing` until that one lands, once per ticket and dependency.

const linesOf = (f, r, event) => readRunLog(f.store, r.runId).lines.filter((l) => l.event === event);
const state = (f, t) => readTicketStatus(f.store, t)?.status ?? null;
const parked = (f) => Object.fromEntries(KEYS.filter((t) => state(f, t)?.state === 'blocked').map((t) => [t, state(f, t).park_reason]));
const NEEDED = 'BKT-79';
// Each case runs a smaller BKT-60 (only the tickets it needs, closed under after:), started as
// `mirai run BKT-60` starts it: a whole 19-ticket epic per case is too slow for CI.
// BKT-64 and 66 (after 61 only) are built before 79 (after 76): they stop for 79 first.
const T1 = ['BKT-61', 'BKT-64', 'BKT-66', 'BKT-76', 'BKT-79'];
const T5 = ['BKT-61', 'BKT-62', 'BKT-63', 'BKT-64', 'BKT-66'];

// Which builds land: the stub's blocked builds don't.
const tracking = (blocks) => {
  const landed = [];
  const fn = (ticket, n) => {
    const b = blocks(ticket, n);
    if (!b) landed.push(ticket);
    return b;
  };
  return { fn, landed };
};

test('58i-19: the deadlock: two tickets stop for an unlanded ticket of their epic; the rest land; both wake once it lands and build', { timeout: 180_000 }, async () => {
  const stopped = [];
  const t = tracking((ticket) => {
    if (ticket === 'BKT-61' || ticket === NEEDED || ticket === 'BKT-76' || stopped.includes(ticket) || stopped.length >= 2) return null;
    stopped.push(ticket);
    return { needs: NEEDED };
  });
  const f = await bkt60({ keys: T1 });
  const { r, seen } = await runBkt60(f, { epicFlow: true, you: approveAll, blocks: t.fn });
  assert.equal(stopped.length, 2, 'two tickets stopped for BKT-79');
  // Every ticket landed: the two that stopped too, after BKT-79.
  assert.deepEqual(T1.filter((k) => !t.landed.includes(k)), [], `not landed: ${T1.filter((k) => !t.landed.includes(k)).join(', ')}`);
  for (const s of stopped) {
    assert.ok(t.landed.indexOf(s) > t.landed.indexOf(NEEDED), `${s} landed after ${NEEDED}`);
    assert.equal(seen.build.filter((x) => x === s).length, 2, `${s} built twice: the stop, then after its wake`);
  }
  const park = linesOf(f, r, 'queue_park');
  assert.deepEqual(park.map((l) => [l.ticket, l.reason, l.code, l.needs]), stopped.map((s) => [s, 'after-missing', 'after-missing', NEEDED]));
  const woke = linesOf(f, r, 'queue_woke').filter((l) => l.woke_by === 'dependency');
  assert.deepEqual(woke.map((l) => [l.ticket, l.needs]).sort(), stopped.map((s) => [s, NEEDED]).sort());
  // The extra dependency is in the store; the ticket file stays as signed.
  for (const s of stopped) assert.deepEqual([readNeeds(f.store, s).needs, readNeeds(f.store, s).woken], [NEEDED, [NEEDED]]);
});

test('58i-19: while it waits, the ticket is parked after-missing: show says what it waits for; the Next line isn\'t a build command', { timeout: 180_000 }, async () => {
  const f = await bkt60({ keys: ['BKT-61', 'BKT-62', 'BKT-76', 'BKT-79'] });
  let seenWhile = null;
  // BKT-62 stops for BKT-79; BKT-79 is never planned (its plan refused), so BKT-62 keeps waiting.
  const { r } = await runBkt60(f, {
    epicFlow: true,
    forced: { [NEEDED]: 'inputs-too-large' },
    blocks: (ticket) => (ticket === 'BKT-62' ? { needs: NEEDED } : null),
    you: (ctx) => {
      approveAll(ctx);
      if (!seenWhile && readTicketStatus(f.store, 'BKT-62')?.status?.park_reason === 'after-missing') {
        const trust = snapshot({ cwd: f.root, env: f.env });
        seenWhile = nextStep({ store: f.store, ticket: 'BKT-62', trust, config: trustedConfig(trust), keys: branchKeys(f.store.checkout, f.store.branch, f.store.gitEnv) });
      }
    },
  });
  assert.equal(state(f, 'BKT-62').park_reason, 'after-missing');
  assert.ok(seenWhile?.stop, 'the parked ticket\'s next step was read while it waited');
  assert.match(seenWhile.stop.next, /builds again by itself once BKT-79 lands/);
  assert.doesNotMatch(seenWhile.stop.next, /mirai build/);
  const d = showData({ cwd: f.root, env: f.env, ticket: 'BKT-62' });
  assert.match(d.needs, /waits for BKT-79/);
  // BKT-79 is parked itself: said once, not waited on silently.
  const held = linesOf(f, r, 'queue_needs_held');
  assert.ok(held.some((l) => l.ticket === 'BKT-62' && l.needs === NEEDED && /parked/.test(l.why)), JSON.stringify(held));
  assert.match(d.needs, /BKT-79 is parked/);
});

test('58i-19: a cycle (A needs B, B is after A): both park for you, the cycle named; the rest go on', { timeout: 180_000 }, async () => {
  const f = await bkt60({ keys: ['BKT-61', 'BKT-62', 'BKT-63', 'BKT-64', 'BKT-66'] });
  // BKT-63 is after BKT-62; BKT-62's build says it needs BKT-63.
  const t = tracking((ticket) => (ticket === 'BKT-62' ? { needs: 'BKT-63' } : null));
  const { r } = await runBkt60(f, { epicFlow: true, you: approveAll, blocks: t.fn });
  assert.deepEqual([state(f, 'BKT-62').park_reason, state(f, 'BKT-63').park_reason], ['needs-you', 'needs-you']);
  assert.match(state(f, 'BKT-62').note, /cycle: BKT-62 needs BKT-63, and BKT-63 needs BKT-62/);
  const park = linesOf(f, r, 'queue_park');
  assert.deepEqual(park.map((l) => [l.ticket, l.code]), [['BKT-62', 'needs-cycle'], ['BKT-63', 'needs-cycle']]);
  for (const k of ['BKT-64', 'BKT-66']) assert.ok(t.landed.includes(k), `${k} landed`);
});

test('58i-19: one automatic wake per ticket and dependency: the same stop after the wake parks it for you', { timeout: 180_000 }, async () => {
  const f = await bkt60({ keys: ['BKT-61', 'BKT-62', 'BKT-76', 'BKT-79'] });
  const t = tracking((ticket) => (ticket === 'BKT-62' ? { needs: NEEDED } : null));
  const { r, seen } = await runBkt60(f, { epicFlow: true, you: approveAll, blocks: t.fn });
  assert.equal(seen.build.filter((x) => x === 'BKT-62').length, 2, 'woke once');
  assert.equal(state(f, 'BKT-62').park_reason, 'needs-you');
  assert.deepEqual(linesOf(f, r, 'queue_park').map((l) => [l.ticket, l.reason, l.code]), [['BKT-62', 'after-missing', 'after-missing'], ['BKT-62', 'needs-you', 'needs-again']]);
  assert.match(state(f, 'BKT-62').note, /again/);
});

test('58i-19: a generic stop for you (no ticket named) parks its ticket and frees the epic: its after: chain waits, the rest land', { timeout: 180_000 }, async () => {
  const f = await bkt60({ keys: T5 });
  const t = tracking((ticket) => (ticket === 'BKT-62' ? { why: 'the plan doesn\'t fit the code' } : null));
  const { r } = await runBkt60(f, { epicFlow: true, you: approveAll, blocks: t.fn });
  assert.deepEqual(parked(f), { 'BKT-62': 'needs-you' });
  assert.equal(state(f, 'BKT-63').state, 'ready-for-dev', 'its after: chain waits');
  assert.deepEqual(T5.filter((k) => !t.landed.includes(k)), ['BKT-62', 'BKT-63']);
  assert.deepEqual(linesOf(f, r, 'queue_park').map((l) => [l.ticket, l.reason, l.code]), [['BKT-62', 'needs-you', 'build-blocked']]);
});

test('58i-19: a named ticket outside the epic, unknown or already landed: an ordinary park with the reason', { timeout: 180_000 }, async () => {
  const f = await bkt60({ keys: ['BKT-61', 'BKT-62', 'BKT-64'] });
  const t = tracking((ticket) => (ticket === 'BKT-62' ? { needs: 'BKT-61' } : ticket === 'BKT-64' ? { needs: 'ZZZ-9' } : null));
  const { r } = await runBkt60(f, { epicFlow: true, you: approveAll, blocks: t.fn });
  assert.deepEqual([state(f, 'BKT-62').park_reason, state(f, 'BKT-64').park_reason], ['needs-you', 'needs-you']);
  assert.deepEqual(linesOf(f, r, 'queue_park').map((l) => [l.ticket, l.code]).sort(), [['BKT-62', 'needs-landed'], ['BKT-64', 'needs-unknown']]);
});

test('58i-19: a ticket a run before this rule left in progress on a stop for you: the next epic run parks it and the rest land', { timeout: 180_000 }, async () => {
  const f = await bkt60({ keys: T5 });
  // The rehearsal's state: BKT-62's build stopped for you and it stayed in progress (a run of the two
  // tickets alone, where it held nothing).
  await runBkt60(f, { you: approveAll, items: [{ kind: 'ticket', key: 'BKT-61' }, { kind: 'ticket', key: 'BKT-62' }], blocks: (ticket) => (ticket === 'BKT-62' ? { why: 'needs another ticket\'s service' } : null) });
  assert.equal(state(f, 'BKT-62').state, 'in-progress');
  // The next epic run picks it up (MIRAI's ladder may try it again first): it stops for you again and
  // parks, so it no longer holds the epic.
  const t = tracking((ticket) => (ticket === 'BKT-62' ? { why: 'needs another ticket\'s service' } : null));
  await runBkt60(f, { epicFlow: true, you: approveAll, blocks: t.fn });
  assert.equal(state(f, 'BKT-62').state, 'blocked');
  // The ladder's re-plan sets the old build record aside though it has no branch (a build that
  // stopped before one): the re-plan's build isn't read as the old blocked one (the replay's
  // plan/auto-approved/needs-you).
  assert.ok(existsSync(join(f.store.dir, 'tickets', 'BKT-62', 'build.set-aside-replan.json')), 'the old build record was set aside at the re-plan');
  assert.deepEqual(T5.filter((k) => k !== 'BKT-61' && !t.landed.includes(k)), ['BKT-62', 'BKT-63']);
});

// F310 (58i rehearsal, SAMPLE-622): a needs-ticket stop from a fix round lost the ticket it needs on
// the way to the queue, so it parked needs-you instead of after-missing. Every step runStep runs is
// classified here: those whose agent can hand over needs-ticket must carry needs_ticket and
// needs_launch into afterStep's stop (the queue's parkForEpic then hands them to judgeNeeds); the
// others say why they can't raise it. A step added to runStep fails this test until it's classified.
const SRC = (p) => readFileSync(new URL(`../../src/${p}`, import.meta.url), 'utf8');
const RAISES = {
  // Kai's handover (HANDOVER_SCHEMA, RED_HANDOVER_SCHEMA): afterLaunch returns needs_ticket and
  // needs_launch, and both halves spread it into the step's result. Ladder rebuilds and re-plans go
  // back through this step.
  build: { module: 'agent/build.js', carries: 'needs_ticket: handover.needs_ticket, needs_launch' },
  // Kai's fix round (the rebase's conflict attempt too, which is a fix round): F310.
  fix: { module: 'agent/fix.js', carries: 'needs_ticket: after.needs_ticket, needs_launch' },
  // The plan's check (58j-P4): the plan builds on a ticket that hasn't landed.
  plan: { module: 'agent/plan.js', carries: 'needs_ticket: c.needs, needs_launch' },
};
const CANNOT = {
  recheck: { why: 'no launch: MIRAI\'s checks again on the tree the last build left' },
  review: { why: 'Rex\'s findings have no blocked_kind or needs_ticket', module: 'agent/review.js' },
  qa: { why: 'Ivy\'s QA result has no blocked_kind or needs_ticket', module: 'agent/qa.js' },
  e2e: { why: 'Ivy\'s E2E result has no blocked_kind or needs_ticket', module: 'agent/e2e.js' },
  proofs: { why: 'MIRAI\'s own step, no agent' },
  ship: { why: 'MIRAI\'s own step, no agent' },
  land: { why: 'MIRAI\'s own step, no agent' },
  rebase: { why: 'MIRAI\'s own step; its one conflict attempt is a fix round (classified under fix)' },
};

test('F310: every step runStep runs is classified, and each that can raise needs-ticket carries the ticket and its launch to the queue', () => {
  const drive = SRC('run/drive.js');
  const body = drive.slice(drive.indexOf('async function runStep('), drive.indexOf('default: throw new TypeError(`no step'));
  const steps = [...body.matchAll(/case '([a-z0-9-]+)':/g)].map((m) => m[1]);
  assert.ok(steps.length >= 10, `runStep's steps read: ${steps.join(', ')}`);
  assert.deepEqual([...steps].sort(), [...Object.keys(RAISES), ...Object.keys(CANNOT)].sort(), 'a new step must be classified here');
  for (const [step, c] of Object.entries(RAISES)) {
    assert.ok(SRC(c.module).includes(c.carries), `${step}: ${c.module} passes on needs_ticket and needs_launch`);
    for (const r of [
      { outcome: 'blocked', why: 'needs T-2', needs_ticket: 'T-2', needs_launch: '20261224160904-2f5cf19b' },
      { outcome: 'blocked', why: 'needs T-2', handover: { status: 'blocked', blocked_kind: 'needs-ticket', needs_ticket: 'T-2' }, needs_launch: '20261224160904-2f5cf19b' },
    ]) {
      const s = afterStep(step, r, 'T-1');
      assert.equal(s.stop?.kind, 'needs-you', step);
      assert.equal(s.stop?.needs_ticket, 'T-2', `${step}: the stop names the ticket`);
      assert.equal(s.stop?.needs_launch, '20261224160904-2f5cf19b', `${step}: and the launch that said it`);
    }
  }
  for (const [step, c] of Object.entries(CANNOT)) if (c.module) assert.doesNotMatch(SRC(c.module), /needs_ticket|blocked_kind/, `${step}: ${c.why}`);
});

