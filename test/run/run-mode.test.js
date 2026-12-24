import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { runPresetOf } from '../../src/agent/plan.js';
import { runMode } from '../../src/cli/commands/run.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { autonomyOf } from '../../src/run/autonomy.js';
import { driveTicket, STEPS } from '../../src/run/drive.js';
import { driveQueue } from '../../src/run/queue.js';
import { openStore } from '../../src/store/home.js';
import { readJournal } from '../../src/store/journal.js';
import { readRunLog } from '../../src/store/run-log.js';
import { approvedTicket, tty } from '../proofs/fixture.js';

// Unit 58i (58i-8, F241 A): autonomy is a way of running. An epic runs autonomous when your licence
// allows it (--supervised overrides); a ticket, or several, supervised unless --autonomous; --all
// needs --autonomous. The licence: the project's autonomous_allowed and your signed opt-in.

const ON = { on: true, why: 'autonomous (yours; the project allows it)' };
const OFF = { on: false, why: 'you haven\'t opted in here: mirai autonomous on (your terminal, your key)' };

test('58i-8: the four forms: run <epic>, run <ticket>, run t1 t2 --autonomous, --supervised; --autonomous without the licence is refused with what is missing', () => {
  const m = (o) => runMode({ store: null, env: {}, epic: false, autonomous: false, supervised: false, ...o });
  assert.equal(m({ epic: true, licence: ON }).preset, 'autonomous', 'run <epic>: autonomous when licensed');
  assert.equal(m({ epic: true, licence: OFF }).preset, 'supervised', 'run <epic> without the licence: supervised');
  assert.equal(m({ epic: true, supervised: true, licence: ON }).preset, 'supervised', '--supervised overrides');
  assert.equal(m({ licence: ON }).preset, 'supervised', 'run <ticket>: supervised, licensed or not');
  assert.equal(m({ autonomous: true, licence: ON }).preset, 'autonomous', 'run <ticket> --autonomous; run t1 t2 --autonomous');
  const refused = m({ autonomous: true, licence: OFF });
  assert.equal(refused.preset, 'supervised');
  assert.match(refused.refused, /mirai autonomous on/);
});

test('58i-8: mirai run --all needs --autonomous (run --plan --all stays read-only and free); one mode at a time', async () => {
  const f = await approvedTicket();
  const all = await tty(['run', '--all'], f.io, []);
  assert.equal(all.code, EXIT.USAGE);
  assert.match(all.err, /--autonomous/);
  const both = await tty(['run', 'PMT-31', '--autonomous', '--supervised'], f.io, []);
  assert.equal(both.code, EXIT.USAGE);
  assert.match(both.err, /--autonomous or --supervised/);
});

async function licensed() {
  const f = await approvedTicket();
  const p = join(f.root, '.mirai', 'config.toml');
  writeFileSync(p, `autonomous_allowed = true\n${readFileSync(p, 'utf8').replace(/^autonomous_allowed = (true|false)\n/m, '')}`);
  f.git('add', '-A');
  f.git('commit', '-qm', 'autonomous_allowed = true');
  assert.equal((await tty(['autonomous', 'on'], f.io, ['autonomous'])).code, EXIT.OK);
  assert.equal(autonomyOf({ store: openStore(f.io), env: f.env }).on, true, 'the licence holds');
  return f;
}

const MACHINE = { power: () => ({ source: 'ac', percent: 100 }), wake: () => null, recheck: async () => ({ ok: true }), caffeinate: () => ({ stop: () => {} }), preflight: null };

test('58i-8: with the licence, a lone ticket\'s plan step runs supervised (its plan waits); an epic-style queue run is autonomous; --autonomous makes the ticket\'s run autonomous', async () => {
  const f = await licensed();
  const seen = [];
  const steps = { ...STEPS, probeUsage: null, writeRunReport: null, runPlan: async ({ ticket, run }) => { seen.push(runPresetOf(openStore(f.io), run)); return { outcome: 'waiting', path: null }; } };
  await driveTicket({ cwd: f.root, env: f.env, ticket: 'PMT-31', steps, loginCheck: async () => ({ ok: true }), ...MACHINE });
  assert.deepEqual(seen, ['supervised'], 'run <ticket>: the plan waits for you, licence or not');
  await driveTicket({ cwd: f.root, env: f.env, ticket: 'PMT-31', steps, preset: 'autonomous', loginCheck: async () => ({ ok: true }), ...MACHINE });
  assert.equal(seen.at(-1), 'autonomous', 'run <ticket> --autonomous');
  const listed = { next: ({ exclude }) => (exclude.has('PMT-31') ? null : { ticket: 'PMT-31', why: 'named' }) };
  const r = await driveQueue({ cwd: f.root, env: f.env, next: listed.next, queue: { names: ['PMT-31'] }, steps, usage: () => ({ go: true }), ...MACHINE });
  assert.equal(seen.at(-1), 'autonomous', 'run <epic>: autonomous with the licence');
  assert.equal(readRunLog(openStore(f.io), r.runId).lines.find((l) => l.event === 'run_started').preset, 'autonomous');
  await driveQueue({ cwd: f.root, env: f.env, next: listed.next, queue: { names: ['PMT-31'] }, steps, preset: 'supervised', usage: () => ({ go: true }), ...MACHINE });
  assert.equal(seen.at(-1), 'supervised', '--supervised');
  assert.equal(runPresetOf(openStore(f.io), null), 'supervised', 'mirai plan outside a run: supervised');
  void readJournal;
});
