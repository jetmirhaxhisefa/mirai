import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { MR_MARKER, renderMrDescription } from '../../src/reports/render.js';
import { GLAB_MIN, glabConfigDir, glabTls, glabVersion, olderThan, openRetry, projectPath } from '../../src/ship/gitlab.js';
import { cleanTitle, hostConfig, hostFor, TOOLS_FILE } from '../../src/ship/host.js';
import { shipTicket } from '../../src/ship/ship.js';
import { pushBranch } from '../../src/store/git.js';
import { readJournal, ticketFacts } from '../../src/store/journal.js';
import { passed } from '../proofs/fixture.js';
import { tempDir } from '../tests/run-fixture.js';
import { needsTest } from '../helpers/needs.js';
import { shortRef } from '../../src/ship/words.js';
import { fakeGlab, stackedBare } from '../helpers/fake-hosts.js';

// Unit 30a: tests of macOS-only code, left out (and listed) where it can't run.
const launchTest = needsTest('macos', 'an agent launch: its scratch folder is macOS\'s /private/tmp (src/launch/strict.js; P01)');

// Unit 27b: the GitLab host. No network: a stand-in `glab` plays GitLab's API (branches from a
// local bare repo, merge requests in a JSON file); the push goes to that bare repo by path.

const REMOTE = 'https://gitlab.com/acme/sub/app.git';

function standInGlab(bare, { version = '1.130.0' } = {}) {
  const dir = tempDir('glab');
  const state = join(dir, 'state.json');
  writeFileSync(state, JSON.stringify({ mrs: [], calls: [], loggedIn: true, version }));
  const path = join(dir, 'glab');
  writeFileSync(path, `#!${process.execPath}
const fs = require('fs');
const { execFileSync } = require('child_process');
const S = ${JSON.stringify(state)};
const s = JSON.parse(fs.readFileSync(S, 'utf8'));
const a = process.argv.slice(2);
const e = process.env;
s.calls.push({ args: a, env: { GLAB_CONFIG_DIR: e.GLAB_CONFIG_DIR, GITLAB_HOST: e.GITLAB_HOST, GLAB_CHECK_UPDATE: e.GLAB_CHECK_UPDATE, GLAB_SEND_TELEMETRY: e.GLAB_SEND_TELEMETRY, GLAB_SHOW_WHATS_NEW: e.GLAB_SHOW_WHATS_NEW, GITLAB_TOKEN: e.GITLAB_TOKEN, HOME: e.HOME } });
const save = () => fs.writeFileSync(S, JSON.stringify(s));
const opt = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
const tip = (b) => { try { return execFileSync('/usr/bin/git', ['--git-dir', ${JSON.stringify(bare)}, 'rev-parse', '--verify', '-q', 'refs/heads/' + b]).toString().trim(); } catch { return null; } };
const out = (v) => { save(); process.stdout.write(JSON.stringify(v)); process.exit(0); };
const notFound = (what) => { save(); process.stdout.write(JSON.stringify({ message: '404 ' + what + ' Not Found' })); process.stderr.write('glab: 404 ' + what + ' Not Found (HTTP 404)\\n'); process.exit(1); };
if (a[0] === '--version') { save(); process.stdout.write('glab ' + s.version + ' (abc)\\n'); process.exit(0); }
if (a[0] === 'auth') { save(); if (s.authErr) process.stderr.write(s.authErr); process.exit(s.loggedIn ? 0 : 1); }
if (a[0] === 'api') {
  const method = opt('--method');
  const p = a.at(-1);
  const m = /^projects\\/([^/]+)\\/(.*)$/.exec(p);
  if (!m || m[1] !== 'acme%2Fsub%2Fapp') notFound('Project');
  const rest = m[2];
  const body = opt('--input') ? JSON.parse(fs.readFileSync(opt('--input'), 'utf8')) : null;
  const b = /^repository\\/branches\\/([^?]+)$/.exec(rest);
  if (b && method === 'GET') { const sha = tip(decodeURIComponent(b[1])); if (!sha) notFound('Branch'); out({ name: decodeURIComponent(b[1]), commit: { id: sha } }); }
  if (rest.startsWith('merge_requests?') && method === 'GET') { const q = new URLSearchParams(rest.split('?')[1]); out(s.mrs.filter((x) => x.source_branch === q.get('source_branch'))); }
  if (rest === 'merge_requests' && method === 'POST') {
    if (s.lateBranch > 0) { s.lateBranch -= 1; save(); process.stdout.write(JSON.stringify({ message: { source_branch: ['does not exist'] } })); process.stderr.write('glab: map[message:map[source_branch:[does not exist]]]\\n'); process.exit(1); }
    const iid = s.mrs.length + 1;
    const mr = { iid, state: 'opened', web_url: 'https://gitlab.com/acme/sub/app/-/merge_requests/' + iid, title: body.title, description: body.description, source_branch: body.source_branch, target_branch: body.target_branch, sha: tip(body.source_branch) };
    s.mrs.push(mr); out(mr);
  }
  const u = /^merge_requests\\/(\\d+)$/.exec(rest);
  if (u && method === 'PUT') { const mr = s.mrs.find((x) => x.iid === Number(u[1])); mr.title = body.title; mr.description = body.description; out(mr); }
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

async function shippable({ version } = {}) {
  const f = await passed();
  assert.equal((await f.record()).outcome, 'recorded');
  const bare = join(tempDir('host'), 'app.git');
  execFileSync('/usr/bin/git', ['init', '-q', '--bare', bare]);
  f.git('push', '-q', bare, 'main');
  const glab = standInGlab(bare, { version });
  writeFileSync(join(f.store.dir, TOOLS_FILE), JSON.stringify({ schema_version: 1, gitlab: glab.path }));
  const env = { ...f.env, GITLAB_TOKEN: 'glpat-from-the-project-env' };
  const hostOf = (a) => {
    const h = hostFor({ ...a, remoteUrl: REMOTE });
    return Object.defineProperties({ ...h, pushUrl: bare }, { ca: { get: () => h.ca } });
  };
  const ship = () => shipTicket({ cwd: f.root, env, ticket: 'PMT-31', hostOf });
  const bareGit = (...a) => execFileSync('/usr/bin/git', ['--git-dir', bare, ...a]).toString().trim();
  return { ...f, bare, glab, ship, bareGit };
}

test('27b: the GitLab host from config: cloud, self-hosted on its own address, a port or a path refused', () => {
  assert.deepEqual(hostConfig({ git: {} }, REMOTE), { name: 'gitlab', hostUrl: 'https://gitlab.com', repo: 'acme/sub/app' });
  assert.deepEqual(hostConfig({ git: { host: 'gitlab', host_url: 'https://gitlab.acme.com' } }, 'git@gitlab.acme.com:team/app.git'), { name: 'gitlab', hostUrl: 'https://gitlab.acme.com', repo: 'team/app' });
  assert.throws(() => hostConfig({ git: { host: 'gitlab', host_url: 'https://git.acme.com:8443' } }, 'https://git.acme.com:8443/team/app.git'), (e) => e.code === 'host-unsupported');
  assert.throws(() => hostConfig({ git: { host: 'gitlab', host_url: 'https://acme.com/gitlab' } }, 'https://acme.com/gitlab/team/app.git'), (e) => e.code === 'host-unsupported');
  assert.throws(() => hostConfig({ git: {} }, 'https://gitlab.acme.com/team/app.git'), (e) => e.code === 'no-host');
  assert.equal(projectPath('group/sub/repo'), 'group%2Fsub%2Frepo');
  assert.equal(olderThan([1, 124, 9], GLAB_MIN), true);
  assert.equal(olderThan([1, 125, 0], GLAB_MIN), false);
  assert.equal(olderThan([2, 0, 0], GLAB_MIN), false);
});

test('27b: glab\'s config folder is found as glab finds it; ca_cert and skip_tls_verify are read per host', () => {
  const home = tempDir('home');
  assert.equal(glabConfigDir({}, home, 'darwin'), join(home, 'Library', 'Application Support', 'glab-cli'));
  assert.equal(glabConfigDir({}, home, 'linux'), join(home, '.config', 'glab-cli'));
  assert.equal(glabConfigDir({ XDG_CONFIG_HOME: '/x' }, home, 'darwin'), '/x/glab-cli');
  assert.equal(glabConfigDir({ GLAB_CONFIG_DIR: '/g' }, home, 'darwin'), '/g');
  mkdirSync(join(home, '.config', 'glab-cli'), { recursive: true });
  assert.equal(glabConfigDir({}, home, 'darwin'), join(home, 'Library', 'Application Support', 'glab-cli'), 'an empty legacy folder isn\'t used (glab doesn\'t either)');
  writeFileSync(join(home, '.config', 'glab-cli', 'config.yml'), 'hosts:\n');
  assert.equal(glabConfigDir({}, home, 'darwin'), join(home, '.config', 'glab-cli'));

  const dir = tempDir('glabcfg');
  writeFileSync(join(dir, 'config.yml'), [
    '# glab config', 'ca_cert: /top/level/ignored.pem', 'hosts:', '    gitlab.com:', '        api_host: gitlab.com', '        ca_cert:', '        skip_tls_verify:',
    '    gitlab.acme.com:', '        ca_cert: "/etc/acme/ca.pem" # the company CA', '        skip_tls_verify: false', '    lax.acme.com:', '        skip_tls_verify: true', 'telemetry: false', '',
  ].join('\n'));
  assert.deepEqual(glabTls(dir, 'gitlab.com'), { caCert: null, skipTls: false });
  assert.deepEqual(glabTls(dir, 'gitlab.acme.com'), { caCert: '/etc/acme/ca.pem', skipTls: false });
  assert.deepEqual(glabTls(dir, 'lax.acme.com'), { caCert: null, skipTls: true });
  assert.deepEqual(glabTls(dir, 'other.example'), { caCert: null, skipTls: false });
  assert.deepEqual(glabTls(tempDir('none'), 'gitlab.com'), { caCert: null, skipTls: false });
});

launchTest('27b: ship on GitLab opens one MR through the API, a rerun changes nothing, an edit is put back', async () => {
  const f = await shippable();
  const r = await f.ship();
  assert.equal(r.outcome, 'opened');
  assert.equal(r.mr.url, 'https://gitlab.com/acme/sub/app/-/merge_requests/1');
  // 38b T7: GitLab's word: "MR !1: <url>".
  assert.equal(shortRef(r.words, r.mr.number), 'MR !1');
  const head = f.git('rev-parse', 'HEAD');
  const branch = f.git('rev-parse', '--abbrev-ref', 'HEAD');
  assert.equal(f.bareGit('rev-parse', `refs/heads/${branch}`), head);
  const mr = f.glab.read().mrs[0];
  assert.deepEqual({ source: mr.source_branch, target: mr.target_branch, title: mr.title }, { source: branch, target: 'main', title: 'PMT-31: Renaming a team hides its members' });
  assert.ok(mr.description.startsWith(MR_MARKER));
  assert.match(mr.description, /Review: PASS after 1 round \(MIRAI\)/);
  const calls = f.glab.read().calls;
  // Only --version, auth status and api: never `mr`, never anything that downloads or pushes.
  assert.ok(calls.every((c) => ['--version', 'auth', 'api'].includes(c.args[0])), JSON.stringify(calls.map((c) => c.args[0])));
  // glab's environment: its config folder as glab finds it, the host, quiet, no project token.
  for (const c of calls) {
    assert.equal(c.env.GLAB_CONFIG_DIR, glabConfigDir({}, f.home));
    assert.equal(c.env.GITLAB_HOST, 'https://gitlab.com');
    assert.deepEqual([c.env.GLAB_CHECK_UPDATE, c.env.GLAB_SEND_TELEMETRY, c.env.GLAB_SHOW_WHATS_NEW], ['false', 'false', 'false']);
    assert.equal(c.env.GITLAB_TOKEN, undefined);
  }
  assert.ok(calls.some((c) => c.args.at(-1).startsWith('projects/acme%2Fsub%2Fapp/repository/branches/')));
  const facts = ticketFacts(readJournal(f.store).events, 'PMT-31');
  assert.deepEqual({ mr: facts.mr, url: facts.url, proofs: facts.proofsValidAtHead }, { mr: 'open', url: r.mr.url, proofs: true });

  assert.equal((await f.ship()).outcome, 'unchanged');
  assert.equal(f.glab.read().mrs.length, 1);
  f.glab.write((s) => {
    s.mrs[0].description = 'edited on GitLab';
  });
  assert.equal((await f.ship()).outcome, 'updated');
  assert.ok(f.glab.read().mrs[0].description.startsWith(MR_MARKER));
  assert.equal(f.glab.read().mrs.length, 1);
});

launchTest('27b: a branch GitLab hasn\'t registered yet: the MR is tried again, then given up on', async () => {
  const saved = openRetry.delaysMs;
  openRetry.delaysMs = [10, 10, 10];
  try {
    const f = await shippable();
    f.glab.write((s) => {
      s.lateBranch = 2;
    });
    assert.equal((await f.ship()).outcome, 'opened');
    const posts = f.glab.read().calls.filter((c) => c.args.includes('POST'));
    assert.equal(posts.length, 3, 'two refusals, then made');
    assert.equal(f.glab.read().mrs.length, 1);

    const g = await shippable();
    g.glab.write((s) => {
      s.lateBranch = 99;
    });
    await assert.rejects(g.ship(), (e) => e.code === 'host-failed' && /does not exist/.test(e.message));
    assert.equal(g.glab.read().calls.filter((c) => c.args.includes('POST')).length, 4, 'once, then three more');
    assert.equal(g.glab.read().mrs.length, 0);
  } finally {
    openRetry.delaysMs = saved;
  }
});

launchTest('27b: refusals: an old glab, logged out, skip_tls_verify, a bad ca_cert, locked, closed, merged, a moved branch', async () => {
  const f = await shippable({ version: '1.120.0' });
  await assert.rejects(f.ship(), (e) => e.code === 'glab-old');
  f.glab.write((s) => {
    s.version = '1.125.0';
    s.loggedIn = false;
  });
  await assert.rejects(f.ship(), (e) => e.code === 'glab-auth');
  // F372: glab's own words with no connection.
  f.glab.write((s) => {
    s.authErr = 'gitlab.com\n  x gitlab.com: API call failed: Get "https://gitlab.com/api/v4/user": dial tcp: lookup gitlab.com: no such host\n';
  });
  await assert.rejects(f.ship(), (e) => e.code === 'host-transient' && /no internet/.test(e.message));
  f.glab.write((s) => {
    s.authErr = null;
    s.loggedIn = true;
  });
  const cfg = glabConfigDir({}, f.home);
  mkdirSync(cfg, { recursive: true });
  writeFileSync(join(cfg, 'config.yml'), 'hosts:\n  gitlab.com:\n    skip_tls_verify: true\n');
  await assert.rejects(f.ship(), (e) => e.code === 'tls-off');
  writeFileSync(join(cfg, 'config.yml'), 'hosts:\n  gitlab.com:\n    ca_cert: relative/ca.pem\n');
  await assert.rejects(f.ship(), (e) => e.code === 'bad-ca');
  writeFileSync(join(cfg, 'config.yml'), 'hosts:\n  gitlab.com:\n    ca_cert: /nowhere/ca.pem\n');
  await assert.rejects(f.ship(), (e) => e.code === 'bad-ca');
  assert.equal(f.glab.read().mrs.length, 0, 'nothing opened before the refusals clear');
  writeFileSync(join(cfg, 'config.yml'), 'hosts:\n  gitlab.com:\n    ca_cert: /etc/ssl/cert.pem\n');
  assert.equal((await f.ship()).outcome, 'opened');

  const branch = f.git('rev-parse', '--abbrev-ref', 'HEAD');
  const head = f.git('rev-parse', 'HEAD');
  const other = f.git('commit-tree', '-p', head, '-m', 'by hand', `${head}^{tree}`);
  f.git('push', '-q', f.bare, `${other}:refs/heads/${branch}`);
  await assert.rejects(f.ship(), (e) => e.code === 'remote-moved');
  f.bareGit('update-ref', `refs/heads/${branch}`, head);
  for (const [state, code, mr] of [['locked', 'mr-locked', 'open'], ['closed', 'mr-closed', 'closed'], ['merged', 'mr-merged', 'merged']]) {
    f.glab.write((s) => {
      s.mrs[0].state = state;
    });
    await assert.rejects(f.ship(), (e) => e.code === code);
    assert.equal(ticketFacts(readJournal(f.store).events, 'PMT-31').mr, mr);
  }
  assert.equal(f.glab.read().mrs.length, 1, 'never reopened, never a second MR');
});

test('27b: init reads glab\'s version though glab makes its config folder even for --version; nothing of yours touched', () => {
  const dir = tempDir('glabver');
  const cli = join(dir, 'glab');
  const seen = join(dir, 'seen');
  // As the real glab: no config folder it can make → exit 2.
  writeFileSync(cli, `#!/bin/sh\ncfg="\${GLAB_CONFIG_DIR:-$HOME/Library/Application Support/glab-cli}"\nmkdir -p "$cfg" 2>/dev/null || exit 2\nprintf '%s\\n' "$cfg" > ${JSON.stringify(seen)}\necho "glab 1.130.0 (abc)"\n`, { mode: 0o755 });
  assert.deepEqual(glabVersion(cli), [1, 130, 0]);
  const cfg = readFileSync(seen, 'utf8').trim();
  assert.ok(!cfg.startsWith(process.env.HOME), `a throwaway folder, not yours: ${cfg}`);
  assert.equal(existsSync(cfg), false, 'removed after');
});

launchTest('27b: the push names glab as the only helper, with its folder and quiet switches, and the CA file', async () => {
  const f = await passed();
  const bare = join(tempDir('push'), 'p.git');
  execFileSync('/usr/bin/git', ['init', '-q', '--bare', bare]);
  const main = f.git('rev-parse', 'main');
  const helper = { command: '/usr/local/bin/glab', home: '/Users/me', configDir: '/Users/me/Library/Application Support/glab-cli', configVar: 'GLAB_CONFIG_DIR', vars: { GLAB_CHECK_UPDATE: 'false' } };
  assert.equal(pushBranch(f.root, bare, 'feature/x', main, f.env, { helper, ca: '/etc/ssl/cert.pem' }).ok, true);
  assert.throws(() => pushBranch(f.root, bare, 'feature/y', main, f.env, { ca: 'rel/ca.pem' }), (e) => e.code === 'bad-ca');
  assert.throws(() => pushBranch(f.root, bare, 'feature/y', main, f.env, { helper: { ...helper, vars: { GLAB_CHECK_UPDATE: 'x; rm -rf /' } } }), (e) => e.code === 'bad-helper');
  assert.throws(() => pushBranch(f.root, bare, 'feature/y', main, f.env, { helper: { ...helper, vars: { 'A=B C': 'x' } } }), (e) => e.code === 'bad-helper');
});

test('27b: GitLab\'s markdown: quick actions and every reference form come out inert; draft markers leave the title', () => {
  const hazards = ['/close', '/merge', '/approve', '/assign @all', '@all', '#1', '!1', '~bug', '%v1', '&1', '$1', '^alert#1', '*iteration:1', '[[_TOC_]]', '[TOC]', '[issue:1]', 'GL-1'];
  const text = hazards.join(' ');
  const data = {
    ticket: { id: 'PMT-1', title: text }, why: text, what_changed: hazards, review: { rounds: 1 }, followups: [...hazards.slice(0, 9), hazards.slice(9).join(' ')],
    risk: { level: 'high', reason: text }, links: [], files: [{ label: 'Ticket', path: 'docs/mirai/tickets/PMT-1.md' }],
  };
  let body;
  try {
    body = renderMrDescription(data, { host: 'gitlab', root: '/r', home: '/h' });
  } catch (err) {
    assert.fail(`render: ${err.message} ${JSON.stringify(err.problems ?? [])}`);
  }
  for (const line of body.split('\n').filter((l) => l !== MR_MARKER)) {
    assert.doesNotMatch(line, /^\//, `a quick action at a line's start: ${line}`);
    // Outside code spans, no reference prefix survives unescaped.
    const outside = line.replace(/(`+)[\s\S]*?\1/g, '');
    assert.doesNotMatch(outside, /(^|[^\\])[@#!~%&$^][A-Za-z0-9_[]/, `a live reference: ${line}`);
    assert.doesNotMatch(outside, /\[\[?_?TOC|\[issue:|\*iteration:/i, `a live reference: ${line}`);
  }
  for (const t of ['Draft: x', '[Draft] x', '(draft) x', 'WIP: x', 'draft: [WIP] x']) assert.equal(cleanTitle(t), 'x', t);
  assert.equal(cleanTitle('PMT-1: Draft: notes'), 'PMT-1: Draft: notes', 'only a leading marker');
});

// Unit 53 (53-39): the GitLab host's verbs for epics and stacks, over the shared stand-in glab
// (test/helpers/fake-hosts.js: project acme/app). No network, no Docker, nothing macOS-only.
function gitlab() {
  const repo = stackedBare();
  const glab = fakeGlab(repo.bare);
  const store = { dir: tempDir('store') };
  writeFileSync(join(store.dir, TOOLS_FILE), JSON.stringify({ schema_version: 1, gitlab: glab.path }));
  const home = tempDir('home');
  const host = hostFor({ config: { git: {} }, remoteUrl: 'https://gitlab.com/acme/app.git', store, env: { HOME: home, GLAB_CONFIG_DIR: join(home, 'glab-personal') } });
  const calls = () => glab.read().calls.map((c) => c.args);
  const method = (a) => a[a.indexOf('--method') + 1];
  return { ...repo, glab, host, calls, method, home };
}
const MRS = 'projects/acme%2Fapp/merge_requests';

test('53-39 GitLab: openMr without draft is the call it always was; a draft gets GitLab\'s Draft: prefix after cleaning', () => {
  const f = gitlab();
  assert.deepEqual(f.host.openMr({ base: 'main', head: 'feature/A', title: 'PMT-1: A', body: 'body A' }), { number: 1, url: 'https://gitlab.com/acme/app/-/merge_requests/1' });
  assert.equal(f.glab.read().mrs[0].title, 'PMT-1: A');
  assert.equal(f.host.openMr({ base: 'feature/A', head: 'feature/B', title: 'WIP: PMT-2: B', body: 'body B', draft: true }).number, 2);
  const post = f.calls().filter((a) => f.method(a) === 'POST');
  assert.equal(post.length, 2);
  assert.ok(post.every((a) => a.at(-1) === MRS && a.includes('--input') && !a.includes('body B')));
  assert.equal(f.glab.read().mrs[1].title, 'Draft: PMT-2: B');
  const st = f.host.mrState(2);
  assert.deepEqual({ base: st.base, draft: st.draft, mergeable: st.mergeable, why: st.why }, { base: 'feature/A', draft: true, mergeable: false, why: 'it\'s a draft' });
  assert.deepEqual({ base: f.host.mrState(1).base, draft: f.host.mrState(1).draft }, { base: 'main', draft: false });
  assert.equal(f.host.findMr('feature/B').base, 'feature/A');
  // Only the GLAB_CONFIG_DIR given, every call.
  assert.ok(f.glab.read().calls.every((c) => c.env.GLAB_CONFIG_DIR === join(f.home, 'glab-personal')));
});

test('53-39 GitLab: setDraft reads the MR, then PUTs the title with or without Draft:; none when already so', () => {
  const f = gitlab();
  f.host.openMr({ base: 'main', head: 'feature/A', title: 'PMT-1: A', body: 'b', draft: true });
  let n = f.calls().length;
  f.host.setDraft(1, true);
  assert.deepEqual(f.calls().slice(n).map(f.method), ['GET'], 'already a draft: a read, no write');
  f.host.setDraft(1, false);
  const put = f.calls().slice(n).filter((a) => f.method(a) === 'PUT');
  assert.equal(put.length, 1);
  assert.equal(put[0].at(-1), `${MRS}/1`);
  assert.equal(f.glab.read().mrs[0].title, 'PMT-1: A');
  assert.equal(f.glab.read().mrs[0].description, 'b', 'the description untouched');
  assert.equal(f.host.mrState(1).draft, false);
  n = f.calls().length;
  f.host.setDraft(1, false);
  assert.deepEqual(f.calls().slice(n).map(f.method), ['GET']);
  f.host.setDraft(1, true);
  assert.equal(f.glab.read().mrs[0].title, 'Draft: PMT-1: A');
  assert.throws(() => f.host.setDraft(9, true), (e) => e.code === 'no-mr');
});

test('53-39 GitLab: retarget reads the target first: equal → no PUT; else one PUT of target_branch', () => {
  const f = gitlab();
  f.host.openMr({ base: 'feature/A', head: 'feature/B', title: 'PMT-2: B', body: 'b' });
  let n = f.calls().length;
  assert.deepEqual(f.host.retarget(1, 'feature/A'), { changed: false, from: 'feature/A' });
  assert.deepEqual(f.calls().slice(n).map(f.method), ['GET']);
  n = f.calls().length;
  assert.deepEqual(f.host.retarget(1, 'main'), { changed: true, from: 'feature/A' });
  assert.deepEqual(f.calls().slice(n).map((a) => [f.method(a), a.at(-1)]), [['GET', `${MRS}/1`], ['PUT', `${MRS}/1`]]);
  assert.equal(f.glab.read().mrs[0].target_branch, 'main');
  assert.equal(f.glab.read().mrs[0].title, 'PMT-2: B', 'the title untouched');
});

test('53-38/53-39 GitLab: mergeMr with a base mismatch is refused before any merge call; with the right base it merges', () => {
  const f = gitlab();
  f.host.openMr({ base: 'feature/A', head: 'feature/B', title: 'PMT-2: B', body: 'b' });
  assert.throws(() => f.host.mergeMr(1, { head: f.sha['feature/B'], base: 'main' }), (e) => e.code === 'mr-base-mismatch' && e.message === '!1 targets feature/A, not main: MIRAI merges it only into main');
  assert.equal(f.calls().filter((a) => /\/merge$/.test(a.at(-1))).length, 0, 'no merge API call');
  assert.equal(f.git('rev-parse', 'refs/heads/main'), f.sha.main);
  f.host.retarget(1, 'main');
  const { mergeSha } = f.host.mergeMr(1, { head: f.sha['feature/B'], base: 'main' });
  assert.equal(f.git('rev-parse', 'refs/heads/main'), mergeSha);
  // Without a base: the merge call alone, as before 53.
  const g = gitlab();
  g.host.openMr({ base: 'feature/A', head: 'feature/B', title: 'PMT-2: B', body: 'b' });
  const n = g.calls().length;
  g.host.mergeMr(1, { head: g.sha['feature/B'] });
  assert.deepEqual(g.calls().slice(n).map((a) => [g.method(a), a.at(-1)]), [['PUT', `${MRS}/1/merge`]]);
});

test('53-39 GitLab: comment POSTs a note through --input; deleteBranch removes it, gone is fine', () => {
  const f = gitlab();
  f.host.openMr({ base: 'main', head: 'feature/A', title: 'PMT-1: A', body: 'b' });
  f.host.comment(1, 'restarted from a clean branch; the next MR replaces this one');
  const c = f.calls().at(-1);
  assert.deepEqual([f.method(c), c.at(-1)], ['POST', `${MRS}/1/notes`]);
  assert.ok(c.includes('--input') && !c.some((x) => /restarted/.test(x)));
  assert.deepEqual(f.glab.read().mrs[0].notes, ['restarted from a clean branch; the next MR replaces this one']);
  f.host.deleteBranch('feature/A');
  assert.equal(f.host.branchTip('feature/A'), null);
  assert.deepEqual(f.glab.read().deleted, ['feature/A']);
  f.host.deleteBranch('feature/A');
});

test('53-39 GitLab stand-in: squash: true is one commit on the target with the head\'s tree', () => {
  const f = gitlab();
  f.host.openMr({ base: 'main', head: 'feature/B', title: 'PMT-2: B', body: 'b' });
  const input = join(tempDir('in'), 'body.json');
  writeFileSync(input, JSON.stringify({ sha: f.sha['feature/B'], squash: true }));
  const out = JSON.parse(execFileSync(f.glab.path, ['api', '--method', 'PUT', '--input', input, `${MRS}/1/merge`], { encoding: 'utf8' }));
  assert.equal(out.state, 'merged');
  assert.equal(out.squash_commit_sha, out.merge_commit_sha);
  assert.deepEqual(f.git('rev-list', '--parents', '-n', '1', out.merge_commit_sha).split(' ').slice(1), [f.sha.main]);
  assert.equal(f.git('rev-parse', `${out.merge_commit_sha}^{tree}`), f.git('rev-parse', `${f.sha['feature/B']}^{tree}`));
  assert.equal(f.git('rev-parse', 'refs/heads/main'), out.merge_commit_sha);
});

// Unit 54 (54-23, 54-51, 54-53, 54-58): the MR pipeline's mirai-verify job; skipped is no CI.
test('54-23 GitLab: a skipped or manual pipeline is none, not passed; a green pipeline without a mirai-verify job → verify none', () => {
  const f = gitlab();
  f.host.openMr({ base: 'main', head: 'feature/A', title: 'PMT-1: A', body: 'b' });
  f.glab.write((s) => { s.pipeline = 'skipped'; });
  let st = f.host.mrState(1);
  assert.deepEqual([st.ci.state, st.verify.state], ['none', 'none']);
  f.glab.write((s) => { s.pipeline = 'manual'; });
  assert.equal(f.host.mrState(1).ci.state, 'none');
  f.glab.write((s) => { s.pipeline = 'success'; s.jobs = { 7: [{ id: 70, name: 'tests', status: 'success' }] }; });
  st = f.host.mrState(1);
  assert.deepEqual([st.ci.state, st.verify.state], ['passed', 'none']);
});

test('54-58 GitLab: branch + MR pipelines for the head → the MR pipeline\'s mirai-verify job, with its trace marks', () => {
  const f = gitlab();
  f.host.openMr({ base: 'main', head: 'feature/A', title: 'PMT-1: A', body: 'b' });
  const head = f.sha['feature/A'];
  f.glab.write((s) => {
    s.pipeline = 'success';
    s.pipelines = [{ id: 20, sha: head, source: 'push', status: 'success' }, { id: 21, sha: head, source: 'merge_request_event', status: 'failed' }];
    s.jobs = { 20: [{ id: 200, name: 'mirai-verify', status: 'success' }], 21: [{ id: 210, name: 'mirai-verify', status: 'failed', failure_reason: 'script_failure' }] };
    s.traces = { 210: `mirai-verify: red stale SAMPLE-1: a commit after the proofs\nmirai-verify result: ${JSON.stringify({ base: 'a'.repeat(40), head, verifier: '0.4.9' })}\n` };
  });
  const st = f.host.mrState(1);
  assert.deepEqual([st.verify.state, st.verify.rule, st.verify.result.head, st.ci.state], ['red', 'stale', head, 'failed']);
  assert.ok(f.calls().some((a) => a.at(-1) === 'projects/acme%2Fapp/jobs/210/trace'));
  // Runner trouble → host-error; the failed pipeline then isn't red either (54-51).
  f.glab.write((s) => { s.jobs[21][0].failure_reason = 'runner_system_failure'; s.traces = {}; });
  const h = f.host.mrState(1);
  assert.deepEqual([h.verify.state, h.verify.reason, h.ci.state], ['host-error', 'runner_system_failure', 'none']);
});

test('54-53 GitLab: merge method and forced squash → the one setting; merge commits → fine', async () => {
  const { mergeMethodProblem } = await import('../../src/ship/verify-check.js');
  const f = gitlab();
  const at = (settings) => {
    f.glab.write((s) => { s.api = { '': settings }; });
    return mergeMethodProblem(f.host);
  };
  assert.equal(at({ merge_method: 'ff' }).why, 'MIRAI merges with merge commits: Settings → Merge requests → Merge method: "Merge commit"');
  assert.equal(at({ merge_method: 'rebase_merge' }).setting, 'Settings → Merge requests → Merge method: "Merge commit"');
  assert.match(at({ merge_method: 'merge', squash_option: 'always' }).why, /Squash commits when merging/);
  assert.equal(at({ merge_method: 'merge', squash_option: 'default_off' }), null);
});

test('54-21/54-26 GitLab: gateFacts reads settings, variables (names and protected only), the job-token push, the CI files; read-only', () => {
  const f = gitlab();
  f.glab.write((s) => {
    s.api = {
      '': { visibility: 'private', default_branch: 'main', only_allow_merge_if_pipeline_succeeds: true, allow_merge_on_skipped_pipeline: false, ci_config_path: '', merge_method: 'merge', squash_option: 'default_off', ci_push_repository_for_job_token_allowed: true },
      'variables?per_page=100': [{ key: 'DEPLOY_TOKEN', value: 'hunter2', protected: false }, { key: 'X', value: 'y', protected: true }],
      'repository/files/.gitlab-ci.yml/raw?ref=main': 'include:\n  - local: .mirai/ci/gitlab-verify.yml\n',
    };
  });
  const g = f.host.gateFacts({ integration: 'main' });
  // R5: the CI files are read on the integration branch (an MR pipeline runs its source branch's config).
  f.glab.write((s) => { s.api['repository/files/.gitlab-ci.yml/raw?ref=mirai%2Fpilot'] = 'include:\n  - local: .mirai/ci/gitlab-verify.yml\n'; s.api['repository/files/.gitlab-ci.yml/raw?ref=main'] = 'stages: [build]\n'; });
  assert.match(f.host.gateFacts({ integration: 'mirai/pilot' }).ciFile, /gitlab-verify\.yml/);
  assert.deepEqual(g.variables, [{ key: 'DEPLOY_TOKEN', protected: false }, { key: 'X', protected: true }]);
  assert.ok(!JSON.stringify(g).includes('hunter2'), 'never a value');
  assert.deepEqual([g.settings.only_allow_merge_if_pipeline_succeeds, g.settings.ci_config_path, g.jobTokenPush, g.defaultBranch], [true, null, true, 'main']);
  assert.match(g.ciFile, /gitlab-verify\.yml/);
  assert.equal(g.verifyFile, null);
  assert.deepEqual(f.calls().filter((a) => a[0] === 'api' && f.method(a) !== 'GET'), []);
});

test('58j (F326): mrState names the merge commit once it is merged, and none before', () => {
  const f = gitlab();
  f.host.openMr({ base: 'main', head: 'feature/A', title: 'PMT-1: A', body: 'a' });
  assert.equal(f.host.mrState(1).mergeSha, undefined);
  const { mergeSha } = f.host.mergeMr(1, { head: f.sha['feature/A'], base: 'main' });
  assert.match(mergeSha, /^[0-9a-f]{40}$/);
  assert.equal(f.host.mrState(1).mergeSha, mergeSha);
});
