import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';

import { fitInputs } from '../../src/agent/fit.js';
import { planPath } from '../../src/agent/plan.js';
import { qaOutcome, settleInternal } from '../../src/agent/qa.js';
import { nextStep } from '../../src/run/drive.js';
import { epicPreflight } from '../../src/run/epic-preflight.js';
import { routeOf } from '../../src/run/scope.js';
import { branchKeys } from '../../src/sign/keys.js';
import { TICKET } from '../../src/status/machines.js';
import { move } from '../../src/status/move.js';
import { requestStepAside, takeStepAside } from '../../src/store/run.js';
import { readTicketStatus, writeTicketStatus } from '../../src/store/tickets.js';
import { acEvidence } from '../../src/tickets/evidence.js';
import { snapshot, trustedConfig } from '../../src/trust/snapshot.js';
import { approvePlan, bkt60, planFor } from '../helpers/bkt60.js';

// Unit 58i (58i-17, Jet's A 2026-12-22): every real pilot park and stop on BKT-51..BKT-61 (and the
// rehearsals' dead ends) replayed at its own shape with stub agents. Each must now resolve without a
// park, stop with a kind-3 (product question) or kind-4 reason, or stop before the build (58i-16).
// A new pilot park becomes a case here: docs/run.md, "A pilot park becomes a replay case".
//
// Not replayed here (and why): F63 (a re-plan on a built branch can't pass the red check) and F171
// (a wrong red-locked test): the 56c/56d ladder's own tests replay them (test/run/escalate.test.js,
// test/agent/dead-ends.test.js); F174 (no QA proof for an e2e ticket): needs Ivy's E2E step and the
// proofs, fixed in 56b with its own test; F65/F68 (Ivy couldn't log in: the seeded password) and
// F178 (E2E env variables): the app's environment, not MIRAI's flow, so no stub reproduces them;
// F160 (a rebase conflict): it still parks `rebase-conflict` by design (a conflict needs a person,
// one attempt is MIRAI's), neither kind 3 nor 4.

const QA_NEED = (t, ac, name) => planFor(t).replace('| none | QA checks both criteria with the app\'s screens | |', `| AC-${t}.${ac} | ${name === 'qa-clock' ? 'the tests run at another date' : 'a migrated MySQL schema'} | \`${name}\` |`);

async function planned(plans) {
  const f = await bkt60();
  for (const [t, text] of Object.entries(plans)) {
    writeFileSync(planPath(f.store, t), text);
    const cur = readTicketStatus(f.store, t).status;
    move(TICKET, 'ready-for-dev', 'in-progress', { by: 'script', item: t });
    writeTicketStatus(f.store, { ticket: t, state: 'in-progress' }, { expectSeq: cur.seq });
    approvePlan(f, t);
  }
  return f;
}
const stepOf = (f, t) => {
  const trust = snapshot(f.io);
  return nextStep({ store: f.store, ticket: t, trust, config: trustedConfig(trust), keys: branchKeys(f.store.checkout, f.store.branch, f.store.gitEnv) });
};

test('replay F130 (BKT-59: ACs need a moved clock, no QA command, QA parked needs-command): stops before the build, needs-setup, no park', async () => {
  const f = await planned({ 'BKT-66': QA_NEED('BKT-66', 1, 'qa-clock') });
  const n = stepOf(f, 'BKT-66');
  assert.equal(n.stop?.code, 'needs-setup', JSON.stringify(n));
  assert.match(n.stop.why, /qa-clock/);
  const r = routeOf(n.stop);
  assert.deepEqual([r.scope, r.route], ['ticket', 'wait'], 'a wait, never a park');
});

test('replay BKT-61 qa-blocked (.3 .5 .6 needs-command: the MySQL migration level the plan declared): the epic preflight names it before any build', async () => {
  const f = await planned({ 'BKT-66': QA_NEED('BKT-66', 1, 'qa-mysql-migrate') });
  const p = epicPreflight({ cwd: f.root, env: f.env, names: ['BKT-60'] });
  assert.deepEqual(p.qaMissing.map((x) => [x.ticket, x.name]), [['BKT-66', 'qa-mysql-migrate']]);
  assert.equal(stepOf(f, 'BKT-66').stop?.code, 'needs-setup');
});

test('replay BKT-61 qa-blocked (.1 .2 .7 unclear-ac: internal behaviour, the tests that prove it ignored) and F64 (data out of reach): judged from the named tests, pass', () => {
  const ticket = '## Acceptance criteria\n\n- AC-BKT-61.1: A role grants its permissions\n  - Then the permission check allows it\n  - Evidence: test unit:RoleGrantsPermissionTest\n- AC-BKT-61.2: A revoked role grants nothing\n  - Then the check refuses\n  - Evidence: test unit:RevokedRoleTest\n';
  const ev = acEvidence(ticket);
  const verdict = { verdict: 'inconclusive', issues: [], acs: ['AC-BKT-61.1', 'AC-BKT-61.2'].map((ac) => ({ ac, result: 'inconclusive', surface: 'internal', cause: 'unclear-ac', proposal: 'no screen shows it', evidence: [] })) };
  const settled = settleInternal(verdict, ev, { 'AC-BKT-61.1': [{ test: 'unit:RoleGrantsPermissionTest', outcome: 'pass', run: 't-1' }], 'AC-BKT-61.2': [{ test: 'unit:RevokedRoleTest', outcome: 'pass', run: 't-2' }] });
  assert.equal(qaOutcome(settled), 'pass');
});

test('replay F242 / F231 (BKT-61\'s review lens refused at the 32-file cap): 60 files fit, nothing is refused for a count', () => {
  const files = Array.from({ length: 60 }, (_, i) => ({ name: `doc-${i}.md`, text: 'x'.repeat(8 * 1024), rank: 5 }));
  const fit = fitInputs([{ name: 'plan.md', text: 'the plan', required: true }, ...files]);
  assert.ok(Object.keys(fit.inputs).length >= 60);
});

test('replay F127 (BKT-59 stopped at the usage reserve, a new command to go on): a run-wide pause that resumes by itself, no park', () => {
  const r = routeOf({ kind: 'limit', code: 'usage-reserve' });
  assert.deepEqual([r.scope, r.route], ['run', 'pause']);
  assert.match(String(r.resumes ?? r.words ?? ''), /.+/);
});

test('replay F112 (BKT-58 refused while BKT-59\'s run waited: run-open): the waiting run is asked to step aside', async () => {
  const f = await bkt60();
  requestStepAside(f.store, 'r-20261208-100000-aaaa');
  assert.equal(takeStepAside(f.store), 'r-20261208-100000-aaaa');
  assert.equal(takeStepAside(f.store), null, 'asked once');
});
