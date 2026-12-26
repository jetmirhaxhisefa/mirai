import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { prepareBranch } from '../../src/agent/branch.js';
import { commitStep } from '../../src/agent/commit.js';
import { reviewPath, reviewsOf } from '../../src/agent/review.js';
import { attemptFailed, attemptPath, attemptStep, baseMoved, FINISHED_BUILD, readAttempt, rebaseTicket } from '../../src/run/rebase.js';
import { sentBacksOf } from '../../src/sendback/record.js';
import { loadRecordSigner, loadSigner } from '../../src/sign/signer.js';
import { verifyBranchAt, verifyBranchRecord } from '../../src/store/branch-record.js';
import { atomicWrite, ensurePrivateDir } from '../../src/store/files.js';
import { appendEvent, readJournal } from '../../src/store/journal.js';
import { isAncestor, pushBranch } from '../../src/store/git.js';
import { readTicketStatus, writeTicketStatus } from '../../src/store/tickets.js';
import { snapshot, trustedConfig } from '../../src/trust/snapshot.js';
import { epicDocs, epicRepo } from '../helpers/epic.js';
import { planFor } from '../helpers/bkt60.js';
import { buildRecordPath, keepBuild } from '../../src/agent/build.js';
import { fixFrom } from '../../src/agent/fix.js';
import { addConfirmedRed, readConfirmedRed } from '../../src/agent/unlock.js';
import { startsOver } from '../../src/cli/commands/unpark.js';
import { readBuild } from '../../src/store/attempt.js';
import { planPath, readPlan } from '../../src/agent/plan.js';
import { recordPlanAccepted } from '../../src/cli/commands/approve.js';
import { approvalHash } from '../../src/lint/frozen.js';
import { nextStep } from '../../src/run/drive.js';
import { judgeNeeds, recordNeeds, wakeTicket } from '../../src/run/needs.js';
import { readQueueWorld } from '../../src/run/queue-pick.js';
import { contentHash } from '../../src/sign/sign.js';
import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';

// Unit 53 (53-19 to 53-22): a moved base, rebased by MIRAI; a conflict, one attempt.
const EPIC = () => ({ flow: 'epic', epic: 'BKT-50', branch: 'epic/BKT-50', release: 'per-ticket' });

// BKT-52 built on the epic's first tip (record, one code commit by MIRAI), reviewed (a pass),
// pushed; then BKT-51 lands, so the host's epic tip moves on. `same`: whether BKT-51 changes the
// file BKT-52 changes (a conflict).
function moved({ same = false, file = null, docs = null } = {}) {
  const f = epicRepo(docs ? { docs } : {});
  // F286's case: your key on main too (a plan approval to sign).
  if (docs) {
    const key = createKeyPair(f.env);
    writePublicKeyFile(f.root, key.keyId, key.publicPem);
    f.git('add', '-A');
    f.git('commit', '-qm', 'your key');
    f.git('push', '-q', f.bare, 'main');
  }
  f.make();
  const tip = f.hostTip('epic/BKT-50');
  const trust = snapshot(f.io);
  const config = trustedConfig(trust);
  writeFileSync(join(f.root, 'shared.txt'), 'one\ntwo\nthree\n');
  f.git('add', '-A');
  f.git('commit', '-qm', 'shared');
  f.git('push', '-q', f.bare, 'main');
  const t2 = snapshot(f.io);
  // The epic branch takes main's new commit (as a sync would) before BKT-52 starts.
  f.git('checkout', '-q', 'epic/BKT-50');
  f.git('merge', '-q', '--no-ff', '-m', 'sync', 'main');
  f.git('push', '-q', f.bare, 'epic/BKT-50');
  f.git('checkout', '-q', 'main');
  const start = f.git('rev-parse', 'epic/BKT-50');
  const p = prepareBranch({ store: f.store, env: f.env, trust: t2, config: trustedConfig(t2), keys: f.keys(), signer: () => loadRecordSigner(f.env, f.store), ticket: 'BKT-52', ticketText: '# Second\n', unattended: true, epic: { branch: 'epic/BKT-50', tip: start } });
  writeFileSync(join(f.root, 'shared.txt'), 'one\nTWO by BKT-52\nthree\n');
  const code = commitStep({ store: f.store, env: f.env, config, ticket: 'BKT-52', what: 'second' });
  f.git('push', '-q', f.bare, p.branch);
  writeTicketStatus(f.store, { ticket: 'BKT-52', state: 'in-review' });
  keepBuild(f.store, 'BKT-52', { branch: p.branch, head: code, commit: code, base: t2.baseSha, code_base: start, creation_sha: p.creationSha, launch: 'L-1', outcome: 'handed-over' });
  ensurePrivateDir(join(f.store.dir, 'tickets', 'BKT-52'));
  atomicWrite(reviewPath(f.store, 'BKT-52', 1), `${JSON.stringify({ ticket: 'BKT-52', outcome: 'pass', complete: true, commit: code, findings: [] })}\n`);
  f.git('checkout', '-q', 'main');
  // BKT-51 lands meanwhile (by hand here: a merge into the epic branch, pushed).
  f.git('checkout', '-q', '-b', 'feature/BKT-51-x', start);
  if (file) mkdirSync(join(f.root, dirname(file)), { recursive: true });
  writeFileSync(join(f.root, file ?? (same ? 'shared.txt' : 'other.txt')), same ? 'one\nTWO by BKT-51\nthree\n' : 'BKT-51\n');
  f.git('add', '-A');
  f.git('commit', '-qm', 'BKT-51');
  f.git('checkout', '-q', 'epic/BKT-50');
  f.git('merge', '-q', '--no-ff', '-m', 'Merge BKT-51', 'feature/BKT-51-x');
  f.git('push', '-q', f.bare, 'epic/BKT-50');
  f.git('checkout', '-q', 'main');
  const host = { pushUrl: f.bare, helper: null, ca: null };
  const rebase = () => rebaseTicket({ cwd: f.root, env: f.env, ticket: 'BKT-52', hostOf: () => host, flowOf: EPIC });
  return { ...f, tip, start, branch: p.branch, code, newTip: f.hostTip('epic/BKT-50'), rebase, host };
}

test('53-20: a moved tip with no overlap → rebased by MIRAI: the record made again on the new tip, the lease names the old head, the review stands (same patch), QA and the checks run again', async () => {
  const f = moved();
  const before = f.hostTip(f.branch);
  assert.equal(baseMoved({ cwd: f.root, env: f.env, store: f.store, ticket: 'BKT-52', hostOf: () => f.host, flowOf: EPIC }), true);
  const r = await f.rebase();
  assert.equal(r.outcome, 'rebased', JSON.stringify(r));
  assert.equal(r.patchSame, true);
  assert.equal(r.lease, before, 'the lease names the head MIRAI pushed before');
  assert.equal(f.hostTip(f.branch), r.head, 'pushed');
  // F308: the line says it pushed (ship and handover count only a push).
  assert.equal(readJournal(f.store).events.filter((e) => e.type === 'rebased').at(-1).pushed, true);
  const v = verifyBranchAt({ root: f.store.checkout, env: f.store.gitEnv, branch: f.branch, keys: f.keys(), repoId: f.store.repoId });
  assert.equal(v.ok, true, v.reason);
  assert.equal(v.record.parent.sha, f.newTip);
  assert.equal(f.git('rev-parse', `${v.creationSha}^`), f.newTip);
  assert.equal(f.git('show', `${r.head}:shared.txt`), 'one\nTWO by BKT-52\nthree');
  assert.equal(f.git('show', `${r.head}:other.txt`), 'BKT-51', 'the other ticket\'s change is under it');
  const reviews = reviewsOf(f.store, 'BKT-52');
  assert.equal(reviews.at(-1).record.commit, r.head, 'the review copied to the new commit: no second review launch');
  assert.equal(reviews.at(-1).record.rebased_from.commit, f.code);
  assert.equal(f.git('rev-parse', `refs/mirai/pre-rebase/BKT-52/1`), f.code, 'the head before kept');
  const ev = readJournal(f.store).events.find((e) => e.type === 'rebased');
  assert.deepEqual([ev.from_parent, ev.to_parent, ev.old_head, ev.new_head, ev.clean, ev.patch_same], [f.start, f.newTip, f.code, r.head, true, true]);
  assert.equal(baseMoved({ cwd: f.root, env: f.env, store: f.store, ticket: 'BKT-52', hostOf: () => f.host, flowOf: EPIC }), false);
  assert.equal((await f.rebase()).outcome, 'unchanged');
});

// 58j-S1 (seeds 1105, 2218): the pass was of the code before the fix; the run ended between the fix and
// its review, and the base moved. The rebase copied the old pass, and the fix shipped with no review.
test('58j-S3: a clean rebase carries over only a review of the work handed over, never one from before a fix', async () => {
  const f = moved();
  const file = reviewPath(f.store, 'BKT-52', 1);
  atomicWrite(file, `${JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), commit: f.start })}\n`);
  const r = await f.rebase();
  assert.equal(r.patchSame, true);
  assert.equal(reviewsOf(f.store, 'BKT-52').length, 1, 'no copy');
  const trust = snapshot(f.io);
  assert.equal(nextStep({ store: f.store, ticket: 'BKT-52', trust, config: trustedConfig(trust), keys: f.keys() }).step, 'review');
});

test('54-62: the rebased record keeps its first created_at; its signature is dated at the rebase; a key retired in between → the rebased record refused', async () => {
  const f = moved();
  const first = verifyBranchAt({ root: f.store.checkout, env: f.store.gitEnv, branch: f.branch, keys: f.keys(), repoId: f.store.repoId });
  assert.equal(first.ok, true, first.reason);
  const created = first.record.created_at;
  const at = new Date(Date.parse(created) + 3 * 3_600_000);
  const r = await rebaseTicket({ cwd: f.root, env: f.env, ticket: 'BKT-52', hostOf: () => f.host, flowOf: EPIC, now: () => at });
  assert.equal(r.outcome, 'rebased', JSON.stringify(r));
  const v = verifyBranchAt({ root: f.store.checkout, env: f.store.gitEnv, branch: f.branch, keys: f.keys(), repoId: f.store.repoId });
  assert.equal(v.ok, true, v.reason);
  assert.equal(v.record.created_at, created, 'created_at is the ticket\'s first (QA_CUTOFF reads it)');
  const bytes = Buffer.from(f.git('show', `${v.creationSha}:.mirai/records/BKT-52/branch.json`));
  const signed = JSON.parse(bytes.toString('utf8'));
  assert.equal(signed.signature.ts, at.toISOString(), 'the signature carries the rebase\'s time, never the first date');
  // The signing key retired (revoked) one hour after the start, before the rebase: today's rule
  // (sign.js: revoked at or before ts) refuses the rebased record.
  const keys = new Map([...f.keys()].map(([id, k]) => [id, id === signed.signature.key_id ? { ...k, revokedAt: Date.parse(created) + 3_600_000 } : k]));
  const again = verifyBranchRecord(bytes, { branch: f.branch, keys, repoId: f.store.repoId });
  assert.equal(again.ok, false);
  assert.match(again.reason, /revoked before this was signed/);
  // The record from before the rebase, signed at the start, still verifies with that key.
  const old = verifyBranchRecord(Buffer.from(f.git('show', `${first.creationSha}:.mirai/records/BKT-52/branch.json`)), { branch: f.branch, keys, repoId: f.store.repoId });
  assert.equal(old.ok, true, old.reason);
});

test('53-21: a conflict → the patch applied three-way and committed with its markers, one Kai launch granted its own round, the attempt recorded', async () => {
  const f = moved({ same: true });
  const r = await f.rebase();
  assert.equal(r.outcome, 'attempted', JSON.stringify(r));
  assert.deepEqual(r.files, ['shared.txt']);
  assert.match(f.git('show', `${r.head}:shared.txt`), /<<<<<<<[^]*=======[^]*>>>>>>>/);
  assert.equal(readTicketStatus(f.store, 'BKT-52').status.state, 'in-progress');
  const sent = sentBacksOf(f.store, 'BKT-52').at(-1).record;
  assert.equal(sent.conflict, true);
  assert.equal(sent.commit, r.head);
  assert.deepEqual(sent.findings.map((x) => [x.id, x.file, x.category]), [['C-1', 'shared.txt', 'rebase-conflict']]);
  assert.match(sent.findings[0].claim, /doesn't apply cleanly here on the latest epic\/BKT-50/);
  const events = readJournal(f.store).events;
  assert.ok(events.some((e) => e.type === 'rebase_grant' && e.ticket === 'BKT-52' && e.round === 1));
  assert.ok(events.some((e) => e.type === 'rebased' && e.clean === false));
  const a = readAttempt(f.store, 'BKT-52');
  assert.deepEqual([a.files, a.kai, a.pre_rebase], [['shared.txt'], false, 'refs/mirai/pre-rebase/BKT-52/1']);
  // A red check after Kai's launch → parked rebase-conflict, naming checks; the attempt closed.
  assert.equal(attemptStep('fix', { outcome: 'handed-over' }), null);
  assert.equal(attemptStep('fix', { outcome: 'checks-failed' }), 'checks');
  assert.equal(attemptStep('review', { outcome: 'changes' }), 'review');
  assert.equal(attemptStep('qa', { outcome: 'fail' }), 'qa');
  assert.equal(attemptStep('proofs', { outcome: 'trace-failed' }), 'checks');
  const note = attemptFailed(f.store, 'BKT-52', 'checks', 'unit: 1 new failure');
  assert.match(note, /failed at checks[^]*shared\.txt[^]*refs\/mirai\/pre-rebase\/BKT-52\/1/);
  const st = readTicketStatus(f.store, 'BKT-52').status;
  assert.deepEqual([st.state, st.park_reason], ['blocked', 'rebase-conflict']);
  assert.equal(existsSync(attemptPath(f.store, 'BKT-52')), false);
});

test('53-22: a base that moved only in MIRAI\'s own files or the docs (a key, a ticket file) isn\'t a moved base: no rebase', () => {
  for (const file of ['.mirai/keys/k-other.machine.pub', 'docs/mirai/tickets/BKT-53.md']) {
    const f = moved({ file });
    assert.equal(baseMoved({ cwd: f.root, env: f.env, store: f.store, ticket: 'BKT-52', hostOf: () => f.host, flowOf: EPIC }), false, file);
  }
});

// Unit 56b (F160): the conflict attempt's commit, with its markers, is never pushed. The host keeps
// MIRAI's push from before; the resolved head goes out once, under the lease rule handover and ship
// already have (the host at MIRAI's last push); a failed attempt leaves the host as it was.
// F308: a host branch outside the old head's history (after `mirai restart`) is left alone, and
// the `rebased` line says it didn't push, so ship never takes the local head for MIRAI's push.
test('F308: a clean rebase that leaves the host alone records pushed: false', async () => {
  const f = moved();
  const stranger = f.git('commit-tree', '-m', 'not in the old head\'s history', `${f.newTip}^{tree}`);
  f.git('push', '-q', f.bare, `+${stranger}:refs/heads/${f.branch}`);
  const r = await f.rebase();
  assert.equal(r.outcome, 'rebased', JSON.stringify(r));
  assert.equal(r.lease, null);
  assert.equal(f.hostTip(f.branch), stranger, 'the host left alone');
  assert.equal(readJournal(f.store).events.filter((e) => e.type === 'rebased').at(-1).pushed, false);
});

test('56b-6 (F160): a conflict attempt leaves the host\'s branch unchanged, with no markers; the resolved head is pushed once under the lease; a failed attempt parks with the host unchanged', async () => {
  for (const ending of ['resolved', 'failed']) {
    const f = moved({ same: true });
    // MIRAI's own push of the branch before the rebase, as ship records it.
    appendEvent(f.store, { type: 'pushed', by: 'script', ticket: 'BKT-52', branch: f.branch, sha: f.code, proofs: 'pass' });
    assert.equal(f.hostTip(f.branch), f.code);
    const r = await f.rebase();
    assert.equal(r.outcome, 'attempted', JSON.stringify(r));
    assert.equal(r.lease, null, 'nothing pushed');
    assert.equal(f.hostTip(f.branch), f.code, `${ending}: the host's branch is unchanged`);
    assert.doesNotMatch(f.git('show', `${f.hostTip(f.branch)}:shared.txt`), /<<<<<<<|>>>>>>>/);
    assert.match(f.git('show', `${r.head}:shared.txt`), /<<<<<<</, 'the markers stay local, for Kai');
    if (ending === 'failed') {
      attemptFailed(f.store, 'BKT-52', 'kai', 'the handover was blocked');
      assert.equal(readTicketStatus(f.store, 'BKT-52').status.park_reason, 'rebase-conflict');
      assert.equal(f.hostTip(f.branch), f.code, 'parked: the host still has no marker commit');
      continue;
    }
    // Kai resolves it (a stand-in): the markers gone, committed by MIRAI on the branch.
    writeFileSync(join(f.root, 'shared.txt'), 'one\nTWO by BKT-51 and BKT-52\nthree\n');
    const resolved = commitStep({ store: f.store, env: f.env, config: trustedConfig(snapshot(f.io)), ticket: 'BKT-52', what: 'resolved' });
    // Ship's and handover's rule (ship.js, handover.js): a host head that isn't behind ours but is
    // MIRAI's last push is overwritten with --force-with-lease naming it. Here that is exactly so.
    const events = readJournal(f.store).events;
    const lastPushed = [...events].reverse().find((e) => e.type === 'pushed' && e.ticket === 'BKT-52' && e.branch === f.branch)?.sha;
    const there = f.hostTip(f.branch);
    assert.equal(there, lastPushed, 'the host is at MIRAI\'s last push');
    assert.equal(isAncestor(f.root, there, resolved, f.store.gitEnv), false, 'not a fast-forward: ship takes the lease');
    const p = pushBranch(f.root, f.bare, f.branch, resolved, f.store.gitEnv, { helper: null, ca: null, lease: there });
    assert.equal(p.ok, true, p.why);
    assert.equal(f.hostTip(f.branch), resolved, 'the resolved head, over MIRAI\'s last push');
    assert.doesNotMatch(f.git('show', `${resolved}:shared.txt`), /<<<<<<</);
  }
});

// Unit 58i (F286): the wake of an `after-missing` park builds again. On the rehearsal, SAMPLE-608
// woke when SAMPLE-603 landed, was rebased onto the new epic tip (53-22), and parked needs-again
// with no launch: the rebase marked its old blocked record handed-over and new, so the next step
// read the old stop back. The real record, the real rebase path, then the next step.
test('F286: a woken ticket builds again: its old blocked build set aside (one helper), no stale rebase, the next step is one new build; a needs stop after the wake is needs-again', async () => {
  const f = moved({ docs: epicDocs() });
  const { store } = f;
  const keys = f.keys();
  // BKT-52's plan, approved; its build stopped blocked for BKT-51 (a launch before the wake).
  writeFileSync(planPath(store, 'BKT-52'), planFor('BKT-52'));
  writeTicketStatus(store, { ticket: 'BKT-52', state: 'in-progress' });
  const text = readPlan(store, 'BKT-52');
  recordPlanAccepted(store, 'BKT-52', { current: readTicketStatus(store, 'BKT-52').status, text, hash: approvalHash(text), signer: loadSigner(f.env, store), answeredAfter: 1 });
  const handover = { status: 'blocked', summary: 'stopped', tests_run: [], checks_run: [], blocked_reason: 'needs BKT-51', blocked_kind: 'needs-ticket', needs_ticket: 'BKT-51' };
  keepBuild(store, 'BKT-52', { branch: f.branch, head: f.code, commit: f.code, base: snapshot(f.io).baseSha, code_base: f.start, creation_sha: null, launch: '20261224000000-0000aaaa', plan_sha256: contentHash(Buffer.from(text)), at: '2026-12-24T00:00:05.000Z', outcome: 'blocked', why: 'needs BKT-51', blocked_kind: 'needs-ticket', handover });
  // Parked after-missing; BKT-51 has landed on the epic branch (moved() merged it).
  const cur = readTicketStatus(store, 'BKT-52').status;
  writeTicketStatus(store, { ticket: 'BKT-52', state: 'blocked', park_reason: 'after-missing', note: 'needs BKT-51' }, { expectSeq: cur.seq });
  recordNeeds(store, 'BKT-52', { needs: 'BKT-51', at: '2026-12-24T00:00:06.000Z' });
  assert.ok(wakeTicket(store, { ticket: 'BKT-52', needs: 'BKT-51', to: 'in-progress' }), 'woken');
  assert.equal(existsSync(buildRecordPath(store, 'BKT-52')), false, 'the old blocked record is set aside');
  // The queue's own order (ticketSteps): a moved base is rebased first, then the next step.
  if (baseMoved({ cwd: f.root, env: f.env, store, ticket: 'BKT-52', hostOf: () => f.host, flowOf: EPIC })) await f.rebase();
  const trust = snapshot(f.io);
  const n = nextStep({ store, ticket: 'BKT-52', trust, config: trustedConfig(trust), keys });
  assert.deepEqual(n, { step: 'build' }, `exactly one new build after the wake, not the old stop: ${JSON.stringify(n)}`);
  // That launch stops for BKT-51 again: needs-again, yours (58j: a stop from before the wake is
  // another attempt's, so it never gets here).
  const world = readQueueWorld({ store, cwd: f.root, env: f.env });
  assert.equal(judgeNeeds({ store, world, ticket: 'BKT-52', needs: 'BKT-51' }).code, 'needs-again');
});

// F286: a rebase moves a blocked build's commits, never its outcome (it was marked handed-over).
test('F286: a rebase keeps a blocked build blocked, with its time', async () => {
  const f = moved();
  const last = JSON.parse(readFileSync(buildRecordPath(f.store, 'BKT-52'), 'utf8'));
  keepBuild(f.store, 'BKT-52', { ...last, outcome: 'blocked', why: 'needs BKT-51', at: '2026-12-24T00:00:05.000Z', handover: { status: 'blocked' } });
  writeTicketStatus(f.store, { ticket: 'BKT-52', state: 'in-progress' });
  const r = await f.rebase();
  assert.equal(r.outcome, 'rebased', JSON.stringify(r));
  const after = JSON.parse(readFileSync(buildRecordPath(f.store, 'BKT-52'), 'utf8'));
  assert.equal(after.outcome, 'blocked');
  assert.equal(after.at, '2026-12-24T00:00:05.000Z');
});

// 58j-S1 (seed 402): a fix round cut short (a usage limit, a failed agent), the epic moved, the run went on.
// The rebase moved the branch, and where the round starts stayed at the old commit: every fix after it was
// refused as build-moved, and no retry got past that.
test('58j-S3: a cut-short fix round starts from where the rebase put the branch, clean or with conflicts', async () => {
  for (const same of [false, true]) {
    for (const [outcome, at] of [['usage-limit', 'review_from'], ['checks-failed', 'fix_from']]) {
      const f = moved({ same });
      const last = JSON.parse(readFileSync(buildRecordPath(f.store, 'BKT-52'), 'utf8'));
      const from = { commit: f.code, branch: f.branch, launch: 'L-1', tests: null, review: 1, findings: [{ id: 'R-1', claim: 'x' }] };
      keepBuild(f.store, 'BKT-52', { ...last, outcome, step: 'fix' });
      atomicWrite(buildRecordPath(f.store, 'BKT-52'), JSON.stringify({ ...JSON.parse(readFileSync(buildRecordPath(f.store, 'BKT-52'), 'utf8')), [at]: from }));
      writeTicketStatus(f.store, { ticket: 'BKT-52', state: 'in-progress' }, { expectSeq: readTicketStatus(f.store, 'BKT-52').status.seq });
      const r = await f.rebase();
      assert.equal(r.outcome, same ? 'attempted' : 'rebased');
      const next = fixFrom(f.store, 'BKT-52', readBuild(f.store, 'BKT-52'));
      assert.equal(next?.commit, r.head, `${outcome}, ${r.outcome}`);
      assert.equal(Boolean(next.conflict), same);
      if (outcome === 'usage-limit') assert.equal(next.findings.some((x) => x.id === 'R-1'), !same, 'the round it was in, or the conflict first');
    }
  }
});

// Unit 58i (F302): a build whose red half was confirmed and whose green launch was then refused
// (the rehearsal's SAMPLE-609: `base-moved`, seq 1233) is MIRAI's to go on with. Retried (unpark
// --retry, seq 1237), the queue rebased it onto the new epic tip, which rewrote the red-confirmed
// record as handed-over; the next step read that back as "last step ended handed-over" and parked
// it needs-you, whose Next (unpark --retry) leads back to the same park. The real record, the real
// rebase path, then the next step: one build (its green half), and the record stays red-confirmed.
test('F302: a red-confirmed build whose green launch was refused builds again after a retry; the rebase keeps it red-confirmed', async () => {
  const f = moved({ docs: epicDocs() });
  const { store } = f;
  const keys = f.keys();
  writeFileSync(planPath(store, 'BKT-52'), planFor('BKT-52'));
  writeTicketStatus(store, { ticket: 'BKT-52', state: 'in-progress' });
  const text = readPlan(store, 'BKT-52');
  recordPlanAccepted(store, 'BKT-52', { current: readTicketStatus(store, 'BKT-52').status, text, hash: approvalHash(text), signer: loadSigner(f.env, store), answeredAfter: 1 });
  const handover = { status: 'red', summary: 'the red tests fail by assertion', tests_run: [], checks_run: [], blocked_reason: null };
  keepBuild(store, 'BKT-52', { branch: f.branch, head: f.code, commit: f.code, base: snapshot(f.io).baseSha, code_base: f.start, creation_sha: null, launch: '20261224000000-0000aaaa', plan_sha256: contentHash(Buffer.from(text)), at: '2026-12-24T00:00:05.000Z', outcome: 'red-confirmed', why: null, handover, red_check: { verdict: 'ok', rows: [] } });
  // The green launch refused (no record change); parked `refused`; your retry.
  const cur = readTicketStatus(store, 'BKT-52').status;
  writeTicketStatus(store, { ticket: 'BKT-52', state: 'blocked', park_reason: 'refused', note: 'base-moved' }, { expectSeq: cur.seq });
  const parked = readTicketStatus(store, 'BKT-52').status;
  writeTicketStatus(store, { ticket: 'BKT-52', state: 'in-progress' }, { expectSeq: parked.seq });
  if (baseMoved({ cwd: f.root, env: f.env, store, ticket: 'BKT-52', hostOf: () => f.host, flowOf: EPIC })) assert.equal((await f.rebase()).outcome, 'rebased');
  assert.equal(JSON.parse(readFileSync(buildRecordPath(store, 'BKT-52'), 'utf8')).outcome, 'red-confirmed', 'a rebase moves the commits, never the outcome');
  const trust = snapshot(f.io);
  const n = nextStep({ store, ticket: 'BKT-52', trust, config: trustedConfig(trust), keys });
  assert.deepEqual(n, { step: 'build' }, `the green half is MIRAI's next step, not a stop for you: ${JSON.stringify(n)}`);
  // F341: nor is a red round found wrong whose next one a crash cut.
  keepBuild(store, 'BKT-52', { ...readBuild(store, 'BKT-52'), outcome: 'red-failed', why: 'a test passes already' });
  assert.deepEqual(nextStep({ store, ticket: 'BKT-52', trust, config: trustedConfig(trust), keys }), { step: 'build' });
  assert.equal(startsOver(store, 'BKT-52', 'in-progress', 'needs-you'), false, 'a retry goes on too');
});

// F341 (seed 43971): the rows MIRAI saw fail before the code are remembered by commit. A rebase makes the
// commits again: forgotten, the next build finds their tests passing "before the code" and stops for you.
test('F341: tests confirmed red stay confirmed over a rebase, clean or with conflicts; one of another branch stays where it is', async () => {
  for (const same of [false, true]) {
    const f = moved({ same });
    const other = f.git('rev-parse', 'main').trim();
    const off = f.git('commit-tree', `${other}^{tree}`, '-m', 'another branch').trim();
    addConfirmedRed(f.store, 'BKT-52', { commit: f.code, rows: [{ id: 'a.test.js::one', kind: 'red', level: 'unit', verdict: 'ok' }] });
    addConfirmedRed(f.store, 'BKT-52', { commit: off, rows: [{ id: 'a.test.js::two', kind: 'red', level: 'unit', verdict: 'ok' }] });
    const r = await f.rebase();
    assert.equal(r.outcome, same ? 'attempted' : 'rebased');
    assert.deepEqual(readConfirmedRed(f.store, 'BKT-52').map((x) => [x.id, x.commit]), [['a.test.js::one', r.head], ['a.test.js::two', off]]);
  }
});

// F302 (coordinator, 2026-12-24): the rebase keeps every outcome it doesn't name as finished. Every
// `outcome` the source writes or compares (a new one too: read from src, not listed here), set on
// the build record, rebased by the real path: none becomes handed-over unless it was finished before.
function outcomesInSource() {
  const found = new Set();
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (p.endsWith('.js')) for (const m of readFileSync(p, 'utf8').matchAll(/outcome(?:\s*:\s*|\s*[!=]==\s*)'([a-z][a-z0-9-]*)'/g)) found.add(m[1]);
    }
  };
  walk(join(dirname(new URL(import.meta.url).pathname), '..', '..', 'src'));
  for (const o of ['usage-limit', 'env-fault', 'killed', 'discarded', 'again', 'restarted', 'red-confirmed', 'checks-failed', 'blocked']) found.add(o);
  return [...found].sort();
}

test('F302: the rebase keeps every outcome but a finished one: none becomes handed-over unless it was', async () => {
  const f = moved();
  const original = JSON.parse(readFileSync(buildRecordPath(f.store, 'BKT-52'), 'utf8'));
  const oldHead = f.hostTip(f.branch);
  const outcomes = outcomesInSource();
  assert.ok(outcomes.length > 20, `the source's outcomes were read: ${outcomes.join(', ')}`);
  const wrong = [];
  for (const outcome of outcomes) {
    // Back to the moved state: the branch at its old head (here and on the host), the record as built.
    f.git('checkout', '-q', 'main');
    // Refs packed (git's gc, a host's git): the pre-rebase refs are counted from git, not from files.
    f.git('pack-refs', '--all');
    f.git('branch', '-f', f.branch, oldHead);
    f.git('push', '-qf', f.bare, `${oldHead}:refs/heads/${f.branch}`);
    keepBuild(f.store, 'BKT-52', { ...original, outcome, why: `why ${outcome}`, at: '2026-12-24T00:00:05.000Z', handover: { status: outcome === 'handed-over' ? 'done' : 'partial' } });
    const r = await f.rebase();
    assert.equal(r.outcome, 'rebased', `${outcome}: ${JSON.stringify(r)}`);
    const after = JSON.parse(readFileSync(buildRecordPath(f.store, 'BKT-52'), 'utf8'));
    if (FINISHED_BUILD.includes(outcome)) {
      if (after.outcome !== outcome) wrong.push(`${outcome} → ${after.outcome}`);
    } else if (after.outcome !== (outcome === 'blocked' ? 'blocked' : outcome) || after.why !== `why ${outcome}` || after.at !== '2026-12-24T00:00:05.000Z') {
      wrong.push(`${outcome} → ${after.outcome} (${after.why}, ${after.at})`);
    }
  }
  assert.deepEqual(wrong, [], `outcomes the rebase changed: ${wrong.join('; ')}`);
});
