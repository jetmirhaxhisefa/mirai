import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, renameSync, truncateSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import doctorCmd from '../../src/cli/commands/doctor.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { CHECK_MODES, dockerDiskCheck, NIGHT_CHECKS, oneMachineCheck, publicRepoCheck, runChecks, stackCheck, testConfigCheck } from '../../src/doctor/checks.js';
import { claudeAuthStatus, composeServices, DESKTOP_DISK_FILES, desktopDiskLimit, parseDockerSize, runHealth } from '../../src/doctor/live.js';
import { doctorNight } from '../../src/doctor/night.js';
import { preflight } from '../../src/doctor/preflight.js';
import { runSmoke, SMOKE_PREFIX } from '../../src/doctor/smoke.js';
import { installHooks } from '../../src/hooks/install.js';
import { recordReadings } from '../../src/loop/ledger.js';
import { COMMANDS } from '../../src/mcp/tools/commands.js';
import { driveTicket } from '../../src/run/drive.js';
import { writeToken } from '../../src/sign/token.js';
import { acquireRunLock, runLockHolder } from '../../src/store/global.js';
import { openStore } from '../../src/store/home.js';
import { readJournal } from '../../src/store/journal.js';
import { readRunLog, runIds } from '../../src/store/run-log.js';
import { readRunState, startRun, writeRunState } from '../../src/store/run.js';
import { passed, TOKEN, tty } from '../proofs/fixture.js';
import { tempDir } from '../tests/run-fixture.js';
import { needsTest } from '../helpers/needs.js';

// Unit 47: mirai doctor, full. The new checks (T1), --night (T2), --smoke (T3), the check before a
// run (T4) and the session list (T8). The machine's own answers (claude auth status, Docker's disk,
// the host, the red team) and the smoke launch's Claude Code are stood in: no real launch, no Docker.

// Unit 30a: tests of macOS-only code, left out (and listed) where it can't run.
const launchTest = needsTest('macos', 'an agent launch: its scratch folder is macOS\'s /private/tmp (src/launch/strict.js; P01)');

const LAUNCHER = fileURLToPath(new URL('../../bin/launch.js', import.meta.url));
const greenTeam = async () => ({ state: 'green', result: { created_at: '2026-11-14T10:00:00.000Z' }, parts: { claude_code: { version: '2.1.319' } } });
const staleTeam = async () => ({ state: 'stale', parts: { claude_code: { version: '2.1.319' } } });
const stubs = (o = {}) => ({ redTeam: greenTeam, session: () => ({ state: 'current' }), images: async () => [], claudeAuth: () => ({ loggedIn: true, method: 'oauth_token' }), dockerDisk: async () => ({ free: 50e9, used: 10e9, reclaimable: 2e9, limit: 60e9 }), hostOf: () => ({ visibility: () => 'private' }), ...o });
const item = (items, id) => items.find((i) => i.id === id);
// A fresh weekly reading, as any launch records one.
const reading = (f) => recordReadings(f.env, [{ window: 'seven_day', utilization: 0.1, resets_at: Math.floor(Date.now() / 1000) + 86_400, status: 'allowed' }], { repoId: openStore(f.io).repoId, runId: 'r-20261129-010203-abc1' });
// A smoke launch stood in: it passes (and reads your usage, as a launch does) unless told otherwise.
const smokeStub = (f, { pass = true, read = true } = {}) => {
  const calls = [];
  const fn = async (o) => {
    calls.push(o);
    if (read) reading(f);
    return pass ? { pass: true, launchId: '20261129010203-0123abcd', outcome: 'ok', why: null, checks: { launch: true, read: true, mcp: true, answer: true } } : { pass: false, launchId: '20261129010203-0123abcd', outcome: 'refused', why: 'the launch ended refused: the run wasn\'t what MIRAI launched', checks: { launch: false, read: false, mcp: false, answer: false } };
  };
  return { fn, calls };
};
const ready = async () => {
  const f = await passed();
  installHooks({ store: openStore(f.io), env: f.env, node: process.execPath, launcher: LAUNCHER });
  return f;
};
const night = (f, o = {}) => doctorNight({ cwd: f.root, env: f.env, checks: stubs(o.checks), smoke: o.smoke ?? smokeStub(f).fn });
const lastNight = (f) => readJournal(openStore(f.io)).events.filter((e) => e.type === 'doctor_night').at(-1);

// A stand-in Claude Code for the smoke launch: it reads the word from smoke.txt in its input folder
// (--add-dir), "calls" Read and, unless `mcp` is false, log_event, and answers with the word. `auth
// status` answers logged in. Every launch is counted in `calls`.
function smokeClaude({ mcp = true, answer = null } = {}) {
  const dir = tempDir('smoke-claude');
  const path = join(dir, 'claude');
  writeFileSync(path, `#!/bin/sh
if [ "$1" = "--version" ]; then echo "2.1.316 (Claude Code)"; exit 0; fi
if [ "$1" = "auth" ]; then echo '{"loggedIn":true,"authMethod":"oauth_token"}'; exit 0; fi
echo launch >> ${dir}/calls
w=""; prev=""
for a in "$@"; do if [ "$prev" = "--add-dir" ] && [ -f "$a/smoke.txt" ]; then w=$(cat "$a/smoke.txt"); fi; prev="$a"; done
${answer ? `w="${answer}"` : ':'}
echo '{"type":"system","subtype":"init","permissionMode":"dontAsk"}'
echo '{"type":"assistant","message":{"id":"m1","content":[{"type":"tool_use","id":"t1","name":"Read","input":{"file_path":"smoke.txt"}}]}}'
${mcp ? `echo '{"type":"assistant","message":{"id":"m2","content":[{"type":"tool_use","id":"t2","name":"mcp__mirai__log_event","input":{"type":"note","message":"x"}}]}}'` : ':'}
printf '{"type":"result","subtype":"success","is_error":false,"num_turns":3,"usage":{"input_tokens":5,"output_tokens":6},"result":"%s"}\\n' "$w"
`, { mode: 0o755 });
  return { path, launches: () => (existsSync(join(dir, 'calls')) ? readFileSync(join(dir, 'calls'), 'utf8').split('\n').filter(Boolean).length : 0) };
}

// T1: the new checks, one function each, green, yellow and red with their fixes.

test('47 T1: Docker\'s free disk: green, yellow under the threshold, red under half; Docker down is yellow by day, red at night', () => {
  assert.equal(dockerDiskCheck({ free: 30e9, used: 10e9, reclaimable: 0, limit: 40e9 }, { min: 10 }).state, 'ok');
  const y = dockerDiskCheck({ free: 8e9, used: 30e9, reclaimable: 4e9, limit: 38e9 }, { min: 10 });
  assert.equal(y.state, 'yellow');
  assert.match(y.hint, /docker system prune/);
  assert.match(y.hint, /disk limit/);
  assert.match(y.hint, /about 4 GB can go/);
  const r = dockerDiskCheck({ free: 4e9, used: 30e9, reclaimable: 0, limit: 34e9 }, { min: 10 });
  assert.equal(r.state, 'red');
  assert.match(r.detail, /4 GB free of Docker's 34 GB disk/);
  assert.equal(dockerDiskCheck({ free: 8e9, used: 1e9 }, { min: 20 }).state, 'red', 'the threshold is yours ([doctor] docker_min_free_gb)');
  assert.equal(dockerDiskCheck({ error: 'Docker didn\'t answer' }).state, 'yellow');
  assert.equal(dockerDiskCheck({ error: 'Docker didn\'t answer' }, { night: true }).state, 'red');
  assert.match(dockerDiskCheck({ error: 'x' }).hint, /start Docker Desktop/);
  assert.equal(dockerDiskCheck({ free: null, used: 1e9 }).state, 'yellow');
  assert.deepEqual(['1.2GB', '512MB', '0B', '3kB', 'x'].map(parseDockerSize), [1.2e9, 512e6, 0, 3000, null]);
});

test('47 T1: Docker Desktop\'s disk limit: its settings file\'s DiskSizeMiB; on the default limit (none written), the VM disk file\'s size; none found is null', () => {
  const home = tempDir('docker-home');
  assert.equal(desktopDiskLimit(home), null);
  // P1 (2026-11-29): the default limit writes no DiskSizeMiB; Docker.raw is a sparse file as large as the limit.
  const raw = join(home, ...DESKTOP_DISK_FILES[0]);
  mkdirSync(dirname(raw), { recursive: true });
  writeFileSync(raw, '');
  truncateSync(raw, 64 * 1024 ** 3);
  const settings = join(home, 'Library', 'Group Containers', 'group.com.docker', 'settings-store.json');
  mkdirSync(dirname(settings), { recursive: true });
  writeFileSync(settings, JSON.stringify({ AutoStart: true }));
  assert.equal(desktopDiskLimit(home), 64 * 1024 ** 3);
  // A limit you set is in the settings file, and wins.
  writeFileSync(settings, JSON.stringify({ DiskSizeMiB: 32768 }));
  assert.equal(desktopDiskLimit(home), 32 * 1024 ** 3);
});

test('47 T1: the test config: green; red for a missing compose file, env file, a level with no service, a service not in the file; yellow with no levels or no trust root', () => {
  const tree = tempDir('tree');
  const checkout = tempDir('checkout');
  mkdirSync(join(tree, 'tree'));
  writeFileSync(join(tree, 'tree', 'compose.yml'), 'name: app\nservices:\n  app:\n    image: php\n  "db":\n    image: mysql\n# a note\nvolumes:\n  data: {}\n');
  writeFileSync(join(checkout, '.env.test'), 'A=1\n');
  assert.deepEqual(composeServices(readFileSync(join(tree, 'tree', 'compose.yml'), 'utf8')), ['app', 'db']);
  assert.equal(composeServices('version: "3"\n'), null);
  const store = { checkout };
  const trust = { dir: tree };
  const config = (o = {}) => ({ compose: { files: ['compose.yml'], env_file: '.env.test' }, testing: { levels: [{ name: 'unit', service: 'app' }] }, checks: { lint: { command: ['x'], service: 'db' } }, ...o });
  const g = testConfigCheck({ store, trust, config: config() });
  assert.equal(g.state, 'ok', g.detail);
  const red = (c, re) => {
    const r = testConfigCheck({ store, trust, config: c });
    assert.equal(r.state, 'red', JSON.stringify(c));
    assert.match(r.detail, re);
    assert.match(r.hint, /\.mirai\/config\.toml/);
  };
  red(config({ compose: { files: ['other.yml'], env_file: '.env.test' } }), /other\.yml isn't there/);
  red(config({ compose: { files: ['compose.yml'], env_file: '.env.missing' } }), /env file \.env\.missing/);
  red(config({ testing: { levels: [{ name: 'unit' }] } }), /level unit names no service/);
  red(config({ checks: { bare: ['no-service'] } }), /check bare names no service/);
  red(config({ testing: { levels: [{ name: 'unit', service: 'web' }] } }), /service web isn't in compose\.yml/);
  assert.equal(testConfigCheck({ store, trust, config: config({ testing: { levels: [] } }) }).state, 'yellow');
  assert.equal(testConfigCheck({ store, trust: null, config: null }).state, 'yellow');
});

test('47 T1: stack health: skipped without a health command; red names the repo and the command\'s last line; the real runner', () => {
  const store = { checkout: tempDir('co') };
  mkdirSync(join(store.checkout, 'api'));
  const env = { PATH: '/usr/bin:/bin', HOME: tempDir('home') };
  assert.equal(stackCheck({ store, env, config: { repos: [{ name: '.', path: '.' }] } }).state, 'ok');
  const seen = [];
  const health = (o) => {
    seen.push(o);
    return o.command[0] === 'up' ? { ok: true, last: 'ok' } : { ok: false, last: 'connection refused' };
  };
  const ok = stackCheck({ store, env, config: { repos: [{ name: 'api', path: 'api', health: ['up'] }] }, health });
  assert.equal(ok.state, 'ok');
  assert.equal(seen[0].cwd, join(store.checkout, 'api'), 'run in the repo\'s folder');
  const r = stackCheck({ store, env, config: { repos: [{ name: 'api', path: 'api', health: ['curl', '-sf', 'http://localhost/health'] }] }, health });
  assert.equal(r.state, 'red');
  assert.match(r.detail, /api \(curl -sf http:\/\/localhost\/health\): connection refused/);
  assert.ok(r.hint);
  // The real runner: the last line, stderr first on a failure.
  assert.deepEqual(runHealth({ command: ['/bin/sh', '-c', 'echo starting; echo up'], cwd: store.checkout, env }), { ok: true, last: 'up' });
  assert.deepEqual(runHealth({ command: ['/bin/sh', '-c', 'echo out; echo down >&2; exit 3'], cwd: store.checkout, env }), { ok: false, last: 'down' });
  assert.equal(runHealth({ command: ['/nonexistent/x'], cwd: store.checkout, env }).ok, false);
});

test('47 T1: one machine: lines signed with another machine\'s key are a note; a revoked one isn\'t', () => {
  const env = { PATH: '/usr/bin:/bin', HOME: tempDir('home') };
  const events = [{ type: 'approval', signature: { key_id: 'k-00000000000000aa' } }, { type: 'note' }];
  const y = oneMachineCheck({ events, keys: new Map([['k-00000000000000aa', { revokedAt: null }]]), env });
  assert.equal(y.state, 'yellow');
  assert.match(y.detail, /MIRAI runs on one machine \(D-52\)/);
  assert.match(y.hint, /mirai key revoke/);
  assert.equal(oneMachineCheck({ events, keys: new Map([['k-00000000000000aa', { revokedAt: '2026-11-13' }]]), env }).state, 'ok');
  assert.equal(oneMachineCheck({ events: [], keys: new Map(), env }).state, 'ok');
});

test('47 T1: claude auth status runs with the agents\' token and a fresh config folder; logged in, not logged in, a failure; its output is never shown', () => {
  const env = { PATH: '/usr/bin:/bin', HOME: tempDir('home') };
  const dir = tempDir('auth');
  const bin = (name, body) => {
    const p = join(dir, name);
    writeFileSync(p, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    return p;
  };
  assert.equal(claudeAuthStatus({ env, binary: bin('a', 'exit 0') }).loggedIn, false, 'no token yet');
  writeToken(env, TOKEN);
  // Logged in only with the token in its environment and a config folder of its own.
  const ok = bin('ok', `[ "$CLAUDE_CODE_OAUTH_TOKEN" = "${TOKEN}" ] && [ -d "$CLAUDE_CONFIG_DIR" ] && [ "$CLAUDE_CONFIG_DIR" != "$HOME/.claude" ] && echo '{"loggedIn":true,"authMethod":"oauth_token","email":"you@example.com"}' || { echo '{"loggedIn":false}'; exit 1; }`);
  assert.deepEqual(claudeAuthStatus({ env, binary: ok }), { loggedIn: true, method: 'oauth_token' }, 'the method only, never the account');
  assert.equal(claudeAuthStatus({ env, binary: bin('no', 'echo \'{"loggedIn":false}\'; exit 1') }).loggedIn, false);
  assert.equal(claudeAuthStatus({ env, binary: bin('text', 'echo "Not logged in"; exit 1') }).loggedIn, false);
  assert.equal(claudeAuthStatus({ env, binary: join(dir, 'missing') }).loggedIn, false);
});

launchTest('47 T1: every check on a store: the new ones green, the night marks, each mode; the public-repo note; the token window', async () => {
  const f = await ready();
  const store = openStore(f.io);
  const items = await runChecks({ cwd: f.root, env: f.env, ...stubs() });
  for (const id of ['claude-auth', 'run-lock', 'run-tests-config', 'stack', 'docker-disk', 'public-repo', 'one-machine']) assert.equal(item(items, id)?.state, 'ok', `${id}: ${item(items, id)?.detail}`);
  for (const i of items) assert.equal(i.night, NIGHT_CHECKS.includes(i.id), `${i.id}'s night mark`);
  assert.deepEqual([...NIGHT_CHECKS].sort(), ['baseline', 'claude-auth', 'docker-disk', 'hook', 'key', 'key-rest', 'login', 'merge-gate', 'merge-method', 'redteam', 'run-lock', 'run-tests-config', 'strict', 'trust', 'usage'].sort());
  for (const id of ['stack', 'public-repo', 'one-machine', 'context', 'docs-store', 'host-cli', 'overlays', 'custom', 'word-list', 'ticket-images', 'session']) assert.equal(item(items, id).night, false, `${id} is a note`);
  // The night and preflight modes run the night checks only.
  // Unit 55 (55-46): merge-method asks the host, so the per-ticket preflight leaves it out.
  for (const mode of ['night', 'preflight']) {
    const n = await runChecks({ cwd: f.root, env: f.env, ...stubs(), mode });
    assert.deepEqual(n.map((i) => i.id).sort(), [...NIGHT_CHECKS].filter((id) => mode === 'night' || id !== 'merge-method').sort(), mode);
  }
  assert.deepEqual(CHECK_MODES, ['full', 'preflight', 'night']);
  // The public-repo note: only with links in [resources], from the host's answer.
  const links = { resources: { wiki: { url: 'https://wiki.example.com' } } };
  assert.equal(publicRepoCheck({ store, env: f.env, config: {}, hostOf: () => { throw new Error('not asked'); } }).state, 'ok');
  const pub = publicRepoCheck({ store, env: f.env, config: links, hostOf: () => ({ visibility: () => 'public' }) });
  assert.equal(pub.state, 'yellow');
  assert.match(pub.hint, /personal config/);
  assert.equal(publicRepoCheck({ store, env: f.env, config: links, hostOf: () => ({ visibility: () => 'private' }) }).state, 'ok');
  const unasked = publicRepoCheck({ store, env: f.env, config: links, hostOf: () => { throw new Error('gh isn\'t logged in'); } });
  assert.equal(unasked.state, 'yellow');
  assert.equal(unasked.advisory, true);
  // The login token: a day before its renewal, fine by day, red at night (a 10-hour night).
  const tokenFile = join(f.home, '.config', 'mirai', 'claude-token');
  const t = new Date(Date.now() - (330 * 86_400_000 - 5 * 3_600_000));
  utimesSync(tokenFile, t, t);
  assert.equal(item(await runChecks({ cwd: f.root, env: f.env, ...stubs() }), 'login').state, 'ok');
  const n = item(await runChecks({ cwd: f.root, env: f.env, ...stubs(), mode: 'night' }), 'login');
  assert.equal(n.state, 'red');
  assert.match(n.detail, /renewal \(day 330\) is due before a 10-hour night ends/);
  assert.match(n.hint, /claude setup-token, then mirai token set/);
  assert.equal(item(await runChecks({ cwd: f.root, env: f.env, ...stubs(), mode: 'night', settings: { night_hours: 2, docker_min_free_gb: 10 } }), 'login').state, 'ok', 'a shorter night ([doctor] night_hours)');
  // The run lock: a note by day, red before a run or a night.
  const held = acquireRunLock(store, 'r-20261129-000000-abcd', f.env);
  try {
    assert.equal(item(await runChecks({ cwd: f.root, env: f.env, ...stubs() }), 'run-lock').state, 'yellow');
    const r = item(await runChecks({ cwd: f.root, env: f.env, ...stubs(), mode: 'preflight' }), 'run-lock');
    assert.equal(r.state, 'red');
    assert.match(r.detail, /run r-20261129-000000-abcd holds it in this repo/);
    // Unit 52 (found in R2): a queue's own preflight, inside that run: its own lock is fine.
    const own = item(await runChecks({ cwd: f.root, env: f.env, ...stubs(), mode: 'preflight', ownRun: 'r-20261129-000000-abcd' }), 'run-lock');
    assert.equal(own.state, 'ok');
    assert.match(own.detail, /this run holds it/);
  } finally {
    held.release();
  }
});

// F304 (58i rehearsal, 2026-12-24 12:49): a run that waits in this repo (nothing ready, only waits
// left) is asked to step aside by the next run (58i-9), but the unattended preflight read its lock
// first and refused the start (red: "one run at a time"), so the step-aside was never asked. A
// waiting run of this repo isn't red before a run; a running one, or one in another repo, still is.
launchTest('F304: the run lock held by a run waiting in this repo is no stop before a run (it is asked to step aside); a running one is', async () => {
  const f = await passed();
  const store = openStore(f.io);
  const id = 'r-20261224-092941-61e2';
  startRun(store, { runId: id, preset: 'autonomous', queue: { names: ['SAMPLE-E60'] } });
  const held = acquireRunLock(store, id, f.env);
  try {
    const running = item(await runChecks({ cwd: f.root, env: f.env, ...stubs(), mode: 'preflight' }), 'run-lock');
    assert.equal(running.state, 'red', 'a running run: one at a time');
    writeRunState(store, 'waiting');
    const waiting = item(await runChecks({ cwd: f.root, env: f.env, ...stubs(), mode: 'preflight' }), 'run-lock');
    assert.notEqual(waiting.state, 'red', waiting.detail);
    assert.match(waiting.detail, /waits.*step aside/);
    assert.notEqual(item(await runChecks({ cwd: f.root, env: f.env, ...stubs(), mode: 'night' }), 'run-lock').state, 'red');
  } finally {
    held.release();
  }
});

// F307: a queue start asks a waiting run to step aside only once every night check passed, just
// before the smoke launch (the one step that needs the run lock); a red check never reaches it.
launchTest('F307: beforeSmoke runs after the night checks pass and before the smoke launch; a red Docker check never calls it', async () => {
  const f = await ready();
  const order = [];
  const s = smokeStub(f);
  const smoke = async (o) => {
    order.push('smoke');
    return s.fn(o);
  };
  const go = await doctorNight({ cwd: f.root, env: f.env, checks: stubs(), smoke, beforeSmoke: async () => order.push('ask') });
  assert.equal(go.outcome, 'go', JSON.stringify(go.blocking));
  assert.deepEqual(order, ['ask', 'smoke']);
  order.length = 0;
  const red = await doctorNight({ cwd: f.root, env: f.env, checks: stubs({ dockerDisk: async () => ({ error: 'Docker didn\'t answer' }) }), smoke, beforeSmoke: async () => order.push('ask') });
  assert.equal(red.outcome, 'no-go');
  assert.deepEqual(red.blocking.map((b) => b.id), ['docker-disk']);
  assert.deepEqual(order, [], 'no step-aside, no smoke launch');
});

// T2: --night.

launchTest('47 T2: --night: go; no-go on each night check, one at a time then several, each with its fix; never a launch or a red-team run on a no-go; --json; the journal line', async () => {
  const f = await ready();
  // Go: no night check red, the smoke launch passed (it also read the usage the caps need).
  const s = smokeStub(f);
  const go = await night(f, { smoke: s.fn });
  assert.equal(go.outcome, 'go', JSON.stringify(go.blocking));
  assert.equal(s.calls.length, 1);
  assert.deepEqual(go.items.map((i) => i.id).sort(), [...NIGHT_CHECKS].sort(), 'only the night checks');
  assert.deepEqual([lastNight(f).outcome, lastNight(f).blocking, lastNight(f).smoke, lastNight(f).smoke_launch, lastNight(f).by], ['go', [], 'pass', '20261129010203-0123abcd', 'script']);
  // Unit 54 (56 clash C8): the merge gate's state as of this run's check, on the same line.
  assert.equal(lastNight(f).merge_gate, 'not set up');

  // No-go, one at a time: each names the check and its fix.
  const one = async (o, id, fix) => {
    const sm = smokeStub(f);
    const r = await night(f, { ...o, smoke: o.smoke ?? sm.fn });
    assert.equal(r.outcome, 'no-go', id);
    assert.deepEqual(r.blocking.map((b) => b.id), [id]);
    assert.match(r.blocking[0].hint, fix, id);
    assert.deepEqual(lastNight(f).blocking, [id]);
    return { r, smoke: sm };
  };
  // The red team: refused, never run (only your [y/N] starts one); no launch spent either.
  const team = await one({ checks: { redTeam: staleTeam } }, 'redteam', /mirai redteam run --kept, in your terminal/);
  assert.equal(team.smoke.calls.length, 0, 'no smoke launch when a check is already red');
  assert.equal(lastNight(f).smoke, 'not-run');
  await one({ checks: { claudeAuth: () => ({ loggedIn: false, why: 'Claude Code says it isn\'t logged in with the token' }) } }, 'claude-auth', /claude setup-token/);
  await one({ checks: { dockerDisk: async () => ({ free: 2e9, used: 30e9, reclaimable: 5e9, limit: 32e9 }) } }, 'docker-disk', /docker system prune/);
  await one({ checks: { dockerDisk: async () => ({ error: 'Docker didn\'t answer' }) } }, 'docker-disk', /start Docker Desktop/);
  const lock = acquireRunLock(openStore(f.io), 'r-20261129-000000-abcd', f.env);
  try {
    await one({}, 'run-lock', /wait for it to end/);
  } finally {
    lock.release();
  }
  // The smoke launch failed.
  const failed = await one({ smoke: smokeStub(f, { pass: false }).fn }, 'smoke', /mirai doctor --smoke/);
  assert.match(failed.r.blocking[0].detail, /the smoke launch failed/);
  assert.equal(lastNight(f).smoke, 'fail');
  // Several at once: every reason, still no launch.
  const several = smokeStub(f);
  const many = await night(f, { checks: { redTeam: staleTeam, dockerDisk: async () => ({ free: 1e9, used: 1e9, limit: 2e9 }), claudeAuth: () => ({ loggedIn: false }) }, smoke: several.fn });
  assert.deepEqual(many.blocking.map((b) => b.id).sort(), ['claude-auth', 'docker-disk', 'redteam']);
  assert.equal(several.calls.length, 0);

  // --json for unit 55, and the exit codes; the text names each reason and its fix.
  let out = '';
  const io = (smoke, doctor = stubs()) => ({ cwd: f.root, env: f.env, stdout: { write: (x) => (out += x) }, doctor, smoke });
  assert.equal(await doctorCmd.run({ positionals: [], values: { night: true, json: true } }, io(smokeStub(f).fn)), EXIT.OK);
  const j = JSON.parse(out);
  assert.equal(j.outcome, 'go');
  // Unit 58j: with no baseline yet, the go says what the start still does.
  const goLine = async (baseline) => {
    out = '';
    const only = { ...io(smokeStub(f).fn) };
    const file = join(openStore(f.io).dir, 'baseline');
    if (!baseline) renameSync(file, `${file}-kept`);
    try {
      assert.equal(await doctorCmd.run({ positionals: [], values: { night: true } }, only), EXIT.OK);
    } finally {
      if (!baseline) renameSync(`${file}-kept`, file);
    }
    return out.split('\n').find((l) => l.startsWith('go:'));
  };
  assert.equal(await goLine(true), 'go: an unattended run may start');
  assert.equal(await goLine(false), 'go: an unattended run may start; it records the baseline first, and still refuses when that has new failures or can\'t be finished');
  assert.equal(j.smoke.launch_id, '20261129010203-0123abcd');
  assert.ok(j.items.every((i) => i.night === true));
  out = '';
  assert.equal(await doctorCmd.run({ positionals: [], values: { night: true } }, io(smokeStub(f).fn, stubs({ redTeam: staleTeam }))), EXIT.BLOCKED);
  assert.match(out, /^no-go: 1 reason$/m);
  assert.match(out, /^ {2}Red team: the red team is stale/m);
  assert.match(out, /^ {4}fix: mirai redteam run --kept, in your terminal$/m);
  assert.match(out, /smoke launch: not run/);
  await assert.rejects(doctorCmd.run({ positionals: [], values: { night: true, fix: true } }, io(smokeStub(f).fn)), /don't go together/);

  // It never starts a red-team run: --night reads the red team's status only.
  for (const file of ['night.js', 'preflight.js', 'smoke.js']) {
    const text = readFileSync(fileURLToPath(new URL(`../../src/doctor/${file}`, import.meta.url)), 'utf8');
    assert.doesNotMatch(text, /from '\.\.\/redteam\//, `${file} imports nothing of the red team`);
  }
  assert.match(readFileSync(fileURLToPath(new URL('../../src/doctor/checks.js', import.meta.url)), 'utf8'), /^import \{ redTeamStatus \} from '\.\.\/redteam\/run\.js';$/m, 'checks.js reads its status, nothing else of the runner');
});

launchTest('47 T2: --night with an old usage reading: the smoke launch reads it, then the caps are checked; no reading even after it is a no-go', async () => {
  const f = await ready();
  const n = await runChecks({ cwd: f.root, env: f.env, ...stubs(), mode: 'night' });
  assert.equal(item(n, 'usage').refresh, true, 'no reading yet: left to the smoke launch');
  assert.notEqual(item(n, 'usage').state, 'red');
  const none = await night(f, { smoke: smokeStub(f, { read: false }).fn });
  assert.equal(none.outcome, 'no-go');
  assert.deepEqual(none.blocking.map((b) => b.id), ['usage']);
  assert.match(none.blocking[0].hint, /even after the smoke launch/);
  assert.equal((await night(f)).outcome, 'go', 'the smoke launch read it');
});

// T3: --smoke.

launchTest('47 T3: --smoke: a pass with a stand-in launch (logged like any launch); no MCP call, a wrong init, a wrong answer and a refusal each fail it', async () => {
  const f = await passed();
  const word = 'wsmoke12345';
  const notesWith = (w) => () => [`${SMOKE_PREFIX} ${w}`];
  const opts = (claude, o = {}) => ({ cwd: f.root, env: f.env, word, notes: notesWith(word), launchOptions: { claude: claude.path, status: greenTeam, check: () => [], ...o } });
  const good = smokeClaude();
  const p = await runSmoke(opts(good));
  assert.equal(p.pass, true, p.why);
  assert.deepEqual(p.checks, { launch: true, read: true, mcp: true, answer: true });
  assert.equal(good.launches(), 1);
  // Logged as a launch like any other: its run-log line.
  const store = openStore(f.io);
  const line = runIds(store).flatMap((id) => readRunLog(store, id).lines).find((l) => l.event === 'agent_run' && l.launch_id === p.launchId);
  assert.ok(line, 'the smoke launch\'s run-log line');
  assert.deepEqual([line.role, line.step, line.tier], ['verifier', 'report-summary', 'light']);
  // No MCP server (no log_event call, nothing in the journal).
  const noMcp = await runSmoke({ ...opts(smokeClaude({ mcp: false })), notes: () => [] });
  assert.equal(noMcp.pass, false);
  assert.equal(noMcp.checks.mcp, false);
  assert.match(noMcp.why, /the MCP call \(log_event\) didn't land/);
  // A wrong init: the launch is refused after it starts.
  const badInit = await runSmoke(opts(smokeClaude(), { check: () => ['permission mode is default'] }));
  assert.equal(badInit.pass, false);
  assert.equal(badInit.checks.launch, false);
  assert.match(badInit.why, /the launch ended refused/);
  // A wrong answer.
  const wrong = await runSmoke(opts(smokeClaude({ answer: 'guess' })));
  assert.equal(wrong.pass, false);
  assert.deepEqual([wrong.checks.answer, wrong.checks.launch], [false, true]);
  // Refused before it starts (a stale red team): no launch.
  const refusedClaude = smokeClaude();
  const refused = await runSmoke(opts(refusedClaude, { status: staleTeam }));
  assert.equal(refused.pass, false);
  assert.equal(refused.launchId, null);
  assert.equal(refusedClaude.launches(), 0);
  // The real journal reader: the agent's notes from that launch (none from a stand-in).
  assert.deepEqual((await import('../../src/doctor/smoke.js')).launchNotes({ cwd: f.root, env: f.env, launchId: p.launchId }), []);
  // The command: exit 0 on a pass, 4 on a fail.
  let out = '';
  const io = (smoke) => ({ cwd: f.root, env: f.env, stdout: { write: (x) => (out += x) }, smoke });
  assert.equal(await doctorCmd.run({ positionals: [], values: { smoke: true } }, io(async () => p)), EXIT.OK);
  assert.match(out, /smoke launch \d{14}-[0-9a-f]{8}: pass/);
  assert.equal(await doctorCmd.run({ positionals: [], values: { smoke: true } }, io(async () => noMcp)), EXIT.BLOCKED);
  assert.match(out, /: fail: the MCP call/);
});

// T4: the check before a run.

launchTest('47 T4: mirai run, plan and build stop on a red before the run lock, with doctor\'s fix; a green costs no launch', async () => {
  const f = await ready();
  const store = openStore(f.io);
  const before = readRunState(store);
  const claude = smokeClaude();
  // The machine stood in, but not the red team: the launch's own stand-in (launchOptions.status,
  // io.redTeamStatus) is what the check reads, as the launch would.
  const { redTeam: _team, ...checks } = stubs();
  const withStubs = (o) => preflight({ ...o, checks });
  // mirai run (driveTicket): a stale red team stops it before the run lock; no step, no launch.
  let stepped = 0;
  const steps = new Proxy({}, { get: () => async () => { stepped += 1; return { outcome: 'ok' }; } });
  await assert.rejects(driveTicket({ cwd: f.root, env: f.env, ticket: 'PMT-31', steps, caffeinate: () => ({ stop: () => {}, note: null }), launchOptions: { claude: claude.path, status: staleTeam }, preflight: withStubs }), (e) => {
    assert.equal(e.code, 'preflight');
    assert.equal(e.exitCode, EXIT.BLOCKED);
    assert.match(e.message, /^mirai run PMT-31 stopped before it started: doctor found a red item: Red team/);
    assert.match(e.hint, /mirai redteam run --kept, in your terminal/);
    return true;
  });
  assert.equal(runLockHolder(f.env), null, 'the run lock was never taken');
  assert.deepEqual(readRunState(store), before, 'no run started');
  assert.equal(stepped, 0);
  // mirai plan and mirai build: the same, from your terminal.
  for (const argv of [['plan', 'PMT-31'], ['build', 'PMT-31']]) {
    const r = await tty(argv, f.io, [], { claude: claude.path, redTeamStatus: staleTeam, preflight: withStubs });
    assert.equal(r.code, EXIT.BLOCKED, `${argv[0]}: ${r.err}`);
    assert.match(r.err, new RegExp(`mirai ${argv[0]} PMT-31 stopped before it started`));
    assert.match(r.err, /mirai redteam run --kept/);
    assert.equal(runLockHolder(f.env), null);
  }
  assert.equal(claude.launches(), 0, 'nothing launched');
  // Several reds: every one named; the fix lines in order.
  await assert.rejects(preflight({ cwd: f.root, env: f.env, checks: stubs({ redTeam: staleTeam, dockerDisk: async () => ({ free: 1e9, used: 1e9, limit: 2e9 }) }) }), (e) => /2 red items/.test(e.message) && /; then Docker disk: free some/.test(e.hint));
  // Green: the night checks as doctor reports them (an old usage reading is no stop by day), no launch.
  const items = await preflight({ cwd: f.root, env: f.env, checks, launchOptions: { claude: claude.path, status: greenTeam } });
  assert.deepEqual(items.map((i) => i.id).sort(), [...NIGHT_CHECKS].filter((id) => id !== 'merge-method').sort(), 'the preflight reads no host (55-46)');
  assert.equal(claude.launches(), 0, 'a green costs no launch');
});

// T8: the session list (21f).

test('47 T8: /mirai doctor takes --night and --smoke from your session', () => {
  assert.deepEqual(COMMANDS.doctor.argv({ night: true, json: true }), ['doctor', '--night', '--json']);
  assert.deepEqual(COMMANDS.doctor.argv({ smoke: true }), ['doctor', '--smoke']);
  assert.ok(['fix', 'json', 'night', 'smoke'].every((x) => COMMANDS.doctor.flags.includes(x)));
});

launchTest('51o F127 (rehearsal R2): before a run, a reserve-only stop is left to the run\'s own usage check (it knows the ticket\'s grant); doctor and the night still show it red', async () => {
  const f = await passed();
  mkdirSync(join(f.env.HOME, '.config', 'mirai'), { recursive: true });
  writeFileSync(join(f.env.HOME, '.config', 'mirai', 'config.toml'), '[usage]\nreserve = 97\nweek_max = 100\nnight_max = 100\n');
  reading(f);
  const pre = item(await runChecks({ cwd: f.root, env: f.env, ...stubs(), mode: 'preflight' }), 'usage');
  assert.equal(pre.state, 'yellow');
  assert.match(pre.hint, /usage\.reserve.*the session asks you/);
  for (const mode of ['full', 'night']) assert.equal(item(await runChecks({ cwd: f.root, env: f.env, ...stubs(), mode }), 'usage').state, 'red', mode);
  assert.match(item(await runChecks({ cwd: f.root, env: f.env, ...stubs(), mode: 'night' }), 'usage').hint, /a night never goes past the reserve/);
});

launchTest('52-16: Docker not answering is red before a run (preflight), code docker-down; yellow in mirai doctor', async () => {
  const f = await ready();
  const down = stubs({ dockerDisk: async () => ({ error: 'Docker didn\'t answer' }), levelImagesOf: async () => ({ missing: [] }) });
  const pre = await runChecks({ cwd: f.root, env: f.env, ...down, mode: 'preflight' });
  const d = pre.find((i) => i.id === 'docker-disk');
  assert.deepEqual([d.state, d.code], ['red', 'docker-down']);
  const full = await runChecks({ cwd: f.root, env: f.env, ...down, mode: 'full' });
  assert.equal(full.find((i) => i.id === 'docker-disk').state, 'yellow');
  await assert.rejects(preflight({ cwd: f.root, env: f.env, checks: down }), (e) => e.code === 'preflight' && e.items.some((i) => i.code === 'docker-down'));
});

launchTest('52-18, 52-36: Test config names a missing image, its levels and the build command (yellow); a MySQL socket ping is flagged', async () => {
  const f = await ready();
  const missing = async () => ({ missing: [{ service: 'playwright', image: 'sample-playwright:latest', levels: ['e2e'] }] });
  const t = item(await runChecks({ cwd: f.root, env: f.env, ...stubs({ levelImagesOf: missing }) }), 'run-tests-config');
  assert.equal(t.state, 'yellow');
  assert.match(t.detail, /playwright's image sample-playwright:latest isn't on this Mac \(it stops e2e\)/);
  assert.match(t.hint, /docker compose build playwright/);
  const fine = item(await runChecks({ cwd: f.root, env: f.env, ...stubs({ levelImagesOf: async () => ({ missing: [] }) }) }), 'run-tests-config');
  assert.equal(fine.state, 'ok');
});

test('52-40 (F93): the run\'s version note: the copy newer, the launcher newer, none when equal or unknown; never a stop', async () => {
  const { versionNote } = await import('../../src/doctor/preflight.js');
  const env = { MIRAI_LAUNCHER_VERSION: '0.4.6', MIRAI_LAUNCHER_PATH: '/usr/local/lib/node_modules/mirai/bin/launch.js' };
  assert.equal(versionNote(env, '0.4.7'), 'this terminal runs launcher 0.4.6 (/usr/local/lib/node_modules/mirai/bin/launch.js); an update needs a new terminal: close this one, open a new one, then mirai --version');
  assert.equal(versionNote({ ...env, MIRAI_LAUNCHER_VERSION: '0.4.8' }, '0.4.7'), 'this project\'s copy is 0.4.7: refresh it (mirai init --refresh) as the update steps say');
  assert.equal(versionNote({ ...env, MIRAI_LAUNCHER_VERSION: '0.4.7' }, '0.4.7'), null);
  assert.equal(versionNote({}, '0.4.7'), null);
  assert.equal(versionNote({ MIRAI_LAUNCHER_VERSION: '0.10.0' }, '0.9.9').startsWith('this project\'s copy is 0.9.9'), true, 'compared as numbers');
});
