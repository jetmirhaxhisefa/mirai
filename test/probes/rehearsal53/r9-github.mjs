#!/usr/bin/env node
// Unit 53's R9 (real GitHub, no agent tokens), without §11's stacked PR (post-MVP, P48). On Jet's
// private mirai-sample-app, every branch under `mirai-probe/`: a base branch standing for main, an
// epic branch from it, a ticket branch with one commit; MIRAI's GitHub adapter then:
//   the ticket PR to the epic branch; a merge pinned to a wrong head refused (mr-head-moved); a
//   merge whose expected base isn't the PR's refused before any merge call (mr-base-mismatch); the
//   pinned merge at the real head (a merge commit, parents epic tip + head); the epic PR to the base
//   as a draft, its title "(0 of 1)" then "(1 of 1)" (updateMr), then ready (setDraft false); a
//   comment; closeMr. Everything closed and deleted after.
//   node test/probes/rehearsal53/r9-github.mjs --yes [--repo jetmirhaxhisefa/mirai-sample-app]
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const { githubHost, findCli } = await import(`${WT}/src/ship/host.js`);

const { values } = parseArgs({ options: { yes: { type: 'boolean' }, repo: { type: 'string' } } });
const repo = values.repo ?? 'jetmirhaxhisefa/mirai-sample-app';
if (!values.yes) {
  console.log(`This opens PRs on https://github.com/${repo} between throwaway mirai-probe/ branches, merges one and closes the rest. Run it again with --yes.`);
  process.exit(2);
}
const cli = findCli('gh', process.env, process.cwd());
if (!cli) {
  console.log('FAIL  no gh on your PATH');
  process.exit(1);
}
const raw = (...a) => spawnSync(cli, a, { encoding: 'utf8', cwd: '/', env: { PATH: '/usr/bin:/bin', HOME: process.env.HOME, GH_HOST: 'github.com', GH_PROMPT_DISABLED: '1', NO_COLOR: '1' } });
const api = (method, path, body) => {
  const r = body ? spawnSync(cli, ['api', '--method', method, path, '--input', '-'], { encoding: 'utf8', input: JSON.stringify(body), cwd: '/', env: { PATH: '/usr/bin:/bin', HOME: process.env.HOME, GH_HOST: 'github.com', GH_PROMPT_DISABLED: '1' } }) : raw('api', '--method', method, path);
  if (r.status !== 0) throw new Error(`gh api ${method} ${path}: ${r.stderr.slice(0, 300)}`);
  return r.stdout ? JSON.parse(r.stdout) : null;
};
let ok = true;
const check = (what, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${what}${!cond && detail ? `\n      ${detail}` : ''}`);
  if (!cond) ok = false;
};
const id = randomBytes(3).toString('hex');
const base = `mirai-probe/main-${id}`;
const epic = `mirai-probe/epic-${id}`;
const ticket = `mirai-probe/t-${id}`;
const cleanups = [];
const host = githubHost({ hostUrl: 'https://github.com', repo, cli, env: process.env });
try {
  host.checkAuth();
  const main = api('GET', `repos/${repo}`).default_branch;
  const mainSha = api('GET', `repos/${repo}/git/ref/heads/${main}`).object.sha;
  for (const b of [base, epic, ticket]) {
    api('POST', `repos/${repo}/git/refs`, { ref: `refs/heads/${b}`, sha: mainSha });
    cleanups.unshift(() => host.deleteBranch(b));
  }
  // The ticket's one commit (the contents API: a new file on the ticket branch).
  const put = api('PUT', `repos/${repo}/contents/mirai-probe-${id}.txt`, { message: `SAMPLE-R9: probe ${id}`, content: Buffer.from(`probe ${id}\n`).toString('base64'), branch: ticket });
  const head = put.commit.sha;
  console.log(`branches: ${base}, ${epic}, ${ticket} (head ${head.slice(0, 7)})`);

  // The ticket PR to the epic branch.
  const t = host.openMr({ base: epic, head: ticket, title: 'SAMPLE-R9: probe ticket', body: 'MIRAI lands it in the epic branch once its checks, review and QA pass at its head.' });
  cleanups.unshift(() => { try { host.closeMr(t.number); } catch { /* merged */ } });
  console.log(`ticket PR: ${t.url}`);
  const st = host.mrState(t.number);
  check('the ticket PR: open, its base the epic branch, its head the ticket commit', st.state === 'open' && st.base === epic && st.head === head, JSON.stringify(st));
  // A merge pinned to a head that isn't the PR's → refused by GitHub, nothing merged.
  let code = null;
  try { host.mergeMr(t.number, { head: mainSha, base: epic }); } catch (e) { code = e.code; }
  check('a merge pinned to another head: refused (mr-head-moved)', code === 'mr-head-moved', String(code));
  // A merge expecting another base → refused before any merge call.
  code = null;
  try { host.mergeMr(t.number, { head, base }); } catch (e) { code = e.code; }
  check('a merge expecting another base: refused (mr-base-mismatch)', code === 'mr-base-mismatch', String(code));
  check('nothing merged yet', host.mrState(t.number).state === 'open');
  // The pinned merge at the real head.
  const m = host.mergeMr(t.number, { head, base: epic });
  const commit = api('GET', `repos/${repo}/commits/${m.mergeSha}`);
  const parents = commit.parents.map((p) => p.sha);
  check('the land: a merge commit, parents (epic tip, ticket head)', parents.length === 2 && parents[0] === mainSha && parents[1] === head, JSON.stringify(parents));
  check('the epic branch is at the merge', api('GET', `repos/${repo}/git/ref/heads/${epic}`).object.sha === m.mergeSha);
  check('the ticket PR: merged', host.mrState(t.number).state === 'merged');

  // The epic PR: a draft, then its title updated, then ready.
  const e = host.openMr({ base, head: epic, title: 'SAMPLE-ER9: probe epic (0 of 1 tickets)', body: 'probe', draft: true });
  cleanups.unshift(() => host.closeMr(e.number));
  console.log(`epic PR: ${e.url}`);
  let es = host.mrState(e.number);
  check('the epic PR: a draft, base the base branch, head the epic tip', es.draft === true && es.base === base && es.head === m.mergeSha, JSON.stringify(es));
  host.updateMr(e.number, { title: 'SAMPLE-ER9: probe epic (1 of 1 tickets)', body: 'probe, updated' });
  const pr = api('GET', `repos/${repo}/pulls/${e.number}`);
  check('the epic PR\'s title updated: (1 of 1 tickets)', pr.title === 'SAMPLE-ER9: probe epic (1 of 1 tickets)' && pr.body === 'probe, updated', pr.title);
  host.setDraft(e.number, false);
  es = host.mrState(e.number);
  check('the epic PR: ready (no longer a draft)', es.draft === false, JSON.stringify(es));
  host.setDraft(e.number, false);
  check('ready again: no error, still ready', host.mrState(e.number).draft === false);
  host.comment(e.number, 'MIRAI probe comment');
  const comments = api('GET', `repos/${repo}/issues/${e.number}/comments`);
  check('a comment on the epic PR', comments.some((c) => c.body === 'MIRAI probe comment'));
  host.closeMr(e.number);
  check('closeMr: the epic PR closed, unmerged', host.mrState(e.number).state === 'closed');
} catch (err) {
  check('the probe ran to the end', false, err.stack ?? String(err));
} finally {
  for (const c of cleanups) {
    try { c(); } catch (err) { console.log(`cleanup: ${String(err.message).slice(0, 200)}`); }
  }
  const left = (api('GET', `repos/${repo}/git/matching-refs/heads/mirai-probe/`) ?? []).map((r) => r.ref).filter((r) => r.includes(id));
  check('every probe branch deleted', left.length === 0, left.join(', '));
}
console.log(ok ? 'R9: all pass' : 'R9: FAILED');
process.exit(ok ? 0 : 1);
