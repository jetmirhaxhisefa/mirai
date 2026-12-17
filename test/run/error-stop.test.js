import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { EXIT } from '../../src/cli/exit-codes.js';
import { driveTicket, errorFields, errorStop, STEPS } from '../../src/run/drive.js';
import { driveQueue, stopReasonOf } from '../../src/run/queue.js';
import { runEndedLine, stopNext, STOP_WORDS } from '../../src/run/notify-text.js';
import { reasonOfFinished } from '../../src/reports/model.js';
import { openStore } from '../../src/store/home.js';
import { readRunLog } from '../../src/store/run-log.js';
import { readRunState, resumeRun } from '../../src/store/run.js';
import { loadSigner } from '../../src/sign/signer.js';
import { readTicketStatus } from '../../src/store/tickets.js';
import { approvedTicket, passed, tty } from '../proofs/fixture.js';
import { needsTest } from '../helpers/needs.js';

// Unit 56b (B2): an unexpected throw in a run ends it `stopped`, stop reason `error`, with the report
// saved and the run-ended notification sent; the run log keeps only a plain code and where.

const launchTest = needsTest('macos', 'an agent launch: its scratch folder is macOS\'s /private/tmp (src/launch/strict.js; P01)');

const MACHINE = { power: () => ({ source: 'ac', percent: 100 }), wake: () => null, recheck: async () => ({ ok: true, line: 'ok' }), caffeinate: () => ({ stop: () => {} }) };
const fake = () => {
  let clock = new Date('2026-12-17T10:00:00Z').getTime();
  return { now: () => new Date(clock), sleep: async (ms) => { clock += ms; } };
};
const GO = () => ({ go: true });
const listSource = (keys) => ({ next: ({ exclude }) => {
  const k = keys.find((t) => !exclude.has(t));
  return k ? { ticket: k, why: 'named' } : null;
} });
const SECRET = 'sk-ant-oat01-SHOULD-NEVER-BE-LOGGED /Users/someone/secret/path';

async function twoTickets() {
  const f = await approvedTicket();
  const doc = readFileSync(join(f.root, 'docs/mirai/tickets/PMT-31.md'), 'utf8');
  writeFileSync(join(f.root, 'docs/mirai/tickets/PMT-32.md'), doc.replaceAll('PMT-31', 'PMT-32'));
  f.git('add', '-A');
  f.git('commit', '-qm', 'one more ticket');
  assert.equal((await tty(['approve', 'PMT-32', '--file', 'docs/mirai/tickets/PMT-32.md'], f.io, ['a', 'PMT-32'])).code, EXIT.OK);
  return f;
}

// A queue run with stand-in steps, a stand-in report saver and notifier that record their order.
async function queue(f, { runPlan, next = listSource(['PMT-31', 'PMT-32']).next } = {}) {
  const order = [];
  const sent = [];
  const said = [];
  const steps = { ...STEPS, probeUsage: null, runPlan, writeRunReport: async () => { order.push('report'); return { link: null }; } };
  // Opened before the run: a test that breaks the config can still read the store after it.
  const store = openStore(f.io);
  const r = await driveQueue({ cwd: f.root, env: f.env, next, queue: { names: ['PMT-31', 'PMT-32'] }, steps, preflight: null, usage: GO, notify: (e) => { order.push(`notify:${e.event}`); sent.push(e); }, onEvent: (e) => said.push(e), ...MACHINE, ...fake() });
  const lines = readRunLog(store, r.runId).lines;
  return { r, store, order, sent, said, lines, fin: lines.filter((l) => l.event === 'run_finished').at(-1), raw: JSON.stringify(lines) };
}

// A config that no longer parses, committed to the integration branch.
function breakConfig(f) {
  const path = join(f.root, '.mirai/config.toml');
  writeFileSync(path, `${readFileSync(path, 'utf8')}\n[[[ not toml\n`);
  f.git('commit', '-qam', 'a broken config');
}

test('56b-5: the words, the stop reason and the run log fields', () => {
  assert.equal(STOP_WORDS.error, 'run stopped: an unexpected error');
  assert.equal(stopNext('error', 'PMT-31'), 'mirai show PMT-31, then mirai resume');
  assert.equal(stopNext('error', null), 'mirai resume');
  assert.equal(stopNext('error', '../etc'), 'mirai resume', 'never anything but a key');
  assert.equal(runEndedLine({ reason: 'error', ticket: 'PMT-31' }), 'MIRAI: run stopped: an unexpected error. mirai show PMT-31, then mirai resume');
  assert.equal(stopReasonOf({ kind: 'error' }), 'error');
  assert.equal(reasonOfFinished({ stop_code: 'unexpected-error' }), 'error');
  const s = errorStop(Object.assign(new Error(SECRET), { code: 'git-failed' }), 'branch-switch', 'PMT-31');
  assert.deepEqual(s, { kind: 'error', code: 'unexpected-error', why: 'run stopped: an unexpected error', next: 'mirai show PMT-31, then mirai resume', error_where: 'branch-switch', error_code: 'git-failed', ticket: 'PMT-31' });
  // A code that isn't a plain word is left out; an unknown place is the queue.
  assert.deepEqual(errorFields(errorStop(Object.assign(new Error('x'), { code: 'ENOENT' }), 'somewhere')), { error_where: 'queue' });
  assert.deepEqual(errorFields({ kind: 'refused' }), {});
});

test('56b-3: a throw from a ticket\'s steps ends the queue run stopped (error), saves the report, then notifies once; no message in the run log; resume continues the ticket', async () => {
  const g = await twoTickets();
  // The stand-in step returns nothing: the steps' own code throws a TypeError reading it.
  const t = await queue(g, { runPlan: async () => null });
  assert.equal(t.r.outcome, 'stopped');
  assert.equal(t.r.stopReason, 'error');
  assert.equal(t.r.stop.kind, 'error');
  assert.equal(t.r.stop.ticket, 'PMT-31');
  assert.equal(readRunState(openStore(g.io)).state, 'stopped');
  assert.equal(readRunState(openStore(g.io)).ticket, 'PMT-31');
  assert.equal(t.fin.stop_reason, 'error');
  assert.equal(t.fin.stop_code, 'unexpected-error');
  assert.equal(t.fin.error_where, 'queue');
  assert.equal(t.fin.error_code, undefined, 'a TypeError has no plain code');
  assert.deepEqual(t.order, ['report', 'notify:run-ended'], 'the report first, then one notification');
  const end = t.sent.find((e) => e.event === 'run-ended');
  assert.equal(end.reason, 'error');
  assert.equal(runEndedLine({ ...end, ticket: end.stop?.ticket }), 'MIRAI: run stopped: an unexpected error. mirai show PMT-31, then mirai resume');
  assert.doesNotMatch(t.raw, /Cannot read|null/i, 'no message in the run log');
  // The message is said in the run's terminal only.
  assert.ok(t.said.some((e) => e.type === 'paused' && /an unexpected error \(queue, PMT-31\)/.test(e.line)));
  // The ticket keeps its state; the second ticket was never touched.
  assert.equal(readTicketStatus(openStore(g.io), 'PMT-31').status.state, 'ready-for-dev');
  assert.deepEqual(Object.keys(t.r.tickets), ['PMT-31']);
});

test('56b-3: a throw in the pick ends the run the same way, with the error\'s plain code', async () => {
  const f = await twoTickets();
  let n = 0;
  const next = (o) => {
    if (n++ === 1) throw Object.assign(new Error(SECRET), { code: 'pick-broke' });
    return listSource(['PMT-31', 'PMT-32']).next(o);
  };
  const q = await queue(f, { runPlan: async () => ({ outcome: 'waiting', path: null }), next });
  assert.equal(q.r.outcome, 'stopped');
  assert.equal(q.r.stopReason, 'error');
  assert.deepEqual([q.fin.stop_reason, q.fin.stop_code, q.fin.error_where, q.fin.error_code], ['error', 'unexpected-error', 'queue', 'pick-broke']);
  assert.ok(!q.raw.includes('SHOULD-NEVER'), 'nothing secret in the run log');
  assert.ok(!q.raw.includes('/Users/someone'), 'no path in the run log');
  // 56's order: the report before each notification (the waits one too).
  assert.deepEqual(q.order, ['report', 'notify:waits', 'report', 'notify:run-ended']);
  assert.equal(q.order.filter((x) => x === 'notify:run-ended').length, 1);
  assert.ok(q.order.indexOf('report') < q.order.indexOf('notify:run-ended'));
  // PMT-31 waits at its gate, as before the throw.
  assert.equal(q.r.tickets['PMT-31'].stop.kind, 'gate-plan');
});

test('56b-4: a broken config committed between steps: the queue stops (error, next-step); fixed, mirai resume continues the same ticket', async () => {
  const f = await twoTickets();
  let plans = 0;
  const runPlan = async () => {
    plans += 1;
    if (plans === 1) {
      breakConfig(f);
      return { outcome: 'auto-approved' };
    }
    return { outcome: 'waiting', path: null };
  };
  const q = await queue(f, { runPlan });
  assert.equal(q.r.stopReason, 'error');
  assert.deepEqual([q.fin.stop_reason, q.fin.stop_code, q.fin.error_where], ['error', 'unexpected-error', 'next-step']);
  assert.equal(q.r.stop.ticket, 'PMT-31');
  assert.deepEqual(q.order, ['report', 'notify:run-ended']);
  assert.equal(readRunState(q.store).state, 'stopped');
  assert.ok(!q.raw.includes('expected a key'), 'no message in the run log');
  // Fixed on the integration branch; resume continues PMT-31 from where it was.
  f.git('revert', '--no-edit', 'HEAD');
  const store = openStore(f.io);
  const runId = q.r.runId;
  const sent = [];
  const r2 = await driveQueue({ cwd: f.root, env: f.env, next: listSource(['PMT-31', 'PMT-32']).next, queue: { names: ['PMT-31', 'PMT-32'] }, steps: { ...STEPS, probeUsage: null, writeRunReport: null, runPlan }, preflight: null, usage: GO, notify: (e) => sent.push(e), resume: { runId, move: (st) => resumeRun(st, { runId, via: 'terminal', signer: loadSigner(f.env, st) }) }, ...MACHINE, ...fake() });
  assert.equal(r2.runId, runId);
  assert.deepEqual(Object.keys(r2.tickets).slice(0, 1), ['PMT-31'], 'the same ticket first');
  assert.equal(r2.tickets['PMT-31'].stop.kind, 'gate-plan', JSON.stringify(r2.tickets['PMT-31']) + JSON.stringify(r2.notes));
  assert.equal(readRunState(store).state, 'finished');
});

test('56b-4: driveTicket: a broken config between steps ends the one-ticket run stopped (error, next-step), with its report', async () => {
  const f = await approvedTicket();
  const store = openStore(f.io);
  let saved = 0;
  const said = [];
  const steps = { ...STEPS, probeUsage: null, writeRunReport: async () => { saved += 1; return null; }, runPlan: async () => { breakConfig(f); return { outcome: 'auto-approved' }; } };
  const r = await driveTicket({ cwd: f.root, env: f.env, ticket: 'PMT-31', steps, preflight: null, onEvent: (e) => said.push(e), ...MACHINE, ...fake() });
  assert.equal(r.outcome, 'stopped');
  assert.equal(r.stop.kind, 'error');
  assert.equal(r.stop.why, 'run stopped: an unexpected error');
  assert.equal(r.stop.next, 'mirai show PMT-31, then mirai resume');
  const { runStateWords } = await import('../../src/run/end-report.js');
  assert.deepEqual(runStateWords(r, 'PMT-31'), { outcome: 'stopped', state: 'stopped: an unexpected error' });
  assert.equal(saved, 1);
  const fin = readRunLog(store, r.runId).lines.find((l) => l.event === 'run_finished');
  assert.deepEqual([fin.stop_code, fin.error_where], ['unexpected-error', 'next-step']);
  assert.equal(reasonOfFinished(fin), 'error');
  assert.equal(readRunState(store).state, 'stopped');
  assert.ok(said.some((e) => e.type === 'paused' && /an unexpected error \(next-step, PMT-31\)/.test(e.line)));
});

launchTest('56b-4: a branch switch that fails ends the run stopped (error, branch-switch), for driveTicket and the queue', async () => {
  for (const how of ['ticket', 'queue']) {
    const f = await passed({ reviewed: false });
    // The ticket is in-review on its branch. A stand-in review leaves the checkout on main with
    // another git holding the index, and passes; the next step's switch back can't happen.
    let reviews = 0;
    const runReview = async () => {
      reviews += 1;
      f.git('switch', '-q', 'main');
      writeFileSync(join(f.root, '.git', 'index.lock'), '');
      return { outcome: 'pass', launch: { outcome: 'ok' } };
    };
    const steps = { ...STEPS, probeUsage: null, writeRunReport: async () => null, runReview };
    const r = how === 'ticket'
      ? await driveTicket({ cwd: f.root, env: f.env, ticket: 'PMT-31', steps, preflight: null, ...MACHINE, ...fake() })
      : await driveQueue({ cwd: f.root, env: f.env, next: listSource(['PMT-31']).next, queue: { names: ['PMT-31'] }, steps, preflight: null, usage: GO, ...MACHINE, ...fake() });
    rmSync(join(f.root, '.git', 'index.lock'), { force: true });
    assert.equal(reviews, 1, how);
    assert.equal(r.outcome, 'stopped', how);
    assert.equal(r.stop.kind, 'error', how);
    const fin = readRunLog(openStore(f.io), r.runId).lines.find((l) => l.event === 'run_finished');
    assert.deepEqual([fin.stop_code, fin.error_where, fin.error_code], ['unexpected-error', 'branch-switch', 'git-failed'], how);
    assert.equal(readTicketStatus(openStore(f.io), 'PMT-31').status.state, 'in-review', `${how}: the ticket keeps its state`);
  }
});
