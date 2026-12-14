import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { teamSection, whyLine } from '../../src/reports/team.js';
import { createMachineKey, loadMachineKey, writePublicKeyFile } from '../../src/sign/keys.js';
import { makeClaim, claimPath } from '../../src/ci/records.js';
import { epicRecordPath, recordPath, signBranchRecord, signEpicRecord } from '../../src/store/branch-record.js';
import { snapshot, trustedConfig } from '../../src/trust/snapshot.js';
import { baseCheck, cleanTitle, failed, githubHost, hostComment, hostError, runCli, withJsonFile } from '../../src/ship/host.js';
import { epicRepo } from '../helpers/epic.js';
import { fakeGh, fakeGlab } from '../helpers/fake-hosts.js';
import { gitIn, tempDir } from '../tests/run-fixture.js';
import { gitlabHost } from '../../src/ship/gitlab.js';

// Unit 56 (56-31..56-34): the team section, with a stand-in host and a two-laptop fixture repo:
// laptop A (this store, machine key "anna-mbp") and laptop B (its own home and machine key
// "bob-machine", the default publish label, shown "bob" (F163), a clone of the same host). Both keys and their claims are on main.

const json = (v) => `${JSON.stringify(v, null, 2)}\n`;
const NOW = Date.now();
const ago = (h) => new Date(NOW - h * 3600 * 1000).toISOString();
const WINDOW = { from: new Date(NOW - 7 * 24 * 3600 * 1000), to: new Date(NOW + 60 * 1000) };

function put(root, files) {
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), body);
  }
}

// A ticket as MIRAI makes it: its signed branch record first, its change, both with the trailer;
// then merged (never squash) into `into`, as a land or a merge does. Returns the merge commit.
function ticketInto(git, root, { ticket, branch, into, files, signer, repoId }) {
  git('checkout', '-q', into);
  const base = git('rev-parse', 'HEAD');
  git('checkout', '-q', '-b', branch);
  put(root, { [recordPath(ticket)]: json(signBranchRecord({ ticket, branch, baseSha: base, signer, repoId })) });
  git('add', '-A');
  git('commit', '-qm', `${ticket}: branch record\n\nMirai-Ticket: ${ticket}`);
  put(root, files);
  git('add', '-A');
  git('commit', '-qm', `${ticket}: change\n\nMirai-Ticket: ${ticket}`);
  git('checkout', '-q', into);
  git('merge', '-q', '--no-ff', '-m', `Merge ${branch}`, branch);
  return git('rev-parse', 'HEAD');
}

// An epic branch as MIRAI makes it: its record, the first commit from `main`'s tip.
function epicBranch(git, root, { epic, signer, repoId }) {
  git('checkout', '-q', 'main');
  const base = git('rev-parse', 'HEAD');
  const branch = `epic/${epic}`;
  git('checkout', '-q', '-b', branch);
  put(root, { [epicRecordPath(epic)]: json(signEpicRecord({ epic, branch, baseSha: base, flow: 'epic', signer, repoId })) });
  git('add', '-A');
  git('commit', '-qm', `${epic}: epic branch record\n\nMirai-Epic: ${epic}`);
  return branch;
}

function twoLaptops() {
  const a = epicRepo();
  const repoId = a.store.repoId;
  const ka = loadMachineKey(a.env);
  const signA = { privateKey: ka.privateKey, keyId: ka.keyId };
  // Laptop B: its own home and machine key, published on main with its claim (54-29, 54-55).
  const homeB = tempDir('homeB');
  const envB = { PATH: '/usr/bin:/bin', HOME: homeB };
  const mb = createMachineKey(envB);
  const kb = loadMachineKey(envB);
  const signB = { privateKey: kb.privateKey, keyId: kb.keyId };
  writePublicKeyFile(a.root, mb.keyId, mb.publicPem, { machine: true });
  put(a.root, {
    [claimPath(ka.keyId)]: json(makeClaim({ keyId: ka.keyId, label: 'anna-mbp', kind: 'machine', repoId, signer: signA })),
    [claimPath(kb.keyId)]: json(makeClaim({ keyId: kb.keyId, label: 'bob-machine', kind: 'machine', repoId, signer: signB })),
  });
  a.git('add', '-A');
  a.git('commit', '-qm', 'two machine keys and their claims');
  a.git('push', '-q', a.bare, 'main');

  // A's epic BKT-50, made by MIRAI here (registered in A's store), with BKT-51 landed: app.js.
  a.make('BKT-50');
  const landA = ticketInto(a.git, a.root, { ticket: 'BKT-51', branch: 'feature/BKT-51-x', into: 'epic/BKT-50', files: { 'app.js': 'A\n' }, signer: signA, repoId });
  a.git('push', '-q', a.bare, 'epic/BKT-50');
  a.git('checkout', '-q', 'main');

  // B, on its own clone: epic BKT-60 (BKT-61 landed: app.js, the file A's epic changes, and b.js);
  // a lone ticket BKT-70 merged into main; epic BKT-80 (BKT-81 landed: c.js) merged into main;
  // a person's own fix merged into main (not MIRAI's).
  const dirB = join(tempDir('laptopB'), 'b');
  execFileSync('/usr/bin/git', ['clone', '-q', a.bare, dirB], { env: envB });
  const gb = gitIn(dirB, homeB);
  epicBranch(gb, dirB, { epic: 'BKT-60', signer: signB, repoId });
  const landB = ticketInto(gb, dirB, { ticket: 'BKT-61', branch: 'feature/BKT-61-x', into: 'epic/BKT-60', files: { 'app.js': 'B\n', 'b.js': 'B\n' }, signer: signB, repoId });
  const m70 = ticketInto(gb, dirB, { ticket: 'BKT-70', branch: 'feature/BKT-70-x', into: 'main', files: { 'lone.js': 'B\n' }, signer: signB, repoId });
  epicBranch(gb, dirB, { epic: 'BKT-80', signer: signB, repoId });
  const land81 = ticketInto(gb, dirB, { ticket: 'BKT-81', branch: 'feature/BKT-81-x', into: 'epic/BKT-80', files: { 'c.js': 'B\n' }, signer: signB, repoId });
  gb('checkout', '-q', 'main');
  gb('merge', '-q', '--no-ff', '-m', 'Merge epic/BKT-80', 'epic/BKT-80');
  const m80 = gb('rev-parse', 'HEAD');
  gb('checkout', '-q', '-b', 'fix/typo');
  put(dirB, { 'README.md': '# r, fixed\n' });
  gb('add', '-A');
  gb('commit', '-qm', 'fix a typo');
  gb('checkout', '-q', 'main');
  gb('merge', '-q', '--no-ff', '-m', 'Merge fix/typo', 'fix/typo');
  const mFix = gb('rev-parse', 'HEAD');
  gb('push', '-q', a.bare, 'main', 'epic/BKT-60');

  const merged = [
    { number: 1, url: 'https://github.com/acme/app/pull/1', title: 'BKT-51', base: 'epic/BKT-50', head: 'feature/BKT-51-x', mergeSha: landA, mergedAt: ago(30) },
    { number: 2, url: 'https://github.com/acme/app/pull/2', title: 'BKT-61', base: 'epic/BKT-60', head: 'feature/BKT-61-x', mergeSha: landB, mergedAt: ago(20) },
    { number: 4, url: 'https://github.com/acme/app/pull/4', title: 'BKT-81', base: 'epic/BKT-80', head: 'feature/BKT-81-x', mergeSha: land81, mergedAt: ago(10) },
    { number: 3, url: 'https://github.com/acme/app/pull/3', title: 'BKT-70', base: 'main', head: 'feature/BKT-70-x', mergeSha: m70, mergedAt: ago(12) },
    { number: 5, url: 'https://github.com/acme/app/pull/5', title: 'BKT-80', base: 'main', head: 'epic/BKT-80', mergeSha: m80, mergedAt: ago(5) },
    { number: 6, url: 'https://github.com/acme/app/pull/6', title: 'fix', base: 'main', head: 'fix/typo', mergeSha: mFix, mergedAt: ago(2) },
    // Merged before the week: not counted.
    { number: 0, url: 'https://github.com/acme/app/pull/0', title: 'old', base: 'main', head: 'feature/BKT-70-x', mergeSha: m70, mergedAt: ago(24 * 10) },
  ];
  // Open MRs and whom the host asks for a review.
  const prs = [
    { number: 12, url: 'https://github.com/acme/app/pull/12', title: 'BKT-60: the holiday API\u001b[31m (red)', reviewers: ['anna'] },
    { number: 13, url: 'https://github.com/acme/app/pull/13', title: 'BKT-70', reviewers: ['bob'] },
  ];
  // The host as each laptop's login sees it.
  const hostAs = (login, over = {}) => ({
    name: 'github',
    pushUrl: a.bare,
    helper: null,
    ca: null,
    currentUser: () => login,
    reviewRequests: ({ user }) => prs.filter((p) => p.reviewers.includes(user)).map(({ number, url, title }) => ({ number, url, title })),
    mergedMrs: ({ since }) => merged.filter((m) => Date.parse(m.mergedAt) >= Date.parse(since)),
    ...over,
  });
  const config = (extra = {}) => ({ ...trustedConfig(snapshot(a.io)), ...extra });
  return { a, hostAs, config, ka, kb };
}

test('56-31: B\'s epic touching A\'s file is in A\'s section with B\'s label; a review for A is in A\'s, not B\'s; the totals', async () => {
  const { a, hostAs, config } = twoLaptops();
  const mine = await teamSection({ store: a.store, env: a.env, config: config(), hostOf: () => hostAs('anna'), window: WINDOW });
  assert.equal(mine.state, 'ok', mine.why);
  assert.deepEqual(mine.epics_touching, [{ epic: 'BKT-60', owner: 'bob', files_count: 1, files: ['app.js'] }]);
  // B's epic wasn't here: it was fetched into a private ref, never a branch of yours.
  assert.match(a.git('rev-parse', '--verify', 'refs/mirai/team/epic/BKT-60'), /^[0-9a-f]{40}$/);
  assert.throws(() => a.git('rev-parse', '--verify', '-q', 'refs/heads/epic/BKT-60'));
  assert.deepEqual(mine.reviews, [{ number: 12, url: 'https://github.com/acme/app/pull/12', title: 'BKT-60: the holiday API [31m (red)' }]);
  // MIRAI MRs merged into main this week: BKT-70 (lone) and the epic BKT-80; the person's own fix
  // and the MR from before the week aren't counted. Landed: BKT-51, BKT-61, BKT-81.
  assert.deepEqual(mine.totals, { mrs_merged: 2, tickets_landed: 3, tickets_merged: 2, epics_merged: 1 });
  assert.equal(mine.per_person, null, 'default: no per-person row');
  // 56-32, 56-34: no personal metric, no roles.
  assert.doesNotMatch(JSON.stringify(mine), /review_time|usage|minutes|approve|role/i);

  // B's login: the review asked of A isn't in B's section.
  const theirs = await teamSection({ store: a.store, env: a.env, config: config(), hostOf: () => hostAs('bob'), window: WINDOW });
  assert.deepEqual(theirs.reviews.map((r) => r.number), [13]);
});

test('56-32: with [report] team_per_person = true, rows by owner label (MRs merged, tickets landed)', async () => {
  const { a, hostAs, config } = twoLaptops();
  const s = await teamSection({ store: a.store, env: a.env, config: config({ report: { team_per_person: true } }), hostOf: () => hostAs('anna'), window: WINDOW });
  assert.equal(s.state, 'ok', s.why);
  assert.deepEqual(s.per_person, [
    { owner: 'anna-mbp', mrs_merged: 0, tickets_landed: 1 },
    { owner: 'bob', mrs_merged: 2, tickets_landed: 2 },
  ]);
  for (const row of s.per_person) assert.deepEqual(Object.keys(row).sort(), ['mrs_merged', 'owner', 'tickets_landed']);
});

test('56-33: a host read that times out → unreadable with one line; each read runs once', async () => {
  const { a, hostAs, config } = twoLaptops();
  const calls = { currentUser: 0, reviewRequests: 0, mergedMrs: 0 };
  const host = hostAs('anna');
  const counted = Object.fromEntries(Object.keys(calls).map((k) => [k, (...x) => { calls[k] += 1; return host[k](...x); }]));
  const slow = { ...host, ...counted, mergedMrs: () => { calls.mergedMrs += 1; return new Promise(() => {}); } };
  const started = Date.now();
  // 3 s, not less: the local git reads before it (another laptop's epic branch) share the limit, and
  // a loaded machine (the full suite) can take more than a fraction of a second for them.
  const s = await teamSection({ store: a.store, env: a.env, config: config(), hostOf: () => slow, window: WINDOW, timeoutMs: 3000 });
  assert.ok(Date.now() - started < 15000);
  assert.equal(s.state, 'unreadable');
  assert.equal(s.why, 'the merged MRs: the host didn\'t answer in 3 s');
  assert.deepEqual(calls, { currentUser: 1, reviewRequests: 1, mergedMrs: 1 });
  assert.deepEqual(s.epics_touching, []);
  assert.deepEqual(s.reviews, []);
  assert.equal(s.totals, null);

  // A failing read: the reason in one line, no URL.
  const failing = hostAs('anna', { currentUser: () => { throw new Error('gh api user failed: HTTP 502 from https://api.github.com/user\nretry later'); } });
  const f = await teamSection({ store: a.store, env: a.env, config: config(), hostOf: () => failing, window: WINDOW });
  assert.equal(f.state, 'unreadable');
  assert.equal(f.why, 'who you are on the host: gh api user failed: HTTP 502 from the host retry later');
  // No host at all.
  const none = await teamSection({ store: a.store, env: a.env, config: config(), hostOf: () => { throw new Error('the repo has no remote named origin'); }, window: WINDOW });
  assert.equal(none.state, 'unreadable');
  assert.match(none.why, /^the host isn't set up here: the repo has no remote named origin$/);
});

test('whyLine: one line, no URL', () => {
  assert.equal(whyLine('a\nb https://x.example/y?z=1 c'), 'a b the host c');
  assert.equal(whyLine(''), 'no reason given');
});

// The read methods on the real host adapters, through the stand-in CLIs (no network).
test('56-31: GitHub and GitLab read the login, the review requests and the merged MRs, read-only', () => {
  const env = { PATH: '/usr/bin:/bin', HOME: tempDir('home56') };
  const gh = fakeGh(tempDir('bare56'));
  gh.write((s) => {
    s.api = {
      user: { login: 'anna' },
      'repos/acme/app/pulls?state=open&per_page=100': [
        { number: 12, html_url: 'https://github.com/acme/app/pull/12', title: 'for anna', requested_reviewers: [{ login: 'anna' }] },
        { number: 13, html_url: 'https://github.com/acme/app/pull/13', title: 'for bob', requested_reviewers: [{ login: 'bob' }] },
      ],
      'repos/acme/app/pulls?state=closed&sort=updated&direction=desc&per_page=100': [
        { number: 3, html_url: 'https://github.com/acme/app/pull/3', title: 'BKT-70', base: { ref: 'main' }, head: { ref: 'feature/BKT-70-x' }, merge_commit_sha: 'a'.repeat(40), merged_at: ago(3) },
        { number: 2, html_url: 'https://github.com/acme/app/pull/2', title: 'closed, not merged', base: { ref: 'main' }, head: { ref: 'x' }, merged_at: null },
        { number: 1, html_url: 'https://github.com/acme/app/pull/1', title: 'old', base: { ref: 'main' }, head: { ref: 'y' }, merge_commit_sha: 'b'.repeat(40), merged_at: ago(24 * 30) },
      ],
    };
  });
  const h = githubHost({ hostUrl: 'https://github.com', repo: 'acme/app', cli: gh.path, env });
  assert.equal(h.currentUser({ timeout: 10_000 }), 'anna');
  assert.deepEqual(h.reviewRequests({ user: 'anna', timeout: 10_000 }), [{ number: 12, url: 'https://github.com/acme/app/pull/12', title: 'for anna' }]);
  assert.deepEqual(h.mergedMrs({ since: ago(24 * 7), timeout: 10_000 }), [{ number: 3, url: 'https://github.com/acme/app/pull/3', title: 'BKT-70', base: 'main', head: 'feature/BKT-70-x', mergeSha: 'a'.repeat(40), mergedAt: ago(3) }]);
  assert.ok(gh.read().calls.every((c) => c.args[0] === 'api' && c.args.includes('GET')), 'GET reads only');

  const gl = fakeGlab(tempDir('bare56l'));
  const since = ago(24 * 7);
  gl.write((s) => {
    s.user = { username: 'anna' };
    s.api = {
      'merge_requests?state=opened&reviewer_username=anna&per_page=100': [
        { iid: 7, web_url: 'https://gitlab.com/acme/app/-/merge_requests/7', title: 'for anna', reviewers: [{ username: 'anna' }] },
        { iid: 8, web_url: 'https://gitlab.com/acme/app/-/merge_requests/8', title: 'not really', reviewers: [{ username: 'bob' }] },
      ],
      [`merge_requests?state=merged&order_by=updated_at&sort=desc&per_page=100&updated_after=${encodeURIComponent(since)}`]: [
        { iid: 5, web_url: 'https://gitlab.com/acme/app/-/merge_requests/5', title: 'BKT-80', target_branch: 'main', source_branch: 'epic/BKT-80', merge_commit_sha: 'c'.repeat(40), merged_at: ago(1) },
      ],
    };
  });
  const H = { runCli, withJsonFile, hostError, failed, hostComment, cleanTitle, baseCheck };
  const l = gitlabHost({ hostUrl: 'https://gitlab.com', repo: 'acme/app', cli: gl.path, env: { ...env, GLAB_CONFIG_DIR: tempDir('glab56') } }, H);
  assert.equal(l.currentUser({ timeout: 10_000 }), 'anna');
  assert.deepEqual(l.reviewRequests({ user: 'anna', timeout: 10_000 }), [{ number: 7, url: 'https://gitlab.com/acme/app/-/merge_requests/7', title: 'for anna' }]);
  assert.deepEqual(l.mergedMrs({ since, timeout: 10_000 }), [{ number: 5, url: 'https://gitlab.com/acme/app/-/merge_requests/5', title: 'BKT-80', base: 'main', head: 'epic/BKT-80', mergeSha: 'c'.repeat(40), mergedAt: ago(1) }]);
  assert.ok(gl.read().calls.every((c) => c.args[0] === 'api' && c.args.includes('GET')), 'GET reads only');
});

test('F163 (Jet 2026-12-14, A): a machine key shown as a person drops only the default "-machine" suffix', async () => {
  const { personLabel } = await import('../../src/ci/records.js');
  assert.equal(personLabel({ kind: 'machine', label: 'ben-machine' }), 'ben');
  assert.equal(personLabel({ kind: 'machine', label: 'anna-mbp' }), 'anna-mbp');
  assert.equal(personLabel({ kind: 'machine', label: 'machine' }), 'machine');
  assert.equal(personLabel({ kind: 'machine', label: '-machine' }), '-machine');
  assert.equal(personLabel({ kind: 'human', label: 'ben-machine' }), 'ben-machine');
});
