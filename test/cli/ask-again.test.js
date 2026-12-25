import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';

import { MiraiError } from '../../src/cli/errors.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { confirmByTyping } from '../../src/cli/human-move.js';
import { askChoice, askLine, createPrompter } from '../../src/cli/tty.js';

// Unit 58j: a typing error is asked again, five times in all, and never signs or ends a screen.
const typing = (...list) => {
  const asked = [];
  return { asked, ask: async (q) => {
    asked.push(q);
    const a = list.shift();
    if (a === undefined) throw new MiraiError('no answer (the input closed); nothing was written', EXIT.INTERRUPTED);
    if (a === '\u001b[A') throw new MiraiError('the answer has control or invisible characters; nothing was written', EXIT.USAGE);
    return a;
  } };
};
const AER = { a: 'accepted', e: 'edited', r: 'rejected' };

test('58j: an answer it doesn\'t know, or an arrow key, is asked again with what was wrong; after five it ends', async () => {
  const p = typing('q', '\u001b[A', 'constructor', 'A');
  assert.equal(await askChoice(p, 'yours? [a/e/r] ', AER), 'accepted');
  assert.deepEqual(p.asked.slice(0, 3), ['yours? [a/e/r] ', '"q" is not a, e or r. Nothing is signed; the question again (Ctrl-C ends it).\nyours? [a/e/r] ', 'the answer has control or invisible characters. Nothing is signed; the question again (Ctrl-C ends it).\nyours? [a/e/r] ']);
  const five = typing('1', '2', '3', '4', '5', 'a');
  await assert.rejects(askChoice(five, 'x ', AER), { message: '"5" is not a, e or r; nothing was written', exitCode: EXIT.USAGE });
  assert.equal(five.asked.length, 5);
  assert.equal(await askChoice(typing(''), 'sign? [y/N] ', { y: true, '': false }), false, 'Enter is an answer where it is one');
  await assert.rejects(askChoice(typing(), 'x ', AER), { exitCode: EXIT.INTERRUPTED });
  await assert.rejects(askChoice(typing('q'), 'x ', AER), { exitCode: EXIT.USAGE }, 'a closed input after a wrong answer ends as that one');
});

test('58j: the typed key signs only when it is the key; a line that is needed or too long is asked again', async () => {
  await confirmByTyping(typing('T-', '', 'T-1'), 'T-1');
  await assert.rejects(confirmByTyping(typing('T-2', 't-1', '', 'y', 'T-', 'T-1'), 'T-1'), { message: 'not confirmed: cancelled, nothing was written', exitCode: EXIT.FAILURE });
  assert.equal(await askLine(typing('', 'x'.repeat(501), 'because'), 'why? ', 'a drop needs its reason'), 'because');
  assert.equal(await askLine(typing(''), 'why? '), undefined);
});

test('58j: no approval screen has a question that ends at the first typing error', () => {
  for (const f of ['approve', 'approve-adr', 'approve-tech-note', 'inbox']) assert.doesNotMatch(readFileSync(new URL(`../../src/cli/commands/${f}.js`, import.meta.url), 'utf8'), /(?:prompter|p)\.ask\(/, f);
});

test('58j: what was pasted before the question that signs is dropped, on a real terminal', async () => {
  const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => {} });
  const p = createPrompter({ stdin, stdout: { write: () => {} } });
  stdin.write('a\nT-9\nT-1\n');
  assert.equal(await askChoice(p, '[a/e/r] ', AER), 'accepted');
  await p.drop();
  assert.equal(await Promise.race([p.ask('nothing left: '), new Promise((r) => setTimeout(r, 50, 'none'))]), 'none');
  p.close();
  // The same before the typed key: only what is typed after the question counts.
  const order = [];
  await confirmByTyping({ drop: async () => order.push('drop'), ask: async () => (order.push('ask'), 'T-1') }, 'T-1');
  assert.deepEqual(order, ['drop', 'ask']);
});
