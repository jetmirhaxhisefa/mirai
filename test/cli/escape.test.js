import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

import { main } from '../../src/cli/main.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { plainNote } from '../../src/cli/commands/escape.js';
import { openStore } from '../../src/store/home.js';
import { appendEvent, readJournal } from '../../src/store/journal.js';
import { approvedTicket, tty } from '../proofs/fixture.js';

// Unit 56 (56-21; R-M18): `mirai escape`, a bug found after the ticket passed review and QA. Not a
// gate: MIRAI's line, from your terminal (or your session's /mirai). Runs on Ubuntu.

const SECRET = 'AKIAIOSFODNN7EXAMPLE';

async function merged() {
  const f = await approvedTicket();
  const store = openStore(f.io);
  const head = f.git('rev-parse', 'HEAD');
  appendEvent(store, { type: 'pushed', by: 'script', ticket: 'PMT-31', branch: 'feature/PMT-31', sha: head, proofs: 'pass' });
  appendEvent(store, { type: 'mr_opened', by: 'script', ticket: 'PMT-31', head, target: 'main', number: 1, url: 'https://github.com/a/b/pull/1' });
  return { f, store, head };
}
const escapes = (store) => readJournal(store).events.filter((e) => e.type === 'escape');

test('56-21: an escape on a merged ticket writes the line; on an unbuilt one it is refused', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  const refused = await tty(['escape', 'PMT-31', '--by', 'qa'], f.io);
  assert.equal(refused.code, EXIT.USAGE);
  assert.match(refused.err, /PMT-31 never passed review and QA/);
  assert.deepEqual(escapes(store), []);

  const m = await merged();
  // Open at a head whose proofs were checked counts as passed too; merged, certainly.
  appendEvent(m.store, { type: 'mr_merged', by: 'script', ticket: 'PMT-31', target: 'integration', head: m.head });
  const r = await tty(['escape', 'PMT-31', '--by', 'production'], m.f.io);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.match(r.out, /^recorded: an escape on PMT-31, found by production, from your terminal \(seq \d+\)\n$/);
  const [e] = escapes(m.store);
  assert.deepEqual({ by: e.by, item: e.item, ticket: e.ticket, found_by: e.found_by, source: e.source, doc: e.doc, note: e.note }, { by: 'script', item: 'PMT-31', ticket: 'PMT-31', found_by: 'production', source: 'terminal', doc: undefined, note: undefined });
});

test('56-21: --doc prd is stored (M7\'s PRD row); a bad type, a bad --by and no ticket are refused', async () => {
  const { f, store } = await merged();
  const r = await tty(['escape', 'PMT-31', '--by', 'you', '--doc', 'prd'], f.io);
  assert.equal(r.code, EXIT.OK, r.err);
  assert.equal(escapes(store)[0].doc, 'prd');
  const model = JSON.parse((await tty(['metrics', '--json'], f.io)).out);
  assert.equal(model.metrics.m7.find((x) => x.type === 'prd').sources.escape, 1);
  assert.equal((await tty(['escape', 'PMT-31', '--by', 'you', '--doc', 'nonsense'], f.io)).code, EXIT.USAGE);
  assert.equal((await tty(['escape', 'PMT-31', '--by', 'boss'], f.io)).code, EXIT.USAGE);
  assert.equal((await tty(['escape', 'PMT-31'], f.io)).code, EXIT.USAGE);
  assert.equal((await tty(['escape', '--by', 'you'], f.io)).code, EXIT.USAGE);
  assert.equal(escapes(store).length, 1);
});

test('56-21: a note with a newline and a path is stored plain, one line, and never shown in a view', async () => {
  const { f, store } = await merged();
  const note = `the total is wrong\n/Users/x/app/.env ${SECRET}`;
  assert.equal((await tty(['escape', 'PMT-31', '--by', 'qa', '--note', note], f.io)).code, EXIT.OK);
  const [e] = escapes(store);
  assert.equal(e.note, `the total is wrong /Users/x/app/.env ${SECRET}`);
  assert.equal(plainNote('x'.repeat(300)).length, 200);
  assert.equal(plainNote('a\u0007b\r\n\tc'), 'a b c');
  const list = await tty(['escape', '--list'], f.io);
  assert.match(list.out, /PMT-31 {6} found by qa · from your terminal \(seq \d+\)/);
  for (const view of [list.out, (await tty(['metrics'], f.io)).out, (await tty(['metrics', '--json'], f.io)).out]) {
    assert.ok(!view.includes(SECRET) && !view.includes('/Users/x'), 'the note stays in the journal');
  }
  assert.equal((await tty(['escape', 'PMT-31', '--by', 'qa', '--note', ' \n '], f.io)).code, EXIT.USAGE);
  assert.equal((await tty(['escape', '--list', 'PMT-31'], f.io)).code, EXIT.USAGE);
});

test('56-21: piped, outside a terminal and a session, it is refused like any command that needs you', async () => {
  const { f, store } = await merged();
  let err = '';
  const code = await main(['escape', 'PMT-31', '--by', 'you'], { stdin: Readable.from(['']), stdout: { write: () => {} }, stderr: { write: (s) => (err += s) }, env: f.io.env, cwd: f.io.cwd });
  assert.equal(code, EXIT.NEEDS_HUMAN);
  assert.match(err, /needs you, in a real terminal/);
  assert.deepEqual(escapes(store), []);
  // --list is read-only: it needs no terminal.
  let out = '';
  assert.equal(await main(['escape', '--list'], { stdin: Readable.from(['']), stdout: { write: (s) => (out += s) }, stderr: { write: () => {} }, env: f.io.env, cwd: f.io.cwd }), EXIT.OK);
  assert.equal(out, 'no escape recorded yet\n');
});
