import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ciSetup, pushRefusedHint, withCiTable } from '../../src/ci/setup.js';
import { parseLock, renderedHash } from '../../src/install/lock.js';
import { ciRepo } from '../helpers/ci.js';

// Unit 54 (54-19, 54-54, 54-56, 54-58): `mirai ci setup` writes the CI files, their lock entries,
// `[ci] host_checks`, your signed CI record, commits them on a branch, pushes that branch and opens
// an MR into the integration branch: never a direct push. Its MR verifies as kind `ci`.

function setup(name, { defaultBranch = 'main', extra = null } = {}) {
  const f = ciRepo();
  if (extra) f.commit('project files', extra);
  const bare = join(mkdtempSync(join(tmpdir(), 'mirai-host54-')), 'app.git');
  execFileSync('/usr/bin/git', ['init', '-q', '--bare', '-b', 'main', bare]);
  f.git('push', '-q', bare, 'main');
  const tip = (b) => {
    try {
      return execFileSync('/usr/bin/git', ['--git-dir', bare, 'rev-parse', '--verify', '-q', `refs/heads/${b}`]).toString().trim();
    } catch {
      return null;
    }
  };
  const opened = [];
  const host = { name, pushUrl: bare, helper: null, ca: null, checkAuth() {}, branchTip: tip, findMr: () => null, openMr: (o) => { opened.push(o); return { number: 12, url: `https://host/mr/12`, state: 'open' }; }, defaultBranch: () => defaultBranch };
  const run = (o = {}) => ciSetup({ cwd: f.root, env: f.env, signer: async () => f.you(), hostOf: () => host, ...o });
  const show = (rev, path) => f.git('show', `${rev}:${path}`);
  return { f, bare, tip, opened, run, show };
}

test('54-19, 54-54: GitHub: the launcher, its lock entry (rendered, its hash), [ci] host_checks, the CI record, on mirai/ci-setup-<digest>, pushed with an MR into main; main untouched; the MR verifies green as kind ci', async () => {
  const s = setup('github');
  const before = s.tip('main');
  const r = await s.run();
  assert.equal(r.outcome, 'opened');
  assert.match(r.branch, /^mirai\/ci-setup-[0-9a-f]{12}$/);
  assert.equal(s.tip('main'), before, 'never a direct push');
  assert.equal(s.tip(r.branch), r.sha);
  assert.deepEqual(s.opened.map((o) => [o.base, o.head]), [['main', r.branch]]);
  s.f.git('fetch', '-q', s.bare, `${r.branch}:${r.branch}`);
  const launcher = s.show(r.sha, '.github/workflows/mirai-verify.yml');
  const lock = parseLock(s.show(r.sha, '.mirai/mirai.lock'));
  assert.deepEqual({ ...lock.files.get('.github/workflows/mirai-verify.yml') }, { path: '.github/workflows/mirai-verify.yml', mark: 'rendered', sha256: renderedHash(Buffer.from(`${launcher}\n`)) });
  assert.match(s.show(r.sha, '.mirai/config.toml'), /\[ci\]\nhost_checks = true/);
  assert.match(r.record, /^\.mirai\/records\/_mirai\/ci-[0-9a-f]{12}\.json$/);
  assert.equal(s.f.git('log', '-1', '--format=%an <%ae> / %cn <%ce>', r.sha), 'Test Author <author@example.com> / Test Author <author@example.com>');
  assert.ok(!r.lines.some((l) => /default branch \(/.test(l)), 'main is the default branch: no note');
  const v = s.f.verify({ head: r.sha, headBranch: r.branch });
  assert.equal(v.kind, 'ci');
  assert.equal(v.ok, true, JSON.stringify(v.findings));
  // With --tests: the test workflow too, and the record says so.
  s.f.git('checkout', '-q', 'main');
  const t = await s.run({ tests: true });
  s.f.git('fetch', '-q', s.bare, `${t.branch}:${t.branch}`);
  assert.ok(s.show(t.sha, '.github/workflows/mirai-tests.yml').includes('name: mirai-tests'));
  assert.match(s.show(t.sha, '.mirai/config.toml'), /tests = true/);
  const vt = s.f.verify({ head: t.sha, headBranch: t.branch });
  assert.equal(vt.ok, true, JSON.stringify(vt.findings));
  assert.equal(vt.kind, 'ci');
});

test('54-19: the default-branch note, with the exact steps, when the default branch isn\'t the integration branch (C1, Q-3)', async () => {
  const s = setup('github', { defaultBranch: 'develop' });
  const r = await s.run();
  const text = r.lines.join('\n');
  assert.match(text, /GitHub runs the launcher from the default branch \(develop\), not main/);
  assert.match(text, /git checkout develop && git checkout origin\/main -- \.github\/workflows\/mirai-verify\.yml/);
});

test('54-20, 54-58: GitLab: the job file and the include in .gitlab-ci.yml (no other line changed), no launcher', async () => {
  const s = setup('gitlab', { extra: { '.gitlab-ci.yml': 'stages: [test]\n\nunit:\n  script: npm test\n' } });
  const r = await s.run();
  s.f.git('fetch', '-q', s.bare, `${r.branch}:${r.branch}`);
  assert.match(s.show(r.sha, '.mirai/ci/gitlab-verify.yml'), /^mirai-verify:/m);
  assert.equal(s.show(r.sha, '.gitlab-ci.yml'), 'include:\n  - local: .mirai/ci/gitlab-verify.yml\n\nstages: [test]\n\nunit:\n  script: npm test');
  assert.throws(() => s.show(r.sha, '.github/workflows/mirai-verify.yml'));
  assert.ok(!r.lines.some((l) => /default branch/.test(l)));
  const v = s.f.verify({ head: r.sha, headBranch: r.branch });
  assert.equal(v.ok, true, JSON.stringify(v.findings));
});

test('54-56: an existing renovate.json gets MIRAI\'s CI files in ignorePaths; none → none written; JSON5 → a note', async () => {
  const s = setup('github', { extra: { 'renovate.json': '{\n  "extends": ["config:base"]\n}\n' } });
  const r = await s.run();
  s.f.git('fetch', '-q', s.bare, `${r.branch}:${r.branch}`);
  assert.deepEqual(JSON.parse(s.show(r.sha, 'renovate.json')), { extends: ['config:base'], ignorePaths: ['.github/workflows/mirai-verify.yml'] });
  assert.equal(s.f.verify({ head: r.sha, headBranch: r.branch }).ok, true);
  const n = setup('github');
  const r2 = await n.run();
  assert.throws(() => n.show(r2.sha, 'renovate.json'));
  const j = setup('github', { extra: { 'renovate.json5': '{ extends: ["config:base"] }\n' } });
  const r3 = await j.run();
  assert.match(r3.lines.join('\n'), /renovate\.json5 is JSON5, which MIRAI doesn't edit/);
});

test('54-19: setup refuses when this clone\'s main isn\'t the host\'s', async () => {
  const s = setup('github');
  s.f.commit('local only', { 'x.txt': 'x\n' });
  await assert.rejects(s.run(), /has commits the host doesn't/);
});

test('54-19: [ci] edits: a new table appended; an existing one gets host_checks set, the rest kept', () => {
  assert.match(withCiTable('schema_version = 1\n', { tests: null }), /\n\[ci\]\nhost_checks = true\n$/);
  assert.equal(withCiTable('a = 1\n[ci]\nhost_checks = false\ntimeout_minutes = 7\n[git]\nx = 1\n', { tests: true }), 'a = 1\n[ci]\ntests = true\nhost_checks = true\ntimeout_minutes = 7\n[git]\nx = 1\n');
});

test('54-19: mirai init --refresh renders the CI files again: the lock keeps listing the launcher with the template\'s bytes', async () => {
  const { init } = await import('../../src/install/init.js');
  const s = setup('github');
  const r = await s.run();
  s.f.git('fetch', '-q', s.bare, `${r.branch}:${r.branch}`);
  s.f.git('merge', '-q', '--ff-only', r.branch);
  // The launcher edited by hand: the refresh renders it again.
  const { writeFileSync, readFileSync } = await import('node:fs');
  writeFileSync(join(s.f.root, '.github/workflows/mirai-verify.yml'), 'name: hand-edited\n');
  const out = init({ cwd: s.f.root, env: s.f.env, refresh: true });
  assert.ok(out.wrote.includes('.github/workflows/mirai-verify.yml'));
  const lock = parseLock(readFileSync(join(s.f.root, '.mirai/mirai.lock'), 'utf8'));
  const bytes = readFileSync(join(s.f.root, '.github/workflows/mirai-verify.yml'));
  assert.equal(lock.files.get('.github/workflows/mirai-verify.yml').sha256, renderedHash(bytes));
  assert.match(bytes.toString('utf8'), /^name: mirai-verify$/m);
});

test('F141 (rehearsal R1): a push GitHub refuses for gh\'s missing `workflow` scope names `gh auth refresh -s workflow`; another refusal keeps the plain hint', () => {
  assert.match(pushRefusedHint('github', '[remote rejected] (refusing to allow an OAuth App to create or update workflow `.github/workflows/mirai-verify.yml` without `workflow` scope)'), /gh auth refresh -h github\.com -s workflow/);
  assert.equal(pushRefusedHint('github', '[rejected] (fetch first)'), 'look at the branch on the host, then run it again');
  assert.equal(pushRefusedHint('gitlab', 'without workflow scope'), 'look at the branch on the host, then run it again');
});

// Unit 55 (55-51, F141): gh's `workflow` scope is read before anything is committed, over HTTPS only.
test('55-51: an https GitHub remote without gh\'s workflow scope stops before any commit or push; with it, as today; an SSH remote makes no gh call', async () => {
  const { tokenScopesOf } = await import('../../src/ship/host.js');
  assert.deepEqual(tokenScopesOf("github.com\n  ✓ Logged in to github.com account x (keyring)\n  - Token scopes: 'gist', 'read:org', 'repo', 'workflow'\n"), ['gist', 'read:org', 'repo', 'workflow']);
  assert.equal(tokenScopesOf('no such line'), null);
  for (const [remote, scopes, expect] of [['https://github.com/x/app.git', ['repo'], 'stopped'], ['https://github.com/x/app.git', ['repo', 'workflow'], 'opened'], ['git@github.com:x/app.git', ['repo'], 'opened']]) {
    const s = setup('github');
    let calls = 0;
    const host = { name: 'github', pushUrl: s.bare, helper: null, ca: null, checkAuth() {}, branchTip: s.tip, findMr: () => null, openMr: () => ({ number: 12, url: 'https://host/mr/12', state: 'open' }), defaultBranch: () => 'main', tokenScopes: () => { calls += 1; return scopes; } };
    const head0 = s.f.git('rev-parse', 'HEAD').trim();
    if (expect === 'stopped') {
      await assert.rejects(ciSetup({ cwd: s.f.root, env: s.f.env, signer: async () => { throw new Error('signed'); }, hostOf: () => host, originOf: () => remote }), (err) => err.code === 'gh-workflow-scope' && /gh auth refresh -h github\.com -s workflow/.test(err.hint) && /nothing was committed or pushed/.test(err.message));
      assert.equal(s.f.git('for-each-ref', '--format=%(refname)', 'refs/heads/mirai').trim(), '');
      assert.equal(execFileSync('/usr/bin/git', ['--git-dir', s.bare, 'for-each-ref', '--format=%(refname)']).toString().trim(), 'refs/heads/main');
      assert.equal(s.f.git('rev-parse', 'HEAD').trim(), head0);
    } else {
      const r = await ciSetup({ cwd: s.f.root, env: s.f.env, signer: async () => s.f.you(), hostOf: () => host, originOf: () => remote });
      assert.equal(r.outcome, 'opened');
    }
    assert.equal(calls, remote.startsWith('git@') ? 0 : 1);
  }
});
