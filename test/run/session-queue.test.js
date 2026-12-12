import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { recordProofs } from '../../src/proofs/record.js';
import { buildRecordPath } from '../../src/agent/build.js';
import { STEPS } from '../../src/run/drive.js';
import { driveQueue } from '../../src/run/queue.js';
import { createMachineKey, writePublicKeyFile } from '../../src/sign/keys.js';
import { commitOf } from '../../src/store/git.js';
import { openStore } from '../../src/store/home.js';
import { appendEvent } from '../../src/store/journal.js';
import { needsTest } from '../helpers/needs.js';
import { passed, passing, qaPass, qaStep } from '../proofs/fixture.js';

// Unit 55 (55-41, C11): a queue started from your session signs MIRAI's records with the machine
// key, as in your terminal, and goes past the proofs (to the MR here; an epic ticket's land is the
// same step chain, rehearsed for real in R5). Without the machine key it stops before the proofs.

const launchTest = needsTest('macos', 'an agent launch: its scratch folder is macOS\'s /private/tmp (src/launch/strict.js; P01)');
const MR_URL = 'https://github.com/acme/app/pull/7';
async function fakeShip({ cwd, env, ticket }) {
  const store = openStore({ cwd, env });
  const branch = JSON.parse(readFileSync(buildRecordPath(store, ticket), 'utf8')).branch;
  const head = commitOf(store.checkout, `refs/heads/${branch}`, store.gitEnv);
  appendEvent(store, { type: 'pushed', by: 'script', ticket, branch, sha: head, proofs: 'pass' });
  appendEvent(store, { type: 'mr_opened', by: 'script', ticket, head, target: 'main', number: 7, url: MR_URL });
  return { ticket, outcome: 'opened', mr: { number: 7, url: MR_URL }, head, pushed: true, branch };
}
const steps = { ...STEPS, probeUsage: null, writeRunReport: null, recordProofs: (o) => recordProofs({ ...o, run: passing }), runQa: qaStep, shipTicket: fakeShip };
const MACHINE = { recheck: async () => ({ ok: true, line: 'ok' }), power: () => ({ source: 'ac', percent: 100 }), wake: () => null, caffeinate: () => ({ stop: () => {}, note: null }) };
const run = (f) => driveQueue({ cwd: f.root, env: f.env, next: ({ exclude }) => (exclude.has('PMT-31') ? null : { ticket: 'PMT-31', why: 'named' }), queue: { names: ['PMT-31'] }, via: 'session', steps, preflight: null, usage: () => ({ go: true }), ...MACHINE });

launchTest('55-41: a session-started queue without the machine key stops before the proofs; with it, the machine key signs them and the MR opens', async () => {
  const f = await passed();
  qaPass(openStore(f.io));
  const s = await run(f);
  assert.equal(s.tickets['PMT-31'].stop?.kind, 'gate-proofs');
  const m = createMachineKey(f.env);
  writePublicKeyFile(f.root, m.keyId, m.publicPem, { machine: true });
  const here = f.git('branch', '--show-current').trim();
  f.git('switch', '-q', 'main');
  f.git('add', '.mirai/keys');
  f.git('commit', '-qm', 'the machine key');
  f.git('switch', '-q', here);
  const t = await run(f);
  assert.equal(t.tickets['PMT-31'].state, 'finished', JSON.stringify(t.tickets));
  assert.deepEqual(t.steps.map((x) => [x.step, x.outcome]), [['proofs', 'recorded'], ['ship', 'opened']]);
  const store = openStore(f.io);
  const branch = JSON.parse(readFileSync(buildRecordPath(store, 'PMT-31'), 'utf8')).branch;
  const files = f.git('ls-tree', '-r', '--name-only', branch, '.mirai/records/PMT-31').split('\n').filter((x) => /review-r1-|gate-r1-/.test(x));
  for (const p of files) assert.equal(JSON.parse(f.git('show', `${branch}:${p}`)).signature.key_id, m.keyId);
});
