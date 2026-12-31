import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';

import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { atomicWrite, ensurePrivateDir } from '../store/files.js';
import { withSeq } from '../store/journal.js';
import { readRunState } from '../store/run.js';
import { noConnection } from '../run/faults.js';
import { gitlabHost } from './gitlab.js';
import { hostWords, longRef } from './words.js';
import { checkStateOf, githubVerify, hostCiState, newestVerifyRun, VERIFY_CHECK } from './verify-check.js';

// The git host behind `mirai ship` (unit 27a; Jet's decision 5): one interface, so ship never
// calls a host's CLI itself. The project's config says which host it is (`[git] host`, and
// `host_url` for a self-hosted server), read only from the integration branch; the repo's path on
// it comes from the remote. GitHub (`gh`) is built here; GitLab (`glab`, unit 27b) in gitlab.js.
//
// A host: { name, hostUrl, repo, pushUrl, helper, renderAs, checkAuth(), branchTip(branch),
// findMr(branch) (with `mergeSha`, the commit a merged MR became: unit 29a), openMr({ base, head, title, body, draft }), updateMr(number, { title, body }),
// listComments(number) (unit 46: the MR's open comments), and for unit 53's epics and stacks:
// setDraft(number, on), retarget(number, base), comment(number, body), closeMr(number), mergeMr(number, { head, base }) }.

export const CLOUD = Object.freeze({ github: 'https://github.com', gitlab: 'https://gitlab.com' });
const CLI = Object.freeze({ github: 'gh', gitlab: 'glab' });
export const TOOLS_FILE = 'host-tools.json';

export const hostError = (message, code, hint, exitCode = EXIT.BLOCKED) => Object.assign(new MiraiError(message, exitCode), { code, ...(hint ? { hint } : {}) });

// The host's name and server for a project: the config's, or, when the config names none, the
// cloud host the remote is on (github.com or gitlab.com). A self-hosted server must be named.
export function hostConfig(config, remoteUrl) {
  const where = remoteHost(remoteUrl);
  const name = config.git?.host ?? Object.keys(CLOUD).find((k) => new URL(CLOUD[k]).host === where) ?? null;
  if (!name) throw hostError(`MIRAI can't tell which host ${where ?? 'the remote'} is`, 'no-host', 'set it in .mirai/config.toml on the integration branch: [git] host = "github" or "gitlab", and host_url = "https://<server>" for a self-hosted one');
  const hostUrl = config.git?.host_url ?? CLOUD[name];
  // Unit 27b, Jet's decision 1: a self-hosted server on its own address. A port or a sub-path
  // clashes with how glab and git name hosts; it's later work.
  const u = new URL(hostUrl);
  if (u.port || (u.pathname !== '/' && u.pathname !== '')) throw hostError(`MIRAI doesn't support a host on a port or a sub-path yet (${hostUrl})`, 'host-unsupported', 'MIRAI works with a server on its own address, such as https://gitlab.example.com; a port or a sub-path is listed as later work');
  if (where !== new URL(hostUrl).host) throw hostError(`the remote is on ${where ?? 'no host MIRAI reads'}, not ${new URL(hostUrl).host} (the configured ${name} host)`, 'wrong-host', 'fix [git] host_url on the integration branch, or the remote');
  return { name, hostUrl, repo: repoPath(remoteUrl) };
}

// The server of an https or scp-style ssh remote (`git@host:path`), or null.
export function remoteHost(url) {
  const ssh = /^(?:ssh:\/\/)?[A-Za-z0-9._-]+@([A-Za-z0-9.-]+)(?::\d+)?[:/]/.exec(url ?? '');
  if (ssh) return ssh[1].toLowerCase();
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? u.host.toLowerCase() : null;
  } catch {
    return null;
  }
}

// The repo's path on the host (`owner/repo`, or GitLab's `group/subgroup/repo`), from the remote.
export function repoPath(url) {
  const ssh = /^(?:ssh:\/\/)?[A-Za-z0-9._-]+@[A-Za-z0-9.-]+(?::\d+)?[:/](.+)$/.exec(url ?? '');
  let path = ssh ? ssh[1] : null;
  if (!path) {
    try {
      path = new URL(url).pathname;
    } catch {
      path = null;
    }
  }
  path = (path ?? '').replace(/^\/+/, '').replace(/\.git$/, '').replace(/\/+$/, '');
  if (!/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+){1,20}$/.test(path) || path.split('/').some((p) => p === '.' || p === '..')) {
    throw hostError('the remote doesn\'t name a repo on its host', 'bad-remote', 'the remote should look like https://github.com/<owner>/<repo>.git');
  }
  return path;
}

// The host's CLI (`gh` or `glab`), as `mirai init` found it on your PATH and recorded it in the
// store: an absolute path to a regular, executable file you or root own, outside the project.
export function findCli(name, env, root) {
  for (const dir of String(env.PATH ?? '').split(':')) {
    if (!isAbsolute(dir)) continue;
    const path = join(dir, name);
    if (cliProblem(path, root) === null) return realpathSync(path);
  }
  return null;
}

function cliProblem(path, root) {
  let st;
  try {
    st = lstatSync(realpathSync(path));
  } catch {
    return 'not there';
  }
  if (!st.isFile()) return 'not a file';
  if ((st.mode & 0o111) === 0) return 'not executable';
  if (st.uid !== process.getuid() && st.uid !== 0) return 'owned by another user';
  if (st.mode & 0o022) return 'writable by others';
  const real = realpathSync(path);
  if (root && (real === root || real.startsWith(`${root}/`))) return 'inside the project';
  return null;
}

export function recordCli(store, env, root) {
  const tools = {};
  for (const [name, cli] of Object.entries(CLI)) {
    const path = findCli(cli, env, root);
    if (path) tools[name] = path;
  }
  atomicWrite(join(store.dir, TOOLS_FILE), `${JSON.stringify({ schema_version: 1, ...tools }, null, 2)}\n`);
  return tools;
}

export function recordedCli(store, name, root) {
  let rec;
  try {
    rec = JSON.parse(readFileSync(join(store.dir, TOOLS_FILE), 'utf8'));
  } catch {
    rec = null;
  }
  const path = rec?.[name];
  const problem = typeof path === 'string' ? cliProblem(path, root) : 'not recorded';
  if (problem) throw hostError(`MIRAI has no usable ${CLI[name]} for the ${name} host (${problem})`, `no-${CLI[name]}`, `install ${CLI[name]}, then run: mirai init --refresh`);
  return path;
}

// The CLI's environment: your HOME and its config folder, the CLI's own folder on PATH, no
// prompts, no colour, nothing from the project. Run from a neutral folder, so no repo's config is
// read.
// `home`: your HOME. On macOS the keychain that holds `gh`'s token is found through it (an empty or
// other HOME logs gh out: probed 2026-11-10), so the CLI always gets the real one.
// (glab's is in gitlab.js: its config folder is found as glab finds it.)
function ghEnv(env, hostUrl, home = env.HOME) {
  return { PATH: '/usr/bin:/bin', HOME: home, GH_CONFIG_DIR: env.GH_CONFIG_DIR ?? join(home, '.config', 'gh'), GH_HOST: new URL(hostUrl).host, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_SPINNER_DISABLED: '1', NO_COLOR: '1', LANG: 'C' };
}

// Unit 55 (55-51): the scopes in `gh auth status`'s "Token scopes: 'repo', 'workflow'" line, or null.
export function tokenScopesOf(text) {
  const m = /Token scopes:\s*(.*)/.exec(String(text ?? ''));
  if (!m) return null;
  return [...m[1].matchAll(/'([^']+)'|"([^"]+)"|([A-Za-z0-9:_-]+)/g)].map((x) => x[1] ?? x[2] ?? x[3]).filter((x) => x && x !== 'none');
}

export function runCli(path, args, cenv, { input, timeout = 60_000 } = {}) {
  try {
    const out = execFileSync(path, args, { cwd: '/', env: cenv, encoding: 'utf8', timeout, maxBuffer: 16 * 1024 * 1024, ...(input !== undefined ? { input } : {}), stdio: [input !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    return { ok: true, out };
  } catch (err) {
    if (err.signal) return { ok: false, out: '', err: `timed out after ${timeout / 1000} s` };
    return { ok: false, status: err.status, out: String(err.stdout ?? ''), err: String(err.stderr ?? '').slice(0, 2000) };
  }
}

// A body goes to the CLI through a private temp file, never as an argument.
function withBodyFile(body, fn, name = 'body.md') {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'mirai-mr-')));
  try {
    const file = join(dir, name);
    writeFileSync(file, body, { mode: 0o600 });
    return fn(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export const withJsonFile = (value, fn) => withBodyFile(JSON.stringify(value), fn, 'body.json');

const SHA = /^[0-9a-f]{40}$/;

// Unit 56c (56c-10, F175): a passing host fault (an HTTP 5xx, or GitHub's "GraphQL: Something went
// wrong") is tried once more after 15 s: reads, and an MR's create (after a find, so an MR the
// first try made is found, never made twice) and edit. A merge is never tried again. `waitMs` is
// here for the tests. The kind of fault ('5xx' | 'graphql') or null.
export const HOST_RETRY = { waitMs: 15_000 };
export function transientOf(r) {
  if (!r || r.ok) return null;
  const text = `${r.err ?? ''} ${r.out ?? ''}`;
  if (/GraphQL: Something went wrong/i.test(text)) return 'graphql';
  if (/\bHTTP 5\d\d\b|\b5\d\d (?:Internal Server Error|Bad Gateway|Service Unavailable|Gateway Time-?out)\b/i.test(text)) return '5xx';
  return null;
}
// One call, and once more after a passing fault. `onRetry({ what, status, ok })` hears of the second try.
export function retryOnce(what, call, { onRetry = () => {}, wait = (ms) => sleep(ms), before = null } = {}) {
  const r = call();
  const status = transientOf(r);
  if (!status) return r;
  wait(HOST_RETRY.waitMs);
  const found = before ? before() : null;
  if (found) {
    onRetry({ what, status, ok: true });
    return { ok: true, found };
  }
  const r2 = call();
  onRetry({ what, status, ok: r2.ok });
  return r2.ok ? r2 : { ...r2, transient: transientOf(r2) ?? status };
}
// The words for a create or edit that failed twice: the branch, and the exact host command, its
// body from a private copy in the store (`kept`).
export const transientFailed = (what, r, command) => hostError(`${what} failed twice with a passing host fault (${transientOf(r) ?? r.transient ?? 'host'}): ${String(r.err || r.out).trim().split('\n').at(-1)?.slice(0, 200) || `exit ${r.status}`}`, 'host-transient', command ? `run it again later, or by hand: ${command}` : 'run the same MIRAI command again in a few minutes');
const shellWord = (x) => (/^[A-Za-z0-9_./:@%+=,-]+$/.test(String(x)) ? String(x) : `'${String(x).replace(/'/g, "'\\''")}'`);
export const commandLine = (words) => words.map(shellWord).join(' ');

// F372: a host that can't be reached is a passing fault too, for every call, a merge included: nothing
// was sent, so nothing was done. The run waits for the network and goes on (src/run/scope.js).
export const failed = (what, r) => (noConnection(r.err) ? hostError(`${what}: no internet, the host can't be reached (${String(r.err).trim().split('\n')[0].slice(0, 200)})`, 'host-transient', 'check the internet connection; an epic run waits and goes on by itself') : hostError(`${what} failed: ${String(r.err || r.out).trim().split('\n').at(-1)?.slice(0, 300) || `exit ${r.status}`}`, 'host-failed', 'check the host and your login, then run it again'));

// The GitHub host, through `gh`.
// Unit 56c (56c-10): `onRetry` hears of each second try (the run log's `host_retry`); `keepBody(body)`
// keeps a private copy of an MR body in the store and returns its path, for the hand command.
export function githubHost({ hostUrl, repo, cli, env, cliHome = env.HOME, onRetry = () => {}, keepBody = () => null, wait }) {
  const cenv = ghEnv(env, hostUrl, cliHome);
  const gh = (args, o) => runCli(cli, args, cenv, o);
  const again = (what, call, before) => retryOnce(what, call, { onRetry, ...(wait ? { wait } : {}), before });
  // Unit 56 (56-33): `o.timeout` for the report's reads (10 s each); every other caller as before.
  const api = (path, o) => {
    const r = again('api-read', () => gh(['api', '--method', 'GET', path], o));
    if (r.ok) return JSON.parse(r.out);
    if (/HTTP 404/.test(r.err ?? '')) return null;
    if (r.transient) throw transientFailed(`gh api ${path}`, r);
    throw failed(`gh api ${path}`, r);
  };
  const listPrs = (branch) => {
    const r = again('mr-find', () => gh(['pr', 'list', '--repo', repo, '--head', branch, '--state', 'all', '--limit', '30', '--json', 'number,state,url,body,title,baseRefName,headRefOid,mergeCommit']));
    if (!r.ok) throw r.transient ? transientFailed('gh pr list', r) : failed('gh pr list', r);
    const list = JSON.parse(r.out).map((p) => ({ number: p.number, state: String(p.state).toLowerCase(), url: p.url, body: p.body ?? '', title: p.title ?? '', base: p.baseRefName, head: p.headRefOid, mergeSha: p.mergeCommit?.oid ?? null }));
    return list.find((p) => p.state === 'open') ?? list.sort((a, b) => b.number - a.number)[0] ?? null;
  };
  // One read of the MR, for its base (no wait for mergeability, no checks): retarget and the
  // merge's base check.
  const readPr = (number) => {
    const pr = api(`repos/${repo}/pulls/${Number(number)}`);
    if (!pr) throw hostError(`${repo} has no ${longRef(hostWords('github'), number)}`, 'no-mr');
    return { base: pr.base?.ref ?? null, draft: pr.draft === true };
  };
  return {
    name: 'github',
    renderAs: 'github',
    words: hostWords('github'),
    hostUrl,
    repo,
    pushUrl: `${hostUrl}/${repo}.git`,
    helper: { command: cli, home: cliHome, configDir: cenv.GH_CONFIG_DIR, configVar: 'GH_CONFIG_DIR' },
    checkAuth() {
      const r = gh(['auth', 'status', '--hostname', new URL(hostUrl).host]);
      if (!r.ok && noConnection(r.err)) throw failed('gh auth status', r);
      if (!r.ok) throw hostError(`gh isn't logged in to ${new URL(hostUrl).host}`, 'gh-auth', `run: gh auth login --hostname ${new URL(hostUrl).host}`);
    },
    // Unit 55 (55-51, F141): the token's scopes as `gh auth status` lists them (read-only), or null
    // when it lists none (a fine-grained token) or can't be read.
    tokenScopes() {
      const r = gh(['auth', 'status', '--hostname', new URL(hostUrl).host]);
      return r.ok ? tokenScopesOf(`${r.out}\n${r.err ?? ''}`) : null;
    },
    // Unit 47 (Scope 1, the public-repo note): 'public', 'internal' or 'private', as the host says.
    visibility() {
      const r = api(`repos/${repo}`);
      const v = r?.visibility ?? (r?.private === true ? 'private' : r?.private === false ? 'public' : null);
      return ['public', 'internal', 'private'].includes(v) ? v : null;
    },
    // The commit a branch is at on the host, or null when it has no such branch.
    branchTip(branch) {
      const ref = api(`repos/${repo}/git/ref/heads/${branch.split('/').map(encodeURIComponent).join('/')}`);
      const sha = ref?.object?.sha ?? null;
      if (sha !== null && !SHA.test(sha)) throw hostError('the host named a branch tip MIRAI can\'t read', 'host-failed');
      return sha;
    },
    // The MR whose head is `branch`: an open one first, else the newest. { number, state:
    // 'open' | 'closed' | 'merged', url, body, title, base, head } or null.
    findMr(branch) {
      return listPrs(branch);
    },
    // Unit 53 (53-39): `draft` opens it as a draft (the epic's MR, until its last ticket lands).
    // Without it the call is the same as before 53.
    openMr({ base, head, title, body, draft = false }) {
      const create = (file) => ['pr', 'create', '--repo', repo, '--base', base, '--head', head, '--title', title, '--body-file', file, ...(draft ? ['--draft'] : [])];
      // 56c-10: after a passing fault, an open MR the first try made is found first.
      const r = again('mr-create', () => withBodyFile(body, (file) => gh(create(file))), () => {
        try {
          const m = listPrs(head);
          return m && m.state === 'open' && m.base === base ? m : null;
        } catch {
          return null;
        }
      });
      if (r.found) return { number: r.found.number, url: r.found.url };
      if (!r.ok && r.transient) throw transientFailed('gh pr create', r, `${commandLine(['gh', ...create(keepBody(body) ?? '<the body>')])} (branch ${head})`);
      if (!r.ok) throw failed('gh pr create', r);
      const url = r.out.trim().split('\n').at(-1);
      const m = /\/pull\/(\d+)$/.exec(url ?? '');
      if (!m) throw hostError(`gh pr create didn't name the new ${hostWords('github').long}`, 'host-failed');
      return { number: Number(m[1]), url };
    },
    updateMr(number, { title, body }) {
      const edit = (file) => ['pr', 'edit', String(number), '--repo', repo, '--title', title, '--body-file', file];
      const r = again('mr-update', () => withBodyFile(body, (file) => gh(edit(file))));
      if (!r.ok && r.transient) throw transientFailed('gh pr edit', r, commandLine(['gh', ...edit(keepBody(body) ?? '<the body>')]));
      if (!r.ok) throw failed('gh pr edit', r);
    },
    // Unit 53 (53-39): a draft MR marked ready for review (`on` false), or back to a draft (`on`
    // true). gh says so and exits 0 when it's already in that state, so no read first.
    setDraft(number, on) {
      const r = gh(['pr', 'ready', String(Number(number)), '--repo', repo, ...(on ? ['--undo'] : [])]);
      if (!r.ok) throw failed(on ? 'gh pr ready --undo' : 'gh pr ready', r);
    },
    // Unit 53 (53-37, 53-39): the MR's base changed to `base`. Its current base is read first:
    // GitHub retargets a child itself when its parent's branch is deleted after the merge, so
    // the change may already be done; then nothing is written. Returns { changed, from }.
    retarget(number, base) {
      const from = readPr(number).base;
      if (from === base) return { changed: false, from };
      const r = withJsonFile({ base }, (file) => gh(['api', '--method', 'PATCH', `repos/${repo}/pulls/${Number(number)}`, '--input', file]));
      if (!r.ok) throw failed('gh api retarget', r);
      return { changed: true, from };
    },
    // Unit 53 (53-39): a comment on the MR's conversation; the body through a private file.
    comment(number, body) {
      const r = withBodyFile(body, (file) => gh(['pr', 'comment', String(Number(number)), '--repo', repo, '--body-file', file]));
      if (!r.ok) throw failed('gh pr comment', r);
    },
    // Unit 53 (53-33): the MR closed (mirai restart), unmerged; its branch kept.
    closeMr(number) {
      const r = gh(['pr', 'close', String(Number(number)), '--repo', repo]);
      if (!r.ok) throw failed('gh pr close', r);
    },
    // Unit 29d: the MR as the review and the merge need it: { state, head, base, draft, mergeable:
    // true | false | null (still being worked out), why, ci: { state: 'none' | 'pending' | 'passed' |
    // 'failed', checks: [{ name, state }] } }. `base` and `draft`: unit 53.
    mrState(number) {
      let pr = null;
      for (let i = 0; i < 6; i++) {
        pr = api(`repos/${repo}/pulls/${Number(number)}`);
        if (!pr || pr.state !== 'open' || pr.mergeable !== null) break;
        sleep(2000); // GitHub works out mergeability a few seconds after a push
      }
      if (!pr) throw hostError(`${repo} has no ${longRef(hostWords('github'), number)}`, 'no-mr');
      const head = pr.head?.sha;
      if (!SHA.test(head ?? '')) throw hostError('the host named a head MIRAI can\'t read', 'host-failed');
      const state = pr.merged ? 'merged' : pr.state === 'open' ? 'open' : 'closed';
      const why = { dirty: 'it has conflicts with its base', blocked: 'a branch rule blocks it (a review or a check it requires)', behind: 'its branch is behind its base and the repo requires it up to date', draft: 'it\'s a draft', unknown: 'GitHub hasn\'t worked it out yet' }[pr.mergeable_state] ?? null;
      const runs = api(`repos/${repo}/commits/${head}/check-runs?per_page=100`)?.check_runs ?? [];
      const statuses = api(`repos/${repo}/commits/${head}/status`)?.statuses ?? [];
      // Unit 54 (54-18, 54-51): the check run named mirai-verify (P1: a pull_request_target run's
      // check shows on the PR's head), read with its annotations: its own red mark and result.
      const run = newestVerifyRun(runs);
      const verify = githubVerify(run, run && run.status === 'completed' && Number.isSafeInteger(run.id) ? (api(`repos/${repo}/check-runs/${run.id}/annotations?per_page=50`) ?? []) : []);
      const checks = [
        ...runs.filter((c) => c.name !== VERIFY_CHECK || c === run).map((c) => ({ name: String(c.name ?? 'check').slice(0, 80), state: c === run ? (checkStateOf(verify) ?? 'passed') : c.status !== 'completed' ? 'pending' : ['success', 'neutral', 'skipped'].includes(c.conclusion) ? 'passed' : 'failed' })),
        ...statuses.map((c) => ({ name: String(c.context ?? 'status').slice(0, 80), state: c.state === 'success' ? 'passed' : c.state === 'pending' ? 'pending' : 'failed' })),
      ];
      return { state, head, ...(state === 'merged' && SHA.test(pr.merge_commit_sha ?? '') ? { mergeSha: pr.merge_commit_sha } : {}), base: pr.base?.ref ?? null, draft: pr.draft === true, mergeable: state === 'open' ? (pr.mergeable === true && !why ? true : pr.mergeable === null ? null : false) : false, why, ci: { state: ciState(checks), checks }, verify };
    },
    // Unit 54 (54-19): the repo's default branch, or null.
    defaultBranch() {
      return api(`repos/${repo}`)?.default_branch ?? null;
    },
    // Unit 54 (54-53): merge commits allowed? { ok, why, setting }.
    mergeSettings() {
      const r = api(`repos/${repo}`);
      if (!r) throw hostError(`${repo} can't be read on GitHub`, 'host-failed');
      if (r.allow_merge_commit === false) return { ok: false, why: 'merge commits are turned off for this repo', setting: 'Settings → General → Pull Requests: turn on "Allow merge commits"' };
      return { ok: true, why: null, setting: null };
    },
    // Unit 54 (54-25, 54-38, 54-49, 54-59): read-only facts for doctor's merge gate.
    // { host, visibility, defaultBranch, launcher: text | null, rules: { status, body, text },
    //   protection: { status, body, text }, mergeQueue, runMinutes: [n] }.
    gateFacts({ integration }) {
      const raw = (path) => {
        const r = gh(['api', '--method', 'GET', path]);
        if (r.ok) {
          try {
            return { status: 200, body: JSON.parse(r.out || 'null'), text: '' };
          } catch {
            return { status: 200, body: null, text: '' };
          }
        }
        const code = Number(/HTTP (\d{3})/.exec(r.err ?? '')?.[1] ?? 0);
        if (!code) throw failed(`gh api ${path}`, r);
        let body = null;
        try {
          body = JSON.parse(r.out || 'null');
        } catch {
          body = null;
        }
        return { status: code, body, text: `${body?.message ?? ''} ${r.err ?? ''}`.trim().slice(0, 400) };
      };
      const repoInfo = api(`repos/${repo}`);
      if (!repoInfo) throw hostError(`${repo} can't be read on GitHub`, 'host-failed');
      const defaultBranch = repoInfo.default_branch ?? null;
      const enc = (b) => b.split('/').map(encodeURIComponent).join('/');
      const file = defaultBranch ? api(`repos/${repo}/contents/.github/workflows/mirai-verify.yml?ref=${encodeURIComponent(defaultBranch)}`) : null;
      const launcher = file?.content ? Buffer.from(String(file.content), 'base64').toString('utf8') : null;
      const rules = raw(`repos/${repo}/rules/branches/${enc(integration)}`);
      const protection = raw(`repos/${repo}/branches/${enc(integration)}/protection`);
      const mergeQueue = Array.isArray(rules.body) && rules.body.some((x) => x?.type === 'merge_queue');
      const runs = api(`repos/${repo}/actions/workflows/mirai-verify.yml/runs?per_page=5&status=completed`)?.workflow_runs ?? [];
      const runMinutes = runs.map((x) => (Date.parse(x.updated_at ?? '') - Date.parse(x.run_started_at ?? x.created_at ?? '')) / 60_000).filter((n) => Number.isFinite(n) && n >= 0);
      const visibility = repoInfo.visibility ?? (repoInfo.private === true ? 'private' : 'public');
      return { host: 'github', visibility, defaultBranch, launcher, rules, protection, mergeQueue, runMinutes };
    },
    // Merges with a merge commit, only if the head is still `head` (GitHub's own sha check).
    // Returns { mergeSha }. A head that moved is `mr-head-moved`; one GitHub can't merge, `mr-not-mergeable`.
    // Unit 53 (53-38): with `base`, the MR's base is read first and must be it, so no MIRAI path
    // merges a stacked child into its parent's branch; a mismatch is `mr-base-mismatch`, before
    // any merge call. GitHub's merge API takes no expected base, so the check is ours.
    mergeMr(number, { head, base }) {
      if (!SHA.test(head ?? '')) throw new TypeError('the head is a full commit id');
      if (base !== undefined) baseCheck(hostWords('github'), number, readPr(number).base, base);
      const r = withJsonFile({ merge_method: 'merge', sha: head }, (file) => gh(['api', '--method', 'PUT', `repos/${repo}/pulls/${Number(number)}/merge`, '--input', file]));
      if (!r.ok) {
        const text = `${r.err} ${r.out}`;
        if (/HTTP 409/.test(text)) throw hostError(`GitHub refused: #${number}'s head isn't ${head.slice(0, 7)} any more`, 'mr-head-moved', 'someone pushed after your review: review it again: mirai review-mr');
        if (/HTTP 405|HTTP 422/.test(text)) throw hostError(`GitHub can't merge #${number}: ${(/"message":"([^"]{1,200})"/.exec(text)?.[1]) ?? 'not mergeable'}`, 'mr-not-mergeable', `see the ${hostWords('github').long} on GitHub`);
        throw failed('gh api merge', r);
      }
      const out = JSON.parse(r.out || '{}');
      if (out.merged !== true || !SHA.test(out.sha ?? '')) throw hostError('GitHub didn\'t say the merge happened', 'host-failed');
      return { mergeSha: out.sha };
    },
    // Deletes the branch on the host; one that's already gone is fine.
    deleteBranch(branch) {
      const r = gh(['api', '--method', 'DELETE', `repos/${repo}/git/refs/heads/${branch.split('/').map(encodeURIComponent).join('/')}`]);
      if (!r.ok && !/HTTP 404|HTTP 422/.test(r.err ?? '')) throw failed('gh api delete branch', r);
    },
    // Unit 56 (56-31): who this login is on the host (`gh api user`), read-only: the login, or null.
    currentUser({ timeout } = {}) {
      const u = api('user', { timeout });
      return typeof u?.login === 'string' && AUTHOR.test(u.login) ? u.login : null;
    },
    // Unit 56 (56-31): the open MRs in which the host asks `user` for a review (their
    // requested_reviewers name the login), read-only, one page of 100: [{ number, url, title }].
    // A review asked of a team isn't listed (the host names the team, not you).
    reviewRequests({ user, timeout } = {}) {
      if (typeof user !== 'string' || !user) return [];
      const list = api(`repos/${repo}/pulls?state=open&per_page=100`, { timeout }) ?? [];
      if (!Array.isArray(list)) throw hostError(`the host's ${hostWords('github').long} list isn't a list`, 'host-failed');
      return list.filter((p) => Number.isSafeInteger(p?.number) && (p.requested_reviewers ?? []).some((r) => r?.login === user)).map((p) => ({ number: p.number, url: p.html_url ?? null, title: String(p.title ?? '') }));
    },
    // Unit 56 (56-31): the MRs merged since `since` (an ISO time), into any base, read-only: the
    // newest-updated 100 closed ones, those with a merge time. [{ number, url, title, base, head,
    // mergeSha, mergedAt }].
    mergedMrs({ since = null, timeout } = {}) {
      const list = api(`repos/${repo}/pulls?state=closed&sort=updated&direction=desc&per_page=100`, { timeout }) ?? [];
      if (!Array.isArray(list)) throw hostError(`the host's ${hostWords('github').long} list isn't a list`, 'host-failed');
      const from = since ? Date.parse(since) : -Infinity;
      return list.filter((p) => Number.isSafeInteger(p?.number) && p.merged_at && Date.parse(p.merged_at) >= from).map((p) => ({ number: p.number, url: p.html_url ?? null, title: String(p.title ?? ''), base: p.base?.ref ?? null, head: p.head?.ref ?? null, mergeSha: SHA.test(p.merge_commit_sha ?? '') ? p.merge_commit_sha : null, mergedAt: p.merged_at }));
    },
    // Unit 46 (send back): the MR's open comments, for you to tick: the first comment of each
    // unresolved review thread, and the conversation's comments not hidden. One GraphQL call (REST
    // has no resolved state); the query and its variables go in a private file, never an argument.
    listComments(number) {
      const [owner, name] = repo.split('/');
      const r = withJsonFile({ query: GH_COMMENTS_QUERY, variables: { owner, name, number: Number(number) } }, (file) => gh(['api', 'graphql', '--input', file]));
      if (!r.ok) throw failed('gh api graphql (comments)', r);
      const pr = JSON.parse(r.out || '{}')?.data?.repository?.pullRequest;
      if (!pr) throw hostError(`${repo} has no ${longRef(hostWords('github'), number)}`, 'no-mr');
      const threads = (pr.reviewThreads?.nodes ?? []).filter((t) => t && t.isResolved !== true).map((t) => ({ t, c: t.comments?.nodes?.[0] })).filter(({ c }) => c && Number.isSafeInteger(c.databaseId));
      const talk = (pr.comments?.nodes ?? []).filter((c) => c && c.isMinimized !== true && Number.isSafeInteger(c.databaseId));
      return [
        ...threads.map(({ t, c }) => hostComment({ id: `rc-${c.databaseId}`, author: c.author?.login, body: c.body, file: c.path ?? t.path, line: c.line ?? t.line ?? c.originalLine, url: c.url })),
        ...talk.map((c) => hostComment({ id: `ic-${c.databaseId}`, author: c.author?.login, body: c.body, file: null, line: null, url: c.url })),
      ];
    },
  };
}

const GH_COMMENTS_QUERY = 'query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { pullRequest(number: $number) { reviewThreads(first: 100) { nodes { isResolved path line comments(first: 1) { nodes { databaseId author { login } body path line originalLine url } } } } comments(first: 100) { nodes { databaseId author { login } body isMinimized url } } } } }';

// A comment from the host as MIRAI keeps it: { id, author, body, file, line, url }. Everything in
// it is someone else's text: shown through shown(), never signed as yours (unit 46).
export const COMMENT_ID = /^(?:rc|ic|note)-[0-9]{1,20}$/;
export const AUTHOR = /^[A-Za-z0-9][A-Za-z0-9_.[\]-]{0,99}$/;
export function hostComment({ id, author, body, file, line, url }) {
  return {
    id,
    author: typeof author === 'string' && AUTHOR.test(author) ? author : 'unknown',
    body: String(body ?? '').slice(0, 4000),
    file: typeof file === 'string' && file && file.length <= 512 ? file : null,
    line: Number.isSafeInteger(line) && line > 0 ? line : null,
    url: typeof url === 'string' && /^https:\/\/[^\s"'<>\\]{1,500}$/.test(url) ? url : null,
  };
}

// Unit 53 (53-38): the MR's base must be the one the merge expects. Both hosts.
export function baseCheck(words, number, actual, expected) {
  if (actual === expected) return;
  throw hostError(`${words.ref(number)} targets ${actual ?? 'no branch MIRAI can read'}, not ${expected}: MIRAI merges it only into ${expected}`, 'mr-base-mismatch', `retarget it to ${expected} first; a stacked ticket's ${words.short} is retargeted after its parent merges`);
}

// The CI state of a head from its checks (unit 29d).
// Unit 54 (54-51): a mirai-verify check that couldn't run on the host ('host-error') is neither
// failed nor pending: the local result decides.
export function ciState(checks) {
  return hostCiState(checks);
}
export { hostCiState };
function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// The host for a project: { name, hostUrl, repo } from hostConfig, its CLI from the store.
export function hostFor({ config, remoteUrl, store, env, root, cliHome }) {
  if (!remoteUrl) throw hostError('the repo has no remote named origin', 'no-remote', 'add it: git remote add origin <url>');
  const h = hostConfig(config, remoteUrl);
  // Unit 56c (56c-10): each second try goes in the running run's log; an MR body kept for the hand command.
  const hooks = { onRetry: (x) => logHostRetry(store, x), keepBody: (body) => keepMrBody(store, body) };
  if (h.name === 'gitlab') return gitlabHost({ ...h, cli: recordedCli(store, h.name, root), env, ...(cliHome ? { cliHome } : {}), ...hooks }, { runCli, withJsonFile, hostError, failed, hostComment, cleanTitle, baseCheck, retryOnce, transientFailed, commandLine });
  return githubHost({ ...h, cli: recordedCli(store, h.name, root), env, ...(cliHome ? { cliHome } : {}), ...hooks });
}

// Unit 56c (56c-10): a `host_retry` line in the running run's log (none outside a run).
export function logHostRetry(store, { what, status, ok }) {
  try {
    const s = readRunState(store);
    if (!s || !['running', 'paused'].includes(s.state)) return;
    withSeq(store, ({ take, runLine }) => runLine(s.run_id, take(), { item: s.ticket ?? 'run', event: 'host_retry', what, status, ok }));
  } catch {
    // a log line only
  }
}

// Unit 56c (56c-10): a private copy of an MR body in the store, for `--body-file` in the hand command.
export function keepMrBody(store, body) {
  try {
    const dir = join(store.dir, 'host');
    ensurePrivateDir(dir);
    const file = join(dir, `mr-body-${createHash('sha256').update(String(body)).digest('hex').slice(0, 16)}.md`);
    atomicWrite(file, String(body));
    return file;
  } catch {
    return null;
  }
}


// An MR title that can't make the MR a draft (unit 27b): GitLab drafts an MR whose title starts
// with Draft:, [Draft], (Draft) or WIP: (any case, repeated). Both hosts get the same title.
export function cleanTitle(title) {
  let t = String(title);
  for (;;) {
    const next = t.replace(/^\s*(?:\[\s*(?:draft|wip)\s*\]|\(\s*(?:draft|wip)\s*\)|(?:draft|wip)\s*:|draft\s+-)\s*/i, '');
    if (next === t) return t.trim() || 'Untitled';
    t = next;
  }
}
