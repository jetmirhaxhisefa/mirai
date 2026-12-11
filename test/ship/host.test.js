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
