import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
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
import { readTicketStatus, writeTicketStatus } from '../../src/store/tickets.js';
import { approvedTicket, passed, tty } from '../proofs/fixture.js';
import { cutShortPatches } from '../../src/agent/cut-short.js';
import { ConfigError, StoreError } from '../../src/cli/errors.js';
import { wholeRun } from '../../src/run/scope.js';
import { sessionRetry } from '../../src/run/session-retry.js';
import { appendEvent, withSeq } from '../../src/store/journal.js';
import { TrustError } from '../../src/trust/verify.js';
import { approveAll, approvePlan, bkt60, runBkt60, stubSteps } from '../helpers/bkt60.js';
import { needsTest } from '../helpers/needs.js';

// Unit 56b (B2) and F351: an unexpected throw in a ticket's step parks that ticket and the queue goes on.
// One of the config, store, trust, keys or disk, and one outside a ticket's steps, ends the run `stopped`,
// stop reason `error`, with the report saved and the run-ended notification sent; the run log keeps only
// a plain code and where.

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
  assert.match(s.error_at, /^Error error-stop\.test\.js:\d+$/, 'the file and line, no path');
  delete s.error_at;
  assert.deepEqual(s, { kind: 'error', code: 'unexpected-error', why: 'run stopped: an unexpected error', next: 'mirai show PMT-31, then mirai resume', error_where: 'branch-switch', error_code: 'git-failed', ticket: 'PMT-31' });
  // A code that isn't a plain word is left out; an unknown place is the queue.
  assert.deepEqual(errorFields(errorStop(Object.assign(new Error('x'), { code: 'ENOENT' }), 'somewhere')), { error_where: 'queue' });
  assert.deepEqual(errorFields({ kind: 'refused' }), {});
});

const small = (keys = ['BKT-61', 'BKT-62', 'BKT-64']) => bkt60({ keys });
const st = (f, t) => readTicketStatus(f.store, t)?.status;
const crashOf = (f, t) => join(f.store.dir, 'tickets', t, 'crash.txt');
// F351's throw: the journal refuses a value made from one ticket's text; its message holds that text.
const badNote = (f, ticket) => appendEvent(f.store, { type: 'status_written', by: 'script', ticket, note: `two\nlines ${SECRET}` });

test('F351: an unexpected error in one ticket\'s step parks that ticket; the others finish; the end names it; the text and stack only in the store; the session\'s retry builds it', { timeout: 120_000 }, async () => {
  for (const where of ['step', 'next-step']) {
    const f = await small();
    let broken = true;
    const steps = (seen) => {
      const s = stubSteps(f, seen);
      return { ...s, runPlan: async (o) => {
        if (o.ticket !== 'BKT-62' || !broken) return s.runPlan(o);
        writeFileSync(join(f.root, 'half.txt'), 'half a change\n');
        // Its launch wrote it, as a real one's log line says.
        withSeq(f.store, ({ take, runLine }) => runLine(o.run.runId, take(), { item: 'BKT-62', event: 'agent_tools', launch_id: '20261227000000-aaaaaaaa', calls: [{ i: 1, tool: 'Write', target: 'half.txt' }] }));
        if (where === 'step') return badNote(f, 'BKT-62');
        // Not the step itself: MIRAI's own code after it reads its result.
        return null;
      } };
    };
    const seen = { plan: [], build: [] };
    const { r, notified } = await runBkt60(f, { idleWait: false, you: approveAll, extra: { steps: steps(seen) } });
    // BKT-61's plan waits for you, as a high-risk one does: approve it and go on.
    approvePlan(f, 'BKT-61');
    assert.equal(r.outcome, 'finished');
    const second = await runBkt60(f, { idleWait: false, extra: { steps: steps(seen) } });
    assert.equal(second.r.outcome, 'finished', JSON.stringify(second.r.stop));
    assert.deepEqual([st(f, 'BKT-62').state, st(f, 'BKT-62').park_reason], ['blocked', 'unknown'], where);
    assert.ok(['BKT-61', 'BKT-64'].every((t) => seen.build.includes(t)), 'the others were built');
    assert.match(st(f, 'BKT-62').note, /an unexpected error in MIRAI \((plan|step)\); its text is in the store: tickets\/BKT-62\/crash\.txt/);
    const kept = readFileSync(crashOf(f, 'BKT-62'), 'utf8');
    assert.match(kept, where === 'step' ? /status_written[^]*\n {4}at / : /TypeError[^]*\n {4}at /);
    assert.equal(statSync(crashOf(f, 'BKT-62')).mode & 0o777, 0o600);
    const lines = readRunLog(f.store, second.r.runId).lines;
    const fin = lines.find((l) => l.event === 'run_finished');
    assert.match(fin.stop_why, /not finished: .*BKT-62 \(parked\)/);
    assert.equal(lines.find((l) => l.event === 'unknown_probe').result, 'other');
    for (const said of [lines, second.notified, notified, st(f, 'BKT-62')]) assert.doesNotMatch(JSON.stringify(said), /SHOULD-NEVER|status_written:|Cannot read/);
    // Its work is kept and the tree is clean.
    assert.equal(f.git('status', '--porcelain').trim(), '');
    assert.equal(cutShortPatches(f.store, 'BKT-62').length, 1);
    // MIRAI's code is repaired: the keyless retry, then the next run builds it.
    broken = false;
    assert.equal(sessionRetry(f.store, 'BKT-62', { env: f.env }).to, 'ready-for-dev');
    await runBkt60(f, { idleWait: false, extra: { steps: steps(seen) } });
    assert.ok(seen.build.includes('BKT-62'), where);
  }
});

test('the same unexpected error on the next ticket stops the run: the first is parked, the second keeps its state', { timeout: 120_000 }, async () => {
  const f = await twoTickets();
  const t = await queue(f, { runPlan: async () => null });
  assert.deepEqual([t.r.outcome, t.r.stopReason], ['stopped', 'paused-out']);
  assert.deepEqual([t.fin.stop_reason, t.fin.stop_code, t.fin.stop_scope], ['paused-out', 'unexpected-error', 'unknown']);
  const store = openStore(f.io);
  assert.equal(readTicketStatus(store, 'PMT-31').status.park_reason, 'unknown');
  assert.equal(readTicketStatus(store, 'PMT-32').status.state, 'ready-for-dev');
  assert.deepEqual(t.lines.filter((l) => l.event === 'unknown_probe').map((l) => [l.parked, l.tried, l.result]), [['PMT-31', 'PMT-32', 'same']]);
  assert.doesNotMatch(t.raw, /Cannot read/i, 'no message in the run log');
  assert.ok(t.said.some((e) => e.type === 'paused' && /an unexpected error \(step, PMT-31\)/.test(e.line)), 'the message is said in the terminal only');
});

test('two different errors on two tickets are two bugs: both park and the run goes on to its end', { timeout: 120_000 }, async () => {
  const f = await twoTickets();
  const t = await queue(f, { runPlan: async ({ ticket }) => {
    if (ticket === 'PMT-31') throw new TypeError('one');
    throw new RangeError('two');
  } });
  assert.deepEqual(['PMT-31', 'PMT-32'].map((k) => readTicketStatus(t.store, k).status.park_reason), ['unknown', 'unknown']);
  assert.notEqual(t.r.stopReason, 'paused-out');
});

test('a broken store, trust or disk stops the run at once, from inside a step too; no ticket parks', { timeout: 120_000 }, async () => {
  const store = (code) => new StoreError('the journal is broken', { code, path: 'journal.jsonl' });
  for (const [err, reason] of [[store('order'), 'refused'], [store('bad-signature'), 'refused'], [store('corrupt-line'), 'refused'], [new TrustError('a link', { code: 'base-symlink' }), 'refused'], [Object.assign(new Error('EIO: i/o error'), { code: 'EIO' }), 'error']]) {
    const f = await twoTickets();
    let plans = 0;
    const t = await queue(f, { runPlan: async () => { plans += 1; throw err; } });
    assert.deepEqual([t.r.outcome, t.r.stopReason, plans], ['stopped', reason, 1], err.code);
    assert.deepEqual(['PMT-31', 'PMT-32'].map((k) => readTicketStatus(t.store, k).status.state), ['ready-for-dev', 'ready-for-dev'], err.code);
  }
});

test('an error of a ticket you dropped while its step ran skips it, and the others finish', { timeout: 120_000 }, async () => {
  const f = await twoTickets();
  const signer = loadSigner(f.env, openStore(f.io));
  const t = await queue(f, { runPlan: async ({ ticket }) => {
    if (ticket !== 'PMT-31') return { outcome: 'waiting', path: null };
    const store = openStore(f.io);
    writeTicketStatus(store, { ticket, state: 'dropped', note: 'not needed', written_by: 'human' }, { expectSeq: readTicketStatus(store, ticket).status.seq, signer });
    return null;
  } });
  assert.equal(t.r.outcome, 'finished');
  assert.deepEqual(t.r.skipped.map((x) => [x.ticket, x.code]), [['PMT-31', 'not-runnable']]);
  assert.equal(t.r.tickets['PMT-32'].stop.kind, 'gate-plan');
});

test('a store that breaks between two steps stops the run at once (error, next-step); no ticket parks', async () => {
  const f = await twoTickets();
  let plans = 0;
  const journal = join(openStore(f.io).dir, 'journal.jsonl');
  const t = await queue(f, { runPlan: async () => {
    plans += 1;
    writeFileSync(journal, `${readFileSync(journal, 'utf8')}{"not":"an event"}\n`);
    return { outcome: 'auto-approved' };
  } });
  assert.deepEqual([t.r.outcome, t.r.stopReason, t.fin.error_where, plans], ['stopped', 'error', 'next-step', 1]);
  assert.ok(!readFileSync(journal, 'utf8').includes('"park_reason"'), 'nothing parked');
});

test('which errors stop the whole run', () => {
  for (const e of [new StoreError('x', { code: 'order', path: 'journal.jsonl' }), new TrustError('x', { code: 'no-base' }), new ConfigError('x', { source: '.mirai/config.toml' }), Object.assign(new Error('x'), { code: 'ENOSPC' }), Object.assign(new Error('x'), { code: 'loop-unreadable' }), new StoreError('x', { code: 'git-interrupted' })]) assert.equal(wholeRun(e), true, e.message + e.code);
  // A lock another MIRAI holds passes: tried again, else that ticket's.
  for (const e of [new StoreError('x', { code: 'locked', path: 'journal.lock' }), new TrustError('x', { code: 'trust-busy' })]) assert.equal(wholeRun(e), false, e.code);
  for (const e of [new TypeError('x'), null, new StoreError('x', { code: 'git-failed' }), new ConfigError('x', { source: 'docs/mirai/tickets/PMT-31.md' }), Object.assign(new Error('x'), { code: 'ENOENT' }), Object.assign(new Error('x'), { code: 'git-failed' })]) assert.equal(wholeRun(e), false, String(e?.code));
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

launchTest('56b-4: a branch switch that fails ends a one-ticket run stopped (error, branch-switch); in a queue it parks the ticket', async () => {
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
    const status = readTicketStatus(openStore(f.io), 'PMT-31').status;
    if (how === 'queue') {
      assert.deepEqual([r.outcome, status.state, status.park_reason], ['finished', 'blocked', 'unknown']);
      assert.match(status.note, /\(branch-switch\)/);
      continue;
    }
    assert.equal(r.outcome, 'stopped');
    assert.equal(r.stop.kind, 'error');
    const fin = readRunLog(openStore(f.io), r.runId).lines.find((l) => l.event === 'run_finished');
    assert.deepEqual([fin.stop_code, fin.error_where, fin.error_code], ['unexpected-error', 'branch-switch', 'git-failed']);
    assert.equal(status.state, 'in-review', 'the ticket keeps its state');
  }
});
