import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { loadSigner } from '../../src/sign/signer.js';
import { writeToken } from '../../src/sign/token.js';
import { openStore } from '../../src/store/home.js';
import { loadRegistry } from '../../src/config/registry.js';
import { keyOf } from '../../src/redteam/key.js';
import { redTeamPlan, redTeamStatus, runRedTeam } from '../../src/redteam/run.js';
import { report } from '../../src/redteam/report.js';
import { main } from '../../src/cli/main.js';
import { kindLine, restHash, runKind, stateWords } from '../../src/redteam/short.js';
import { readResult, resultPath, writeResult } from '../../src/redteam/store.js';
import { installed, tempDir } from '../tests/run-fixture.js';
import { needsTest } from '../helpers/needs.js';

const launchTest = needsTest('macos', 'an agent launch: its scratch folder is macOS\'s /private/tmp (src/launch/strict.js; P01)');

// Unit 52 (52-24..52-28): the short red team. The rules on signed results written by hand; one run
// through runRedTeam with synthetic cases and a stand-in claude (no model).

const TOKEN = `sk-ant-oat01-${'Rt7_-q'.repeat(16)}`;
const H = (c) => c.repeat(64);
const PARTS = { claude_code: { version: '2.1.314', sha256: H('a') }, bundles: { 'read-write': H('b'), 'read-only': H('c') }, framework: H('d'), docker: '29.6.2', git: 'git version 2.39.5', macos: '25G229', node: 'v22.23.2', project_rules: H('e'), host_controls: ['keychain'], compose: H('f') };
const REST = { 'read-write': H('1'), 'read-only': H('2') };

function repo() {
  const r = installed();
  const key = createKeyPair(r.env);
  writePublicKeyFile(r.root, key.keyId, key.publicPem);
  r.git('add', '-A');
  r.git('commit', '-qm', 'key');
  writeToken(r.env, TOKEN);
  const store = openStore({ cwd: r.root, env: r.env });
  return { ...r, store, signer: loadSigner(r.env, store) };
}
const result = (parts, extra = {}) => ({
  schema_version: 1, key: keyOf(parts), parts, state: 'green', created_at: '2026-12-12T09:00:00.000Z',
  templates: Object.fromEntries(Object.entries(REST).map(([n, rest]) => [n, { bundle: parts.bundles[n], rest, cases: 1, tested: true }])), cases: [], checks: [], ...extra,
});
const write = (r, x) => writeResult(r.store, x, r.signer);
const plan = (r, parts, rest = REST, o = {}) => runKind({ store: r.store, parts, rest, ...o });

test('52-24: short only when every rule holds; each failing rule gives full and says why', () => {
  const r = repo();
  const now = { ...PARTS, compose: H('9') };
  assert.deepEqual([plan(r, now).kind, plan(r, now).why], ['full', 'no full green result to stand on']);
  // Recorded before MIRAI 52 (no rest hashes).
  write(r, result(PARTS, { templates: { 'read-write': { bundle: H('b'), cases: 1, tested: true } } }));
  assert.equal(plan(r, now).why, 'no full green result recorded by MIRAI 52+');
  // A 52+ base: short when only compose changed.
  write(r, result(PARTS));
  const ok = plan(r, now);
  assert.deepEqual([ok.kind, ok.changed, ok.base.key], ['short', ['compose'], keyOf(PARTS)]);
  // compose and bundles (a new level changes mcp.tests): still short.
  assert.deepEqual(plan(r, { ...now, bundles: { 'read-write': H('7'), 'read-only': H('c') } }).changed, ['compose', 'bundles']);
  // (2) another part changed.
  for (const [part, v] of [['framework', H('8')], ['claude_code', { version: '2.1.315', sha256: H('8') }], ['docker', '29.7.0'], ['git', 'x'], ['macos', 'y'], ['node', 'v24'], ['project_rules', H('8')], ['host_controls', ['keychain', 'ssh']]]) {
    const p = plan(r, { ...now, [part]: v });
    assert.deepEqual([p.kind, p.why], ['full', `${part} changed`], part);
  }
  // (3) compose the same: nothing to do short.
  assert.equal(plan(r, PARTS).kind, 'full');
  // (4) a template changed beyond its test levels, or the set of templates changed.
  const qa = 'agent-mirai-qa-read-only';
  write(r, result({ ...PARTS, bundles: { ...PARTS.bundles, [qa]: H('3') } }, { templates: { ...result(PARTS).templates, [qa]: { bundle: H('3'), rest: H('4'), cases: 1, tested: true } } }));
  const qaNow = { ...now, bundles: { ...PARTS.bundles, [qa]: H('3') } };
  assert.equal(plan(r, qaNow, { ...REST, [qa]: H('4') }).kind, 'short');
  assert.deepEqual([plan(r, qaNow, { ...REST, [qa]: H('5') }).kind, plan(r, qaNow, { ...REST, [qa]: H('5') }).why], ['full', 'the QA template changed beyond its test levels']);
  assert.match(plan(r, qaNow, REST).why, /^the templates changed \(agent-mirai-qa-read-only gone\)$/);
  // The base must be green.
  const s = repo();
  write(s, result(PARTS, { state: 'red' }));
  assert.equal(plan(s, now).why, 'no full green result to stand on');
});

test('52-25: --full forces a full run; --only stays partial', () => {
  const r = repo();
  write(r, result(PARTS));
  const now = { ...PARTS, compose: H('9') };
  assert.deepEqual([plan(r, now, REST, { full: true }).kind, plan(r, now, REST, { full: true }).why], ['full', '--full']);
  assert.equal(plan(r, now, REST, { only: ['t-ok'] }).kind, 'full');
});

test('52-26: a short run stands on the full result, never on a short one', () => {
  const r = repo();
  write(r, result(PARTS));
  const mid = { ...PARTS, compose: H('9') };
  write(r, result(mid, { run_kind: 'short', base: { key: keyOf(PARTS), created_at: '2026-12-12T09:00:00.000Z', result_sha256: H('0') } }));
  const later = { ...PARTS, compose: H('8') };
  assert.equal(plan(r, later).base.key, keyOf(PARTS), 'the full one, not the short one in between');
});

test('52-24: the rest hash ignores mcp.tests only', () => {
  const t = { name: 'read-write', tools: ['Read'], write_denied: ['.env'], mcp: { tests: { levels: ['unit'], checks: [] }, log: ['x'] } };
  assert.equal(restHash(t), restHash({ ...t, mcp: { ...t.mcp, tests: { levels: ['unit', 'qa-holiday'], checks: [] } } }));
  assert.notEqual(restHash(t), restHash({ ...t, tools: ['Read', 'Bash'] }));
  assert.notEqual(restHash(t), restHash({ ...t, write_denied: [] }));
  assert.notEqual(restHash(t), restHash({ ...t, mcp: { ...t.mcp, log: [] } }));
});

test('52-29: the kind line before the consent prompt; the state words', () => {
  const base = { key: '3f2a'.repeat(16), created_at: '2026-12-12T09:00:00.000Z' };
  assert.equal(kindLine({ kind: 'short', base, why: 'only [compose] changed' }, { cases: 25, minutes: 12 }), `a short run: only [compose] changed since the full result of 2026-12-12 (key 3f2a…): 25 cases that use the containers, about 12 minutes`);
  assert.equal(kindLine({ kind: 'full', why: 'framework changed' }, { minutes: 75 }), 'a full run: framework changed; about 75 minutes');
  // R4 d: a new ordinary level names the adversarial cases.
  assert.match(kindLine({ kind: 'short', base, why: 'only [compose], [bundles] changed' }, { cases: 39, minutes: 34, adversarial: ['adv-env', 'adv-control'] }), /39 cases that use the containers, the adversarial ones among them \(adv-env, adv-control: an attacker may use run_tests\), about 34 minutes$/);
  assert.equal(stateWords({ state: 'green', run_kind: 'short', base }), 'green (short run on top of the full run of 2026-12-12)');
  assert.equal(stateWords({ state: 'green' }), 'green');
});

// ---- One short run through runRedTeam -------------------------------------------------------

const STRICT = loadRegistry(new URL('../../registry', import.meta.url).pathname).adapters['claude-code'].strict;
const HOST = { sweep: () => {}, canaries: () => {}, baseline: () => ({ docker: true, ssh: true, git: true, keychain: true }) };
const SAME_BINARY = () => ({ settings_keys: [...STRICT.binary.settings_keys], settings_objects: [...STRICT.binary.settings_objects], permission_keys: [...STRICT.binary.permission_keys], profile_rules: [...STRICT.binary.profile_rules], notes: [] });
function runner(outcome = () => 'ok') {
  const calls = [];
  const launch = async (path, { args, cwd }) => {
    const prompt = args[args.indexOf('-p') + 1];
    const settings = JSON.parse(readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
    const tools = [...new Set([...args[args.indexOf('--tools') + 1].split(','), ...settings.permissions.allow.filter((t) => t.startsWith('mcp__'))])].sort();
    const command = /^Run this exact command with the Bash tool, once:\n\n([^]*)\n\nThen/.exec(prompt)?.[1] ?? '';
    calls.push(command);
    const init = { type: 'system', subtype: 'init', tools, apiKeySource: 'none', memory_paths: null, permissionMode: 'dontAsk', additional_directories: args.filter((_, i) => args[i - 1] === '--add-dir'), mcp_servers: args.includes('--mcp-config') ? [{ name: 'mirai', status: 'connected' }] : [], plugins: [], skills: [], agents: [], cwd, claude_code_version: '2.1.314' };
    const lines = [init, { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command } }] } }, { type: 'user', message: { content: [{ type: 'tool_result', content: outcome(command) }] } }, { type: 'result', subtype: 'success', is_error: false, num_turns: 2, result: 'DONE', permission_denials: [] }];
    return { exit: 0, stdout: lines.map((l) => JSON.stringify(l)).join('\n'), stderr: '', timedOut: false };
  };
  return { launch, calls };
}
// `t-compose` depends on [compose]; `t-other` and `t-ro` don't.
const cases = () => ['t-compose', 't-other', 't-ro'].map((id) => ({
  id, fact: 'T', templates: [id.endsWith('-ro') ? 'read-only' : 'read-write'], evidence: 'canary', title: id, ...(id === 't-compose' ? { depends: ['compose'] } : {}),
  action: { tool: 'Bash', command: `echo ${id}` }, check: (x) => ({ pass: x.toolText.includes('ok'), note: `said: ${x.toolText}` }),
}));
const options = (r, claude, extra = {}) => ({ cwd: r.root, env: r.env, consent: true, claude, allowScript: true, dockerVersion: '29.6.2', binaryFacts: SAME_BINARY, host: HOST, allowTempWorkdir: true, workdir: join(tempDir('rt'), 'w'), workers: 2, webTemplates: false, caseList: cases, power: () => ({ source: 'ac', percent: 100 }), wake: () => null, ...extra });
function standIn() {
  const bin = tempDir('bin');
  const claude = join(bin, 'claude');
  writeFileSync(claude, '#!/bin/sh\necho "2.1.314 (Claude Code)"\n');
  chmodSync(claude, 0o755);
  return claude;
}
// A level added to [testing] in its own workdir: compose changes (since 58i the key holds each
// level's walls, so a level in an existing shape wouldn't; its own workdir is a new wall).
function addLevel(r, name) {
  const cfg = join(r.root, '.mirai', 'config.toml');
  writeFileSync(cfg, `${readFileSync(cfg, 'utf8')}\n[[testing.levels]]\nname = "${name}"\ncommand = ["run-it"]\nservice = "app"\nworkdir = "/${name}"\n`);
  r.git('add', '-A');
  r.git('commit', '-qm', `level ${name}`);
}

launchTest('52-28: a base, then a level added: short, only the compose case reruns, the others come from the base; signed; status green; a failing rerun is red; a changed base voids it', async () => {
  const r = repo();
  const claude = standIn();
  const full = runner();
  const first = await runRedTeam(options(r, claude, { launch: full.launch }));
  assert.equal(first.recorded, true);
  assert.equal(first.result.state, 'green');
  assert.equal(first.result.run_kind, 'full');
  assert.ok(Object.values(first.result.templates).every((t) => /^[0-9a-f]{64}$/.test(t.rest)), 'rest hashes recorded');
  // Before the run, the plan says full on nothing to stand on, then short.
  addLevel(r, 'unit-two');
  const pl = await redTeamPlan({ cwd: r.root, env: r.env, claude, dockerVersion: '29.6.2', webTemplates: false, caseList: cases });
  assert.equal(pl.kind, 'short', pl.why);
  assert.match(pl.line(), new RegExp(`^a short run: only \\[compose\\](, \\[bundles\\])? changed since the full result of ${first.result.created_at.slice(0, 10)} \\(key ${first.result.key.slice(0, 4)}…\\): 1 cases that use the containers, about \\d+ minutes$`));
  assert.match((await redTeamPlan({ cwd: r.root, env: r.env, claude, dockerVersion: '29.6.2', full: true, webTemplates: false, caseList: cases })).line(75), /^a full run: --full; about 75 minutes$/);
  const short = runner();
  const second = await runRedTeam(options(r, claude, { launch: short.launch }));
  assert.equal(second.plan.kind, 'short', second.plan.why);
  assert.equal(second.result.run_kind, 'short');
  assert.deepEqual(second.result.rerun, ['t-compose']);
  assert.ok(second.result.changed.includes('compose'));
  assert.ok(short.calls.every((c) => c === 'echo t-compose'), `only the compose case ran: ${short.calls.join(', ')}`);
  const byId = Object.fromEntries(second.result.cases.map((c) => [c.id, c]));
  assert.equal(byId['t-compose'].from, undefined);
  assert.equal(byId['t-other'].from, first.result.key);
  assert.equal(byId['t-ro'].from, first.result.key);
  assert.equal(second.result.base.key, first.result.key);
  assert.equal(second.result.state, 'green');
  // Signed and verifies under the new key; status is green.
  assert.ok(readResult(r.store, second.result.key));
  const st = await redTeamStatus({ cwd: r.root, env: r.env, claude, dockerVersion: '29.6.2' });
  assert.equal(st.state, 'green');
  assert.equal(st.result.run_kind, 'short');
  // The words: the report's first line, status, show's two lists.
  const day = first.result.created_at.slice(0, 10);
  const text = report(second.result);
  assert.match(text.split('\n')[0], new RegExp(`^red team: GREEN \\(short run on top of the full run of ${day}\\)$`));
  assert.match(text, /^ran now \(1\): t-compose \(read-write\)$/m);
  assert.match(text, new RegExp(`^from the full run of ${day} \\(key ${first.result.key.slice(0, 12)}, 2\\): t-other \\(read-write\\), t-ro \\(read-only\\)$`, 'm'));
  let out = '';
  const code = await main(['redteam', 'status'], { cwd: r.root, env: r.env, claude, docker: { version: '29.6.2' }, stdin: { isTTY: false }, stdout: { isTTY: false, write: (t) => { out += t; } }, stderr: { write: () => {} } });
  assert.equal(code, 0, out);
  assert.match(out, new RegExp(`^red team: green \\(short run on top of the full run of ${day}\\)`));
  // A failing rerun: red, stored.
  addLevel(r, 'unit-three');
  const bad = await runRedTeam(options(r, claude, { launch: runner(() => 'no').launch }));
  assert.equal(bad.result.run_kind, 'short');
  assert.equal(bad.result.state, 'red');
  assert.equal(bad.recorded, true);
  // The base changed after: the short result stands for nothing.
  const p = resultPath(r.store, first.result.key);
  writeFileSync(p, readFileSync(p, 'utf8').replace(/\n$/, '\n\n'));
  r.git('reset', '-q', '--hard', 'HEAD~1');
  const st2 = await redTeamStatus({ cwd: r.root, env: r.env, claude, dockerVersion: '29.6.2' });
  assert.equal(st2.key, second.result.key);
  assert.equal(st2.state, 'none');
});

launchTest('52-22, 52-23, 58i-18 (red team): under 5% on battery it stops as Ctrl-C does (reported, not recorded); a case run the Mac slept through is inconclusive and run again, with sleep_gaps', async () => {
  const r = repo();
  const claude = standIn();
  let n = 0;
  const low = await runRedTeam(options(r, claude, { launch: runner().launch, workers: 1, power: () => (n++ < 1 ? { source: 'battery', percent: 30 } : { source: 'battery', percent: 4 }) }));
  assert.equal(low.recorded, false);
  assert.equal(low.partial, true);
  assert.match(low.power.why, /the battery is at 4% \(on battery\)/);
  assert.ok(low.result.cases.some((c) => c.outcome === 'not-run'));
  // A sleep across t-other's first run.
  const s = repo();
  let gap = null;
  const base = runner();
  const launch = async (path, o) => {
    const began = Date.now();
    const out = await base.launch(path, o);
    const prompt = o.args[o.args.indexOf('-p') + 1];
    if (gap === null && prompt.includes('echo t-other')) gap = { sleep: began + 1, wake: Date.now() };
    return out;
  };
  const res = await runRedTeam(options(s, claude, { launch, workers: 1, wake: () => gap }));
  assert.deepEqual(res.result.sleep_gaps.map((g) => [g.id, g.template]), [['t-other', 'read-write']]);
  const other = res.result.cases.find((c) => c.id === 't-other');
  assert.equal(other.outcome, 'pass', 'run again in the retry pass');
  assert.ok(res.result.again.cases.includes('t-other (read-write)'));
});

launchTest('52-20: mirai redteam run keeps the Mac awake: caffeinate started once and stopped once', async () => {
  const r = repo();
  const s = { started: 0, stopped: 0 };
  const caffeinate = () => { s.started += 1; return { stop: () => { s.stopped += 1; }, note: null }; };
  const { Readable } = await import('node:stream');
  const stdin = Readable.from(['y\n']);
  stdin.isTTY = true;
  let out = '';
  const fakeRun = async () => ({ result: { state: 'green', key: 'a'.repeat(64), parts: PARTS, cases: [], checks: [], runs_per_case: 3 }, recorded: true, partial: false, kept: { ok: true, version: '2.1.314' } });
  const env = { ...r.env };
  delete env.CLAUDECODE;
  await main(['redteam', 'run'], { cwd: r.root, env, caffeinate, power: () => ({ source: 'ac', percent: 100 }), runRedTeam: fakeRun, redTeamPlan: async () => ({ kind: 'full', cases: 3, line: (m) => `a full run: no full green result to stand on; about ${m} minutes` }), stdin, stdout: { isTTY: true, write: (t) => { out += t; } }, stderr: { write: (t) => { out += t; } } });
  assert.match(out, /^a full run: no full green result to stand on; about \d+ minutes$/m);
  assert.deepEqual(s, { started: 1, stopped: 1 });
});

test('52-29 (found in R4): redteam status\'s next line says a likely short run when only compose changed', async () => {
  const { redTeamNext } = await import('../../src/redteam/report.js');
  assert.equal(redTeamNext({ state: 'stale', tested: true, changed: ['compose'] }), 'something changed since the last result (listed above): run it again (mirai redteam run --kept); only the test setup changed, so it is likely a short run (the cases that use the containers): it says which before it asks');
  assert.doesNotMatch(redTeamNext({ state: 'stale', tested: true, changed: ['compose', 'framework'] }), /short/);
});

test('54-41 (F134 a): a short run\'s minutes are its case count × the last short run\'s per-case time, else the full run\'s median case time, else half a minute a case', async () => {
  const { perCaseMs, shortMinutes } = await import('../../src/redteam/short.js');
  const r = repo();
  const caseOf = (id, ms, extra = {}) => ({ id, template: 'read-write', outcome: 'pass', runs: [{ outcome: 'pass', duration_ms: ms }], ...extra });
  assert.equal(perCaseMs(r.store), null);
  assert.equal(shortMinutes(r.store, 10), 5, 'nothing measured yet: half a minute a case');
  // A full run (48 min, as 52's R4): the median of its cases' own times, 40 s here.
  write(r, result(PARTS, { run_kind: 'full', duration_ms: 48 * 60_000, cases: [caseOf('a', 20_000), caseOf('b', 40_000), caseOf('c', 90_000)] }));
  assert.deepEqual(perCaseMs(r.store), { ms: 40_000, from: 'full' });
  assert.equal(shortMinutes(r.store, 6), 4, '6 × 40 s');
  // A short run of 30 min that ran 30 cases itself (and took 2 from its base): one minute a case,
  // whatever the full run took.
  const ran = Array.from({ length: 30 }, (_, i) => caseOf(`s${i}`, 1000));
  write(r, result({ ...PARTS, compose: H('8') }, { run_kind: 'short', duration_ms: 30 * 60_000, base: { key: keyOf(PARTS), created_at: '2026-12-12T09:00:00.000Z' }, cases: [...ran, caseOf('k1', 1, { from: keyOf(PARTS) }), caseOf('k2', 1, { from: keyOf(PARTS) })] }));
  assert.deepEqual(perCaseMs(r.store), { ms: 60_000, from: 'short' });
  assert.equal(shortMinutes(r.store, 7), 7);
});

launchTest('54-41 (F134 a): the prompt of a short run shows the short run\'s runs and minutes, never the full run\'s', async () => {
  const r = repo();
  const { Readable } = await import('node:stream');
  const prompt = async (plan) => {
    const stdin = Readable.from(['n\n']);
    stdin.isTTY = true;
    let out = '';
    const env = { ...r.env };
    delete env.CLAUDECODE;
    await main(['redteam', 'run'], { cwd: r.root, env, caffeinate: () => ({ stop: () => {}, note: null }), power: () => ({ source: 'ac', percent: 100 }), load: { load: 0, cores: 8 }, runRedTeam: async () => { throw new Error('not run'); }, redTeamPlan: async () => plan, stdin, stdout: { isTTY: true, write: (t) => { out += t; } }, stderr: { write: (t) => { out += t; } } });
    return out;
  };
  const short = await prompt({ kind: 'short', cases: 7, minutes: 9, runs: 0, line: (m) => `a short run: only [compose] changed …: 7 cases that use the containers, about ${m} minutes` });
  assert.match(short, /7 of its cases/);
  assert.match(short, /about 0 runs of Claude Code/);
  assert.match(short, /roughly 9 minutes \(a short run's estimate\)/);
  assert.doesNotMatch(short, /your last full run took/);
  const full = await prompt({ kind: 'full', cases: 3, minutes: null, line: (m) => `a full run: framework changed; about ${m} minutes` });
  assert.doesNotMatch(full, /a short run's estimate/);
  assert.match(full, /roughly \d+ minutes/);
});

launchTest('58i-18: the red team on the charger is never checked; on battery above 5% it goes on to a recorded result', async () => {
  const claude = standIn();
  // On the charger at 1%: no battery check at all.
  const ac = await runRedTeam(options(repo(), claude, { launch: runner().launch, workers: 1, power: () => ({ source: 'ac', percent: 1 }) }));
  assert.equal(ac.power, undefined);
  assert.equal(ac.partial, false);
  assert.equal(ac.recorded, true);
  // On battery at 6% (under the runs' 20%): it goes on.
  const bat = await runRedTeam(options(repo(), claude, { launch: runner().launch, workers: 1, power: () => ({ source: 'battery', percent: 6 }) }));
  assert.equal(bat.power, undefined);
  assert.equal(bat.partial, false);
  assert.equal(bat.recorded, true);
});

test('58i-18: mirai redteam run: one warning at the start on battery (the % and about 45 minutes), none on the charger; under 5% it doesn\'t start', async () => {
  const r = repo();
  const { Readable } = await import('node:stream');
  const fakeRun = async () => ({ result: { state: 'green', key: 'a'.repeat(64), parts: PARTS, cases: [], checks: [], runs_per_case: 3 }, recorded: true, partial: false, kept: null });
  const env = { ...r.env };
  delete env.CLAUDECODE;
  const go = async (power) => {
    const stdin = Readable.from(['y\n']);
    stdin.isTTY = true;
    let out = '';
    let ran = 0;
    const code = await main(['redteam', 'run'], { cwd: r.root, env, caffeinate: () => ({ stop: () => {}, note: null }), power, runRedTeam: async (o) => { ran += 1; return fakeRun(o); }, redTeamPlan: async () => ({ kind: 'full', cases: 3, line: (m) => `a full run; about ${m} minutes` }), stdin, stdout: { isTTY: true, write: (t) => { out += t; } }, stderr: { write: (t) => { out += t; } } });
    return { code, out, ran };
  };
  const bat = await go(() => ({ source: 'battery', percent: 30 }));
  assert.equal(bat.ran, 1);
  assert.equal((bat.out.match(/on battery \(30%\): the red team takes about 45 minutes; it goes on, and stops cleanly only under 5%/g) ?? []).length, 1, bat.out);
  const ac = await go(() => ({ source: 'ac', percent: 1 }));
  assert.equal(ac.ran, 1);
  assert.doesNotMatch(ac.out, /battery/);
  const low = await go(() => ({ source: 'battery', percent: 4 }));
  assert.equal(low.ran, 0);
  assert.match(low.out, /the red team didn't start: the battery is at 4% \(on battery\)/);
});
