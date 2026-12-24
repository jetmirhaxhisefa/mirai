import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildRecordPath, keepBuild } from '../../src/agent/build.js';
import { approvalPath, planPath } from '../../src/agent/plan.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { exitOf as runExit, runSummary } from '../../src/cli/commands/run.js';
import { driveTicket, STEPS } from '../../src/run/drive.js';
import { settleStop } from '../../src/run/exits.js';
import { readPhase } from '../../src/run/phases.js';
import { contentHash } from '../../src/sign/sign.js';
import { loadSigner } from '../../src/sign/signer.js';
import { branchKeys } from '../../src/sign/keys.js';
import { TICKET } from '../../src/status/machines.js';
import { move } from '../../src/status/move.js';
import { openStore } from '../../src/store/home.js';
import { appendEvent, readJournal } from '../../src/store/journal.js';
import { readRunLog } from '../../src/store/run-log.js';
import { readRunState } from '../../src/store/run.js';
import { readTicketStatus, writeTicketStatus } from '../../src/store/tickets.js';
import { approvedTicket, PLAN_TEXT, tty } from '../proofs/fixture.js';

// Unit 56d (56d-9): repeat-stop escalation, through the real run with stand-in steps: a repeat
// climbs one level; a human line in between resets it; a used re-plan is skipped; your stops never
// escalate. No agent is launched (the plan and the build are stand-ins).

const T = 'PMT-31';
const MACHINE = { recheck: async () => ({ ok: true, line: 'ok' }), power: () => ({ source: 'ac', percent: 100 }), wake: () => null };
const awake = () => ({ stop: () => {}, note: null });

// The plan as the plan step writes it (MIRAI's front matter: the ticket's tdd: auto).
const PLAN = PLAN_TEXT.replace('tdd: first', 'tdd: auto');
// The plan as the plan step leaves it: written, the ticket in-progress, waiting at your gate.
function standInPlan({ cwd, env, ticket }) {
  const store = openStore({ cwd, env });
  mkdirSync(join(store.dir, 'tickets', ticket), { recursive: true, mode: 0o700 });
  writeFileSync(planPath(store, ticket), PLAN, { mode: 0o600 });
  // A new plan's old approval goes, as the real plan step removes it (src/agent/plan.js).
  rmSync(approvalPath(store, ticket), { force: true });
  const current = readTicketStatus(store, ticket).status;
  if (current.state === 'ready-for-dev') {
    move(TICKET, 'ready-for-dev', 'in-progress', { by: 'script', item: ticket });
    writeTicketStatus(store, { ticket, state: 'in-progress', ...(current.replans !== undefined ? { replans: current.replans } : {}) }, { expectSeq: current.seq });
  }
  return { ticket, outcome: 'waiting', path: planPath(store, ticket), gate: { why: [] } };
}

// A build that stops the same way every time: Kai says blocked; nothing is committed.
function blockedBuild(count) {
  return async ({ cwd, env, ticket }) => {
    count.n++;
    const store = openStore({ cwd, env });
    keepBuild(store, ticket, { branch: `feature/${ticket}-team`, head: null, commit: null, plan_sha256: contentHash(readFileSync(planPath(store, ticket))), launch: null, outcome: 'blocked', why: 'the same wall', at: new Date().toISOString() });
    return { ticket, outcome: 'blocked', why: 'the same wall' };
  };
}

function steps(count) {
  return {
    ...STEPS,
    probeUsage: async () => ({ outcome: 'ok' }),
    recordBaseline: async () => ({ baseline: { complete: true }, reused: true }),
    runPlan: async (o) => standInPlan(o),
    runBuild: blockedBuild(count),
    writeRunReport: null,
  };
}

const drive = (f, count) => driveTicket({ cwd: f.root, env: f.env, ticket: T, caffeinate: awake, steps: steps(count), preflight: null, ...MACHINE });

async function planned() {
  const f = await approvedTicket();
  standInPlan({ cwd: f.root, env: f.env, ticket: T });
  assert.equal((await tty(['approve', T, '--plan'], f.io, ['a', T])).code, EXIT.OK);
  return f;
}

const levelsLogged = (store, runIds) => runIds.flatMap((id) => readRunLog(store, id).lines.filter((l) => l.event === 'stop_escalated').map((l) => l.level));

test('56d-9: a repeat climbs one level each time: fresh, clean rebuild, re-plan (waits at its gate), then a park; the levels are logged', async () => {
  const f = await planned();
  const store = openStore(f.io);
  const count = { n: 0 };
  const runs = [];
  // Run 1: the first stop is a stop, with MIRAI's line naming the next level.
  const r1 = await drive(f, count);
  runs.push(r1.runId);
  assert.equal(r1.stop.kind, 'needs-you');
  assert.equal(r1.stop.code, 'build-blocked');
  assert.equal(r1.stop.recovery.owner, 'mirai');
  // J2's find: the map's line rides on `recovery`, never on the stop's exit code (`mirai run` failed
  // closed with "returned no exit code" when it did).
  assert.ok(Number.isInteger(runExit(r1)), `mirai run's exit code: ${JSON.stringify(runExit(r1))}`);
  assert.match(r1.stop.recovery.line, /^MIRAI's: it tries a fresh try/);
  assert.match(runSummary(r1, T), /MIRAI's: it tries a fresh try/, 'the stop line says it');
  assert.equal(count.n, 1);
  // Run 2: the same stop, nothing changed: fresh (built again), then a clean rebuild (built again),
  // then the re-plan, which waits at the plan gate (supervised).
  const r2 = await drive(f, count);
  runs.push(r2.runId);
  assert.equal(r2.stop.kind, 'gate-plan', JSON.stringify(r2.stop));
  assert.equal(count.n, 3, 'two more builds: the fresh try and the clean rebuild');
  assert.deepEqual(levelsLogged(store, runs), ['fresh', 'clean-rebuild', 'replan-clean']);
  assert.equal(readTicketStatus(store, T).status.replans, 1, 'the ticket\'s one re-plan is used');
  assert.ok(readJournal(store).events.some((e) => e.type === 'status_written' && e.ticket === T && e.state === 'ready-for-dev' && /the same failure repeated \(build-blocked\)/.test(e.note ?? '')), 'the re-plan\'s move names the stop');
  assert.ok(existsSync(join(store.dir, 'tickets', T, 'build.feature_PMT-31-team-restart-1.json')) || existsSync(join(store.dir, 'tickets', T, 'build.set-aside.json')), 'the old build record set aside');
  // Your gate: approve the re-plan (its own gate keeps the ladder's place).
  assert.equal((await tty(['approve', T, '--plan'], f.io, ['a', T])).code, EXIT.OK);
  const r3 = await drive(f, count);
  runs.push(r3.runId);
  assert.equal(r3.stop.code, 'build-blocked');
  assert.match(r3.stop.recovery.line, /a park/, 'the next level is the park (the re-plan is used)');
  const r4 = await drive(f, count);
  runs.push(r4.runId);
  assert.equal(r4.stop.kind, 'parked');
  assert.equal(r4.stop.code, 'repeat');
  assert.equal(r4.stop.recovery.line, `yours: mirai unpark ${T} --retry, or mirai unpark ${T} --drop`);
  assert.deepEqual(levelsLogged(store, runs), ['fresh', 'clean-rebuild', 'replan-clean', 'park']);
  const s = readTicketStatus(store, T).status;
  assert.equal(s.state, 'blocked');
  assert.equal(s.park_reason, 'repeat');
  assert.match(s.note, /build-blocked; tried: fresh, clean-rebuild, replan-clean/);
  // Unit 57 (57-53, F184): the ladder's park writes one sentence, never the loop guard's beside it.
  assert.match(s.note, /^The same stop came back with nothing changed: build-blocked; tried: fresh, clean-rebuild, replan-clean\./);
  assert.doesNotMatch(s.note, /after a re-plan/);
  assert.equal(readRunState(store).state, 'stopped');
  // The stop_escalated lines carry no message text.
  const line = readRunLog(store, r4.runId).lines.find((l) => l.event === 'stop_escalated');
  assert.deepEqual(Object.keys(line).filter((k) => !['seq', 'ts', 'run_id', 'item', 'event', 'schema_version', 'by'].includes(k)).sort(), ['code', 'level', 'phase', 'ticket', 'to']);
  // mirai unpark --retry (a human line) resets the ladder: the next stop is a stop again.
  assert.equal((await tty(['unpark', T, '--retry', '--note', 'try again'], f.io, ['PMT-31'])).code, EXIT.OK);
  const r5 = await drive(f, count);
  assert.equal(r5.stop.code, 'build-blocked');
  assert.match(r5.stop.recovery.line, /fresh try/);
  assert.deepEqual(levelsLogged(store, [r5.runId]), []);
});

test('56d-9: a human line in between resets the ladder; your stops never escalate', async () => {
  const f = await planned();
  const store = openStore(f.io);
  const count = { n: 0 };
  const r1 = await drive(f, count);
  assert.equal(r1.stop.code, 'build-blocked');
  // A signed line of yours on the ticket (as a restart would write).
  const signer = { ...loadSigner(f.env, store), keys: branchKeys(store.checkout, store.branch, store.gitEnv) };
  appendEvent(store, { type: 'ticket_restarted', by: 'human', ticket: T, old_branch: `feature/${T}-team`, new_branch: `feature/${T}-team`, replan: false }, { signer });
  const r2 = await drive(f, count);
  assert.equal(r2.stop.code, 'build-blocked');
  assert.equal(count.n, 1, 'no build: nextStep\'s stop, seen again after your line, is a first sighting');
  assert.match(r2.stop.recovery.line, /fresh try/);
  // Your stops: the gate, a park, a dirty tree: settled with "yours:", never a level.
  for (const stop of [{ kind: 'gate-plan', code: 'plan-waits', why: 'w', next: 'n' }, { kind: 'parked', code: 'qa-blocked', park_reason: 'qa-blocked', why: 'w', next: 'n' }, { kind: 'refused', code: 'dirty-tree', why: 'w', next: 'n' }]) {
    const a = settleStop({ store, ticket: T, stop });
    const b = settleStop({ store, ticket: T, stop });
    assert.equal(a.go, undefined);
    assert.equal(b.go, undefined, 'the same stop twice: still yours');
    assert.match(b.stop.recovery.line, /^yours: /);
  }
});

test('56d-9: a used re-plan is skipped: fresh, clean rebuild, then the park', async () => {
  const f = await planned();
  const store = openStore(f.io);
  // The ticket's one re-plan used already (as 56c-2's automatic one would).
  const cur = readTicketStatus(store, T);
  writeTicketStatus(store, { ticket: T, state: 'in-progress', replans: 1 }, { expectSeq: cur.seq });
  const count = { n: 0 };
  const runs = [];
  runs.push((await drive(f, count)).runId);
  const r2 = await drive(f, count);
  runs.push(r2.runId);
  // fresh → blocked (same) → clean-rebuild → blocked: head and plan unchanged here, so it climbs
  // again, skipping the re-plan, to the park.
  assert.equal(r2.stop.kind, 'parked', JSON.stringify(r2.stop));
  assert.deepEqual(levelsLogged(store, runs), ['fresh', 'clean-rebuild', 'park']);
  assert.match(readTicketStatus(store, T).status.note, /tried: fresh, clean-rebuild/);
  assert.equal(readPhase(store, T).phase, 'parked');
  assert.equal(existsSync(buildRecordPath(store, T)), true);
});

test('57-53 (F184): the loop guard\'s repeat park keeps its own sentence; the ladder\'s is one sentence of its own', async () => {
  const { parkingNote } = await import('../../src/loop/park.js');
  assert.match(parkingNote({ reason: 'repeat', why: 'x' }), /^The same problem came back after a re-plan\. x/);
  const own = parkingNote({ reason: 'repeat', own: 'The same stop came back with nothing changed: build-blocked; tried: fresh.', evidence: ['phases/T-1.json'] });
  assert.equal(own, 'The same stop came back with nothing changed: build-blocked; tried: fresh. Evidence: phases/T-1.json');
});

// F274 (58i rehearsal, 2026-12-23): SAMPLE-620's build ended blocked with a product question and
// parked; `/mirai retry` moved it back to in-progress, and the next run stopped "the last step ended
// blocked" without building: the retry was the decision, and nothing was retried.
test('F274: a parked ticket whose build ended blocked, retried from the session, is built again by the next run', async () => {
  const f = await planned();
  const store = openStore(f.io);
  const count = { n: 0 };
  const r1 = await drive(f, count);
  assert.equal(r1.stop.code, 'build-blocked');
  assert.equal(count.n, 1);
  // Kai's product question parks it (as build.js does), a second later.
  const rec = JSON.parse(readFileSync(buildRecordPath(store, T), 'utf8'));
  writeFileSync(buildRecordPath(store, T), JSON.stringify({ ...rec, at: new Date(Date.now() - 5000).toISOString() }));
  const cur = readTicketStatus(store, T).status;
  move(TICKET, cur.state, 'blocked', { by: 'script', item: T, park_reason: 'product-question' });
  writeTicketStatus(store, { ticket: T, state: 'blocked', park_reason: 'product-question', note: 'Q-1: may this route be added now?' }, { expectSeq: cur.seq });
  const { main } = await import('../../src/cli/main.js');
  let out = '';
  const io = { cwd: f.root, env: f.env, stdin: { isTTY: false }, stdout: { isTTY: false, write: (s) => (out += s) }, stderr: { write: (s) => (out += s) } };
  assert.equal(await main(['retry', T], io), EXIT.OK, out);
  assert.equal(readTicketStatus(store, T).status.state, 'in-progress');
  const r2 = await drive(f, count);
  assert.equal(count.n, 2, `the retry builds again (${JSON.stringify(r2.stop)})`);
  assert.equal(r2.stop.code, 'build-blocked', 'the stand-in blocks again: a first sighting after your retry');
});
