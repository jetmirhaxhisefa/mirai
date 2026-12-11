import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import { hostFor, TOOLS_FILE } from '../../src/ship/host.js';
import { shipTicket } from '../../src/ship/ship.js';
import { passed } from '../proofs/fixture.js';
import { tempDir } from '../tests/run-fixture.js';

// Unit 29d's stand-in gh, shared with unit 46's send-back tests: GitHub over a local bare repo (its
// branches), pull requests in a JSON file, a merge that really merges, pinned to the head; unit 46
// adds the comments' GraphQL query (`threads`, `comments` in the state).
export function standInGh(bare) {
  const dir = tempDir('gh');
  const state = join(dir, 'state.json');
  writeFileSync(state, JSON.stringify({ prs: [], calls: [], ci: [], mergeable: true, threads: [], comments: [] }));
  const path = join(dir, 'gh');
  writeFileSync(path, `#!${process.execPath}
const fs = require('fs');
const { execFileSync } = require('child_process');
const S = ${JSON.stringify(state)};
const s = JSON.parse(fs.readFileSync(S, 'utf8'));
const a = process.argv.slice(2);
s.calls.push(a);
const save = () => fs.writeFileSync(S, JSON.stringify(s));
const opt = (k) => a[a.indexOf(k) + 1];
const G = (...x) => execFileSync('/usr/bin/git', ['--git-dir', ${JSON.stringify(bare)}, '-c', 'user.email=h@example.invalid', '-c', 'user.name=GitHub', ...x]).toString().trim();
const tip = (b) => { try { return G('rev-parse', '--verify', '-q', 'refs/heads/' + b); } catch { return null; } };
const out = (v) => { save(); process.stdout.write(JSON.stringify(v)); process.exit(0); };
const err = (code, msg) => { save(); process.stderr.write('gh: ' + msg + ' (HTTP ' + code + ')\\n'); process.stdout.write(JSON.stringify({ message: msg })); process.exit(1); };
if (a[0] === 'auth') { save(); process.exit(0); }
if (a[0] === 'pr' && a[1] === 'list') out(s.prs.filter((p) => p.headRefName === opt('--head')));
if (a[0] === 'pr' && a[1] === 'create') {
  const n = s.prs.length + 1;
  const url = 'https://github.com/acme/app/pull/' + n;
  s.prs.push({ number: n, state: 'OPEN', url, title: opt('--title'), body: fs.readFileSync(opt('--body-file'), 'utf8'), baseRefName: opt('--base'), headRefName: opt('--head'), headRefOid: tip(opt('--head')) });
  save(); process.stdout.write(url + '\\n'); process.exit(0);
}
if (a[0] === 'pr' && a[1] === 'edit') { save(); process.exit(0); }
if (a[0] === 'api' && a[1] === 'graphql') {
  const q = JSON.parse(fs.readFileSync(opt('--input'), 'utf8'));
  s.graphql = (s.graphql ?? []).concat([q.variables]);
  const pr = s.prs.find((x) => x.number === q.variables.number);
  if (!pr) out({ data: { repository: { pullRequest: null } } });
  out({ data: { repository: { pullRequest: { reviewThreads: { nodes: s.threads }, comments: { nodes: s.comments } } } } });
}
if (a[0] === 'api') {
  const method = opt('--method') ?? 'GET';
  const p = a.find((x, i) => i > 0 && !x.startsWith('-') && a[i - 1] !== '--method' && a[i - 1] !== '--input');
  let m;
  if ((m = /git\\/ref\\/heads\\/(.+)$/.exec(p)) && method === 'GET') { const sha = tip(decodeURIComponent(m[1])); if (!sha) err(404, 'Not Found'); out({ object: { sha } }); }
  if ((m = /git\\/refs\\/heads\\/(.+)$/.exec(p)) && method === 'DELETE') { try { G('update-ref', '-d', 'refs/heads/' + decodeURIComponent(m[1])); } catch {} s.deleted = (s.deleted ?? []).concat(decodeURIComponent(m[1])); out({}); }
  if ((m = /pulls\\/(\\d+)\\/merge$/.exec(p)) && method === 'PUT') {
    const pr = s.prs.find((x) => x.number === Number(m[1]));
    const body = JSON.parse(fs.readFileSync(opt('--input'), 'utf8'));
    const head = tip(pr.headRefName);
    if (body.sha !== head) err(409, 'Head branch was modified. Review and try the merge again.');
    if (!s.mergeable) err(405, 'Pull Request is not mergeable');
    const base = tip(pr.baseRefName);
    const tree = G('merge-tree', '--write-tree', base, head);
    const sha = G('commit-tree', '-p', base, '-p', head, '-m', 'Merge pull request #' + pr.number, tree.split('\\n')[0]);
    G('update-ref', 'refs/heads/' + pr.baseRefName, sha);
    pr.state = 'MERGED'; pr.mergeCommit = { oid: sha }; pr.headRefOid = head;
    out({ sha, merged: true, message: 'Pull Request successfully merged' });
  }
  if ((m = /pulls\\/(\\d+)$/.exec(p))) {
    const pr = s.prs.find((x) => x.number === Number(m[1]));
    if (!pr) err(404, 'Not Found');
    const head = tip(pr.headRefName) ?? pr.headRefOid;
    out({ state: pr.state === 'OPEN' ? 'open' : 'closed', merged: pr.state === 'MERGED', head: { sha: pr.state === 'MERGED' ? pr.headRefOid : head }, mergeable: s.mergeable, mergeable_state: s.mergeable ? 'clean' : 'dirty' });
  }
  // Unit 54: a check run's annotations (s.annotations[id]) and the repo's merge settings.
  if ((m = /check-runs\\/(\\d+)\\/annotations/.exec(p))) out((s.annotations ?? {})[m[1]] ?? []);
  if (/check-runs/.test(p)) out({ check_runs: s.ci });
  if (/\\/status$/.test(p)) out({ statuses: [] });
  if (/^repos\\/[^/]+\\/[^/]+$/.test(p)) out({ default_branch: 'main', allow_merge_commit: s.allowMergeCommit !== false });
}
save(); process.stderr.write('unknown call ' + a.join(' ') + '\\n'); process.exit(2);
`, { mode: 0o755 });
  const read = () => JSON.parse(readFileSync(state, 'utf8'));
  const write = (fn) => {
    const v = read();
    fn(v);
    writeFileSync(state, JSON.stringify(v));
  };
  return { path, read, write };
}

export const REMOTE = 'https://github.com/acme/app.git';


// A ticket built, reviewed, its proofs minted and shipped (MR #1 open), with the host's git a bare
// repo by path (GitHub's merge moves its main).
export async function shipped() {
  const f = await passed();
  assert.equal((await f.record()).outcome, 'recorded');
  const bare = join(tempDir('host'), 'app.git');
  execFileSync('/usr/bin/git', ['init', '-q', '--bare', '-b', 'main', bare]);
  f.git('push', '-q', bare, 'main');
  const gh = standInGh(bare);
  writeFileSync(join(f.store.dir, TOOLS_FILE), JSON.stringify({ schema_version: 1, github: gh.path }));
  const hostOf = (a) => ({ ...hostFor({ ...a, remoteUrl: REMOTE }), pushUrl: bare });
  assert.equal((await shipTicket({ cwd: f.root, env: f.env, ticket: 'PMT-31', hostOf })).outcome, 'opened');
  const bareGit = (...a) => execFileSync('/usr/bin/git', ['--git-dir', bare, ...a]).toString().trim();
  return { ...f, bare, gh, hostOf, bareGit };
}

// The command as your terminal runs it: answers on stdin.
export async function term(cmd, f, argv, answers, values = {}, extra = {}) {
  let out = '';
  const stdin = Readable.from([`${answers.join('\n')}\n`]);
  stdin.isTTY = true;
  const io = { cwd: f.root, env: f.env, stdin, stdout: { isTTY: true, write: (s) => (out += s) }, hostOf: f.hostOf, ...extra };
  let code;
  try {
    code = await cmd.run({ positionals: argv, values }, io);
  } catch (err) {
    return { code: err.exitCode ?? 1, out, err };
  }
  return { code, out };
}
