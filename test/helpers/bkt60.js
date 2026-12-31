import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { planInputs } from '../../src/agent/inputs.js';
import { planPath, readPlan } from '../../src/agent/plan.js';
import { buildRecordPath } from '../../src/agent/build.js';
import { recordPlanAccepted } from '../../src/cli/commands/approve.js';
import { REGISTRY_DIR } from '../../src/cli/commands/lint.js';
import { MiraiError } from '../../src/cli/errors.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { PreflightError } from '../../src/doctor/preflight.js';
import { approvalHash } from '../../src/lint/frozen.js';
import { STEPS } from '../../src/run/drive.js';
import { driveQueue } from '../../src/run/queue.js';
import { queueSource, readQueueWorld } from '../../src/run/queue-pick.js';
import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { contentHash } from '../../src/sign/sign.js';
import { loadSigner } from '../../src/sign/signer.js';
import { writeToken } from '../../src/sign/token.js';
import { TICKET } from '../../src/status/machines.js';
import { move } from '../../src/status/move.js';
import { openStore } from '../../src/store/home.js';
import { appendEvent, checkEvent, withSeq } from '../../src/store/journal.js';
import { readRunState } from '../../src/store/run.js';
import { checkTicketStatusWrite, readTicketStatus, writeTicketStatus, writeTicketStatusIn } from '../../src/store/tickets.js';
import { snapshot, trustedConfig, trustedRegistry } from '../../src/trust/snapshot.js';
import { installed } from '../tests/run-fixture.js';
import { TOKEN } from '../proofs/fixture.js';

// Unit 58i: BKT-60's shape (19 tickets, 4 high risk, BKT-61 gating all) in a real repo and store, and
// stub steps that still build each ticket's real inputs (planInputs from the integration commit).
// No agent, no tokens. Used by the shape test (58i-12) and the queue's own rows (58i-3..58i-11).

export const KEYS = Object.freeze(Array.from({ length: 19 }, (_, i) => `BKT-${61 + i}`));
export const HIGH = new Set(['BKT-61', 'BKT-68', 'BKT-70', 'BKT-75']);
// Every ticket after BKT-61, directly or through another.
export const AFTER = Object.freeze({
  'BKT-62': ['BKT-61'], 'BKT-63': ['BKT-62'], 'BKT-64': ['BKT-61'], 'BKT-65': ['BKT-64'], 'BKT-66': ['BKT-61'], 'BKT-67': ['BKT-66'],
  'BKT-68': ['BKT-61'], 'BKT-69': ['BKT-68'], 'BKT-70': ['BKT-61'], 'BKT-71': ['BKT-70'], 'BKT-72': ['BKT-61'], 'BKT-73': ['BKT-72'],
  'BKT-74': ['BKT-73'], 'BKT-75': ['BKT-72'], 'BKT-76': ['BKT-61'], 'BKT-77': ['BKT-74'], 'BKT-78': ['BKT-75'], 'BKT-79': ['BKT-76'],
});

const ticketDoc = (key) => `---\nid: ${key}\ntype: story\nepic: BKT-60\nrisk: ${HIGH.has(key) ? 'high' : 'normal'}\n${AFTER[key] ? `after: [${AFTER[key].join(', ')}]\n` : ''}---\n# ${key}: a slice of the team roles work\n\n## Acceptance criteria\n\n- AC-${key}.1: the slice works\n`;
const PLAN = readFileSync(join(REGISTRY_DIR, 'examples', 'plan.md'), 'utf8').replace(/\| (characterization|red) \|$/gm, '| after: not what this test is about |');
export const planFor = (key) => PLAN.replaceAll('PMT-31', key).replace('risk: normal', `risk: ${HIGH.has(key) ? 'high' : 'normal'}`);
export const ticketPathOf = (key) => `docs/mirai/roles/tickets/${key}.md`;

// Your approval of a ticket, as mirai approve <ticket> --file signs it (the command's own tests are
// test/cli's and test/documents'; here one key unlock serves the 19).
export function approveTicket(store, signer, ticket, path, bytes) {
  const approval = checkEvent({ type: 'approval', by: 'human', item: ticket, kind: 'ticket', path, content_hash: contentHash(bytes), decision: 'accepted', answered_after_s: 1 });
  const moveTo = { ticket, state: 'ready-for-dev', written_by: 'human' };
  const current = readTicketStatus(store, ticket)?.status ?? null;
  withSeq(store, (ctx) => {
    if (!current) checkTicketStatusWrite(store, moveTo, { expectSeq: null, signer });
    ctx.event(ctx.take(), approval, { signer });
    if (!current) writeTicketStatusIn(ctx, store, moveTo, { expectSeq: null, signer });
  });
}

// `keys`: a smaller epic of BKT-60's tickets (a set closed under after:), for the cases that need
// only a few: the same epic, started the same way, at a fraction of the cost.
export async function bkt60({ extraFiles = {}, approve = true, keys = KEYS } = {}) {
  const files = { 'docs/mirai/roles/epic-roles.md': '---\nid: BKT-60\ntype: epic\nbranches: direct\nrelease: per-ticket\n---\n# Team roles\n', ...extraFiles };
  for (const k of keys) files[ticketPathOf(k)] = ticketDoc(k);
  const f = installed({ files });
  const key = createKeyPair(f.env);
  writePublicKeyFile(f.root, key.keyId, key.publicPem);
  writeToken(f.env, TOKEN);
  writeFileSync(join(f.home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "Test Author"\nauthor_email = "author@example.com"\n', { mode: 0o600 });
  f.git('add', '-A');
  f.git('commit', '-qm', 'BKT-60 and its tickets');
  const io = { cwd: f.root, env: f.env };
  const store = openStore(io);
  const signer = loadSigner(f.env, store);
  if (approve) for (const k of keys) approveTicket(store, signer, k, ticketPathOf(k), readFileSync(join(f.root, ticketPathOf(k))));
  return { ...f, io, store, signer };
}

// The real input assembly a step does before its launch: the ticket's documents from the
// integration commit (the plan's form, or the build's with the approved plan).
export function realInputs({ cwd, env, ticket, plan = null }) {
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
  recordPlanAccepted(store, ticket, { current: readTicketStatus(store, ticket).status, text, hash: approvalHash(text), signer: f.signer, answeredAfter: 1 });
}

// `forced`: { ticket: code } or (ticket, n) → code | null (n: the plan steps before this one):
// the ticket's plan step is refused with that code, before anything of it is written.
// `plans`: { ticket: plan text } in place of planFor (58i-16: a plan with QA needs).
// `blocks`: (ticket, n) → { needs } | { why } | null (n: the builds before this one): the build
// hands over blocked (58i-19), naming the ticket it needs, or none; its build record says so.
// `onBuild(ticket, store)`: what you do while that build runs (F288: approve another plan).
export function stubSteps(f, seen, { forced = {}, plans = {}, blocks = null, onBuild = null } = {}) {
  const toInProgress = (store, ticket) => {
    const current = readTicketStatus(store, ticket).status;
    move(TICKET, 'ready-for-dev', 'in-progress', { by: 'script', item: ticket });
    writeTicketStatus(store, { ticket, state: 'in-progress' }, { expectSeq: current.seq });
  };
  const codeOf = (ticket) => (typeof forced === 'function' ? forced(ticket, seen.plan.length - 1) : forced[ticket] ?? null);
  return {
    ...STEPS, probeUsage: null, writeRunReport: null,
    // The integration branch's baseline, as a project with no failing tests records it.
    recordBaseline: async () => ({ baseline: { complete: true } }),
    async runPlan({ cwd, env, ticket }) {
      realInputs({ cwd, env, ticket });
      seen.plan.push(ticket);
      const code = codeOf(ticket);
      if (code) throw Object.assign(new MiraiError(`${ticket}: a forced stop (${code})`, EXIT.BLOCKED), { code, hint: `mirai show ${ticket}` });
      const store = openStore({ cwd, env });
      writeFileSync(planPath(store, ticket), plans[ticket] ?? planFor(ticket));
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
      if (onBuild) onBuild(ticket, store);
      const b = blocks ? blocks(ticket, seen.build.length - 1) : null;
      if (b) {
        const handover = { status: 'blocked', summary: 'stopped', tests_run: [], checks_run: [], blocked_reason: b.why ?? `needs ${b.needs}`, ...(b.needs ? { blocked_kind: 'needs-ticket', needs_ticket: b.needs } : { blocked_kind: 'other' }) };
        mkdirSync(dirname(buildRecordPath(store, ticket)), { recursive: true });
        // A launch id as a real launch's (its UTC time first: F286's "after the wake" reads it).
        const launch = `${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}-stub${String(seen.build.length).padStart(4, '0')}`;
        writeFileSync(buildRecordPath(store, ticket), JSON.stringify({ outcome: 'blocked', why: handover.blocked_reason, at: new Date().toISOString(), launch, plan_sha256: contentHash(readFileSync(planPath(store, ticket))), handover }));
        return { outcome: 'blocked', why: handover.blocked_reason, handover, ...(b.needs ? { needs_ticket: b.needs } : {}) };
      }
      // Landed: merged, so its `after` tickets are free.
      appendEvent(store, { type: 'mr_merged', by: 'script', ticket, target: 'integration' });
      return { outcome: 'handed-over' };
    },
  };
}

export const dockerDown = () => new PreflightError('stopped before it started: doctor found a red item: Docker (didn\'t answer in 30 s)', { hint: 'start Docker Desktop', items: [{ id: 'docker-disk', title: 'Docker', state: 'red', night: true, detail: 'Docker didn\'t answer in 30 s' }] });

// A plan of `ticket` waits for you now (in-progress, a plan, not approved by this helper yet).
export const planWaits = (store, ticket, marks) => readTicketStatus(store, ticket)?.status?.state === 'in-progress' && readPlan(store, ticket) !== null && !marks[ticket];

// One queue run of BKT-60 with a fake clock. `you(ctx)`: what you do at each sleep while the run
// waits (ctx: { store, clock, marks, approve(ticket) }), once per change of the run's state. Returns
// { r, seen, events, notified, marks, states, clock, started } (states: each run state seen at a sleep,
// in order; each event carries `at`, the fake clock when it was said). Times are the fake clock's: a
// run log line's `ts` is the wall clock and never compares with it.
// `wrap(steps)`: the stub steps with some replaced.
// `epicFlow`: BKT-60's tickets go one at a time, as an epic-flow epic's (the pick's and the queue's
// flow; the steps stay stubs, so nothing is fetched or landed on a host).
export async function runBkt60(f, { forced = {}, plans = {}, blocks = null, onBuild = null, epicFlow = false, items = [{ kind: 'epic', key: 'BKT-60' }], you = null, preflight = null, recheck = null, idleWait = true, wrap = (steps) => steps, extra = {} } = {}) {
  const store = f.store;
  const seen = { plan: [], build: [] };
  let clock = new Date('2026-12-22T20:00:00Z').getTime();
  const started = clock;
  const marks = {};
  const events = [];
  const notified = [];
  const states = [];
  // You look once each time the run's state moves (a sleep in the same state sees nothing new).
  let last = null;
  const sleep = async (ms) => {
    clock += ms;
    // One turn of the event loop (no real wait): with only promises in between, the test's own
    // timeout timer could never fire, and a run that loops forever would eat the CI job instead.
    await new Promise((res) => setImmediate(res));
    const rs = readRunState(store);
    const s = rs?.state;
    // A new run state line (its seq) is a change too: waiting, running, then waiting again.
    if (`${s}:${rs?.seq}` === last) return;
    last = `${s}:${rs?.seq}`;
    states.push(s);
    if (you) you({ store, clock, marks, state: s, approve: (t) => { approvePlan(f, t); marks[t] = clock; } });
  };
  const r = await driveQueue({
    cwd: f.root, env: f.env, next: queueSource({ store, cwd: f.root, env: f.env, items, ...(epicFlow ? { readWorld: (o) => ({ ...readQueueWorld(o), flowOf: () => 'epic' }) } : {}) }).next, queue: { names: items.map((i) => i.key) },
    steps: wrap(stubSteps(f, seen, { forced, plans, blocks, onBuild })), idleWait, usage: () => ({ go: true }), ...(epicFlow ? { flowOf: () => 'epic' } : {}),
    preflight: preflight ?? (async () => {}),
    recheck: recheck ?? (async () => ({ ok: true, line: 'Docker answers' })),
    power: () => ({ source: 'ac', percent: 100 }), wake: () => null, caffeinate: () => ({ stop: () => {}, note: null }),
    notify: (e) => notified.push(e), onEvent: (e) => events.push({ ...e, at: clock }), now: () => new Date(clock), sleep, ...extra,
  });
  return { r, seen, events, notified, marks, states, clock: () => clock, started };
}

// You approve every high-risk plan as soon as the run waits on it (the 68 + 70 sitting together).
export const approveAll = ({ store, marks, state, approve }) => {
  if (state !== 'waiting') return;
  for (const t of HIGH) if (planWaits(store, t, marks)) approve(t);
};
