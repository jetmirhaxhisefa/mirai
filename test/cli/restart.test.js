import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { prepareBranch } from '../../src/agent/branch.js';
import { keepBuild } from '../../src/agent/build.js';
import { commitStep } from '../../src/agent/commit.js';
import { restartTicket } from '../../src/run/restart.js';
import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { loadRecordSigner, loadSigner } from '../../src/sign/signer.js';
import { deriveTicketState } from '../../src/status/derive.js';
import { verifyBranchAt } from '../../src/store/branch-record.js';
import { appendEvent, readJournal, ticketFacts } from '../../src/store/journal.js';
import { readTicketStatus, writeTicketStatus } from '../../src/store/tickets.js';
import { snapshot, trustedConfig } from '../../src/trust/snapshot.js';
import { epicDocs, epicRepo } from '../helpers/epic.js';

// Unit 53 (53-33): mirai restart <T> [--replan].
function started({ state = 'in-progress' } = {}) {
  const f = epicRepo({ docs: epicDocs({ after: {} }) });
  const key = createKeyPair(f.env);
  writePublicKeyFile(f.root, key.keyId, key.publicPem);
  f.git('add', '-A');
  f.git('commit', '-qm', 'your key');
  f.git('push', '-q', f.bare, 'main');
  f.make();
  const trust = snapshot(f.io);
  const config = trustedConfig(trust);
  const tip0 = f.hostTip('epic/BKT-50');
  writeTicketStatus(f.store, { ticket: 'BKT-52', state: 'in-progress' });
  const p = prepareBranch({ store: f.store, env: f.env, trust, config, keys: f.keys(), signer: () => loadRecordSigner(f.env, f.store), ticket: 'BKT-52', ticketText: '# Second\n', unattended: true, epic: { branch: 'epic/BKT-50', tip: tip0 } });
  writeFileSync(join(f.root, 'b.txt'), 'a wrong start\n');
  const code = commitStep({ store: f.store, env: f.env, config, ticket: 'BKT-52', what: 'a wrong start' });
  keepBuild(f.store, 'BKT-52', { branch: p.branch, head: code, commit: code, base: trust.baseSha, code_base: tip0, creation_sha: p.creationSha, launch: 'L-1', outcome: 'handed-over', plan_sha256: 'x' });
  if (state === 'blocked') writeTicketStatus(f.store, { ticket: 'BKT-52', state: 'blocked', park_reason: 'cap', note: 'stuck' }, { move: { park_reason: 'cap' } });
  if (state === 'built') {
    writeTicketStatus(f.store, { ticket: 'BKT-52', state: 'in-review' });
    appendEvent(f.store, { type: 'pushed', by: 'script', ticket: 'BKT-52', branch: p.branch, sha: code, proofs: 'pass' });
    appendEvent(f.store, { type: 'mr_opened', by: 'script', ticket: 'BKT-52', head: code, target: 'epic/BKT-50', number: 9, url: 'https://github.com/o/r/pull/9' });
  }
  // BKT-51 lands meanwhile: the epic tip moves on.
  f.land('BKT-51', 'a.txt');
  f.git('push', '-q', f.bare, 'epic/BKT-50');
  const calls = [];
  const host = { pushUrl: f.bare, helper: null, ca: null, comment: (n, b) => calls.push(['comment', n, b]), closeMr: (n) => calls.push(['close', n]) };
  const state0 = () => {
    const events = readJournal(f.store).events;
    return deriveTicketState(readTicketStatus(f.store, 'BKT-52', { events })?.status ?? null, ticketFacts(events, 'BKT-52')).state;
  };
  const restart = (o = {}) => restartTicket({ cwd: f.root, env: f.env, ticket: 'BKT-52', signer: loadSigner(f.env, f.store), hostOf: () => host, ...o });
  return { ...f, p, code, calls, state: state0, restart };
}

for (const from of ['in-progress', 'blocked', 'built']) {
  test(`53-33: restart from ${from}: the old branch kept as -attempt-1, a new branch from the latest epic tip, your signed line, rounds granted`, () => {
    const f = started({ state: from });
    assert.equal(f.state(), from);
    const r = f.restart();
    assert.equal(r.kept, `${f.p.branch}-attempt-1`);
    assert.equal(f.git('rev-parse', r.kept), f.code, 'the old work kept');
    assert.equal(r.made.codeBase, f.hostTip('epic/BKT-50'), 'from the latest epic tip');
    const v = verifyBranchAt({ root: f.root, env: f.store.gitEnv, branch: f.p.branch, keys: f.keys(), repoId: f.store.repoId });
    assert.equal(v.ok, true);
    assert.equal(v.record.parent.sha, f.hostTip('epic/BKT-50'));
    assert.equal(f.state(), 'in-progress');
    const events = readJournal(f.store, { keys: f.keys() }).events;
    const line = events.find((e) => e.type === 'ticket_restarted');
    assert.deepEqual([line.by, line.replan, Boolean(line.signature)], ['human', false, true]);
    if (from === 'built') assert.deepEqual(f.calls.map((c) => c[0]), ['comment', 'close']);
    else assert.deepEqual(f.calls, []);
    assert.equal(f.git('ls-remote', f.bare, `refs/heads/${r.kept}`), '', 'never pushed');
  });
}

// 58j-S1 (seeds 8886, 9731): a shipped ticket that is worked on again (a rebase with conflicts) and restarted.
// MIRAI closed its change request, and that close read as a decision of yours still missing: the ticket was
// `built`, the restart refused itself, and a restart that died there left it holding its epic.
test('58j-S3: a restart of a ticket in progress with an open MR closes it and goes on; the close alone never makes it built', () => {
  const f = started({ state: 'built' });
  writeTicketStatus(f.store, { ticket: 'BKT-52', state: 'in-progress' }, { expectSeq: readTicketStatus(f.store, 'BKT-52').status.seq, move: { choice: 'base-moved' } });
  f.restart();
  assert.deepEqual(f.calls.map((c) => c[0]), ['comment', 'close']);
  assert.equal(f.state(), 'in-progress');
  const g = started({ state: 'built' });
  writeTicketStatus(g.store, { ticket: 'BKT-52', state: 'in-progress' }, { expectSeq: readTicketStatus(g.store, 'BKT-52').status.seq, move: { choice: 'base-moved' } });
  appendEvent(g.store, { type: 'mr_closed', by: 'script', ticket: 'BKT-52', restart: true });
  assert.equal(g.state(), 'in-progress', 'died right after the close');
  appendEvent(g.store, { type: 'mr_closed', by: 'script', ticket: 'BKT-52' });
  assert.equal(g.state(), 'built', 'a close of yours waits for your decision, as before');
});

test('53-33: --replan sends it back to ready-for-dev; no new branch yet', () => {
  const f = started();
  const r = f.restart({ replan: true });
  assert.equal(r.made, null);
  assert.equal(f.state(), 'ready-for-dev');
});

test('53-33: refused for an integrated ticket (send back instead) and a done one', () => {
  const f = started();
  const l = f.land('BKT-53', 'c.txt');
  appendEvent(f.store, { type: 'mr_merged', by: 'script', ticket: 'BKT-53', target: 'epic', epic: 'BKT-50', head: l.head, merge_sha: l.merge });
  assert.throws(() => restartTicket({ cwd: f.root, env: f.env, ticket: 'BKT-53', signer: loadSigner(f.env, f.store) }), (err) => err.code === 'landed');
  appendEvent(f.store, { type: 'mr_merged', by: 'script', ticket: 'BKT-53', target: 'integration', epic: 'BKT-50', head: l.head, merge_sha: l.merge });
  appendEvent(f.store, { type: 'epic_merged', by: 'script', epic: 'BKT-50' });
  assert.throws(() => restartTicket({ cwd: f.root, env: f.env, ticket: 'BKT-53', signer: loadSigner(f.env, f.store) }), (err) => err.code === 'done');
});
