import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { isHanded } from '../../src/agent/qa-records.js';
import { keepBuild } from '../../src/agent/build.js';
import { startMove, undoHalfMove } from '../../src/store/moving.js';
import { readJournal } from '../../src/store/journal.js';
import { readTicketStatus, writeTicketStatus } from '../../src/store/tickets.js';
import { needsNow, needsPath } from '../../src/run/needs.js';
import { bkt60 } from '../helpers/bkt60.js';

// Unit 58j (S3): what the random sequences found where a crash falls between two writes that belong
// together.

const T = 'BKT-61';

test('58j-S3: a status write cut before its journal line never happened; cut after it, it counts', async () => {
  const f = await bkt60({ keys: [T] });
  const dir = join(f.store.dir, 'tickets', T);
  const before = readTicketStatus(f.store, T, { events: readJournal(f.store).events }).status;
  // Before the line: the new status waits beside the old one.
  writeFileSync(join(dir, 'status.next.json'), readFileSync(join(dir, 'status.json'), 'utf8').replace(`"seq": ${before.seq}`, `"seq": ${before.seq + 50}`).replace('ready-for-dev', 'dropped'), { mode: 0o600 });
  assert.deepEqual(readTicketStatus(f.store, T, { events: readJournal(f.store).events }).status, before);
  assert.equal(existsSync(join(dir, 'status.next.json')), false);
  // After it: the line is in, the file wasn't renamed yet.
  const old = readFileSync(join(dir, 'status.json'), 'utf8');
  writeTicketStatus(f.store, { ticket: T, state: 'in-progress' }, { expectSeq: before.seq });
  renameSync(join(dir, 'status.json'), join(dir, 'status.next.json'));
  writeFileSync(join(dir, 'status.json'), old, { mode: 0o600 });
  assert.equal(readTicketStatus(f.store, T, { events: readJournal(f.store).events }).status.state, 'in-progress');
});

test('58j-S3: a commit MIRAI made and never recorded is taken back and kept aside; a recorded one, a dirty tree and a commit of yours on top stay', async () => {
  const f = await bkt60({ keys: [T] });
  const head = () => f.git('rev-parse', 'HEAD').toString().trim();
  const commit = (name) => {
    writeFileSync(join(f.root, name), `${name}\n`);
    f.git('add', '-A');
    f.git('commit', '-qm', name);
    return head();
  };
  f.git('switch', '-qc', 'feature/x');
  const from = head();
  const move = () => startMove(f.store, T, { branch: 'feature/x', from, kind: 'step' });
  move();
  const made = commit('half.txt');
  writeFileSync(join(f.root, 'dirty.txt'), 'x');
  assert.equal(undoHalfMove(f.store, T), null, 'changes in the tree: yours to look at');
  f.git('clean', '-qfd');
  const ref = undoHalfMove(f.store, T);
  assert.equal(ref, `refs/mirai/undone/${T}/${made.slice(0, 12)}`);
  assert.equal(head(), from);
  assert.equal(f.git('rev-parse', ref).toString().trim(), made, 'nothing is lost');
  assert.equal(undoHalfMove(f.store, T), null, 'once');
  // Recorded: the crash came after the build record.
  move();
  const kept = commit('kept.txt');
  keepBuild(f.store, T, { branch: 'feature/x', head: kept, commit: kept, outcome: 'handed-over' });
  assert.equal(undoHalfMove(f.store, T), null);
  assert.equal(head(), kept);
  // A commit of yours on top of an unrecorded one.
  startMove(f.store, T, { branch: 'feature/x', from: kept, kind: 'step' });
  commit('three.txt');
  const yours = commit('yours.txt');
  assert.equal(undoHalfMove(f.store, T), null);
  assert.equal(head(), yours);
});

test('58j-S3: findings on a commit MIRAI rebased cleanly still stand on the new one, and end with the next hand-over', () => {
  const last = { outcome: 'handed-over', commit: 'new', rebased: { to: 'new' }, moved_from: ['old', 'older'] };
  for (const c of ['new', 'old', 'older']) assert.equal(isHanded(last, c), true, c);
  assert.equal(isHanded(last, 'other'), false);
  assert.equal(isHanded({ ...last, commit: 'fixed' }, 'old'), false, 'a fix round handed over since');
  assert.equal(isHanded({ ...last, outcome: 'checks-failed' }, 'new'), false);
});

// 58j-S1 (seed 16): two tickets that named each other; you let one go first, and it landed.
test('58j-S3: a ticket parked in a cycle wakes once the other one has landed', async () => {
  const f = await bkt60({ keys: [T] });
  const cur = readTicketStatus(f.store, T).status;
  writeTicketStatus(f.store, { ticket: T, state: 'in-progress' }, { expectSeq: cur.seq });
  writeTicketStatus(f.store, { ticket: T, state: 'blocked', park_reason: 'after-missing' }, { expectSeq: readTicketStatus(f.store, T).status.seq });
  writeFileSync(needsPath(f.store, T), JSON.stringify({ schema_version: 1, ticket: T, needs: 'BKT-62', at: '2026-12-24T08:00:00.000Z', woken: [], cycle: [T, 'BKT-62'] }), { mode: 0o600 });
  const action = (state) => needsNow({ store: f.store, world: { states: new Map([[T, 'blocked'], ['BKT-62', state]]) } }).map((x) => x.action);
  assert.deepEqual(action('in-progress'), ['held']);
  assert.deepEqual(action('integrated'), ['wake']);
});
