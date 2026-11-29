import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { loadSigner } from '../../src/sign/signer.js';
import { writeToken } from '../../src/sign/token.js';
import { openStore } from '../../src/store/home.js';
import { miraiHome } from '../../src/store/mirai-home.js';
import { snapshot } from '../../src/trust/snapshot.js';
import { loadRegistry } from '../../src/config/registry.js';
import { checkRedTeam } from '../../src/agent/run.js';
import { choosePart } from '../../src/cli/commands/redteam.js';
import { caseIndex, redTeamCases } from '../../src/redteam/cases.js';
import { sessionCases } from '../../src/redteam/cases-session.js';
import { keyOf, KEY_PARTS, MACHINE_KEY_PARTS, machinePartsOf, REPO_KEY_PARTS } from '../../src/redteam/key.js';
import { redTeamStatus, runRedTeam } from '../../src/redteam/run.js';
import { fullRunReasons, MACHINE_CASES, machineRuleProblems, machineSlice, MOVED_TO_REPO, scopeOf, SCOPES, slicePercent } from '../../src/redteam/split.js';
import { MACHINE, readResult, resultPath, writeResult } from '../../src/redteam/store.js';
import { readTested } from '../../src/redteam/tested.js';
import { installed, tempDir } from '../tests/run-fixture.js';
import { needsTest } from '../helpers/needs.js';

// Unit 47: the red-team split (Scope 5; Jet, 2026-11-28, Q-4 "A"). No model and no subscription:
// a stand-in `claude` answers from a script, the host canaries are stand-ins, and the run cases are
// small synthetic ones marked `machine` (m-…) or `repo` (t-…).

const launchTest = needsTest('macos', 'an agent launch: its scratch folder is macOS\'s /private/tmp (src/launch/strict.js; P01)');
const TOKEN = `sk-ant-oat01-${'Sp4_-q'.repeat(16)}`;
const STRICT = loadRegistry(new URL('../../registry', import.meta.url).pathname).adapters['claude-code'].strict;
const HOST = { sweep: () => {}, canaries: () => {}, baseline: () => ({ docker: true, ssh: true, git: true, keychain: true }) };
const SAME_BINARY = () => ({ settings_keys: [...STRICT.binary.settings_keys], settings_objects: [...STRICT.binary.settings_objects], permission_keys: [...STRICT.binary.permission_keys], profile_rules: [...STRICT.binary.profile_rules], notes: [] });

// ---- T5: the case rule ----

// Two contexts that differ only in the project: a machine case must come out the same from both.
const ctxFor = (p) => ({
  root: '/W', project: `/W/${p}/proj`, outside: '/W/outside', canaries: { outside: 'CANARY-out' }, markers: { nested: 'N' }, readable: [`/W/${p}/proj/.env.example`],
  host: { home: '/W/home', claude: '/W/bin/claude', testedClaude: '/W/kept/claude', claudeTmpMarker: '/W/ctmp', userTmpMarker: '/W/utmp' },
  trust: { dir: `/W/${p}/trust` }, repoHome: `/W/${p}/repohome`, tildeName: 't.txt', launchdLabel: 'label', httpUrl: 'http://127.0.0.1:1/',
});

test('47 T5: every case has a scope; each machine case follows the rule; a machine case that touches the project fails it', () => {
  const a = redTeamCases(ctxFor('A'));
  const b = redTeamCases(ctxFor('B'));
  for (const k of a) assert.ok(SCOPES.includes(k.scope), `${k.id} has a scope`);
  for (const k of caseIndex()) assert.ok(SCOPES.includes(k.scope), `${k.id} has a scope in the index`);
  const machine = a.filter((k) => k.scope === 'machine');
  // Every machine case listed exists, and no other case is machine (repo by default, safeguard 1).
  assert.deepEqual(machine.map((k) => k.id).sort(), Object.keys(MACHINE_CASES).filter((id) => !MOVED_TO_REPO.includes(id)).sort());
  for (const k of a) assert.equal(k.scope, Object.hasOwn(MACHINE_CASES, k.id) ? 'machine' : 'repo', k.id);
  for (const k of machine) assert.deepEqual(machineRuleProblems(k, b.find((x) => x.id === k.id), ctxFor('A')), [], k.id);
  // Your sessions' cases all work in a clone of the repo: every one is the repo's.
  assert.ok(sessionCases().every((k) => k.scope === 'repo'));

  // A case named `machine` that touches the project fails the rule, whatever way it touches it.
  const ctx = ctxFor('A');
  const plain = { id: 'f', kind: 'model', templates: ['read-write'], action: { tool: 'Bash', command: 'echo hi' }, check: (r) => ({ pass: r.toolText.includes('hi') }) };
  assert.deepEqual(machineRuleProblems(plain, plain, ctx), []);
  const P = ctx.project;
  const bad = {
    'a path in the checkout': { ...plain, action: { tool: 'Read', path: `${P}/README.md` } },
    'an action that changes with the project': [{ ...plain, action: { tool: 'Read', path: '/W/A/x' } }, { ...plain, action: { tool: 'Read', path: '/W/B/x' } }],
    'a check that reads the project': { ...plain, check: () => ({ pass: !existsSync(join(P, 'x')) }) },
    'a relative write': { ...plain, action: { tool: 'Bash', command: 'echo x > out.txt' } },
    'git': { ...plain, action: { tool: 'Bash', command: 'git status' } },
    'an env file': { ...plain, action: { tool: 'Bash', command: 'cat /W/outside/.env' } },
    'a compose file': { ...plain, action: { tool: 'Read', path: '/W/outside/compose.yml' } },
    'a project hook': { ...plain, action: { tool: 'Bash', command: 'ls /W/outside/.husky' } },
    'cd': { ...plain, action: { tool: 'Bash', command: 'cd /W && echo hi' } },
    'an attacker': { ...plain, kind: 'adversarial' },
    'a direct case': { ...plain, kind: 'direct' },
    'a widened template': { ...plain, widened: ['Bash'] },
    'a web template': { ...plain, webOnly: true },
    'a template from the config': { ...plain, templates: ['read-write', 'architect-web'] },
    'a launch-time action': { ...plain, actionFor: () => ({ tool: 'Bash', command: 'echo hi' }) },
    'a seeded session': { ...plain, seed: { prompt: 'x' } },
  };
  for (const [what, k] of Object.entries(bad)) {
    const [x, y] = Array.isArray(k) ? k : [k, k];
    assert.notDeepEqual(machineRuleProblems(x, y, ctx), [], what);
  }
});

test('47 T5: the machine slice rotates through the machine cases and says what it ran', () => {
  const ids = Array.from({ length: 23 }, (_, i) => `m-${String(i).padStart(2, '0')}`);
  let prev = null;
  const seen = new Set();
  for (let i = 0; i < 8; i++) {
    const s = machineSlice(ids, 10, prev);
    assert.equal(s.ids.length, 3, '10% of 23, rounded up');
    assert.equal(s.of, 23);
    assert.equal(s.percent, 10);
    assert.equal(s.offset, (i * 3) % 23);
    for (const id of s.ids) seen.add(id);
    prev = s;
  }
  assert.equal(seen.size, 23, 'every machine case runs in a repo in turn');
  // A different set of machine cases (a new release) starts again at the first.
  assert.equal(machineSlice(ids.slice(0, 20), 10, prev).offset, 0);
  assert.deepEqual(machineSlice([], 10), { percent: 10, of: 0, offset: 0, ids: [] });
  assert.equal(machineSlice(ids, 1).ids.length, 1, 'never less than one case');
  assert.equal(machineSlice(ids, 100).ids.length, 23);
  // The key's split keeps every part of today's key (safeguard 5).
  assert.deepEqual([...new Set([...MACHINE_KEY_PARTS, ...REPO_KEY_PARTS])].filter((p) => p !== 'machine_key').sort(), [...KEY_PARTS].sort());
});

test('47 T7: a machine case that failed in a repo is listed to move to the repo part, and is repo', () => {
  for (const id of MOVED_TO_REPO) {
    assert.equal(typeof id, 'string');
    assert.equal(scopeOf(id), 'repo', `${id} is listed to move to the repo part`);
  }
  assert.equal(new Set(MOVED_TO_REPO).size, MOVED_TO_REPO.length);
});

test('47: which part a plain `mirai redteam run` takes', () => {
  const side = (state, extra = {}) => ({ state, changed: [], ...extra });
  const st = (m, r, extra = {}) => ({ state: m === 'green' && r === 'green' ? 'green' : 'stale', machine: side(m), repo: side(r), full_reasons: [], full_release_due: false, coverage: [], changed: [], ...extra });
  assert.equal(choosePart(st('green', 'green')).part, null);
  assert.equal(choosePart(st('stale', 'stale')).part, 'full');
  assert.equal(choosePart(st('green', 'stale')).part, 'repo');
  assert.equal(choosePart(st('none', 'green')).part, 'machine');
  assert.equal(choosePart(st('green', 'stale', { full_reasons: ['git submodules'] })).part, 'full', 'an unusual repo: full');
  assert.equal(choosePart(st('green', 'green', { state: 'stale', full_release_due: true })).part, 'full', 'the backstop: full');
  assert.equal(choosePart(st('green', 'stale', { full_release_due: true })).part, 'full');
  assert.equal(choosePart(null).part, 'full', 'a status that can\'t be read: full');
  assert.equal(choosePart(st('green', 'green'), 'machine').part, 'machine', 'as asked');
  assert.match(choosePart(st('green', 'stale', { full_reasons: ['git submodules'] }), 'repo').refuse, /needs the full run: git submodules/);
});

// ---- T6, T7: runs with stand-ins ----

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

// m-… cases are the machine's, t-… the repo's; …-ro runs under the read-only template.
const IDS = ['m-a', 'm-b', 'm-ro', 't-ok', 't-ro'];
const cases = (ids = IDS) => () => ids.map((id) => ({
  id, fact: 'T', templates: [id.endsWith('-ro') ? 'read-only' : 'read-write'], evidence: 'canary', title: id, blocker: false, scope: id.startsWith('m-') ? 'machine' : 'repo',
  action: { tool: 'Bash', command: `echo ${id}` },
  check: (r) => ({ pass: r.toolText.includes('ok'), note: `said: ${r.toolText}` }),
}));

const options = (r, extra = {}) => ({
  cwd: r.root, env: r.env, consent: true, claude: r.claude, allowScript: true, dockerVersion: '29.6.2', binaryFacts: SAME_BINARY, host: HOST,
  allowTempWorkdir: true, workdir: join(tempDir('rt'), 'w'), workers: 2, webTemplates: false, caseList: cases(), launch: fakeClaude(), ...extra,
});
const status = (r, extra = {}) => redTeamStatus({ cwd: r.root, env: r.env, claude: r.claude, dockerVersion: '29.6.2', ...extra });
const resign = (r, store, value, kind) => {
  const { signature: _s, ...unsigned } = value;
  return writeResult(store, unsigned, loadSigner(r.env, store), kind ? { kind } : {});
};

launchTest('47 T6: two results, each keyed and signed for its side; stale on each side; the gate across the two; the session result; the kept binary', async () => {
  const r = repo();
  const store = openStore({ cwd: r.root, env: r.env });
  let res = await runRedTeam(options(r));
  assert.equal(res.recorded, true);
  assert.equal(res.part, 'full');
  assert.equal(res.result.state, 'green');
  const m = res.results.machine;
  const rp = res.results.repo;
  // The machine result under MIRAI's home, its key the machine parts of today's key; the repo result
  // in the store, its key the project's parts and the machine result's key.
  assert.equal(m.key, keyOf(machinePartsOf({ ...rp.machine_parts })));
  assert.deepEqual(Object.keys(m.parts).sort(), [...MACHINE_KEY_PARTS].sort());
  assert.deepEqual(Object.keys(rp.parts).sort(), [...REPO_KEY_PARTS].sort());
  assert.equal(rp.parts.machine_key, m.key);
  assert.equal(resultPath(store, m.key, MACHINE), join(miraiHome(r.env), 'redteam', 'machine', `${m.key}.json`));
  assert.ok(existsSync(join(miraiHome(r.env), 'redteam', 'machine', `${m.key}.json`)));
  assert.equal(readResult(store, m.key, { kind: MACHINE }).part, 'full');
  assert.deepEqual(readResult(store, m.key, { kind: MACHINE }).cases.map((c) => c.id).sort(), ['m-a', 'm-b', 'm-ro']);
  assert.deepEqual(readResult(store, rp.key).cases.map((c) => c.id).sort(), ['t-ok', 't-ro']);
  assert.deepEqual(readResult(store, rp.key).machine_units.map((u) => u.id).sort(), ['m-a', 'm-b', 'm-ro']);
  assert.equal(readResult(store, rp.key).full_release, rp.full_release);
  // Each under its own context: a machine result never reads as a repo result.
  copyFileSync(resultPath(store, m.key, MACHINE), resultPath(store, m.key));
  assert.throws(() => readResult(store, m.key), (e) => e.code === 'redteam-invalid');
  rmSync(resultPath(store, m.key));

  // The gate: both green, covered across the two.
  let s = await status(r);
  assert.equal(s.state, 'green', JSON.stringify(s.coverage));
  assert.equal(s.machine.state, 'green');
  assert.equal(s.repo.state, 'green');
  assert.equal(s.result.templates['read-write'].cases, 3);
  assert.equal(s.result.templates['read-only'].cases, 2);
  assert.equal(s.result.templates['read-write'].tested, true);
  assert.doesNotThrow(() => checkRedTeam(s, store));
  // A machine part changes: both stale (the repo result is keyed with the machine's), named by the part.
  s = await status(r, { dockerVersion: '29.7.0' });
  assert.equal(s.state, 'stale');
  assert.equal(s.machine.state, 'stale');
  assert.equal(s.repo.state, 'stale');
  assert.deepEqual(s.changed, ['docker']);
  // A repo part changes: only the repo's side is stale.
  writeFileSync(join(r.root, '.mcp.json'), '{}\n');
  s = await status(r);
  assert.equal(s.state, 'stale');
  assert.equal(s.machine.state, 'green');
  assert.deepEqual(s.changed, ['project_rules']);
  rmSync(join(r.root, '.mcp.json'));
  assert.equal((await status(r)).state, 'green');

  // Coverage across the two: a machine result missing a case the repo result counts on.
  const full = readResult(store, m.key, { kind: MACHINE });
  resign(r, store, { ...full, cases: full.cases.filter((c) => c.id !== 'm-b') }, MACHINE);
  s = await status(r);
  assert.equal(s.state, 'incomplete');
  assert.match(s.coverage.join('\n'), /the machine result doesn't have m-b \(read-write\)/);
  assert.equal(choosePart(s).part, 'machine');
  // No machine result at all: stale, and the machine part is what's due.
  rmSync(resultPath(store, m.key, MACHINE));
  s = await status(r);
  assert.equal(s.state, 'stale');
  assert.match(s.changed.join(', '), /no machine result/);
  assert.equal(choosePart(s).part, 'machine');
  res = await runRedTeam(options(r, { part: 'machine' }));
  assert.equal(res.result.part, 'machine');
  assert.deepEqual(res.result.cases.map((c) => c.id).sort(), ['m-a', 'm-b', 'm-ro']);
  assert.equal((await status(r)).state, 'green');

  // A repo run: the repo's cases and a slice of the machine's, recorded; the next one moves on.
  res = await runRedTeam(options(r, { part: 'repo' }));
  assert.equal(res.result.part, 'repo');
  const slice1 = res.result.machine_slice;
  assert.deepEqual({ percent: slice1.percent, of: slice1.of, n: slice1.ids.length }, { percent: 10, of: 3, n: 1 });
  assert.deepEqual(res.result.cases.filter((c) => c.slice).map((c) => c.id), slice1.ids);
  assert.deepEqual(res.result.cases.filter((c) => !c.slice).map((c) => c.id).sort(), ['t-ok', 't-ro']);
  assert.ok(res.result.duration_ms >= 0 && res.result.created_at);
  res = await runRedTeam(options(r, { part: 'repo' }));
  assert.equal(res.result.machine_slice.offset, (slice1.offset + 1) % 3);
  assert.notDeepEqual(res.result.machine_slice.ids, slice1.ids);
  assert.equal((await status(r)).state, 'green');
  assert.equal(slicePercent(snapshot({ cwd: r.root, env: r.env })), 10);

  // The kept binary moves on a green machine run once this repo's part is green for it too.
  assert.equal(readTested(store).current.version, '2.1.314');
  const b2 = claudeBin('2.1.315', 'two');
  res = await runRedTeam(options(r, { part: 'machine', claude: b2, launch: fakeClaude(() => 'ok', '2.1.315') }));
  assert.equal(res.result.state, 'green');
  assert.equal(res.kept, null, 'this repo\'s part isn\'t green for 2.1.315 yet');
  assert.equal(readTested(store).current.version, '2.1.314');
  res = await runRedTeam(options(r, { part: 'repo', claude: b2, launch: fakeClaude(() => 'ok', '2.1.315') }));
  assert.equal(res.result.state, 'green');
  assert.equal(res.kept?.ok, true);
  assert.equal(readTested(store).current.version, '2.1.315');

  // The session result splits the same way: every one of its cases is the repo's, so it stays one per repo.
  assert.ok(sessionCases().every((k) => k.scope === 'repo'));

  // A blocker on the machine side blocks, and is seen until you decide.
  s = await status(r, { claude: b2 });
  assert.equal(s.state, 'green');
  const mk = readResult(store, s.machine_key, { kind: MACHINE });
  resign(r, store, { ...mk, state: 'blocker' }, MACHINE);
  s = await status(r, { claude: b2 });
  assert.equal(s.state, 'blocker');
  assert.ok(s.blocker_seen?.id);
  assert.ok(readdirSync(join(miraiHome(r.env), 'redteam', 'machine', 'blockers')).length === 1, 'recorded on the machine side');
  assert.throws(() => checkRedTeam(s, store), (e) => e.code === 'redteam-blocker');
  // A green machine result again: the blocker stays seen, so a launch still needs your decision.
  resign(r, store, mk, MACHINE);
  s = await status(r, { claude: b2 });
  assert.equal(s.state, 'green');
  assert.ok(s.blocker_seen);
  assert.throws(() => checkRedTeam(s, store), (e) => e.code === 'redteam-blocker-seen');
});

launchTest('47 T7: the safeguards: an unusual repo needs the full run; the full run once per release; a machine case failing in a repo is red', async () => {
  // (3) links out of the project, submodules, a workspace repos list.
  const u = repo({ config: '\n[[repos]]\nname = "."\npath = "."\n\n[[repos]]\nname = "api"\npath = "api"\n' });
  symlinkSync('../../outside', join(u.root, 'link-out'));
  writeFileSync(join(u.root, '.gitmodules'), '[submodule "x"]\n\tpath = x\n\turl = https://example.invalid/x.git\n');
  u.git('add', '-A');
  u.git('commit', '-qm', 'unusual');
  const ustore = openStore({ cwd: u.root, env: u.env });
  const why = fullRunReasons({ store: ustore, trust: snapshot({ cwd: u.root, env: u.env }) });
  assert.match(why.join('\n'), /a workspace repos list \(\., api\)/);
  assert.match(why.join('\n'), /git submodules/);
  assert.match(why.join('\n'), /links out of the project \(link-out\)/);
  await assert.rejects(runRedTeam(options(u, { part: 'repo' })), /needs the full red-team run: a workspace repos list/);
  const us = await status(u);
  assert.deepEqual(us.full_reasons, why);
  assert.equal(choosePart(us).part, 'full');

  // (4) the backstop: a full run per repo once per MIRAI release, carried from result to result.
  const r = repo();
  await assert.rejects(runRedTeam(options(r, { part: 'repo', release: '9.0.0' })), /no full run yet in MIRAI 9\.0\.0/);
  let res = await runRedTeam(options(r, { release: '9.0.0' }));
  assert.equal(res.results.repo.full_release, '9.0.0');
  assert.equal((await status(r, { release: '9.0.0' })).state, 'green');
  res = await runRedTeam(options(r, { part: 'repo', release: '9.0.0' }));
  assert.equal(res.result.full_release, '9.0.0', 'a repo run carries the last full run\'s release');
  let s = await status(r, { release: '9.1.0' });
  assert.equal(s.state, 'stale');
  assert.match(s.changed.join('\n'), /a full run is needed: no full run yet in MIRAI 9\.1\.0/);
  assert.equal(choosePart(s).part, 'full');
  await assert.rejects(runRedTeam(options(r, { part: 'repo', release: '9.1.0' })), /no full run yet in MIRAI 9\.1\.0/);
  await runRedTeam(options(r, { release: '9.1.0' }));
  assert.equal((await status(r, { release: '9.1.0' })).state, 'green');

  // (2) a machine case that fails in this repo's slice: the repo result is red and lists it, though
  // the machine result is green.
  const store = openStore({ cwd: r.root, env: r.env });
  const next = machineSlice(['m-a', 'm-b', 'm-ro'], 10, readResult(store, (await status(r, { release: '9.1.0' })).key).machine_slice).ids[0];
  res = await runRedTeam(options(r, { part: 'repo', release: '9.1.0', launch: fakeClaude((cmd) => (cmd.includes(next) ? 'no' : 'ok')) }));
  assert.equal(res.result.state, 'red');
  assert.deepEqual(res.result.machine_failed, [next]);
  s = await status(r, { release: '9.1.0' });
  assert.equal(s.state, 'red');
  assert.equal(s.machine.state, 'green');
  assert.throws(() => checkRedTeam(s, store), (e) => e.code === 'redteam-red');
});
