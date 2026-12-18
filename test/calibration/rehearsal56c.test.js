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
import { fixPrompt, fixSentBackPrompt } from '../../src/agent/fix.js';
import { reviewPrompt } from '../../src/agent/review.js';

// Unit 56c's rehearsal harness (spec A.5), with fakes: nothing here launches an agent, reads a
// token or touches GitHub.

test('56c rehearsal: the step of a launch from MIRAI\'s own prompts', () => {
  assert.equal(stepOf(redPrompt({ ticket: 'SAMPLE-62', branch: 'feature/x' })), 'red');
  assert.equal(stepOf(greenPrompt({ ticket: 'SAMPLE-62' })), 'green');
  assert.equal(stepOf(fixPrompt({ ticket: 'SAMPLE-64', round: 1 })), 'fix');
  assert.equal(stepOf(fixSentBackPrompt({ ticket: 'SAMPLE-64', round: 1 })), 'sendback');
  assert.equal(stepOf(reviewPrompt({ ticket: 'SAMPLE-64', round: 1 })), 'review');
  assert.equal(stepOf('hello'), 'other');
  assert.match(pickStandin(STANDINS.R1, { ticket: 'SAMPLE-63', step: 'red', n: 1 })?.after, /AC-SAMPLE-63/);
  assert.equal(STANDINS.R1.length, 3, 'after every red round of SAMPLE-63');
  assert.equal(pickStandin(STANDINS.R1, { ticket: 'SAMPLE-62', step: 'red', n: 1 }), null, 'SAMPLE-62 is all real');
  assert.equal(pickStandin(STANDINS.R1, { ticket: 'SAMPLE-63', step: 'green', n: 1 }), null, 'the green half is real');
  assert.equal(pickStandin(STANDINS.R2, { ticket: 'SAMPLE-64', step: 'sendback', n: 1 })?.out.status, 'done');
  assert.equal(pickStandin(STANDINS.R2, { ticket: 'SAMPLE-64', step: 'fix', n: 1 }), null, 'a trace or review fix round is real');
  assert.match(WRONG_RED_TEST.text('./App'), /getByRole\('button', \{ name: \/delete\/i \}\)/);
  assert.deepEqual(Object.keys(SEEDS), ['R1', 'R2']);
  assert.deepEqual(Object.keys(PASS), ['R1', 'R2', 'R3']);
});

test('56c rehearsal: the mixed claude runs the stand-in for its launch, the real one for every other, and appends R7\'s wrong test after the real red half', () => {
  const work = join(tmp('u56c'), '.mirai-probes-u56c-aB3dE9');
  const bin = join(work, 'bin');
  mkdirSync(bin, { recursive: true });
  const real = join(work, 'real-claude');
  // A real red half that writes a test file with AC-SAMPLE-62.1 in a subfolder.
  writeFileSync(real, '#!/bin/sh\nmkdir -p frontend/src/tasks && printf "%s\\n" "it(\'AC-SAMPLE-63.1: delete\', () => {});" > frontend/src/tasks/Delete.test.tsx\necho "REAL $#"\n', { mode: 0o755 });
  symlinkSync(real, join(bin, 'claude'));
  assert.deepEqual(installStandins(work, 'R1'), [1, 2, 3].map((n) => `SAMPLE-63 red #${n} (real, then changed)`));
  assert.deepEqual(installStandins(work, 'R2'), ['SAMPLE-64 sendback #1']);
  installStandins(work, 'R1');
  const proj = join(work, 'proj');
  mkdirSync(proj);
  const call = (prompt) => spawnSync(join(bin, 'claude'), ['-p', prompt], { cwd: proj, env: { PATH: '/usr/bin:/bin', CLAUDE_CONFIG_DIR: join(work, 'cfg') }, encoding: 'utf8' }).stdout;
  assert.match(call(redPrompt({ ticket: 'SAMPLE-63', branch: 'feature/x' })), /^REAL 2/);
  const test = readFileSync(join(proj, 'frontend/src/tasks/Delete.test.tsx'), 'utf8');
  assert.match(test, /name: \/delete\/i/, 'the wrong test was appended');
  assert.match(test, /import R56cApp from '\.\.\/App';/, 'with the path to App from its folder');
  // A second red round rewrote the file without it: appended again; a third finds it there.
  assert.match(call(redPrompt({ ticket: 'SAMPLE-63', branch: 'feature/x' })), /^REAL 2/);
  assert.equal(readFileSync(join(proj, 'frontend/src/tasks/Delete.test.tsx'), 'utf8').match(/r56cIt\(/g).length, 1);
  assert.match(call(greenPrompt({ ticket: 'SAMPLE-63' })), /^REAL 2/, 'the green half is the real claude');
  assert.match(readFileSync(join(work, 'standin', 'log'), 'utf8'), /real\+after SAMPLE-63 red 1\n[\s\S]*appended R7's wrong test[\s\S]*real\+after SAMPLE-63 red 2\n[\s\S]*appended R7's wrong test[\s\S]*real SAMPLE-63 green 1/);
  // R2's stand-in send-back round answers without the real claude, one `fixed` per finding in its
  // findings.json; any other fix round (the trace's) is the real one.
  installStandins(work, 'R2');
  symlinkSync(process.execPath, join(bin, 'node'));
  const input = join(work, 'input');
  mkdirSync(input);
  writeFileSync(join(input, 'findings.json'), JSON.stringify({ findings: [{ id: 'F-sb-1' }, { id: 'F-sb-2' }] }));
  assert.match(call(fixPrompt({ ticket: 'SAMPLE-64', round: 1 })), /^REAL 2/);
  const sb = spawnSync(join(bin, 'claude'), ['--add-dir', input, '-p', fixSentBackPrompt({ ticket: 'SAMPLE-64', round: 2 })], { cwd: proj, env: { PATH: '/usr/bin:/bin', CLAUDE_CONFIG_DIR: join(work, 'cfg') }, encoding: 'utf8' }).stdout;
  assert.match(sb, /"structured_output":\{"status":"done"/);
  assert.deepEqual(JSON.parse(sb.trim().split('\n').at(-1)).structured_output.replies, [{ id: 'F-sb-1', outcome: 'fixed' }, { id: 'F-sb-2', outcome: 'fixed' }]);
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
    { type: 'test_replaced', ticket: 'SAMPLE-63', files: ['frontend/src/x.test.tsx'], reason: 'two delete buttons', seq: 10 },
    { type: 'status_written', ticket: 'SAMPLE-63', state: 'ready-for-dev', seq: 9 },
    { type: 'landed', ticket: 'SAMPLE-62' }, { type: 'landed', ticket: 'SAMPLE-63' },
  ];
  const lines = [{ event: 'red_check', item: 'SAMPLE-63' }, { event: 'red_check', item: 'SAMPLE-63' }];
  const r1 = judgeR1({ events, lines, packet: { lines: ['test replaced on SAMPLE-63: `x`'] } });
  assert.ok(Object.values(r1).every((c) => c.pass), JSON.stringify(r1));
  assert.equal(judgeR1({ events: events.slice(0, 2), lines, packet: null })['F171 both landed, epic PR ready'].pass, false);
  const r2 = judgeR2({ build: { unchanged: true, commit: 'c', head: 'c' }, e2e: [{ result: 'written', planned: [{ file: 'e2e/tests/log-out.spec.ts', journey: 'J-3' }], files: ['e2e/tests/log-out.spec.ts'] }], events: [{ type: 'mr_opened', ticket: 'SAMPLE-64' }], packet: 'Files: e2e/tests/log-out.spec.ts: Ivy\'s e2e test' });
  assert.ok(Object.values(r2).every((c) => c.pass), JSON.stringify(r2));
  assert.equal(judgeR2({ build: { commit: null, head: 'c' }, e2e: [], events: [], packet: '' })['F174 no-change hand-over records the head'].pass, false);
});
