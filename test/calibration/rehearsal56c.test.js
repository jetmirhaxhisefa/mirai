import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

import { tmp } from '../store/helpers.js';
import { PASS, pickStandin, SEEDS, STANDINS, stepOf, WRONG_RED_TEST } from '../probes/rehearsal56c/config.mjs';
import { installStandins, wrapperText } from '../probes/rehearsal56c/standins.mjs';
import { approvalOrder, frontField } from '../probes/rehearsal56c/seed.mjs';
import { judgeR1, judgeR2 } from '../probes/rehearsal56c/checks.mjs';
import { greenPrompt, redPrompt } from '../../src/agent/build.js';
import { fixPrompt } from '../../src/agent/fix.js';
import { reviewPrompt } from '../../src/agent/review.js';

// Unit 56c's rehearsal harness (spec A.5), with fakes: nothing here launches an agent, reads a
// token or touches GitHub.

test('56c rehearsal: the step of a launch from MIRAI\'s own prompts', () => {
  assert.equal(stepOf(redPrompt({ ticket: 'SAMPLE-62', branch: 'feature/x' })), 'red');
  assert.equal(stepOf(greenPrompt({ ticket: 'SAMPLE-62' })), 'green');
  assert.equal(stepOf(fixPrompt({ ticket: 'SAMPLE-64', round: 1 })), 'fix');
  assert.equal(stepOf(reviewPrompt({ ticket: 'SAMPLE-64', round: 1 })), 'review');
  assert.equal(stepOf('hello'), 'other');
  assert.deepEqual(pickStandin(STANDINS.R1, { ticket: 'SAMPLE-62', step: 'red', n: 1 })?.out.status, 'red');
  assert.equal(pickStandin(STANDINS.R1, { ticket: 'SAMPLE-62', step: 'red', n: 2 }), null, 'a second red round is real');
  assert.equal(pickStandin(STANDINS.R1, { ticket: 'SAMPLE-62', step: 'green', n: 1 }), null, 'the green half is real');
  assert.equal(pickStandin(STANDINS.R2, { ticket: 'SAMPLE-64', step: 'fix', n: 1 })?.out.status, 'done');
  assert.match(WRONG_RED_TEST.text, /getByRole\('textbox'\)/);
  assert.deepEqual(Object.keys(SEEDS), ['R1', 'R2']);
  assert.deepEqual(Object.keys(PASS), ['R1', 'R2', 'R3']);
});

test('56c rehearsal: the mixed claude runs the stand-in for its launch and the real one for every other', () => {
  const work = join(tmp('u56c'), '.mirai-probes-u56c-aB3dE9');
  const bin = join(work, 'bin');
  mkdirSync(bin, { recursive: true });
  const real = join(work, 'real-claude');
  writeFileSync(real, '#!/bin/sh\necho "REAL $#"\n', { mode: 0o755 });
  symlinkSync(real, join(bin, 'claude'));
  assert.deepEqual(installStandins(work, 'R1'), ['SAMPLE-62 red #1']);
  const cfg = join(work, 'cfg');
  const proj = join(work, 'proj');
  mkdirSync(proj);
  const call = (prompt) => spawnSync(join(bin, 'claude'), ['-p', prompt], { cwd: proj, env: { PATH: '/usr/bin:/bin', CLAUDE_CONFIG_DIR: cfg }, encoding: 'utf8' }).stdout;
  const red = call(redPrompt({ ticket: 'SAMPLE-62', branch: 'feature/x' }));
  assert.match(red, /"structured_output":\{"status":"red"/);
  assert.match(readFileSync(join(proj, WRONG_RED_TEST.file), 'utf8'), /getByRole\('textbox'\)/, 'the stand-in wrote R7\'s wrong test');
  assert.match(call(greenPrompt({ ticket: 'SAMPLE-62' })), /^REAL 2/, 'the green half is the real claude');
  assert.match(call(redPrompt({ ticket: 'SAMPLE-62', branch: 'feature/x' })), /^REAL 2/, 'a second red launch is real');
  assert.match(readFileSync(join(work, 'standin', 'log'), 'utf8'), /stand-in SAMPLE-62 red 1\n.*real SAMPLE-62 green 1\n.*real SAMPLE-62 red 2/);
  assert.match(wrapperText('/d', '/r'), /exec "\/r" "\$@"/);
  assert.throws(() => installStandins(join(tmp('x'), 'home'), 'R1'), /isn't a 56c probe home/);
});

test('56c rehearsal: seeds are approved upstream first; an interview never', () => {
  const docs = [
    { path: 'd/tickets/SAMPLE-63.md', id: 'SAMPLE-63', type: 'story' }, { path: 'd/epic.md', id: 'SAMPLE-61', type: 'epic' },
    { path: 'd/interview.md', id: 'x-interview', type: 'interview' }, { path: 'd/prd.md', id: 'x-prd', type: 'prd' },
    { path: 'd/brief.md', id: 'x-brief', type: 'brief' }, { path: 'd/tech-note.md', id: 'x-tech-note', type: 'tech-note' },
    { path: 'd/tickets/SAMPLE-62.md', id: 'SAMPLE-62', type: 'story' },
  ];
  assert.deepEqual(approvalOrder(docs).map((d) => d.id), ['x-brief', 'x-prd', 'x-tech-note', 'SAMPLE-61', 'SAMPLE-62', 'SAMPLE-63']);
  assert.equal(frontField('---\nid: SAMPLE-64\nupstream: [log-out-button-interview]\n---\n# T\n', 'id'), 'SAMPLE-64');
  assert.equal(frontField('---\nrepo: "."\n---\n', 'repo'), '.');
});

test('56c rehearsal: R1 and R2 are judged from the store\'s facts', () => {
  const events = [
    { type: 'test_replaced', ticket: 'SAMPLE-62', files: [WRONG_RED_TEST.file], reason: 'matches the New task input', seq: 10 },
    { type: 'status_written', ticket: 'SAMPLE-62', state: 'ready-for-dev', seq: 9 },
    { type: 'landed', ticket: 'SAMPLE-62' }, { type: 'landed', ticket: 'SAMPLE-63' },
  ];
  const lines = [{ event: 'red_check', item: 'SAMPLE-62' }, { event: 'red_check', item: 'SAMPLE-62' }];
  const r1 = judgeR1({ events, lines, packet: { lines: ['test replaced on SAMPLE-62: `x`'] } });
  assert.ok(Object.values(r1).every((c) => c.pass), JSON.stringify(r1));
  assert.equal(judgeR1({ events: events.slice(0, 2), lines, packet: null })['F171 both landed, epic PR ready'].pass, false);
  const r2 = judgeR2({ build: { unchanged: true, commit: 'c', head: 'c' }, e2e: [{ result: 'written', planned: [{ file: 'e2e/tests/log-out.spec.ts', journey: 'J-3' }], files: ['e2e/tests/log-out.spec.ts'] }], events: [{ type: 'mr_opened', ticket: 'SAMPLE-64' }], packet: 'Files: e2e/tests/log-out.spec.ts: Ivy\'s e2e test' });
  assert.ok(Object.values(r2).every((c) => c.pass), JSON.stringify(r2));
  assert.equal(judgeR2({ build: { commit: null, head: 'c' }, e2e: [], events: [], packet: '' })['F174 no-change hand-over records the head'].pass, false);
});
