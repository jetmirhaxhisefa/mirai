import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { hostFor, TOOLS_FILE } from '../../src/ship/host.js';
import { fakeGh, stackedBare } from '../helpers/fake-hosts.js';
import { tempDir } from '../tests/run-fixture.js';

// Unit 53 (53-39): the GitHub host's verbs for epics and stacks, over the stand-in gh (a local
// bare repo, pull requests in a JSON file). No network, no Docker, nothing macOS-only.

function github() {
  const repo = stackedBare();
  const gh = fakeGh(repo.bare);
  const store = { dir: tempDir('store') };
  writeFileSync(join(store.dir, TOOLS_FILE), JSON.stringify({ schema_version: 1, github: gh.path }));
  const host = hostFor({ config: { git: {} }, remoteUrl: 'https://github.com/acme/app.git', store, env: { HOME: tempDir('home') } });
  const calls = () => gh.read().calls.map((c) => c.args);
  return { ...repo, gh, host, calls };
}

const writes = (calls) => calls.filter((a) => (a[0] === 'api' && a.includes('--method') && a[a.indexOf('--method') + 1] !== 'GET') || (a[0] === 'pr' && a[1] !== 'list'));

test('53-39: openMr without draft is the call it always was; with draft it adds --draft', () => {
  const f = github();
  assert.deepEqual(f.host.openMr({ base: 'main', head: 'feature/A', title: 'PMT-1: A', body: 'body A' }), { number: 1, url: 'https://github.com/acme/app/pull/1' });
  const first = f.calls().at(-1);
  assert.deepEqual(first.slice(0, -1), ['pr', 'create', '--repo', 'acme/app', '--base', 'main', '--head', 'feature/A', '--title', 'PMT-1: A', '--body-file']);
  assert.equal(f.gh.read().prs[0].isDraft, false);

  assert.deepEqual(f.host.openMr({ base: 'feature/A', head: 'feature/B', title: 'PMT-2: B', body: 'body B', draft: true }), { number: 2, url: 'https://github.com/acme/app/pull/2' });
  const second = f.calls().at(-1);
  assert.equal(second.at(-1), '--draft');
  assert.ok(!second.includes('body B'), 'the body never goes as an argument');
  assert.equal(f.gh.read().prs[1].isDraft, true);
  assert.equal(f.gh.read().prs[1].body, 'body B');
});

test('53-39: mrState carries base and draft; setDraft calls gh pr ready, with --undo for a draft', () => {
  const f = github();
  f.host.openMr({ base: 'main', head: 'feature/A', title: 'PMT-1: A', body: 'b', draft: true });
  let st = f.host.mrState(1);
  assert.deepEqual({ base: st.base, draft: st.draft, head: st.head, mergeable: st.mergeable, why: st.why }, { base: 'main', draft: true, head: f.sha['feature/A'], mergeable: false, why: 'it\'s a draft' });

  f.host.setDraft(1, false);
  assert.deepEqual(f.calls().at(-1), ['pr', 'ready', '1', '--repo', 'acme/app']);
  st = f.host.mrState(1);
  assert.deepEqual({ draft: st.draft, mergeable: st.mergeable }, { draft: false, mergeable: true });

  f.host.setDraft(1, true);
  assert.deepEqual(f.calls().at(-1), ['pr', 'ready', '1', '--repo', 'acme/app', '--undo']);
  assert.equal(f.host.mrState(1).draft, true);
  assert.equal(f.host.findMr('feature/A').base, 'main');
});

test('53-39: retarget reads the base first: equal → no PATCH; else one PATCH with the base in a file', () => {
  const f = github();
  f.host.openMr({ base: 'feature/A', head: 'feature/B', title: 'PMT-2: B', body: 'b' });
  const before = f.calls().length;
  assert.deepEqual(f.host.retarget(1, 'feature/A'), { changed: false, from: 'feature/A' });
  assert.deepEqual(writes(f.calls().slice(before)), [], 'no write call when the base is already it');

  assert.deepEqual(f.host.retarget(1, 'main'), { changed: true, from: 'feature/A' });
  const patch = f.calls().filter((a) => a.includes('PATCH'));
  assert.equal(patch.length, 1);
  assert.deepEqual(patch[0].slice(0, 4), ['api', '--method', 'PATCH', 'repos/acme/app/pulls/1']);
  assert.equal(patch[0][4], '--input');
  assert.equal(f.host.mrState(1).base, 'main');
  assert.deepEqual(f.gh.read().retargeted, [{ number: 1, from: 'feature/A', to: 'main', by: 'patch' }]);
  assert.throws(() => f.host.retarget(9, 'main'), (e) => e.code === 'no-mr');
});

test('53-38/53-39: mergeMr with a base mismatch is refused before any merge call; with the right base it merges', () => {
  const f = github();
  f.host.openMr({ base: 'feature/A', head: 'feature/B', title: 'PMT-2: B', body: 'b' });
  assert.throws(() => f.host.mergeMr(1, { head: f.sha['feature/B'], base: 'main' }), (e) => e.code === 'mr-base-mismatch' && e.message === '#1 targets feature/A, not main: MIRAI merges it only into main' && /retarget/.test(e.hint));
  assert.equal(f.calls().filter((a) => a.some((x) => /\/merge$/.test(x))).length, 0, 'no merge API call');
  assert.equal(f.git('rev-parse', 'refs/heads/main'), f.sha.main);

  f.host.retarget(1, 'main');
  const { mergeSha } = f.host.mergeMr(1, { head: f.sha['feature/B'], base: 'main' });
  assert.equal(f.git('rev-parse', 'refs/heads/main'), mergeSha);
  assert.equal(f.git('rev-list', '--parents', '-n', '1', mergeSha).split(' ').length, 3, 'a merge commit, as before 53');
  // Without a base, the merge is the call it always was: no read of the base first.
  const g = github();
  g.host.openMr({ base: 'feature/A', head: 'feature/B', title: 'PMT-2: B', body: 'b' });
  const before = g.calls().length;
  g.host.mergeMr(1, { head: g.sha['feature/B'] });
  assert.deepEqual(g.calls().slice(before).map((a) => a.slice(0, 4)), [['api', '--method', 'PUT', 'repos/acme/app/pulls/1/merge']]);
});

test('53-39: comment goes through gh pr comment with a body file; stored per PR', () => {
  const f = github();
  f.host.openMr({ base: 'main', head: 'feature/A', title: 'PMT-1: A', body: 'b' });
  f.host.comment(1, 'restarted from a clean branch; the next MR replaces this one');
  const c = f.calls().at(-1);
  assert.deepEqual(c.slice(0, -1), ['pr', 'comment', '1', '--repo', 'acme/app', '--body-file']);
  assert.deepEqual(f.gh.read().prs[0].comments, ['restarted from a clean branch; the next MR replaces this one']);
  assert.throws(() => f.host.comment(9, 'x'), (e) => e.code === 'host-failed');
});

test('53-39 stand-in: a squash merge is one commit on the base with the head\'s tree; deleting the merged branch retargets the child', () => {
  const f = github();
  f.host.openMr({ base: 'main', head: 'feature/A', title: 'PMT-1: A', body: 'a' });
  f.host.openMr({ base: 'feature/A', head: 'feature/B', title: 'PMT-2: B', body: 'b' });
  // The adapter merges with a merge commit; the stand-in's squash is driven as GitHub's API is.
  const input = join(tempDir('in'), 'body.json');
  writeFileSync(input, JSON.stringify({ merge_method: 'squash', sha: f.sha['feature/A'] }));
  const out = JSON.parse(execFileSync(f.gh.path, ['api', '--method', 'PUT', 'repos/acme/app/pulls/1/merge', '--input', input], { encoding: 'utf8' }));
  assert.equal(out.merged, true);
  const parents = f.git('rev-list', '--parents', '-n', '1', out.sha).split(' ');
  assert.deepEqual(parents.slice(1), [f.sha.main], 'a single parent: the base');
  assert.equal(f.git('rev-parse', `${out.sha}^{tree}`), f.git('rev-parse', `${f.sha['feature/A']}^{tree}`));
  assert.equal(f.git('rev-parse', 'refs/heads/main'), out.sha);
  assert.equal(f.git('log', '-1', '--format=%s', out.sha), 'PMT-1: A (#1)');

  f.host.deleteBranch('feature/A');
  assert.deepEqual(f.gh.read().deleted, ['feature/A']);
  assert.equal(f.host.branchTip('feature/A'), null);
  assert.deepEqual(f.gh.read().retargeted, [{ number: 2, from: 'feature/A', to: 'main', by: 'host' }]);
  // The host did it: MIRAI's retarget reads that and writes nothing.
  assert.deepEqual(f.host.retarget(2, 'main'), { changed: false, from: 'main' });
  assert.equal(f.calls().filter((a) => a.includes('PATCH')).length, 0);
  f.host.deleteBranch('feature/A'); // already gone: fine

  // A base branch deleted with nothing merged from it: GitHub closes the child.
  const g = github();
  g.host.openMr({ base: 'feature/A', head: 'feature/B', title: 'PMT-2: B', body: 'b' });
  g.host.deleteBranch('feature/A');
  assert.equal(g.host.mrState(1).state, 'closed');
});

test('53-33: closeMr closes the MR on GitHub (gh pr close), unmerged', () => {
  const f = github();
  f.host.openMr({ base: 'main', head: 'feature/A', title: 'PMT-1: A', body: 'a' });
  f.host.closeMr(1);
  assert.deepEqual(f.calls().at(-1), ['pr', 'close', '1', '--repo', 'acme/app']);
  assert.equal(f.host.mrState(1).state, 'closed');
});

// Unit 54 (54-18, 54-51, 54-53, 54-57): the mirai-verify check run on the head, its own red mark
// and result annotations; host errors; the merge setting; doctor's facts.
import { githubVerify, gitlabVerify, hostCiState, mergeMethodProblem, mrPipelineFor, parseTraceLines } from '../../src/ship/verify-check.js';
import { ciState } from '../../src/ship/host.js';

const RESULT = (head) => ({ title: 'mirai-verify result', message: JSON.stringify({ base: 'a'.repeat(40), head, verifier: { version: '0.4.9', lock: 'b'.repeat(12) } }) });

test('54-18/54-51: each mirai-verify conclusion → green, red (with its mark), host-error or pending', () => {
  const run = (status, conclusion) => ({ id: 5, name: 'mirai-verify', status, conclusion });
  assert.equal(githubVerify(run('completed', 'success')).state, 'green');
  assert.deepEqual(githubVerify(run('completed', 'failure'), [{ title: 'mirai-verify red', message: 'stale SAMPLE-1: a commit after the proofs (abc1234)' }]), { state: 'red', rule: 'stale', reason: 'SAMPLE-1: a commit after the proofs (abc1234)', result: null });
  assert.deepEqual(githubVerify(run('completed', 'failure'), []), { state: 'host-error', rule: null, reason: 'the job failed without mirai-verify\'s red mark', result: null });
  for (const c of ['cancelled', 'timed_out', 'startup_failure', 'stale', 'action_required']) assert.deepEqual([c, githubVerify(run('completed', c)).state, githubVerify(run('completed', c)).reason], [c, 'host-error', c]);
  assert.equal(githubVerify(run('in_progress', null)).state, 'pending');
  assert.equal(githubVerify(run('queued', null)).state, 'pending');
  assert.equal(githubVerify(null).state, 'none');
  const r = githubVerify(run('completed', 'success'), [RESULT('c'.repeat(40))]);
  assert.deepEqual(r.result, { base: 'a'.repeat(40), head: 'c'.repeat(40), verifier: { version: '0.4.9', lock: 'b'.repeat(12) } });
  assert.equal(githubVerify(run('completed', 'success'), [{ title: 'mirai-verify result', message: '{"base":"x"}' }]).result, null, 'a result of the wrong shape is ignored');
});

test('54-51: a host error is neither failed nor pending; 54-63 can leave mirai-verify out', () => {
  assert.equal(ciState([{ name: 'mirai-verify', state: 'host-error' }]), 'none');
  assert.equal(ciState([{ name: 'mirai-verify', state: 'host-error' }, { name: 'tests', state: 'passed' }]), 'passed');
  assert.equal(ciState([{ name: 'mirai-verify', state: 'failed' }]), 'failed');
  assert.equal(hostCiState([{ name: 'mirai-verify', state: 'passed' }], { except: ['mirai-verify'] }), 'none');
  assert.equal(hostCiState([{ name: 'mirai-verify', state: 'passed' }, { name: 'tests', state: 'pending' }], { except: ['mirai-verify'] }), 'pending');
});

test('54-18: mrState reads the newest mirai-verify run on the head and its annotations; an older same-named run is dropped', () => {
  const f = github();
  f.host.openMr({ base: 'main', head: 'feature/A', title: 'PMT-1: A', body: 'b' });
  f.gh.write((s) => {
    s.ci = [
      { id: 3, name: 'mirai-verify', status: 'completed', conclusion: 'success', started_at: '2026-12-01T10:00:00Z' },
      { id: 4, name: 'mirai-verify', status: 'completed', conclusion: 'failure', started_at: '2026-12-01T11:00:00Z' },
      { id: 9, name: 'tests', status: 'completed', conclusion: 'success' },
    ];
    s.annotations = { 4: [{ title: 'mirai-verify red', message: 'bad-record SAMPLE-1: a proof that doesn\'t verify' }, RESULT(f.sha['feature/A'])] };
  });
  const st = f.host.mrState(1);
  assert.equal(st.verify.state, 'red');
  assert.equal(st.verify.rule, 'bad-record');
  assert.equal(st.verify.result.head, f.sha['feature/A']);
  assert.deepEqual(st.ci.checks, [{ name: 'mirai-verify', state: 'failed' }, { name: 'tests', state: 'passed' }]);
  assert.equal(st.ci.state, 'failed');
  f.gh.write((s) => { s.ci[1].conclusion = 'cancelled'; s.annotations = {}; });
  const h = f.host.mrState(1);
  assert.deepEqual([h.verify.state, h.verify.reason, h.ci.state], ['host-error', 'cancelled', 'passed']);
  f.gh.write((s) => { s.ci = []; });
  const n = f.host.mrState(1);
  assert.deepEqual([n.verify.state, n.ci.state], ['none', 'none']);
});

test('54-53: mergeSettings: merge commits off → the one setting; on → fine', () => {
  const f = github();
  f.gh.write((s) => { s.api = { 'repos/acme/app': { allow_merge_commit: false, default_branch: 'main' } }; });
  assert.equal(mergeMethodProblem(f.host).why, 'MIRAI merges with merge commits: Settings → General → Pull Requests: turn on "Allow merge commits"');
  f.gh.write((s) => { s.api['repos/acme/app'].allow_merge_commit = true; });
  assert.equal(mergeMethodProblem(f.host), null);
});

test('54-25: gateFacts reads the repo, the launcher on the default branch, rules, the classic protection (its 403 text kept), a merge queue, run minutes; read-only', () => {
  const f = github();
  const launcher = 'name: mirai-verify\n';
  f.gh.write((s) => {
    s.api = {
      'repos/acme/app': { visibility: 'private', default_branch: 'main', allow_merge_commit: true },
      'repos/acme/app/contents/.github/workflows/mirai-verify.yml?ref=main': { content: Buffer.from(launcher).toString('base64') },
      'repos/acme/app/rules/branches/mirai/pilot': [{ type: 'merge_queue' }],
      'repos/acme/app/branches/mirai/pilot/protection': { __status: 403, message: 'Upgrade to GitHub Pro or make this repository public to enable this feature.' },
      'repos/acme/app/actions/workflows/mirai-verify.yml/runs?per_page=5&status=completed': { workflow_runs: [{ run_started_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:01:30Z' }] },
    };
  });
  const g = f.host.gateFacts({ integration: 'mirai/pilot' });
  assert.deepEqual([g.visibility, g.defaultBranch, g.launcher, g.protection.status, g.mergeQueue, g.runMinutes], ['private', 'main', launcher, 403, true, [1.5]]);
  assert.match(g.protection.text, /Upgrade to GitHub Pro/);
  assert.deepEqual(f.calls().filter((a) => a[0] === 'api' && a[a.indexOf('--method') + 1] !== 'GET'), [], 'read-only calls only');
});

test('54-23/54-58: GitLab job and trace → green, red (marked), host-error, pending, none; the MR pipeline, not the branch one', () => {
  const j = (status, failure_reason) => ({ id: 1, name: 'mirai-verify', status, failure_reason });
  assert.equal(gitlabVerify(j('success')).state, 'green');
  assert.deepEqual(gitlabVerify(j('failed', 'script_failure'), '2026-12-01T10:00:00.1Z 00O mirai-verify: red foreign 6b5f29f: a commit no land accounts for\n'), { state: 'red', rule: 'foreign', reason: '6b5f29f: a commit no land accounts for', result: null });
  assert.equal(gitlabVerify(j('failed', 'script_failure'), '$ echo "mirai-verify: red stale x"\n').state, 'host-error', 'the shell\'s echo of a command is not the mark');
  for (const fr of ['runner_system_failure', 'stuck_or_timeout_failure']) assert.deepEqual([gitlabVerify(j('failed', fr)).state, gitlabVerify(j('failed', fr)).reason], ['host-error', fr]);
  assert.equal(gitlabVerify(j('canceled')).state, 'host-error');
  for (const s of ['created', 'pending', 'running']) assert.equal(gitlabVerify(j(s)).state, 'pending');
  for (const s of ['skipped', 'manual']) assert.equal(gitlabVerify(j(s)).state, 'none');
  assert.equal(gitlabVerify(null).state, 'none');
  const t = parseTraceLines(`mirai-verify result: ${JSON.stringify({ base: 'a'.repeat(40), head: 'c'.repeat(40), verifier: '0.4.9 lock bbbbbbbbbbbb' })}`);
  assert.equal(t.result.verifier, '0.4.9 lock bbbbbbbbbbbb');
  const head = 'c'.repeat(40);
  const pipes = [{ id: 10, sha: head, source: 'push', status: 'success' }, { id: 11, sha: head, source: 'merge_request_event', status: 'failed' }, { id: 12, sha: 'd'.repeat(40), source: 'merge_request_event' }];
  assert.equal(mrPipelineFor(pipes, head).id, 11);
  assert.equal(mrPipelineFor([], head, { id: 7, sha: head }).id, 7);
  assert.equal(mrPipelineFor([], head, { id: 7, sha: 'e'.repeat(40) }), null);
});

test('58j (F326): mrState names the merge commit once it is merged, and none before', () => {
  const f = github();
  f.host.openMr({ base: 'main', head: 'feature/A', title: 'PMT-1: A', body: 'a' });
  assert.equal(f.host.mrState(1).mergeSha, undefined);
  const { mergeSha } = f.host.mergeMr(1, { head: f.sha['feature/A'], base: 'main' });
  assert.match(mergeSha, /^[0-9a-f]{40}$/);
  assert.equal(f.host.mrState(1).mergeSha, mergeSha);
});
