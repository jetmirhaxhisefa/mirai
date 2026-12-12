import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { signObject } from '../../src/sign/sign.js';
import { loadSigner } from '../../src/sign/signer.js';
import { resultContext } from '../../src/tests/run.js';
import { traceLines, traceTicketIn } from '../../src/trace/item.js';
import { snapshot } from '../../src/trust/snapshot.js';
import { CASES, passed } from '../proofs/fixture.js';
import { needsTest } from '../helpers/needs.js';

// passed() runs MIRAI's gate in an agent launch: its scratch folder is macOS's /private/tmp.
const launchTest = needsTest('macos', 'an agent launch: its scratch folder is macOS\'s /private/tmp (src/launch/strict.js; P01)');

// Unit 54 (54-40, F125): since 53 a ticket's head is the commit that adds its proofs (records
// only); the gate ran on the code commit below it. `mirai trace` at such a head read "no gate run".

// A kept, signed gate result for `head` on the ticket's branch, as `mirai gate record` leaves it.
function keepGateResult(f, { name, cases, id, head, branch }) {
  const dir = join(f.store.dir, 'tests', id);
  mkdirSync(dir, { recursive: true });
  const text = `${JSON.stringify({ schema_version: 1, cases })}\n`;
  writeFileSync(join(dir, 'cases.json'), text);
  const result = { schema_version: 1, id, name, kind: 'level', outcome: 'pass', by: 'you', cases_sha256: createHash('sha256').update(text).digest('hex'), gate: { branch, head } };
  mkdirSync(join(f.store.dir, 'tests', 'gate'), { recursive: true });
  writeFileSync(join(f.store.dir, 'tests', 'gate', `${id}.json`), `${JSON.stringify(signObject(result, loadSigner(f.env, f.store), { context: resultContext(f.store.repoId) }), null, 2)}\n`);
}

launchTest('54-40 (F125): a proofs commit as head → the trace of its code commit\'s gate run, said so; a code commit on top → no gate run', async () => {
  const f = await passed();
  const branch = f.git('rev-parse', '--abbrev-ref', 'HEAD');
  const code = f.git('rev-parse', 'HEAD');
  keepGateResult(f, { name: 'unit', cases: CASES.unit, id: 't-20261211-120000-aaaaaa', head: code, branch });
  // The proofs commit: records only.
  mkdirSync(join(f.root, '.mirai', 'records', 'PMT-31'), { recursive: true });
  writeFileSync(join(f.root, '.mirai', 'records', 'PMT-31', 'gate-1.json'), '{}\n');
  f.git('add', '-A');
  f.git('commit', '-qm', 'proofs');
  const head = f.git('rev-parse', 'HEAD');
  const t = traceTicketIn({ store: f.store, trust: snapshot(f.io), ticket: 'PMT-31' });
  assert.equal(t.gate_run, true, 'not "no gate run"');
  assert.equal(t.head, head);
  assert.equal(t.gate_head, code);
  assert.ok(t.links.some((l) => l.state === 'pass'), JSON.stringify(t.links));
  const lines = traceLines(t).join('\n');
  assert.match(lines, new RegExp(`note: trace: from the gate run at ${code.slice(0, 12)} \\(the proofs commit adds records only\\)`));
  assert.doesNotMatch(lines, /no gate run/);
  // A commit that changes code after the gate run: nothing to fall back on.
  writeFileSync(join(f.root, 'later.txt'), 'x\n');
  f.git('add', '-A');
  f.git('commit', '-qm', 'code after the gate');
  const t2 = traceTicketIn({ store: f.store, trust: snapshot(f.io), ticket: 'PMT-31' });
  assert.equal(t2.gate_run, false);
  assert.match(t2.note, /no gate run/);
});
