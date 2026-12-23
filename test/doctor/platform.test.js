import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import doctorCmd, { liveSandbox } from '../../src/cli/commands/doctor.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { compareVersions, MACOS_LINE, PATHS, platformChecks, versionOf, WSL_LINE } from '../../src/doctor/platform.js';
import { writeToken } from '../../src/sign/token.js';
import { tmp } from '../store/helpers.js';

// Units P02/P03: mirai doctor --platform. Each check with a passing and a failing machine, made
// of fake answers (no command runs); the macOS one-liner; the guard that platform.js asks src/os/
// and spawns nothing itself.

// Unit P01+P04: systemOf names the system; Linux is supported.
const LINUX = Object.freeze({ platform: 'linux', name: 'ubuntu', version: '24.04', build: '6.8.0-149-generic', supported: true, label: 'Ubuntu 24.04 (Linux 6.8.0-149)' });
const MAC = Object.freeze({ platform: 'darwin', name: 'macos', version: '26.7', build: '25H1', supported: true, label: 'macOS 26.7 (25H1)' });
const ROOTLESS = '/run/user/1001/docker.sock';

// A healthy Ubuntu 24.04 with rootless Docker, at the versions the research ran on
// (research/11-linux.md); `over` replaces answers: files (path -> text, or
// true for a file that exists), commands ("cmd args" -> { status, stdout } or null when missing).
function machine(over = {}) {
  const files = {
    '/proc/version': 'Linux version 6.8.0-149-generic (buildd@lcy02) #1 SMP',
    '/etc/os-release': 'PRETTY_NAME="Ubuntu 24.04.5 LTS"\nNAME="Ubuntu"\nVERSION_ID="24.04"\nID=ubuntu\n',
    '/proc/self/status': 'Name:\tnode\nSeccomp:\t0\nSeccomp_filters:\t0\n',
    [PATHS.userns]: '1\n',
    [PATHS.bwrapProfile]: true, [PATHS.bwrap]: true, [PATHS.socat]: true, [PATHS.git]: true, [PATHS.docker]: true, [PATHS.compose]: true,
    [PATHS.rootful]: true, [ROOTLESS]: true,
    ...(over.files ?? {}),
  };
  const ok = (stdout) => ({ status: 0, stdout, stderr: '' });
  const commands = {
    'uname -r': ok('6.8.0-149-generic\n'),
    'uname -m': ok('x86_64\n'),
    'id -nG': ok('miraiprobe\n'),
    [`${PATHS.bwrap} --version`]: ok('bubblewrap 0.9.0\n'),
    [`${PATHS.bwrap} --ro-bind / / --unshare-user --unshare-pid true`]: ok(''),
    [`${PATHS.socat} -V`]: ok('socat by Gerhard Rieger and contributors - see www.dest-unreach.org\nsocat version 1.8.0.0 on 2024\n'),
    [`${PATHS.docker} info --format {{json .SecurityOptions}}`]: ok('["name=seccomp,profile=builtin","name=rootless","name=cgroupns"]\n'),
    [`${PATHS.docker} --version`]: ok('Docker version 29.10.2, build 57d3ebd\n'),
    [`${PATHS.compose} version --short`]: ok('5.8.1\n'),
    [`${PATHS.git} --version`]: ok('git version 2.43.0\n'),
    ...(over.commands ?? {}),
  };
  const calls = [];
  return {
    calls,
    env: { HOME: '/home/miraiprobe', USER: 'miraiprobe', XDG_RUNTIME_DIR: '/run/user/1001', ...(over.env ?? {}) },
    uid: 1001,
    exists: (p) => files[p] !== undefined && files[p] !== null,
    read: (p) => (typeof files[p] === 'string' ? files[p] : null),
    run: (cmd, args, opts) => {
      calls.push({ cmd, args, opts });
      const r = commands[[cmd, ...args].join(' ')];
      return r === undefined ? null : r;
    },
  };
}
const byId = (r, id) => r.items.find((i) => i.id === id);
const check = (over, id, options = {}) => byId(platformChecks(machine(over), { system: LINUX, ...options }), id);

test('P02/P03: the machine the research ran on, with rootless Docker: every check ok; the order', () => {
  const r = platformChecks(machine(), { system: LINUX });
  assert.equal(r.system, 'linux');
  assert.deepEqual(r.items.map((i) => i.id), ['os', 'bwrap', 'socat', 'userns', 'seccomp', 'docker-setup', 'docker-client', 'git']);
  for (const i of r.items) assert.equal(i.state, 'ok', `${i.id}: ${i.detail}`);
  assert.match(byId(r, 'os').detail, /Ubuntu 24\.04\.5 LTS, kernel 6\.8\.0-149-generic \(tested\)/);
  assert.match(byId(r, 'docker-client').detail, /docker 29\.10\.2 \(tested\); compose 5\.8\.1 \(tested\)/);
  assert.match(byId(r, 'git').detail, /git 2\.43\.0 \(tested\)/);
  assert.match(byId(r, 'bwrap').detail, /bubblewrap 0\.9\.0/);
  assert.match(byId(r, 'docker-setup').detail, /rootless Docker at \/run\/user\/1001\/docker\.sock/);
});

test('P02/P03: versions the research didn\'t run on: yellow with a fix line, never ok; Docker or Compose below the tested one is red', () => {
  const kernel = check({ commands: { 'uname -r': { status: 0, stdout: '6.8.0-1555-generic\n' } } }, 'os');
  assert.equal(kernel.state, 'yellow');
  assert.match(kernel.detail, /kernel 6\.8\.0-1555-generic: kernel not tested; recorded as untested, never assumed equal/);
  assert.ok(kernel.hint);
  const release = check({ files: { '/etc/os-release': 'PRETTY_NAME="Ubuntu 26.04 LTS"\nVERSION_ID="26.04"\nID=ubuntu\n' } }, 'os');
  assert.equal(release.state, 'yellow');
  assert.match(release.detail, /release not tested/);
  const newer = check({ commands: { [`${PATHS.docker} --version`]: { status: 0, stdout: 'Docker version 29.11.0, build x\n' } } }, 'docker-client');
  assert.equal(newer.state, 'yellow');
  assert.match(newer.detail, /docker 29\.11\.0 isn't a tested version \(29\.10\.2\); compose 5\.8\.1 \(tested\)/);
  const older = check({ commands: { [`${PATHS.compose} version --short`]: { status: 0, stdout: '2.29.7\n' } } }, 'docker-client');
  assert.equal(older.state, 'red');
  assert.match(older.detail, /compose 2\.29\.7 is older than every tested version \(5\.8\.1\)/);
  const oldGit = check({ commands: { [`${PATHS.git} --version`]: { status: 0, stdout: 'git version 2.39.5\n' } } }, 'git');
  assert.equal(oldGit.state, 'yellow', 'git is never red for its version');
  assert.match(oldGit.hint, /run P03's git probes on this version/);
});

test('P02/P03: bwrap and socat: missing or too old is red with the apt line; 0.4.x is yellow', () => {
  const gone = check({ files: { [PATHS.bwrap]: null } }, 'bwrap');
  assert.equal(gone.state, 'red');
  assert.equal(gone.hint, 'sudo apt-get install bubblewrap');
  const old = check({ commands: { [`${PATHS.bwrap} --version`]: { status: 0, stdout: 'bubblewrap 0.3.3\n' } } }, 'bwrap');
  assert.equal(old.state, 'red');
  assert.match(old.detail, /0\.4\.0 or later/);
  assert.equal(check({ commands: { [`${PATHS.bwrap} --version`]: { status: 0, stdout: 'bubblewrap 0.4.1\n' } } }, 'bwrap').state, 'yellow');
  const socat = check({ files: { [PATHS.socat]: null } }, 'socat');
  assert.equal(socat.state, 'red');
  assert.equal(socat.hint, 'sudo apt-get install socat');
});

test('P02/P03 Q-3 A: userns red when bwrap can\'t unshare (the profile is the fix); the global switch is refused even when bwrap works', () => {
  const fails = check({ files: { [PATHS.bwrapProfile]: null }, commands: { [`${PATHS.bwrap} --ro-bind / / --unshare-user --unshare-pid true`]: { status: 1, stdout: '', stderr: 'bwrap: setting up uid map: Permission denied\n' } } }, 'userns');
  assert.equal(fails.state, 'red');
  assert.match(fails.detail, /no bwrap profile.*setting up uid map: Permission denied/);
  assert.match(fails.hint, /\/etc\/apparmor\.d\/bwrap.*never the global sysctl/);
  const global = check({ files: { [PATHS.userns]: '0\n' } }, 'userns');
  assert.equal(global.state, 'red');
  assert.match(global.detail, /global switch is off/);
  assert.match(global.hint, /apparmor_restrict_unprivileged_userns=1.*\/etc\/apparmor\.d\/bwrap/);
  // A kernel without the restriction: fine when bwrap works.
  const none = check({ files: { [PATHS.userns]: null } }, 'userns');
  assert.equal(none.state, 'ok');
  assert.match(none.detail, /no AppArmor restriction/);
});

test('P02/P03: seccomp red without kernel support or on another processor; --live shows L0\'s evidence or its error', () => {
  assert.equal(check({}, 'seccomp').state, 'ok');
  const noKernel = check({ files: { '/proc/self/status': 'Name:\tnode\n' } }, 'seccomp');
  assert.equal(noKernel.state, 'red');
  assert.match(noKernel.hint, /blocker/);
  assert.equal(check({ commands: { 'uname -m': { status: 0, stdout: 'riscv64\n' } } }, 'seccomp').state, 'red');
  assert.equal(check({}, 'claude-sandbox'), undefined, 'not run without --live');
  assert.equal(check({}, 'claude-sandbox', { live: { runtime: '1', seccomp: '2' } }).state, 'ok');
  const off = check({}, 'claude-sandbox', { live: { runtime: null, seccomp: '0' } });
  assert.equal(off.state, 'red');
  assert.match(off.detail, /Seccomp: 0; SANDBOX_RUNTIME not set/);
  const err = check({}, 'claude-sandbox', { live: { error: 'no login token', hint: 'run claude setup-token, then mirai token set' } });
  assert.equal(err.state, 'red');
  assert.equal(err.hint, 'run claude setup-token, then mirai token set');
});

test('P02/P03 Q-1 A, Q-4 A: docker-setup refuses the docker group, Docker Desktop, a rootful daemon on the rootless path, and no daemon', () => {
  const group = check({ commands: { 'id -nG': { status: 0, stdout: 'miraiprobe docker\n' } } }, 'docker-setup');
  assert.equal(group.state, 'red');
  assert.match(group.detail, /docker group: rootful Docker is root on this machine/);
  assert.match(group.hint, /sudo gpasswd -d miraiprobe docker.*dockerd-rootless-setuptool\.sh install/);
  const desktop = check({ files: { '/home/miraiprobe/.docker/desktop/docker.sock': true } }, 'docker-setup');
  assert.equal(desktop.state, 'red');
  assert.match(desktop.detail, /Docker Desktop for Linux: not tested yet/);
  const down = check({ files: { [ROOTLESS]: null } }, 'docker-setup');
  assert.equal(down.state, 'red');
  assert.match(down.hint, /dockerd-rootless-setuptool\.sh install && systemctl --user enable --now docker/);
  const rootful = check({ commands: { [`${PATHS.docker} info --format {{json .SecurityOptions}}`]: { status: 0, stdout: '["name=seccomp,profile=builtin"]\n' } } }, 'docker-setup');
  assert.equal(rootful.state, 'red');
  assert.match(rootful.detail, /isn't rootless/);
  // The rootless socket comes from XDG_RUNTIME_DIR, else /run/user/<uid>; the client gets only it.
  const m = machine({ env: { XDG_RUNTIME_DIR: '' } });
  assert.equal(byId(platformChecks(m, { system: LINUX }), 'docker-setup').state, 'ok');
  const info = m.calls.find((c) => c.args[0] === 'info');
  assert.deepEqual(info.opts.env, { PATH: '/usr/bin:/bin', HOME: '/home/miraiprobe', DOCKER_HOST: `unix://${ROOTLESS}` });
});

test('P02/P03: docker-client red when the client or Compose plugin is missing; git missing red', () => {
  const noCompose = check({ files: { [PATHS.compose]: null } }, 'docker-client');
  assert.equal(noCompose.state, 'red');
  assert.equal(noCompose.hint, 'sudo apt-get install docker-ce-cli docker-compose-plugin');
  assert.equal(check({ files: { [PATHS.docker]: null } }, 'docker-client').state, 'red');
  assert.equal(check({ files: { [PATHS.git]: null } }, 'git').state, 'red');
});

test('P02/P03: the system: not Ubuntu is red; WSL is one red line (P06); macOS is one line and no check', () => {
  const debian = check({ files: { '/etc/os-release': 'PRETTY_NAME="Debian GNU/Linux 12"\nID=debian\nVERSION_ID="12"\n' } }, 'os');
  assert.equal(debian.state, 'red');
  const wsl = platformChecks(machine({ files: { '/proc/version': 'Linux version 5.15.153.1-microsoft-standard-WSL2' } }), { system: LINUX });
  assert.equal(wsl.system, 'wsl');
  assert.equal(wsl.line, WSL_LINE);
  assert.deepEqual(wsl.items.map((i) => [i.id, i.state]), [['wsl', 'red']]);
  const m = machine();
  const mac = platformChecks(m, { system: MAC });
  assert.deepEqual(mac, { system: 'macos', line: MACOS_LINE, items: [] });
  assert.equal(m.calls.length, 0, 'nothing asked on macOS');
});

test('P02/P03: versions are read from each tool\'s own output and compared by number', () => {
  assert.deepEqual(versionOf('Docker version 27.3.1, build ce12230'), [27, 3, 1]);
  assert.deepEqual(versionOf('v2.29.7'), [2, 29, 7]);
  assert.deepEqual(versionOf('git version 2.43.0'), [2, 43, 0]);
  assert.deepEqual(versionOf('bubblewrap 0.10'), [0, 10, 0]);
  assert.equal(versionOf('nothing'), null);
  assert.equal(compareVersions([0, 10, 0], [0, 9, 9]), 1);
  assert.equal(compareVersions([2, 43, 0], [2, 43, 0]), 0);
});

const io = (over = {}) => {
  let out = '';
  return { io: { cwd: '/', env: {}, stdout: { write: (s) => (out += s) }, ...over }, out: () => out };
};

test('P02/P03: mirai doctor --platform: macOS prints one line and exits 0; plain doctor is unchanged; --live needs --platform', async () => {
  const mac = io({ system: MAC, platformAsk: machine() });
  assert.equal(await doctorCmd.run({ positionals: [], values: { platform: true } }, mac.io), EXIT.OK);
  assert.equal(mac.out(), `${MACOS_LINE}\n`);
  await assert.rejects(doctorCmd.run({ positionals: [], values: { live: true } }, io().io), /--live goes with --platform/);
  await assert.rejects(doctorCmd.run({ positionals: [], values: { platform: true, fix: true } }, io().io), /--platform and --fix don't go together/);
  assert.match(doctorCmd.usage, /--platform \[--live\]/);
});

test('P02/P03: mirai doctor --platform on Linux: each item with its mark, the to-do list with fix lines, the exit code; --json; --live runs once', async () => {
  const healthy = io({ system: LINUX, platformAsk: machine() });
  assert.equal(await doctorCmd.run({ positionals: [], values: { platform: true } }, healthy.io), EXIT.OK);
  assert.match(healthy.out(), /^ok {6}bwrap {12}bubblewrap 0\.9\.0$/m);
  assert.match(healthy.out(), /claude-sandbox +not run: add --live/);
  assert.match(healthy.out(), /8 ok, 0 yellow, 0 red\n$/);
  const untested = io({ system: LINUX, platformAsk: machine({ commands: { 'uname -r': { status: 0, stdout: '6.8.0-1555-generic\n' } } }) });
  assert.equal(await doctorCmd.run({ positionals: [], values: { platform: true } }, untested.io), EXIT.OK);
  assert.match(untested.out(), /^to do:\n {2}os: run P02\/P03's probes/m);
  assert.match(untested.out(), /7 ok, 1 yellow, 0 red\n$/);

  const group = io({ system: LINUX, platformAsk: machine({ commands: { 'id -nG': { status: 0, stdout: 'miraiprobe docker\n' } } }) });
  assert.equal(await doctorCmd.run({ positionals: [], values: { platform: true } }, group.io), EXIT.NEEDS_HUMAN);
  assert.match(group.out(), /^red +docker-setup/m);

  const json = io({ system: LINUX, platformAsk: machine() });
  assert.equal(await doctorCmd.run({ positionals: [], values: { platform: true, json: true } }, json.io), EXIT.OK);
  const parsed = JSON.parse(json.out());
  assert.equal(parsed.system, 'linux');
  assert.equal(parsed.items.length, 8);

  let runs = 0;
  const live = io({ system: LINUX, platformAsk: machine(), liveSandbox: async () => { runs += 1; return { runtime: '1', seccomp: '2' }; } });
  assert.equal(await doctorCmd.run({ positionals: [], values: { platform: true, live: true } }, live.io), EXIT.OK);
  assert.equal(runs, 1);
  assert.match(live.out(), /^ok {6}claude-sandbox {3}Seccomp: 2; SANDBOX_RUNTIME set$/m);
  // Not on macOS: no run is spent where the checks don't apply.
  const macLive = io({ system: MAC, platformAsk: machine(), liveSandbox: async () => { runs += 1; return {}; } });
  await doctorCmd.run({ positionals: [], values: { platform: true, live: true } }, macLive.io);
  assert.equal(runs, 1);
});

test('P02/P03: the live run: Haiku, the strict sandbox with failIfUnavailable, the token from mirai token set, never in its answer', async () => {
  const home = tmp('platform-live');
  const bin = join(home, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'claude'), '#!/bin/sh\nexit 0\n');
  chmodSync(join(bin, 'claude'), 0o755);
  const env = { HOME: home, PATH: bin };
  assert.match((await liveSandbox({ env })).error, /no login token/);
  const token = `sk-ant-oat01-${'Ab9_-x'.repeat(16)}`;
  writeToken(env, token);
  let seen = null;
  const answer = (text) => async (claude, launch) => {
    seen = { claude, launch, settings: JSON.parse(readFileSync(launch.args[launch.args.indexOf('--settings') + 1], 'utf8')) };
    return { exit: 0, stdout: `${JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', content: text }] } })}\n`, stderr: '' };
  };
  const r = await liveSandbox({ env, run: answer('#rt\nbwrap\n#sc\nSeccomp:\t2\n#end\n') });
  assert.deepEqual(r, { runtime: 'bwrap', seccomp: '2' });
  assert.equal(seen.claude, join(bin, 'claude'));
  assert.equal(seen.launch.env.CLAUDE_CODE_OAUTH_TOKEN, token);
  for (const flag of ['--restricted', '--strict-mcp-config']) assert.ok(seen.launch.args.includes(flag), flag);
  assert.equal(seen.launch.args[seen.launch.args.indexOf('--model') + 1], 'haiku');
  assert.equal(seen.launch.args[seen.launch.args.indexOf('--permission-mode') + 1], 'dontAsk');
  assert.equal(seen.settings.sandbox.failIfUnavailable, true);
  assert.equal(seen.settings.sandbox.allowUnsandboxedCommands, false);
  const off = await liveSandbox({ env, run: async () => ({ exit: 1, stdout: '', stderr: `sandbox unavailable ${token}\n` }) });
  assert.match(off.error, /without the Bash output \(exit 1\): sandbox unavailable <token>/);
});

test('P02/P03: platform.js asks src/os/ for the system and spawns nothing itself', () => {
  const text = readFileSync(fileURLToPath(new URL('../../src/doctor/platform.js', import.meta.url)), 'utf8');
  assert.match(text, /^import \{ systemOf \} from '\.\.\/os\/index\.js';$/m);
  const imports = [...text.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]);
  assert.deepEqual(imports, ['../os/index.js']);
  const code = text.replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(code, /child_process|spawn|execFile|execSync|process\.platform/);
});
