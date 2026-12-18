import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { groupTickets, nextTicket, NO_INITIATIVE, ticketFiles } from '../../src/tickets/overview.js';

// Unit 51i (Jet, 2026-12-07): tickets grouped by initiative, and the one next ticket.

const ticket = (id, extra = '') => `---\nid: ${id}\ntype: story\n${extra}---\n\n# ${id}\n`;

function repo() {
  const root = mkdtempSync(join(tmpdir(), 'mirai-overview-'));
  mkdirSync(join(root, 'docs/mirai/holidays/tickets'), { recursive: true });
  mkdirSync(join(root, 'docs/mirai/tickets'), { recursive: true });
  writeFileSync(join(root, 'docs/mirai/holidays/tickets/BKT-54.md'), ticket('BKT-54'));
  writeFileSync(join(root, 'docs/mirai/holidays/tickets/BKT-55.md'), ticket('BKT-55', 'after: [BKT-54]\n'));
  writeFileSync(join(root, 'docs/mirai/holidays/tickets/BKT-56.md'), ticket('BKT-56', 'after: [BKT-54]\n'));
  writeFileSync(join(root, 'docs/mirai/tickets/BKT-59.md'), ticket('BKT-59'));
  return root;
}

test('51i: ticket files are found per initiative, lone tickets under "No initiative"', () => {
  const files = ticketFiles(repo());
  assert.equal(files.get('BKT-55').initiative, 'holidays');
  assert.equal(files.get('BKT-55').path, 'docs/mirai/holidays/tickets/BKT-55.md');
  assert.equal(files.get('BKT-59').initiative, NO_INITIATIVE);
});

test('51i: groups list initiatives by name, "No initiative" last, with how many are done', () => {
  const files = ticketFiles(repo());
  const states = new Map([['BKT-54', 'done'], ['BKT-55', 'ready-for-dev'], ['BKT-59', 'in-progress'], ['BKT-70', 'draft']]);
  const groups = groupTickets(['BKT-59', 'BKT-55', 'BKT-54', 'BKT-70'], files, states);
  assert.deepEqual(groups.map((g) => [g.initiative, g.tickets, g.done, g.total]), [
    ['holidays', ['BKT-54', 'BKT-55'], 1, 2],
    [NO_INITIATIVE, ['BKT-59', 'BKT-70'], 0, 2],
  ]);
});

test('51i: a stopped run comes first, then a ticket in flight, then the run\'s pick', () => {
  const files = ticketFiles(repo());
  const states = new Map([['BKT-54', 'done'], ['BKT-55', 'ready-for-dev'], ['BKT-56', 'ready-for-dev'], ['BKT-59', 'in-progress']]);
  assert.equal(nextTicket({ files, states, stopped: { ticket: 'BKT-59' } }).command, 'mirai run BKT-59', '56c-11: mirai run <it> continues it');
  const flying = nextTicket({ files, states, nextFor: (k) => `mirai approve ${k} --plan` });
  assert.deepEqual([flying.ticket, flying.command], ['BKT-59', 'mirai approve BKT-59 --plan']);
  states.set('BKT-59', 'dropped');
  const ready = nextTicket({ files, states });
  assert.deepEqual([ready.ticket, ready.command], ['BKT-55', 'mirai run BKT-55']);
});

test('51j: a ready lone ticket whose file isn\'t on the integration branch: its docs publish, not a run', () => {
  const files = ticketFiles(repo());
  const states = new Map([['BKT-54', 'done'], ['BKT-55', 'ready-for-dev'], ['BKT-59', 'done']]);
  const lone = nextTicket({ files, states, nextFor: (k) => `mirai docs publish ${k}` });
  assert.deepEqual([lone.ticket, lone.command, lone.why], ['BKT-55', 'mirai docs publish BKT-55', 'ready, its file isn\'t on the integration branch yet']);
  // Any other step of a ready ticket stays the run.
  assert.equal(nextTicket({ files, states, nextFor: () => 'mirai approve BKT-55 --plan' }).command, 'mirai run BKT-55');
});

test('51i: with nothing ready, a draft whose after-tickets are done needs its own approval (F94)', () => {
  const files = ticketFiles(repo());
  const states = new Map([['BKT-54', 'done'], ['BKT-59', 'done']]);
  const next = nextTicket({ files, states });
  assert.equal(next.ticket, 'BKT-55');
  assert.equal(next.command, 'mirai approve BKT-55 --file docs/mirai/holidays/tickets/BKT-55.md');
});

test('51i: everything done names no next ticket', () => {
  const files = ticketFiles(repo());
  const states = new Map(['BKT-54', 'BKT-55', 'BKT-56', 'BKT-59'].map((k) => [k, 'done']));
  assert.equal(nextTicket({ files, states }), null);
});

test('53-3 (F132): a ready ticket whose own next command is its run is "ready" only; a docs step keeps the words', () => {
  const files = ticketFiles(repo());
  const states = new Map([['BKT-54', 'done'], ['BKT-55', 'ready-for-dev'], ['BKT-59', 'done']]);
  const ready = nextTicket({ files, states, nextFor: (k) => `mirai run ${k}` });
  assert.deepEqual([ready.ticket, ready.why, ready.command], ['BKT-55', 'ready', 'mirai run BKT-55']);
  const lone = nextTicket({ files, states, nextFor: (k) => `mirai docs publish ${k}` });
  assert.equal(lone.why, 'ready, its file isn\'t on the integration branch yet');
});

test('53-4 (F133): the stopped run as the run treats it: given up, at a gate, or blocking', () => {
  const files = ticketFiles(repo());
  const states = new Map([['BKT-54', 'done'], ['BKT-55', 'ready-for-dev'], ['BKT-59', 'done']]);
  const gone = nextTicket({ files, states, stopped: { ticket: 'PMT-99', view: 'gives-up' } });
  assert.equal(gone.ticket, 'BKT-55');
  assert.equal(gone.note, 'a stopped run of PMT-99 (no such ticket): the next mirai run gives it up');
  const gate = nextTicket({ files, states, stopped: { ticket: 'BKT-55', view: 'gate', gate: 'gate-plan' } });
  assert.equal(gate.why, 'BKT-55 waits for your plan approval; it blocks nothing');
  // Unit 56c (56c-11): it waits for `mirai run <it>`, blocking nothing.
  const waits = nextTicket({ files, states, stopped: { ticket: 'BKT-55', view: 'waits', command: 'mirai run BKT-55' } });
  assert.deepEqual([waits.why, waits.command], ['its run stopped for you and still waits', 'mirai run BKT-55']);
});
