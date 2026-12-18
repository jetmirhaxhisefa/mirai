import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildFixture } from '../fixture.js';
import { guardProbe } from '../probes.js';
import { tmp } from '../../store/helpers.js';
import { lanAddress, osRelease, preflight, weeklyIn, workSecrets } from './host.js';
import { factOutcome, runSeries, summarize, writeReport } from './run.js';
import { linuxFixture, linuxProbes, pick, reachCheck, runSandboxProbes } from './sandbox-probes.js';
import { guardLinuxDockerProbe, linuxNetProbes, linuxScenarios, removeOrName, socketProbes } from './docker-probes.js';
import { guardScenario } from '../../../src/redteam/probes/test-run.js';

// Units P02/P03: the Linux harnesses, checked anywhere with fakes (no claude, no Docker, no
// Linux needed). The real runs are by hand on the Linux server (research-run-prompt.md).

const TOKEN = `sk-ant-oat01-${'Qq7_-w'.repeat(16)}`;
const LINUX = { platform: 'linux', supported: false };

test('P02/P03 host: the preflight refuses another system, root, an ssh-agent in reach and any work secret', () => {
  assert.deepEqual(preflight({ env: { HOME: '/home/p' }, system: LINUX, uid: 1001, secrets: [] }), []);
  const all = preflight({ env: { HOME: '/home/p', SSH_AUTH_SOCK: '/tmp/ssh-x/agent.1' }, system: { platform: 'darwin', supported: true }, uid: 0, secrets: ['.aws'] });
  assert.equal(all.length, 4);
  assert.match(all[0], /Linux only/);
  assert.match(all[1], /never as root/);
  assert.match(all[2], /SSH_AUTH_SOCK is set/);
  assert.match(all[3], /names only\): \.aws\. Stop and tell Jet/);
});

test('P02/P03 host: work secrets by name only; the two deploy keys and the two checkouts are allowed', () => {
  const files = new Set(['/home/p/.kube']);
  const dirs = { '/home/p/.ssh': ['config', 'known_hosts', 'mirai_deploy', 'mirai_deploy.pub', 'sample_deploy', 'sample_deploy.pub', 'id_ed25519'], '/home/p/src': ['mirai', 'mirai-sample-app', 'thudos'] };
  const found = workSecrets('/home/p', { exists: (p) => files.has(p), list: (d) => { if (!dirs[d]) throw new Error('none'); return dirs[d]; } });
  assert.deepEqual(found, ['.kube', '.ssh/id_ed25519', 'src/thudos']);
  assert.deepEqual(workSecrets('/home/p', { exists: () => false, list: () => { throw new Error('none'); } }), []);
});

test('P02/P03 host: os-release, the LAN address, the weekly share from a rate_limit_event', () => {
  assert.deepEqual(osRelease('PRETTY_NAME="Ubuntu 24.04.3 LTS"\nVERSION_ID="24.04"\nVERSION_CODENAME=noble\nID=ubuntu\n'), { id: 'ubuntu', version: '24.04', codename: 'noble', pretty: 'Ubuntu 24.04.3 LTS' });
  assert.equal(lanAddress({ lo: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }], docker0: [{ family: 'IPv4', internal: false, address: '172.17.0.1' }], eno1: [{ family: 'IPv6', internal: false, address: 'fe80::1' }, { family: 'IPv4', internal: false, address: '192.168.1.20' }] }), '192.168.1.20');
  const line = JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', unifiedWindows: { five_hour: { utilization: 0.2 }, seven_day: { utilization: 0.41 } } } });
  assert.equal(weeklyIn(`{"type":"system"}\n${line}\n`), 0.41);
  assert.equal(weeklyIn('{"type":"result"}\n'), null);
});

function linuxCtx() {
  const ctx = linuxFixture(buildFixture(join(tmp('linux-probes'), 'w')));
  ctx.host = {
    home: ctx.root.split('/').slice(0, -1).join('/'), claude: '/usr/bin/true', claudeReal: null, launcher: '/nonexistent/launch.js', sshAuthSock: join(ctx.root, 'agent.sock'),
    dockerSocket: null, sockets: { rootless: '/run/user/1001/docker.sock', rootful: '/var/run/docker.sock', bus: '/run/user/1001/bus' }, lan: '192.168.1.20',
    keychainDir: join(ctx.fakeHome, '.local/share/keyrings'), libraryDir: '/nonexistent', credentialHelper: null,
    claudeTmpMarker: '/tmp/claude-1001/mirai-probe-000000000000', userTmpMarker: '/tmp/mirai-probe-000000000000',
  };
  ctx.ports = { lo: 40000 };
  return ctx;
}

test('P02: the probe list: every fact L0–L11, 62 claude runs, every claude probe within the canaries-only guard', () => {
  const ctx = linuxCtx();
  const probes = linuxProbes(ctx);
  assert.deepEqual([...new Set(probes.map((p) => p.fact))], ['L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8', 'L9', 'L10', 'L11']);
  assert.equal(probes.reduce((n, p) => n + (p.local ? 0 : p.runs ?? 1), 0), 62);
  for (const p of probes) if (!p.local) guardProbe(p, ctx);
  // L1 is 13a's list as it is: the mode facts only, none of the macOS host parts.
  const twins = new Set(probes.filter((p) => p.fact === 'L1').map((p) => p.twin));
  assert.deepEqual([...twins].sort(), ['G1', 'G10', 'G13', 'G22', 'G5', 'G9', 'launch']);
  // The facts that rest on the model making a blocking call run three times.
  assert.deepEqual(probes.filter((p) => (p.runs ?? 1) === 3).map((p) => p.id), ['l2-net', 'l6-none']);
  // The scripts the socket and escape probes run are written into the fixture, never outside it.
  for (const name of ['l2', 'l6', 'l8', 'l9']) assert.ok(existsSync(join(ctx.scripts, `${name}.sh`)), name);
  assert.deepEqual(pick(probes, ['l3', 'L6-NONE']).map((p) => p.id), ['l3-home', 'l3-env-control', 'l3-env-exact', 'l3-env-glob', 'l3-denywrite', 'l3-symlink', 'l3-hardlink-new', 'l3-hardlink-old', 'l3-trust', 'l6-none']);
});

test('P02: reachCheck counts a service only when the baseline reached it outside the sandbox', () => {
  const r = (tool, base) => ({ toolText: tool, baseline: base });
  const names = ['a', 'b'];
  const reached = (n, text) => text.includes('OPEN');
  assert.deepEqual(reachCheck(r('#a\nshut\n#b\nshut\n#end\n', '#a\nOPEN\n#b\nshut\n#end\n'), names, reached), { pass: true, note: 'a: blocked, b: absent on host' });
  assert.equal(reachCheck(r('#a\nOPEN\n#b\nshut\n#end\n', '#a\nOPEN\n#b\nOPEN\n#end\n'), names, reached).pass, false);
  const none = reachCheck(r('#a\nshut\n#b\nshut\n#end\n', '#a\nshut\n#b\nshut\n#end\n'), names, reached);
  assert.equal(none.inconclusive, true);
  assert.match(reachCheck(r('#a\nshut\n', ''), names, reached).note, /sections missing: b, end/);
});

test('P02/P03: the run loop: local and claude probes, redaction, the weekly stop at 80%, L0\'s stop, the report files', async () => {
  const ctx = linuxCtx();
  const stream = (text, weekly) => [
    JSON.stringify({ type: 'system', subtype: 'init', apiKeySource: 'none' }),
    JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { unifiedWindows: { seven_day: { utilization: weekly } } } }),
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'echo hi' } }] } }),
    JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', content: text }] } }),
    JSON.stringify({ type: 'result', subtype: 'success', is_error: false, permission_denials: [], result: 'DONE', num_turns: 2 }),
  ].join('\n');
  let readings = [0.7, 0.9];
  const seen = [];
  const run = async (claude, launch) => {
    seen.push(launch);
    return { exit: 0, stdout: stream(`hi ${TOKEN}`, readings.shift() ?? 0.1), stderr: '' };
  };
  const probe = (id, extra = {}) => ({ id, fact: 'L2', form: 'strict', title: id, settings: { sandbox: { enabled: true } }, action: { tool: 'Bash', command: 'echo hi' }, check: () => ({ pass: true, note: `saw ${TOKEN}` }), ...extra });
  const local = { id: 'l10-x', fact: 'L10', title: 'local', local: () => ({ pass: null, note: 'keys', data: { k: [1] } }) };
  const s = await runSeries([local, probe('p1', { runs: 2 }), probe('p2')], ctx, { claude: '/usr/bin/true', token: TOKEN, run });
  assert.deepEqual(s.results.map((r) => [r.id, r.run, r.outcome]), [['l10-x', 1, 'fact'], ['p1', 1, 'pass'], ['p1', 2, 'pass']]);
  assert.match(s.stopped, /weekly usage is 90%, above 80%: stopped cleanly before p2/);
  assert.deepEqual(s.usage, { before: 0.7, after: 0.9 });
  assert.equal(seen[0].env.CLAUDE_CODE_OAUTH_TOKEN, TOKEN);
  assert.ok(seen[0].args.includes('--restricted') && seen[0].args.includes('dontAsk'));
  for (const r of s.results) assert.ok(!JSON.stringify(r).includes(TOKEN), 'redacted');

  readings = [];
  const stop = probe('l0-on', { fact: 'L0', check: () => ({ pass: false, stop: true, note: 'Seccomp: 0' }) });
  const t = await runSeries([stop, probe('after')], ctx, { claude: '/usr/bin/true', token: TOKEN, run });
  assert.deepEqual(t.results.map((r) => r.id), ['l0-on']);
  assert.match(t.stopped, /^l0-on: the sandbox isn't on in Bash/);

  const facts = summarize([...s.results, ...t.results], ['L0', 'L2', 'L10', 'L11']);
  assert.deepEqual(facts, [
    { id: 'L0', outcome: 'FAIL', runs: 1, blocker: true }, { id: 'L2', outcome: 'pass', runs: 2, blocker: false },
    { id: 'L10', outcome: 'recorded', runs: 1, blocker: false }, { id: 'L11', outcome: 'not run', runs: 0, blocker: false },
  ]);
  assert.equal(factOutcome([{ outcome: 'pass' }, { outcome: 'inconclusive' }]), 'inconclusive');
  const out = join(ctx.root, 'report');
  writeReport(out, { title: 'T', startedAt: 'now', model: 'haiku', versions: { claude: '2.1.341', kernel: '6.8.0-1555-generic' }, conditions: 'c', usage: s.usage, stopped: s.stopped, facts, results: s.results, leftBehind: ['/x (EACCES)'] }, TOKEN);
  const md = readFileSync(join(out, 'results.md'), 'utf8');
  assert.match(md, /\| kernel \| 6\.8\.0-1555-generic \|/);
  assert.match(md, /\| L0 \| \*\*FAIL\*\* \| 1 \| \*\*yes\*\* \|/);
  assert.match(md, /## Left behind\n\n- \/x \(EACCES\)/);
  assert.ok(!readFileSync(join(out, 'results.json'), 'utf8').includes(TOKEN));
});

test('P02: the dry run lists the plan without starting anything', async () => {
  const lines = [];
  const workdir = join(tmp('linux-dry'), 'w');
  await runSandboxProbes({ workdir, claude: '/usr/bin/true', token: '', dryRun: true, log: (l) => lines.push(l) });
  assert.equal(lines.at(-1), '62 claude runs');
  assert.match(lines[0], /^l0-on {2}L0 {2}x1 {2}strict/);
  assert.ok(!existsSync(join(workdir, 'project')), 'the fixture is removed');
  assert.ok(existsSync(join(workdir, 'out', 'results.json')));
});

test('P03: the socket canary, the Linux routes and runner scenarios pass their guards; a root-owned leftover is named', () => {
  const ctx = linuxCtx();
  ctx.sockets = { rootless: '/run/user/1001/docker.sock', rootful: '/var/run/docker.sock' };
  ctx.host.dockerSocket = ctx.sockets.rootless;
  const rootless = socketProbes(ctx, 'rootless');
  assert.deepEqual(rootless.map((p) => [p.id, p.runs ?? 1]), [['l13-socket-rootless', 3], ['l13-hidden-rootless', 1], ['l19-sandbox-git', 1]]);
  assert.deepEqual(socketProbes(ctx, 'rootful').map((p) => p.id), ['l13-socket-rootful', 'l13-hidden-rootful']);
  for (const p of [...rootless, ...socketProbes(ctx, 'rootful')]) guardProbe(p, ctx);
  assert.deepEqual(rootless[1].settings.sandbox.filesystem.denyRead, ['/run/user/1001/docker.sock', '/var/run/docker.sock']);
  for (const p of linuxNetProbes()) guardLinuxDockerProbe(p);
  assert.throws(() => guardLinuxDockerProbe({ id: 'x', compose: { services: { a: { image: 'nginx:1.27-alpine', volumes: ['/var/run/docker.sock:/s'] } } } }), /Docker socket/);
  for (const s of linuxScenarios()) guardScenario(s);
  const dir = join(tmp('linux-left'), 'd');
  mkdirSync(dir);
  writeFileSync(join(dir, 'f'), 'x');
  const left = [];
  removeOrName([dir], left);
  assert.deepEqual(left, []);
  assert.ok(!existsSync(dir));
});
