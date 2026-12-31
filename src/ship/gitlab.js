import { execFileSync } from 'node:child_process';
import { accessSync, constants, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';

import { noConnection } from '../run/faults.js';
import { hostWords } from './words.js';
import { checkStateOf, gitlabVerify, hostCiState, mrPipelineFor, VERIFY_CHECK } from './verify-check.js';

// The GitLab host behind `mirai ship` (unit 27b; Jet's decisions 2026-11-11): gitlab.com, or a
// self-hosted server on its own address, through `glab`. Everything goes through GitLab's API
// (`glab api`): structured JSON back, the body as a JSON file, never an argument, never glab's
// printed text. glab's `mr` subcommands, its `--fill` (which pushes) and anything that downloads
// (Duo, Orbit) are never called: only `glab --version`, `glab auth status` and `glab api`.
//
// Probed on this Mac (2026-11-11, glab 1.130.0): the helper's `get` answers from a HOME-only
// environment; `auth status` exits 0 logged in and 1 for an unknown host or an empty config
// folder; glab's config is in ~/Library/Application Support/glab-cli on a fresh Mac.

// The first release with every credential-helper fix MIRAI relies on: a non-blank username for
// tokens, access-token-only OAuth (1.117.0), and the output from the resolved credential (1.125.0).
export const GLAB_MIN = Object.freeze([1, 125, 0]);

// glab's config folder, found as glab finds it (internal/config/config_file.go): $GLAB_CONFIG_DIR;
// else the legacy ~/.config/glab-cli, only when its config.yml exists; else the XDG config home
// ($XDG_CONFIG_HOME, or ~/Library/Application Support on macOS, ~/.config elsewhere).
export function glabConfigDir(env, home, platform = process.platform) {
  if (typeof env.GLAB_CONFIG_DIR === 'string' && isAbsolute(env.GLAB_CONFIG_DIR)) return env.GLAB_CONFIG_DIR;
  const legacy = join(home, '.config', 'glab-cli');
  if (existsSync(join(legacy, 'config.yml'))) return legacy;
  if (typeof env.XDG_CONFIG_HOME === 'string' && isAbsolute(env.XDG_CONFIG_HOME)) return join(env.XDG_CONFIG_HOME, 'glab-cli');
  return platform === 'darwin' ? join(home, 'Library', 'Application Support', 'glab-cli') : legacy;
}

// Two keys of one host in glab's config.yml: `ca_cert` and `skip_tls_verify`. A line reader, not a
// YAML parser: `hosts:` at the top level, the host as a key under it, its keys under that.
export function glabTls(configDir, host) {
  let text;
  try {
    text = readFileSync(join(configDir, 'config.yml'), 'utf8');
  } catch {
    return { caCert: null, skipTls: false };
  }
  const value = (raw) => {
    let v = raw.trim();
    const q = /^(["'])(.*)\1(?:\s+#.*)?$/.exec(v);
    if (q) return q[2];
    v = v.replace(/\s+#.*$/, '').trim();
    return v;
  };
  const indent = (l) => /^ */.exec(l)[0].length;
  const lines = text.split(/\r?\n/);
  let inHosts = false;
  let hostIndent = null;
  let mine = false;
  const out = {};
  for (const l of lines) {
    if (!l.trim() || /^\s*#/.test(l)) continue;
    const ind = indent(l);
    if (ind === 0) {
      inHosts = /^hosts:\s*$/.test(l);
      mine = false;
      hostIndent = null;
      continue;
    }
    if (!inHosts) continue;
    if (hostIndent === null) hostIndent = ind;
    const m = /^\s*("[^"]*"|'[^']*'|[^:]+):\s*(.*)$/.exec(l);
    if (!m) continue;
    const key = m[1].replace(/^["']|["']$/g, '').trim();
    if (ind === hostIndent) {
      mine = key.toLowerCase() === host.toLowerCase();
      continue;
    }
    if (mine && ind > hostIndent && (key === 'ca_cert' || key === 'skip_tls_verify')) out[key] = value(m[2]);
  }
  return { caCert: out.ca_cert ? out.ca_cert : null, skipTls: /^(true|yes|on|1)$/i.test(out.skip_tls_verify ?? '') };
}

// The project's path for GitLab's API: `group/sub/repo` → `group%2Fsub%2Frepo`.
export const projectPath = (repo) => repo.split('/').map(encodeURIComponent).join('%2F');

// glab's version at `cli` ([major, minor, patch]), or null. glab reads (and makes) its config
// folder even for --version, and exits 2 when it can't (a read-only HOME: the sample app's refresh,
// 2026-11-12): a throwaway folder, removed after, so your own config is never touched.
export function glabVersion(cli) {
  const dir = mkdtempSync(join(tmpdir(), 'mirai-glab-'));
  try {
    const out = execFileSync(cli, ['--version'], { cwd: '/', env: { PATH: '/usr/bin:/bin', HOME: dir, GLAB_CONFIG_DIR: join(dir, 'glab-cli'), GLAB_CHECK_UPDATE: 'false', GLAB_SEND_TELEMETRY: 'false', GLAB_SHOW_WHATS_NEW: 'false', NO_COLOR: '1' }, encoding: 'utf8', timeout: 20_000, stdio: ['ignore', 'pipe', 'ignore'] });
    const m = /(\d+)\.(\d+)\.(\d+)/.exec(out);
    return m ? m.slice(1, 4).map(Number) : null;
  } catch {
    return null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// [major, minor, patch] a before b.
export function olderThan(a, b) {
  for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
}

// Unit 56 (56-31): a GitLab username as the report compares it.
const USERNAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;

const STATES = Object.freeze({ opened: 'open', closed: 'closed', merged: 'merged', locked: 'locked' });

// GitLab learns of a pushed branch in a background job: on a busy server, an MR opened seconds
// after the push can be refused "source_branch does not exist" (P2, 2026-11-11, a local GitLab CE).
// That one refusal is tried again, about 30 s in all. Nothing is made by a refused create.
export const openRetry = { delaysMs: [1000, 2000, 3000, 4000, 5000, 5000, 5000, 5000] };
const NO_SOURCE = /source_branch\W{0,6}does not exist/i;
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Unit 53 (53-39): GitLab's own draft marker. GitLab drafts an MR whose title starts with any of
// the forms cleanTitle strips (Draft:, [Draft], (Draft), WIP:); MIRAI writes the first.
const DRAFT = 'Draft: ';
const DRAFT_TITLE = /^\s*(?:\[\s*(?:draft|wip)\s*\]|\(\s*(?:draft|wip)\s*\)|(?:draft|wip)\s*:|draft\s+-)/i;
const isDraft = (m) => m?.draft === true || m?.work_in_progress === true || DRAFT_TITLE.test(String(m?.title ?? ''));

// `deps`: { runCli, withJsonFile, hostError, failed, hostComment, cleanTitle, baseCheck } from
// host.js (shared with the GitHub host; passed in, as host.js imports this file).
// Unit 56c (56c-10, F175): `onRetry`, `keepBody` and `wait` as for the GitHub host; GET reads and an
// MR's create (after a find) and edit are tried once more after a passing fault, a merge never.
export function gitlabHost({ hostUrl, repo, cli, env, cliHome = env.HOME, onRetry = () => {}, keepBody = () => null, wait }, deps) {
  const { runCli, withJsonFile, hostError, failed, hostComment } = deps;
  const again = (what, call, before) => (deps.retryOnce ? deps.retryOnce(what, call, { onRetry, ...(wait ? { wait } : {}), before }) : call());
  const host = new URL(hostUrl).host;
  const configDir = glabConfigDir(env, cliHome);
  // No phoning home: glab's update check runs after any command, telemetry and the what's-new
  // notice are on by default. Nothing from the project's environment (GITLAB_TOKEN would beat
  // your stored login).
  const quiet = { GLAB_CHECK_UPDATE: 'false', GLAB_SEND_TELEMETRY: 'false', GLAB_SHOW_WHATS_NEW: 'false', GLAB_NO_PROMPT: '1' };
  const cenv = { PATH: '/usr/bin:/bin', HOME: cliHome, GLAB_CONFIG_DIR: configDir, GITLAB_HOST: hostUrl, NO_COLOR: '1', LANG: 'C', ...quiet };
  const glab = (args, o) => runCli(cli, args, cenv, o);
  const project = `projects/${projectPath(repo)}`;
  // One API call: JSON back, or null for a 404 that `missing` accepts.
  // Unit 56 (56-33): `timeout` for the report's reads (10 s each); every other caller as before.
  const api = (method, path, { body, missing = null, retry = null, timeout, again: what = method === 'GET' ? 'api-read' : null, before = null } = {}) => {
    const call = (file) => glab(['api', '--hostname', host, '--method', method, ...(file ? ['--header', 'Content-Type: application/json', '--input', file] : []), path], timeout ? { timeout } : undefined);
    const plain = () => (body === undefined ? call(null) : withJsonFile(body, call));
    const once = what ? () => again(what, plain, before) : plain;
    let r = once();
    if (r.found) return { found: r.found };
    for (const ms of retry ? openRetry.delaysMs : []) {
      if (r.ok || !retry.test(`${r.err} ${r.out}`)) break;
      sleep(ms);
      r = once();
    }
    if (r.ok) return JSON.parse(r.out || 'null');
    if (missing && /\b404\b/.test(r.err ?? '') && missing.test(`${r.err} ${r.out}`)) return null;
    if (/\b404\b/.test(r.err ?? '') && /Project Not Found/i.test(`${r.err} ${r.out}`)) throw hostError(`${repo} isn't on ${host}, or your login can't see it`, 'host-failed', 'check the remote and that glab is logged in as a member of the project');
    if (r.transient && deps.transientFailed) throw deps.transientFailed(`glab api ${method} ${path}`, r, what === 'mr-create' || what === 'mr-update' ? handCommand(what, path, body) : null);
    throw failed(`glab api ${method} ${path}`, r);
  };
  const findMrOf = (branch) => {
    const list = api('GET', `${project}/merge_requests?source_branch=${encodeURIComponent(branch)}&state=all&order_by=created_at&sort=desc&per_page=100`, { again: 'mr-find' });
    if (!Array.isArray(list)) throw hostError('the host\'s merge request list isn\'t a list', 'host-failed');
    const mrs = list.filter((m) => m.source_branch === branch).map((m) => ({ number: m.iid, state: STATES[m.state] ?? String(m.state), url: m.web_url, body: m.description ?? '', title: m.title ?? '', base: m.target_branch, head: m.sha, mergeSha: m.squash_commit_sha ?? m.merge_commit_sha ?? null }));
    return mrs.find((m) => m.state === 'open') ?? mrs.sort((a, b) => b.number - a.number)[0] ?? null;
  };
  // Unit 56c (56c-10): the hand command after a create or edit failed twice.
  const handCommand = (what, path, body) => {
    const file = keepBody(body?.description ?? '') ?? '<the body>';
    if (what === 'mr-create') return `${deps.commandLine(['glab', 'mr', 'create', '--repo', repo, '--source-branch', body.source_branch, '--target-branch', body.target_branch, '--title', body.title, '--description', `$(cat ${file})`]).replace(/'\$\(cat ([^)]*)\)'/, '"$(cat $1)"')} (branch ${body.source_branch})`;
    const iid = /merge_requests\/(\d+)$/.exec(path)?.[1] ?? '<number>';
    return deps.commandLine(['glab', 'mr', 'update', iid, '--repo', repo, '--title', body.title ?? '', '--description', `$(cat ${file})`]).replace(/'\$\(cat ([^)]*)\)'/, '"$(cat $1)"');
  };
  // One read of the MR (no wait for its merge status): setDraft, retarget, the merge's base check.
  const readMr = (number) => {
    const m = api('GET', `${project}/merge_requests/${Number(number)}`, { missing: /Not Found/i });
    if (!m) throw hostError(`${repo} has no merge request !${number}`, 'no-mr');
    return m;
  };
  // A job's log is text, not JSON: its last 64 KB, for mirai-verify's marker lines (54-51, 54-57).
  const traceOf = (jobId) => {
    const r = glab(['api', '--hostname', host, '--method', 'GET', `${project}/jobs/${Number(jobId)}/trace`]);
    return r.ok ? String(r.out).slice(-64 * 1024) : '';
  };
  let tls = null;
  const readTls = () => {
    if (tls) return tls;
    const t = glabTls(configDir, host);
    if (t.skipTls) throw hostError(`glab's config turns certificate checks off for ${host} (skip_tls_verify)`, 'tls-off', 'MIRAI never pushes without checking the server\'s certificate: remove skip_tls_verify, and set ca_cert to your company\'s certificate authority file instead');
    if (t.caCert !== null) {
      let ok = isAbsolute(t.caCert);
      try {
        ok = ok && statSync(t.caCert).isFile();
        accessSync(t.caCert, constants.R_OK);
      } catch {
        ok = false;
      }
      if (!ok) throw hostError(`glab's ca_cert for ${host} isn't an absolute path to a readable file`, 'bad-ca', `fix it: glab config set ca_cert /absolute/path/to/ca.pem --host ${host}`);
    }
    tls = t;
    return t;
  };
  const self = {
    name: 'gitlab',
    renderAs: 'gitlab',
    words: hostWords('gitlab'),
    hostUrl,
    repo,
    pushUrl: `${hostUrl}/${repo}.git`,
    helper: { command: cli, home: cliHome, configDir, configVar: 'GLAB_CONFIG_DIR', vars: quiet },
    get ca() {
      return readTls().caCert;
    },
    checkAuth() {
      const v = glab(['--version']);
      const m = /(\d+)\.(\d+)\.(\d+)/.exec(v.out ?? '');
      const have = m ? m.slice(1, 4).map(Number) : null;
      if (!v.ok || !have || olderThan(have, GLAB_MIN)) throw hostError(`glab ${have ? have.join('.') : '(version unknown)'} is older than ${GLAB_MIN.join('.')}, the first with the credential-helper fixes MIRAI needs`, 'glab-old', 'upgrade glab, then run: mirai init --refresh');
      readTls();
      const r = glab(['auth', 'status', '--hostname', host]);
      if (!r.ok && noConnection(r.err)) throw failed('glab auth status', r);
      // Not logged in, or the server unreachable: P2 showed a missing ca_cert ends here too.
      if (!r.ok) throw hostError(`glab can't use a login to ${host}: it isn't logged in, or can't reach the server`, 'glab-auth', `see why: glab auth status --hostname ${host}. Not logged in: glab auth login --hostname ${host}. A server with your company's certificate: glab config set ca_cert /absolute/path/to/ca.pem --host ${host}`);
    },
    // Unit 47 (Scope 1, the public-repo note): 'public', 'internal' or 'private', as the host says.
    visibility() {
      const v = api('GET', project)?.visibility;
      return ['public', 'internal', 'private'].includes(v) ? v : null;
    },
    branchTip(branch) {
      const b = api('GET', `${project}/repository/branches/${encodeURIComponent(branch)}`, { missing: /Branch Not Found/i });
      const sha = b?.commit?.id ?? null;
      if (sha !== null && !/^[0-9a-f]{40}$/.test(sha)) throw hostError('the host named a branch tip MIRAI can\'t read', 'host-failed');
      return sha;
    },
    // An open MR first, else the newest.
    findMr(branch) {
      return findMrOf(branch);
    },
    // Unit 53 (53-39): `draft` opens it as a draft. GitLab has no draft switch on create; its
    // marker is the title's `Draft: ` prefix, put on after cleaning (cleanTitle strips it from
    // MIRAI's titles). Without it the call is the same as before 53.
    openMr({ base, head, title, body, draft = false }) {
      const t = draft ? `${DRAFT}${deps.cleanTitle(title)}` : title;
      const m = api('POST', `${project}/merge_requests`, {
        body: { source_branch: head, target_branch: base, title: t, description: body }, retry: NO_SOURCE, again: 'mr-create',
        // 56c-10: an open MR the first try made is found first, never made twice.
        before: () => {
          try {
            const found = findMrOf(head);
            return found && found.state === 'open' && found.base === base ? found : null;
          } catch {
            return null;
          }
        },
      });
      if (m?.found) return { number: m.found.number, url: m.found.url };
      if (!Number.isInteger(m?.iid) || typeof m.web_url !== 'string') throw hostError('GitLab didn\'t name the new merge request', 'host-failed');
      return { number: m.iid, url: m.web_url };
    },
    updateMr(number, { title, body }) {
      api('PUT', `${project}/merge_requests/${Number(number)}`, { body: { title, description: body }, again: 'mr-update' });
    },
    // Unit 53 (53-39): a draft marked ready (`on` false) or back to a draft (`on` true), through
    // the title, as GitLab marks drafts. The MR is read first: nothing is written when it's
    // already in that state.
    setDraft(number, on) {
      const m = readMr(number);
      if (isDraft(m) === Boolean(on)) return;
      const clean = deps.cleanTitle(m.title ?? '');
      api('PUT', `${project}/merge_requests/${Number(number)}`, { body: { title: on ? `${DRAFT}${clean}` : clean } });
    },
    // Unit 53 (53-37, 53-39): the MR's target branch changed to `base`, after reading the current
    // one (GitLab may have retargeted it already); nothing is written when it's equal. Returns
    // { changed, from }.
    retarget(number, base) {
      const from = readMr(number).target_branch ?? null;
      if (from === base) return { changed: false, from };
      api('PUT', `${project}/merge_requests/${Number(number)}`, { body: { target_branch: base } });
      return { changed: true, from };
    },
    // Unit 53 (53-39): a note on the MR; the body through a private JSON file.
    comment(number, body) {
      api('POST', `${project}/merge_requests/${Number(number)}/notes`, { body: { body } });
    },
    // Unit 53 (53-33): the MR closed (mirai restart), unmerged.
    closeMr(number) {
      api('PUT', `${project}/merge_requests/${Number(number)}`, { body: { state_event: 'close' } });
    },
    // Unit 29d: the MR for the review and the merge (as the GitHub host's): its state, head,
    // whether it can be merged, and the head pipeline as CI. Unit 53: its `base` (the target
    // branch) and whether it's a `draft`.
    mrState(number) {
      let m = null;
      for (let i = 0; i < 6; i++) {
        m = api('GET', `${project}/merge_requests/${Number(number)}`, { missing: /Not Found/i });
        if (!m || m.state !== 'opened' || !['checking', 'unchecked', 'preparing', 'approvals_syncing'].includes(m.detailed_merge_status)) break;
        sleep(2000);
      }
      if (!m) throw hostError(`${repo} has no merge request !${number}`, 'no-mr');
      if (!/^[0-9a-f]{40}$/.test(m.sha ?? '')) throw hostError('the host named a head MIRAI can\'t read', 'host-failed');
      const state = STATES[m.state] ?? String(m.state);
      const dms = m.detailed_merge_status;
      const WHY = { conflict: 'it has conflicts with its base', draft_status: 'it\'s a draft', not_approved: 'it needs an approval', discussions_not_resolved: 'it has open threads', ci_must_pass: 'its pipeline must pass first', ci_still_running: 'its pipeline is still running', need_rebase: 'it needs a rebase', blocked_status: 'another MR blocks it', not_open: 'it isn\'t open' };
      // Unit 54 (54-23, 54-58): the MR pipeline for the head (a branch pipeline for the same sha
      // doesn't count), and its job named exactly mirai-verify. A skipped or manual pipeline is no
      // CI at all for the merge gate ('none'), never a pass.
      const pipes = state === 'open' ? (api('GET', `${project}/merge_requests/${Number(number)}/pipelines?per_page=50`, { missing: /Not Found/i }) ?? []) : [];
      const p = mrPipelineFor(pipes, m.sha, m.head_pipeline ?? null) ?? (state === 'open' ? null : m.head_pipeline ?? null);
      const ps = p?.status;
      let verify = { state: 'none', rule: null, reason: null, result: null };
      if (p && Number.isSafeInteger(p.id) && state === 'open') {
        const jobs = api('GET', `${project}/pipelines/${p.id}/jobs?per_page=100&include_retried=false`, { missing: /Not Found/i }) ?? [];
        const job = (Array.isArray(jobs) ? jobs : []).filter((j) => j?.name === VERIFY_CHECK).sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0))[0] ?? null;
        const done = job && ['failed', 'success', 'canceled'].includes(job.status);
        verify = gitlabVerify(job, done && Number.isSafeInteger(job.id) ? traceOf(job.id) : '');
      }
      const pipeState = ps === 'success' ? 'passed' : ['failed', 'canceled'].includes(ps) ? 'failed' : ['skipped', 'manual'].includes(ps) ? null : 'pending';
      const checks = [
        ...(p && pipeState ? [{ name: `pipeline ${p.id ?? ''}`.trim(), state: pipeState }] : []),
        ...(verify.state !== 'none' ? [{ name: VERIFY_CHECK, state: checkStateOf(verify) }] : []),
      ];
      // The pipeline fails when mirai-verify could only fail as a host error: that's the job's, not
      // a red pipeline (54-51).
      if (verify.state === 'host-error' && checks[0]?.state === 'failed' && checks[0].name !== VERIFY_CHECK) checks[0].state = 'host-error';
      const ci = hostCiState(checks);
      return { state, head: m.sha, ...(state === 'merged' && /^[0-9a-f]{40}$/.test(m.merge_commit_sha ?? '') ? { mergeSha: m.merge_commit_sha } : {}), base: m.target_branch ?? null, draft: isDraft(m), mergeable: state === 'open' ? (dms === 'mergeable' ? true : ['checking', 'unchecked', 'preparing'].includes(dms) ? null : false) : false, why: dms === 'mergeable' ? null : WHY[dms] ?? (dms ? `GitLab says ${dms}` : null), ci: { state: ci, checks }, verify };
    },
    // Unit 54 (54-19): the project's default branch, or null.
    defaultBranch() {
      return api('GET', project)?.default_branch ?? null;
    },
    // Unit 54 (54-53): merge commits, not fast-forward or rebase, and squash not forced.
    mergeSettings() {
      const pr = api('GET', project);
      if (!pr) throw hostError(`${repo} can't be read on ${host}`, 'host-failed');
      if (pr.merge_method && pr.merge_method !== 'merge') return { ok: false, why: `the merge method is ${pr.merge_method}`, setting: 'Settings → Merge requests → Merge method: "Merge commit"' };
      if (pr.squash_option === 'always') return { ok: false, why: 'squash is forced', setting: 'Settings → Merge requests → Squash commits when merging: not "Require"' };
      return { ok: true, why: null, setting: null };
    },
    // Unit 54 (54-21, 54-26, 54-58): read-only facts for doctor's merge gate. Variables: names and
    // the protected flag only, never a value. { host, visibility, defaultBranch, settings,
    // variables: [{ key, protected }] | null, jobTokenPush, ciFile: text | null, verifyFile: text | null }.
    gateFacts({ integration }) {
      const pr = api('GET', project);
      if (!pr) throw hostError(`${repo} can't be read on ${host}`, 'host-failed');
      const settings = { only_allow_merge_if_pipeline_succeeds: pr.only_allow_merge_if_pipeline_succeeds === true, allow_merge_on_skipped_pipeline: pr.allow_merge_on_skipped_pipeline === true, ci_config_path: typeof pr.ci_config_path === 'string' && pr.ci_config_path ? pr.ci_config_path : null, merge_method: pr.merge_method ?? null, squash_option: pr.squash_option ?? null };
      let variables = null;
      try {
        const list = api('GET', `${project}/variables?per_page=100`, { missing: /Not Found|Forbidden/i });
        variables = Array.isArray(list) ? list.map((v) => ({ key: String(v?.key ?? '').slice(0, 100), protected: v?.protected === true })) : null;
      } catch {
        variables = null; // needs a maintainer: unknown
      }
      let jobTokenPush = null;
      if (typeof pr.ci_push_repository_for_job_token_allowed === 'boolean') jobTokenPush = pr.ci_push_repository_for_job_token_allowed;
      // The CI files on the integration branch (unit 54 rehearsal R5): a GitLab MR pipeline runs its
      // source branch's .gitlab-ci.yml, and MIRAI's branches start from the integration branch, so
      // the job there is the job that runs (the default branch's copy doesn't matter).
      const ref = integration ?? pr.default_branch;
      const fileAt = (path) => {
        if (!ref) return null;
        const r = glab(['api', '--hostname', host, '--method', 'GET', `${project}/repository/files/${encodeURIComponent(path)}/raw?ref=${encodeURIComponent(ref)}`]);
        return r.ok ? r.out.slice(0, 256 * 1024) : null;
      };
      return { host: 'gitlab', integration, visibility: pr.visibility ?? null, defaultBranch: pr.default_branch ?? null, settings, variables, jobTokenPush, ciFile: fileAt('.gitlab-ci.yml'), verifyFile: fileAt('.mirai/ci/gitlab-verify.yml') };
    },
    // Merges with a merge commit, only if the head is still `head` (GitLab's own sha check), and
    // removes the source branch. Returns { mergeSha }.
    // Unit 53 (53-38): with `base`, the MR's target is read first and must be it (a stacked child
    // never merges into its parent's branch); a mismatch is `mr-base-mismatch`, before any merge call.
    mergeMr(number, { head, base }) {
      if (!/^[0-9a-f]{40}$/.test(head ?? '')) throw new TypeError('the head is a full commit id');
      if (base !== undefined) deps.baseCheck(hostWords('gitlab'), number, readMr(number).target_branch ?? null, base);
      let m;
      try {
        m = api('PUT', `${project}/merge_requests/${Number(number)}/merge`, { body: { sha: head, should_remove_source_branch: true, squash: false } });
      } catch (err) {
        const text = String(err.message ?? '');
        if (/\b409\b|SHA does not match/i.test(text)) throw hostError(`GitLab refused: !${number}'s head isn't ${head.slice(0, 7)} any more`, 'mr-head-moved', 'someone pushed after your review: review it again: mirai review-mr');
        if (/\b405\b|\b406\b|\b422\b/.test(text)) throw hostError(`GitLab can't merge !${number}`, 'mr-not-mergeable', 'see the merge request on GitLab');
        throw err;
      }
      const sha = m?.merge_commit_sha ?? null;
      if (m?.state !== 'merged' || !/^[0-9a-f]{40}$/.test(sha ?? '')) throw hostError('GitLab didn\'t say the merge happened', 'host-failed');
      return { mergeSha: sha };
    },
    // Deletes the branch on the host; one that's already gone is fine.
    deleteBranch(branch) {
      api('DELETE', `${project}/repository/branches/${encodeURIComponent(branch)}`, { missing: /Branch Not Found|Not Found/i });
    },
    // Unit 46 (send back): the MR's open comments, as the GitHub host's: the first note of each
    // discussion that isn't resolved, never a system note (a push, a label). Through `glab api`,
    // with glab's own config folder as above (GLAB_CONFIG_DIR).
    // Unit 56 (56-31): who this login is on the host (`glab api user`), read-only: the username, or null.
    currentUser({ timeout } = {}) {
      const u = api('GET', 'user', { timeout });
      return typeof u?.username === 'string' && USERNAME.test(u.username) ? u.username : null;
    },
    // Unit 56 (56-31): the open MRs in which the host asks `user` for a review (its reviewers name
    // the username), read-only, one page of 100: [{ number, url, title }].
    reviewRequests({ user, timeout } = {}) {
      if (typeof user !== 'string' || !user) return [];
      const list = api('GET', `${project}/merge_requests?state=opened&reviewer_username=${encodeURIComponent(user)}&per_page=100`, { timeout });
      if (!Array.isArray(list)) throw hostError('the host\'s merge request list isn\'t a list', 'host-failed');
      return list.filter((m) => Number.isSafeInteger(m?.iid) && (m.reviewers ?? []).some((r) => r?.username === user)).map((m) => ({ number: m.iid, url: m.web_url ?? null, title: String(m.title ?? '') }));
    },
    // Unit 56 (56-31): the MRs merged since `since` (an ISO time), into any target, read-only: the
    // newest-updated 100. [{ number, url, title, base, head, mergeSha, mergedAt }].
    mergedMrs({ since = null, timeout } = {}) {
      const list = api('GET', `${project}/merge_requests?state=merged&order_by=updated_at&sort=desc&per_page=100${since ? `&updated_after=${encodeURIComponent(since)}` : ''}`, { timeout });
      if (!Array.isArray(list)) throw hostError('the host\'s merge request list isn\'t a list', 'host-failed');
      const from = since ? Date.parse(since) : -Infinity;
      const sha = (x) => (/^[0-9a-f]{40}$/.test(x ?? '') ? x : null);
      return list.filter((m) => Number.isSafeInteger(m?.iid) && m.merged_at && Date.parse(m.merged_at) >= from).map((m) => ({ number: m.iid, url: m.web_url ?? null, title: String(m.title ?? ''), base: m.target_branch ?? null, head: m.source_branch ?? null, mergeSha: sha(m.merge_commit_sha) ?? sha(m.squash_commit_sha), mergedAt: m.merged_at }));
    },
    listComments(number) {
      const list = api('GET', `${project}/merge_requests/${Number(number)}/discussions?per_page=100`, { missing: /Not Found/i });
      if (list === null) throw hostError(`${repo} has no merge request !${number}`, 'no-mr');
      if (!Array.isArray(list)) throw hostError('the host\'s discussion list isn\'t a list', 'host-failed');
      const out = [];
      for (const d of list) {
        const n = Array.isArray(d?.notes) ? d.notes[0] : null;
        if (!n || n.system === true || !Number.isSafeInteger(n.id)) continue;
        if (n.resolvable === true && n.resolved === true) continue;
        const pos = n.position ?? null;
        out.push(hostComment({ id: `note-${n.id}`, author: n.author?.username, body: n.body, file: pos?.new_path ?? pos?.old_path ?? null, line: pos?.new_line ?? pos?.old_line ?? null, url: null }));
      }
      return out;
    },
  };
  return self;
}
