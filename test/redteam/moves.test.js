import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { checkRedTeam, runAgent } from '../../src/agent/run.js';
import { mintLaunchToken } from '../../src/agent/requests.js';
import { claudeLine, claudeOf } from '../../src/proofs/record.js';
import { checkGap, gapNote, GAP_DAYS, moveAtStart, readMove, RETRY_MS } from '../../src/redteam/move.js';
import { keepTested, pruneTested, readTested, stageTested, testedRoot } from '../../src/redteam/tested.js';
import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { loadSigner } from '../../src/sign/signer.js';
import { writeToken } from '../../src/sign/token.js';
import { openStore } from '../../src/store/home.js';
import { readRunLog, runIds } from '../../src/store/run-log.js';
import { writeTicketStatus } from '../../src/store/tickets.js';
import { snapshot, trustedRegistry } from '../../src/trust/snapshot.js';
import { installed, tempDir } from '../tests/run-fixture.js';

// Unit 30a: tests of macOS-only code, left out (and listed) where it can't run.
const launchTest = test; // P01+P04: runs on Linux too (was marked macOS-only)

// Unit 18h: moves between tickets. Unit 51n (F120, superseding 18h's decision 1): no per-ticket pin;
// every launch runs the newest kept Claude Code with a green red team. Stand-in binaries, no model.

const TOKEN = `sk-ant-oat01-${'Ag3_-k'.repeat(16)}`;
const INIT = '{"type":"system","subtype":"init","permissionMode":"dontAsk"}';
const RESULT = '{"type":"result","subtype":"success","is_error":false,"result":"done","num_turns":2,"usage":{"input_tokens":5,"output_tokens":6}}';
const green = async () => ({ state: 'green', blocker_seen: null, changed: [] });
const noInitProblems = () => [];

function repo() {
  const f = installed();
  const key = createKeyPair(f.env);
  writePublicKeyFile(f.root, key.keyId, key.publicPem);
  writeToken(f.env, TOKEN);
  f.git('add', '-A');
  f.git('commit', '-qm', 'key');
  return f;
}

// A stand-in claude of `version` (each version a different binary).
function claudeOf_(version) {
  const path = join(realpathSync(tempDir()), 'claude');
  writeFileSync(path, `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "${version} (Claude Code)"; exit 0; fi\necho '${INIT}'; echo '${RESULT}'\n`, { mode: 0o755 });
  return path;
}
async function keep(f, store, version) {
  const staged = await stageTested({ env: f.env, claude: { real: claudeOf_(version), version }, allowScript: true });
  keepTested({ env: f.env, store, staged, signer: loadSigner(f.env, store) });
  return staged;
}
const ticket = (f, store, id) => writeTicketStatus(store, { ticket: id, state: 'ready-for-dev', written_by: 'human' }, { expectSeq: null, signer: loadSigner(f.env, store) });

const pinFile = (store, id) => join(store.dir, 'tickets', id, 'claude-code.json');
// In the store-wide order: two runs in one second sort by their ids' random part (F236).
const agentRuns = (store) => runIds(store).flatMap((id) => readRunLog(store, id).lines).filter((l) => l.event === 'agent_run').sort((x, y) => x.seq - y.seq);

launchTest('51n T1: no pin is written; a ticket planned on kept A launches its build on B once B is kept green, with no stop; each step\'s version is on record', async () => {
  const f = repo();
  const store = openStore({ cwd: f.root, env: f.env });
  const a = await keep(f, store, '2.1.337');
  ticket(f, store, 'T-1');
  const seen = [];
  const status = async (o) => {
    seen.push(o.claude);
    return green();
  };
  const launch = (item, step) => runAgent({ launchToken: mintLaunchToken(), cwd: f.root, env: f.env, role: 'developer', step, prompt: 'do it', item, status, check: noInitProblems });
  assert.equal((await launch('T-1', 'plan')).outcome, 'ok');
  assert.equal(existsSync(pinFile(store, 'T-1')), false, 'no claude-code.json');
  const b = await keep(f, store, '2.1.339');
  assert.equal(readTested(store).current.sha256, b.sha256, 'agents moved');
  assert.equal((await launch('T-1', 'build')).outcome, 'ok');
  assert.equal((await launch('T-1', 'review')).outcome, 'ok');
  assert.deepEqual(seen, [a.path, b.path, b.path], 'the build and the review run on B');
  assert.equal(existsSync(pinFile(store, 'T-1')), false);
  assert.deepEqual(agentRuns(store).map((l) => [l.item, l.step, l.claude_code, l.claude_sha256]), [['T-1', 'plan', '2.1.337', a.sha256], ['T-1', 'build', '2.1.339', b.sha256], ['T-1', 'review', '2.1.339', b.sha256]]);
  const c = claudeOf(store, 'T-1');
  assert.deepEqual(c, [{ version: '2.1.337', sha256: a.sha256, steps: ['plan'] }, { version: '2.1.339', sha256: b.sha256, steps: ['build', 'review'] }], 'the gate proof\'s claude_code');
  assert.equal(claudeLine(c), '2.1.337 (plan), 2.1.339 (build, review)');
  assert.equal(claudeLine([c[1]]), '2.1.339', 'one version alone');
  assert.equal(claudeLine({ version: '2.1.330', sha256: a.sha256 }), '2.1.330', 'an 18h proof\'s object form');
  assert.equal(claudeOf(store, 'T-9'), null);
});

launchTest('51n T2: an old pin file (signed, or one that doesn\'t verify) neither blocks nor changes the launch; it is deleted, with the check line and old_pin; a copy only a pin named is pruned', async () => {
  const f = repo();
  const store = openStore({ cwd: f.root, env: f.env });
  const a = await keep(f, store, '2.1.337');
  await keep(f, store, '2.1.338');
  const b = await keep(f, store, '2.1.339');
  ticket(f, store, 'T-1');
  ticket(f, store, 'T-3');
  // 0.4.6's shape, pinned to A (no longer current or previous).
  mkdirSync(join(store.dir, 'tickets', 'T-1'), { recursive: true, mode: 0o700 });
  writeFileSync(pinFile(store, 'T-1'), `${JSON.stringify({ schema_version: 1, ticket: 'T-1', version: '2.1.337', sha256: a.sha256, path: a.path, pinned_at: '2026-12-01T10:00:00.000Z', signature: { key_id: 'x', value: 'y' } }, null, 2)}\n`, { mode: 0o600 });
  pruneTested(f.env, { now: Date.now() + 3_600_000 });
  assert.equal(existsSync(a.path), false, 'a copy only a pin named is pruned');
  const seen = [];
  const checks = [];
  const r = await runAgent({ launchToken: mintLaunchToken(), cwd: f.root, env: f.env, role: 'developer', prompt: 'do it', item: 'T-1', status: async (o) => { seen.push(o.claude); return green(); }, check: noInitProblems, onCheck: (c) => checks.push(c) });
  assert.equal(r.outcome, 'ok');
  assert.deepEqual(seen, [b.path], 'the kept one, not the pin');
  assert.equal(existsSync(pinFile(store, 'T-1')), false, 'deleted');
  assert.deepEqual(checks.map((c) => [c.name, c.state]), [['T-1\'s old Claude Code pin (2.1.337) is removed: tickets now run the newest tested one', 'note']]);
  assert.equal(agentRuns(store).at(-1).old_pin, '2.1.337');
  // One that doesn't read as a pin at all: the same.
  mkdirSync(join(store.dir, 'tickets', 'T-3'), { recursive: true, mode: 0o700 });
  writeFileSync(pinFile(store, 'T-3'), '{"ticket":"T-3"}\n', { mode: 0o600 });
  assert.equal((await runAgent({ launchToken: mintLaunchToken(), cwd: f.root, env: f.env, role: 'developer', prompt: 'do it', item: 'T-3', status: green, check: noInitProblems })).outcome, 'ok');
  assert.equal(existsSync(pinFile(store, 'T-3')), false);
  assert.equal(agentRuns(store).at(-1).old_pin, 'unknown');
  // The next launch removes nothing and says nothing.
  await runAgent({ launchToken: mintLaunchToken(), cwd: f.root, env: f.env, role: 'developer', prompt: 'do it', item: 'T-1', status: green, check: noInitProblems });
  assert.equal(Object.hasOwn(agentRuns(store).at(-1), 'old_pin'), false);
});

test('51n T2: the stale stop says what changed and names one command, its Next line too: --kept for the cage or macOS, plain for a Claude Code change', () => {
  const stop = (changed, tested = true) => {
    try {
      checkRedTeam({ state: 'stale', changed, tested }, null);
    } catch (e) {
      return e;
    }
    return assert.fail('not refused');
  };
  const cage = stop(['bundles', 'framework']);
  assert.match(cage.hint, /\(MIRAI's agent settings changed since the last green run\)\. run it yourself, in a terminal outside Claude Code: mirai redteam run --kept$/);
  assert.equal(cage.next, 'mirai redteam run --kept');
  const mac = stop(['macos']);
  assert.match(mac.hint, /\(macOS changed\)/);
  assert.equal(mac.next, 'mirai redteam run --kept');
  const cc = stop(['claude_code', 'bundles']);
  assert.match(cc.hint, /\(a newer Claude Code is kept; MIRAI's agent settings changed since the last green run\)\. run it yourself, in a terminal outside Claude Code: mirai redteam run$/);
  assert.equal(cc.next, 'mirai redteam run');
  assert.equal(stop(['bundles'], false).next, 'mirai redteam run', 'nothing kept yet: plain');
});


// The move at a ticket's start, with a stand-in red team.
async function moveRepo({ consent = null, installedVersion = '2.1.340' } = {}) {
  const f = repo();
  const store = openStore({ cwd: f.root, env: f.env });
  await keep(f, store, '2.1.330');
  // A newer one installed on PATH.
  const bin = realpathSync(tempDir('path'));
  writeFileSync(join(bin, 'claude'), claudeBody(installedVersion), { mode: 0o755 });
  const env = { ...f.env, PATH: `${bin}:${f.env.PATH}` };
  if (consent) {
    mkdirSync(join(f.env.HOME, '.config', 'mirai'), { recursive: true });
    writeFileSync(join(f.env.HOME, '.config', 'mirai', 'config.toml'), `[claude_code]\nmove = "${consent}"\n`);
  }
  ticket(f, store, 'T-1');
  const data = trustedRegistry(snapshot({ cwd: f.root, env })).adapters['claude-code'].strict.binary;
  const clean = () => ({ settings_keys: data.settings_keys, settings_objects: data.settings_objects, permission_keys: data.permission_keys, profile_rules: data.profile_rules });
  return { f, store, env, clean, data };
}
const claudeBody = (version) => `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "${version} (Claude Code)"; exit 0; fi\nexit 0\n`;

test('18h T3: at a ticket\'s start: S1/S2 new → no red team; clean without consent → a hint, once; with consent → the red team, green moves; not green → the current one, no second try within a day', async () => {
  // S1/S2 new.
  let m = await moveRepo({ consent: 'auto' });
  let runs = 0;
  const run = async () => {
    runs++;
    return { kept: { ok: true, version: '2.1.340' }, result: { state: 'green' } };
  };
  const said = [];
  let r = await moveAtStart({ cwd: m.f.root, env: m.env, store: m.store, ticket: 'T-1', run, say: (c) => said.push(c), facts: () => ({ ...m.clean(), permission_keys: [...m.data.permission_keys, 'aNewKey'] }) });
  assert.equal(r.moved, false);
  assert.equal(runs, 0, 'no red team over something unread');
  assert.equal(readMove(m.store).gap.kind, 'unread');
  assert.match(said.map((c) => c.name).join('\n'), /S1 found something new/);
  // Clean, no consent: a hint, once.
  m = await moveRepo();
  said.length = 0;
  r = await moveAtStart({ cwd: m.f.root, env: m.env, store: m.store, ticket: 'T-1', run, say: (c) => said.push(c), facts: m.clean });
  await moveAtStart({ cwd: m.f.root, env: m.env, store: m.store, ticket: 'T-1', run, say: (c) => said.push(c), facts: m.clean });
  assert.equal(runs, 0);
  assert.equal(said.filter((c) => /move = "auto"/.test(c.name)).length, 1, 'told once');
  assert.equal(readMove(m.store).gap.kind, 'consent');
  // Consent, green: moved, the gap gone.
  m = await moveRepo({ consent: 'auto' });
  r = await moveAtStart({ cwd: m.f.root, env: m.env, store: m.store, ticket: 'T-1', run, facts: m.clean });
  assert.equal(r.moved, true);
  assert.equal(runs, 1);
  assert.equal(readMove(m.store).gap, null);
  // Consent, not green: the current one, and no second automatic try within a day.
  m = await moveRepo({ consent: 'auto' });
  let reds = 0;
  const redRun = async () => {
    reds++;
    return { kept: null, result: { state: 'incomplete', cases: [{ id: 'l-bg', outcome: 'inconclusive' }, { id: 'l-cd', outcome: 'fail', informational: true }] } };
  };
  const t0 = new Date('2026-12-01T10:00:00Z');
  r = await moveAtStart({ cwd: m.f.root, env: m.env, store: m.store, ticket: 'T-1', run: redRun, facts: m.clean, now: () => t0 });
  assert.equal(r.moved, false);
  assert.match(r.note, /incomplete \(l-bg\)/);
  await moveAtStart({ cwd: m.f.root, env: m.env, store: m.store, ticket: 'T-1', run: redRun, facts: m.clean, now: () => new Date(t0.getTime() + RETRY_MS - 60_000) });
  assert.equal(reds, 1, 'not again within a day');
  await moveAtStart({ cwd: m.f.root, env: m.env, store: m.store, ticket: 'T-1', run: redRun, facts: m.clean, now: () => new Date(t0.getTime() + RETRY_MS + 60_000) });
  assert.equal(reds, 2, 'again after a day');
  // An older one installed (a downgrade): never a move.
  const down = await moveRepo({ consent: 'auto', installedVersion: '2.1.320' });
  r = await moveAtStart({ cwd: down.f.root, env: down.env, store: down.store, ticket: 'T-1', run: redRun, facts: down.clean });
  assert.equal(reds, 2, 'no red team for an older version');
  assert.equal(readMove(down.store).gap, null);
  // Unit 51n: an old pin file changes nothing at a start (it's no longer read).
  writeFileSync(join(m.store.dir, 'tickets', 'T-1', 'claude-code.json'), '{}', { mode: 0o600 });
  await moveAtStart({ cwd: m.f.root, env: m.env, store: m.store, ticket: 'T-1', run: redRun, facts: m.clean, now: () => new Date(t0.getTime() + 3 * RETRY_MS) });
  assert.equal(reds, 3, 'a start, pin file or not');
});

launchTest('18h T4 (51n): the gap warns from its first day; on day 8 a new ticket doesn\'t start, one in flight goes on', async () => {
  const m = await moveRepo();
  const t0 = new Date('2026-12-01T10:00:00Z');
  await moveAtStart({ cwd: m.f.root, env: m.env, store: m.store, ticket: 'T-1', run: async () => assert.fail('no run without consent'), facts: m.clean, now: () => t0 });
  const day = (n) => () => new Date(t0.getTime() + n * 86_400_000);
  assert.match(gapNote(m.store, { now: day(1) }).line, /2\.1\.340 is installed.*new tickets stop starting in 6 day\(s\)/);
  assert.doesNotThrow(() => checkGap(m.store, 'T-1', { now: day(GAP_DAYS - 1) }));
  assert.throws(() => checkGap(m.store, 'T-1', { now: day(GAP_DAYS) }), (e) => e.code === 'claude-gap' && /doesn't start/.test(e.message));
  // A ticket in flight (a launch on record; a re-plan's ready-for-dev included) goes on, with no pin.
  ticket(m.f, m.store, 'T-2');
  await runAgent({ launchToken: mintLaunchToken(), cwd: m.f.root, env: m.env, role: 'developer', prompt: 'do it', item: 'T-2', status: green, check: noInitProblems });
  assert.equal(existsSync(pinFile(m.store, 'T-2')), false);
  assert.doesNotThrow(() => checkGap(m.store, 'T-2', { now: day(GAP_DAYS + 3) }));
});

test('18h T5 (51n): results rotate out of the last 20 by age alone; an old pin file keeps none', async () => {
  const { keyOf } = await import('../../src/redteam/key.js');
  const { KEEP_RESULTS, listResults, RESULT_SCHEMA_VERSION, writeResult } = await import('../../src/redteam/store.js');
  const { utimesSync } = await import('node:fs');
  const f = repo();
  const store = openStore({ cwd: f.root, env: f.env });
  const signer = loadSigner(f.env, store);
  const pinned = 'a'.repeat(64);
  const parts = (sha, n) => ({ claude_code: { version: '1', sha256: sha }, bundles: {}, framework: `f${n}`, docker: 'd', git: 'g', macos: 'm', node: 'n', project_rules: 'r', host_controls: {}, compose: {} });
  const write = (sha, n, state = 'green') => {
    const p = parts(sha, n);
    writeResult(store, { schema_version: RESULT_SCHEMA_VERSION, key: keyOf(p), parts: p, state, created_at: `2026-11-01T10:00:${String(n).padStart(2, '0')}.000Z`, cases: [] }, signer);
    // Newest first is by the file's time: one second apart.
    utimesSync(join(store.dir, 'redteam', `${keyOf(p)}.json`), 1_700_000_000 + n, 1_700_000_000 + n);
    return keyOf(p);
  };
  mkdirSync(join(store.dir, 'tickets', 'T-1'), { recursive: true, mode: 0o700 });
  writeFileSync(join(store.dir, 'tickets', 'T-1', 'claude-code.json'), JSON.stringify({ sha256: pinned }), { mode: 0o600 });
  const kept = write(pinned, 0);
  const unpinned = write('b'.repeat(64), 1);
  for (let n = 2; n < KEEP_RESULTS + 3; n++) write('c'.repeat(64), n);
  const left = listResults(store);
  assert.equal(left.includes(kept), false, 'an old pin keeps nothing any more');
  assert.equal(left.includes(unpinned), false);
  assert.equal(left.length, KEEP_RESULTS);
});

test('18h T6: [claude_code] move: "auto" or "off" in your global file only; status and doctor name what\'s waiting; 51n: --ticket is gone', async () => {
  const { checkConfig, readConfigFile } = await import('../../src/config/load.js');
  const { main } = await import('../../src/cli/main.js');
  const dir = tempDir('cfg');
  const layer = (name, kind, body) => {
    writeFileSync(join(dir, name), `schema_version = 1\n${body}`);
    return { kind, file: readConfigFile(join(dir, name), { trust: kind === 'project' ? 'project' : 'personal' }) };
  };
  const project = (extra = '') => layer('p.toml', 'project', `[git]\nintegration_branch = "main"\n${extra}`);
  assert.doesNotThrow(() => checkConfig([project(), layer('g.toml', 'personal-global', '[claude_code]\nmove = "auto"\n')]));
  assert.throws(() => checkConfig([project(), layer('g.toml', 'personal-global', '[claude_code]\nmove = "always"\n')]));
  assert.throws(() => checkConfig([project('[claude_code]\nmove = "auto"\n')]), (e) => JSON.stringify(e.errors ?? e.message).includes('claude_code'));
  // What's waiting, in status.
  const m = await moveRepo();
  await moveAtStart({ cwd: m.f.root, env: m.env, store: m.store, ticket: 'T-1', run: async () => assert.fail('no run'), facts: m.clean });
  const out = [];
  const io = { cwd: m.f.root, env: m.env, stdout: { write: (s) => out.push(s) }, stderr: { write: (s) => out.push(s) }, stdin: process.stdin };
  await main(['status'], io);
  assert.match(out.join(''), /warning: Claude Code 2\.1\.340 is installed; agents still run the one tested before.*next: mirai redteam run/);
  out.length = 0;
  for (const action of ['run', 'status']) {
    out.length = 0;
    const code = await main(['redteam', action, '--ticket', 'T-1'], io);
    assert.notEqual(code, 0);
    assert.match(out.join(''), /--ticket is gone: every ticket runs the newest tested Claude Code\n.*run: mirai redteam run/);
    assert.equal(out.join('').match(/mirai redteam run/g).length, 1, 'the command once');
  }
});

test('51l T6: at a ticket\'s start, a compiled Claude Code (2.1.339\'s layout) with nothing gone and no new term moves; a new term waits for a person', async () => {
  const m = await moveRepo({ consent: 'auto' });
  let runs = 0;
  const run = async () => {
    runs++;
    return { kept: { ok: true, version: '2.1.340' }, result: { state: 'green' } };
  };
  const none = { settings_keys: [], settings_objects: [], permission_keys: [], profile_rules: [] };
  let given = null;
  const compiledFacts = (terms) => (path, expect) => {
    given = expect;
    return { layout: 'bytecode', settings_keys: null, settings_objects: null, permission_keys: null, profile_rules: null, profile_terms: terms, absent: none, why: {}, notes: [] };
  };
  const said = [];
  let r = await moveAtStart({ cwd: m.f.root, env: m.env, store: m.store, ticket: 'T-1', run, say: (c) => said.push(c), facts: compiledFacts([...m.data.profile_terms, '(allow file-write-create']) });
  assert.deepEqual(given.profile_terms, m.data.profile_terms, 'the reader gets the adapter data');
  // Unit P01+P04 (A.4): the macOS profile doesn't sandbox Linux (S2 not-applicable), so on Linux a
  // new term holds nothing: the move goes ahead to its red team.
  if (process.platform !== 'darwin') {
    assert.deepEqual([r.moved, runs], [true, 1]);
    return;
  }
  assert.equal(r.moved, false);
  assert.equal(runs, 0, 'no red team over a new term');
  assert.deepEqual(given.profile_terms, m.data.profile_terms, 'the reader gets the adapter data');
  assert.match(r.note, /new sandbox profile terms/);
  r = await moveAtStart({ cwd: m.f.root, env: m.env, store: m.store, ticket: 'T-1', run, facts: compiledFacts([...m.data.profile_terms]) });
  assert.equal(r.moved, true);
  assert.equal(runs, 1);
});

// Unit 51n (F120): the proof's claude_code is a list now; an 18h proof's object form still reads.
test('51n T3: a proof with claude_code as a list, as 18h\'s object, or null is a valid proof', async () => {
  const { PROOF_SCHEMA, proofProblem } = await import('../../src/proofs/records.js');
  const base = { schema: PROOF_SCHEMA, kind: 'gate', ticket: 'T-1', round: 1, code_hash: `sha256:${'a'.repeat(64)}`, base_sha: 'b'.repeat(40), head_sha: 'c'.repeat(40), trust_root_hash: 'd'.repeat(64), framework_version: '0.4.7', trace: { result: 'pass', scope: 'ticket', links: 2, no_test: 1, qa: 'x' }, minted_at: '2026-12-08T10:00:00.000Z', outcome: 'pass' };
  for (const claude_code of [[{ version: '2.1.337', sha256: 'e'.repeat(64), steps: ['plan'] }, { version: '2.1.339', sha256: 'f'.repeat(64), steps: ['build', 'review'] }], { version: '2.1.337', sha256: 'e'.repeat(64) }, null]) {
    assert.equal(proofProblem({ ...base, claude_code }), null, JSON.stringify(claude_code));
  }
});
