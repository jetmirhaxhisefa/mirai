import { test } from 'node:test';
import assert from 'node:assert/strict';

import { socketPings } from '../../src/doctor/checks.js';
import { missingImagesLine } from '../../src/doctor/images.js';

// Unit 52 (52-36, F12): a MySQL health check over the socket answers during the first-start setup.
test('52-36: mysqladmin ping over the socket is flagged; the TCP forms are not', () => {
  assert.equal(socketPings('    healthcheck:\n      test: ["CMD", "mysqladmin", "ping", "-u", "root", "-p$$MYSQL_ROOT_PASSWORD"]\n').length, 1);
  assert.equal(socketPings('      test: mysqladmin ping --silent\n').length, 1);
  assert.equal(socketPings('      test: mariadb-admin ping\n').length, 1);
  assert.deepEqual(socketPings('      test: ["CMD", "mysqladmin", "ping", "-h", "127.0.0.1", "-u", "app", "-papp"]\n'), []);
  assert.deepEqual(socketPings('      test: mysqladmin ping -h127.0.0.1 -u app\n'), []);
  assert.deepEqual(socketPings('      test: mysqladmin ping --protocol=tcp -u app\n'), []);
  assert.deepEqual(socketPings('      test: mysqladmin ping --host=127.0.0.1\n'), []);
  assert.deepEqual(socketPings('      test: pg_isready\n'), []);
});

test('52-18: the missing-images line names the service, the image, the levels and the build command', () => {
  assert.equal(missingImagesLine([]), null);
  assert.equal(missingImagesLine([{ service: 'playwright', image: 'pw:1', levels: ['e2e', 'qa-explore'] }]), 'playwright\'s image pw:1 isn\'t on this Mac (it stops e2e, qa-explore): docker compose build playwright');
});

// Unit 54 (54-21, 54-24 to 54-26, 54-33, 54-38, 54-49, 54-51, 54-58, 54-59): the merge gate per
// host from stand-in host answers; the team keys list.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateKeyPairSync } from 'node:crypto';
import { FINAL, launcherRef, mergeGate, workflowRulesProblem } from '../../src/doctor/merge-gate.js';
import { keyList } from '../../src/doctor/checks.js';
import { keyIdOf } from '../../src/sign/keys.js';
import { tempDir } from '../tests/run-fixture.js';

const Q21 = 'Upgrade to GitHub Pro or make this repository public to enable this feature.';
const launcherFor = (ref) => `name: mirai-verify\njobs:\n  mirai-verify:\n    steps:\n      - uses: actions/checkout@${'a'.repeat(40)}\n        with:\n          ref: ${ref}\n          persist-credentials: false\n`;
const gh = (o = {}) => ({ host: 'github', visibility: 'private', defaultBranch: 'main', launcher: launcherFor('main'), rules: { status: 200, body: [] }, protection: { status: 404, body: null, text: 'Branch not protected' }, mergeQueue: false, runMinutes: [], ...o });
const gate = (o) => mergeGate({ mode: 'full', hostName: 'github', integration: 'main', config: { ci: { host_checks: true } }, local: { launcher: launcherFor('main') }, now: Date.parse('2026-12-11T12:00:00Z'), ...o });

test('54-24: every state ends with the final-gate words; not set up needs no host', () => {
  const none = mergeGate({ mode: 'night', hostName: 'github', integration: 'main', config: {}, facts: null, local: {} });
  assert.equal(none.gate, 'not set up');
  assert.equal(none.color, 'yellow');
  for (const g of [none, gate({ facts: gh() }), gate({ facts: new Error('gh: HTTP 502') })]) assert.ok(g.detail.endsWith(FINAL), g.detail);
});

test('54-25: GitHub Free 403 → advisory with the words; allowed but not set → the ruleset line; set → enforced with the C13 note', () => {
  const free = gate({ facts: gh({ protection: { status: 403, body: { message: Q21 }, text: Q21 } }) });
  assert.deepEqual([free.gate, free.color], ['advisory', 'ok']);
  assert.match(free.detail, /^advisory: GitHub Free can't require checks on a private repo; MIRAI doesn't need it/);
  const allowed = gate({ facts: gh() });
  assert.equal(allowed.gate, 'advisory');
  assert.match(allowed.detail, /to require it, add a branch ruleset on main with the required status check mirai-verify/);
  const ruleset = gate({ facts: gh({ rules: { status: 200, body: [{ type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'mirai-verify' }] } }] } }) });
  assert.equal(ruleset.gate, 'enforced');
  assert.match(ruleset.detail, /a same-repo PR could still fake a check by adding a workflow; mirai review-mr re-checks before it merges/);
  const classic = gate({ facts: gh({ protection: { status: 200, body: { required_status_checks: { contexts: ['mirai-verify'] } }, text: '' } }) });
  assert.equal(classic.gate, 'enforced');
  const pub = gate({ facts: gh({ visibility: 'public' }) });
  assert.equal(pub.color, 'yellow');
  assert.match(pub.detail, /Actions event policy/);
});

test('54-24/54-49: waiting for the default branch (launcher on mirai/pilot, none on main); a launcher whose ref isn\'t the integration branch', () => {
  const waiting = mergeGate({ mode: 'full', hostName: 'github', integration: 'mirai/pilot', config: { ci: { host_checks: true } }, local: { launcher: launcherFor('mirai/pilot') }, facts: gh({ launcher: null }) });
  assert.equal(waiting.gate, 'waiting for the default branch');
  assert.equal(waiting.advisory, true);
  assert.match(waiting.detail, /the launcher is on mirai\/pilot, not on main yet/);
  const wrongRef = gate({ facts: gh({ launcher: launcherFor('mirai/pilot') }) });
  assert.equal(wrongRef.color, 'yellow');
  assert.match(wrongRef.detail, /the launcher on main checks out mirai\/pilot, not the integration branch main: run mirai ci setup/);
  assert.equal(gate({ facts: gh() }).detail.includes('checks out'), false, 'equal → no line');
  assert.equal(launcherRef(launcherFor('epic/x')), 'epic/x');
});

test('54-26: the night: only unknown is red; preflight reads no host and is never red', () => {
  assert.equal(gate({ mode: 'night', facts: new Error('down') }).color, 'red');
  assert.equal(gate({ mode: 'full', facts: new Error('down') }).color, 'yellow');
  for (const facts of [gh(), gh({ launcher: null })]) assert.notEqual(gate({ mode: 'night', facts }).color, 'red');
  const pre = gate({ mode: 'preflight', facts: null });
  assert.deepEqual([pre.gate, pre.color], ['unknown', 'yellow']);
});

test('54-59 (c), 54-38: a merge queue → the merge_group line; the last runs\' minutes, as information', () => {
  assert.match(gate({ facts: gh({ mergeQueue: true }) }).detail, /mirai-verify doesn't run for merge_group \(pull_request_target has no such event\): don't make it required in the queue/);
  const cost = gate({ facts: gh({ runMinutes: [1, 1.4, 0.8] }) });
  assert.equal(cost.color, 'ok', 'the cost is information, not a fault');
  assert.match(cost.detail, /about 1 runner minute per MR push, from your last 3 runs \(private repos on free plans have a monthly minutes limit\)/);
});

test('54-51: three host errors in seven days → yellow naming the reason; older ones don\'t count', () => {
  const now = Date.parse('2026-12-11T12:00:00Z');
  const ev = (days, reason = 'cancelled') => ({ type: 'ci_checked', host: 'host-error', reason, ts: new Date(now - days * 86_400_000).toISOString() });
  const g = gate({ facts: gh(), events: [ev(1), ev(2), ev(3, 'startup_failure')], now });
  assert.equal(g.color, 'yellow');
  assert.match(g.detail, /mirai-verify couldn't run on the host 3 times in 7 days \(last: startup_failure\)/);
  assert.equal(gate({ facts: gh(), events: [ev(1), ev(2), ev(9)], now }).color, 'ok');
});

const gl = (o = {}) => ({ host: 'gitlab', visibility: 'private', defaultBranch: 'main', settings: { only_allow_merge_if_pipeline_succeeds: false, allow_merge_on_skipped_pipeline: false, ci_config_path: null, merge_method: 'merge', squash_option: 'default_off' }, variables: [], jobTokenPush: false, ciFile: 'workflow:\n  rules:\n    - if: $CI_PIPELINE_SOURCE == "merge_request_event"\ninclude:\n  - local: .mirai/ci/gitlab-verify.yml\n', verifyFile: 'mirai-verify:\n', ...o });
const glGate = (facts) => mergeGate({ mode: 'full', hostName: 'gitlab', integration: 'main', config: { ci: { host_checks: true } }, local: { gitlabJob: 'mirai-verify:\n' }, facts });

test('54-26: GitLab combinations → advisory naming the one setting, or enforced (Q-2 C)', () => {
  const inRepo = glGate(gl());
  assert.equal(inRepo.gate, 'advisory');
  assert.match(inRepo.hint, /gitlab-verify\.yml@<group>\/mirai-ci/);
  const ext = (s) => glGate(gl({ settings: { ...gl().settings, ci_config_path: 'gitlab-verify.yml@acme/mirai-ci', ...s } }));
  assert.match(ext({}).hint, /Pipelines must succeed/);
  assert.match(ext({ only_allow_merge_if_pipeline_succeeds: true, allow_merge_on_skipped_pipeline: true }).hint, /Skipped pipelines are considered successful/);
  assert.equal(ext({ only_allow_merge_if_pipeline_succeeds: true }).gate, 'enforced');
  assert.equal(glGate(gl({ ciFile: 'build:\n  script: make\n', verifyFile: null })).gate, 'not set up');
});

test('54-21/54-58: GitLab warnings: an unprotected variable (its name, never a value), the job token push, workflow rules without MR events', () => {
  const v = glGate(gl({ variables: [{ key: 'DEPLOY_TOKEN', protected: false }, { key: 'OK', protected: true }] }));
  assert.equal(v.color, 'yellow');
  assert.match(v.detail, /an MR pipeline can read DEPLOY_TOKEN: mark it protected/);
  assert.ok(!v.detail.includes('OK:'));
  assert.match(glGate(gl({ jobTokenPush: true })).detail, /Allow Git push requests to the repository/);
  assert.match(glGate(gl({ ciFile: 'workflow:\n  rules:\n    - if: $CI_COMMIT_BRANCH\ninclude:\n  - local: .mirai/ci/gitlab-verify.yml\n' })).detail, /the job never runs/);
  assert.deepEqual(workflowRulesProblem('include:\n  - local: x\n'), { never: false, duplicates: true });
  assert.match(glGate(gl({ ciFile: 'include:\n  - local: .mirai/ci/gitlab-verify.yml\n' })).detail, /branch and merge request pipelines both run/);
});

test('54-33: doctor lists keys by label, kind, revoked, fingerprint and who added them; a pre-54 key without a claim → "no label"', () => {
  const root = tempDir('keys-repo');
  const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: { PATH: '/usr/bin:/bin', HOME: root, GIT_CONFIG_NOSYSTEM: '1' } }).toString().trim();
  git('init', '-q', '-b', 'main');
  mkdirSync(join(root, '.mirai', 'keys'), { recursive: true });
  const key = () => {
    const { publicKey } = generateKeyPairSync('ed25519');
    return { id: keyIdOf(publicKey), pem: publicKey.export({ type: 'spki', format: 'pem' }) };
  };
  const old = key();
  writeFileSync(join(root, '.mirai', 'keys', `${old.id}.pub`), old.pem);
  git('add', '-A');
  git('-c', 'user.name=Jet', '-c', 'user.email=jet@example.invalid', 'commit', '-qm', 'Jet\'s key, before 54');
  const anna = key();
  const m = key();
  writeFileSync(join(root, '.mirai', 'keys', `${anna.id}.pub`), anna.pem);
  writeFileSync(join(root, '.mirai', 'keys', `${anna.id}.claim.json`), JSON.stringify({ key_id: anna.id, label: 'anna' }));
  writeFileSync(join(root, '.mirai', 'keys', `${m.id}.machine.pub`), m.pem);
  git('add', '-A');
  git('-c', 'user.name=Anna', '-c', 'user.email=anna@example.invalid', 'commit', '-qm', 'anna\'s keys');
  writeFileSync(join(root, '.mirai', 'keys', `${old.id}.revoked`), JSON.stringify({ revoked_at: '2026-12-01T00:00:00.000Z', reason: 'retired' }));
  git('add', '-A');
  git('-c', 'user.name=Jet', '-c', 'user.email=jet@example.invalid', 'commit', '-qm', 'revoke');
  const list = keyList({ root, env: { PATH: '/usr/bin:/bin', HOME: root }, ref: 'refs/heads/main' });
  const by = Object.fromEntries(list.map((k) => [k.id, k]));
  assert.deepEqual([by[old.id].label, by[old.id].kind, by[old.id].revoked, by[old.id].added.author], ['no label', 'human', true, 'Jet']);
  assert.deepEqual([by[anna.id].label, by[anna.id].revoked, by[anna.id].added.author], ['anna', false, 'Anna']);
  assert.deepEqual([by[m.id].kind, by[m.id].added.author], ['machine', 'Anna']);
  assert.match(by[anna.id].fingerprint, /^SHA256:/);
});
