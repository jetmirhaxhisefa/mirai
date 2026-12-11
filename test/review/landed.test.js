import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { keepBuild } from '../../src/agent/build.js';
import { landedReviewed } from '../../src/inbox/collect.js';
import { landedInfo } from '../../src/epic/mr.js';
import { sendBackCheck, sendBackMove } from '../../src/sendback/send-back.js';
import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { loadSigner } from '../../src/sign/signer.js';
import { deriveTicketState } from '../../src/status/derive.js';
import { appendEvent, readJournal, ticketFacts } from '../../src/store/journal.js';
import { readTicketStatus } from '../../src/store/tickets.js';
import { epicDocs, epicRepo } from '../helpers/epic.js';

// Unit 53 (53-26, 53-27, 53-28): a ticket MIRAI landed: your review, your send-back as a fix round.
function landedRepo() {
  const f = epicRepo({ docs: epicDocs({ after: {} }) });
  const key = createKeyPair(f.env);
  writePublicKeyFile(f.root, key.keyId, key.publicPem);
  f.git('add', '-A');
  f.git('commit', '-qm', 'your key');
  f.git('push', '-q', f.bare, 'main');
  f.make();
  const l = f.land('BKT-51', 'a.txt');
  appendEvent(f.store, { type: 'mr_opened', by: 'script', ticket: 'BKT-51', head: l.head, target: 'epic/BKT-50', number: 7, url: 'https://github.com/o/r/pull/7' });
  appendEvent(f.store, { type: 'mr_merged', by: 'script', ticket: 'BKT-51', target: 'epic', epic: 'BKT-50', head: l.head, merge_sha: l.merge });
  f.git('push', '-q', f.bare, 'epic/BKT-50');
  keepBuild(f.store, 'BKT-51', { branch: 'feature/BKT-51', head: l.head, commit: l.head, base: f.git('rev-parse', 'main'), launch: 'run-1', outcome: 'handed-over', why: null, at: new Date().toISOString() });
  const state = () => {
    const events = readJournal(f.store).events;
    return deriveTicketState(readTicketStatus(f.store, 'BKT-51', { events })?.status ?? null, ticketFacts(events, 'BKT-51')).state;
  };
  return { ...f, l, state, signer: () => loadSigner(f.env, f.store) };
}

test('53-26: a landed ticket is in your inbox until your signed ok at its head; review-mr names the land', () => {
  const f = landedRepo();
  assert.equal(f.state(), 'integrated');
  let events = readJournal(f.store).events;
  assert.equal(landedReviewed(events, 'BKT-51'), false);
  const info = landedInfo(events, 'BKT-51');
  assert.deepEqual([info.epic, info.head, info.mergeSha, Boolean(info.keyId)], ['BKT-50', f.l.head, f.l.merge, true]);
  appendEvent(f.store, { type: 'ticket_reviewed', by: 'human', ticket: 'BKT-51', head: f.l.head, mr: 7, answered_after_s: 30 }, { signer: f.signer() });
  events = readJournal(f.store, { keys: f.keys() }).events;
  assert.equal(landedReviewed(events, 'BKT-51'), true);
});

test('53-27: your send-back of a landed ticket: a fix-1 branch from the latest epic tip, its record, your signed move; the epic branch only added to', () => {
  const f = landedRepo();
  const tip = f.hostTip('epic/BKT-50');
  const r = sendBackMove({ cwd: f.root, env: f.env, ticket: 'BKT-51', findings: [{ source: 'owner', claim: 'the holiday list misses Reformation Day' }], note: 'misses a holiday', signer: f.signer() });
  assert.equal(r.branch, 'feature/BKT-51-fix-1');
  assert.equal(r.fix.tip, tip);
  assert.equal(f.git('rev-parse', `${r.head}^`), tip, 'from the epic tip');
  assert.ok(existsSync(join(f.root, '.mirai', 'records', 'BKT-51', 'fix-1')));
  const rec = JSON.parse(readFileSync(join(f.root, '.mirai', 'records', 'BKT-51', 'fix-1', 'branch.json'), 'utf8'));
  assert.deepEqual([rec.round, rec.parent?.sha], ['fix-1', tip]);
  assert.equal(f.state(), 'in-progress');
  assert.equal(f.hostTip('epic/BKT-50'), tip, 'nothing pushed to the epic branch');
  const sent = readJournal(f.store, { keys: f.keys() }).events.find((e) => e.type === 'ticket_sent_back');
  assert.equal(sent.ticket, 'BKT-51');
});

test('53-28: once the epic is merged, a send-back of its ticket is refused: a change is a new ticket', () => {
  const f = landedRepo();
  appendEvent(f.store, { type: 'mr_merged', by: 'script', ticket: 'BKT-51', target: 'integration', epic: 'BKT-50', head: f.l.head, merge_sha: f.l.merge });
  appendEvent(f.store, { type: 'epic_merged', by: 'script', epic: 'BKT-50' });
  assert.equal(f.state(), 'done');
  assert.throws(() => sendBackCheck({ cwd: f.root, env: f.env, ticket: 'BKT-51' }), (err) => err.code === 'epic-merged');
});
