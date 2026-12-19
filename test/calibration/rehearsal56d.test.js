import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALLOWED, answersFor, GOLDEN, TICKETS, WT } from '../probes/rehearsal56d/config.mjs';
import { mkdtempSync, mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { doneLine, looksOutside, sessionCommands, terminalStep, writtenKey } from '../probes/rehearsal56d/j1.mjs';
import { gaps, j1Checks } from '../probes/rehearsal56d/checks.mjs';

// Unit 56d's rehearsal harness (spec A.11): the pure parts. Nothing real runs.

test('56d J1: three judged lone tickets, A from the docs only, B merged on the host, C edited by hand', () => {
  assert.deepEqual(TICKETS.map((t) => [t.slot, t.mode, t.who]), [['A', 'docs', 'nocontext'], ['B', 'mirai', 'author'], ['C', 'mirai', 'author']]);
  assert.ok(TICKETS.find((t) => t.slot === 'B').host);
  assert.ok(TICKETS.find((t) => t.slot === 'C').edit);
  assert.deepEqual(GOLDEN, ['doctor', 'ticket', 'inbox', 'run', 'review-mr']);
});

test('56d J1: the terminal steps the loop runs as you, and the ones it leaves for Jet', () => {
  assert.deepEqual(terminalStep('mirai inbox').argv, ['inbox']);
  assert.deepEqual(terminalStep('mirai review-mr SAMPLE-3   (in your terminal)').argv, ['review-mr', 'SAMPLE-3']);
  assert.deepEqual(terminalStep('mirai unpark SAMPLE-3 --retry').argv, ['unpark', 'SAMPLE-3', '--retry']);
  assert.match(terminalStep('mirai drop SAMPLE-3').refused, /needs Jet/);
  assert.match(terminalStep('mirai review-mr <KEY>').refused, /placeholder/);
  assert.match(terminalStep('git push').refused, /not a mirai command/);
  assert.ok(ALLOWED.every((re) => re instanceof RegExp));
  assert.equal(doneLine('ok\nR56D-DONE: merged\n'), 'merged');
});

test('56d J1: A\'s looks outside MIRAI\'s docs, and the session\'s /mirai commands', () => {
  const ev = [{ type: 'assistant', message: { content: [
    { type: 'tool_use', name: 'Read', input: { file_path: `${WT}/docs/quick-start.md` } },
    { type: 'tool_use', name: 'Read', input: { file_path: `${WT}/src/run/drive.js` } },
    { type: 'tool_use', name: 'Grep', input: { pattern: 'x', path: `${WT}/implementation` } },
    { type: 'tool_use', name: 'mcp__mirai__mirai_command', input: { command: 'ticket' } },
  ] } }];
  assert.deepEqual(looksOutside(ev), ['Read /src/run/drive.js', 'Grep /implementation']);
  assert.deepEqual(sessionCommands(ev), ['ticket']);
});

test('56d J1: the pty\'s answers as you: verdicts (style false, else real), minutes per ticket, the edit reason', () => {
  const a = answersFor({ minutes: { 'SAMPLE-3': 12 }, decide: 'l' });
  const pairs = [];
  for (let i = 0; i < a.length; i++) pairs.push([a[i][0], ...a[i][1].split('=>')]);
  const first = (text) => pairs.find(([, re]) => new RegExp(re).test(text));
  assert.deepEqual(first('\n  R1 F-2 style  frontend/src/App.tsx:4  a name  ').slice(0, 1).concat(first('\n  R1 F-2 style  frontend/src/App.tsx:4  a name  ')[2]), ['--key', 'f']);
  assert.equal(first('\n  R2 F-7 correctness  backend/x.php:9  wrong  ')[2], 'r');
  assert.equal(first('\nDecide: [m]erge  [s]end back  [l]ater  [q]uit ')[2], 'l');
  assert.equal(first('SAMPLE-3: your hands-on minutes (plan read, approve, review, merge)? MIRAI\'s estimate: 9: ')[2], '12');
  assert.equal(first('  the reason, one of wrong-code | missing-part | tests | style | conflict | other: ')[2], 'style');
});

test('56d J1: the checks from the judged report', () => {
  const slots = {
    A: { key: 'SAMPLE-1', terminal: [{ command: 'mirai inbox' }, { command: 'mirai judge SAMPLE-1 --docs', by: 'harness' }, { command: 'mirai show SAMPLE-1', named: false }], notes: [{}], looks: ['Read /src/x.js'] },
    B: { key: 'SAMPLE-2', host_merge: { ok: true }, terminal: [{ command: 'mirai unpark SAMPLE-2 --retry', named: true }] },
    C: { key: 'SAMPLE-3', terminal: [] },
  };
  const report = { totals: { judged: 3, pass: 2 }, docs_only: { have: 1 }, tickets: [
    { ticket: 'SAMPLE-1', merged: true, result: 'pass' },
    { ticket: 'SAMPLE-2', merged: true, result: 'pass' },
    { ticket: 'SAMPLE-3', merged: true, result: 'fail', m1: 'edited', edit: { code: 'style' } },
  ] };
  const times = [{ ticket: 'SAMPLE-1', estimate: 9, asked: 'merge' }, { ticket: 'SAMPLE-2', estimate: 4, asked: 'next-command' }, { ticket: 'SAMPLE-3', estimate: 11, asked: 'merge' }];
  const c = j1Checks({ report, times, slots, logs: { questions: ['SAMPLE-1: your hands-on minutes (…)? MIRAI\'s estimate: 9: 12'] } });
  assert.ok(c.every((x) => x.ok), JSON.stringify(c.filter((x) => !x.ok)));
  assert.match(c.at(-1).detail, /gaps 1: A mirai show SAMPLE-1; interventions 1/);
  assert.equal(gaps([{ command: 'mirai run SAMPLE-1' }, { command: 'mirai judge SAMPLE-1', by: 'harness' }]).length, 0);
  const bad = j1Checks({ report: { ...report, totals: { judged: 3, pass: 3 } }, times: [...times, times[0]], slots, logs: { questions: [] } });
  assert.deepEqual(bad.filter((x) => !x.ok).map((x) => x.name), ['every minute question is asked once, with MIRAI\'s estimate', 'metrics --judged shows 2 of 3 (pass) and the docs-only count of 1']);
});

test('56d J1: a ticket the session wrote by hand is its own key, an old or taken one is not', () => {
  const repo = mkdtempSync(join(tmpdir(), 'j1-key-'));
  try {
    mkdirSync(join(repo, 'docs/mirai/tickets'), { recursive: true });
    for (const k of ['SAMPLE-8', 'SAMPLE-7', 'SAMPLE-6']) writeFileSync(join(repo, `docs/mirai/tickets/${k}.md`), 'x');
    const old = new Date(Date.now() - 3600e3);
    utimesSync(join(repo, 'docs/mirai/tickets/SAMPLE-7.md'), old, old);
    const since = Date.now() - 60e3;
    const approve = (k) => ['approve', k, '--file', `docs/mirai/tickets/${k}.md`];
    assert.equal(writtenKey(repo, approve('SAMPLE-8'), since, new Set(['SAMPLE-6'])), 'SAMPLE-8');
    assert.equal(writtenKey(repo, approve('SAMPLE-7'), since, new Set()), null);
    assert.equal(writtenKey(repo, approve('SAMPLE-6'), since, new Set(['SAMPLE-6'])), null);
    assert.equal(writtenKey(repo, approve('SAMPLE-9'), since, new Set()), null);
    assert.equal(writtenKey(repo, ['run', 'SAMPLE-8'], since, new Set()), null);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});
