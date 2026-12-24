import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { recordPlanCheck } from '../../src/agent/plan-check.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { approvalPath, autoApprovePlan, planApproval, planContext, planPath } from '../../src/agent/plan.js';
import { signObject } from '../../src/sign/sign.js';
import { loadSigner } from '../../src/sign/signer.js';
import { autonomyOf, effectivePresetOf } from '../../src/run/autonomy.js';
import { branchKeys, createMachineKey, writePublicKeyFile } from '../../src/sign/keys.js';
import { openStore } from '../../src/store/home.js';
import { buildRecordPath, keepBuild } from '../../src/agent/build.js';
import { runReview } from '../../src/agent/review.js';
import { afterStep, nextStep } from '../../src/run/drive.js';
import { contentHash } from '../../src/sign/sign.js';
import { snapshot, trustedConfig } from '../../src/trust/snapshot.js';
import { planRejectedNow, retryTarget } from '../../src/cli/commands/unpark.js';
import { parkTicket } from '../../src/loop/park.js';
import { sessionRetry } from '../../src/run/session-retry.js';
import { TICKET } from '../../src/status/machines.js';
import { move } from '../../src/status/move.js';
import { readTicketStatus, writeTicketStatus } from '../../src/store/tickets.js';
import { appendEvent, readJournal } from '../../src/store/journal.js';
import { approvedTicket, PLAN_TEXT as FIXTURE_PLAN, tty } from '../proofs/fixture.js';

// The fixture's plan with one red row (a plan with none always waits, F104).
const PLAN_TEXT = FIXTURE_PLAN.replace('| feature | after: not what this test is about |\n| an old slug', '| feature | red |\n| an old slug');

// Unit 55 (55-11, 55-16, 55-32, 55-44, 55-45): autonomy is on only when the project allows it, your
// personal switch is on and your signed opt-in is the latest; an automatic approval is
// machine-signed and verified on its own path.

const GLOBAL = 'schema_version = 1\n[git]\nauthor_name = "Test Author"\nauthor_email = "author@example.com"\n';

function allow(f, on = true) {
  const p = join(f.root, '.mirai', 'config.toml');
  const text = readFileSync(p, 'utf8').replace(/^autonomous_allowed = (true|false)\n/m, '');
  writeFileSync(p, on === null ? text : `autonomous_allowed = ${on}\n${text}`);
  f.git('add', '-A');
  f.git('commit', '-qm', `autonomous_allowed = ${on}`, '--allow-empty');
}
const personal = (f, on) => writeFileSync(join(f.home, '.config', 'mirai', 'config.toml'), `${GLOBAL}${on ? '[autonomy]\non = true\n' : ''}`, { mode: 0o600 });
const optIn = async (f) => tty(['autonomous', 'on'], f.io, ['autonomous']);
function machine(f) {
  const m = createMachineKey(f.env);
  writePublicKeyFile(f.root, m.keyId, m.publicPem, { machine: true });
  f.git('add', '-A');
  f.git('commit', '-qm', 'the machine key');
  return m;
}
const writePlan = (store, ticket = 'PMT-31', text = PLAN_TEXT) => {
  mkdirSync(join(store.dir, 'tickets', ticket), { recursive: true });
  writeFileSync(planPath(store, ticket), text);
  // 58j-P4: checked by a fresh agent, as the plan step leaves it.
  recordPlanCheck(store, ticket, text, { result: 'pass', commit: null, answers: {} });
};

test('55-11: on only when all three hold (8 combinations), each off says which is missing', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  const seen = [];
  for (const project of [false, true]) {
    for (const mine of [false, true]) {
      for (const signed of [false, true]) {
        allow(f, project);
        personal(f, mine);
        if (signed) {
          if (project) assert.equal((await optIn(f)).code, EXIT.OK);
          else appendEvent(store, { type: 'autonomy_set', by: 'script', on: false, repo_id: store.repoId }); // can't opt in where not allowed
          personal(f, mine);
        } else appendEvent(store, { type: 'autonomy_set', by: 'script', on: false, repo_id: store.repoId });
        const a = autonomyOf({ store, env: f.env });
        seen.push([project, mine, signed, a.on, a.missing ?? null]);
      }
    }
  }
  for (const [project, mine, signed, on, missing] of seen) {
    const all = project && mine && signed;
    assert.equal(on, all, JSON.stringify({ project, mine, signed }));
    if (!project) assert.equal(missing, 'project');
    else if (!mine) assert.equal(missing, 'personal');
    else if (!signed) assert.equal(missing, 'opt-in');
  }
  assert.equal(effectivePresetOf({ store, env: f.env }), 'autonomous');
});

test('55-11, 55-44: an opt-in signed by a key later revoked (retired or lost) is off, with the words', async () => {
  for (const reason of ['retired', 'lost']) {
    const f = await approvedTicket();
    const store = openStore(f.io);
    allow(f);
    assert.equal((await optIn(f)).code, EXIT.OK);
    assert.equal(autonomyOf({ store, env: f.env }).on, true);
    // The revocation lands on the integration branch after the opt-in line (dated after it).
    const id = f.git('ls-files', '.mirai/keys').split('\n').map((p) => /(k-[0-9a-f]{16})\.pub$/.exec(p)?.[1]).find(Boolean);
    writeFileSync(join(f.root, '.mirai', 'keys', `${id}.revoked`), `${JSON.stringify({ revoked_at: new Date(Date.now() + 60_000).toISOString(), reason })}\n`);
    f.git('add', '-A');
    f.git('commit', '-qm', `revoke ${id}`);
    const a = autonomyOf({ store, env: f.env });
    assert.equal(a.on, false, reason);
    assert.match(a.why, /your opt-in was signed by a revoked key: mirai autonomous on again/, reason);
  }
});

test('55-15, 55-16, 55-44, 55-45: a clean plan is approved by the machine key under your opt-in and verifies only on its own path', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  allow(f);
  assert.equal((await optIn(f)).code, EXIT.OK);
  writePlan(store);
  // No machine key here: it waits, nothing signed (55-45).
  const none = autoApprovePlan({ store, env: f.env, ticket: 'PMT-31' });
  assert.deepEqual([none.ok, none.code], [false, 'no-machine-key']);
  assert.match(none.why, /no machine key here: mirai key new --machine, then mirai key publish/);
  machine(f);
  const a = autoApprovePlan({ store, env: f.env, ticket: 'PMT-31' });
  assert.equal(a.ok, true, a.why);
  const file = JSON.parse(readFileSync(approvalPath(store, 'PMT-31'), 'utf8'));
  assert.equal(file.by, 'auto');
  assert.match(file.on_behalf_of, /^k-[0-9a-f]{16}$/);
  assert.ok(Number.isInteger(file.opt_in.seq) && /^sha256:/.test(file.opt_in.sha256));
  assert.equal(planApproval(store, 'PMT-31').ok, true);
  const line = readJournal(store).events.filter((e) => e.type === 'plan_auto_approved').at(-1);
  assert.deepEqual([line.by, line.ticket, line.on_behalf_of], ['machine', 'PMT-31', file.on_behalf_of]);

  // Opt out: the approval not yet built turns back into a wait.
  assert.equal((await tty(['autonomous', 'off'], f.io, [])).code, EXIT.OK);
  const off = planApproval(store, 'PMT-31');
  assert.equal(off.ok, false);
  // On again: a new opt-in line, so the old approval's opt-in isn't the latest any more.
  personal(f, true);
  assert.equal((await optIn(f)).code, EXIT.OK);
  assert.equal(planApproval(store, 'PMT-31').ok, false, 'the approval names an opt-in that is no longer the latest');
  // The project takes it away.
  assert.equal(autoApprovePlan({ store, env: f.env, ticket: 'PMT-31' }).ok, true);
  assert.equal(planApproval(store, 'PMT-31').ok, true);
  allow(f, false);
  assert.equal(planApproval(store, 'PMT-31').ok, false, 'autonomous_allowed = false');
  allow(f, true);
  // A high-risk plan carrying an automatic approval is refused (the always-wait list re-run).
  writePlan(store, 'PMT-31', PLAN_TEXT.replace('risk: normal', 'risk: high'));
  const hr = JSON.parse(readFileSync(approvalPath(store, 'PMT-31'), 'utf8'));
  writeFileSync(approvalPath(store, 'PMT-31'), JSON.stringify(hr));
  assert.equal(planApproval(store, 'PMT-31').ok, false);
  assert.equal(autoApprovePlan({ store, env: f.env, ticket: 'PMT-31' }).code, 'always-wait');
});

test('55-44: a person-signed file saying by: auto is refused; a machine-signed file without by goes the decision path and fails', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  allow(f);
  assert.equal((await optIn(f)).code, EXIT.OK);
  machine(f);
  writePlan(store);
  assert.equal(autoApprovePlan({ store, env: f.env, ticket: 'PMT-31' }).ok, true);
  const good = JSON.parse(readFileSync(approvalPath(store, 'PMT-31'), 'utf8'));
  // Without `by`, the machine signature is read as a decision: refused (a machine key never decides).
  const { by: _by, ...noBy } = good;
  writeFileSync(approvalPath(store, 'PMT-31'), JSON.stringify(noBy));
  assert.equal(planApproval(store, 'PMT-31').ok, false);
  // Your own approval file (signed with your key) with `by: 'auto'` added: refused, not read as yours.
  // (Signed as `mirai approve --plan` signs it: your key, the plan's hash, the plan context.)
  writeFileSync(approvalPath(store, 'PMT-31'), JSON.stringify(signObject({ kind: 'plan', ticket: 'PMT-31', approval_hash: good.approval_hash }, loadSigner(f.env, store), { context: planContext(store) })));
  const mine = JSON.parse(readFileSync(approvalPath(store, 'PMT-31'), 'utf8'));
  assert.equal(planApproval(store, 'PMT-31').ok, true);
  writeFileSync(approvalPath(store, 'PMT-31'), JSON.stringify({ ...mine, by: 'auto' }));
  assert.equal(planApproval(store, 'PMT-31').ok, false);
});

test('55-32: autonomy is per developer: A on, B off; A\'s opt-in line copied into B\'s journal doesn\'t make B\'s autonomy', async () => {
  const a = await approvedTicket();
  const b = await approvedTicket();
  const sa = openStore(a.io);
  const sb = openStore(b.io);
  allow(a);
  allow(b);
  assert.equal((await optIn(a)).code, EXIT.OK);
  machine(a);
  machine(b);
  writePlan(sa);
  writePlan(sb);
  assert.equal(autoApprovePlan({ store: sa, env: a.env, ticket: 'PMT-31' }).ok, true);
  assert.equal(autoApprovePlan({ store: sb, env: b.env, ticket: 'PMT-31' }).code, 'autonomy-off');
  // Copy A's signed opt-in line into B's journal, as written.
  personal(b, true);
  const line = readFileSync(join(sa.dir, 'journal.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((e) => e.type === 'autonomy_set').at(-1);
  const bLines = readFileSync(join(sb.dir, 'journal.jsonl'), 'utf8').trim().split('\n');
  appendFileSync(join(sb.dir, 'journal.jsonl'), `${JSON.stringify({ ...line, seq: JSON.parse(bLines.at(-1)).seq + 1 })}\n`);
  assert.equal(autonomyOf({ store: sb, env: b.env }).on, false, 'another key\'s line, or a line that doesn\'t verify here');
});

test('55-18: a plan that already waited before this run opens its block with the always-wait reasons', async () => {
  const { finishRun } = await import('../../src/cli/commands/run.js');
  const { readTicketStatus, writeTicketStatus } = await import('../../src/store/tickets.js');
  const f = await approvedTicket();
  allow(f);
  assert.equal((await optIn(f)).code, EXIT.OK);
  // The fixture's plan (no red row: the always-wait list holds it, F104), as the plan step leaves
  // it: stored, the ticket in-progress. No launch, so it runs on any OS.
  const store0 = openStore(f.io);
  writePlan(store0, 'PMT-31', FIXTURE_PLAN);
  writeTicketStatus(store0, { ticket: 'PMT-31', state: 'in-progress' }, { expectSeq: readTicketStatus(store0, 'PMT-31').seq });
  // The next `mirai run PMT-31` stops at the gate before any step (drive's own stop, no reasons).
  let out = '';
  const io = { ...f.io, stdout: { write: (s) => { out += s; } } };
  finishRun(io, { steps: [], stop: { kind: 'gate-plan', why: 'PMT-31\'s plan waits for your approval', next: 'mirai approve PMT-31 --plan' } }, 'PMT-31', { store: openStore(f.io), via: 'terminal' });
  assert.match(out, /\nUnder your autonomous preset this plan still waits for you because: nothing in this plan is seen failing first/);
});

// F292 (58i rehearsal, SAMPLE-606): a park of the re-plan after your rejection, retried, goes back
// to ready-for-dev for its plan, never in-progress (where the gate asked you to approve the plan
// you had rejected); and the rejected plan is never approved automatically under your opt-in.
async function rejectedThenParked({ note }) {
  const f = await approvedTicket();
  const store = openStore(f.io);
  allow(f);
  assert.equal((await optIn(f)).code, EXIT.OK);
  machine(f);
  const cur = readTicketStatus(store, 'PMT-31').status;
  move(TICKET, cur.state, 'in-progress', { by: 'script', item: 'PMT-31' });
  writeTicketStatus(store, { ticket: 'PMT-31', state: 'in-progress' }, { expectSeq: cur.seq });
  writePlan(store);
  const no = await tty(['approve', 'PMT-31', '--plan'], f.io, ['r', 'use the existing permission, not a new one', 'PMT-31']);
  assert.equal(no.code, EXIT.OK, no.err + no.out);
  assert.equal(readTicketStatus(store, 'PMT-31').status.state, 'ready-for-dev');
  parkTicket(store, 'PMT-31', { reason: 'needs-you', why: note });
  return { f, store };
}

test('F292: a retry of a park after your plan rejection goes to ready-for-dev (keyed and session), and the rejected plan is never auto-approved', async () => {
  for (const note of ['plan-refused: plan of PMT-31: refused: the repo\'s .git changed while MIRAI was working on it (refs)', 'epic-diverged: the local epic branch moved']) {
    const { f, store } = await rejectedThenParked({ note });
    assert.equal(planRejectedNow(store, 'PMT-31'), true);
    assert.equal(retryTarget(store, 'PMT-31'), 'ready-for-dev', note);
    const keyed = await tty(['unpark', 'PMT-31', '--retry'], f.io, ['the refusal was ours', 'PMT-31']);
    assert.equal(keyed.code, EXIT.OK, keyed.err + keyed.out);
    assert.equal(readTicketStatus(store, 'PMT-31').status.state, 'ready-for-dev', 'never in-progress with the rejected plan');
    // The dangerous side: the rejected text can't be approved automatically, so no build runs it.
    assert.equal(autoApprovePlan({ store, env: f.env, ticket: 'PMT-31' }).code, 'always-wait');
    assert.equal(planApproval(store, 'PMT-31').ok, false);
  }
  // The session retry goes the same way (the shared helper).
  const { f, store } = await rejectedThenParked({ note: 'plan-refused: plan of PMT-31: refused: .git changed' });
  assert.equal(sessionRetry(store, 'PMT-31', { env: f.env }).to, 'ready-for-dev');
  assert.equal(readTicketStatus(store, 'PMT-31').status.state, 'ready-for-dev');
  assert.equal(autoApprovePlan({ store, env: f.env, ticket: 'PMT-31' }).code, 'always-wait');
});

test('F292: a rejection of other text, with a park outside the plan step, keeps the retry target', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  const cur = readTicketStatus(store, 'PMT-31').status;
  move(TICKET, cur.state, 'in-progress', { by: 'script', item: 'PMT-31' });
  writeTicketStatus(store, { ticket: 'PMT-31', state: 'in-progress' }, { expectSeq: cur.seq });
  writePlan(store);
  assert.equal((await tty(['approve', 'PMT-31', '--plan'], f.io, ['r', 'again', 'PMT-31'])).code, EXIT.OK);
  // The re-plan wrote other text: the old rejection doesn't name it.
  writePlan(store, 'PMT-31', PLAN_TEXT.replace('**Problem:**', '**Problem (round 2):**'));
  assert.equal(planRejectedNow(store, 'PMT-31'), false);
  const c2 = readTicketStatus(store, 'PMT-31').status;
  move(TICKET, c2.state, 'in-progress', { by: 'script', item: 'PMT-31' });
  writeTicketStatus(store, { ticket: 'PMT-31', state: 'in-progress' }, { expectSeq: c2.seq });
  parkTicket(store, 'PMT-31', { reason: 'needs-you', why: 'build-blocked: build of PMT-31: blocked' });
  assert.equal(retryTarget(store, 'PMT-31'), 'in-progress');
});

// F295: after the build, review, QA, proofs and land go on only while the plan the branch was built
// from is the approved one; an automatically approved plan goes through with no extra stop.
test('F295: in-review, an auto-approved plan goes on with no extra stop; a plan changed since its build stops with plan-not-approved', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  allow(f);
  assert.equal((await optIn(f)).code, EXIT.OK);
  machine(f);
  writePlan(store);
  assert.equal(autoApprovePlan({ store, env: f.env, ticket: 'PMT-31' }).ok, true);
  for (const to of ['in-progress', 'in-review']) {
    const cur = readTicketStatus(store, 'PMT-31').status;
    move(TICKET, cur.state, to, { by: 'script', item: 'PMT-31' });
    writeTicketStatus(store, { ticket: 'PMT-31', state: to }, { expectSeq: cur.seq });
  }
  f.git('branch', 'feature/PMT-31-built');
  keepBuild(store, 'PMT-31', { branch: 'feature/PMT-31-built', head: f.git('rev-parse', 'HEAD'), outcome: 'handed-over', plan_sha256: contentHash(Buffer.from(PLAN_TEXT)) });
  const next = () => {
    const trust = snapshot(f.io);
    return nextStep({ store, ticket: 'PMT-31', trust, config: trustedConfig(trust), keys: branchKeys(store.checkout, store.branch, store.gitEnv) });
  };
  assert.notEqual(next().stop?.code, 'plan-not-approved', 'the approved plan: no extra stop');
  writePlan(store, 'PMT-31', PLAN_TEXT.replace('**Problem:**', '**Problem (edited):**'));
  const s = next();
  assert.equal(s.stop?.code, 'plan-not-approved');
  assert.match(s.stop.why, /no review, QA, proofs or land on it/);
});

// F295 (58i rehearsal, SAMPLE-605): in-review on a plan you rejected while it was built (before the
// build stopped writing over your rejection). You already decided: MIRAI acts on it with no stop and
// no launch: the old work set aside, the ticket back to ready-for-dev for the re-plan with your note;
// the rejected plan is never approved automatically. With a plan hash on the record and without one.
test('F295: in-review on a rejected plan: the review step acts on your rejection (old work set aside, ready-for-dev, re-plan), no launch', async () => {
  for (const hashed of [true, false]) {
    const f = await approvedTicket();
    const store = openStore(f.io);
    allow(f);
    assert.equal((await optIn(f)).code, EXIT.OK);
    machine(f);
    const cur = readTicketStatus(store, 'PMT-31').status;
    move(TICKET, cur.state, 'in-progress', { by: 'script', item: 'PMT-31' });
    writeTicketStatus(store, { ticket: 'PMT-31', state: 'in-progress' }, { expectSeq: cur.seq });
    writePlan(store);
    const no = await tty(['approve', 'PMT-31', '--plan'], f.io, ['r', 'use the existing permission, not a new one', 'PMT-31']);
    assert.equal(no.code, EXIT.OK, no.err + no.out);
    // The old build's hand-over wrote over your rejection (what F295's build fix now prevents). 58j (S3):
    // the rejection began attempt 2, so the branch is kept under that number.
    for (const to of ['in-progress', 'in-review']) {
      const c = readTicketStatus(store, 'PMT-31').status;
      writeTicketStatus(store, { ticket: 'PMT-31', state: to }, { expectSeq: c.seq });
    }
    f.git('branch', 'feature/PMT-31-built');
    keepBuild(store, 'PMT-31', { branch: 'feature/PMT-31-built', head: f.git('rev-parse', 'HEAD'), outcome: 'handed-over', ...(hashed ? { plan_sha256: contentHash(Buffer.from(PLAN_TEXT)) } : {}) });
    const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
    const trust = snapshot(f.io);
    const n = nextStep({ store, ticket: 'PMT-31', trust, config: trustedConfig(trust), keys });
    assert.deepEqual(n, { step: 'review', branch: 'feature/PMT-31-built', why: 'plan-rejected' }, `hashed ${hashed}`);
    let launched = 0;
    const r = await runReview({ cwd: f.root, env: f.env, ticket: 'PMT-31', nextToken: () => 'unused', launch: async () => { launched += 1; throw new Error('no launch'); } });
    assert.equal(r.outcome, 'plan-withdrawn', JSON.stringify(r));
    assert.match(r.why, /you rejected PMT-31's plan after its build: the old work is set aside \(kept as feature\/PMT-31-built-attempt-2\) and the re-plan reads your note/);
    assert.equal(launched, 0);
    assert.deepEqual(afterStep('review', r, 'PMT-31'), { go: true });
    assert.equal(readTicketStatus(store, 'PMT-31').status.state, 'ready-for-dev');
    assert.equal(existsSync(buildRecordPath(store, 'PMT-31')), false, 'the old record set aside');
    assert.notEqual(f.git('rev-parse', '--verify', '-q', 'refs/heads/feature/PMT-31-built-attempt-2'), '');
    const t2 = snapshot(f.io);
    assert.deepEqual(nextStep({ store, ticket: 'PMT-31', trust: t2, config: trustedConfig(t2), keys }), { step: 'plan' });
    assert.equal(autoApprovePlan({ store, env: f.env, ticket: 'PMT-31' }).code, 'always-wait');
  }
});

// F303 (58i rehearsal, SAMPLE-618): a queue park after the hand-over (the ship step's unknown stop,
// a host page that wasn't JSON), retried, went to in-progress, where the next step read the
// handed-over build back as "last step ended handed-over" and parked it again for you. A retry of a
// park whose note names a step after the hand-over (review, E2E, QA, proofs, ship, land, rebase),
// with the build handed over, goes back to in-review, where that step runs again. Keyed and session.
// 58j (S2): a park stores its step now; these are parks of an older MIRAI, read from their note.
const asOldPark = (store) => {
  const file = join(store.dir, 'tickets', 'PMT-31', 'status.json');
  const { resume: _r, ...old } = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, `${JSON.stringify(old, null, 2)}\n`);
};
async function handedThenParked({ reason, why, outcome = 'handed-over', handover = 'done' }) {
  const f = await approvedTicket();
  const store = openStore(f.io);
  const cur = readTicketStatus(store, 'PMT-31').status;
  move(TICKET, cur.state, 'in-progress', { by: 'script', item: 'PMT-31' });
  writeTicketStatus(store, { ticket: 'PMT-31', state: 'in-progress' }, { expectSeq: cur.seq });
  writePlan(store);
  keepBuild(store, 'PMT-31', { branch: 'feature/PMT-31-x', head: 'a'.repeat(40), outcome, why: null, at: new Date().toISOString(), handover: { status: handover } });
  const c2 = readTicketStatus(store, 'PMT-31').status;
  writeTicketStatus(store, { ticket: 'PMT-31', state: 'in-review' }, { expectSeq: c2.seq });
  parkTicket(store, 'PMT-31', { reason, why });
  asOldPark(store);
  return { f, store };
}

test('F303: a retry of a queue park after the hand-over goes back to in-review (keyed and session); a park of the build step stays in-progress', async () => {
  const shipNote = "ship of PMT-31: Unexpected token '<', \"<html><hea\"... is not valid JSON";
  for (const reason of ['unknown', 'refused']) {
    const { f, store } = await handedThenParked({ reason, why: `${reason}: ${shipNote}` });
    assert.equal(retryTarget(store, 'PMT-31'), 'in-review', reason);
    const keyed = await tty(['unpark', 'PMT-31', '--retry'], f.io, ['the host page was a one-off', 'PMT-31']);
    assert.equal(keyed.code, EXIT.OK, keyed.err + keyed.out);
    assert.equal(readTicketStatus(store, 'PMT-31').status.state, 'in-review', `${reason}: back to the step after the hand-over`);
  }
  const { f, store } = await handedThenParked({ reason: 'unknown', why: `unknown: ${shipNote}` });
  assert.equal(sessionRetry(store, 'PMT-31', { env: f.env }).to, 'in-review');
  // The other side: a park of the build (or fix) step, or a build that isn't handed over, keeps in-progress.
  const b = await handedThenParked({ reason: 'refused', why: 'base-moved: build of PMT-31: the integration branch moved' });
  assert.equal(retryTarget(b.store, 'PMT-31'), 'in-progress');
  const r = await handedThenParked({ reason: 'unknown', why: `unknown: ${shipNote}`, outcome: 'red-confirmed' });
  assert.equal(retryTarget(r.store, 'PMT-31'), 'in-progress');
  // The park such a retry left before this rule: a finished green hand-over read back from
  // in-progress (build-handed-over) goes to in-review; a red half's hand-over (status red) doesn't.
  const left = await handedThenParked({ reason: 'needs-you', why: "build-handed-over: PMT-31's last step ended handed-over", handover: 'done' });
  assert.equal(retryTarget(left.store, 'PMT-31'), 'in-review');
  const red = await handedThenParked({ reason: 'needs-you', why: "build-handed-over: PMT-31's last step ended handed-over", handover: 'red' });
  assert.equal(retryTarget(red.store, 'PMT-31'), 'in-progress');
});

// F303: the plan step's park is read from the note as the queue writes it (the park's sentence first).
test('F303: a park of the plan step, with the queue\'s sentence before its code, goes back to ready-for-dev', async () => {
  const { store } = await handedThenParked({ reason: 'needs-you', why: 'plan-refused: plan of PMT-31: refused: .git changed' });
  assert.match(readTicketStatus(store, 'PMT-31').status.note, /^A step of it stopped for you/);
  assert.equal(retryTarget(store, 'PMT-31'), 'ready-for-dev');
});

test('58j: a crash between the automatic approval\'s journal line and its file leaves a plan that waits, never one built with no approval on record; the next try approves it', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  allow(f);
  assert.equal((await optIn(f)).code, EXIT.OK);
  writePlan(store);
  machine(f);
  const lines = () => readJournal(store).events.filter((e) => e.type === 'plan_auto_approved').length;
  // The file can't be written: the step dies there.
  const path = approvalPath(store, 'PMT-31');
  mkdirSync(join(path, 'in-the-way'), { recursive: true });
  assert.throws(() => autoApprovePlan({ store, env: f.env, ticket: 'PMT-31' }));
  assert.equal(lines(), 1, 'on record');
  assert.equal(planApproval(store, 'PMT-31').ok, false, 'and not buildable');
  rmSync(path, { recursive: true });
  // The journal can't be written: no file either, so nothing to build from.
  const journal = join(store.dir, 'journal.jsonl');
  const text = readFileSync(journal);
  rmSync(journal);
  mkdirSync(journal);
  assert.throws(() => autoApprovePlan({ store, env: f.env, ticket: 'PMT-31' }));
  assert.equal(existsSync(path), false);
  rmSync(journal, { recursive: true });
  writeFileSync(journal, text, { mode: 0o600 });
  assert.equal(autoApprovePlan({ store, env: f.env, ticket: 'PMT-31' }).ok, true);
  assert.equal(planApproval(store, 'PMT-31').ok, true);
});
