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

// Unit 51k (pilot F109, F110): a red-lock build, then discarded, names the re-plan while the plan is
// the one that build used; the plan rejection suggests the note for it.
test('51k F109/F110: after a discarded red-lock build, Next is the re-plan; the reject suggests the note', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { contentHash } = await import('../../src/sign/sign.js');
  const { discardedRedLock } = await import('../../src/cli/next.js');
  const { suggestedPlanNote } = await import('../../src/run/gate-block.js');
  const { RED_LOCK_NOTE } = await import('../../src/agent/tdd.js');
  const dir = mkdtempSync(join(tmpdir(), 'mirai-51k-'));
  const store = { dir };
  mkdirSync(join(dir, 'tickets', 'BKT-59'), { recursive: true, mode: 0o700 });
  const plan = '---\nticket: BKT-59\n---\n# plan\n';
  writeFileSync(join(dir, 'tickets', 'BKT-59', 'plan.md'), plan);
  const record = (o) => writeFileSync(join(dir, 'tickets', 'BKT-59', 'build.json'), JSON.stringify({ branch: 'b', plan_sha256: contentHash(Buffer.from(plan)), floor: [{ path: 't.php', kind: 'red-lock', why: 'locked' }], ...o }));
  record({ outcome: 'discarded' });
  assert.equal(discardedRedLock(store, 'BKT-59'), true);
  assert.equal(suggestedPlanNote(store, 'BKT-59', plan), RED_LOCK_NOTE);
  record({ outcome: 'needs-you' });
  assert.equal(discardedRedLock(store, 'BKT-59'), false, 'not discarded: 51i\'s own way applies');
  assert.equal(suggestedPlanNote(store, 'BKT-59', plan), RED_LOCK_NOTE);
  record({ outcome: 'discarded', plan_sha256: 'sha256:other' });
  assert.equal(discardedRedLock(store, 'BKT-59'), false, 'a new plan since: run it');
  record({ outcome: 'discarded', floor: [{ path: 't.php', why: 'a changed line' }] });
  assert.equal(discardedRedLock(store, 'BKT-59'), false);
  assert.equal(suggestedPlanNote(store, 'BKT-59', plan), null);
  // A plan whose red tests go into a file it also changes gets the suggestion before any build.
  const watched = '---\nticket: BKT-59\n---\n\n## Test list\n\n| Test | Test ID | AC | Level | Kind |\n|---|---|---|---|---|\n| y | `t/HolidayTest.php::test_y` | AC-1 | unit | red |\n\n## Code map\n\n| Path | Change | Why |\n|---|---|---|\n| t/HolidayTest.php | change | old tests |\n';
  assert.equal(suggestedPlanNote({ dir: join(dir, 'none') }, 'BKT-59', watched), RED_LOCK_NOTE);
});

// Unit 51n (pilot F117): the Next line's `how`, after the command; a refusal's own `nextHow`.
test('51n F117: nextLine prints how after the command; a refusal with next and nextHow prints both', async () => {
  const { nextLine } = await import('../../src/cli/next.js');
  const { REJECT_ONLY_HOW } = await import('../../src/run/gate-block.js');
  assert.equal(nextLine('mirai approve BKT-59 --plan', 'mirai run BKT-59', REJECT_ONLY_HOW), 'Next: in your terminal: mirai approve BKT-59 --plan (it needs your key, so never from the session); answer r: the plan fails the lint, so it can only be rejected; then in your session: /mirai run BKT-59 · in your terminal: mirai run BKT-59\n');
  assert.equal(nextLine('mirai approve BKT-59 --plan', 'mirai run BKT-59'), 'Next: in your terminal: mirai approve BKT-59 --plan (it needs your key, so never from the session); then in your session: /mirai run BKT-59 · in your terminal: mirai run BKT-59\n');
  let out = '';
  await main(['boom'], { stdout: { write: () => {} }, stderr: { write: (s) => (out += s) }, env: {}, cwd: '/' }, [{ name: 'boom', summary: 'x', usage: 'mirai boom', options: {}, run: async () => { throw Object.assign(new MiraiError('a is refused', EXIT.BLOCKED), { next: 'mirai approve BKT-59 --plan', nextHow: REJECT_ONLY_HOW }); } }]);
  assert.match(out, /Next: in your terminal: mirai approve BKT-59 --plan \(it needs your key, so never from the session\); answer r: the plan fails the lint/);
});

test('52-9: after a breaker, a fault, a battery or a sleep stop, Next is mirai resume', async () => {
  const { runNext } = await import('../../src/cli/next.js');
  for (const kind of ['breaker', 'fault', 'power']) {
    assert.match(runNext({ cwd: '/nonexistent', env: {}, ticket: 'SAMPLE-91', result: { outcome: 'stopped', stop: { kind, why: 'x' } } }), /^Next: .*mirai resume/, kind);
  }
});
