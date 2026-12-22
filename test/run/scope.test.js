import { test } from 'node:test';
import assert from 'node:assert/strict';

import { EXITS } from '../../src/run/exits.js';
import { END_CODES, FAMILIES, routeOf, RUN_CODES, SCOPES, stopRecord, TICKET_CODES } from '../../src/run/scope.js';
import { runPathCodes } from './run-codes.js';

// Unit 58i (58i-1, 58i-2): one closed scope table, and one stop record for every stop.

const concrete = (code) => (typeof code === 'string' && code.endsWith('-*') ? `${code.slice(0, -1)}x` : code);

test('58i-1: every row of the recovery map has a scope and words', () => {
  for (const row of EXITS) {
    const stop = { kind: row.match.kind, ...(row.match.code ? { code: concrete(row.match.code) } : {}), ...(row.match.kind === 'parked' ? { park_reason: row.match.code } : {}), ...(['breaker', 'fault'].includes(row.match.kind) ? { fault_code: 'docker-down' } : {}) };
    const r = routeOf(stop);
    // An unexpected throw is the unknown rule's own case (park, then one probe).
    assert.ok(SCOPES.includes(r.scope) && (r.scope !== 'unknown' || row.match.kind === 'error'), `${JSON.stringify(row.match)} has a scope (${r.scope})`);
    assert.ok(r.words.length > 5, `${JSON.stringify(row.match)} has words`);
    assert.equal(row.scope, r.scope, `${JSON.stringify(row.match)}: the map's scope column`);
  }
});

test('58i-1: every refusal code the run path throws has a scope and words', () => {
  const missing = [];
  for (const code of runPathCodes().keys()) {
    const r = routeOf({ kind: 'refused', code });
    if (r.scope === 'unknown' || !r.words) missing.push(code);
  }
  assert.deepEqual(missing, []);
});

test('58i-1: a stop record says ticket, step, code, scope, reason, rule, what was tried, next and how it resumes; a stop with no reason fails', () => {
  const rec = stopRecord({ stop: { kind: 'breaker', fault_code: 'docker-down', why: '2 environment faults in a row: Docker doesn\'t answer', next: 'mirai resume' }, ticket: 'BKT-64', step: 'plan', tried: ['a 60 s wait'] });
  assert.deepEqual(rec, { ticket: 'BKT-64', step: 'plan', code: 'docker-down', scope: 'run', known: true, route: 'pause', reason: '2 environment faults in a row: Docker doesn\'t answer', rule: 'run: docker-down', tried: ['a 60 s wait'], next: 'mirai resume', resumes: 'auto: Docker answers again' });
  const park = stopRecord({ stop: { kind: 'refused', code: 'inputs-too-large' }, ticket: 'BKT-72' });
  assert.deepEqual([park.scope, park.route, park.reason, park.next, park.resumes], ['ticket', 'park', 'its required inputs are larger than a launch takes', 'mirai show BKT-72', null]);
  const stale = stopRecord({ stop: { kind: 'redteam-stale', why: 'the red team is stale' } });
  assert.equal(stale.resumes, 'manual: mirai redteam run --kept, then mirai resume');
  assert.throws(() => stopRecord({ stop: { kind: 'refused', code: 'mystery-stop' }, ticket: 'BKT-1' }), /has no reason/);
  assert.equal(stopRecord({ stop: { kind: 'refused', code: 'mystery-stop', why: 'something new' } }).rule, 'unknown');
});

test('58i-2: each code in the table routes as listed; a new code not in the table is unknown', () => {
  for (const [code, entry] of Object.entries(RUN_CODES)) assert.deepEqual([routeOf({ kind: 'refused', code }).scope, routeOf({ kind: 'refused', code }).route], ['run', 'pause'], code);
  for (const [code, entry] of Object.entries(TICKET_CODES)) {
    if (code === 'stack-down-step') continue;
    assert.deepEqual([routeOf({ kind: 'refused', code }).scope, routeOf({ kind: 'refused', code }).route], ['ticket', entry.route], code);
  }
  for (const code of Object.keys(END_CODES)) assert.equal(routeOf({ kind: 'refused', code }).scope, 'end', code);
  for (const f of FAMILIES) assert.ok(f.entry.words.length > 10, `${f.name} says why`);
  // Machine problems pause, auto or manual; a step's stack-down is the ticket's own.
  assert.deepEqual(['docker-down', 'sleep', 'no-image', 'disk-full', 'api', 'host-transient', 'login', 'gh-auth', 'power'].map((c) => routeOf({ kind: 'refused', code: c }).resumes), Array(9).fill('auto'));
  assert.deepEqual(['redteam-stale', 'baseline-grew', 'needs-machine-key'].map((c) => routeOf({ kind: 'refused', code: c }).resumes), ['manual', 'manual', 'manual']);
  assert.equal(routeOf({ kind: 'breaker', fault_code: 'stack-down', where: 'preflight' }).scope, 'run');
  assert.deepEqual([routeOf({ kind: 'breaker', fault_code: 'stack-down', where: 'step' }).scope, routeOf({ kind: 'breaker', fault_code: 'stack-down', where: 'step' }).park], ['ticket', 'environment']);
  assert.equal(routeOf({ kind: 'limit', code: 'usage-week-max' }).cause, 'usage');
  // Gates, parks and needs-you are the ticket's; max-hours and Ctrl-C end the run.
  assert.equal(routeOf({ kind: 'gate-plan', code: 'plan-waits' }).route, 'gate');
  assert.equal(routeOf({ kind: 'parked', park_reason: 'bad-plan' }).route, 'parked');
  assert.equal(routeOf({ kind: 'needs-you', code: 'build-blocked' }).route, 'wait');
  assert.equal(routeOf({ kind: 'max-hours' }).scope, 'end');
  assert.equal(routeOf({ kind: 'interrupted' }).scope, 'end');
  // Anything else: unknown, its code kept.
  assert.deepEqual([routeOf({ kind: 'refused', code: 'mystery-stop' }).scope, routeOf({ kind: 'refused', code: 'mystery-stop' }).code], ['unknown', 'mystery-stop']);
  assert.equal(routeOf({ kind: 'error', code: 'unexpected-error' }).scope, 'unknown');
  assert.equal(routeOf({ kind: 'something-new' }).scope, 'unknown');
});
