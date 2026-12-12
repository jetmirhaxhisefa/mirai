import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { EXIT } from '../../src/cli/exit-codes.js';
import { checkCommand, COMMANDS, GATES } from '../../src/mcp/tools/commands.js';
import { openStore } from '../../src/store/home.js';
import { readJournal } from '../../src/store/journal.js';
import { approvedTicket, tty } from '../proofs/fixture.js';

// Unit 55 (55-12, 55-20, 55-54): mirai autonomous on | off | (status).

function allow(f, extra = '') {
  const p = join(f.root, '.mirai', 'config.toml');
  writeFileSync(p, `autonomous_allowed = true\n${readFileSync(p, 'utf8')}${extra}`);
  f.git('add', '-A');
  f.git('commit', '-qm', 'allow autonomy');
}
const globalText = (f) => readFileSync(join(f.home, '.config', 'mirai', 'config.toml'), 'utf8');

test('55-12: on in a project that doesn\'t allow it → refused, nothing written', async () => {
  const f = await approvedTicket();
  const before = globalText(f);
  const r = await tty(['autonomous', 'on'], f.io, ['autonomous']);
  assert.equal(r.code, EXIT.BLOCKED);
  assert.match(r.err, /this project doesn't allow autonomy/);
  assert.match(r.err, /autonomous_allowed = true/);
  assert.equal(globalText(f), before);
  assert.equal(readJournal(openStore(f.io)).events.filter((e) => e.type === 'autonomy_set').length, 0);
});

test('55-12, 55-54: on → the file line (other lines kept) and the signed line; status names who allowed it; off → both cleared, no key asked', async () => {
  const f = await approvedTicket();
  allow(f);
  const on = await tty(['autonomous', 'on'], f.io, ['autonomous']);
  assert.equal(on.code, EXIT.OK, on.err);
  assert.match(on.out, /autonomy: on \(signed with k-[0-9a-f]{16}, journal line \d+\)/);
  assert.match(globalText(f), /\[autonomy\]\non = true/);
  assert.match(globalText(f), /author_name = "Test Author"/, 'the file\'s other lines kept');
  const line = readJournal(openStore(f.io)).events.filter((e) => e.type === 'autonomy_set').at(-1);
  assert.deepEqual([line.by, line.on, typeof line.key_id], ['human', true, 'string']);
  assert.ok(line.signature);
  const st = await tty(['autonomous'], f.io, []);
  assert.equal(st.code, EXIT.OK);
  assert.match(st.out, /^autonomy: on/m);
  assert.match(st.out, /the project allows it: autonomous_allowed set by Test Author in [0-9a-f]{12} \(\d{4}-\d\d-\d\d\)/);
  // A wrong typed word cancels.
  const off = await tty(['autonomous', 'off'], f.io, []);
  assert.equal(off.code, EXIT.OK, off.err);
  assert.doesNotMatch(globalText(f), /\[autonomy\]/);
  const last = readJournal(openStore(f.io)).events.filter((e) => e.type === 'autonomy_set').at(-1);
  assert.deepEqual([last.on, last.by], [false, 'script']);
  assert.match((await tty(['autonomous'], f.io, [])).out, /^autonomy: off/m);
});

test('55-20: a project with testing.tdd = "after" gets the note at on and in the status', async () => {
  const f = await approvedTicket();
  const p = join(f.root, '.mirai', 'config.toml');
  const text = readFileSync(p, 'utf8');
  writeFileSync(p, /\[testing\]/.test(text) ? text.replace('[testing]', '[testing]\ntdd = "after"') : `${text}\n[testing]\ntdd = "after"\n`);
  allow(f);
  const on = await tty(['autonomous', 'on'], f.io, ['autonomous']);
  assert.equal(on.code, EXIT.OK, on.err);
  assert.match(on.out, /testing\.tdd = "after".*always wait for you \(F104\)/);
  assert.match((await tty(['autonomous'], f.io, [])).out, /testing\.tdd = "after"/);
});

test('55-12, 55-41: from the session, status and off run; on answers with the terminal command', () => {
  assert.deepEqual(COMMANDS.autonomous.argv({}), ['autonomous']);
  assert.deepEqual(COMMANDS['autonomous off'].argv({}), ['autonomous', 'off']);
  assert.equal(GATES['autonomous on']({}), 'mirai autonomous on');
  assert.ok(checkCommand({ command: 'autonomous on' }).args);
});
