import { test } from 'node:test';
import assert from 'node:assert/strict';

import { MIRAI_COMMAND } from '../../src/adapters/claude-code.js';
import { main } from '../../src/cli/main.js';
import { commandIn, forms } from '../../src/cli/next.js';
import { MiraiError } from '../../src/cli/errors.js';
import { EXIT } from '../../src/cli/exit-codes.js';

// Unit 51f (pilot findings F57, F58, F59): one "Next:" line with the exact command.

test('51f F59: both forms where both exist; a gate names the terminal and why', () => {
  assert.equal(forms('mirai run BKT-1'), 'in your session: /mirai run BKT-1 · in your terminal: mirai run BKT-1');
  assert.match(forms('mirai approve BKT-1 --plan'), /^in your terminal: mirai approve BKT-1 --plan \(it needs your key/);
  assert.match(forms('mirai unpark BKT-1 --retry'), /^in your terminal: .*needs your key/);
  assert.match(forms('mirai gate record BKT-1'), /needs your key/);
  assert.match(forms('mirai setup done verify-app'), /\/mirai setup done verify-app/);
});

test('51f F58: the command in a hint is cut where the words stop being the command', () => {
  assert.equal(commandIn('read it, then: mirai approve BKT-1 --plan; then mirai run BKT-1'), 'mirai approve BKT-1 --plan');
  assert.equal(commandIn('record it first, on main: mirai baseline'), 'mirai baseline');
  assert.equal(commandIn('look at it (mirai show BKT-1), then mirai run BKT-1 again'), 'mirai show BKT-1');
  assert.equal(commandIn('mirai run BKT-1 again'), 'mirai run BKT-1');
  assert.equal(commandIn('approve it: mirai approve BKT-1 --file docs/t.md.'), 'mirai approve BKT-1 --file docs/t.md');
  assert.equal(commandIn('git switch main'), null);
});

test('51f F58: a refusal that stops ends with its Next line; a usage mistake does not', async () => {
  const run = async (err) => {
    let out = '';
    await main(['boom'], { stdout: { write: () => {} }, stderr: { write: (s) => (out += s) }, env: {}, cwd: '/' }, [{ name: 'boom', summary: 'x', usage: 'mirai boom', options: {}, run: async () => { throw err; } }]);
    return out;
  };
  const refusal = Object.assign(new MiraiError('no baseline', EXIT.BLOCKED), { hint: 'record it first, on main: mirai baseline' });
  assert.match(await run(refusal), /\nNext: in your session: \/mirai baseline · in your terminal: mirai baseline\n$/);
  assert.doesNotMatch(await run(Object.assign(new MiraiError('bad flag', EXIT.USAGE), { hint: 'see: mirai --help' })), /Next:/);
});

test('51f F58: the session command text starts tickets with run and never invents a next step', () => {
  assert.match(MIRAI_COMMAND, /`run <ticket>`[\s\S]*Never start a ticket with `build`[\s\S]*never work one out/);
});
