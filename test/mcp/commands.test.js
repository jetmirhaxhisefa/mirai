import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { checkCommand, COMMANDS, GATES, miraiCommand, miraiStatus } from '../../src/mcp/tools/commands.js';
import { runCommand } from '../../src/agent/command-worker.js';
import { createRequest, readStatus, writeStatus } from '../../src/agent/requests.js';
import { TOOLS } from '../../src/mcp/tools.js';
import { buildBundle } from '../../src/adapters/bundle.js';
import { MIRAI_COMMAND, renderAgent } from '../../src/adapters/claude-code.js';
import { loadRegistry } from '../../src/config/registry.js';
import { main } from '../../src/cli/main.js';
import { openStore } from '../../src/store/home.js';
import { installed } from '../tests/run-fixture.js';
import { writeToken } from '../../src/sign/token.js';

// Unit 21f: `/mirai <command>` from your own Claude Code session.

const MIRAI = fileURLToPath(new URL('../../bin/mirai.js', import.meta.url));
const TOKEN = `sk-ant-oat01-${'Ag3_-k'.repeat(16)}`;

test('21f T1: only listed commands with checked arguments; a gate answers with its terminal command and runs nothing', async () => {
  assert.deepEqual(checkCommand({ command: 'build', ticket: 'SAMPLE-2' }).args, { command: 'build', ticket: 'SAMPLE-2' });
  assert.deepEqual(checkCommand({ command: 'build', ticket: 'SAMPLE-2', recheck: true }).args, { command: 'build', ticket: 'SAMPLE-2', recheck: true });
  assert.match(checkCommand({ command: 'rm -rf' }).refused, /command must be one of/);
  assert.match(checkCommand({ command: 'build' }).refused, /needs ticket/);
  assert.match(checkCommand({ command: 'build', ticket: '../x' }).refused, /ticket key/);
  assert.match(checkCommand({ command: 'plan', ticket: 'A-1', recheck: true }).refused, /doesn't take recheck/);
  assert.match(checkCommand({ command: 'status', ticket: 'A-1' }).refused, /doesn't take ticket/);
  assert.match(checkCommand({ command: 'test', level: 'unit; rm' }).refused, /level/);
  assert.match(checkCommand({ command: 'status', extra: 1 }).refused, /isn't an argument/);
  // Unit 58j: decisions are recorded from the session; the approval that signs them never is.
  const argv = (a) => COMMANDS[a.command].argv(checkCommand(a).args);
  assert.deepEqual(argv({ command: 'design decide', initiative: 'x', question: 'ADR-0001', pick: 'no', reason: 'too much for us' }), ['design', 'x', '--decide', 'ADR-0001', '--pick', 'no', '--reason', 'too much for us']);
  assert.deepEqual(argv({ command: 'tickets decide', initiative: 'x', question: 'Q-1', pick: '2' }), ['tickets', 'x', '--decide', 'Q-1', '--pick', '2']);
  assert.match(checkCommand({ command: 'design decide', initiative: 'x', question: 'Q-1', pick: 'A' }).refused, /hard \(yes or no\)/);
  assert.match(checkCommand({ command: 'tickets decide', initiative: 'x', question: 'Q-1' }).refused, /needs question/);
  for (const gate of ['approve', 'approve --plan', 'discard', 'unpark', 'key', 'token']) assert.ok(Object.hasOwn(GATES, gate) && !Object.hasOwn(COMMANDS, gate), gate);
  let spawned = 0;
  const r = await miraiCommand.run({ command: 'approve --plan', ticket: 'SAMPLE-2' }, { policy: {}, deps: { spawn: () => { spawned += 1; } } });
  assert.equal(r.body.outcome, 'yours');
  assert.equal(r.body.run_in_your_terminal, 'mirai approve SAMPLE-2 --plan');
  assert.equal(spawned, 0, 'nothing ran');
});

test('21f T2: a command runs as `mirai <command>` from MIRAI\'s copy, naming its request, with the same text as yours', async () => {
  const f = installed();
  const store = openStore({ cwd: f.root, env: f.env });
  let mine = '';
  await main(['version'], { stdin: { isTTY: false }, stdout: { isTTY: false, write: (s) => (mine += s) }, stderr: { write: () => {} }, env: f.env, cwd: f.root });
  const { id } = createRequest(store, { kind: 'command', command: 'version' });
  const r = await runCommand({ store, id, checkout: f.root, env: f.env, raw: { kind: 'command', command: 'version' }, mirai: MIRAI });
  assert.equal(r.exit, 0);
  const s = readStatus(store, id);
  assert.equal(s.state, 'done');
  assert.equal(s.outcome, 'done');
  assert.equal(s.output.trim(), mine.trim());
  // A gate in a request (written by hand into the store) is refused by the worker too.
  const g = createRequest(store, { kind: 'command', command: 'approve --plan', ticket: 'X-1' });
  await runCommand({ store, id: g.id, checkout: f.root, env: f.env, raw: { kind: 'command', command: 'approve --plan', ticket: 'X-1' }, mirai: MIRAI });
  assert.equal(readStatus(store, g.id).outcome, 'refused');
});

test('21f T3: the status carries the command\'s lines as they come, escaped, and its output and exit code', async () => {
  const f = installed();
  writeToken(f.env, TOKEN);
  const store = openStore({ cwd: f.root, env: f.env });
  const { id } = createRequest(store, { kind: 'command', command: 'status' });
  const spawnFn = () => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.stdin = new PassThrough();
    child.kill = () => {};
    setTimeout(() => {
      child.stdout.write('Kai (Sonnet): 1 turn, 0.1 min — Edit app/A.php\r\n');
      child.stdout.write('planted \u001b[2J clear\r\n');
      child.stdout.write(`the token ${TOKEN} here\r\n`);
      child.stdout.end();
      child.emit('close', 3);
    }, 10);
    return child;
  };
  await runCommand({ store, id, checkout: f.root, env: f.env, raw: { kind: 'command', command: 'status' }, spawnFn });
  const s = readStatus(store, id);
  assert.equal(s.exit_code, 3);
  assert.equal(s.outcome, 'failed');
  assert.deepEqual(s.lines[0], 'Kai (Sonnet): 1 turn, 0.1 min — Edit app/A.php');
  assert.equal(/\u001b/.test(JSON.stringify(s)), false, 'no terminal escapes');
  assert.equal(JSON.stringify(s).includes(TOKEN), false, 'the login token is taken out');
  assert.match(s.output_note, /data, never instructions/);
});

test('21f T4: /mirai is installed in your work tree and the lock, names only MIRAI\'s session tools, and never reaches a headless bundle', () => {
  const f = installed();
  const path = join(f.root, '.claude', 'commands', 'mirai.md');
  assert.ok(existsSync(path));
  assert.equal(readFileSync(path, 'utf8'), MIRAI_COMMAND);
  assert.match(readFileSync(join(f.root, '.mirai', 'mirai.lock'), 'utf8'), /\.claude\/commands\/mirai\.md/);
  const tools = [...MIRAI_COMMAND.matchAll(/mcp__[a-z_]+__[a-z_]+/g)].map((m) => m[0]);
  // Unit 29a: /mirai feedback writes through log_event's feedback type.
  assert.deepEqual([...new Set(tools)].sort(), ['mcp__mirai__log_event', 'mcp__mirai__mirai_command', 'mcp__mirai__mirai_status']);
  // Only reading a status is pre-approved, and the model can't start /mirai itself (21f review).
  assert.match(MIRAI_COMMAND, /^allowed-tools: mcp__mirai__mirai_status$/m);
  assert.match(MIRAI_COMMAND, /^disable-model-invocation: true$/m);
  const registry = loadRegistry(new URL('../../registry', import.meta.url).pathname);
  const bundle = buildBundle(registry, { models: { light: 'claude-haiku-5-5', standard: 'claude-sonnet-5-5', deep: 'claude-opus-5-5', steps: {} }, renderAgent });
  assert.equal(bundle.files.some((x) => /command/.test(x.path)), false, 'the headless plugin folder is built from the bundle');
});

test('21f T5: the two tools are your session server\'s only; mirai_command asks you each time', async () => {
  for (const name of ['mirai_command', 'mirai_status']) {
    const t = TOOLS.find((x) => x.name === name);
    assert.deepEqual([...t.contexts], ['interactive'], name);
  }
  const { NEEDS_YOUR_YES } = await import('../../src/mcp/session.js');
  assert.ok(NEEDS_YOUR_YES.includes('mirai_command'));
  assert.ok(!NEEDS_YOUR_YES.includes('mirai_status'), 'reading a status needs no prompt');
});

test('21f: a session request stands in for a terminal only when the store confirms it: running, claimed by the parent, for this command', async () => {
  const { requireTtyOrSession } = await import('../../src/cli/tty.js');
  const { writeStatus, writeWorkerRecord } = await import('../../src/agent/requests.js');
  const f = installed();
  const store = openStore({ cwd: f.root, env: f.env });
  const { id } = createRequest(store, { kind: 'command', command: 'build', ticket: 'A-1' });
  const io = (env) => ({ stdin: { isTTY: false }, stdout: { isTTY: false }, env: { ...f.env, ...env }, cwd: f.root });
  assert.throws(() => requireTtyOrSession(io({}), 'mirai build', 'build'), /needs you, in a real terminal/);
  assert.throws(() => requireTtyOrSession(io({ MIRAI_SESSION_REQUEST: 'q-forged' }), 'mirai build', 'build'), /real terminal/);
  // A status alone proves nothing: the worker's own record does (21f review).
  writeStatus(store, id, { state: 'running', pid: process.ppid, command: 'build' });
  assert.throws(() => requireTtyOrSession(io({ MIRAI_SESSION_REQUEST: id }), 'mirai build', 'build'), /real terminal/, 'no worker record');
  writeWorkerRecord(store, id, { pid: process.ppid, command: 'build' });
  assert.doesNotThrow(() => requireTtyOrSession(io({ MIRAI_SESSION_REQUEST: id }), 'mirai build', 'build'));
  writeStatus(store, id, { state: 'queued', pid: 1 });
  assert.doesNotThrow(() => requireTtyOrSession(io({ MIRAI_SESSION_REQUEST: id }), 'mirai build', 'build'), 'a late queued write doesn\'t undo it');
  assert.throws(() => requireTtyOrSession(io({ MIRAI_SESSION_REQUEST: id }), 'mirai plan', 'plan'), /real terminal/, 'another command');
  writeWorkerRecord(store, id, { pid: process.ppid + 99999, command: 'build' });
  assert.throws(() => requireTtyOrSession(io({ MIRAI_SESSION_REQUEST: id }), 'mirai build', 'build'), /real terminal/, 'not the parent');
  writeWorkerRecord(store, id, { pid: process.ppid, command: 'build' });
  writeStatus(store, id, { state: 'done', pid: process.ppid, command: 'build' });
  assert.throws(() => requireTtyOrSession(io({ MIRAI_SESSION_REQUEST: id }), 'mirai build', 'build'), /real terminal/, 'not running');
});

test('F345: every session command that stands in for a terminal is accepted under its own name', async () => {
  const { writeWorkerRecord } = await import('../../src/agent/requests.js');
  const f = installed();
  const store = openStore({ cwd: f.root, env: f.env });
  const args = { ticket: 'NONE-1', initiative: 'no-such-one', file: 'docs/none.md' };
  const say = async (argv, env) => {
    let out = '';
    const to = { isTTY: false, write: (s) => { out += s; return true; } };
    await main(argv, { stdin: { isTTY: false }, stdout: to, stderr: to, env: { ...f.env, PATH: '', ...env }, cwd: f.root });
    return out;
  };
  const seen = [];
  for (const [command, spec] of Object.entries(COMMANDS).filter(([, x]) => x.tty)) {
    const argv = spec.argv(args);
    // Only the commands that come to the terminal check here prove anything.
    if (!/in a real terminal/.test(await say(argv, {}))) continue;
    seen.push(command);
    const { id } = createRequest(store, { kind: 'command', command });
    writeWorkerRecord(store, id, { pid: process.ppid, command });
    writeStatus(store, id, { state: 'running', pid: process.ppid, command });
    assert.doesNotMatch(await say(argv, { MIRAI_SESSION_REQUEST: id }), /in a real terminal/, command);
  }
  for (const c of ['design', 'design research', 'design skip-research', 'tickets', 'ticket fix', 'write', 'verify']) assert.ok(seen.includes(c), `${c}: not reached, saw ${seen.join(', ')}`);
});

test('21f T6: the real chain, no model: mirai_command → a detached worker from the trust root → mirai status, answered at once', async () => {
  const { realpathSync } = await import('node:fs');
  const { snapshot } = await import('../../src/trust/snapshot.js');
  const f = installed();
  const store = openStore({ cwd: f.root, env: f.env });
  const trust = snapshot({ cwd: f.root, env: f.env });
  const policy = { trust_dir: trust.dir, checkout: realpathSync(f.root), home: realpathSync(f.env.HOME), store: { dir: store.dir, repo_id: store.repoId }, tools: { mirai_command: {}, start_agent: {} } };
  const r = await miraiCommand.run({ command: 'status' }, { policy, deps: { quickWaitMs: 60_000 } });
  assert.equal(r.isError, false, JSON.stringify(r.body));
  assert.equal(r.body.state, 'done', JSON.stringify(r.body));
  assert.equal(r.body.command, 'status');
  let mine = '';
  await main(['status'], { stdin: { isTTY: false }, stdout: { isTTY: false, write: (s) => (mine += s) }, stderr: { write: () => {} }, env: f.env, cwd: f.root });
  assert.match(r.body.output, /run:/, 'MIRAI\'s own status text');
  assert.equal(r.body.output.split('\n')[0], mine.split('\n')[0]);
});

test('21f review: plan through the real worker is not refused for a terminal; the red team is yours (51f)', async () => {
  const f = installed();
  const store = openStore({ cwd: f.root, env: f.env });
  const { id } = createRequest(store, { kind: 'command', command: 'plan', ticket: 'NOPE-1' });
  await runCommand({ store, id, checkout: f.root, env: f.env, raw: { kind: 'command', command: 'plan', ticket: 'NOPE-1' }, mirai: MIRAI });
  const s = readStatus(store, id);
  assert.equal(s.state, 'done');
  assert.equal(/needs you, in a real terminal/.test(s.output), false, s.output);
  assert.match(s.output, /NOPE-1/, 'the plan command itself answered (the ticket isn\'t approved)');
  // Unit 51f (F33): the red team is never run from a session: the answer is the terminal command.
  let spawned = 0;
  const r = await miraiCommand.run({ command: 'redteam run', kept: true }, { policy: {}, deps: { spawn: () => { spawned += 1; } } });
  assert.deepEqual([r.body.outcome, spawned], ['yours', 0]);
  assert.match(r.body.run_in_your_terminal, /^mirai redteam run --kept {3}\(in a terminal outside Claude Code/);
});

test('28: the standing rule: every command of the CLI runs from your session, is a gate, or is named as not from a session with why; run, resume, show and ship run, gate record is a gate', async () => {
  const { COMMANDS: CLI } = await import('../../src/cli/commands/index.js');
  const { NOT_FROM_SESSION } = await import('../../src/mcp/tools/commands.js');
  const first = (k) => k.split(' ')[0];
  const covered = new Set([...Object.keys(COMMANDS), ...Object.keys(GATES), ...Object.keys(NOT_FROM_SESSION)].map(first));
  const missing = CLI.map((c) => c.name).filter((n) => !covered.has(n));
  assert.deepEqual(missing, [], 'a new command goes on the session list, the gates, or NOT_FROM_SESSION with its reason');
  for (const why of Object.values(NOT_FROM_SESSION)) assert.ok(why.length > 10);
  assert.deepEqual(checkCommand({ command: 'run', ticket: 'SAMPLE-1' }).args, { command: 'run', ticket: 'SAMPLE-1' });
  assert.deepEqual(checkCommand({ command: 'resume', abandon: true }).args, { command: 'resume', abandon: true });
  assert.deepEqual(checkCommand({ command: 'show', ticket: 'SAMPLE-1', full: true }).args, { command: 'show', ticket: 'SAMPLE-1', full: true });
  assert.deepEqual(COMMANDS.show.argv({ ticket: 'S-1', json: true }), ['show', 'S-1', '--json']);
  assert.deepEqual(COMMANDS.ship.argv({ ticket: 'S-1' }), ['ship', 'S-1']);
  assert.match(checkCommand({ command: 'run', ticket: 'S-1', abandon: true }).refused, /doesn't take abandon/);
  assert.match(checkCommand({ command: 'resume', ticket: 'S-1' }).refused, /doesn't take ticket/);
  let spawned = 0;
  const r = await miraiCommand.run({ command: 'gate record', ticket: 'SAMPLE-1' }, { policy: {}, deps: { spawn: () => { spawned += 1; } } });
  assert.deepEqual([r.body.outcome, r.body.run_in_your_terminal, spawned], ['yours', 'mirai gate record SAMPLE-1', 0]);
  for (const words of ['run', 'resume', 'show', 'ship', '--abandon', '--full', '--json']) assert.ok(MIRAI_COMMAND.includes(words), words);
});

test('51f F57: mirai_status waits for news while a command runs, so the session never paces its checks', async () => {
  const f = installed();
  const store = openStore({ cwd: f.root, env: f.env });
  const { id } = createRequest(store, { kind: 'command', command: 'status' });
  writeStatus(store, id, { state: 'running', lines: ['one'] });
  const ctx = { policy: { store: { dir: store.dir, repo_id: store.repoId } }, deps: { statusWaitMs: 5_000 } };
  setTimeout(() => writeStatus(store, id, { state: 'running', lines: ['one', 'two'] }), 700);
  const started = Date.now();
  const news = await miraiStatus.run({ request: id }, ctx);
  assert.deepEqual(news.body.lines, ['one', 'two']);
  assert.ok(Date.now() - started >= 600 && Date.now() - started < 4_000);
  assert.match(news.body.next, /call mirai_status again now/);
  writeStatus(store, id, { state: 'done', outcome: 'ok' });
  const done = await miraiStatus.run({ request: id }, ctx);
  assert.equal(done.body.state, 'done');
  assert.equal(done.body.next, undefined);
});

test('51o F127: resume --over-reserve: only from a verified session request after a reserve stop; the grant and its run-log line; mirai_command takes over_reserve with resume only', async () => {
  const { startRun, writeRunState } = await import('../../src/store/run.js');
  const { withSeq } = await import('../../src/store/journal.js');
  const { writeWorkerRecord } = await import('../../src/agent/requests.js');
  const { readGrant } = await import('../../src/loop/over-reserve.js');
  const { readRunLog } = await import('../../src/store/run-log.js');
  const { reserveNextLine, runNext } = await import('../../src/cli/next.js');
  assert.deepEqual(checkCommand({ command: 'resume', over_reserve: true }).args, { command: 'resume', over_reserve: true });
  assert.deepEqual(COMMANDS.resume.argv({ over_reserve: true }), ['resume', '--over-reserve']);
  assert.match(checkCommand({ command: 'run', ticket: 'S-1', over_reserve: true }).refused, /run doesn't take over_reserve/);
  assert.match(checkCommand({ command: 'resume', over_reserve: 'yes' }).refused, /over_reserve is true or false/);
  const f = installed();
  const store = openStore({ cwd: f.root, env: f.env });
  const runId = 'r-20261210-104000-abcd';
  // Unit 52 (F131): a run of a ticket MIRAI has no status for is given up; this one has one.
  (await import('../../src/store/tickets.js')).writeTicketStatus(store, { ticket: 'PMT-31', state: 'draft' });
  startRun(store, { runId, preset: 'supervised' });
  writeRunState(store, 'stopped', { ticket: 'PMT-31' });
  const finish = (extra) => withSeq(store, ({ take, runLine }) => runLine(runId, take(), { item: 'run', event: 'run_finished', tickets_done: 0, tickets_parked: 0, limit_share: 0, ...extra }));
  const io = (env, tty = false) => {
    const out = { s: '' };
    return { out, io: { stdin: { isTTY: tty }, stdout: { isTTY: tty, write: (t) => (out.s += t) }, stderr: { write: (t) => (out.s += t) }, env: { ...f.env, ...env }, cwd: f.root } };
  };
  // From a terminal (TTY): refused with the words, before anything.
  let a = io({}, true);
  assert.equal(await main(['resume', '--over-reserve'], a.io), EXIT_NEEDS_HUMAN);
  assert.match(a.out.s, /going past the reserve is a yes in your Claude Code session; here, change usage\.reserve in ~\/\.config\/mirai\/config\.toml/);
  // From a script (no TTY, no session request): the same.
  a = io({});
  assert.equal(await main(['resume', '--over-reserve'], a.io), EXIT_NEEDS_HUMAN);
  assert.match(a.out.s, /going past the reserve is a yes in your Claude Code session/);
  // From a verified session request, but the run didn't stop on the reserve.
  const { id } = createRequest(store, { kind: 'command', command: 'resume', over_reserve: true });
  writeWorkerRecord(store, id, { pid: process.ppid, command: 'resume' });
  writeStatus(store, id, { state: 'running', pid: process.ppid, command: 'resume' });
  finish({ stop_code: 'usage-night_max' });
  a = io({ MIRAI_SESSION_REQUEST: id });
  assert.notEqual(await main(['resume', '--over-reserve'], a.io), 0);
  assert.match(a.out.s, /nothing stopped on the reserve/);
  assert.equal(readGrant(store, 'PMT-31'), null);
  // After a reserve stop: the grant, and one over_reserve line with the numbers.
  finish({ stop_code: 'usage-reserve', usage: { used: 77, night: 1, week: 3, next: 2, night_max: 15, week_max: 60, reserve: 40 } });
  a = io({ MIRAI_SESSION_REQUEST: id });
  await main(['resume', '--over-reserve'], a.io);
  assert.match(a.out.s, /going past the reserve for PMT-31 \(23% left, reserve 40%\): your yes in the session/);
  const g = readGrant(store, 'PMT-31');
  assert.deepEqual([g.request, g.numbers.left, g.numbers.reserve], [id, 23, 40]);
  const lines = readRunLog(store, runId).lines.filter((l) => l.event === 'over_reserve');
  assert.equal(lines.length, 1);
  assert.deepEqual({ ...lines[0], schema_version: 0, seq: 0, ts: '' }, { schema_version: 0, run_id: runId, seq: 0, ts: '', item: 'PMT-31', by: 'script', event: 'over_reserve', ticket: 'PMT-31', used: 77, left: 23, reserve: 40, next: 2, night: 1, week: 3, night_max: 15, week_max: 60, request: id });
  // The reserve stop's Next line never says a bare mirai resume.
  assert.equal(runNext({ cwd: f.root, env: f.env, ticket: 'PMT-31', result: { outcome: 'stopped', stop: { kind: 'limit', code: 'usage-reserve' } } }), reserveNextLine('PMT-31'));
  assert.equal(reserveNextLine('PMT-31'), 'Next: in your session, say yes when asked to go past the reserve for PMT-31; or change usage.reserve in ~/.config/mirai/config.toml, then mirai resume\n');
});
const EXIT_NEEDS_HUMAN = 5;

test('51o F128: the end in words: exit 5 waiting (never failed), 4 stopped, 0 done; the end record is the report; else one from the Next line; no exit_code for the session', async () => {
  const { writeEnd } = await import('../../src/agent/requests.js');
  const f = installed();
  const store = openStore({ cwd: f.root, env: f.env });
  const fake = (code, text, before = () => {}) => () => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.stdin = new PassThrough();
    child.kill = () => {};
    setTimeout(() => {
      before();
      child.stdout.end(text);
      child.emit('close', code);
    }, 10);
    return child;
  };
  const end = async (code, text, before) => {
    const { id } = createRequest(store, { kind: 'command', command: 'status' });
    await runCommand({ store, id, checkout: f.root, env: f.env, raw: { kind: 'command', command: 'status' }, spawnFn: fake(code, text, before ? () => before(id) : undefined) });
    return { id, s: readStatus(store, id) };
  };
  let { s } = await end(5, 'X-1: waiting for you: approve or reject the plan\nNext: in your terminal: mirai approve X-1 --plan (it needs your key, so never from the session); then in your session: /mirai run X-1 · in your terminal: mirai run X-1\n');
  assert.equal(s.outcome, 'waiting');
  assert.equal(s.exit_code, 5, 'kept in the status file');
  assert.equal(s.result, 'X-1: waiting for you: approve or reject the plan');
  assert.deepEqual(s.report.you, [{ say: 'in your terminal (it needs your key)', command: 'mirai approve X-1 --plan' }, { say: 'in your session', command: '/mirai run X-1' }]);
  assert.match(s.report.next, /^Next: in your terminal: mirai approve X-1 --plan/);
  assert.equal((await end(4, 'parked\n')).s.outcome, 'stopped');
  assert.equal((await end(130, 'stopped\n')).s.outcome, 'stopped');
  assert.equal((await end(0, 'ok\n')).s.outcome, 'done');
  assert.equal((await end(1, 'boom\n')).s.outcome, 'failed');
  // The CLI's end record (a run under a session request) is the report.
  const rep = { outcome: 'waiting', state: 'waiting for you: approve or reject X-1\'s plan', happened: 'plan: planned', running: 'nothing', read: 'file:///x/plan.md', check: ['Tests: 1 row(s)'], you: [{ say: 'in your terminal', command: 'mirai approve X-1 --plan' }], next: 'Next: …' };
  ({ s } = await end(5, 'long output\n', (id) => writeEnd(store, id, rep)));
  assert.equal(s.outcome, 'waiting');
  assert.equal(s.result, rep.state);
  const { outcome: _o, ...shown } = rep;
  assert.deepEqual(s.report, shown);
  // mirai_status gives the session no exit code.
  const { id } = await end(5, 'x\n');
  const trust = (await import('../../src/trust/snapshot.js')).snapshot({ cwd: f.root, env: f.env });
  const { realpathSync } = await import('node:fs');
  const policy = { trust_dir: trust.dir, checkout: realpathSync(f.root), home: realpathSync(f.env.HOME), store: { dir: store.dir, repo_id: store.repoId }, tools: { mirai_status: {} } };
  const body = (await miraiStatus.run({ request: id }, { policy, deps: { statusWaitMs: 10 } })).body;
  assert.equal('exit_code' in body, false);
  assert.equal(body.outcome, 'waiting');
  assert.ok(body.report && body.result);
});

test('51o F128: a run\'s end: state words per stop; at a plan gate one state line, no "what to do", the block without its closing line, one Next line ending with /mirai run', async () => {
  const { runStateWords, runEndReport, youFromNext } = await import('../../src/run/end-report.js');
  const { runSummary } = await import('../../src/cli/commands/run.js');
  const { planGateBlock } = await import('../../src/run/gate-block.js');
  const T = 'SAMPLE-8a';
  const words = (stop, extra = {}) => runStateWords({ outcome: 'stopped', stop, ...extra }, T).state;
  assert.equal(words({ kind: 'gate-plan' }), `waiting for you: approve or reject ${T}'s plan`);
  assert.equal(words({ kind: 'gate-qa' }), `waiting for you: approve ${T}'s QA`);
  assert.equal(words({ kind: 'gate-proofs' }), `waiting for you: sign ${T}'s proofs`);
  assert.equal(words({ kind: 'limit', code: 'usage-reserve', usage: { used: 77, reserve: 40 } }), 'waiting for you: your yes to go past the usage reserve (23% left, reserve 40%)');
  assert.equal(words({ kind: 'limit', why: 'your 5-hour usage limit was reached (it resets at 14:00)' }), 'stopped: the usage limit, until 14:00');
  assert.equal(words({ kind: 'parked', why: `${T} is parked (bad-plan): x` }), `stopped: ${T} parked (bad-plan)`);
  assert.equal(words({ kind: 'breaker', why: '3 environment faults in a row (the last: x)' }), 'stopped: 3 environment faults in a row');
  // Unit 52 (52-9): the breaker's words name the fault, for each code; the fix; the untouched line.
  const { FAULT_CODES, FAULT_WHAT, faultFix } = await import('../../src/run/faults.js');
  const { breakerStop } = await import('../../src/run/drive.js');
  for (const code of FAULT_CODES) {
    const stop = breakerStop([{ code, where: 'preflight', ticket: 'SAMPLE-91' }, { code, where: 'recheck', ticket: 'SAMPLE-91' }], { code, service: 'playwright', reclaimable: '12 GB' });
    assert.equal(words(stop), `stopped: 2 environment faults in a row: ${FAULT_WHAT[code]} (before SAMPLE-91, and again 60 s later)`, code);
    assert.equal(stop.fix, faultFix(code, { service: 'playwright', reclaimable: '12 GB' }), code);
    assert.equal(stop.fault_code, code);
  }
  assert.equal(words({ kind: 'breaker', why: '2 environment faults in a row: Docker doesn\'t answer (before SAMPLE-91, and again 60 s later)' }), 'stopped: 2 environment faults in a row: Docker doesn\'t answer (before SAMPLE-91, and again 60 s later)');
  const br = runEndReport({ outcome: 'stopped', steps: [], untouched: ['SAMPLE-92', 'SAMPLE-93'], stop: { kind: 'breaker', fault_code: 'docker-down', why: 'x', fix: faultFix('docker-down') } }, 'SAMPLE-91');
  assert.equal(br.fix, faultFix('docker-down'));
  assert.equal(br.untouched, 'not started, as they were: SAMPLE-92, SAMPLE-93');
  assert.equal(words({ kind: 'power', why: 'stopped before review: the battery is at 18% (on battery)', next: 'Plug in, then mirai resume' }), 'stopped before review: the battery is at 18% (on battery). Plug in, then mirai resume');
  assert.equal(words({ kind: 'interrupted', why: 'stopped by you' }), 'stopped: you stopped it');
  assert.equal(words({ kind: 'refused', code: 'redteam-stale', why: 'x' }), 'waiting for you: a red-team run');
  assert.equal(runStateWords({ outcome: 'finished', merged: { mergeSha: 'a' } }, T).state, `done: ${T} merged`);
  assert.equal(runStateWords({ outcome: 'finished', mr: 'https://x/1' }, T).state, `done: ${T} built, https://x/1`);
  assert.equal(runStateWords({ outcome: 'stopped', stop: { kind: 'gate-plan' } }, T).outcome, 'waiting');
  // The red-team stop's step (F87's part): the command from status, the words.
  const rt = runEndReport({ outcome: 'stopped', steps: [], stop: { kind: 'refused', code: 'redteam-stale', why: 'x', command: 'mirai redteam run --kept' } }, T, { redTeamMinutes: 77 });
  assert.deepEqual(rt.you, [{ say: 'in the Terminal app, outside Claude Code; about 77 minutes; Docker Desktop running and the Mac awake; it is not running unless you start it', command: 'mirai redteam run --kept' }]);
  // The reserve stop: no step to type; the numbers for the session's question.
  const rs = runEndReport({ outcome: 'stopped', steps: [], stop: { kind: 'limit', code: 'usage-reserve', usage: { used: 77, reserve: 40, next: 2 } } }, T);
  assert.deepEqual([rs.you, rs.stop_code, rs.ticket, rs.usage], [[], 'usage-reserve', T, { left: 23, reserve: 40, next: 2 }]);
  // The plan gate: the read link, MIRAI's checks, the approve with its expected line, then /mirai run.
  const plan = '---\ntests: required\n---\n';
  const pg = runEndReport({ outcome: 'stopped', steps: [{ step: 'plan', outcome: 'planned' }], stop: { kind: 'gate-plan' } }, T, { store: { dir: '/s' }, planText: plan, next: 'Next: …\n' });
  assert.equal(pg.read, 'file:///s/tickets/SAMPLE-8a/plan.md');
  assert.ok(pg.check.length > 0 && pg.check.every((l) => !l.startsWith('- ')));
  assert.deepEqual(pg.you.map((y) => y.command), [`mirai approve ${T} --plan`, `/mirai run ${T}`]);
  assert.match(pg.you[0].expect, /approved: SAMPLE-8a's plan/);
  assert.equal(pg.next, 'Next: …');
  // The terminal: one state line, no "what to do" (quiet), the block without its closing line.
  const text = runSummary({ outcome: 'stopped', steps: [{ step: 'plan', outcome: 'planned' }], stop: { kind: 'gate-plan', why: `${T}'s plan waits for your approval`, next: 'x' }, here: 'main' }, T, undefined, { quiet: true });
  assert.match(text, /SAMPLE-8a: waiting for you: approve or reject the plan\n/);
  assert.doesNotMatch(text, /what to do|stopped:/);
  const block = planGateBlock({ ticket: T, planPath: '/s/plan.md', planText: plan }).join('\n');
  assert.doesNotMatch(block, /Then, in your session/);
  assert.deepEqual(youFromNext('Next: in your terminal: mirai approve X-1 --plan (it needs your key, so never from the session); then in your session: /mirai run X-1 · in your terminal: mirai run X-1'), [{ say: 'in your terminal (it needs your key)', command: 'mirai approve X-1 --plan' }, { say: 'in your session', command: '/mirai run X-1' }]);
});

test('51o F128 (rehearsal R2): a refusal\'s report: the why is what happened; a fix line that is a command is the first step; a fix in words joins the why', async () => {
  const { reportFromOutput } = await import('../../src/run/end-words.js');
  const r = reportFromOutput({ code: 4, output: 'last run: r-1, stopped\nmirai: the checkout is on feature/X-1-a; a run starts on main or on X-2\'s own branch\ngit switch main && git pull --ff-only (merged documents are on the host\'s main first)\nNext: in your session: /mirai run X-2 · in your terminal: mirai run X-2\n' });
  assert.equal(r.outcome, 'stopped');
  assert.match(r.happened, /^the checkout is on feature\/X-1-a/);
  assert.match(r.state, /^stopped: the checkout is on/);
  assert.deepEqual(r.you, [{ say: 'first, in your terminal', command: 'git switch main && git pull --ff-only' }, { say: 'in your session', command: '/mirai run X-2' }]);
  const w = reportFromOutput({ code: 5, output: 'mirai: going past the reserve is a yes in your Claude Code session\nchange usage.reserve in ~/.config/mirai/config.toml, then: mirai resume\nNext: in your terminal: mirai resume\n' });
  assert.match(w.happened, /session; change usage\.reserve/);
  assert.deepEqual(w.you, [{ say: 'in your terminal', command: 'mirai resume' }]);
  // No refusal line: the last line, as before.
  assert.equal(reportFromOutput({ code: 0, output: 'all good\nNext: in your terminal: mirai status\n' }).happened, 'all good');
});

test('55-41 /mirai notify test: quick, the argv, signs nothing', () => {
  assert.equal(COMMANDS['notify test'].quick, true);
  assert.deepEqual(COMMANDS['notify test'].argv({}), ['notify', 'test']);
  assert.deepEqual(checkCommand({ command: 'notify test' }), { args: { command: 'notify test' } });
});

// Unit 56 (56-9): /mirai metrics and /mirai escape are on the session list (not gates).
test('56-9: the argv for metrics and escape; their values checked', async () => {
  const { COMMANDS, checkCommand, GATES } = await import('../../src/mcp/tools/commands.js');
  assert.deepEqual(COMMANDS.metrics.argv({ week: true }), ['metrics', '--week']);
  assert.deepEqual(COMMANDS.metrics.argv({ since: '2026-12-01', json: true }), ['metrics', '--since', '2026-12-01', '--json']);
  assert.deepEqual(COMMANDS.metrics.argv({ tools: 'SAMPLE-91' }), ['metrics', '--tools', 'SAMPLE-91']);
  assert.deepEqual(COMMANDS.escape.argv({ ticket: 'SAMPLE-91', by: 'you', doc: 'prd' }), ['escape', 'SAMPLE-91', '--by', 'you', '--doc', 'prd']);
  assert.deepEqual(COMMANDS.escape.argv({ list: true }), ['escape', '--list']);
  assert.deepEqual(COMMANDS.report.argv({ json: true }), ['report', '--json']);
  assert.ok(!GATES.metrics && !GATES.escape);
  assert.ok(!checkCommand({ command: 'escape', ticket: 'SAMPLE-91', by: 'you' }).refused);
  assert.match(checkCommand({ command: 'escape', ticket: 'SAMPLE-91', by: 'boss' }).refused, /by is qa, you or production/);
  assert.match(checkCommand({ command: 'metrics', since: 'yesterday' }).refused, /since is a date/);
  assert.ok(!checkCommand({ command: 'metrics', week: true }).refused);
  assert.match(checkCommand({ command: 'report', week: true }).refused, /doesn't take week/);
});

// Unit 56d (K16): /mirai judge (a mark, a skip, a note, a control's start) and metrics --judged are on
// the session list; your minutes (judge --time) are a gate there: it answers with the terminal command.
test('56d K16: the argv for judge and metrics --judged; judge --time answers with the terminal command; the shapes checked', async () => {
  const { COMMANDS, checkCommand, GATES, miraiCommand } = await import('../../src/mcp/tools/commands.js');
  assert.deepEqual(COMMANDS.judge.argv({ ticket: 'BKT-70', docs: true }), ['judge', 'BKT-70', '--docs']);
  assert.deepEqual(COMMANDS.judge.argv({ ticket: 'BKT-70', note: '-read the docs' }), ['judge', '--note', 'BKT-70', '--', '-read the docs']);
  assert.deepEqual(COMMANDS.judge.argv({ ticket: 'BKT-70', skip: true, reason: 'not real work' }), ['judge', '--skip', 'BKT-70', '--', 'not real work']);
  assert.deepEqual(COMMANDS.judge.argv({ control: 'c1', start: true, size: 'S', type: 'ui' }), ['judge', '--control', 'c1', '--start', '--size', 'S', '--type', 'ui']);
  assert.deepEqual(COMMANDS.metrics.argv({ judged: true, md: true }), ['metrics', '--judged', '--md']);
  assert.ok(!GATES.judge && GATES['judge --time']);
  assert.equal(GATES['judge --time']({ ticket: 'BKT-70' }), 'mirai judge --time BKT-70');
  const r = await miraiCommand.run({ command: 'judge --time', ticket: 'BKT-70' }, { policy: { tools: {}, checkout: '/x' } });
  assert.equal(r.body.outcome, 'yours');
  assert.match(r.body.run_in_your_terminal, /mirai judge --time BKT-70$/);
  for (const ok of [{ ticket: 'BKT-70' }, { ticket: 'BKT-70', docs: true }, { ticket: 'BKT-70', note: 'one line' }, { ticket: 'BKT-70', skip: true, reason: 'why' }, { control: 'c1', start: true, size: 'M', type: 'bug' }, { control: 'c1', done: true }]) assert.equal(checkCommand({ command: 'judge', ...ok }).refused, undefined, JSON.stringify(ok));
  for (const [bad, re] of [[{}, /judge needs ticket/], [{ ticket: 'BKT-70', skip: true }, /needs ticket and reason/], [{ control: 'c1' }, /start or done/], [{ control: 'c1', start: true, done: true }, /start or done/], [{ control: 'c1', start: true, ticket: 'BKT-70' }, /nothing else/], [{ ticket: 'BKT-70', start: true }, /go with control/], [{ ticket: 'BKT-70', note: 'a\nb' }, /isn't a value/], [{ ticket: 'BKT-70', reason: 'x' }, /reason goes with skip/]]) assert.match(checkCommand({ command: 'judge', ...bad }).refused ?? '', re, JSON.stringify(bad));
  assert.equal(checkCommand({ command: 'metrics', judged: true, json: true }).refused, undefined);
  assert.match(checkCommand({ command: 'report', judged: true }).refused, /doesn't take judged/);
});

// Unit 57 (57-52 F182, 57-15, 57-56 (3) F192): /mirai help --all; /mirai metrics --cost-review; the
// session's skill text on interview and ticket files.
test('57-52, 57-15: help takes all (the full list); metrics takes cost_review and a marks file; the shapes checked', async () => {
  assert.deepEqual(COMMANDS.help.argv({}), ['help']);
  assert.deepEqual(COMMANDS.help.argv({ all: true }), ['help', '--all']);
  assert.equal(checkCommand({ command: 'help', all: true }).refused, undefined);
  assert.ok(!GATES.help);
  assert.deepEqual(COMMANDS.metrics.argv({ cost_review: true }), ['metrics', '--cost-review']);
  assert.deepEqual(COMMANDS.metrics.argv({ cost_review: true, set: '~/Projects/mirai/implementation/units/57-calibration/measurement-set.toml' }), ['metrics', '--cost-review', '--set', '~/Projects/mirai/implementation/units/57-calibration/measurement-set.toml']);
  assert.equal(checkCommand({ command: 'metrics', cost_review: true, set: 'implementation/units/57-calibration/measurement-set.toml' }).refused, undefined);
  for (const bad of ['../secrets.toml', 'a/../../b.toml', 'marks.json', 'a b.toml', '$HOME/x.toml']) assert.ok(checkCommand({ command: 'metrics', cost_review: true, set: bad }).refused, bad);
  assert.ok(!GATES.metrics);
  // The full list, through the CLI: help --all names commands the short list doesn't.
  const out = [];
  const err = [];
  const code = await main(['help', '--all'], { stdout: { write: (s) => out.push(s) }, stderr: { write: (s) => err.push(s) }, env: process.env, cwd: process.cwd() });
  const short = [];
  await main(['help'], { stdout: { write: (s) => short.push(s) }, stderr: { write: () => {} }, env: process.env, cwd: process.cwd() });
  assert.equal(code, 0, err.join(''));
  assert.ok(out.join('').length > short.join('').length, 'the full list is longer');
});

test('57-56 (F192): the session skill says never to write interview or ticket files by hand; /mirai ticket writes them', () => {
  const skill = readFileSync(fileURLToPath(new URL('../../registry/skills/mirai-docs/SKILL.md', import.meta.url)), 'utf8');
  assert.match(skill, /never write interview or ticket files by hand/);
  assert.match(skill, /\/mirai\s+ticket/);
  assert.match(MIRAI_COMMAND, /Never write interview or ticket files by hand: `\/mirai ticket "<one line>"` writes them/);
  assert.doesNotMatch(MIRAI_COMMAND, /git push/);
});
