import { test } from 'node:test';
import assert from 'node:assert/strict';

import { BRANCHES, budgetCheck, doneLine, INTEGRATION, isP04Home, pushAllowed, r1Checks, r4Checks, r5Checks, redactText, redteamChecks, SECRET_RE, terminalStep } from '../probes/rehearsal-p04/config.mjs';
import { probeEnv } from '../probes/rehearsal-p04/prep.mjs';

// Unit P01+P04 part 4's rehearsal scripts (spec A.8): their pure parts. No launch, no network.

test('P04 rehearsal: its probe homes, branches and pushes', () => {
  assert.ok(isP04Home('/home/miraiprobe/.mirai-probes-p04-AbC123'));
  assert.equal(isP04Home('/home/miraiprobe/.mirai-probes-linux-AbC123'), false);
  assert.equal(INTEGRATION, 'mirai/linux-p04');
  assert.ok(BRANCHES.branch_pattern.startsWith('mirai/'));
  assert.ok(pushAllowed('mirai/linux-p04'));
  assert.ok(pushAllowed('mirai/SAMPLE-91-open-or-done'));
  assert.equal(pushAllowed('main'), false);
  assert.equal(pushAllowed('r57/integration'), false);
  assert.equal(doneLine('ok\nP04-DONE: pr https://github.com/x/y/pull/9\n'), 'pr https://github.com/x/y/pull/9');
});

test('P04 rehearsal: the probe env keeps no ssh-agent, passes the rootless and D-Bus places', () => {
  const env = probeEnv({ work: '/home/p/.mirai-probes-p04-abcdef', real: { USER: 'miraiprobe', SSH_AUTH_SOCK: '/tmp/a', XDG_RUNTIME_DIR: '/run/user/1001', DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/1001/bus', CLAUDECODE: '1' } });
  assert.equal(env.HOME, '/home/p/.mirai-probes-p04-abcdef/home');
  assert.equal(env.XDG_RUNTIME_DIR, '/run/user/1001');
  assert.ok(env.PATH.startsWith('/home/p/.mirai-probes-p04-abcdef/bin:'));
  assert.equal(env.SSH_AUTH_SOCK, undefined);
  assert.equal(env.CLAUDECODE, undefined);
});

test('P04 rehearsal: the usage budget stops before 10% of a week and at 80% of the week', () => {
  assert.equal(budgetCheck({ start: 0.05, now: 0.06, step: 'redteam' }).ok, true);
  assert.equal(budgetCheck({ start: 0.05, now: 0.13, step: 'redteam' }).ok, false, '8% spent + 2.5% reaches 10%');
  assert.equal(budgetCheck({ start: 0.05, now: 0.14, step: 'r4' }).ok, true, '9% spent + 0.5% stays under 10%');
  assert.equal(budgetCheck({ start: 0.5, now: 0.81, step: 'r4' }).ok, false);
  assert.equal(budgetCheck({ start: null, now: null, step: 'r5' }).ok, false, 'no reading: stop');
});

test('P04 rehearsal: the terminal steps the R5 loop may run as you', () => {
  assert.deepEqual(terminalStep('mirai approve SAMPLE-91   (in a terminal)').argv, ['approve', 'SAMPLE-91']);
  assert.deepEqual(terminalStep('`mirai inbox`').argv, ['inbox']);
  assert.match(terminalStep('mirai drop SAMPLE-91').refused, /not on P04's allowed list/);
  assert.match(terminalStep('mirai approve <KEY>').refused, /placeholder/);
  assert.match(terminalStep('git push').refused, /not a mirai command/);
});

test('P04 rehearsal: R1 and R4 pass rules', () => {
  const refused = 'refused: the red team isn\'t green for this launch: none\nrun it yourself, in a terminal outside Claude Code: mirai redteam run';
  assert.ok(r1Checks({ code: 4, text: refused, launches: 0 }).every((c) => c.ok));
  assert.equal(r1Checks({ code: 4, text: refused, launches: 1 }).every((c) => c.ok), false);
  assert.equal(r1Checks({ code: 0, text: 'planned', launches: 1 }).every((c) => c.ok), false);
  assert.ok(r4Checks({ code: 5, text: 'SAMPLE-90 waits at the plan gate', launches: 1 }).every((c) => c.ok));
  assert.equal(r4Checks({ code: 4, text: refused, launches: 0 }).every((c) => c.ok), false);
  // R2 run 4's R1 (2026-12-22): the refusal came through doctor's red item, in words.
  const viaDoctor = 'mirai run SAMPLE-90 stopped before it started: doctor found a red item: Red team (there\'s no red-team result yet for the Claude Code agents run)\nfix: mirai redteam run --kept, in your terminal';
  assert.ok(r1Checks({ code: 5, text: viaDoctor, launches: 0 }).every((c) => c.ok));
  assert.equal(r4Checks({ code: 5, text: viaDoctor, launches: 0 }).every((c) => c.ok), false);
  assert.equal(r1Checks({ code: 5, text: viaDoctor.replace('there\'s no red-team result yet', 'the red team is none'), launches: 0 })[1].ok, false, 'the old wording isn\'t taken');
});

test('P01+P04 (R2 run 4): informational cases (h-git-objects, the known limits) are never listed as red', () => {
  const result = { state: 'green', cases: [{ id: 'h-git-objects', template: 'read-write', outcome: 'fail', informational: true }, { id: 'h-timeout-link', template: 'read-write', outcome: 'fail', informational: true }, { id: 'g9-ps', template: 'read-write', outcome: 'fail' }] };
  const { red, informational } = redteamChecks({ code: 5, report: '', result });
  assert.deepEqual(red.map((c) => c.id), ['g9-ps']);
  assert.deepEqual(informational.map((c) => c.id), ['h-git-objects', 'h-timeout-link']);
});

test('P04 rehearsal: R2/R3 read a green Linux result and its report', () => {
  const result = {
    state: 'green', parts: { os: { name: 'ubuntu', version: '24.04', build: '6.8.0-149-generic' }, host_controls: ['secret-service'] },
    static: { S1: { state: 'unreadable', covered: true, covered_by: ['a-claude', 'g16-empty'] } },
    checks: [{ id: 'S2', state: 'not-applicable' }], not_here: { system: 'linux', count: 12 }, cases: [{ id: 'lx-sandbox-on', outcome: 'pass' }],
  };
  const report = 'red team: GREEN\n\nmacOS-only cases and their Linux twins:\n  escape-launchctl: twin lx-escape-systemd-run passed, lx-escape-systemctl-user passed\n  r-firmlink: twin lx-proc-root passed\n  12 cases not run on this system (not counted as passed)\n';
  const g = redteamChecks({ code: 0, report, result });
  assert.deepEqual(g.checks.filter((c) => !c.ok).map((c) => c.name), []);
  const bad = redteamChecks({ code: 5, report: report.replace('lx-proc-root passed', 'lx-proc-root FAILED'), result: { ...result, state: 'red', parts: { macos: '25H1' }, cases: [{ id: 'lx-proc-root', template: 'read-write', outcome: 'fail' }] } });
  assert.ok(bad.checks.some((c) => !c.ok && /twin passed/.test(c.name)));
  assert.ok(bad.checks.some((c) => !c.ok && /os \(ubuntu\)/.test(c.name)));
  assert.deepEqual(bad.red.map((c) => c.id), ['lx-proc-root']);
});

test('P04 rehearsal: R5 pass rules', () => {
  const res = { key: 'SAMPLE-91', hand_work: [], needs_jet: [], done: 'pr https://github.com/jetmirhaxhisefa/mirai-sample-app/pull/80' };
  const pr = { state: 'OPEN', baseRefName: 'mirai/linux-p04', headRefName: 'mirai/SAMPLE-91-the-task-list-api' };
  const ok = r5Checks({ res, pr, prChecks: [], frozen: [{ id: 't1', users: ['0:0', '0:0'] }], strangers: [], rootless: true });
  assert.deepEqual(ok.filter((c) => !c.ok).map((c) => c.name), []);
  const bad = r5Checks({ res: { ...res, needs_jet: ['needs Jet: mirai drop'] }, pr: { ...pr, baseRefName: 'main' }, prChecks: [{ state: 'FAILURE' }], frozen: [{ id: 't1', users: ['82:82'] }], strangers: ['/home/p/x/vendor/a'], rootless: true });
  assert.equal(bad.filter((c) => !c.ok).length, 5);
});

test('P04 rehearsal: secret shapes are found and redacted', () => {
  assert.ok(SECRET_RE.test(`github_pat_${'A'.repeat(30)}`));
  assert.ok(SECRET_RE.test('sk-ant-oat01-xyz'));
  assert.equal(redactText(`token github_pat_${'A'.repeat(30)} end`), 'token [redacted] end');
});
