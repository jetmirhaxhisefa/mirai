import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterStep } from '../../src/run/drive.js';
import { appendLines } from '../../src/store/files.js';
import { appendEvent, readJournal, withSeq } from '../../src/store/journal.js';
import { readTicketStatus, writeTicketStatusIn } from '../../src/store/tickets.js';
import { approveAll, bkt60, runBkt60, stubSteps } from '../helpers/bkt60.js';
import { tempDir } from '../tests/run-fixture.js';

// Unit 58j: what part C's plan check needs from the run and the store (hooks A to E's shared parts).

test('58j-P4: a plan whose check says it needs an unlanded ticket parks after-missing before anything is built, wakes when that ticket lands, and is planned then', { timeout: 120_000 }, async () => {
  const f = await bkt60({ keys: ['BKT-61', 'BKT-62', 'BKT-76', 'BKT-79'] });
  const seen = { plan: [], build: [] };
  const steps = stubSteps(f, seen);
  let asked = 0;
  await runBkt60(f, {
    epicFlow: true, you: approveAll,
    extra: {
      steps: {
        ...steps,
        runPlan: async (o) => {
          if (o.ticket !== 'BKT-62' || asked++) return await steps.runPlan(o);
          return { outcome: 'needs-ticket', needs_ticket: 'BKT-79', why: 'BKT-62 builds on BKT-79, which hasn\'t landed' };
        },
      },
    },
  });
  const { events } = readJournal(f.store);
  const moves = events.filter((e) => e.type === 'status_written' && e.ticket === 'BKT-62').map((e) => [e.state, e.park_reason ?? null]);
  assert.deepEqual(moves, [['ready-for-dev', null], ['blocked', 'after-missing'], ['ready-for-dev', null], ['in-progress', null]]);
  assert.deepEqual(events.filter((e) => e.type === 'attempt_started').map((e) => [e.ticket, e.cause]), [['BKT-62', 'wake']]);
  assert.ok(seen.build.indexOf('BKT-79') < seen.build.indexOf('BKT-62'));
  assert.equal(asked, 2);
});

test('58j-P4: the plan step\'s needs-ticket stop names the ticket, as a build\'s does', () => {
  const { stop } = afterStep('plan', { outcome: 'needs-ticket', needs_ticket: 'BKT-62', why: 'w' }, 'BKT-61');
  assert.deepEqual([stop.kind, stop.code, stop.step, stop.needs_ticket], ['needs-you', 'plan-needs-ticket', 'plan', 'BKT-62']);
});

test('58j-P4: a plan_check line says the result, the round, the cause and the questions answered no; needs only with its ticket', async () => {
  const f = await bkt60({ keys: ['BKT-61'] });
  const line = { type: 'plan_check', by: 'script', item: 'BKT-61', ticket: 'BKT-61', round: 1, cause: 'plan', commit: 'a'.repeat(40), plan_sha256: `sha256:${'b'.repeat(64)}` };
  appendEvent(f.store, { ...line, result: 'no', no: ['reach', 'whole'] });
  appendEvent(f.store, { ...line, result: 'needs', cause: 'epic-moved', no: ['landed'], needs: 'BKT-62' });
  assert.throws(() => appendEvent(f.store, { ...line, result: 'needs', no: ['landed'] }), /needs/);
  assert.throws(() => appendEvent(f.store, { ...line, result: 'no', no: ['taste'] }), /no/);
  assert.equal(readJournal(f.store).events.filter((e) => e.type === 'plan_check').length, 2);
});

test('58j-P2: a batch of signed lines is all or nothing: a line that can\'t be written leaves none, and no ticket ready', async () => {
  const f = await bkt60({ keys: ['BKT-61', 'BKT-62'], approve: false });
  const signer = f.signer;
  const before = readFileSync(join(f.store.dir, 'journal.jsonl'), 'utf8');
  const all = (bad) => withSeq(f.store, (ctx) => ctx.batch(() => {
    for (const ticket of ['BKT-61', 'BKT-62']) writeTicketStatusIn(ctx, f.store, { ticket, state: 'ready-for-dev', written_by: 'human' }, { expectSeq: null, signer });
    if (bad) ctx.event(ctx.take(), { type: 'approval', by: 'human', item: 'BKT-61' }, { signer });
  }));
  assert.throws(() => all(true));
  assert.equal(readFileSync(join(f.store.dir, 'journal.jsonl'), 'utf8'), before);
  assert.equal(readTicketStatus(f.store, 'BKT-61'), null);
  all(false);
  for (const ticket of ['BKT-61', 'BKT-62']) assert.equal(readTicketStatus(f.store, ticket, { events: readJournal(f.store).events }).status.state, 'ready-for-dev');
});

test('58j-P2: a disk that fills in the middle of the write takes the file back to where it was', () => {
  const file = join(tempDir('lines'), 'j.jsonl');
  writeFileSync(file, '{"seq":1}\n', { mode: 0o600 });
  const full = (fd, bytes) => {
    writeFileSync(fd, bytes.subarray(0, 15));
    throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
  };
  assert.throws(() => appendLines(file, ['{"seq":2}\n', '{"seq":3}\n'], { write: full }), /ENOSPC/);
  assert.equal(readFileSync(file, 'utf8'), '{"seq":1}\n');
  appendLines(file, ['{"seq":2}\n', '{"seq":3}\n']);
  assert.equal(readFileSync(file, 'utf8'), '{"seq":1}\n{"seq":2}\n{"seq":3}\n');
});
