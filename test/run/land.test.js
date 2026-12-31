import { test } from 'node:test';
import { defaultSleep } from '../../src/run/pause.js';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildRecordPath, keepBuild } from '../../src/agent/build.js';
import { approvalPath, planContext, planPath } from '../../src/agent/plan.js';
import { approvalHash } from '../../src/lint/frozen.js';
import { contentHash, signObject } from '../../src/sign/sign.js';
import { loadSigner } from '../../src/sign/signer.js';
import { PLAN_TEXT as FIXTURE_PLAN } from '../proofs/fixture.js';
import { codeCommitOf, landConditions, landTicket, ownFilesIn } from '../../src/run/land.js';
import { createKeyPair, createMachineKey, loadMachineKey, writePublicKeyFile } from '../../src/sign/keys.js';
import { appendEvent, readJournal } from '../../src/store/journal.js';
import { writeTicketStatus } from '../../src/store/tickets.js';
import { snapshot, trustedConfig } from '../../src/trust/snapshot.js';
import { epicRepo } from '../helpers/epic.js';
import { ticketSteps } from '../../src/run/drive.js';
import { attemptPath, readAttempt } from '../../src/run/rebase.js';
import { tempDir } from '../tests/run-fixture.js';

// Unit 53 (53-9, 53-14 to 53-19, 53-40, 53-41): MIRAI's land.

const EPIC = { flow: 'epic', epic: 'BKT-50', branch: 'epic/BKT-50', release: 'per-ticket' };
const HASH = `sha256:${'c'.repeat(64)}`;
const bareGit = (bare, ...a) => execFileSync('/usr/bin/git', ['--git-dir', bare, ...a]).toString().trim();

// The epic branch made, BKT-51 built on its tip, pushed, its MR open with valid proofs; a host
// stand-in that merges as GitHub does (a merge commit, never squash) and counts its calls.
function landable({ file = 'a.txt', ci = 'passed', approved = true } = {}) {
  const f = epicRepo();
  f.make();
  const tip = f.hostTip('epic/BKT-50');
  const branch = 'feature/BKT-51-holiday';
  f.git('checkout', '-q', '-b', branch, tip);
  mkdirSync(join(f.root, file, '..'), { recursive: true });
  writeFileSync(join(f.root, file), 'BKT-51\n');
  f.git('add', '-A');
  f.git('commit', '-qm', 'BKT-51: holiday');
  const head = f.git('rev-parse', 'HEAD');
  f.git('push', '-q', f.bare, branch);
  f.git('checkout', '-q', 'main');
  writeTicketStatus(f.store, { ticket: 'BKT-51', state: 'in-review' });
  keepBuild(f.store, 'BKT-51', { branch, head, commit: head, base: snapshot(f.io).baseSha, code_base: tip, outcome: 'handed-over' });
  appendEvent(f.store, { type: 'pushed', by: 'script', ticket: 'BKT-51', branch, sha: head, proofs: 'pass' });
  appendEvent(f.store, { type: 'mr_opened', by: 'script', ticket: 'BKT-51', head, target: 'epic/BKT-50', number: 7, url: 'https://github.com/o/r/pull/7' });
  const calls = { merge: [], deleted: [], state: 0 };
  const host = {
    pushUrl: f.bare, helper: null, ca: null,
    state: { state: 'open', head, mergeable: true, why: null, ci: { state: ci, checks: ci === 'none' ? [] : [{ name: 'ci/test', state: ci }] } },
    tipOverride: null,
    mrState() {
      calls.state++;
      return typeof host.state === 'function' ? host.state(calls.state) : host.state;
    },
    branchTip(b) {
      return host.tipOverride ?? bareGit(f.bare, 'rev-parse', b);
    },
    mergeMr(number, { head: h, base }) {
      calls.merge.push({ number, head: h, base });
      const work = join(tempDir('merge53'), 'w');
      execFileSync('/usr/bin/git', ['clone', '-q', '-b', base, f.bare, work]);
      execFileSync('/usr/bin/git', ['-C', work, '-c', 'user.email=h@example.com', '-c', 'user.name=host', 'merge', '-q', '--no-ff', '-m', `Merge pull request #${number}`, `origin/${branch}`]);
      execFileSync('/usr/bin/git', ['-C', work, 'push', '-q', 'origin', base]);
      return { mergeSha: execFileSync('/usr/bin/git', ['-C', work, 'rev-parse', 'HEAD']).toString().trim() };
    },
    deleteBranch(b) {
      calls.deleted.push(b);
    },
  };
  // F295: the plan BKT-51 was built from, approved by your key (the land refuses any other record).
  const key = createKeyPair(f.env);
  writePublicKeyFile(f.root, key.keyId, key.publicPem);
  f.git('add', '-A');
  f.git('commit', '-qm', 'your key');
  const text = FIXTURE_PLAN.replaceAll('PMT-31', 'BKT-51');
  writeFileSync(planPath(f.store, 'BKT-51'), text);
  const approve = () => writeFileSync(approvalPath(f.store, 'BKT-51'), `${JSON.stringify(signObject({ kind: 'plan', ticket: 'BKT-51', approval_hash: approvalHash(text) }, loadSigner(f.env, f.store), { context: planContext(f.store) }), null, 2)}\n`);
  if (approved) approve();
  keepBuild(f.store, 'BKT-51', { ...JSON.parse(readFileSync(buildRecordPath(f.store, 'BKT-51'), 'utf8')), plan_sha256: contentHash(Buffer.from(text)) });
  const ok = () => ({ ok: true, failed: null, ci, code: head, proofs: { matched: { review: { path: 'r.json', codeHash: HASH }, gate: { path: 'g.json', codeHash: HASH }, qa: { path: 'q.json', codeHash: HASH } } } });
  const land = (o = {}) => landTicket({ cwd: f.root, env: f.env, ticket: 'BKT-51', hostOf: () => host, flowOf: () => EPIC, conditions: ok, sleep: async () => {}, ...o });
  return { ...f, tip, head, branch, host, calls, land, ok, text, approve };
}

test('54-53: a host that won\'t make merge commits → the land stops before any merge call, yours, naming the setting', async () => {
  const f = landable();
  f.host.mergeSettings = () => ({ ok: false, setting: 'Settings → General → Pull Requests: "Allow merge commits"' });
  const r = await f.land();
  assert.equal(r.outcome, 'needs-you');
  assert.equal(r.condition, 'merge-method');
  assert.match(r.why, /^MIRAI merges with merge commits: .*Allow merge commits/);
  assert.deepEqual(f.calls.merge, []);
  f.host.mergeSettings = () => ({ ok: true });
  assert.equal((await f.land()).outcome, 'landed');
});

test('53-14, 53-15: all conditions hold → the signed line, then one merge pinned to H into the epic branch, then mr_merged; the merge commit\'s parents are the epic tip and H', async () => {
  const f = landable();
  const r = await f.land();
  assert.equal(r.outcome, 'landed', JSON.stringify(r));
  assert.deepEqual(f.calls.merge, [{ number: 7, head: f.head, base: 'epic/BKT-50' }]);
  assert.deepEqual(f.calls.deleted, [f.branch]);
  const events = readJournal(f.store, { keys: f.keys() }).events;
  const i = events.findIndex((e) => e.type === 'landed');
  const j = events.findIndex((e) => e.type === 'mr_merged');
  assert.ok(i >= 0 && j > i, 'the signed line before the merge\'s line');
  assert.equal(events[i].by, 'machine');
  assert.ok(events[i].signature);
  assert.deepEqual([events[i].ticket, events[i].epic, events[i].mr, events[i].head, events[i].parent, events[i].code_hash], ['BKT-51', 'BKT-50', 7, f.head, f.tip, HASH]);
  assert.deepEqual([events[j].target, events[j].epic, events[j].head, events[j].merge_sha], ['epic', 'BKT-50', f.head, r.mergeSha]);
  assert.deepEqual(bareGit(f.bare, 'rev-list', '--parents', '-n', '1', r.mergeSha).split(' ').slice(1), [f.tip, f.head]);
  assert.equal(f.git('rev-parse', 'epic/BKT-50'), r.mergeSha, 'the local epic branch fast-forwarded');
  // Again: landed already, nothing more.
  assert.equal((await f.land()).already, true);
  assert.equal(f.calls.merge.length, 1);
});

test('53-14: a failing condition → no merge call, no landed line, the condition named', async () => {
  const f = landable();
  const r = await f.land({ conditions: () => ({ ok: false, failed: { condition: 'review', why: 'the review proof isn\'t a pass of this code' } }) });
  assert.deepEqual([r.outcome, r.condition], ['refused', 'review']);
  assert.equal(f.calls.merge.length, 0);
  assert.equal(f.calls.merge.length, 0);
});

test('53-14 (each condition), 53-9, 53-19: landConditions says which one failed', () => {
  const f = landable({ file: '.mirai/keys/k-evil.pub' });
  const trust = snapshot(f.io);
  const config = trustedConfig(trust);
  const code = f.head;
  const proofs = (o = {}) => ({ outcome: 'pass', base: f.tip, matched: { review: { codeHash: HASH }, gate: { codeHash: HASH, headSha: code, baseSha: f.tip }, qa: { codeHash: HASH }, ...o } });
  const mr = (o = {}) => ({ state: 'open', head: f.head, mergeable: true, why: null, ci: { state: 'passed', checks: [] }, ...o });
  const at = (o = {}) => landConditions({ store: f.store, trust, config, keys: f.keys(), ticket: 'BKT-51', head: f.head, epicTip: f.tip, mrState: mr(o.mr), machine: o.machine ?? true, check: () => o.proofs ?? proofs(), start: () => ({ base: o.parent ?? f.tip }) });
  const failed = (o) => at(o).failed?.condition;
  // 53-9 first among these: the branch adds a key file.
  assert.equal(failed({}), 'own-files');
  assert.match(at({}).failed.why, /\.mirai\/keys\/k-evil\.pub/);
  const g = landable();
  const at2 = (o = {}) => landConditions({ store: g.store, trust: snapshot(g.io), config: trustedConfig(snapshot(g.io)), keys: g.keys(), ticket: 'BKT-51', head: g.head, epicTip: g.tip, mrState: { state: 'open', head: g.head, mergeable: true, why: null, ci: { state: 'passed', checks: [] }, ...(o.mr ?? {}) }, machine: o.machine ?? true, check: () => o.proofs ?? { outcome: 'pass', base: g.tip, matched: { review: { codeHash: HASH }, gate: { codeHash: HASH, headSha: g.head, baseSha: g.tip }, qa: { codeHash: HASH }, ...(o.matched ?? {}) } }, start: () => ({ base: o.parent ?? g.tip }) });
  const c2 = (o) => at2(o).failed?.condition ?? 'ok';
  assert.equal(c2({}), 'ok');
  const moved = at2({ parent: f.tip });
  assert.deepEqual([moved.failed.condition, moved.moved], ['base-moved', true]);
  assert.equal(c2({ proofs: { outcome: 'stale', base: g.tip, matched: {}, missing: [] } }), 'proofs');
  assert.equal(c2({ matched: { gate: { codeHash: HASH, headSha: f.head, baseSha: g.tip } } }), 'gate-head');
  assert.equal(c2({ matched: { review: null } }), 'review');
  assert.equal(c2({ matched: { qa: { codeHash: `sha256:${'d'.repeat(64)}` } } }), 'qa');
  assert.equal(c2({ machine: false }), 'machine-key');
  assert.equal(c2({ mr: { state: 'closed' } }), 'mr-open');
  assert.equal(c2({ mr: { head: f.head } }), 'mr-head');
  const conflict = at2({ mr: { mergeable: false, why: 'it has conflicts with its base' } });
  assert.deepEqual([conflict.failed.condition, conflict.moved], ['mergeable', true]);
  assert.equal(c2({ mr: { mergeable: null } }), 'mergeable');
  assert.equal(c2({ mr: { ci: { state: 'failed', checks: [{ name: 'ci/test', state: 'failed' }] } } }), 'ci-failed');
  assert.equal(c2({ mr: { ci: { state: 'pending', checks: [{ name: 'ci/test', state: 'pending' }] } } }), 'ci-pending');
  assert.equal(c2({ mr: { ci: { state: 'none', checks: [] } } }), 'ok');
});

test('53-9: MIRAI\'s own files and auto-run paths never land; a declared package.json does', () => {
  const rules = { rules: [{ name: 'hooks', class: 'auto-run', paths: ['.husky/**'] }, { name: 'manifests', class: 'protected', paths: ['package.json'] }] };
  assert.deepEqual(ownFilesIn(['.mirai/keys/k-1.pub', '.mirai/framework/x.md', '.mirai/mirai.lock', '.husky/pre-commit', 'package.json', 'app/x.php'], rules), ['.mirai/keys/k-1.pub', '.mirai/framework/x.md', '.mirai/mirai.lock', '.husky/pre-commit']);
});

test('53-14: H\'s code commit is H, or its parent when H only adds MIRAI\'s records', () => {
  const f = landable();
  assert.equal(codeCommitOf(f.store.checkout, f.head, f.store.gitEnv), f.head);
  f.git('checkout', '-q', f.branch);
  mkdirSync(join(f.root, '.mirai', 'records', 'BKT-51'), { recursive: true });
  writeFileSync(join(f.root, '.mirai', 'records', 'BKT-51', 'review-1.json'), '{}\n');
  f.git('add', '-A');
  f.git('commit', '-qm', 'records');
  assert.equal(codeCommitOf(f.store.checkout, f.git('rev-parse', 'HEAD'), f.store.gitEnv), f.head);
  f.git('checkout', '-q', 'main');
});

test('53-17: CI pending → MIRAI waits, checking every 60 s on a fake clock; landed once it passes; past the wait → needs-you, the ticket kept', async () => {
  const f = landable({ ci: 'pending' });
  let t = Date.parse('2026-12-11T14:00:00Z');
  const slept = [];
  const now = () => new Date(t);
  const sleep = async (ms) => {
    slept.push(ms);
    t += ms;
  };
  let calls = 0;
  const pending = { ok: false, failed: { condition: 'ci-pending', why: 'CI is still running' } };
  const r = await f.land({ now, sleep, conditions: () => (++calls < 3 ? pending : f.ok()) });
  assert.equal(r.outcome, 'landed');
  assert.deepEqual(slept, [60_000, 60_000]);
  const g = landable({ ci: 'pending' });
  const slept2 = [];
  const r2 = await g.land({ now, sleep: async (ms) => { slept2.push(ms); t += ms; }, conditions: () => pending });
  assert.deepEqual([r2.outcome, r2.condition], ['needs-you', 'ci-pending']);
  assert.equal(slept2.length, 20, 'the default wait: 20 minutes');
  assert.equal(g.calls.merge.length, 0);
  const failedCi = await g.land({ conditions: () => ({ ok: false, failed: { condition: 'ci-failed', why: 'CI failed: ci/test' } }) });
  assert.deepEqual([failedCi.outcome, failedCi.condition], ['needs-you', 'ci-failed']);
});

test('58j-T5: a stop during the wait for CI ends it at once; nothing is merged', async () => {
  const f = landable({ ci: 'pending' });
  const stop = new AbortController();
  const pending = { ok: false, failed: { condition: 'ci-pending', why: 'CI is still running' } };
  setTimeout(() => stop.abort(), 50);
  const r = await f.land({ conditions: () => pending, sleep: defaultSleep, signal: stop.signal });
  assert.equal(r.outcome, 'killed');
  assert.equal(readJournal(f.store).events.some((e) => e.type === 'landed'), false);
});

test('53-41: the host\'s epic tip moved between the check and the merge (another machine landed) → moved, no merge, no landed line', async () => {
  const f = landable();
  f.host.tipOverride = 'f'.repeat(40);
  const r = await f.land();
  assert.deepEqual([r.outcome, r.condition], ['moved', 'base-moved']);
  assert.equal(f.calls.merge.length, 0);
  assert.equal(readJournal(f.store).events.some((e) => e.type === 'landed'), false);
});

test('53-15, 53-41: a machine line verifies with any committed .machine.pub (two laptops), is refused unsigned or with your key, and is never a decision', () => {
  const f = epicRepo();
  // A second laptop's machine key, committed beside the first.
  const home2 = tempDir('home2');
  mkdirSync(join(home2, '.config'), { recursive: true, mode: 0o700 });
  chmodSync(join(home2, '.config'), 0o700);
  const env2 = { ...f.env, HOME: home2 };
  const m2 = createMachineKey(env2);
  writePublicKeyFile(f.root, m2.keyId, m2.publicPem, { machine: true });
  f.git('add', '-A');
  f.git('commit', '-qm', 'the second laptop\'s machine key');
  const keys = f.keys();
  const one = loadMachineKey(f.env);
  const two = loadMachineKey(env2);
  const line = (ticket) => ({ type: 'landed', by: 'machine', ticket, epic: 'BKT-50', mr: 1, head: 'a'.repeat(40), parent: 'b'.repeat(40), code_hash: HASH, proofs: { review: 'c'.repeat(40), gate: 'd'.repeat(40) } });
  appendEvent(f.store, line('BKT-51'), { signer: { privateKey: one.privateKey, keyId: one.keyId, keys, kind: 'machine' } });
  appendEvent(f.store, line('BKT-52'), { signer: { privateKey: two.privateKey, keyId: two.keyId, keys, kind: 'machine' } });
  const landed = readJournal(f.store, { keys }).events.filter((e) => e.type === 'landed');
  assert.deepEqual(landed.map((e) => [e.ticket, e.signature.key_id]), [['BKT-51', one.keyId], ['BKT-52', two.keyId]]);
  assert.throws(() => appendEvent(f.store, line('BKT-53')), /machine key only/);
  assert.throws(() => appendEvent(f.store, { ...line('BKT-53'), by: 'script' }), /by must be machine/);
  assert.throws(() => appendEvent(f.store, { type: 'note', by: 'machine', message: 'x' }), /never a machine-signed line|by must be/);
  assert.equal(keys.get(one.keyId).kind, 'machine');
});

test('53-40: no time-of-day rule: the land at 14:00 and at 03:00 gives the same events and result; 53\'s modules read no hour', async () => {
  const outcomes = [];
  for (const iso of ['2026-12-11T14:00:00', '2026-12-11T03:00:00']) {
    const f = landable();
    const r = await f.land({ now: () => new Date(iso) });
    outcomes.push([r.outcome, readJournal(f.store).events.filter((e) => ['landed', 'mr_merged'].includes(e.type)).map((e) => e.type)]);
  }
  assert.deepEqual(outcomes[0], outcomes[1]);
  assert.deepEqual(outcomes[0], ['landed', ['landed', 'mr_merged']]);
  const { readFileSync } = await import('node:fs');
  for (const file of ['src/run/land.js', 'src/run/rebase.js', 'src/epic/branch.js', 'src/epic/chain.js', 'src/epic/flow.js', 'src/epic/sync.js', 'src/epic/mr.js']) {
    let text;
    try {
      text = readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
    } catch {
      continue;
    }
    assert.doesNotMatch(text, /getHours|getUTCHours|stop_by|night_window|isNight|\bnight\b\s*[=:(]/, `${file} reads no hour or night window`);
  }
});

test('53-16: an epic-flow ticket without the machine key is refused before the run lock, with the way out; never your key instead', async () => {
  const { epicDocs } = await import('../helpers/epic.js');
  const { driveTicket } = await import('../../src/run/drive.js');
  const { runLockHolder } = await import('../../src/store/global.js');
  const f = epicRepo({ machine: false, docs: epicDocs() });
  writeTicketStatus(f.store, { ticket: 'BKT-51', state: 'in-progress' });
  await assert.rejects(() => driveTicket({ cwd: f.root, env: f.env, ticket: 'BKT-51', preflight: null }), (err) => err.code === 'needs-machine-key' && err.message === 'landing into epic/BKT-50 needs the machine key: mirai key new --machine, then publish it: mirai key publish (it proposes the key to main for review)');
  assert.equal(runLockHolder(f.env), null, 'no run lock taken');
  // A direct epic needs no machine key.
  const g = epicRepo({ machine: false, docs: epicDocs({ branches: 'direct' }) });
  const { machineKeyMissing } = await import('../../src/epic/flow.js');
  assert.equal(machineKeyMissing({ store: g.store, cwd: g.root, env: g.env, ticket: 'BKT-51', ready: () => false }), null);
});

test('54-28 (C9): the land reads mirai-verify: red on the host → mirai-verify (needs-you), its finding named; a host error is decided locally; the local check runs with the epic branch as target and its red stops the land', async () => {
  const g = landable();
  const seen = [];
  const at = (mr = {}, verify = () => ({ ok: true, findings: [] })) => landConditions({ store: g.store, trust: snapshot(g.io), config: trustedConfig(snapshot(g.io)), keys: g.keys(), ticket: 'BKT-51', head: g.head, epicTip: g.tip, mrState: { state: 'open', head: g.head, mergeable: true, why: null, ci: { state: 'passed', checks: [] }, ...mr }, machine: true, check: () => ({ outcome: 'pass', base: g.tip, matched: { review: { codeHash: HASH }, gate: { codeHash: HASH, headSha: g.head, baseSha: g.tip }, qa: { codeHash: HASH } } }), start: () => ({ base: g.tip }), branch: 'feature/BKT-51-x', epicBranch: 'epic/BKT-50', verify: (o) => { seen.push(o); return verify(o); } });
  const red = at({ verify: { state: 'red', rule: 'no-proof', reason: 'BKT-51 has no gate proof', result: null } });
  assert.equal(red.failed.condition, 'mirai-verify');
  assert.match(red.failed.why, /mirai-verify is red on [0-9a-f]{7}: no-proof: BKT-51 has no gate proof/);
  assert.equal(at({ verify: { state: 'pending' } }).failed.condition, 'ci-pending');
  seen.length = 0;
  assert.equal(at({ verify: { state: 'host-error', reason: 'cancelled' } }).ok, true, 'a host error: the local result decides');
  assert.deepEqual([seen[0].target, seen[0].head, seen[0].headBranch], [{ branch: 'epic/BKT-50', sha: g.tip }, g.head, 'feature/BKT-51-x']);
  const localRed = at({}, () => ({ ok: false, findings: [{ rule: 'parent-off-target', why: 'aimed at main' }] }));
  assert.equal(localRed.failed.condition, 'mirai-verify');
  assert.match(localRed.failed.why, /red here .*parent-off-target/);
  // Through the land: a red mirai-verify is yours (needs-you), no merge call.
  const f = landable();
  const r = await f.land({ conditions: () => ({ ok: false, failed: { condition: 'mirai-verify', why: 'mirai-verify is red: secret' } }) });
  assert.equal(r.outcome, 'needs-you');
  assert.equal(r.condition, 'mirai-verify');
});

// F295 (58i rehearsal, SAMPLE-605): the land is the last gate on a plan rejected (or changed) after
// the build: work built from a plan that isn't the approved one now never lands; approved, it does.
test('F295: the land refuses a branch built from a plan that isn\'t approved now, and lands it once approved', async () => {
  const f = landable({ approved: false });
  // Not approved (rejected while it was built): refused, no merge call.
  await assert.rejects(f.land(), (err) => err.code === 'plan-not-approved' && /MIRAI never lands it/.test(err.message));
  assert.deepEqual(f.calls.merge, []);
  // Approved, the same text: it lands.
  f.approve();
  assert.equal((await f.land()).outcome, 'landed');
});

// F295: your latest plan decision a rejection never lands, record or no record; a record that names
// no plan never lands, except your own hand-over (by_owner), the one legitimate record without one.
test('F295: a rejected plan never lands (with or without a build record); a record with no plan hash lands only as your own hand-over', async () => {
  const reject = (f) => appendEvent(f.store, { type: 'approval', by: 'human', item: 'BKT-51', kind: 'plan', path: 'tickets/BKT-51/plan.md', content_hash: approvalHash(f.text), decision: 'rejected', reason: 'not this way', answered_after_s: 30 }, { signer: loadSigner(f.env, f.store) });
  const record = (f) => JSON.parse(readFileSync(buildRecordPath(f.store, 'BKT-51'), 'utf8'));
  // Rejected, a matching record: refused.
  const a = landable({ approved: false });
  reject(a);
  await assert.rejects(a.land(), (err) => err.code === 'plan-rejected' && /latest decision on BKT-51's plan is a rejection: MIRAI never lands it/.test(err.message));
  // Rejected, no build record at all: refused the same way, before anything about a branch.
  rmSync(buildRecordPath(a.store, 'BKT-51'));
  await assert.rejects(a.land(), (err) => err.code === 'plan-rejected');
  assert.deepEqual(a.calls.merge, []);
  // No rejection, a record with no plan hash (not your hand-over): no usable record.
  const b = landable();
  const { plan_sha256: _gone, ...bare } = record(b);
  keepBuild(b.store, 'BKT-51', bare);
  await assert.rejects(b.land(), (err) => err.code === 'no-build-record' && /names no plan it was built from: MIRAI never lands it/.test(err.message));
  assert.deepEqual(b.calls.merge, []);
  // Your own hand-over of code MIRAI never built: no plan hash, and it lands.
  keepBuild(b.store, 'BKT-51', { ...bare, by_owner: true });
  assert.equal((await b.land()).outcome, 'landed');
});

test('F372: the host merged, and the connection went before its answer: the next land sees it, records it and merges nothing again', async () => {
  const f = landable();
  const { mergeMr } = f.host;
  let mergeSha;
  f.host.mergeMr = (...a) => {
    ({ mergeSha } = mergeMr(...a));
    f.host.state = { state: 'merged', head: f.head, base: 'epic/BKT-50', mergeSha, ci: { state: 'passed', checks: [] } };
    throw Object.assign(new Error('gh api failed: read tcp: connection reset'), { code: 'host-failed' });
  };
  await assert.rejects(f.land(), { code: 'host-failed' });
  const merges = () => readJournal(f.store, { keys: f.keys() }).events.filter((e) => e.type === 'mr_merged');
  assert.equal(merges().length, 0);
  const r = await f.land({ conditions: () => assert.fail('nothing left to judge') });
  assert.deepEqual([r.outcome, r.mergeSha], ['landed', mergeSha]);
  assert.equal(f.calls.merge.length, 1, 'one merge');
  assert.deepEqual(merges().map((e) => [e.ticket, e.target, e.head, e.merge_sha]), [['BKT-51', 'epic', f.head, mergeSha]]);
  assert.deepEqual(f.calls.deleted, [f.branch]);
  assert.equal(f.git('rev-parse', 'epic/BKT-50'), mergeSha);
});

test('F372: a merge that never arrived is made at the next land; one into another branch, or of another head, is never taken for it', async () => {
  for (const other of [null, 'base', 'head']) {
    const f = landable();
    const { mergeMr, state } = f.host;
    f.host.mergeMr = () => { throw Object.assign(new Error('no internet'), { code: 'host-transient' }); };
    await assert.rejects(f.land(), { code: 'host-transient' });
    f.host.mergeMr = mergeMr;
    if (other) {
      // A merge commit onto the right tip: of MIRAI's head into main, or of another head into the epic.
      const head = other === 'head' ? f.git('rev-parse', 'main') : f.head;
      const mergeSha = f.git('commit-tree', `${f.head}^{tree}`, '-p', f.tip, '-p', head, '-m', 'merged');
      f.host.state = { ...state, state: 'merged', head, base: other === 'base' ? 'main' : 'epic/BKT-50', mergeSha };
    }
    const r = await f.land();
    assert.deepEqual([r.outcome, r.condition], other ? ['refused', 'merged-elsewhere'] : ['landed', undefined]);
    assert.equal(f.calls.merge.length, other ? 0 : 1);
  }
});

// MIRAI asked for the merge and got no answer; `theirs(git in a clone of the host's repo)` is what
// happened on the host instead.
async function mergedByOther(theirs) {
  const f = landable();
  const { mergeMr } = f.host;
  f.host.mergeMr = () => { throw Object.assign(new Error('no internet'), { code: 'host-transient' }); };
  await assert.rejects(f.land(), { code: 'host-transient' });
  f.host.mergeMr = mergeMr;
  const work = join(tempDir('theirs'), 'w');
  execFileSync('/usr/bin/git', ['clone', '-q', '-b', 'epic/BKT-50', f.bare, work]);
  const git = (...a) => execFileSync('/usr/bin/git', ['-C', work, '-c', 'user.email=h@example.com', '-c', 'user.name=other', ...a]).toString().trim();
  theirs(git, `origin/${f.branch}`, work);
  git('push', '-q', 'origin', 'epic/BKT-50');
  f.host.state = { state: 'merged', head: f.head, base: 'epic/BKT-50', mergeSha: git('rev-parse', 'HEAD'), ci: { state: 'passed', checks: [] } };
  return f;
}
const THEIRS = {
  'a squash': [(git, b) => { git('merge', '-q', '--squash', b); git('commit', '-qm', 'squashed'); }, /squashed or rebased/],
  'a merge onto a moved epic': [(git, b, work) => {
    writeFileSync(join(work, 'other.txt'), 'other\n');
    git('add', '-A');
    git('commit', '-qm', 'other work');
    git('merge', '-q', '--no-ff', '-m', 'merged by hand', b);
  }, /another code or base than MIRAI tested/],
};
for (const [name, [theirs, words]] of Object.entries(THEIRS)) test(`F372: ${name} by somebody else is never recorded as MIRAI's land, and never rebased`, async () => {
  const f = await mergedByOther(theirs);
  const chain = { chainOf: () => ({ ok: true, foreign: [] }) };
  const r = await f.land(chain);
  assert.deepEqual([r.outcome, r.condition], ['refused', 'merged-elsewhere']);
  assert.match(r.why, words);
  assert.match(r.why, /put epic\/BKT-50 back to the commit before it.*mirai drop BKT-51/);
  // The run: that refusal stops the ticket, before any rebase.
  const t = await stepsOf(f, { landTicket: () => f.land(chain), rebaseTicket: () => assert.fail('a rebase of a merged ticket') });
  assert.equal(t.stopped.land?.condition, 'merged-elsewhere', JSON.stringify(t.stopped));
  assert.equal(readJournal(f.store, { keys: f.keys() }).events.filter((e) => e.type === 'mr_merged').length, 0);
  assert.deepEqual([f.calls.merge, f.calls.deleted], [[], []]);
});

// The run's own steps for BKT-51, up to the first one of the loop.
const stepsOf = (f, steps, fx = {}) => ticketSteps({ ...f.io, store: f.store, runId: 'r-20261224-200000-abcd', ticket: 'BKT-51', launchOptions: {}, steps, say: () => {}, now: () => new Date(), done: [], notes: [], fx: { asks: { stopAsked: () => true }, ...fx } });

test('F372: the land that looks up a lost answer has the run\'s deadline, and ends the ticket\'s conflict attempt', async () => {
  const f = await mergedByOther((git, b) => git('merge', '-q', '--no-ff', '-m', 'Merge pull request #7', b));
  writeFileSync(attemptPath(f.store, 'BKT-51'), '{"round":1}\n');
  let given;
  await stepsOf(f, { landTicket: (o) => { given = o; return f.land(); } }, { deadline: 12345 });
  assert.equal(given.deadline, 12345);
  assert.equal(readJournal(f.store, { keys: f.keys() }).events.filter((e) => e.type === 'mr_merged').length, 1);
  assert.equal(readAttempt(f.store, 'BKT-51'), null);
});

test('F372: commits pushed to the ticket\'s branch after its merge are kept on the host', async () => {
  const f = await mergedByOther((git, b) => {
    git('merge', '-q', '--no-ff', '-m', 'Merge pull request #7', b);
    git('push', '-q', 'origin', `HEAD:${b.replace('origin/', '')}`);
  });
  assert.equal((await f.land()).outcome, 'landed');
  assert.deepEqual(f.calls.deleted, []);
});

test('F372: MIRAI\'s own merge, with no merge commit named at first: asked again, then recorded; never refused as somebody else\'s', async () => {
  const f = await mergedByOther((git, b) => git('merge', '-q', '--no-ff', '-m', 'Merge pull request #7', b));
  const { state } = f.host;
  f.host.state = { ...state, mergeSha: undefined };
  await assert.rejects(f.land(), { code: 'host-transient' });
  f.host.state = state;
  assert.deepEqual([(await f.land()).outcome, f.calls.merge.length], ['landed', 0]);
});

test('F372: MIRAI\'s own merge that finishes while the land looks: asked again, then recorded', async () => {
  const f = await mergedByOther((git, b) => git('merge', '-q', '--no-ff', '-m', 'Merge pull request #7', b));
  const { state } = f.host;
  // The host's epic branch moves only when the pull request is read, after the land's fetch. The clone
  // never had the merge commit.
  bareGit(f.bare, 'update-ref', 'refs/heads/epic/BKT-50', f.tip);
  f.host.state = () => {
    bareGit(f.bare, 'update-ref', 'refs/heads/epic/BKT-50', state.mergeSha);
    return state;
  };
  await assert.rejects(f.land(), { code: 'host-transient' });
  assert.deepEqual([(await f.land()).outcome, f.calls.merge.length], ['landed', 0]);
});
