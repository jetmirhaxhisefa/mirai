import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { epicMergeChecks, epicPacketText, mergeEpic } from '../../src/epic/merge.js';
import { deriveTicketState } from '../../src/status/derive.js';
import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { loadSigner } from '../../src/sign/signer.js';
import { appendEvent, readJournal, ticketFacts } from '../../src/store/journal.js';
import { readTicketStatus } from '../../src/store/tickets.js';
import { epicDone } from '../helpers/epic.js';
import { tempDir } from '../tests/run-fixture.js';

// Unit 53 (53-30): mirai review-mr / merge <EPIC>. The fixture (epicDone) is in test/helpers/epic.js
// since unit 56 (56-12's review-mr tests use it too).

test('53-30: the packet; a ticket not landed refuses (Q-1 A); the unreviewed count typed (Q-2 A); the merge signed, pinned to the epic tip; every ticket done', async () => {
  const g = epicDone({ land: ['BKT-51', 'BKT-52'] });
  const cg = g.checks();
  assert.deepEqual(cg.problems.map((p) => p.code), ['epic-not-finished']);
  assert.match(cg.problems[0].why, /BKT-53 is draft/);
  assert.throws(() => mergeEpic({ checks: cg, signer: g.signer(), typedCount: 2 }), (err) => err.code === 'epic-not-finished');
  assert.equal(g.calls.merge.length, 0);

  const f = epicDone();
  const c = f.checks();
  assert.deepEqual(c.problems, []);
  assert.deepEqual(c.unreviewed, ['BKT-51', 'BKT-52', 'BKT-53']);
  const text = epicPacketText(c);
  assert.match(text, /epic chain: every commit accounted for/);
  assert.match(text, /BKT-51 {2}integrated {2}landed [0-9a-f]{7} by MIRAI \(machine key /);
  assert.match(text, /not reviewed by you: BKT-51, BKT-52, BKT-53/);
  assert.throws(() => mergeEpic({ checks: c, signer: f.signer(), typedCount: '2' }), (err) => err.code === 'unreviewed-count');
  assert.equal(f.calls.merge.length, 0);
  const r = mergeEpic({ checks: c, signer: f.signer(), typedCount: '3' });
  assert.deepEqual(f.calls.merge, [{ number: 40, head: f.tip, base: 'main' }]);
  assert.deepEqual(f.calls.deleted, ['epic/BKT-50']);
  const events = readJournal(f.store, { keys: f.keys() }).events;
  const approval = events.find((e) => e.type === 'approval' && e.kind === 'epic-merge');
  assert.deepEqual([approval.by, approval.item, Boolean(approval.signature)], ['human', 'BKT-50', true]);
  for (const k of ['BKT-51', 'BKT-52', 'BKT-53']) assert.equal(deriveTicketState(readTicketStatus(f.store, k)?.status ?? null, ticketFacts(events, k)).state, 'done', k);
  assert.ok(events.some((e) => e.type === 'epic_merged' && e.epic === 'BKT-50'));
  assert.equal(f.git('rev-parse', 'HEAD'), r.mergeSha, 'your checkout on main, fast-forwarded');
  // Rehearsal R5: mirai status shows the epic done.
  const { tty } = await import('../proofs/fixture.js');
  const st = await tty(['status'], f.io);
  assert.match(st.out, /BKT-50 +done +derived +its epic merge request merged into the integration branch/, st.out);
});

test('53-30: a foreign commit on the epic branch, a sync pending, CI pending → refused before your key', () => {
  const f = epicDone();
  f.git('checkout', '-q', 'epic/BKT-50');
  writeFileSync(join(f.root, 'by-hand.txt'), 'x\n');
  f.git('add', '-A');
  f.git('commit', '-qm', 'by hand');
  f.git('push', '-q', f.bare, 'epic/BKT-50');
  f.git('checkout', '-q', 'main');
  assert.ok(f.checks().problems.some((p) => p.code === 'epic-chain'));
  const g = epicDone();
  writeFileSync(join(g.root, 'later.txt'), 'x\n');
  g.git('add', '-A');
  g.git('commit', '-qm', 'main moved');
  g.git('push', '-q', g.bare, 'main');
  assert.ok(g.checks().problems.some((p) => p.code === 'sync-pending'));
  g.host.mrState = () => ({ state: 'open', head: g.hostTip('epic/BKT-50'), mergeable: true, why: null, ci: { state: 'pending', checks: [] } });
  assert.ok(g.checks().problems.some((p) => p.code === 'ci-pending'));
});

test('53-30 guard: the only caller of the epic merge is your typed decision (src/cli/commands/merge.js)', () => {
  const callers = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith('.js') && /\bmergeEpic\(/.test(readFileSync(p, 'utf8'))) callers.push(p.slice(p.indexOf('src/')));
    }
  };
  walk(new URL('../../src', import.meta.url).pathname);
  assert.deepEqual(callers.sort(), ['src/cli/commands/merge.js', 'src/epic/merge.js']);
  const text = readFileSync(new URL('../../src/cli/commands/merge.js', import.meta.url), 'utf8');
  const at = text.indexOf('mergeEpic({');
  assert.ok(text.lastIndexOf('decisionSigner(io, c.store', at) > 0, 'your typed key comes first');
});

test('53-23: a sync after the last land → refused as unchecked until the checks on that tip pass (a machine-signed epic_checked line), or CI passes', async () => {
  const { syncEpic } = await import('../../src/epic/sync.js');
  const { snapshot, trustedConfig } = await import('../../src/trust/snapshot.js');
  const { loadRecordSigner } = await import('../../src/sign/signer.js');
  const f = epicDone();
  writeFileSync(join(f.root, 'later.txt'), 'x\n');
  f.git('add', '-A');
  f.git('commit', '-qm', 'main moved');
  f.git('push', '-q', f.bare, 'main');
  const trust = snapshot({ cwd: f.root, env: f.env });
  assert.equal(syncEpic({ store: f.store, env: f.env, trust, config: trustedConfig(trust), epic: 'BKT-50', branch: 'epic/BKT-50', host: f.host }).outcome, 'synced');
  f.host.mrState = () => ({ state: 'open', head: f.hostTip('epic/BKT-50'), mergeable: true, why: null, ci: { state: 'none', checks: [] } });
  assert.ok(f.checks().problems.some((p) => p.code === 'tip-unchecked'));
  appendEvent(f.store, { type: 'epic_checked', by: 'machine', epic: 'BKT-50', tip: f.hostTip('epic/BKT-50'), verdict: 'pass' }, { signer: loadRecordSigner(f.env, f.store) });
  assert.deepEqual(f.checks().problems, []);
});

test('54-63: a synced tip with only a green mirai-verify → tip-unchecked (the checks run); a green test job on the tip too → no tip run; a host error is not a pass', async () => {
  const { syncEpic } = await import('../../src/epic/sync.js');
  const { snapshot, trustedConfig } = await import('../../src/trust/snapshot.js');
  const f = epicDone();
  writeFileSync(join(f.root, 'later.txt'), 'x\n');
  f.git('add', '-A');
  f.git('commit', '-qm', 'main moved');
  f.git('push', '-q', f.bare, 'main');
  const trust = snapshot({ cwd: f.root, env: f.env });
  assert.equal(syncEpic({ store: f.store, env: f.env, trust, config: trustedConfig(trust), epic: 'BKT-50', branch: 'epic/BKT-50', host: f.host }).outcome, 'synced');
  const ci = (checks) => () => ({ state: 'open', head: f.hostTip('epic/BKT-50'), mergeable: true, why: null, ci: { state: checks.every((c) => c.state === 'passed') ? 'passed' : 'none', checks } });
  f.host.mrState = ci([{ name: 'mirai-verify', state: 'passed' }]);
  assert.deepEqual(f.checks().problems.map((p) => p.code), ['tip-unchecked'], 'mirai-verify runs no tests');
  f.host.mrState = ci([{ name: 'mirai-verify', state: 'passed' }, { name: 'mirai-tests', state: 'passed' }]);
  assert.deepEqual(f.checks().problems, [], 'the test job ran on the tip');
  f.host.mrState = ci([{ name: 'mirai-verify', state: 'passed' }, { name: 'mirai-tests', state: 'host-error' }]);
  assert.ok(f.checks().problems.some((p) => p.code === 'tip-unchecked'), 'a host error is not a pass');
});

// Unit 55 (55-28): review-mr <EPIC> ends with the merge block when nothing refuses the merge.
test('55-28: review-mr on an epic prints the merge block: the epic MR, the tickets you haven\'t reviewed, mirai merge <EPIC>', async () => {
  const { default: reviewMrCmd } = await import('../../src/cli/commands/review-mr.js');
  const { blockPartIndexes } = await import('../../src/run/gate-block.js');
  const f = epicDone();
  let out = '';
  const code = await reviewMrCmd.run({ positionals: ['BKT-50'], values: {} }, { cwd: f.root, env: f.env, stdin: { isTTY: false }, stdout: { isTTY: false, write: (x) => (out += x) }, hostOf: () => f.host, ciGate: () => ({ decision: { ok: true, notes: [] } }) });
  assert.equal(code, 0, out);
  assert.match(out, /^What this is: BKT-50's epic MR \(|^What this is: BKT-50's epic (MR|PR) waits for your merge into main\./m);
  assert.match(out, /^- Tickets you haven't reviewed: BKT-51, BKT-52, BKT-53 \(the merge asks you to type their number\)\.$/m);
  assert.match(out, /^ {2}2\. {2}mirai merge BKT-50$/m);
  const lines = out.split('\n');
  const at = blockPartIndexes(lines.slice(lines.findIndex((l) => l.startsWith('What this is:'))));
  assert.ok(at.every((i, n) => i >= 0 && (n === 0 || i > at[n - 1])), JSON.stringify(at));
});

// Unit 56 (56-48, K16): the epic merge block names the automatic plan approvals (with the
// developer's label) and the files Rex didn't read, as the ticket path does (55-21, 55-28).
test('56-48: an epic with one automatic approval and one unread file → both lines in the merge block', async () => {
  const { mergeGateBlock } = await import('../../src/run/gate-block.js');
  const { loadRecordSigner } = await import('../../src/sign/signer.js');
  const { mkdirSync } = await import('node:fs');
  const f = epicDone();
  const you = f.signer().keyId;
  // Your key's claim on main (unit 54's label); not pushed, so the epic needs no sync.
  writeFileSync(join(f.root, '.mirai', 'keys', `${you}.claim.json`), `${JSON.stringify({ key_id: you, label: 'Jet laptop' })}\n`);
  f.git('add', '-A');
  f.git('commit', '-qm', 'your claim');
  appendEvent(f.store, { type: 'plan_auto_approved', by: 'machine', item: 'BKT-51', ticket: 'BKT-51', approval_hash: `sha256:${'b'.repeat(64)}`, on_behalf_of: you, opt_in: { seq: 1, sha256: `sha256:${'c'.repeat(64)}` }, rules: 3 }, { signer: loadRecordSigner(f.env, f.store) });
  const dir = join(f.store.dir, 'tickets', 'BKT-52');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(join(dir, 'review-r1.json'), `${JSON.stringify({ n: 1, outcome: 'pass', unread: ['src/Big.php'] })}\n`, { mode: 0o600 });
  const c = f.checks();
  assert.deepEqual(c.problems, []);
  assert.deepEqual(c.autoApprovals, [{ ticket: 'BKT-51', label: 'Jet laptop' }]);
  assert.deepEqual(c.unread, ['BKT-52: src/Big.php']);
  const block = mergeGateBlock({ kind: 'epic', key: 'BKT-50', integration: 'main', unreviewed: c.unreviewed, unread: c.unread, autoApprovals: c.autoApprovals }).join('\n');
  assert.match(block, /^- Rex didn't read: BKT-52: src\/Big\.php\. Read those files yourself before you merge\.$/m);
  assert.match(block, /^- BKT-51's plan was approved automatically for Jet laptop: no person read that plan\./m);
  // And review-mr <EPIC> prints them (it passes the checks' lists to the block).
  const { default: reviewMrCmd } = await import('../../src/cli/commands/review-mr.js');
  let out = '';
  await reviewMrCmd.run({ positionals: ['BKT-50'], values: {} }, { cwd: f.root, env: f.env, stdin: { isTTY: false }, stdout: { isTTY: false, write: (x) => (out += x) }, hostOf: () => f.host, ciGate: () => ({ decision: { ok: true, notes: [] } }) });
  assert.match(out, /BKT-51's plan was approved automatically for Jet laptop/);
  assert.match(out, /didn't read: BKT-52: src\/Big\.php/);
});
