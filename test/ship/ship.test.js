import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { MR_MARKER, renderMrDescription } from '../../src/reports/render.js';
import { hostConfig, hostFor, remoteHost, repoPath, TOOLS_FILE } from '../../src/ship/host.js';
import { beyondPlanOf, cutLine, describeTicket, section, ticketApprovedOn } from '../../src/ship/describe.js';
import { shipTicket, ticketFileOf } from '../../src/ship/ship.js';
import { fetchBranch, pushBranch, remoteHeads } from '../../src/store/git.js';
import { appendEvent, readJournal, ticketFacts } from '../../src/store/journal.js';
import { passed, tty } from '../proofs/fixture.js';
import { tempDir } from '../tests/run-fixture.js';
import { needsTest } from '../helpers/needs.js';
import { shortRef } from '../../src/ship/words.js';

// Unit 30a: tests of macOS-only code, left out (and listed) where it can't run.
const launchTest = needsTest('macos', 'an agent launch: its scratch folder is macOS\'s /private/tmp (src/launch/strict.js; P01)');

// Unit 27a: `mirai ship`. No network: a stand-in `gh` plays GitHub (its branches are a local bare
// repo's, its pull requests a JSON file), and the push goes to that bare repo by path.

const REMOTE = 'https://github.com/acme/app.git';

// The stand-in gh: auth status, api …/git/ref/heads/<b> (from the bare repo), pr list / create /
// edit (in state.json); every call is recorded.
function standInGh(bare) {
  const dir = tempDir('gh');
  const state = join(dir, 'state.json');
  writeFileSync(state, JSON.stringify({ prs: [], calls: [], loggedIn: true }));
  const path = join(dir, 'gh');
  writeFileSync(path, `#!${process.execPath}
const fs = require('fs');
const { execFileSync } = require('child_process');
const S = ${JSON.stringify(state)};
const s = JSON.parse(fs.readFileSync(S, 'utf8'));
const a = process.argv.slice(2);
s.calls.push({ args: a, env: { GH_CONFIG_DIR: process.env.GH_CONFIG_DIR, GH_HOST: process.env.GH_HOST } });
const save = () => fs.writeFileSync(S, JSON.stringify(s));
const opt = (k) => a[a.indexOf(k) + 1];
const tip = (b) => { try { return execFileSync('/usr/bin/git', ['--git-dir', ${JSON.stringify(bare)}, 'rev-parse', '--verify', '-q', 'refs/heads/' + b]).toString().trim(); } catch { return null; } };
if (a[0] === 'auth') { save(); if (s.authErr) process.stderr.write(s.authErr); process.exit(s.loggedIn ? 0 : 1); }
if (a[0] === 'api') {
  save();
  const b = decodeURIComponent(a.at(-1).replace(/^repos\\/[^/]+\\/[^/]+\\/git\\/ref\\/heads\\//, ''));
  const sha = tip(b);
  if (!sha) { process.stderr.write('gh: Not Found (HTTP 404)\\n'); process.exit(1); }
  process.stdout.write(JSON.stringify({ object: { sha } }));
  process.exit(0);
}
if (a[0] === 'pr' && a[1] === 'list') { save(); process.stdout.write(JSON.stringify(s.prs.filter((p) => p.headRefName === opt('--head')))); process.exit(0); }
if (a[0] === 'pr' && a[1] === 'create') {
  const n = s.prs.length + 1;
  const url = 'https://github.com/acme/app/pull/' + n;
  s.prs.push({ number: n, state: 'OPEN', url, title: opt('--title'), body: fs.readFileSync(opt('--body-file'), 'utf8'), baseRefName: opt('--base'), headRefName: opt('--head'), headRefOid: tip(opt('--head')) });
  save(); process.stdout.write(url + '\\n'); process.exit(0);
}
if (a[0] === 'pr' && a[1] === 'edit') {
  const p = s.prs.find((x) => x.number === Number(a[2]));
  p.title = opt('--title'); p.body = fs.readFileSync(opt('--body-file'), 'utf8');
  save(); process.exit(0);
}
save(); process.stderr.write('unknown call\\n'); process.exit(2);
`, { mode: 0o755 });
  const read = () => JSON.parse(readFileSync(state, 'utf8'));
  const write = (fn) => {
    const v = read();
    fn(v);
    writeFileSync(state, JSON.stringify(v));
  };
  return { path, read, write };
}

// A ticket Kai built and Rex passed (25a's fixture), its proofs minted, an origin on GitHub, the
// stand-in gh recorded, and a bare repo holding main as the host's git.
async function shippable({ record = true } = {}) {
  const f = await passed();
  if (record) assert.equal((await f.record()).outcome, 'recorded');
  const bare = join(tempDir('host'), 'app.git');
  execFileSync('/usr/bin/git', ['init', '-q', '--bare', bare]);
  f.git('push', '-q', bare, 'main');
  const gh = standInGh(bare);
  writeFileSync(join(f.store.dir, TOOLS_FILE), JSON.stringify({ schema_version: 1, github: gh.path }));
  // The store's id names no remote (the fixture has none), so the remote is the host's input here.
  const hostOf = (a) => ({ ...hostFor({ ...a, remoteUrl: REMOTE }), pushUrl: bare });
  const ship = () => shipTicket({ cwd: f.root, env: f.env, ticket: 'PMT-31', hostOf });
  const bareGit = (...a) => execFileSync('/usr/bin/git', ['--git-dir', bare, ...a]).toString().trim();
  return { ...f, bare, gh, ship, bareGit, hostOf };
}

test('27a: the host from config and the remote', () => {
  assert.equal(remoteHost('git@gitlab.example.com:g/s/r.git'), 'gitlab.example.com');
  assert.equal(remoteHost('https://github.com/a/b'), 'github.com');
  assert.equal(remoteHost('http://github.com/a/b'), null);
  assert.equal(repoPath('https://github.com/a/b.git'), 'a/b');
  assert.equal(repoPath('git@gitlab.com:group/sub/repo.git'), 'group/sub/repo');
  assert.throws(() => repoPath('https://github.com/a'), /doesn't name a repo/);
  assert.throws(() => repoPath('https://github.com/a/../b'), /doesn't name a repo/);
  assert.deepEqual(hostConfig({ git: {} }, REMOTE), { name: 'github', hostUrl: 'https://github.com', repo: 'acme/app' });
  assert.deepEqual(hostConfig({ git: {} }, 'https://gitlab.com/g/s/r.git'), { name: 'gitlab', hostUrl: 'https://gitlab.com', repo: 'g/s/r' });
  assert.deepEqual(hostConfig({ git: { host: 'gitlab', host_url: 'https://git.acme.io' } }, 'git@git.acme.io:team/app.git'), { name: 'gitlab', hostUrl: 'https://git.acme.io', repo: 'team/app' });
  assert.throws(() => hostConfig({ git: {} }, 'https://git.acme.io/team/app.git'), (e) => e.code === 'no-host');
  assert.throws(() => hostConfig({ git: { host: 'github' } }, 'https://evil.example/acme/app.git'), (e) => e.code === 'wrong-host');
  // Unit 27b: the GitLab host is built; it needs glab recorded like gh.
  assert.throws(() => hostFor({ config: { git: { host: 'gitlab' } }, remoteUrl: 'https://gitlab.com/g/r.git', store: { dir: '/nowhere' }, env: {}, root: '/' }), (e) => e.code === 'no-glab');
});

launchTest('27a: the description: the review line, short follow-ups, nothing citing a file', async () => {
  assert.deepEqual(section('# T\n\n## Tasks\n\n- [ ] a\n```\n## not\n```\n- b\n\n## Next\n- c\n', 'Tasks'), ['', '- [ ] a', '- b', '']);
  const f = await passed();
  const head = f.git('rev-parse', 'HEAD');
  const { data, title } = describeTicket({ store: f.store, ticket: 'PMT-31', head, ticketPath: 'docs/mirai/tickets/PMT-31.md' });
  assert.equal(title, 'PMT-31: Renaming a team hides its members');
  assert.equal(data.review.rounds, 1);
  assert.ok(data.what_changed.length > 0);
  assert.deepEqual(data.files, [{ label: 'Ticket', path: 'docs/mirai/tickets/PMT-31.md' }]);
  assert.equal(Object.hasOwn(data, 'findings'), false);
  // Unit 56 (56-36, F26): the plan's code spans arrive whole (the renderer shows each as a code
  // span); 27a stripped them, and the renderer then cut spans at punctuation.
  assert.ok(data.what_changed.every((l) => ((l.match(/`/g) ?? []).length % 2) === 0), JSON.stringify(data.what_changed));
});

launchTest('27a: ship opens one MR, a second run changes nothing, an edited description is put back', async () => {
  const f = await shippable();
  const r = await f.ship();
  assert.equal(r.outcome, 'opened');
  assert.equal(r.mr.url, 'https://github.com/acme/app/pull/1');
  // 38b T7: ship's line says GitHub's word: "PR #1: <url>".
  assert.equal(shortRef(r.words, r.mr.number), 'PR #1');
  const head = f.git('rev-parse', 'HEAD');
  const branch = f.git('rev-parse', '--abbrev-ref', 'HEAD');
  assert.equal(f.bareGit('rev-parse', `refs/heads/${branch}`), head);
  const pr = f.gh.read().prs[0];
  assert.equal(pr.baseRefName, 'main');
  assert.equal(pr.headRefName, branch);
  assert.equal(pr.title, 'PMT-31: Renaming a team hides its members');
  assert.ok(pr.body.startsWith(MR_MARKER));
  assert.match(pr.body, /Review: PASS after 1 round \(MIRAI\)/);
  assert.match(pr.body, /\| AC-PMT-31\.1 \| pass \|/);
  // The CLI's environment: your gh config folder and the host, nothing else of the project's.
  assert.ok(f.gh.read().calls.every((c) => c.env.GH_CONFIG_DIR === join(f.home, '.config', 'gh') && c.env.GH_HOST === 'github.com'));
  // The journal: the push with its checked proofs, the MR with its address; status says built.
  const facts = ticketFacts(readJournal(f.store).events, 'PMT-31');
  assert.deepEqual({ mr: facts.mr, head: facts.head, proofs: facts.proofsValidAtHead, url: facts.url }, { mr: 'open', head, proofs: true, url: r.mr.url });
  const st = await tty(['status'], f.io);
  assert.match(st.out, /PMT-31\s+built\s+derived\s+MR open with valid proofs at its head\s+https:\/\/github\.com\/acme\/app\/pull\/1/);

  // Again: one MR, nothing pushed or edited.
  const again = await f.ship();
  assert.equal(again.outcome, 'unchanged');
  assert.equal(f.gh.read().prs.length, 1);
  assert.equal(f.gh.read().calls.filter((c) => c.args[1] === 'create').length, 1);

  // Someone edited MIRAI's description: put back, the same MR.
  f.gh.write((s) => {
    s.prs[0].body = 'hand-edited';
  });
  const back = await f.ship();
  assert.equal(back.outcome, 'updated');
  assert.ok(f.gh.read().prs[0].body.startsWith(MR_MARKER));
  assert.equal(f.gh.read().prs.length, 1);
});

launchTest('27a: ship refuses before anything leaves: no proofs, gh missing or logged out, the base not on the host', async () => {
  const f = await shippable({ record: false });
  await assert.rejects(f.ship(), (e) => e.code === 'no-proof');
  assert.equal(f.gh.read().calls.length, 0, 'the host isn\'t asked before the proofs pass');
  assert.equal((await f.record()).outcome, 'recorded');
  f.gh.write((s) => {
    s.loggedIn = false;
  });
  await assert.rejects(f.ship(), (e) => e.code === 'gh-auth');
  // F372: gh's own words with no connection (2.104.0): a passing fault, not a login to renew.
  f.gh.write((s) => {
    s.authErr = 'github.com\n  X Failed to log in to github.com using token (GH_TOKEN)\n  - The token in GH_TOKEN is invalid.\n  - Error: Post "https://api.github.com/graphql": dial tcp: lookup api.github.com: no such host\n';
  });
  await assert.rejects(f.ship(), (e) => e.code === 'host-transient' && /no internet/.test(e.message));
  f.gh.write((s) => {
    s.authErr = null;
    s.loggedIn = true;
  });
  // The host's main behind the branch's base: the MR would carry unpushed commits.
  const first = f.git('rev-list', '--max-parents=0', 'main');
  f.bareGit('update-ref', 'refs/heads/main', first);
  await assert.rejects(f.ship(), (e) => e.code === 'base-not-pushed');
  f.bareGit('update-ref', 'refs/heads/main', f.git('rev-parse', 'main'));
  writeFileSync(join(f.store.dir, TOOLS_FILE), JSON.stringify({ schema_version: 1 }));
  await assert.rejects(f.ship(), (e) => e.code === 'no-gh');
  assert.equal(f.gh.read().prs.length, 0);
});

launchTest('27a: a branch someone else moved, a closed MR, a merged one: refused, never forced or reopened', async () => {
  const f = await shippable();
  assert.equal((await f.ship()).outcome, 'opened');
  const branch = f.git('rev-parse', '--abbrev-ref', 'HEAD');
  const head = f.git('rev-parse', 'HEAD');
  // A commit MIRAI didn't push, on the host's branch.
  const other = f.git('commit-tree', '-p', head, '-m', 'by hand', `${head}^{tree}`);
  f.git('push', '-q', f.bare, `${other}:refs/heads/${branch}`);
  await assert.rejects(f.ship(), (e) => e.code === 'remote-moved');
  assert.equal(f.bareGit('rev-parse', `refs/heads/${branch}`), other, 'never overwritten');
  f.bareGit('update-ref', `refs/heads/${branch}`, head);
  // Closed by you: refused, recorded, not reopened.
  f.gh.write((s) => {
    s.prs[0].state = 'CLOSED';
  });
  await assert.rejects(f.ship(), (e) => e.code === 'mr-closed');
  assert.equal(ticketFacts(readJournal(f.store).events, 'PMT-31').mr, 'closed');
  assert.equal(f.gh.read().prs[0].state, 'CLOSED');
  f.gh.write((s) => {
    s.prs[0].state = 'MERGED';
  });
  await assert.rejects(f.ship(), (e) => e.code === 'mr-merged');
  assert.equal(ticketFacts(readJournal(f.store).events, 'PMT-31').mr, 'merged');
});

// F305 (58i rehearsal, SAMPLE-609, 13:24 UTC): the queue's rebase (53-22) pushed the rebased head
// to the host (journal `rebased`, new_head) but ship counted only `pushed` events as MIRAI's. After
// `mirai restart`, the new branch (from the epic tip) didn't contain that head, so ship refused
// remote-moved ("a commit MIRAI didn't push") a ticket whose QA had passed; its retry refused the
// same. A head MIRAI pushed in a rebase is MIRAI's own: replaced with a lease. A commit nobody
// recorded is still refused.
launchTest('F305: a rebased head MIRAI pushed is its own: a later ship replaces it with a lease; an unrecorded commit is still refused', async () => {
  const f = await shippable();
  assert.equal((await f.ship()).outcome, 'opened');
  const branch = f.git('rev-parse', '--abbrev-ref', 'HEAD');
  const head = f.git('rev-parse', 'HEAD');
  const rebased = f.git('commit-tree', '-p', `${head}^`, '-m', 'the rebased head', `${head}^{tree}`);
  f.git('push', '-q', f.bare, `+${rebased}:refs/heads/${branch}`);
  await assert.rejects(f.ship(), (e) => e.code === 'remote-moved', 'unrecorded: refused');
  appendEvent(f.store, { type: 'rebased', by: 'script', ticket: 'PMT-31', from_parent: head, to_parent: head, old_head: head, new_head: rebased, clean: true, patch_same: true });
  await f.ship();
  assert.equal(f.bareGit('rev-parse', `refs/heads/${branch}`), head, 'MIRAI\'s own rebased head replaced');
});

// F308 (58i rehearsal, SAMPLE-609, 14:33 UTC, after F305): the queue rebased 609 again (journal
// `rebased` seq 1618) but didn't push (the host's branch, MIRAI's 11:05 rebase push, wasn't in the
// restarted branch's history), and F305 took the latest `rebased` line as MIRAI's last push, so the
// push the host still had was a stranger's again: remote-moved, a fourth park. Every recorded push
// counts; a rebase line that didn't push (or a conflict attempt) never does.
launchTest('F308: a later rebase that didn\'t push doesn\'t hide MIRAI\'s push the host has; a head only a non-pushing rebase names is refused', async () => {
  const f = await shippable();
  assert.equal((await f.ship()).outcome, 'opened');
  const branch = f.git('rev-parse', '--abbrev-ref', 'HEAD');
  const head = f.git('rev-parse', 'HEAD');
  const commit = (m) => f.git('commit-tree', '-p', `${head}^`, '-m', m, `${head}^{tree}`);
  const pushedByRebase = commit('the rebased head MIRAI pushed');
  const notPushed = commit('a rebased head that stayed local');
  const attempt = commit('a conflict attempt');
  f.git('push', '-q', f.bare, `+${pushedByRebase}:refs/heads/${branch}`);
  appendEvent(f.store, { type: 'rebased', by: 'script', ticket: 'PMT-31', from_parent: head, to_parent: head, old_head: head, new_head: pushedByRebase, clean: true, patch_same: true, pushed: true });
  appendEvent(f.store, { type: 'rebased', by: 'script', ticket: 'PMT-31', from_parent: head, to_parent: head, old_head: head, new_head: notPushed, clean: true, patch_same: true, pushed: false });
  appendEvent(f.store, { type: 'rebased', by: 'script', ticket: 'PMT-31', from_parent: head, to_parent: head, old_head: head, new_head: attempt, clean: false, patch_same: false });
  await f.ship();
  assert.equal(f.bareGit('rev-parse', `refs/heads/${branch}`), head, 'MIRAI\'s pushed rebase head replaced');
  // A head only a non-pushing rebase (or an attempt) names isn't MIRAI's push.
  for (const other of [notPushed, attempt]) {
    f.git('push', '-q', f.bare, `+${other}:refs/heads/${branch}`);
    await assert.rejects(f.ship(), (e) => e.code === 'remote-moved', other);
  }
});

launchTest('ship after your merge: on main, the gate finds nothing to prove, the merge is still recorded, once', async () => {
  const f = await shippable();
  assert.equal((await f.ship()).outcome, 'opened');
  const branch = f.git('rev-parse', '--abbrev-ref', 'HEAD');
  // You merge the PR on the host and pull: main holds the ticket's code, and you are on main.
  f.git('switch', '-q', 'main');
  f.git('merge', '-q', '--no-ff', '-m', 'Merge pull request #1', branch);
  const mergeSha = f.git('rev-parse', 'main');
  f.gh.write((s) => {
    s.prs[0].state = 'MERGED';
    s.prs[0].mergeCommit = { oid: mergeSha };
  });
  await assert.rejects(f.ship(), (e) => e.code === 'mr-merged');
  assert.equal(ticketFacts(readJournal(f.store).events, 'PMT-31').mr, 'merged');
  assert.equal(readJournal(f.store).events.filter((e) => e.type === 'mr_merged').length, 1);
  // Unit 29a: the MR's final head and merge commit, for M1.
  const merged = readJournal(f.store).events.find((e) => e.type === 'mr_merged');
  assert.deepEqual([merged.head, merged.merge_sha, merged.schema_version], [f.gh.read().prs[0].headRefOid, mergeSha, 6]);
  const facts = ticketFacts(readJournal(f.store).events, 'PMT-31');
  assert.deepEqual([facts.finalHead, facts.mergeSha, facts.number, Boolean(facts.lastPush)], [merged.head, mergeSha, 1, true]);
  // Again: refused the same way, recorded once.
  await assert.rejects(f.ship(), (e) => e.code === 'mr-merged');
  assert.equal(readJournal(f.store).events.filter((e) => e.type === 'mr_merged').length, 1);
});

launchTest('F372: git can\'t reach the host: a push, a fetch and a read stop as a passing fault, never as a refused push', async () => {
  const f = await passed();
  const sha = f.git('rev-parse', 'main').trim();
  // Port 9 on this machine: refused at once, no network used.
  const url = 'https://127.0.0.1:9/a/b.git';
  const offline = (e) => e.code === 'host-transient' && /no internet/.test(e.message);
  assert.throws(() => pushBranch(f.root, url, 'feature/x', sha, f.env), offline);
  assert.throws(() => fetchBranch(f.root, url, 'main', f.env), offline);
  assert.throws(() => remoteHeads(f.root, url, f.env), offline);
});

launchTest('27a: pushBranch: to a bare repo by path, a lease that no longer holds is refused, bad names refused', async () => {
  const f = await passed();
  const bare = join(tempDir('push'), 'p.git');
  execFileSync('/usr/bin/git', ['init', '-q', '--bare', bare]);
  const head = f.git('rev-parse', 'HEAD');
  const main = f.git('rev-parse', 'main');
  assert.equal(pushBranch(f.root, bare, 'feature/x', main, f.env).ok, true);
  assert.equal(pushBranch(f.root, bare, 'feature/x', head, f.env, { lease: head }).ok, false, 'the branch isn\'t at the lease');
  assert.equal(pushBranch(f.root, bare, 'feature/x', head, f.env, { lease: main }).ok, true);
  assert.equal(execFileSync('/usr/bin/git', ['--git-dir', bare, 'rev-parse', 'refs/heads/feature/x']).toString().trim(), head);
  assert.throws(() => pushBranch(f.root, 'origin', 'feature/x', head, f.env), (e) => e.code === 'bad-url');
  assert.throws(() => pushBranch(f.root, 'https://u:p@github.com/a/b.git', 'feature/x', head, f.env), (e) => e.code === 'bad-url');
  assert.throws(() => pushBranch(f.root, bare, '../x', head, f.env), (e) => e.code === 'bad-branch');
  assert.throws(() => pushBranch(f.root, bare, 'feature/x', head, f.env, { helper: { command: 'gh', home: '/h', configDir: '/c', configVar: 'GH_CONFIG_DIR' } }), (e) => e.code === 'bad-helper');
});

test('51f: ship reads the ticket where you approved it, an initiative\'s folder included', () => {
  const at = (path, decision = 'accepted') => ({ type: 'approval', by: 'human', kind: 'ticket', item: 'PMT-31', decision, path });
  const nested = 'docs/mirai/slug-history/tickets/PMT-31.md';
  assert.equal(ticketFileOf([at(nested)], 'PMT-31', 'docs/mirai'), nested);
  assert.equal(ticketFileOf([], 'PMT-31', 'docs/mirai'), 'docs/mirai/tickets/PMT-31.md');
  assert.equal(ticketFileOf([at('docs/mirai/../x.md')], 'PMT-31', 'docs/mirai'), 'docs/mirai/tickets/PMT-31.md');
});

// Unit 56 (56-36, F26): MR 3's description on the pilot: code spans split at punctuation
// ("`(@storybook/addon-docs,`"), lines cut mid-word ("MemoryRouter, Toolt"), a stale "Why", and
// nothing on the change beyond the plan that Kai's handover named.
test('56-36: the MR keeps code spans whole, cuts at a word with a pointer, labels Why, and lists what went beyond the plan', () => {
  const pointer = 'the plan, `mirai show BKT-12`';
  const task = 'Register the docs and themes addons (`@storybook/addon-docs`, `@storybook/addon-themes`) in `.storybook/main.ts`, and wrap every story in the providers the app needs (MemoryRouter, Tooltip provider, the theme) so the stories render as the pages do.';
  const cut = cutLine(task, 160, pointer);
  assert.ok(cut.length <= 160, cut);
  assert.ok(cut.endsWith(`… (full text: ${pointer})`), cut);
  assert.equal((cut.match(/`/g) ?? []).length % 2, 0, `spans whole: ${cut}`);
  assert.doesNotMatch(cut, /Toolt(?!ip)/);
  assert.match(cut, /`@storybook\/addon-docs`, `@storybook\/addon-themes`/);
  // F26's own cut: at 80, "MemoryRouter, Toolt" can't happen; the cut falls between words.
  const short = cutLine('Wrap the stories in MemoryRouter, Tooltip provider and the theme', 50, pointer);
  assert.doesNotMatch(short, /Toolt(?!ip)|MemoryRo(?!uter)/, short);
  assert.equal(cutLine('short line', 300, pointer), 'short line');
  // A code span with a space in it is never split by the cut.
  assert.equal((cutLine('Run `npm run build-storybook --quiet` then `npm test` and more words here to cut', 60, 'the plan').match(/`/g) ?? []).length % 2, 0);

  // Rendered: each span whole, the comma outside it; the F26 shape never appears.
  const data = { ticket: { id: 'BKT-12', title: 'Storybook' }, why: 'There is no storybook script yet.', what_changed: [cut, 'Pin (@storybook/addon-docs, @storybook/addon-themes; both 8.x)'], review: { rounds: 1 }, followups: [], risk: { level: 'normal' }, links: [] };
  const body = renderMrDescription({ ...data, why_approved: '2026-11-17' });
  assert.match(body, /\(`@storybook\/addon-docs`, `@storybook\/addon-themes`\)/);
  assert.match(body, /Pin \(`@storybook\/addon-docs`, `@storybook\/addon-themes`;/);
  assert.ok(!body.includes('`(@storybook/addon-docs,`'), body);
  assert.match(body, /## Why\n\nFrom the ticket as approved on 2026-11-17:\n\nThere is no storybook script yet\./);
  assert.match(renderMrDescription(data), /## Why\n\nFrom the ticket:\n\n/);

  // Beyond the plan: a file outside the Code map (review-mr's flag), a file the plan only reads,
  // and the handover's beyond_plan lines.
  const plan = '# p\n\n## Code map\n\n| Path | Symbols | Change |\n|---|---|---|\n| `frontend/package.json` | scripts | change |\n| `frontend/src/App.tsx` | App | read |\n';
  const beyond = beyondPlanOf({ files: ['frontend/package.json', 'frontend/.storybook/main.ts', 'frontend/src/App.tsx'], planText: plan, notes: ['Added viteFinal in .storybook/main.ts: the app\'s path aliases need it.'] });
  assert.deepEqual(beyond, { files: [{ path: 'frontend/.storybook/main.ts', flag: 'not in the plan\'s Code map' }, { path: 'frontend/src/App.tsx', flag: 'the plan only reads it' }], notes: ['Added viteFinal in .storybook/main.ts: the app\'s path aliases need it.'] });
  assert.equal(beyondPlanOf({ files: ['frontend/package.json'], planText: plan, notes: [] }), null);
  const withBeyond = renderMrDescription({ ...data, beyond_plan: beyond });
  assert.match(withBeyond, /Beyond the plan \(changes the approved plan didn't list\):\n\n- `frontend\/\.storybook\/main\.ts`: not in the plan's Code map\n- `frontend\/src\/App\.tsx`: the plan only reads it\n- From the developer's handover: Added viteFinal/);
  assert.doesNotMatch(body, /Beyond the plan/);
  // The day the ticket was approved: its own approval, or its epic's that lists its file.
  const events = [
    { type: 'approval', by: 'human', kind: 'epic', decision: 'accepted', ts: '2026-11-10T09:00:00.000Z', files: [{ path: 'docs/mirai/sb/tickets/BKT-12.md' }] },
    { type: 'approval', by: 'human', kind: 'ticket', item: 'BKT-13', decision: 'accepted', ts: '2026-11-12T09:00:00.000Z' },
  ];
  assert.equal(ticketApprovedOn(events, 'BKT-12', 'docs/mirai/sb/tickets/BKT-12.md'), '2026-11-10');
  assert.equal(ticketApprovedOn(events, 'BKT-13', 'docs/mirai/tickets/BKT-13.md'), '2026-11-12');
  assert.equal(ticketApprovedOn(events, 'BKT-14', 'docs/mirai/tickets/BKT-14.md'), null);
});
