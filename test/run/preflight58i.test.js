import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { alwaysWait } from '../../src/agent/always-wait.js';
import { planPath } from '../../src/agent/plan.js';
import { readRunState } from '../../src/store/run.js';
import { epicPreflight, epicPreflightText } from '../../src/run/epic-preflight.js';
import { TICKET } from '../../src/status/machines.js';
import { move } from '../../src/status/move.js';
import { readRunLog } from '../../src/store/run-log.js';
import { readTicketStatus, writeTicketStatus } from '../../src/store/tickets.js';
import { approveAll, approvePlan, bkt60, planFor, runBkt60 } from '../helpers/bkt60.js';

// Unit 58i (58i-16, Jet's A 2026-12-22, after BKT-61's QA park: three criteria needed a MySQL
// migration QA command that Kai's plan had declared in "QA needs"; the gate only warned and the build
// ran for an hour). `mirai run <epic>` checks every ticket not built yet first, and a ticket whose
// QA need has no command waits `needs-setup` (a ticket-scope wait) instead of building.

const NEED = '| AC-{T}.1 | a migrated MySQL schema with two teams | `qa-mysql-migrate` |';
const withNeed = (t) => planFor(t).replace('| none | QA checks both criteria with the app\'s screens | |', NEED.replace('{T}', t));
const TWO = ['BKT-66', 'BKT-76'];

const readRunLogId = (store) => readRunState(store)?.run_id;

// BKT-66 and BKT-76 were planned earlier, their plans approved, each needing qa-mysql-migrate.
async function fixture() {
  const f = await bkt60();
  for (const t of TWO) {
    writeFileSync(planPath(f.store, t), withNeed(t));
    const cur = readTicketStatus(f.store, t).status;
    move(TICKET, 'ready-for-dev', 'in-progress', { by: 'script', item: t });
    writeTicketStatus(f.store, { ticket: t, state: 'in-progress' }, { expectSeq: cur.seq });
    approvePlan(f, t);
  }
  return f;
}

const addCommand = (f) => {
  const path = join(f.root, '.mirai', 'config.toml');
  writeFileSync(path, `${readFileSync(path, 'utf8')}\n[[testing.levels]]\nname = "qa-mysql-migrate"\ncommand = ["php", "artisan", "migrate:fresh", "--seed"]\nservice = "app"\nqa_command = true\npurpose = "a migrated MySQL schema with two teams"\n`);
  f.git('add', '-A');
  f.git('commit', '-qm', 'the QA command for the MySQL migration');
};

test('58i-16: the epic preflight lists both tickets up front, grouped by what you do', async () => {
  const f = await fixture();
  const p = epicPreflight({ cwd: f.root, env: f.env, names: ['BKT-60'] });
  assert.deepEqual(p.qaMissing.map((x) => [x.ticket, x.name]), [['BKT-66', 'qa-mysql-migrate'], ['BKT-76', 'qa-mysql-migrate']]);
  const text = epicPreflightText(p);
  assert.match(text, /add these QA commands \(.*in an existing compose service no red team is needed\):\n {2}qa-mysql-migrate \(BKT-66, BKT-76\)/);
  assert.doesNotMatch(text, /then one red team/);
  assert.match(text, /BKT-66 and BKT-76 wait \(needs-setup\) until then; the others run/);
});

test('58i-16: those two wait needs-setup, the others run; adding the command lets them run without a park', { timeout: 600_000 }, async () => {
  const f = await fixture();
  let added = false;
  const you = (ctx) => {
    approveAll(ctx);
    if (added || ctx.state !== 'waiting') return;
    const logged = JSON.stringify(readRunLog(ctx.store, readRunLogId(ctx.store)).lines.filter((l) => TWO.includes(l.item)));
    if (TWO.every((t) => logged.includes(t)) && logged.includes('needs-setup')) {
      for (const t of TWO) assert.equal(readTicketStatus(ctx.store, t).status.state, 'in-progress', `${t} waits, not parked`);
      addCommand(f);
      added = true;
    }
  };
  const { seen } = await runBkt60(f, { you });
  assert.ok(added, 'both waited needs-setup');
  for (const t of TWO) assert.equal(seen.build.filter((x) => x === t).length, 1, `${t} built once, after the command`);
  for (const t of ['BKT-62', 'BKT-64', 'BKT-72']) assert.ok(seen.build.includes(t), `${t} ran meanwhile`);
  for (const t of TWO) assert.notEqual(readTicketStatus(f.store, t).status.state, 'blocked', `${t} never parked`);
});

test('58i-16: the plan gate stops on a missing QA command (the always-wait list), not a warning', () => {
  const text = withNeed('BKT-66');
  assert.ok(alwaysWait(text, { qaCommands: [] }).some((w) => w.code === 'qa-command-missing' && /qa-mysql-migrate/.test(w.why)));
  assert.ok(!alwaysWait(text, { qaCommands: ['qa-mysql-migrate'] }).some((w) => w.code === 'qa-command-missing'));
  assert.ok(!alwaysWait(planFor('BKT-66'), { qaCommands: [] }).some((w) => w.code === 'qa-command-missing'), 'QA needs: none');
});

// F270 (58i rehearsal dry run, 2026-12-23): the preflight read plans only, so before any plan
// existed (`mirai run <epic>` on a freshly approved epic) it listed nothing, though the tickets'
// own criteria named the missing QA command (`- Evidence: command qa-mysql-migrate`, 58i-15). And a
// plan that left the need out of its QA needs table built anyway, then parked at QA: BKT-61's shape.
// The ticket's evidence lines count as its QA needs, in the preflight and in the build's wait.
const evidenceTicket = (key) => `---\nid: ${key}\ntype: story\ntemplate: story@v4\nepic: BKT-60\nrisk: normal\nafter: [BKT-61]\n---\n# ${key}: the default roles, seeded\n\n## Acceptance criteria\n\n- AC-${key}.1: the seed runs twice on MySQL without duplicates\n  - Given the database seeded once\n  - When the seeders run again\n  - Then each team still has four default roles\n  - Evidence: command qa-mysql-migrate\n- AC-${key}.2: the roles have their permissions\n  - Given a new team\n  - When the seeder runs\n  - Then viewer has only tasks.view\n  - Evidence: test feature:DefaultRolesSeederTest\n`;

async function evidenceFixture() {
  const { approveTicket, KEYS, ticketPathOf } = await import('../helpers/bkt60.js');
  const f = await bkt60({ approve: false });
  writeFileSync(join(f.root, ticketPathOf('BKT-62')), evidenceTicket('BKT-62'));
  f.git('add', '-A');
  f.git('commit', '-qm', 'BKT-62 names its QA command as evidence');
  for (const k of KEYS) approveTicket(f.store, f.signer, k, ticketPathOf(k), readFileSync(join(f.root, ticketPathOf(k))));
  return f;
}

test('F270: before any plan exists, the epic preflight lists a ticket whose evidence names a missing QA command', async () => {
  const f = await evidenceFixture();
  const p = epicPreflight({ cwd: f.root, env: f.env, names: ['BKT-60'] });
  assert.deepEqual(p.qaMissing.map((x) => [x.ticket, x.ac, x.name]), [['BKT-62', 'AC-BKT-62.1', 'qa-mysql-migrate']]);
  assert.match(epicPreflightText(p), /qa-mysql-migrate \(BKT-62\)\n {2}BKT-62 waits \(needs-setup\) until then; the others run/);
  addCommand(f);
  assert.deepEqual(epicPreflight({ cwd: f.root, env: f.env, names: ['BKT-60'] }).qaMissing, [], 'listed no more once the command exists');
});

test('F270: a ticket whose evidence names a missing QA command waits needs-setup, though its approved plan names no QA need', async () => {
  const { nextStep } = await import('../../src/run/drive.js');
  const { snapshot, trustedConfig } = await import('../../src/trust/snapshot.js');
  const { branchKeys } = await import('../../src/sign/keys.js');
  const f = await evidenceFixture();
  writeFileSync(planPath(f.store, 'BKT-62'), planFor('BKT-62'));
  const cur = readTicketStatus(f.store, 'BKT-62').status;
  move(TICKET, 'ready-for-dev', 'in-progress', { by: 'script', item: 'BKT-62' });
  writeTicketStatus(f.store, { ticket: 'BKT-62', state: 'in-progress' }, { expectSeq: cur.seq });
  approvePlan(f, 'BKT-62');
  const at = () => {
    const trust = snapshot({ cwd: f.root, env: f.env });
    return nextStep({ store: f.store, ticket: 'BKT-62', trust, config: trustedConfig(trust), keys: branchKeys(f.store.checkout, f.store.branch, f.store.gitEnv) });
  };
  const n = at();
  assert.equal(n.stop?.code, 'needs-setup', JSON.stringify(n));
  assert.match(n.stop.why, /qa-mysql-migrate/);
  assert.match(n.stop.why, /AC-BKT-62\.1/);
  addCommand(f);
  assert.deepEqual(at(), { step: 'build' });
});
