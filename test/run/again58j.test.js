import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildRecordPath, keepBuild } from '../../src/agent/build.js';
import { approvalPath, planPath } from '../../src/agent/plan.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { driveTicket, STEPS } from '../../src/run/drive.js';
import { driveQueue } from '../../src/run/queue.js';
import { againCause } from '../../src/run/again.js';
import { attemptPath } from '../../src/run/rebase.js';
import { contentHash } from '../../src/sign/sign.js';
import { loadSigner } from '../../src/sign/signer.js';
import { branchKeys } from '../../src/sign/keys.js';
import { TICKET } from '../../src/status/machines.js';
import { move } from '../../src/status/move.js';
import { openStore } from '../../src/store/home.js';
import { appendEvent, readJournal } from '../../src/store/journal.js';
import { resumeRun } from '../../src/store/run.js';
import { readRunLog } from '../../src/store/run-log.js';
import { readTicketStatus, writeTicketStatus } from '../../src/store/tickets.js';
import { recordProofs } from '../../src/proofs/record.js';
import { needsTest } from '../helpers/needs.js';
import { approvedTicket, passed, passing, PLAN_TEXT, qaPass, tty } from '../proofs/fixture.js';

// Unit 58j (T1): a step that stops for a passing cause is run once more by MIRAI, through the real run
// with stand-in steps (no agent is launched). Before 58j a ladder repeated any stop, but only once
// the same stop had come twice, and in an epic the queue parked the ticket first.

const launchTest = needsTest('macos', 'an agent launch: its scratch folder is macOS\'s /private/tmp (src/launch/strict.js; P01)');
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
    writeTicketStatus(store, { ticket, state: 'in-progress' }, { expectSeq: current.seq });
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

const againLogged = (store, r) => readRunLog(store, r.runId).lines.filter((l) => l.event === 'step_again').map((l) => [l.step, l.cause]);
// A build that ends as `ends` says, in order (the last one again and again): an outcome, or a throw.
const buildThat = (count, ends) => async ({ cwd, env, ticket }) => {
  const end = ends[Math.min(count.n, ends.length - 1)];
  count.n++;
  if (end instanceof Error) throw end;
  const store = openStore({ cwd, env });
  keepBuild(store, ticket, { branch: `feature/${ticket}-team`, head: null, commit: null, plan_sha256: contentHash(readFileSync(planPath(store, ticket))), launch: null, why: 'w', at: new Date().toISOString(), ...end });
  return { ticket, why: 'w', ...end };
};
const refusal = (code, message = code) => Object.assign(new Error(message), { code, exitCode: EXIT.BLOCKED, hint: 'x' });
const driveWith = (f, over, how = {}) => driveTicket({ ...how, cwd: f.root, env: f.env, ticket: T, caffeinate: awake, steps: { ...steps({ n: 0 }), ...over }, preflight: null, sleep: async () => {}, ...MACHINE });

test('58j-T1 (F301): the base moved before a launch: MIRAI runs the step once more, then it is yours; your retry starts the count again', async () => {
  const f = await planned();
  const store = openStore(f.io);
  const count = { n: 0 };
  const moved = { runBuild: buildThat(count, [refusal('base-moved')]) };
  const r1 = await driveWith(f, moved);
  assert.equal(count.n, 2);
  assert.deepEqual([r1.stop.kind, r1.stop.code], ['refused', 'base-moved']);
  assert.deepEqual(againLogged(store, r1), [['build', 'base-moved']]);
  // Used up for this attempt: the next run stops at once.
  const r2 = await driveWith(f, moved);
  assert.equal(count.n, 3);
  assert.deepEqual(againLogged(store, r2), []);
  // A signed line of yours on the ticket, as a restart would write.
  const signer = { ...loadSigner(f.env, store), keys: branchKeys(store.checkout, store.branch, store.gitEnv) };
  appendEvent(store, { type: 'ticket_restarted', by: 'human', ticket: T, old_branch: `feature/${T}-team`, new_branch: `feature/${T}-team`, replan: false }, { signer });
  await driveWith(f, moved);
  assert.equal(count.n, 5, 'a line of yours: one more try again');
});

test('58j-T1: a second try that works goes on, with no stop', async () => {
  const f = await planned();
  const store = openStore(f.io);
  const count = { n: 0 };
  const r = await driveWith(f, { runBuild: buildThat(count, [{ outcome: 'agent-failed' }, { outcome: 'blocked' }]) });
  assert.equal(count.n, 2, 'the agent ended with nothing usable: launched once more');
  assert.equal(r.stop.code, 'plan-waits', 'a block is a cause of its own, never repeated: a new plan (T4), which waits here');
  assert.deepEqual(againLogged(store, r), [['build', 'agent-failed']]);
});

test('58j-T1: checks MIRAI couldn\'t judge run again on the same tree, with no launch', async () => {
  const f = await planned();
  const seen = [];
  const inner = buildThat({ n: 0 }, [{ outcome: 'needs-you', cause: 'unjudged', fingerprint: 'a'.repeat(64) }]);
  const r = await driveWith(f, { runBuild: async (o) => (seen.push(o.recheck === true ? 'checks' : 'launch'), await inner(o)) });
  assert.deepEqual(seen, ['launch', 'checks']);
  assert.equal(r.stop.kind, 'needs-you');
});

test('58j-T1: a stop with any other cause is yours at once', async () => {
  for (const end of [{ outcome: 'blocked' }, { outcome: 'needs-you' }, refusal('remote-moved'), refusal('inputs-too-large')]) {
    const f = await planned();
    const count = { n: 0 };
    const r = await driveWith(f, { runBuild: buildThat(count, [end]) });
    assert.equal(count.n, 1, JSON.stringify(r.stop));
  }
});

test('58j-T1 (F291): no baseline for the commit: MIRAI records it and the step goes on', async () => {
  const f = await planned();
  const seen = [];
  const inner = buildThat({ n: 0 }, [refusal('no-baseline'), { outcome: 'blocked' }]);
  await driveWith(f, {
    recordBaseline: async (o) => (seen.push(`baseline ${o.refuseGrowth}`), { baseline: { complete: true }, reused: true }),
    runBuild: async (o) => (seen.push('build'), await inner(o)),
  });
  assert.deepEqual(seen, ['baseline true', 'build', 'baseline true', 'baseline true', 'build']);
});

// Seeds 5301 and 9439: the ticket's branch starts from a commit main has left behind.
test('58j-T1: no baseline for the older commit the branch starts from: recorded at that commit, HEAD back after; one that grew names a new start', async () => {
  for (const grew of [false, true]) {
    const f = await planned();
    const old = f.git('rev-parse', 'HEAD').toString().trim();
    f.git('commit', '-q', '--allow-empty', '-m', 'main goes on');
    const head = () => f.git('rev-parse', 'HEAD').toString().trim();
    const main = head();
    const seen = [];
    const inner = buildThat({ n: 0 }, [Object.assign(refusal('no-baseline'), { baseline_for: old }), { outcome: 'needs-you' }]);
    const r = await driveWith(f, {
      recordBaseline: async (o) => {
        if (!o.commit) return { baseline: { complete: true }, reused: true };
        seen.push([o.commit, head(), o.refuseGrowth]);
        if (grew) throw refusal('baseline-grew');
        return { baseline: { complete: true } };
      },
      runBuild: inner,
    });
    assert.deepEqual(seen, [[old, old, true]]);
    assert.equal(head(), main);
    assert.equal(f.git('branch', '--list', 'mirai/plan-*').toString().trim(), '');
    assert.equal(r.stop.kind, grew ? 'baseline' : 'needs-you');
    if (grew) assert.equal(r.stop.next, `mirai restart ${T}`);
  }
});

// The random sequences' seeds 289, 1013 and 11530: the second try was counted as Kai's second round.
test('58j-T1: in a conflict attempt too, a launch with nothing usable is tried once more; the second one is a new plan (T4)', async () => {
  for (const [ends, launches] of [[['agent-failed', 'agent-failed'], 2], [['blocked'], 1]]) {
    const f = await planned();
    const store = openStore(f.io);
    const fixes = { n: 0 };
    const toFix = { commit: 'c'.repeat(40), findings: [{ id: 'a', check: 'unit', text: 'red' }] };
    const r = await driveWith(f, {
      runBuild: async (o) => {
        await buildThat({ n: 0 }, [{ outcome: 'checks-failed', head: toFix.commit, fix_from: toFix }])(o);
        writeFileSync(attemptPath(store, T), JSON.stringify({ ticket: T, n: 1, files: ['a.txt'], pre_rebase: 'refs/mirai/pre-rebase/x/1', kai: false }));
        return { ticket: T, outcome: 'handed-over' };
      },
      runFix: buildThat(fixes, ends.map((outcome) => ({ outcome, head: toFix.commit, fix_from: toFix }))),
    });
    assert.equal(fixes.n, launches, JSON.stringify(r.stop));
    // The park a real attempt makes (it named no step, so this new plan was never taken).
    assert.equal(r.stop.kind, 'gate-plan', JSON.stringify(r.stop));
    assert.deepEqual(readJournal(store).events.filter((e) => e.type === 'attempt_started').map((e) => e.cause), ['no-rebase']);
  }
});

test('58j-T1: the causes are a closed list; the ladder\'s stops, safety stops and your gates are not on it', () => {
  const cause = (s, o) => againCause(s, o)?.cause ?? null;
  const step = (name, outcome, x = {}) => ({ kind: 'needs-you', step: name, code: `${name}-${outcome}`, ...x });
  assert.equal(cause({ kind: 'refused', code: 'qa-login', step: 'qa' }), 'qa-login');
  assert.equal(cause(step('qa', 'bad-verdict')), 'bad-verdict');
  assert.equal(cause(step('qa', 'app-down')), 'app-down');
  assert.equal(cause(step('qa', 'no-screen-evidence')), 'no-screen-evidence', 'F191, as before');
  assert.equal(cause(step('land', 'refused', { land: { condition: 'ci-pending' } })), 'ci-pending');
  assert.equal(cause({ kind: 'error', code: 'unexpected-error', error_code: 'trust-busy' }), 'trust-busy');
  // Until F312 a failed gate was yours at once. The build's checks were green on this code, so one red gate is
  // more often a flaky test than a fault: the whole gate runs once more, and only a pass goes on.
  // Only with tests or checks that ran and failed (`tests`), and nothing else wrong.
  assert.equal(cause(step('proofs', 'gate-failed', { tests: ['a'] })), 'gate-failed');
  assert.equal(cause(step('proofs', 'gate-failed')), null);
  assert.equal(cause(step('proofs', 'cant-tell')), null);
  // Everything else the proofs stop for stays yours (a trace failure is no stop: it goes back to a fix).
  for (const code of ['dirty', 'review-stale', 'wrong-branch', 'code-paths-hide', 'no-qa', 'no-review']) assert.equal(cause({ kind: 'refused', step: 'proofs', code }), null, code);
  // The refs only: any other part of .git that changed during a launch is a safety stop.
  const changed = (parts) => step('plan', 'refused', { why: `plan of T-1: refused: the repo's .git changed while MIRAI was working on it (${parts})` });
  assert.equal(cause(changed('refs')), 'refs-moved');
  for (const parts of ['hooks', 'config, refs', 'refs, HEAD']) assert.equal(cause(changed(parts)), null, parts);
  // A queue run pauses for the host and checks the network; a lone run waits a minute.
  assert.equal(cause({ kind: 'refused', code: 'host-transient' }), 'host-transient');
  assert.equal(cause({ kind: 'refused', code: 'host-transient' }, { queued: true }), null);
  for (const s of [step('build', 'blocked'), step('build', 'needs-you'), step('build', 'error'), step('ship', 'refused'), { kind: 'gate-plan', code: 'plan-waits' }, { kind: 'parked', code: 'cap', park_reason: 'cap' }, { kind: 'refused', code: 'epic-branch-not-mirai' }, { kind: 'refused', code: 'dirty-tree' }, { kind: 'error', code: 'unexpected-error' }]) assert.equal(cause(s), null, JSON.stringify(s));
});

// F312, through the real proofs step: `first` and `feature` are what the two levels give in the gate's first run.
async function gated(first, again = passing, feature = passing) {
  const f = await passed();
  qaPass(f.store);
  const ran = [];
  let gate = 0;
  const r = await driveWith(f, {
    recordProofs: (o) => {
      gate += 1;
      const run = gate === 1 ? first : again;
      return recordProofs({ ...o, run: (x) => (ran.push([gate, x.name, x.gate.head]), x.name === 'unit' ? run(x) : gate === 1 ? feature(x) : passing(x)) });
    },
    shipTicket: async () => { throw refusal('epic-branch-not-mirai'); },
  });
  const lines = readRunLog(f.store, r.runId).lines.filter((l) => ['step_again', 'gate_flaky', 'env_fault'].includes(l.event)).map((l) => [l.event, l.cause ?? l.code ?? null, l.tests ?? null]);
  return { r, ran, lines };
}
const FLAKY = 'tests/Unit/TeamTest.php::now and then';
const red = async () => ({ outcome: 'fail', id: 't-unit', exit_code: 1, failing: [{ id: FLAKY, kind: 'assertion', message: 'x' }], failing_total: 1, tests: { total: 3, passed: 2, failed: 1, errors: 0, skipped: 0 } });
const fewer = async (x) => ({ ...(await passing(x)), tests: { total: 1, passed: 1, failed: 0, errors: 0, skipped: 0 } });

launchTest('F312: a red gate runs whole once more on the same head; passed, the run goes on and its log names the flaky test', async () => {
  const { r, ran, lines } = await gated(red);
  assert.deepEqual(ran.map(([n, name]) => [n, name]), [[1, 'unit'], [1, 'feature'], [2, 'unit'], [2, 'feature']]);
  assert.equal(new Set(ran.map(([, , head]) => head)).size, 1, 'the same head');
  assert.deepEqual(lines, [['step_again', 'gate-failed', [FLAKY]], ['gate_flaky', null, [FLAKY]]]);
  assert.equal(r.stop.code, 'epic-branch-not-mirai', 'on to the ship');
  assert.ok(r.notes.some((n) => n.includes(FLAKY) && /a flaky test/.test(n)), JSON.stringify(r.notes));
});

launchTest('F312: red twice is yours, with no third run', async () => {
  const twice = await gated(red, red);
  assert.equal(twice.r.stop.code, 'proofs-gate-failed');
  assert.match(twice.r.stop.why, /now and then/);
  assert.equal(twice.ran.length, 4);
  assert.deepEqual(twice.lines, [['step_again', 'gate-failed', [FLAKY]]]);
});

// A test run refused for a safety reason has no environment fault: it must never pass as a flaky test.
const refusedRun = async () => ({ outcome: 'refused', code: 'frozen-changed', message: 'a frozen file changed' });
for (const [name, unit, feature, code] of [
  ['a gate that can\'t be judged', fewer, passing, 'proofs-cant-tell'],
  ['a refused run', refusedRun, passing, 'proofs-cant-tell'],
  ['a refused run beside a failed one', red, refusedRun, 'proofs-gate-failed'],
]) launchTest(`F312: ${name} is yours at once, with no second try`, async () => {
  const { r, ran, lines } = await gated(unit, passing, feature);
  assert.equal(r.stop.code, code);
  assert.equal(ran.length, 2);
  assert.deepEqual(lines, []);
});

launchTest('F312: only the second try itself is called flaky, never a later gate in the same run', async () => {
  const failed = { outcome: 'gate-failed', why: 'unit', tests: { runs: [{ name: 'unit', verdict: 'fail', fresh: [FLAKY] }] } };
  const cut = { outcome: 'cant-tell', why: 'Docker', fault: { code: 'docker-down', why: 'Docker stopped answering' } };
  // Stand-ins that write no proofs, so the run asks for the gate again and again.
  for (const [ends, flaky] of [[[failed, { outcome: 'recorded' }, { outcome: 'recorded' }], 1], [[failed, { outcome: 'trace-failed' }, { outcome: 'recorded' }], 0], [[failed, cut, { outcome: 'recorded' }], 1]]) {
    const f = await passed();
    qaPass(f.store);
    const left = [...ends];
    const r = await driveWith(f, { recordProofs: async () => { if (!left.length) throw refusal('dirty'); return left.shift(); } });
    assert.equal(left.length, 0);
    assert.equal(readRunLog(f.store, r.runId).lines.filter((l) => l.event === 'gate_flaky').length, flaky, ends.map((e) => e.outcome).join(', '));
  }
});

launchTest('F312: a gate cut by an environment fault goes the way of 52-8, and uses up no second try', async () => {
  const { r, ran, lines } = await gated(async () => ({ outcome: 'env-fault', code: 'docker-down', message: 'Docker stopped answering' }));
  assert.deepEqual(lines.map(([e, c]) => [e, c]), [['env_fault', 'docker-down']]);
  assert.equal(ran.length, 4);
  assert.equal(r.stop.code, 'epic-branch-not-mirai');
});

// F274 (58i rehearsal, 2026-12-23): SAMPLE-620's build ended blocked with a product question and
// parked; `/mirai retry` moved it back to in-progress, and the next run stopped "the last step ended
// blocked" without building: the retry was the decision, and nothing was retried.
test('F274: a parked ticket whose build ended blocked, retried from the session, is built again by the next run', async () => {
  const f = await planned();
  const store = openStore(f.io);
  const count = { n: 0 };
  // The record says blocked; the stop is yours (58j-T4: a block the plan caused is a new plan instead).
  const yours = { runBuild: async (o) => ({ ...(await blockedBuild(count)(o)), outcome: 'needs-you' }) };
  const r1 = await driveWith(f, yours);
  assert.equal(r1.stop.code, 'build-needs-you');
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
  const r2 = await driveWith(f, yours);
  assert.equal(count.n, 2, `the retry builds again (${JSON.stringify(r2.stop)})`);
  assert.equal(r2.stop.code, 'build-needs-you', 'the stand-in stops again');
});

test('58j: a baseline recorded inside a run nobody looks at never signs the first failures: a ticket run autonomous, a queue; supervised as before', async () => {
  for (const [alone, over] of [[false, {}], [true, { preset: 'autonomous' }], [true, { queue: true }]]) {
    const f = await planned();
    if (over.preset) {
      const config = join(f.root, '.mirai', 'config.toml');
      writeFileSync(config, `autonomous_allowed = true\n${readFileSync(config, 'utf8')}`);
      f.git('commit', '-qam', 'allowed');
      const on = await tty(['autonomous', 'on'], f.io, ['autonomous']);
      assert.equal(on.code, EXIT.OK, on.err);
    }
    const seen = [];
    const step = { recordBaseline: async (o) => (seen.push(o.cleanFirst), { baseline: { complete: true } }), runBuild: buildThat({ n: 0 }, [refusal('base-moved')]) };
    if (over.queue) await driveQueue({ cwd: f.root, env: f.env, next: ({ exclude }) => (exclude.has(T) ? null : { ticket: T, why: 'named' }), queue: { names: [T] }, steps: { ...steps({ n: 0 }), ...step }, preflight: null, usage: () => ({ go: true }), caffeinate: awake, ...MACHINE });
    else {
      const r = await driveWith(f, step, over);
      assert.deepEqual([...new Set(seen)], [alone], JSON.stringify(over));
      // Resumed, it is still that run.
      seen.length = 0;
      await driveWith(f, step, { resume: { runId: r.runId, move: (s) => resumeRun(s, { runId: r.runId, via: 'terminal', signer: loadSigner(f.env, s) }) } });
    }
    assert.deepEqual([...new Set(seen)], [alone], JSON.stringify(over));
  }
});
