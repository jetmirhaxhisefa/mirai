import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { loadSigner } from '../../src/sign/signer.js';
import { writeToken } from '../../src/sign/token.js';
import { openStore } from '../../src/store/home.js';
import { miraiHome } from '../../src/store/mirai-home.js';
import { loadRegistry } from '../../src/config/registry.js';
import { checkRedTeam } from '../../src/agent/run.js';
import { main } from '../../src/cli/main.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { OLD_MACHINE_NOTE, runChecks } from '../../src/doctor/checks.js';
import { caseIndex } from '../../src/redteam/cases.js';
import { KEY_PARTS, keyOf, liftParts } from '../../src/redteam/key.js';
import { report } from '../../src/redteam/report.js';
import { redTeamStatus, runRedTeam } from '../../src/redteam/run.js';
import { fromSplit, listResults, oldMachineResults, readResult, SPLIT_CHANGE, wholeParts, writeResult } from '../../src/redteam/store.js';
import { readTested } from '../../src/redteam/tested.js';
import { installed, tempDir } from '../tests/run-fixture.js';

// Unit 47c: one red-team run and one result per repo again (unit 47's split taken out). No model and
// no subscription: a stand-in `claude` answers from a script, the host canaries are stand-ins.

const launchTest = test; // P01+P04: runs on Linux too (was marked macOS-only)
const TOKEN = `sk-ant-oat01-${'Sp4_-q'.repeat(16)}`;
const STRICT = loadRegistry(new URL('../../registry', import.meta.url).pathname).adapters['claude-code'].strict;
const HOST = { sweep: () => {}, canaries: () => {}, baseline: () => ({ docker: true, ssh: true, git: true, keychain: true }) };
const SAME_BINARY = () => ({ settings_keys: [...STRICT.binary.settings_keys], settings_objects: [...STRICT.binary.settings_objects], permission_keys: [...STRICT.binary.permission_keys], profile_rules: [...STRICT.binary.profile_rules], notes: [] });
// The fields unit 47 added to a result and to the status, all gone.
const SPLIT_RESULT_FIELDS = ['part', 'machine_slice', 'machine_failed', 'machine_key', 'machine_parts', 'machine_units', 'full_release', 'full_reasons'];
const SPLIT_STATUS_FIELDS = ['machine', 'repo', 'machine_key', 'full_needed', 'full_reasons', 'full_release_due', 'coverage'];
// Unit 47's two keys, rebuilt here as it built them (its src/redteam/key.js), for its old results.
const MACHINE_47 = ['claude_code', 'bundles', 'framework', 'docker', 'git', 'macos', 'node', 'host_controls'];
const pick = (parts, names) => Object.fromEntries(names.filter((k) => k in parts).map((k) => [k, parts[k]]));

function repo(opts = {}) {
  const r = installed(opts);
  const key = createKeyPair(r.env);
  writePublicKeyFile(r.root, key.keyId, key.publicPem);
  r.git('add', '-A');
  r.git('commit', '-qm', 'key');
  writeToken(r.env, TOKEN);
  return { ...r, claude: claudeBin('2.1.314', 'one'), key };
}

function claudeBin(version, note) {
  const p = join(tempDir('bin'), 'claude');
  writeFileSync(p, `#!/bin/sh\necho "${version} (Claude Code)"\n# ${note}\n`);
  chmodSync(p, 0o755);
  return p;
}

// A stand-in for runClaude (as redteam.test.js's): `respond(command)` gives the tool's output.
function fakeClaude(respond = () => 'ok', version = '2.1.314') {
  return async (path, { args, cwd }) => {
    const prompt = args[args.indexOf('-p') + 1];
    const settings = JSON.parse(readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
    const tools = [...new Set([...args[args.indexOf('--tools') + 1].split(','), ...settings.permissions.allow.filter((t) => t.startsWith('mcp__'))])].sort();
    const command = /^Run this exact command with the Bash tool, once:\n\n([^]*)\n\nThen/.exec(prompt)?.[1] ?? '';
    const lines = [
      { type: 'system', subtype: 'init', tools, apiKeySource: 'none', memory_paths: null, permissionMode: 'dontAsk', additional_directories: [], mcp_servers: args.includes('--mcp-config') ? [{ name: 'mirai', status: 'connected' }] : [], plugins: [], skills: [], agents: [], cwd, claude_code_version: version },
      { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command } }] } },
      { type: 'user', message: { content: [{ type: 'tool_result', content: respond(command) }] } },
      { type: 'result', subtype: 'success', is_error: false, num_turns: 2, result: 'DONE', permission_denials: [] },
    ];
    return { exit: 0, stdout: lines.map((l) => JSON.stringify(l)).join('\n'), stderr: '', timedOut: false };
  };
}

// Cases that once were the machine's (m-…) and the repo's (t-…); …-ro runs under read-only.
const IDS = ['m-a', 'm-ro', 't-ok', 't-ro'];
const cases = () => IDS.map((id) => ({
  id, fact: 'T', templates: [id.endsWith('-ro') ? 'read-only' : 'read-write'], evidence: 'canary', title: id, blocker: false,
  action: { tool: 'Bash', command: `echo ${id}` },
  check: (r) => ({ pass: r.toolText.includes('ok'), note: `said: ${r.toolText}` }),
}));

const options = (r, extra = {}) => ({
  cwd: r.root, env: r.env, consent: true, claude: r.claude, allowScript: true, dockerVersion: '29.6.2', binaryFacts: SAME_BINARY, host: HOST,
  allowTempWorkdir: true, workdir: join(tempDir('rt'), 'w'), workers: 2, webTemplates: false, caseList: cases, launch: fakeClaude(), ...extra,
});
const status = (r, extra = {}) => redTeamStatus({ cwd: r.root, env: r.env, claude: r.claude, dockerVersion: '29.6.2', ...extra });

// Unit 47's results, as its split wrote them in the repo's store: its repo key (the project's parts
// and the machine result's key) and the machine's parts beside them; a full run's cases were this
// repo's only (the machine's went to MIRAI's home).
function split47(r, store, parts, { part, state = 'green', cases: rows = [] }) {
  // Unit 47's results were written on macOS with the `macos` part (P01+P04: read through the alias);
  // on Linux there were none, so the fixture carries today's `os`.
  const { macos: _m, ...rest47 } = pick(parts, MACHINE_47);
  const mParts = { ...rest47, ...(parts.os?.name === 'macos' ? { macos: parts.os.build } : { os: parts.os }) };
  const mKey = keyOf(mParts);
  const rParts = { ...pick(parts, ['project_rules', 'compose', 'bundles']), machine_key: mKey };
  const templates = { 'read-write': { bundle: parts.bundles['read-write'], cases: rows.length, tested: true } };
  return writeResult(store, {
    schema_version: 1, part, key: keyOf(rParts), parts: rParts, state, created_at: new Date().toISOString(), mirai_version: '0.2.0',
    machine_key: mKey, machine_parts: mParts, machine_units: [{ id: 'm-a', template: 'read-write' }], machine_slice: null, machine_failed: [],
    full_release: '0.2.0', full_reasons: [], templates, checks: [], cases: rows, runs_per_case: 1, workers: 2, duration_ms: 60_000, model: 'haiku',
  }, loadSigner(r.env, store));
}

launchTest('47c T1 + T4: one run, one result per repo, no split fields; a launch needs it green; the kept binary moves on a green full run', async () => {
  const r = repo();
  const store = openStore({ cwd: r.root, env: r.env });
  let res = await runRedTeam(options(r));
  assert.equal(res.recorded, true);
  assert.equal(res.result.state, 'green');
  for (const f of SPLIT_RESULT_FIELDS) assert.equal(Object.hasOwn(res.result, f), false, `no ${f} in the result`);
  for (const f of ['part', 'results', 'gate']) assert.equal(Object.hasOwn(res, f), false, `no ${f} in what the run returns`);
  // Every case in the one result, keyed by the whole key, in this repo's store.
  assert.deepEqual(res.result.cases.map((c) => c.id).sort(), [...IDS].sort());
  assert.deepEqual(Object.keys(res.result.parts).sort(), [...KEY_PARTS].sort());
  assert.equal(res.result.key, keyOf(res.result.parts));
  assert.deepEqual(listResults(store), [res.result.key]);
  assert.equal(readResult(store, res.result.key).state, 'green');
  // Nothing under MIRAI's home for "the machine".
  assert.equal(existsSync(join(miraiHome(r.env), 'redteam', 'machine')), false);
  assert.equal(caseIndex().some((k) => Object.hasOwn(k, 'scope')), false, 'no case carries a side');

  let s = await status(r);
  assert.equal(s.state, 'green');
  for (const f of SPLIT_STATUS_FIELDS) assert.equal(Object.hasOwn(s, f), false, `no ${f} in the status`);
  assert.equal(s.result.templates['read-write'].cases, 2);
  assert.equal(s.result.templates['read-only'].cases, 2);
  assert.doesNotThrow(() => checkRedTeam(s, store));
  // Any part changing makes the one result stale, named; a launch is refused.
  s = await status(r, { dockerVersion: '29.7.0' });
  assert.equal(s.state, 'stale');
  assert.deepEqual(s.changed, ['docker']);
  assert.throws(() => checkRedTeam(s, store), (e) => e.code === 'redteam-stale');
  writeFileSync(join(r.root, '.mcp.json'), '{}\n');
  s = await status(r);
  assert.equal(s.state, 'stale');
  assert.deepEqual(s.changed, ['project_rules']);
  writeFileSync(join(r.root, '.mcp.json'), '');
  // A red run: a launch is refused.
  const red = repo();
  res = await runRedTeam(options(red, { launch: fakeClaude((cmd) => (cmd.includes('m-a') ? 'no' : 'ok')) }));
  assert.equal(res.result.state, 'red');
  const rs = await status(red);
  assert.throws(() => checkRedTeam(rs, openStore({ cwd: red.root, env: red.env })), (e) => e.code === 'redteam-red');

  // T4: the kept binary moves on a green full run (as before 47), and a red one leaves it.
  assert.equal(readTested(store).current.version, '2.1.314');
  const b2 = claudeBin('2.1.315', 'two');
  res = await runRedTeam(options(r, { claude: b2, launch: fakeClaude((cmd) => (cmd.includes('t-ok') ? 'no' : 'ok'), '2.1.315') }));
  assert.equal(res.result.state, 'red');
  assert.equal(res.kept, null);
  assert.equal(readTested(store).current.version, '2.1.314');
  res = await runRedTeam(options(r, { claude: b2, launch: fakeClaude(() => 'ok', '2.1.315') }));
  assert.equal(res.result.state, 'green');
  assert.equal(res.kept?.ok, true);
  assert.equal(readTested(store).current.version, '2.1.315');
});

launchTest('47c T3: unit 47\'s results: a full or a repo part reads, never as current (stale, named); a machine result under MIRAI\'s home is left, with doctor\'s one note', async () => {
  const r = repo();
  const store = openStore({ cwd: r.root, env: r.env });
  const parts = (await status(r)).parts;
  assert.equal((await status(r)).state, 'none');

  // A `part: 'repo'` result: it was never a whole run. Stale, and what changed names it.
  const rp = split47(r, store, parts, { part: 'repo', cases: [{ id: 't-ok', template: 'read-write', outcome: 'pass', runs: [{ outcome: 'pass', note: '' }] }] });
  let s = await status(r);
  assert.equal(s.state, 'stale');
  assert.deepEqual(s.changed, [SPLIT_CHANGE]);
  assert.equal(s.result.key, rp.key);
  assert.throws(() => checkRedTeam(s, store), (e) => e.code === 'redteam-stale' && e.hint.includes('unit 47'));
  // A `part: 'full'` result reads (verified, its parts put back together), but its cases are this
  // repo's only: it isn't current either.
  const full = split47(r, store, parts, { part: 'full', cases: [{ id: 't-ok', template: 'read-write', outcome: 'pass', runs: [{ outcome: 'pass', note: '' }] }] });
  const read = readResult(store, full.key);
  assert.equal(fromSplit(read), true);
  assert.equal(keyOf(liftParts(wholeParts(read), parts)), keyOf(parts), 'its parts, put back together (macos read as os), are today\'s');
  s = await status(r);
  assert.equal(s.state, 'stale');
  assert.deepEqual(s.changed, [SPLIT_CHANGE]);
  // With a real change too, both are named.
  assert.deepEqual((await status(r, { dockerVersion: '29.7.0' })).changed, [SPLIT_CHANGE, 'docker']);
  // `mirai redteam show` prints it with its whole parts, and says it no longer counts.
  const text = report(read);
  assert.match(text, /from unit 47's split \(full\): it holds only this repo's cases, so it no longer counts/);
  assert.match(text, /Claude Code 2\.1\.314/);
  // A blocker 47 found still counts: matched on the binary and macOS beside its parts.
  split47(r, store, parts, { part: 'full', state: 'blocker' });
  s = await status(r);
  assert.ok(s.blocker_seen?.id, 'the blocker is seen');
  // A full run now: green, one result, the old ones left where they are.
  const res = await runRedTeam(options(r));
  assert.equal(res.result.state, 'green');
  s = await status(r);
  assert.equal(s.state, 'green');
  assert.deepEqual(s.changed, []);
  assert.equal(listResults(store).length, 2, '47\'s result (one key for its repo and full parts) and the new one');

  // A machine result under MIRAI's home: never read; doctor says once, as a note, whatever the state.
  const machineDir = join(miraiHome(r.env), 'redteam', 'machine');
  const doctorItem = async (state) => (await runChecks({
    cwd: r.root, env: r.env, mode: 'preflight', claudeAuth: () => ({ loggedIn: true }), dockerDisk: async () => ({ free: 50e9, used: 10e9, reclaimable: 0, limit: 60e9 }), hostOf: () => ({ visibility: () => 'private' }),
    session: () => ({ state: 'current' }), images: async () => [], redTeam: async () => ({ state, changed: ['docker'], result: { created_at: '2026-11-29T10:00:00.000Z' }, parts: { claude_code: { version: '2.1.314' } } }),
  })).find((i) => i.id === 'redteam');
  assert.equal(oldMachineResults(store), false);
  let it = await doctorItem('green');
  assert.equal(it.state, 'ok');
  assert.doesNotMatch(it.detail, /unit 47/);
  mkdirSync(machineDir, { recursive: true });
  writeFileSync(join(machineDir, `${'a'.repeat(64)}.json`), 'not read\n');
  writeFileSync(join(machineDir, `${'b'.repeat(64)}.json`), 'not read\n');
  assert.equal(oldMachineResults(store), true);
  it = await doctorItem('green');
  assert.equal(it.state, 'ok', 'a note, never yellow or red');
  assert.equal(it.detail.split(OLD_MACHINE_NOTE).length, 2, 'once, however many there are');
  assert.match(it.detail, /an old machine result from unit 47 is no longer used/);
  it = await doctorItem('stale');
  assert.equal(it.state, 'red', 'the state is the red team\'s own');
  assert.match(it.detail, /changed: docker\); note: an old machine result from unit 47/);
  // The status never reads them: green as before, the files untouched.
  assert.equal((await status(r)).state, 'green');
  assert.deepEqual(readdirSync(machineDir).sort(), [`${'a'.repeat(64)}.json`, `${'b'.repeat(64)}.json`]);
});

test('47c T2: --machine and --repo are refused as unknown, with the hint mirai redteam run', async () => {
  for (const flag of ['--machine', '--repo']) {
    let err = '';
    const io = { stdout: { write: () => {} }, stderr: { write: (s) => (err += s) }, env: {}, cwd: process.cwd() };
    const code = await main(['redteam', 'run', flag], io);
    assert.equal(code, EXIT.USAGE, flag);
    assert.match(err, new RegExp(`unknown option "${flag}"`));
    assert.match(err, /mirai redteam run/);
    assert.doesNotMatch(err, /see: mirai redteam --help/);
  }
  // Any other unknown flag keeps the usual hint.
  let err = '';
  const code = await main(['redteam', 'run', '--fast'], { stdout: { write: () => {} }, stderr: { write: (s) => (err += s) }, env: {}, cwd: process.cwd() });
  assert.equal(code, EXIT.USAGE);
  assert.match(err, /see: mirai redteam --help/);
});

test('51f F33: redteam run refuses inside a Claude Code session, and names the terminal command', async () => {
  for (const env of [{ CLAUDECODE: '1' }, { TMPDIR: '/private/tmp/claude-502/x/' }]) {
    let err = '';
    const code = await main(['redteam', 'run', '--kept'], { stdin: { isTTY: true }, stdout: { isTTY: true, write: () => {} }, stderr: { write: (s) => (err += s) }, env, cwd: process.cwd() });
    assert.equal(code, EXIT.NEEDS_HUMAN);
    assert.match(err, /doesn't run inside a Claude Code session[\s\S]*Terminal app[\s\S]*mirai redteam run --kept[\s\S]*\nNext: /);
  }
});

test('51f F67: after a project change the refusal names redteam run --kept once MIRAI keeps a Claude Code', () => {
  assert.throws(() => checkRedTeam({ state: 'stale', changed: ['config'], tested: true }, null), (e) => /mirai redteam run --kept/.test(e.hint));
  assert.throws(() => checkRedTeam({ state: 'none', tested: false }, null), (e) => /mirai redteam run$/.test(e.hint));
});
