import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempDir } from '../tests/run-fixture.js';

// Unit 38: stand-in `gh` and `glab` for the docs merge request (T4–T6, T8), as 27a/27b/29d's tests
// use them. No network: the host's git is a local bare repo (its branches), merge requests live in
// a JSON file, and a merge really merges in the bare repo, pinned to the head (another sha is
// refused, as GitHub's 409 and GitLab's "SHA does not match"). Every call is recorded with the
// environment the CLI got, so a test can check that glab only ever saw the GLAB_CONFIG_DIR given.
//
// Unit 53 (53-39): drafts, a comment, a retarget, a squash merge (one new commit on the base, the
// merged tree, a single parent), a branch delete, and GitHub's retarget of a child pull request
// when its base branch is deleted after a merge. A merge's base check is the adapter's: the
// stand-ins merge whatever they're asked to.

const common = (bare, state) => `
const fs = require('fs');
const { execFileSync } = require('child_process');
const S = ${JSON.stringify(state)};
const s = JSON.parse(fs.readFileSync(S, 'utf8'));
const a = process.argv.slice(2);
const e = process.env;
s.calls.push({ args: a, env: { GLAB_CONFIG_DIR: e.GLAB_CONFIG_DIR, GH_CONFIG_DIR: e.GH_CONFIG_DIR, HOME: e.HOME } });
const save = () => fs.writeFileSync(S, JSON.stringify(s));
const opt = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
const G = (...x) => execFileSync('/usr/bin/git', ['--git-dir', ${JSON.stringify(bare)}, '-c', 'user.email=h@example.invalid', '-c', 'user.name=Host', ...x]).toString().trim();
const tip = (b) => { try { return G('rev-parse', '--verify', '-q', 'refs/heads/' + b); } catch { return null; } };
const merge = (base, head, msg, squash = false) => { const tree = G('merge-tree', '--write-tree', tip(base), head).split('\\n')[0]; const sha = G('commit-tree', '-p', tip(base), ...(squash ? [] : ['-p', head]), '-m', msg, tree); G('update-ref', 'refs/heads/' + base, sha); return sha; };
const dropBranch = (b) => { try { G('update-ref', '-d', 'refs/heads/' + b); } catch {} s.deleted = (s.deleted ?? []).concat(b); };
const out = (v) => { save(); process.stdout.write(JSON.stringify(v)); process.exit(0); };
`;

function stateFile(dir, init) {
  const state = join(dir, 'state.json');
  writeFileSync(state, JSON.stringify(init));
  const read = () => JSON.parse(readFileSync(state, 'utf8'));
  const write = (fn) => {
    const v = read();
    fn(v);
    writeFileSync(state, JSON.stringify(v));
  };
  return { state, read, write };
}

// GitHub: `s.ci` is the head's check runs ([{ name, status, conclusion }]); `s.mergeable` false
// with `s.mergeableState` ('blocked': a required review) holds the pull request. Unit 53: a pull
// request's `isDraft`, its `comments` ([body]); `s.deleted` (branches deleted), `s.retargeted`
// ([{ number, from, to, by: 'patch' | 'host' }]: 'host' when GitHub moved a child itself).
export function fakeGh(bare) {
  const dir = tempDir('gh');
  const st = stateFile(dir, { prs: [], calls: [], ci: [], mergeable: true, mergeableState: 'clean' });
  const path = join(dir, 'gh');
  writeFileSync(path, `#!${process.execPath}
${common(bare, st.state)}
const err = (code, msg) => { save(); process.stderr.write('gh: ' + msg + ' (HTTP ' + code + ')\\n'); process.stdout.write(JSON.stringify({ message: msg })); process.exit(1); };
if (a[0] === 'auth') { save(); process.exit(0); }
if (a[0] === 'pr' && a[1] === 'list') out(s.prs.filter((p) => p.headRefName === opt('--head')).map((p) => ({ ...p, headRefOid: p.state === 'MERGED' ? p.headRefOid : tip(p.headRefName) })));
if (a[0] === 'pr' && a[1] === 'create') {
  const n = s.prs.length + 1;
  const url = 'https://github.com/acme/app/pull/' + n;
  s.prs.push({ number: n, state: 'OPEN', url, title: opt('--title'), body: fs.readFileSync(opt('--body-file'), 'utf8'), baseRefName: opt('--base'), headRefName: opt('--head'), headRefOid: tip(opt('--head')), isDraft: a.includes('--draft'), comments: [] });
  save(); process.stdout.write(url + '\\n'); process.exit(0);
}
if (a[0] === 'pr' && a[1] === 'edit') { const pr = s.prs.find((x) => x.number === Number(a[2])); pr.title = opt('--title'); pr.body = fs.readFileSync(opt('--body-file'), 'utf8'); out({}); }
if (a[0] === 'pr' && (a[1] === 'ready' || a[1] === 'comment')) {
  const pr = s.prs.find((x) => x.number === Number(a[2]));
  if (!pr) err(404, 'Not Found');
  if (a[1] === 'ready') pr.isDraft = a.includes('--undo');
  else pr.comments = (pr.comments ?? []).concat(fs.readFileSync(opt('--body-file'), 'utf8'));
  save(); process.stdout.write(pr.url + '\\n'); process.exit(0);
}
if (a[0] === 'pr' && a[1] === 'close') {
  const pr = s.prs.find((x) => x.number === Number(a[2]));
  if (!pr) err(404, 'Not Found');
  if (pr.state === 'OPEN') pr.state = 'CLOSED';
  save(); process.exit(0);
}
if (a[0] === 'api') {
  const method = opt('--method') ?? 'GET';
  const p = a.find((x, i) => i > 0 && !x.startsWith('-') && a[i - 1] !== '--method' && a[i - 1] !== '--input');
  let m;
  // Unit 56 (56-31): the login, and the pull lists the team section reads (open ones with the
  // reviewers asked, s.reviewers[number]; closed ones with their merge time), from s.prs.
  if (p === 'user' && !(s.api && Object.prototype.hasOwnProperty.call(s.api, p))) out(s.users?.[process.env.HOME] ?? s.user ?? { login: 'tester' });
  if ((m = /^repos\\/acme\\/app\\/pulls\\?state=(open|closed)/.exec(p)) && !(s.api && Object.prototype.hasOwnProperty.call(s.api, p))) {
    const view = (x) => ({ number: x.number, html_url: x.url, title: x.title, base: { ref: x.baseRefName }, head: { ref: x.headRefName }, merge_commit_sha: x.mergeCommit?.oid ?? null, merged_at: x.state === 'MERGED' ? (x.mergedAt ?? null) : null, requested_reviewers: ((s.reviewers ?? {})[x.number] ?? []).map((login) => ({ login })) });
    out(s.prs.filter((x) => (m[1] === 'open' ? x.state === 'OPEN' : x.state !== 'OPEN')).map(view));
  }
  if ((m = /git\\/ref\\/heads\\/(.+)$/.exec(p)) && method === 'GET') { const sha = tip(decodeURIComponent(m[1])); if (!sha) err(404, 'Not Found'); out({ object: { sha } }); }
  // A deleted branch: GitHub moves each open pull request based on it onto the base of the merged
  // pull request whose head it was; with none merged, it closes them.
  if ((m = /git\\/refs\\/heads\\/(.+)$/.exec(p)) && method === 'DELETE') {
    const b = decodeURIComponent(m[1]);
    if (!tip(b)) err(422, 'Reference does not exist');
    dropBranch(b);
    const parent = s.prs.filter((x) => x.headRefName === b && x.state === 'MERGED').at(-1);
    for (const c of s.prs.filter((x) => x.state === 'OPEN' && x.baseRefName === b)) {
      if (parent) { s.retargeted = (s.retargeted ?? []).concat({ number: c.number, from: b, to: parent.baseRefName, by: 'host' }); c.baseRefName = parent.baseRefName; } else c.state = 'CLOSED';
    }
    save(); process.exit(0);
  }
  if ((m = /pulls\\/(\\d+)\\/merge$/.exec(p)) && method === 'PUT') {
    const pr = s.prs.find((x) => x.number === Number(m[1]));
    const body = JSON.parse(fs.readFileSync(opt('--input'), 'utf8'));
    const head = tip(pr.headRefName);
    if (body.sha !== head) err(409, 'Head branch was modified. Review and try the merge again.');
    const squash = body.merge_method === 'squash';
    const sha = merge(pr.baseRefName, head, squash ? pr.title + ' (#' + pr.number + ')' : 'Merge pull request #' + pr.number, squash);
    pr.state = 'MERGED'; pr.mergeCommit = { oid: sha }; pr.headRefOid = head; pr.mergedAt = new Date().toISOString();
    out({ sha, merged: true, message: 'Pull Request successfully merged' });
  }
  if ((m = /pulls\\/(\\d+)$/.exec(p))) {
    const pr = s.prs.find((x) => x.number === Number(m[1]));
    if (!pr) err(404, 'Not Found');
    if (method === 'PATCH') {
      const body = JSON.parse(fs.readFileSync(opt('--input'), 'utf8'));
      if (body.base !== undefined) { s.retargeted = (s.retargeted ?? []).concat({ number: pr.number, from: pr.baseRefName, to: body.base, by: 'patch' }); pr.baseRefName = body.base; }
    }
    const head = pr.state === 'MERGED' ? pr.headRefOid : tip(pr.headRefName);
    out({ number: pr.number, state: pr.state === 'OPEN' ? 'open' : 'closed', merged: pr.state === 'MERGED', merge_commit_sha: pr.mergeCommit?.oid ?? null, draft: pr.isDraft === true, base: { ref: pr.baseRefName }, head: { sha: head }, mergeable: s.mergeable, mergeable_state: pr.isDraft === true ? 'draft' : s.mergeableState });
  }
  // Unit 54: canned answers by path (s.api[path]: a value, or { __status, message } for an HTTP
  // error), and a check run's annotations (s.annotations[id]).
  if (s.api && Object.prototype.hasOwnProperty.call(s.api, p)) { const v = s.api[p]; if (v && v.__status) err(v.__status, v.message); out(v); }
  if ((m = /check-runs\\/(\\d+)\\/annotations/.exec(p))) out((s.annotations ?? {})[m[1]] ?? []);
  if (/check-runs/.test(p)) out({ check_runs: s.ci });
  if (/\\/status$/.test(p)) out({ statuses: [] });
}
save(); process.stderr.write('unknown call ' + a.join(' ') + '\\n'); process.exit(2);
`, { mode: 0o755 });
  return { path, ...st };
}

// GitLab (the project acme/app on gitlab.com): `s.pipeline` is the head pipeline's status, or
// null; `s.dms` GitLab's detailed_merge_status ('mergeable' by default). Unit 53: an MR's `draft`
// (from its title, as GitLab), its `notes` ([body]); `s.deleted` (branches deleted).
export function fakeGlab(bare, { project = 'acme%2Fapp' } = {}) {
  const dir = tempDir('glab');
  const st = stateFile(dir, { mrs: [], calls: [], loggedIn: true, version: '1.130.0', pipeline: null, dms: 'mergeable' });
  const path = join(dir, 'glab');
  writeFileSync(path, `#!${process.execPath}
${common(bare, st.state)}
const notFound = (what) => { save(); process.stdout.write(JSON.stringify({ message: '404 ' + what + ' Not Found' })); process.stderr.write('glab: 404 ' + what + ' Not Found (HTTP 404)\\n'); process.exit(1); };
const fail = (code, msg) => { save(); process.stdout.write(JSON.stringify({ message: msg })); process.stderr.write('glab: ' + code + ' ' + msg + ' (HTTP ' + code + ')\\n'); process.exit(1); };
if (a[0] === '--version') { save(); process.stdout.write('glab ' + s.version + ' (abc)\\n'); process.exit(0); }
if (a[0] === 'auth') { save(); process.exit(s.loggedIn ? 0 : 1); }
if (a[0] === 'api') {
  const method = opt('--method');
  const p = a.at(-1);
  // Unit 56 (56-31): the login (\`glab api user\`): s.user, or a fixed stand-in.
  if (p === 'user') out(s.users?.[process.env.HOME] ?? s.user ?? { username: 'tester' });
  const m = /^projects\\/([^/]+)(?:\\/(.*))?$/.exec(p);
  if (!m || m[1] !== ${JSON.stringify(project)}) notFound('Project');
  const rest = m[2] ?? '';
  // Unit 54: canned answers by path after the project (s.api[rest]: a value, text for a raw file,
  // or { __status, message } for an HTTP error).
  if (s.api && Object.prototype.hasOwnProperty.call(s.api, rest)) { const v = s.api[rest]; if (v && v.__status) fail(v.__status, v.message); if (typeof v === 'string') { save(); process.stdout.write(v); process.exit(0); } out(v); }
  const body = opt('--input') ? JSON.parse(fs.readFileSync(opt('--input'), 'utf8')) : null;
  const b = /^repository\\/branches\\/([^?]+)$/.exec(rest);
  if (b && method === 'GET') { const sha = tip(decodeURIComponent(b[1])); if (!sha) notFound('Branch'); out({ name: decodeURIComponent(b[1]), commit: { id: sha } }); }
  if (b && method === 'DELETE') { if (!tip(decodeURIComponent(b[1]))) notFound('Branch'); dropBranch(decodeURIComponent(b[1])); save(); process.exit(0); }
  const drafted = (x) => /^\\s*(?:\\[\\s*(?:draft|wip)\\s*\\]|\\(\\s*(?:draft|wip)\\s*\\)|(?:draft|wip)\\s*:|draft\\s+-)/i.test(x.title ?? '');
  const view = (x) => ({ ...x, draft: drafted(x), sha: x.state === 'merged' ? x.sha : tip(x.source_branch), detailed_merge_status: x.state !== 'opened' ? 'not_open' : drafted(x) ? 'draft_status' : s.dms, head_pipeline: s.pipeline ? { id: 7, status: s.pipeline, sha: x.state === 'merged' ? x.sha : tip(x.source_branch) } : null });
  if (rest.startsWith('merge_requests?') && method === 'GET') { const q = new URLSearchParams(rest.split('?')[1]); out(s.mrs.filter((x) => x.source_branch === q.get('source_branch')).map(view)); }
  if (rest === 'merge_requests' && method === 'POST') {
    const iid = s.mrs.length + 1;
    const mr = { iid, state: 'opened', web_url: 'https://gitlab.com/acme/app/-/merge_requests/' + iid, title: body.title, description: body.description, source_branch: body.source_branch, target_branch: body.target_branch, sha: tip(body.source_branch), notes: [] };
    s.mrs.push(mr); out(view(mr));
  }
  const u = /^merge_requests\\/(\\d+)$/.exec(rest);
  if (u && method === 'PUT') { const mr = s.mrs.find((x) => x.iid === Number(u[1])); for (const k of ['title', 'description', 'target_branch']) if (body[k] !== undefined) mr[k] = body[k]; out(view(mr)); }
  const n = /^merge_requests\\/(\\d+)\\/notes$/.exec(rest);
  if (n && method === 'POST') { const mr = s.mrs.find((x) => x.iid === Number(n[1])); if (!mr) notFound('Not'); mr.notes = (mr.notes ?? []).concat(body.body); out({ id: mr.notes.length, body: body.body, system: false }); }
  if (u && method === 'GET') { const mr = s.mrs.find((x) => x.iid === Number(u[1])); if (!mr) notFound('Not'); out(view(mr)); }
  // Unit 54: the MR's pipelines (s.pipelines, [{ id, sha, status, source }]), a pipeline's jobs
  // (s.jobs[id], [{ id, name, status, failure_reason }]) and a job's log (s.traces[id], text).
  const pl = /^merge_requests\\/(\\d+)\\/pipelines/.exec(rest);
  if (pl && method === 'GET') out(s.pipelines ?? []);
  const jb = /^pipelines\\/(\\d+)\\/jobs/.exec(rest);
  if (jb && method === 'GET') out((s.jobs ?? {})[jb[1]] ?? []);
  const tr = /^jobs\\/(\\d+)\\/trace$/.exec(rest);
  if (tr && method === 'GET') { save(); process.stdout.write(String((s.traces ?? {})[tr[1]] ?? '')); process.exit(0); }
  const g = /^merge_requests\\/(\\d+)\\/merge$/.exec(rest);
  if (g && method === 'PUT') {
    const mr = s.mrs.find((x) => x.iid === Number(g[1]));
    const head = tip(mr.source_branch);
    if (body.sha !== head) fail(409, 'SHA does not match HEAD of source branch');
    const sha = merge(mr.target_branch, head, body.squash === true ? mr.title : 'Merge branch ' + mr.source_branch, body.squash === true);
    mr.state = 'merged'; mr.merge_commit_sha = sha; mr.sha = head;
    if (body.squash === true) mr.squash_commit_sha = sha;
    out({ ...mr });
  }
}
save(); process.stderr.write('unknown call ' + a.join(' ') + '\\n'); process.exit(2);
`, { mode: 0o755 });
  return { path, ...st };
}

// Unit 53 (53-39): a host's git for the adapters' tests: a bare repo with `main` (one commit),
// `feature/A` on it (a.txt) and `feature/B` on A (b.txt), as a stack. `git(...)` runs in the bare
// repo; `sha` holds each branch's first tip.
export function stackedBare() {
  const work = join(tempDir('work'), 'w');
  const bare = join(tempDir('host'), 'app.git');
  const run = (dir, ...x) => execFileSync('/usr/bin/git', ['-C', dir, '-c', 'user.email=t@example.invalid', '-c', 'user.name=Test', '-c', 'commit.gpgsign=false', ...x], { encoding: 'utf8' }).trim();
  execFileSync('/usr/bin/git', ['init', '-q', '-b', 'main', work]);
  execFileSync('/usr/bin/git', ['init', '-q', '--bare', bare]);
  const commit = (file) => {
    writeFileSync(join(work, file), `${file}\n`);
    run(work, 'add', file);
    run(work, 'commit', '-q', '-m', file);
  };
  commit('base.txt');
  run(work, 'checkout', '-q', '-b', 'feature/A');
  commit('a.txt');
  run(work, 'checkout', '-q', '-b', 'feature/B');
  commit('b.txt');
  run(work, 'push', '-q', bare, 'main', 'feature/A', 'feature/B');
  const git = (...x) => execFileSync('/usr/bin/git', ['--git-dir', bare, ...x], { encoding: 'utf8' }).trim();
  const sha = Object.fromEntries(['main', 'feature/A', 'feature/B'].map((b) => [b, git('rev-parse', `refs/heads/${b}`)]));
  return { bare, git, sha };
}
