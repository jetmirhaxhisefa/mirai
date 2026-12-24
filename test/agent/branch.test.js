import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { prepareBranch } from '../../src/agent/branch.js';
import { epicBranchName } from '../../src/epic/flow.js';
import { loadRecordSigner } from '../../src/sign/signer.js';
import { epicRecordPath, startOf, verifyBranchAt, verifyEpicAt } from '../../src/store/branch-record.js';
import { readRegistry, ticketBranches } from '../../src/store/branches.js';
import { readJournal } from '../../src/store/journal.js';
import { snapshot, trustedConfig } from '../../src/trust/snapshot.js';
import { epicRepo } from '../helpers/epic.js';

// Unit 53: the epic branch (53-6, 53-7) and a ticket branch on it (53-11).

test('53-6: the epic branch: its name, its signed record as first commit, registered as kind epic, pushed', () => {
  const f = epicRepo();
  const base = f.git('rev-parse', 'main');
  const e = f.make();
  assert.equal(e.created, true);
  assert.deepEqual(e.notes, [`made epic/BKT-50 from main (${base.slice(0, 7)}) and pushed it`]);
  const v = verifyEpicAt({ root: f.store.checkout, env: f.store.gitEnv, branch: 'epic/BKT-50', epic: 'BKT-50', keys: f.keys(), repoId: f.store.repoId });
  assert.equal(v.ok, true, v.reason);
  assert.equal(v.record.base_sha, base);
  assert.equal(v.record.flow, 'epic');
  assert.equal(v.creationSha, e.tip);
  assert.equal(f.git('show', '--format=', '--name-only', e.tip), epicRecordPath('BKT-50'));
  assert.equal(f.git('rev-parse', 'HEAD'), base, 'your checkout and branch are untouched');
  assert.equal(f.git('status', '--porcelain'), '');
  const entry = readRegistry(f.store).find((x) => x.branch === 'epic/BKT-50');
  assert.equal(entry.kind, 'epic');
  assert.equal(entry.flow, 'epic');
  assert.equal(entry.ticket, 'BKT-50');
  assert.deepEqual(ticketBranches(f.store, 'BKT-50'), [], 'an epic branch is never a ticket\'s');
  assert.equal(f.hostTip('epic/BKT-50'), e.tip, 'pushed');
  assert.ok(readJournal(f.store).events.some((x) => x.type === 'epic_branch_made' && x.epic === 'BKT-50' && x.flow === 'epic'));
  // Again: the same branch, nothing new.
  const again = f.make();
  assert.equal(again.created, false);
  assert.equal(again.tip, e.tip);
});

test('53-6: a pattern without {epic} is refused; a foreign commit on the epic branch → epic-branch-not-mirai', () => {
  assert.throws(() => epicBranchName({ git: { integration_branch: 'main', epic_branch_pattern: 'epics/all' } }, 'BKT-50'), (err) => err.code === 'bad-branch');
  const f = epicRepo();
  f.make();
  f.git('checkout', '-q', 'epic/BKT-50');
  writeFileSync(join(f.root, 'by-hand.txt'), 'x\n');
  f.git('add', '-A');
  f.git('commit', '-qm', 'by hand');
  f.git('checkout', '-q', 'main');
  assert.throws(() => f.make(), (err) => err.code === 'epic-branch-not-mirai' && /can't account for/.test(err.message));
  // A branch of that name with no record at all.
  const g = epicRepo();
  g.git('branch', 'epic/BKT-50');
  assert.throws(() => g.make(), (err) => err.code === 'epic-branch-not-mirai' && /no epic record/.test(err.message));
});

// F290 (58i rehearsal): the hint and the check agree. The hint said "take it out (revert it)", but a
// revert adds one more commit MIRAI can't account for: the same refusal. The hint now says what works.
test('F290: a foreign commit on the epic branch: a revert is refused too, and the hint names the integration-branch route, never a revert', () => {
  const f = epicRepo();
  f.make();
  f.git('checkout', '-q', 'epic/BKT-50');
  writeFileSync(join(f.root, 'by-hand.txt'), 'x\n');
  f.git('add', '-A');
  f.git('commit', '-qm', 'by hand');
  f.git('revert', '--no-edit', 'HEAD');
  f.git('checkout', '-q', 'main');
  let err = null;
  try {
    f.make();
  } catch (e) {
    err = e;
  }
  assert.equal(err?.code, 'epic-branch-not-mirai', 'the revert doesn\'t take the commit out');
  assert.doesNotMatch(err.hint, /take it out \(revert it\)/);
  assert.match(err.hint, /a revert won't help/);
  assert.match(err.hint, /commit it to main, then mirai baseline, mirai epic sync BKT-50, mirai run BKT-50/);
  assert.match(err.hint, /reset epic\/BKT-50 on the host/);
});

test('53-6: unattended, making the epic branch needs the machine key', () => {
  const f = epicRepo({ machine: false });
  assert.throws(() => f.make(), (err) => ['needs-terminal', 'no-machine-key', 'no-key'].includes(err.code));
  assert.equal(f.hostTip('epic/BKT-50'), null, 'nothing pushed');
});

test('53-7: an epic whose first ticket was merged before 53 gets its branch from the integration commit that holds it', () => {
  const f = epicRepo();
  writeFileSync(join(f.root, 'bkt-49.txt'), 'merged before 53\n');
  f.git('add', '-A');
  f.git('commit', '-qm', 'BKT-49: merged into main before 53');
  f.git('push', '-q', f.bare, 'main');
  const e = f.make();
  const v = verifyEpicAt({ root: f.store.checkout, env: f.store.gitEnv, branch: 'epic/BKT-50', epic: 'BKT-50', keys: f.keys(), repoId: f.store.repoId });
  assert.equal(v.record.base_sha, f.git('rev-parse', 'main'));
  assert.equal(f.git('show', `${e.tip}:bkt-49.txt`), 'merged before 53');
});

test('53-11: a ticket on the epic: its branch starts at the epic tip; its record names the parent, base_sha the integration commit', () => {
  const f = epicRepo();
  f.make();
  const l = f.land('BKT-51', 'a.txt');
  const trust = snapshot(f.io);
  const config = trustedConfig(trust);
  const p = prepareBranch({ store: f.store, env: f.env, trust, config, keys: f.keys(), signer: () => loadRecordSigner(f.env, f.store), ticket: 'BKT-52', ticketText: '# Second ticket\n', unattended: true, epic: { branch: 'epic/BKT-50', tip: l.merge } });
  assert.equal(p.created, true);
  assert.equal(p.base, trust.baseSha);
  assert.equal(p.codeBase, l.merge);
  assert.equal(f.git('rev-parse', `${p.creationSha}^`), l.merge);
  const v = verifyBranchAt({ root: f.store.checkout, env: f.store.gitEnv, branch: p.branch, keys: f.keys(), repoId: f.store.repoId });
  assert.equal(v.ok, true, v.reason);
  assert.equal(v.record.schema, 'mirai-branch-record/2');
  assert.deepEqual(v.record.parent, { kind: 'epic', branch: 'epic/BKT-50', sha: l.merge });
  assert.equal(v.record.base_sha, trust.baseSha);
  assert.equal(startOf(v.record), l.merge);
  // Used again as it is.
  const again = prepareBranch({ store: f.store, env: f.env, trust, config, keys: f.keys(), signer: () => loadRecordSigner(f.env, f.store), ticket: 'BKT-52', ticketText: '# Second ticket\n', unattended: true, epic: { branch: 'epic/BKT-50', tip: l.merge } });
  assert.equal(again.created, false);
  assert.equal(again.codeBase, l.merge);
});

test('53-41 (2): a sibling\'s branch on the host, not landed → epic-busy with the words; given up here (dropped) → it holds nothing', async () => {
  const { busyElsewhere, epicFor } = await import('../../src/epic/branch.js');
  const { epicDocs } = await import('../helpers/epic.js');
  const { createKeyPair, writePublicKeyFile } = await import('../../src/sign/keys.js');
  const { loadSigner } = await import('../../src/sign/signer.js');
  const { signHumanMove, readTicketStatus } = await import('../../src/store/tickets.js');
  const f = epicRepo({ docs: epicDocs({ after: {} }) });
  const key = createKeyPair(f.env);
  writePublicKeyFile(f.root, key.keyId, key.publicPem);
  f.git('add', '-A');
  f.git('commit', '-qm', 'your key');
  f.git('push', '-q', f.bare, 'main');
  f.make();
  // Another machine started BKT-51: its branch is on the host, not in the epic branch.
  f.git('checkout', '-qb', 'feature/BKT-51-x', 'epic/BKT-50');
  writeFileSync(join(f.root, 'b.txt'), 'other machine\n');
  f.git('add', '-A');
  f.git('commit', '-qm', 'BKT-51: started elsewhere');
  f.git('push', '-q', f.bare, 'feature/BKT-51-x');
  f.git('checkout', '-q', 'main');
  f.git('branch', '-D', 'feature/BKT-51-x');
  const trust = snapshot(f.io);
  const config = trustedConfig(trust);
  const args = { store: f.store, trust, config, ticket: 'BKT-52', epic: 'BKT-50', epicBranch: 'epic/BKT-50', host: f.host };
  assert.deepEqual(busyElsewhere(args), { ticket: 'BKT-51', branch: 'feature/BKT-51-x' });
  assert.throws(() => epicFor({ store: f.store, env: f.env, trust, config, keys: f.keys(), signer: () => loadRecordSigner(f.env, f.store), ticket: 'BKT-52', unattended: true, hostOf: () => f.host }), (e) => e.code === 'epic-busy' && e.message === 'BKT-51 is in progress on another machine (feature/BKT-51-x is on the host, not landed in epic/BKT-50): BKT-52 waits' && /git push origin --delete feature\/BKT-51-x/.test(e.hint));
  // Dropped here: its branch left on the host holds nothing.
  const signer = loadSigner(f.env, f.store);
  const cur = readTicketStatus(f.store, 'BKT-51')?.status ?? null;
  signHumanMove(f.store, signer, { ticket: 'BKT-51', state: 'dropped' }, { expectSeq: cur?.seq ?? null });
  assert.equal(busyElsewhere(args), null);
});

test('53-41 (rehearsal R2a fix): the early-pushed start of a ticket branch is MIRAI\'s own (isStartCommit): ship leases over it after a restart or a rebase; a code commit or another branch\'s start isn\'t', async () => {
  const { isStartCommit } = await import('../../src/store/branch-record.js');
  const { commitStep } = await import('../../src/agent/commit.js');
  const f = epicRepo();
  f.make();
  const trust = snapshot(f.io);
  const config = trustedConfig(trust);
  const tip = f.git('rev-parse', 'epic/BKT-50').trim();
  const p = prepareBranch({ store: f.store, env: f.env, trust, config, keys: f.keys(), signer: () => loadRecordSigner(f.env, f.store), ticket: 'BKT-51', ticketText: '# BKT-51\n', unattended: true, epic: { branch: 'epic/BKT-50', tip } });
  const o = { root: f.root, env: f.store.gitEnv, keys: f.keys(), repoId: f.store.repoId };
  assert.equal(isStartCommit({ ...o, sha: p.head, branch: p.branch }), true);
  assert.equal(isStartCommit({ ...o, sha: p.head, branch: 'feature/BKT-99-other' }), false, 'another branch');
  writeFileSync(join(f.root, 'x.txt'), 'x\n');
  const code = commitStep({ store: f.store, env: f.env, config, ticket: 'BKT-51', what: 'x' });
  assert.equal(isStartCommit({ ...o, sha: code, branch: p.branch }), false, 'a code commit');
});
