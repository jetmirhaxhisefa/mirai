import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { EXIT } from '../../src/cli/exit-codes.js';
import { runPlanText } from '../../src/run/run-plan.js';
import { openStore } from '../../src/store/home.js';
import { approvedTicket, tty } from '../proofs/fixture.js';

// Unit 55 (55-7): mirai run --plan prints what a run would do and starts nothing: no write to the
// store or the host, no launch.

const treeHash = (dir) => {
  const h = createHash('sha256');
  const walk = (d) => {
    if (!existsSync(d)) return;
    for (const n of readdirSync(d).sort()) {
      const p = join(d, n);
      // The trust root's record (trust.json) is refreshed by every MIRAI command when the integration
      // branch moved, status and show included: not a run's write. Its lock file is empty.
      if (n === 'trust.json' || n === 'trust.lock') continue;
      if (statSync(p).isDirectory()) walk(p);
      else h.update(`${p}\0`).update(readFileSync(p));
    }
  };
  walk(dir);
  return h.digest('hex');
};

test('55-7: the output for a seeded project; the store\'s bytes unchanged; no launch; unapproved tickets named', async () => {
  const f = await approvedTicket();
  // A second ticket, not approved yet.
  const doc = readFileSync(join(f.root, 'docs/mirai/tickets/PMT-31.md'), 'utf8');
  writeFileSync(join(f.root, 'docs/mirai/tickets/PMT-32.md'), doc.replaceAll('PMT-31', 'PMT-32'));
  f.git('add', '-A');
  f.git('commit', '-qm', 'another ticket');
  const store = openStore(f.io);
  const before = treeHash(store.dir);
  let checked = null;
  const checks = async (o) => { checked = o; return [{ id: 'redteam', title: 'Red team', night: true, state: 'ok', detail: 'green for the current versions' }, { id: 'docker-disk', title: 'Docker', night: true, state: 'red', detail: 'Docker didn\'t answer', fix: 'start Docker Desktop' }]; };
  const r = await runPlanText({ store, cwd: f.root, env: f.env, all: true, checks, usage: () => ({ go: true, numbers: { week_used: 31, reserve: 40 } }) });
  assert.equal(checked.mode, 'night', 'runChecks in night mode, not doctorNight (no smoke launch, no doctor_night line)');
  assert.match(r.text, /^mirai run --all: what it would do \(nothing starts\)/);
  assert.match(r.text, /→ PMT-31 \(lone, ready-for-dev, next: plan\): plan not made yet: waits for you \(supervised\)/);
  assert.match(r.text, /PMT-32 \(lone, draft\): not approved yet/);
  assert.match(r.text, /tickets you haven't approved yet: PMT-32: approve them now or the run skips them/);
  assert.match(r.text, /autonomy: off: /);
  assert.match(r.text, /Docker/);
  assert.equal(treeHash(store.dir), before, 'nothing written to the store');
});

test('55-7, 55-41: the CLI form starts nothing and needs no terminal', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  const before = treeHash(store.dir);
  const r = await tty(['run', '--plan', 'PMT-31'], f.io, [], { runChecks: async () => [] });
  assert.ok([EXIT.OK, EXIT.BLOCKED].includes(r.code), r.err);
  assert.match(r.out, /mirai run PMT-31: what it would do/);
  assert.equal(treeHash(store.dir), before);
});

test('55-1: a mistyped name refuses the run before anything starts', async () => {
  const f = await approvedTicket();
  const r = await tty(['run', 'PMT-31', 'PMT-99'], f.io, []);
  assert.notEqual(r.code, EXIT.OK);
  assert.match(r.err, /PMT-99/);
  const { readRunState } = await import('../../src/store/run.js');
  assert.equal(readRunState(openStore(f.io)), null);
});

test('55-6, 55-45 (R3): --plan shows the machine key the start would refuse on, without refusing', async () => {
  const f = await approvedTicket();
  const p = join(f.root, '.mirai', 'config.toml');
  writeFileSync(p, `autonomous_allowed = true\n${readFileSync(p, 'utf8')}`);
  f.git('add', '-A');
  f.git('commit', '-qm', 'autonomous_allowed = true');
  writeFileSync(join(f.home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "Test Author"\nauthor_email = "author@example.com"\n[autonomy]\non = true\n', { mode: 0o600 });
  assert.equal((await tty(['autonomous', 'on'], f.io, ['autonomous'])).code, EXIT.OK);
  const store = openStore(f.io);
  const before = treeHash(store.dir);
  const r = await runPlanText({ store, cwd: f.root, env: f.env, names: ['PMT-31'], checks: async () => [], usage: () => ({ go: true, numbers: {} }) });
  assert.match(r.text, /autonomy: on/);
  assert.match(r.text, /RED: Machine key: autonomy is on, and an automatic plan approval is signed with the machine key only, which isn't ready here \(fix: mirai key new --machine/);
  assert.match(r.text, /→ mirai run would refuse to start: Machine key/);
  assert.equal(treeHash(store.dir), before);
});
