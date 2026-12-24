import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { COMMANDS } from '../../src/cli/commands/index.js';
import { afterStep } from '../../src/run/drive.js';
import { EXITS, exitLine, exitOf, LEVELS, LOOKS, NOT_A_STOP, notAStop, nextLevel, stopCode } from '../../src/run/exits.js';
import { stopReasonOf } from '../../src/run/queue.js';
import { STOP_EXIT } from '../../src/cli/commands/run.js';
import { PARK_REASONS } from '../../src/status/machines.js';
import { ROOT, runPathCodes, runPathFiles } from './run-codes.js';

// Unit 56d (56d-8): the exit test. It fails for a stop with no row, a row whose only command is a
// look, a command or flag the CLI doesn't have, and a code thrown on the run path that is neither in
// the map nor on the reasoned "not a stop" list.

const byName = new Map([...COMMANDS, { name: 'help', options: { all: { type: 'boolean' } } }].map((c) => [c.name, c]));

// The command and its flags, from a row's command ("mirai unpark <T> --accept <finding-id>").
function parseCommand(text) {
  const words = text.split(/\s+/);
  if (words[0] === '/mirai') words[0] = 'mirai';
  if (words[0] !== 'mirai') return null;
  return { name: words[1], flags: words.filter((w) => w.startsWith('--')).map((w) => w.slice(2)) };
}

test('56d-8: every row has an owner, real commands (not only looks) and, for MIRAI\'s, a ladder ending in a park', () => {
  for (const row of EXITS) {
    const label = JSON.stringify(row.match);
    assert.ok(['you', 'mirai'].includes(row.owner), label);
    assert.ok(row.commands.length > 0, `${label}: no command`);
    const parsed = row.commands.map(parseCommand);
    assert.ok(parsed.some((p) => p === null || !LOOKS.includes(p.name)), `${label}: only looks (${row.commands.join(', ')})`);
    for (const [i, p] of parsed.entries()) {
      if (!p) continue;
      const cmd = byName.get(p.name);
      assert.ok(cmd, `${label}: no command "mirai ${p.name}"`);
      for (const flag of p.flags) assert.ok(Object.hasOwn(cmd.options ?? {}, flag), `${label}: mirai ${p.name} has no --${flag} (${row.commands[i]})`);
    }
    if (row.owner === 'mirai') {
      assert.ok(Array.isArray(row.ladder) && row.ladder.length > 0, label);
      for (const l of row.ladder) assert.ok(LEVELS.includes(l), `${label}: ${l}`);
      assert.equal(row.ladder.at(-1), 'park', `${label}: the last level is a park`);
    } else assert.equal(row.ladder, undefined, `${label}: your stops never escalate`);
  }
});

test('56d-8: every park reason has its row, yours', () => {
  for (const reason of PARK_REASONS) {
    const row = exitOf({ kind: 'parked', park_reason: reason });
    assert.ok(row, reason);
    assert.equal(row.owner, 'you', reason);
    assert.equal(row.match.code, reason);
  }
});

// Objects with a kind and a why that are not a run's stop, each with its reason.
const NOT_RUN_STOP_KINDS = Object.freeze({
  'red-lock': 'an item of the build\'s own floor check (src/agent/tdd.js), said inside the build\'s needs-you stop (build-needs-you)',
});

// Every stop kind made where run stops are made (the run's own files, QA's gate, the battery): an
// object with a kind and a why (progress events have none).
const STOP_FILES = () => [...runPathFiles().filter((f) => relative(ROOT, f).startsWith('src/run/')), join(ROOT, 'src/agent/qa.js'), join(ROOT, 'src/platform/power.js')];
function stopKinds() {
  const kinds = new Set(Object.keys(STOP_EXIT));
  for (const f of STOP_FILES()) {
    const text = readFileSync(f, 'utf8');
    for (const m of text.matchAll(/kind: '([a-z][a-z-]+)'[^\n]{0,80}\bwhy:/g)) kinds.add(m[1]);
    for (const m of text.matchAll(/stop\('([a-z][a-z-]+)'/g)) kinds.add(m[1]);
  }
  return kinds;
}

test('56d-8: every stop kind on the run path has a row', () => {
  const kinds = stopKinds();
  for (const k of ['gate-plan', 'gate-qa', 'parked', 'needs-you', 'refused', 'interrupted', 'limit', 'breaker', 'fault', 'power', 'baseline', 'max-hours', 'redteam-stale', 'error', 'gate-proofs']) assert.ok(kinds.has(k), `the scan found ${k}`);
  const rowKinds = new Set(EXITS.map((r) => r.match.kind));
  for (const k of kinds) assert.ok(rowKinds.has(k) || NOT_RUN_STOP_KINDS[k], `stop kind ${k} has no row`);
});

test('56d-8: every run stop reason has a kind with a row', () => {
  const reasons = {
    'max-hours': { kind: 'max-hours' }, 'redteam-stale': { kind: 'redteam-stale' }, breaker: { kind: 'breaker' }, 'usage-week': { kind: 'limit', code: 'usage-week' },
    interrupted: { kind: 'interrupted' }, limit: { kind: 'limit' }, fault: { kind: 'fault' }, power: { kind: 'power' }, error: { kind: 'error' }, refused: { kind: 'refused', code: 'dirty-tree' },
  };
  for (const [reason, stop] of Object.entries(reasons)) {
    assert.equal(stopReasonOf(stop), reason);
    assert.ok(exitOf(stop), `stop reason ${reason}`);
  }
  // nothing-ready is a run that found nothing to do: no stop at all.
  assert.equal(stopReasonOf(null), 'nothing-ready');
});

test('56d-8: every step outcome afterStep turns into a stop has a row (a step prefix row, or the park reason)', () => {
  const outcomes = ['blocked', 'agent-failed', 'refused', 'needs-you', 'error', 'red-failed', 'incomplete', 'app-down', 'bad-verdict', 'cant-tell', 'gate-failed', 'failed', 'something-new'];
  for (const step of ['plan', 'build', 'recheck', 'fix', 'e2e', 'review', 'qa', 'proofs', 'ship', 'rebase', 'land']) {
    for (const o of outcomes) {
      const a = afterStep(step, { outcome: o, why: 'w' }, 'T-1');
      if (!a.stop) continue;
      const row = exitOf(a.stop);
      assert.ok(row, `${step} ${o} → ${JSON.stringify(a.stop.kind)} ${stopCode(a.stop)}`);
      assert.notEqual(row.match.code, undefined, `${step} ${o}: a row of its own, not only the kind's`);
    }
  }
  assert.equal(exitOf(afterStep('build', { outcome: 'parked', park_reason: 'scope' }, 'T-1').stop).match.code, 'scope');
  assert.equal(exitOf(afterStep('fix', { outcome: 'bad-plan' }, 'T-1').stop).match.code, 'bad-plan');
  assert.equal(exitOf(afterStep('plan', { outcome: 'waiting', gate: { why: [] } }, 'T-1').stop).match.kind, 'gate-plan');
});

test('56d-8: nextStep\'s own stops each carry a code with a row', () => {
  const src = readFileSync(join(ROOT, 'src/run/drive.js'), 'utf8');
  const body = src.slice(src.indexOf('export function nextStep'), src.indexOf('// Keeps the Mac awake'));
  const stops = [...body.matchAll(/stop: \{ kind: '([a-z-]+)'(?:, code: ([^,]+),)?/g)];
  assert.ok(stops.length >= 7, `found ${stops.length}`);
  for (const m of stops) {
    assert.ok(m[2], `a nextStep stop without a code: ${m[0]}`);
    // A literal code as it is; a template's fixed start with any outcome; a park's reason.
    const lit = /^'([a-z-]+)'$/.exec(m[2])?.[1];
    const tpl = /^`([a-z-]+)\$\{/.exec(m[2])?.[1];
    const stop = { kind: m[1], code: lit ?? (tpl ? `${tpl}x` : 'disputed') };
    assert.ok(exitOf(stop), `${m[0]}: no row`);
  }
});

test('56d-8: every code thrown on the run path is in the map or on the reasoned not-a-stop list', () => {
  const codes = runPathCodes();
  assert.ok(codes.size > 100, `the scan read ${codes.size} codes`);
  const mapped = new Set(EXITS.filter((r) => r.match.kind === 'refused').map((r) => r.match.code));
  const missing = [...codes.keys()].filter((c) => !mapped.has(c) && !notAStop(c));
  assert.deepEqual(missing, [], `codes with no row and no reason: ${missing.map((c) => `${c} (${codes.get(c).join(', ')})`).join('; ')}`);
  for (const f of NOT_A_STOP) assert.ok(f.reason.length > 20, 'each family says why');
});

test('56d-7: the stop line says whose it is and the exact command; MIRAI\'s names the level', () => {
  const mine = exitLine({ kind: 'needs-you', code: 'build-blocked' }, 'SAMPLE-1');
  assert.match(mine, /^MIRAI's: it tries a fresh try/);
  assert.match(mine, /mirai run SAMPLE-1/);
  assert.match(exitLine({ kind: 'needs-you', code: 'build-blocked' }, 'SAMPLE-1', { level: 0 }), /clean rebuild/);
  assert.match(exitLine({ kind: 'needs-you', code: 'build-blocked' }, 'SAMPLE-1', { level: 1, replanUsed: true }), /a park/, 'a used re-plan is skipped');
  assert.equal(exitLine({ kind: 'parked', park_reason: 'qa-blocked' }, 'SAMPLE-1'), 'yours: mirai unpark SAMPLE-1 --retry, or mirai unpark SAMPLE-1 --drop');
  assert.equal(exitLine({ kind: 'refused', code: 'dirty-tree' }, 'SAMPLE-1'), 'yours: mirai discard SAMPLE-1');
  // A refusal with no row of its own: its own hint.
  assert.equal(exitLine({ kind: 'refused', code: 'bad-path', next: 'fix the path' }, 'S-1'), 'yours: fix the path');
  assert.equal(nextLevel(['fresh', 'clean-rebuild', 'replan-clean', 'park'], 1, { replanUsed: true }), 3);
  assert.equal(nextLevel(['fresh', 'park'], 1), null);
});

test('56d-7: A.4\'s never-escalated stops are yours', () => {
  for (const stop of [{ kind: 'gate-plan' }, { kind: 'gate-qa' }, { kind: 'parked', park_reason: 'cap' }, { kind: 'limit', code: 'usage-week' }, { kind: 'redteam-stale', code: 'redteam-stale' }, { kind: 'refused', code: 'gh-auth' }, { kind: 'refused', code: 'dirty-tree' }, { kind: 'refused', code: 'remote-moved' }]) {
    assert.equal(exitOf(stop).owner, 'you', JSON.stringify(stop));
  }
  assert.equal(relative(ROOT, join(ROOT, 'src/run/exits.js')), 'src/run/exits.js');
});

// Unit 57 (57-55, F191): QA that never opened a screen.
test('57-55: qa-no-screen-evidence: MIRAI\'s, fresh then park, taken at once on its first sighting', async () => {
  const { exitOf, settleStop } = await import('../../src/run/exits.js');
  const { openStore } = await import('../../src/store/home.js');
  const { approvedTicket } = await import('../proofs/fixture.js');
  const stop = { kind: 'needs-you', code: 'qa-no-screen-evidence', step: 'qa', why: 'qa of PMT-31: no-screen-evidence', next: 'x' };
  const row = exitOf(stop);
  assert.equal(row.owner, 'mirai');
  assert.deepEqual([...row.ladder], ['fresh', 'park']);
  assert.equal(row.atOnce, true);
  assert.equal(exitOf({ ...stop, code: 'qa-other' }).atOnce, undefined, 'the other QA stops wait for a repeat');
  const f = await approvedTicket();
  const logs = [];
  const r = settleStop({ store: openStore(f.io), ticket: 'PMT-31', stop, log: (l) => logs.push(l) });
  assert.deepEqual(r, { go: true, level: 'fresh' });
  assert.deepEqual(logs.map((l) => [l.event, l.code, l.level, l.to]), [['stop_escalated', 'qa-no-screen-evidence', 'fresh', 'qa']]);
});
