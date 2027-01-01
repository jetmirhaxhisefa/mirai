import { test } from 'node:test';
import assert from 'node:assert/strict';

import { designSentBack, openTicketNotes, sentBack } from '../../src/documents/sent-back.js';
import { contentHash } from '../../src/sign/sign.js';

// The rule for everything you send back, on journal lines alone; the runs themselves are tested in
// nora, design and tess.test.js.

const I = 'due-dates';
const DOC = { bytes: Buffer.from('the text') };
const read = (type) => (type === 'interview' ? null : DOC);
const decided = (kind, decision) => ({ type: 'approval', by: 'human', kind, item: `${I}-${kind}`, path: `docs/mirai/${I}/${kind}.md`, content_hash: contentHash(DOC.bytes), decision, ...(decision === 'rejected' ? { reason: 'no' } : {}) });
const ended = (type, more = {}) => ({ type, item: I, run_id: 'r-20270101-100000-abcd', state: 'done', launches: 1, ...more });
const journal = (...events) => events.map((e, i) => ({ ...e, seq: i + 1 }));

test('the rule: what you approved is reopened by a rejection newer than that approval only: the brief and the PRD, the design, the ticket set', () => {
  const note = { type: 'ticket_decision', by: 'human', item: I, epic: 'SAMPLE-50', ticket: 'SAMPLE-50', decision: 'change', reason: 'no', round: 1 };
  const writing = (events) => Object.values(sentBack(events, I, read)).some(Boolean);
  const design = (events) => designSentBack(events, I, read) !== null;
  const sets = [
    ...['brief', 'prd', 'business-change'].map((kind) => [kind, writing, [decided(kind, 'rejected')], decided('prd', 'accepted')]),
    ...['hld', 'lld'].map((kind) => [kind, design, [decided(kind, 'rejected')], decided('hld', 'edited')]),
    ['tech-note', design, [decided('tech-note', 'rejected')], decided('tech-note', 'accepted')],
    ['epic', (events) => openTicketNotes(events, I).length > 0, [note, decided('epic', 'rejected')], decided('epic', 'accepted')],
  ];
  for (const [name, waits, no, yes] of sets) {
    assert.equal(waits(journal(...no)), true, `${name}: rejected`);
    assert.equal(waits(journal(...no, yes)), false, `${name}: approved after that`);
    assert.equal(waits(journal(...no, yes, ...no)), true, `${name}: rejected again`);
  }
});

test('an old journal, whose runs have no `finished`: a done run with a launch has taken the rejection; one with none, or a failed one, has not', () => {
  const after = (run) => sentBack(journal(decided('prd', 'rejected'), run), I, read);
  assert.deepEqual(after(ended('nora_run')), { brief: null, prd: null });
  for (const run of [ended('nora_run', { launches: 0 }), ended('nora_run', { state: 'failed' })]) assert.ok(after(run).brief && after(run).prd, JSON.stringify(run));
});
