import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { planInputs } from '../../src/agent/inputs.js';
import { planPath, readPlan } from '../../src/agent/plan.js';
import { approvalHash } from '../../src/lint/frozen.js';
import { recordPlanAccepted } from '../../src/cli/commands/approve.js';
import { MiraiError } from '../../src/cli/errors.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { REGISTRY_DIR } from '../../src/cli/commands/lint.js';
import { PreflightError } from '../../src/doctor/preflight.js';
import { STEPS } from '../../src/run/drive.js';
import { driveQueue } from '../../src/run/queue.js';
import { queueSource } from '../../src/run/queue-pick.js';
import { TICKET } from '../../src/status/machines.js';
import { move } from '../../src/status/move.js';
import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { loadSigner } from '../../src/sign/signer.js';
import { writeToken } from '../../src/sign/token.js';
import { openStore } from '../../src/store/home.js';
import { appendEvent } from '../../src/store/journal.js';
import { readRunLog } from '../../src/store/run-log.js';
import { readRunState } from '../../src/store/run.js';
import { readTicketStatus, writeTicketStatus } from '../../src/store/tickets.js';
import { snapshot, trustedConfig, trustedRegistry } from '../../src/trust/snapshot.js';
import { installed } from '../tests/run-fixture.js';
import { TOKEN, tty } from '../proofs/fixture.js';

// Unit 58i (58i-12): the shape test, no tokens, in CI. BKT-60's graph (19 tickets, 4 high risk,
// BKT-61 gating all) runs through the real queue (driveQueue, the real pick and the real store) with
// stub steps that still build each ticket's real inputs (planInputs from the integration commit).
// It covers what ended BKT-60's runs before 58i: the 61 wait, the 68 + 70 sitting, a forced pause
// with its automatic resume, a forced park while independent tickets land, and both unknown-stop
// branches. On main before 58i, the first refusal ends the whole run.

const KEYS = Array.from({ length: 19 }, (_, i) => `BKT-${61 + i}`);
const HIGH = new Set(['BKT-61', 'BKT-68', 'BKT-70', 'BKT-75']);
// Every ticket after BKT-61, directly or through another.
const AFTER = Object.freeze({
  'BKT-62': ['BKT-61'], 'BKT-63': ['BKT-62'], 'BKT-64': ['BKT-61'], 'BKT-65': ['BKT-64'], 'BKT-66': ['BKT-61'], 'BKT-67': ['BKT-66'],
  'BKT-68': ['BKT-61'], 'BKT-69': ['BKT-68'], 'BKT-70': ['BKT-61'], 'BKT-71': ['BKT-70'], 'BKT-72': ['BKT-61'], 'BKT-73': ['BKT-72'],
  'BKT-74': ['BKT-73'], 'BKT-75': ['BKT-72'], 'BKT-76': ['BKT-61'], 'BKT-77': ['BKT-74'], 'BKT-78': ['BKT-75'], 'BKT-79': ['BKT-76'],
});
// The forced stops: a ticket-scoped refusal (BKT-72), an unknown stop whose probe finds another
// outcome (BKT-67), and the same unknown stop twice (BKT-69, then BKT-71).
const FORCED = Object.freeze({ 'BKT-72': 'inputs-too-large', 'BKT-67': 'mystery-one', 'BKT-69': 'mystery-two', 'BKT-71': 'mystery-two' });

const ticketDoc = (key) => `---\nid: ${key}\ntype: story\nepic: BKT-60\nrisk: ${HIGH.has(key) ? 'high' : 'normal'}\n${AFTER[key] ? `after: [${AFTER[key].join(', ')}]\n` : ''}---\n# ${key}: a slice of the team roles work\n\n## Acceptance criteria\n\n- AC-${key}.1: the slice works\n`;
const PLAN = readFileSync(join(REGISTRY_DIR, 'examples', 'plan.md'), 'utf8').replace(/\| (characterization|red) \|$/gm, '| after: not what this test is about |');
const planFor = (key) => PLAN.replaceAll('PMT-31', key).replace('risk: normal', `risk: ${HIGH.has(key) ? 'high' : 'normal'}`);

export async function bkt60() {
  const files = { 'docs/mirai/roles/epic-roles.md': '---\nid: BKT-60\ntype: epic\nbranches: direct\nrelease: per-ticket\n---\n# Team roles\n' };
  for (const k of KEYS) files[`docs/mirai/roles/tickets/${k}.md`] = ticketDoc(k);
  const f = installed({ files });
  const key = createKeyPair(f.env);
  writePublicKeyFile(f.root, key.keyId, key.publicPem);
  writeToken(f.env, TOKEN);
  writeFileSync(join(f.home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "Test Author"\nauthor_email = "author@example.com"\n', { mode: 0o600 });
  f.git('add', '-A');
  f.git('commit', '-qm', 'BKT-60 and its tickets');
  const io = { cwd: f.root, env: f.env };
  for (const k of KEYS) assert.equal((await tty(['approve', k, '--file', `docs/mirai/roles/tickets/${k}.md`], io, ['a', k])).code, EXIT.OK);
  return { ...f, io, store: openStore(io) };
}

// The real input assembly a step does before its launch: the ticket's documents from the
// integration commit (the plan's form, or the build's with the approved plan).
function realInputs({ cwd, env, ticket, plan = null }) {
  const store = openStore({ cwd, env });
  const trust = snapshot({ cwd, env });
  const config = trustedConfig(trust);
  const given = planInputs({ root: store.checkout, env: store.gitEnv, commit: trust.baseSha, ticketId: ticket, config, store, template: '# the plan template\n', plan, registry: trustedRegistry(trust) });
  assert.ok(given.inputs['ticket.md']?.includes(`id: ${ticket}`), `${ticket}'s inputs hold its ticket`);
  return given;
}

// Your plan approval (the test's key), as mirai approve --plan writes it.
export function approvePlan(f, ticket) {
  const store = openStore(f.io);
  const text = readPlan(store, ticket);
  recordPlanAccepted(store, ticket, { current: readTicketStatus(store, ticket).status, text, hash: approvalHash(text), signer: loadSigner(f.env, store), answeredAfter: 1 });
}

function stubSteps(f, seen) {
  const toInProgress = (store, ticket) => {
    const current = readTicketStatus(store, ticket).status;
    move(TICKET, 'ready-for-dev', 'in-progress', { by: 'script', item: ticket });
    writeTicketStatus(store, { ticket, state: 'in-progress' }, { expectSeq: current.seq });
  };
  return {
    ...STEPS, probeUsage: null, writeRunReport: null,
    async runPlan({ cwd, env, ticket }) {
      realInputs({ cwd, env, ticket });
      seen.plan.push(ticket);
      if (FORCED[ticket]) throw Object.assign(new MiraiError(`${ticket}: a forced stop (${FORCED[ticket]})`, EXIT.BLOCKED), { code: FORCED[ticket], hint: `mirai show ${ticket}` });
      const store = openStore({ cwd, env });
      writeFileSync(planPath(store, ticket), planFor(ticket));
      toInProgress(store, ticket);
      if (HIGH.has(ticket)) return { outcome: 'waiting', path: planPath(store, ticket), gate: { gate: 'human', why: ['a high-risk ticket'], waits: [{ code: 'high-risk', why: 'a high-risk ticket' }] } };
      // Stands in for the machine key's automatic approval of a plan the always-wait list doesn't hold.
      approvePlan(f, ticket);
      return { outcome: 'auto-approved' };
    },
    async runBuild({ cwd, env, ticket }) {
      const store = openStore({ cwd, env });
      realInputs({ cwd, env, ticket, plan: readPlan(store, ticket) });
      seen.build.push(ticket);
      // Landed: merged, so its `after` tickets are free.
      appendEvent(store, { type: 'mr_merged', by: 'script', ticket, target: 'integration' });
      return { outcome: 'handed-over' };
    },
  };
}

const dockerDown = () => new PreflightError('stopped before it started: doctor found a red item: Docker (didn\'t answer in 30 s)', { hint: 'start Docker Desktop', items: [{ id: 'docker-disk', title: 'Docker', state: 'red', night: true, detail: 'Docker didn\'t answer in 30 s' }] });

test('58i-12: BKT-60\'s shape (19 tickets, 4 high risk, BKT-61 gating all) through the real queue with stub steps: the 61 wait, the 68+70 sitting, a pause and auto-resume, a park while independent tickets land, both unknown branches', { timeout: 300_000 }, async () => {
  const f = await bkt60();
  const store = f.store;
  const seen = { plan: [], build: [] };
  let clock = new Date('2026-12-22T20:00:00Z').getTime();
  const marks = {};
  const events = [];
  const notified = [];
  // You, at the terminal, while the run waits: BKT-61's plan first; then the two plans of the sitting.
  const sleep = async (ms) => {
    clock += ms;
    if (readRunState(store)?.state !== 'waiting') return;
    const waits = (t) => readTicketStatus(store, t)?.status?.state === 'in-progress' && readPlan(store, t) !== null && !marks[t];
    if (waits('BKT-61')) {
      approvePlan(f, 'BKT-61');
      marks['BKT-61'] = clock;
    } else if (waits('BKT-68') && waits('BKT-70')) {
      approvePlan(f, 'BKT-68');
      approvePlan(f, 'BKT-70');
      marks['BKT-68'] = clock;
      marks['BKT-70'] = clock;
    }
  };
  // The forced pause: Docker is down at the fourth ticket's preflight, and stays down for the
  // breaker's two checks; at the pause's first check it is back.
  let preflights = 0;
  let rechecks = 0;
  const r = await driveQueue({
    cwd: f.root, env: f.env, next: queueSource({ store, cwd: f.root, env: f.env, items: [{ kind: 'epic', key: 'BKT-60' }] }).next, queue: { names: ['BKT-60'] },
    steps: stubSteps(f, seen), idleWait: true, usage: () => ({ go: true }),
    preflight: async () => {
      preflights += 1;
      if (preflights === 4) throw dockerDown();
    },
    recheck: async () => (++rechecks <= 1 ? { ok: false, fault: { code: 'docker-down', why: 'Docker Desktop isn\'t running' } } : { ok: true, line: 'Docker answers' }),
    power: () => ({ source: 'ac', percent: 100 }), wake: () => null, caffeinate: () => ({ stop: () => {}, note: null }),
    notify: (e) => notified.push(e), onEvent: (e) => events.push(e), now: () => new Date(clock), sleep,
  });
  const lines = readRunLog(store, r.runId).lines;
  const ev = (name) => lines.filter((l) => l.event === name);
  const state = (t) => readTicketStatus(store, t)?.status ?? null;

  // The 61 wait: the run stayed alive, and went on within 30 s of your approval, with no command.
  assert.ok(marks['BKT-61'], 'BKT-61\'s plan waited while the run was waiting');
  const woke61 = ev('queue_woke').find((l) => l.ticket === 'BKT-61');
  assert.ok(woke61, JSON.stringify(ev('queue_woke')));
  assert.equal(woke61.by, 'approval');
  assert.ok(ev('queue_waiting').length >= 2, 'it waited for 61, and for the sitting');

  // Landed: BKT-61 and everything that doesn't wait on a park or an unknown stop.
  const landed = KEYS.filter((t) => seen.build.includes(t));
  assert.deepEqual(landed, ['BKT-61', 'BKT-62', 'BKT-63', 'BKT-64', 'BKT-65', 'BKT-66', 'BKT-68', 'BKT-70', 'BKT-76', 'BKT-79']);

  // The forced park: BKT-72 parks with its own code; its chain waits, untouched; 76 and 79 landed.
  assert.equal(state('BKT-72').state, 'blocked');
  assert.equal(state('BKT-72').park_reason, 'refused');
  for (const t of ['BKT-73', 'BKT-74', 'BKT-75', 'BKT-77', 'BKT-78']) {
    assert.equal(state(t).state, 'ready-for-dev', `${t} waits on BKT-72`);
    assert.ok(!seen.plan.includes(t), `${t} never started`);
  }
  const park72 = ev('queue_park').find((l) => l.ticket === 'BKT-72');
  assert.deepEqual([park72.reason, park72.code, park72.scope, park72.known], ['refused', 'inputs-too-large', 'ticket', 'known']);

  // The pause and its automatic resume: nothing parked for it, the same ticket went on.
  const paused = ev('run_paused');
  assert.equal(paused.length, 1, JSON.stringify(paused));
  assert.deepEqual([paused[0].code, paused[0].scope, paused[0].resumes], ['docker-down', 'run', 'auto']);
  const resumed = ev('run_resumed');
  assert.equal(resumed.length, 1);
  assert.equal(resumed[0].who, 'mirai');
  assert.ok(!ev('queue_park').some((l) => l.code === 'docker-down'), 'a machine problem never parks a ticket');
  assert.ok(notified.some((e) => e.event === 'paused'), 'the pause was notified');

  // The 68 + 70 sitting: both plans in one block, one command.
  const sitting = events.find((e) => e.type === 'sitting');
  assert.ok(sitting, 'a sitting block was shown');
  assert.deepEqual(sitting.plans.map((p) => p.ticket).sort(), ['BKT-68', 'BKT-70']);
  assert.equal((sitting.line.match(/mirai inbox/g) ?? []).length, 1, sitting.line);
  assert.ok(ev('queue_waiting').some((l) => l.plans === 2));

  // Unknown, other: BKT-67 parked (unknown, its code kept); the next ticket tried ended otherwise.
  assert.equal(state('BKT-67').park_reason, 'unknown');
  const probes = ev('unknown_probe');
  assert.ok(probes.some((l) => l.parked === 'BKT-67' && l.result === 'other'), JSON.stringify(probes));
  // Unknown, same: BKT-69 parked; BKT-71 hit the same code, kept its state, and the run paused for you.
  assert.equal(state('BKT-69').park_reason, 'unknown');
  assert.ok(probes.some((l) => l.parked === 'BKT-69' && l.tried === 'BKT-71' && l.result === 'same'), JSON.stringify(probes));
  assert.equal(state('BKT-71').state, 'ready-for-dev', 'the second hit keeps its state');
  assert.equal(r.outcome, 'stopped');
  assert.equal(r.stopReason, 'paused-out');
  const fin = ev('run_finished').at(-1);
  assert.deepEqual([fin.stop_reason, fin.stop_code, fin.stop_scope], ['paused-out', 'mystery-two', 'unknown']);
  assert.ok(notified.some((e) => e.event === 'parked' && e.ticket === 'BKT-72'), 'the park was notified');
});
