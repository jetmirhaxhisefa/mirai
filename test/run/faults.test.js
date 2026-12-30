import { test } from 'node:test';
import assert from 'node:assert/strict';

import { envFault, FAULT_CODES, faultFix, noConnection } from '../../src/run/faults.js';

// Unit 52-4: one definition of an environment fault. One case per row of the spec's table, one per
// "never" row.

test('52-4: each row of the table gives its code and its fix', () => {
  const rows = [
    // docker-down: a test run, a recheck, doctor's docker-disk "didn't answer".
    [{ outcome: 'env-fault', code: 'docker-down', message: 'Docker Desktop isn\'t running' }, 'docker-down'],
    [{ outcome: 'env-fault', code: 'no-docker', message: 'no docker' }, 'docker-down'],
    [{ id: 'docker-disk', state: 'red', detail: 'Docker didn\'t answer, so its free disk wasn\'t checked' }, 'docker-down'],
    // stack-down: a test run's stack-down or cleanup-failed; QA's or E2E's app-down and blocked.
    [{ outcome: 'env-fault', code: 'stack-down', message: 'app didn\'t start: exited 1' }, 'stack-down'],
    [{ outcome: 'env-fault', code: 'cleanup-failed', message: 'the test project can\'t be cleared' }, 'stack-down'],
    [{ source: 'qa', outcome: 'app-down', why: 'the app didn\'t answer' }, 'stack-down'],
    [{ source: 'e2e', outcome: 'blocked', why: 'the app stopped answering' }, 'stack-down'],
    // no-image.
    [{ outcome: 'refused', code: 'no-image', message: 'service playwright: the image x isn\'t on this machine', service: 'playwright' }, 'no-image'],
    // disk-full: doctor's red, ENOSPC in a test run, a store write.
    [{ id: 'docker-disk', state: 'red', detail: '2 GB free: under half of 10 GB', reclaimable: 7e9 }, 'disk-full'],
    [{ outcome: 'env-fault', code: 'stack-down', message: 'write /var/lib: no space left on device' }, 'disk-full'],
    [Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' }), 'disk-full'],
    // api, login, launch, machine: a launch's env-fault.
    [{ outcome: 'env-fault', fault_code: 'api', why: 'API Error: 529 Overloaded' }, 'api'],
    // F372: no connection, by its code, and by its words for a result that carries no code.
    [{ outcome: 'env-fault', fault_code: 'offline', why: 'x' }, 'offline'],
    [{ outcome: 'env-fault', why: 'no internet: Claude\'s API can\'t be reached: API Error: No internet route' }, 'offline'],
    [{ outcome: 'env-fault', why: 'the login token was refused: renew it (claude setup-token, then mirai token set)' }, 'login'],
    [{ id: 'claude-auth', state: 'red', detail: 'not logged in' }, 'login'],
    [{ outcome: 'env-fault', why: 'Claude Code said nothing to check in time' }, 'launch'],
    [{ outcome: 'env-fault', why: 'a part of the launch wasn\'t ready: the proxy' }, 'launch'],
    [{ outcome: 'env-fault', why: 'its processes couldn\'t be checked (ps failed)' }, 'machine'],
    [{ outcome: 'env-fault', why: 'what it changed couldn\'t be checked: git failed' }, 'machine'],
    // sleep: the wake recheck's own fault.
    [{ fault: { code: 'sleep', why: 'the Mac slept 47 min during build' } }, 'sleep'],
  ];
  for (const [x, code] of rows) {
    const f = envFault(x);
    assert.equal(f?.code, code, JSON.stringify(x));
    assert.equal(f.fix, faultFix(code, f), code);
    assert.ok(f.why.length > 0);
  }
  // A step whose last launch faulted, a step with its own fault (a build's test run).
  assert.equal(envFault({ outcome: 'env-fault', launch: { outcome: 'env-fault', fault_code: 'login', why: 'x' } }).code, 'login');
  assert.deepEqual(envFault({ outcome: 'env-fault', fault: { code: 'stack-down', level: 'unit', why: 'db exited' } }).level, 'unit');
  // The fix lines, as printed.
  assert.equal(faultFix('docker-down'), 'start Docker Desktop and wait until it says "Engine running"; then mirai resume');
  assert.equal(faultFix('no-image', { service: 'playwright' }), 'docker compose build playwright (test runs never build); then mirai resume');
  assert.equal(faultFix('disk-full', { reclaimable: 7e9 }), 'docker system prune (about 7 GB can go), or raise Docker Desktop\'s disk limit; then mirai resume');
  assert.equal(faultFix('stack-down', { service: 'db', lines: 'mysqld: ready' }), 'db: mysqld: ready; docker compose logs db; fix it, commit, mirai resume');
  assert.equal(faultFix('api'), 'Claude\'s API is overloaded or down (status.claude.com); mirai resume later');
  assert.equal(faultFix('login'), 'claude setup-token, then mirai token set; then mirai resume');
  assert.equal(faultFix('launch'), 'mirai doctor; update or reinstall Claude Code if it names it');
  assert.equal(faultFix('machine'), 'mirai doctor');
  assert.equal(faultFix('sleep'), 'start Docker Desktop; then mirai resume');
  assert.equal(FAULT_CODES.length, 10);
});

test('F372: git\'s, gh\'s and glab\'s words for no connection; an answer of the host is none', () => {
  for (const t of [
    'fatal: unable to access \'https://github.com/a/b.git/\': Could not resolve host: github.com',
    'fatal: unable to access \'https://github.com/a/b.git/\': Failed to connect to github.com port 443 after 75003 ms: Couldn\'t connect to server',
    'error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com',
    'Get "https://gitlab.com/api/v4/user": dial tcp: lookup gitlab.com: no such host',
  ]) assert.equal(noConnection(t), true, t);
  for (const t of ['gh: Not Found (HTTP 404)', 'gh: Bad Gateway (HTTP 502)', '! [rejected] main -> main (fetch first)', 'fatal: Authentication failed for \'https://github.com/a/b.git/\'', '', null]) assert.equal(noConnection(t), false, String(t));
});

test('52-4: never an environment fault', () => {
  const never = [
    { outcome: 'fail', failing: [{ id: 'a' }] }, // a failing test
    { outcome: 'checks-failed', why: 'unit: 2 new' },
    { outcome: 'bad-plan' },
    { outcome: 'agent-failed', why: 'error_max_turns' },
    { outcome: 'refused', why: 'the login token appeared in the run\'s output' }, // a safety refusal
    { outcome: 'refused', code: 'compose-refused', message: 'service app: privileged' }, // a test run refused by a check
    { outcome: 'parked', park_reason: 'cap' },
    { outcome: 'parked', park_reason: 'no-progress' },
    { outcome: 'fail', verdict: 'fail' }, // a QA verdict
    { outcome: 'changes' }, // a review verdict
    { outcome: 'usage-limit', why: 'your five-hour limit' },
    { outcome: 'killed', why: 'stopped by you' },
    { outcome: 'blocked', why: 'Kai stopped' }, // Kai's own blocked handover, not QA's
    { id: 'docker-disk', state: 'yellow', detail: 'under 10 GB' },
    { id: 'strict', state: 'red', detail: 'the bundle' },
    new Error('something else'),
    null,
  ];
  for (const x of never) assert.equal(envFault(x), null, JSON.stringify(x));
});
