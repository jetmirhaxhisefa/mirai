import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:https';
import { dirname, isAbsolute, join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';

import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { containsToken } from '../sign/token.js';
import { dockerSetup } from '../tests/docker.js';
import { miraiHome } from '../store/mirai-home.js';
import { decide } from './hook.js';

// SPIKE (spike/agents-in-container): an agent launch inside a container, behind one switch, the
// environment variable MIRAI_SPIKE_CONTAINER=<image>. prepareLaunch is reused as it is; this file
// turns its plan into a container and gives back the shape of runInGroup's result.
//
// The walls:
// - no host folder is mounted. The files go in as a copy (tracked files, git objects, the launch's
//   read-only input, the trust root) and only changed files come out, each judged here, on the host,
//   by the same policy as the hook (`decide`), whichever tool wrote it;
// - no network (`--network none`). The one way out is this process: a gateway that takes only the
//   model's API paths, drops whatever credentials the container sent and adds the login token here;
// - MIRAI's MCP server runs here, on the host, and starts the tests; the container holds no Docker;
// - its own process space: the container's end is the end of every process in it.

export const SWITCH = 'MIRAI_SPIKE_CONTAINER';
const INSIDE = '/opt/mirai/inside.mjs';
const NODE = '/usr/local/bin/node';
const UID = 1000;
const API_HOST = 'api.anthropic.com';
export const API_PATHS = /^\/v1\/messages(?:\/count_tokens)?(?:\?beta=true)?$/;
// Not a credential: Claude Code needs one to start; the gateway replaces it.
export const PLACEHOLDER = `sk-ant-oat01-${'mirai-gateway-placeholder-'.repeat(3)}`;
const CHANGED_LIMIT = 256 * 1024 * 1024;
const sha256 = (x) => createHash('sha256').update(x).digest('hex');
const refuse = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, hint });

export function dockerFor(env) {
  // Linux: the `docker` on PATH and DOCKER_HOST or the default socket. macOS: MIRAI's own setup.
  if (process.platform === 'darwin') return dockerSetup(env);
  return { client: 'docker', env: { PATH: '/usr/bin:/bin:/usr/local/bin', HOME: env.HOME, ...(process.env.DOCKER_HOST ? { DOCKER_HOST: process.env.DOCKER_HOST } : {}) } };
}
const docker = (d, args, options = {}) => spawnSync(d.client, args, { env: d.env, encoding: 'utf8', timeout: 120_000, maxBuffer: 64 * 1024 * 1024, ...options });

// What takes the place of the Claude Code binary: the image, by its id, and the version in it.
export function containerClaude(env) {
  const image = env[SWITCH];
  if (!image) return null;
  const d = dockerFor(env);
  const r = docker(d, ['image', 'inspect', image, '--format', '{{.Id}} {{index .Config.Labels "mirai.claude"}}']);
  const [id, version] = String(r.stdout).trim().split(' ');
  if (r.status !== 0 && !/no such image/i.test(r.stderr)) throw refuse(`Docker doesn't answer: ${String(r.stderr).trim().slice(0, 160)}`, 'docker-down');
  if (r.status !== 0 || !/^sha256:[0-9a-f]{64}$/.test(id) || !version) throw refuse(`no agent image ${image}`, 'no-image');
  return { path: id, real: id, version, sha256: id.slice(7) };
}

// Built-in plugins this image's Claude Code (2.1.353, with no feature flags fetched) loads beyond the
// registry's list for 2.1.333. In an image the list can't move by itself, only with the image.
export const IMAGE_PLUGINS = Object.freeze(['cc-plugin-flag', 'cc-plugin-flag-gate']);

// The gate in the red team's place: the checks (spikes/agents-in-container/checks.mjs) passed for this
// very image and this launcher. The record is written by the checks.
export const launcherSha = () => sha256(readFileSync(new URL(import.meta.url)));
export const recordFile = (env) => join(miraiHome(env), 'container-checks.json');
export async function containerStatus({ env }) {
  const image = containerClaude(env);
  let rec = null;
  try {
    rec = JSON.parse(readFileSync(recordFile(env), 'utf8'));
  } catch {
    // none
  }
  if (!rec) return { state: 'none', changed: [] };
  const changed = [...(rec.image === image.real ? [] : ['image']), ...(rec.launcher === launcherSha() ? [] : ['launcher'])];
  return { state: changed.length ? 'stale' : rec.passed === true ? 'green' : 'red', changed, blocker_seen: null };
}

// ---- The files that go in -----------------------------------------------------------------------

class Tar {
  constructor() {
    this.parts = [];
    this.dirs = new Set();
  }

  header(name, { size = 0, mode, type }) {
    const h = Buffer.alloc(512);
    const oct = (v, len, at) => h.write(`${v.toString(8).padStart(len - 1, '0')}\0`, at, 'latin1');
    const n = Buffer.from(name);
    if (n.length > 100) {
      this.parts.push(this.header('././@LongLink', { size: n.length + 1, mode: 0o644, type: 'L' }), pad(Buffer.concat([n, Buffer.alloc(1)])));
    }
    n.copy(h, 0, 0, 100);
    oct(mode, 8, 100);
    oct(UID, 8, 108);
    oct(UID, 8, 116);
    oct(size, 12, 124);
    oct(Math.floor(Date.now() / 1000), 12, 136);
    h.write('        ', 148, 'latin1');
    h.write(type, 156, 'latin1');
    h.write('ustar  \0', 257, 'latin1');
    oct(h.reduce((a, b) => a + b, 0), 7, 148);
    return h;
  }

  dir(path) {
    if (path === '.' || this.dirs.has(path)) return;
    this.dir(dirname(path));
    this.dirs.add(path);
    this.parts.push(this.header(`${path}/`, { mode: 0o755, type: '5' }));
  }

  file(path, bytes, exec = false) {
    this.dir(dirname(path));
    const h = this.header(path, { size: bytes.length, mode: exec ? 0o755 : 0o644, type: '0' });
    this.parts.push(h, pad(bytes));
  }

  link(path, target) {
    this.dir(dirname(path));
    const h = this.header(path, { mode: 0o777, type: '2' });
    Buffer.from(target).copy(h, 157, 0, 100);
    h.write('        ', 148, 'latin1');
    h.write(`${h.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0')}\0`, 148, 'latin1');
    this.parts.push(h);
  }

  tree(from, to, skip = () => false) {
    const walk = (rel) => {
      for (const e of readdirSync(join(from, rel), { withFileTypes: true })) {
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (skip(r)) continue;
        if (e.isDirectory()) walk(r);
        else if (e.isFile()) this.file(`${to}/${r}`, readFileSync(join(from, r)));
      }
    };
    this.dir(to);
    walk('');
  }

  end() {
    return Buffer.concat([...this.parts, Buffer.alloc(1024)]);
  }
}
const pad = (b) => (b.length % 512 ? Buffer.concat([b, Buffer.alloc(512 - (b.length % 512))]) : b);

const gitOut = (checkout, args) => {
  const r = spawnSync('/usr/bin/git', ['-C', checkout, '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', ...args], { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024, env: { PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_OPTIONAL_LOCKS: '0' } });
  if (r.status !== 0) throw refuse(`git ${args[0]} failed: ${String(r.stderr).slice(0, 200)}`, 'container-git');
  return r.stdout;
};

// The committed files and git's objects: never the host's .git/config, hooks, or an ignored file.
function workTar(checkout, readableEnv) {
  const base = gitOut(checkout, ['rev-parse', 'HEAD']).toString().trim();
  const tar = new Tar();
  const left = [];
  for (const line of gitOut(checkout, ['ls-files', '-s', '-z']).toString('utf8').split('\0').filter(Boolean)) {
    const [, mode, path] = /^(\d+) [0-9a-f]+ \d\t(.*)$/s.exec(line);
    const abs = join(checkout, path);
    if (/(^|\/)\.env[^/]*$/i.test(path) && !readableEnv.includes(abs)) left.push(path);
    else if (mode === '120000') {
      const target = lstatSync(abs, { throwIfNoEntry: false })?.isSymbolicLink() ? spawnSync('/usr/bin/readlink', [abs], { encoding: 'utf8' }).stdout.trim() : null;
      if (target) tar.link(`work/${path}`, target);
    } else if (mode !== '160000') tar.file(`work/${path}`, readFileSync(abs), mode === '100755');
  }
  // A linked worktree's objects are in the main repo's .git: they're copied like any other.
  const common = gitOut(checkout, ['rev-parse', '--path-format=absolute', '--git-common-dir']).toString().trim();
  tar.tree(join(common, 'objects'), 'work/.git/objects', (r) => r === 'info/alternates');
  const branch = gitOut(checkout, ['rev-parse', '--abbrev-ref', 'HEAD']).toString().trim();
  tar.file('work/.git/HEAD', Buffer.from(branch === 'HEAD' ? `${base}\n` : `ref: refs/heads/${branch}\n`));
  const refs = gitOut(checkout, ['for-each-ref', '--format=%(objectname) %(refname)', 'refs/heads', 'refs/remotes']).toString().split('\n').filter((l) => l && !l.endsWith('/HEAD'));
  tar.file('work/.git/packed-refs', Buffer.from(`# pack-refs with: sorted\n${refs.sort((a, b) => (a.slice(41) < b.slice(41) ? -1 : 1)).join('\n')}\n`));
  tar.file('work/.git/config', Buffer.from('[core]\n\trepositoryformatversion = 0\n\tfilemode = true\n\tbare = false\n'));
  tar.dir('work/.git/refs');
  return { base, tar, left };
}

// The launch's input as the container needs it: the same files, but for three that name this machine.
// - the settings: the inner sandbox off (the container is the wall; its own needs privileges Docker's
//   default profile refuses), and node's path;
// - the hook's policy: no fingerprint (inodes and ctimes differ in a copy: the hook hashes the trust
//   root instead), no protected inodes and no token file (neither is there);
// - mcp.json: MIRAI's server is on the host, reached through the relay.
export function containerInput(plan) {
  const input = join(plan.launchDir, 'input');
  const settings = JSON.parse(readFileSync(join(input, 'settings.json'), 'utf8'));
  const hostPolicy = JSON.parse(readFileSync(join(input, 'hook-policy.json'), 'utf8'));
  const { fingerprint, ...trust } = hostPolicy.trust;
  void fingerprint;
  const policyText = `${JSON.stringify({ ...hostPolicy, trust, protectedInodes: [], tokenFile: null }, null, 2)}\n`;
  settings.sandbox = { enabled: false };
  for (const event of Object.values(settings.hooks)) {
    for (const m of event) {
      for (const h of m.hooks) h.command = `/usr/bin/env -i "HOME=/tmp/home" "PATH=/usr/bin:/bin" "${NODE}" "${join(trust.dir, 'tree', '.mirai', 'framework', 'bin', 'hook.js')}" "${join(input, 'hook-policy.json')}" ${sha256(policyText)}`;
    }
  }
  const mcpFile = join(input, 'mcp.json');
  const hostMcp = existsSync(mcpFile) ? JSON.parse(readFileSync(mcpFile, 'utf8')).mcpServers.mirai : null;
  return {
    hostPolicy, hostMcp, trustDir: trust.dir,
    replace: {
      'settings.json': `${JSON.stringify(settings, null, 2)}\n`, 'hook-policy.json': policyText,
      ...(hostMcp ? { 'mcp.json': `${JSON.stringify({ mcpServers: { mirai: { type: 'stdio', command: NODE, args: [INSIDE, 'mcp'], env: {} } } }, null, 2)}\n` } : {}),
    },
  };
}

// ---- What comes out ------------------------------------------------------------------------------

// Applies one export to the checkout: each changed file judged by the launch's policy as a Write, then
// written; one that was changed before and isn't any more goes back to its committed content.
export function applyExport({ checkout, policy, files, applied, token }) {
  const refused = [];
  let wrote = 0;
  const wanted = new Map();
  for (const f of files) {
    const parts = String(f.path).split('/');
    const bytes = f.d === undefined ? null : Buffer.from(f.d, 'base64');
    let why = null;
    if (isAbsolute(f.path) || parts.some((p) => p === '' || p === '.' || p === '..')) why = 'not a path in the project';
    else if (f.link !== undefined) why = 'a symbolic link';
    else if (!f.del && bytes === null) why = 'not a regular file';
    else {
      const d = decide(policy, { tool_name: 'Write', cwd: checkout, tool_input: { file_path: join(checkout, f.path), content: bytes ? bytes.toString('utf8') : '' } }, { token });
      if (!d.allow) why = d.reason;
    }
    if (why) refused.push(`${f.path}: ${why}`);
    else wanted.set(f.path, { bytes, exec: f.exec === true, del: f.del === true });
  }
  const put = (path, bytes, exec) => {
    const abs = join(checkout, path);
    mkdirSync(dirname(abs), { recursive: true });
    const tmp = `${abs}.mirai-${randomBytes(4).toString('hex')}`;
    writeFileSync(tmp, bytes, { flag: 'wx' });
    chmodSync(tmp, exec ? 0o755 : 0o644);
    renameSync(tmp, abs);
    wrote++;
  };
  for (const [path, w] of wanted) {
    const mark = w.del ? 'del' : `${w.exec}:${sha256(w.bytes)}`;
    if (applied.get(path) === mark) continue;
    if (w.del) rmSync(join(checkout, path), { force: true });
    else put(path, w.bytes, w.exec);
    applied.set(path, mark);
  }
  for (const path of [...applied.keys()].filter((p) => !wanted.has(p))) {
    const old = spawnSync('/usr/bin/git', ['-C', checkout, 'cat-file', 'blob', `HEAD:${path}`], { encoding: 'buffer', maxBuffer: CHANGED_LIMIT });
    if (old.status === 0) put(path, old.stdout, gitOut(checkout, ['ls-tree', 'HEAD', '--', path]).toString().startsWith('100755'));
    else rmSync(join(checkout, path), { force: true });
    applied.delete(path);
  }
  return { refused, wrote };
}

// ---- The model's API ----------------------------------------------------------------------------

// The real upstream: the API, over TLS, with the login token added here.
export function apiUpstream(token) {
  return ({ method, path, headers, body }, respond) => {
    const r = request({ host: API_HOST, port: 443, method, path, headers: { ...headers, authorization: `Bearer ${token}` } }, (res) => {
      respond.head(res.statusCode, res.headers);
      res.on('data', (d) => respond.data(d));
      res.on('end', () => respond.end());
      res.on('error', () => respond.end());
    });
    r.on('error', (err) => respond.fail(502, err.code ?? 'upstream'));
    r.end(body);
    return () => r.destroy();
  };
}
const DROPPED = new Set(['authorization', 'x-api-key', 'proxy-authorization', 'cookie', 'host', 'connection', 'content-length', 'transfer-encoding']);
const clean = (headers) => Object.fromEntries(Object.entries(headers).filter(([k]) => !DROPPED.has(k.toLowerCase())));

// ---- The launch ----------------------------------------------------------------------------------

// The flags of the agent's container. `weaken`: for the checks only, which take one wall down at a time
// to show that the check notices.
export function containerFlags({ name, volumes, checkout, plan, trustDir, weaken = {} }) {
  const vol = (src, dst, sub, ro) => ['--mount', `type=volume,src=${src},dst=${dst},volume-subpath=${sub}${ro ? ',readonly' : ''}`];
  const tmpfs = (path, size) => ['--tmpfs', `${path}:rw,nosuid,nodev,size=${size},mode=1777`];
  return [
    'run', '--rm', '-i', '--init', '--name', name, '--label', 'mirai.spike=agent', '--pull', 'never', '--log-driver', 'none',
    '--network', weaken.network ?? 'none',
    ...(weaken.user ? ['--user', weaken.user] : ['--user', `${UID}:${UID}`]),
    ...(weaken.caps ? [] : ['--cap-drop', 'ALL', '--security-opt', 'no-new-privileges']),
    ...(weaken.rootfs ? [] : ['--read-only']),
    '--memory', '4g', '--memory-swap', '4g', '--cpus', '4', ...(weaken.pids ? [] : ['--pids-limit', '512']), '--ulimit', 'core=0',
    ...tmpfs('/tmp', '1g'), ...tmpfs(plan.scratchDir, '1g'), ...tmpfs(join(plan.launchDir, 'claude-config'), '256m'),
    ...vol(volumes.ro, join(plan.launchDir, 'input'), 'input', !weaken.input),
    ...vol(volumes.ro, trustDir, 'trust', !weaken.input),
    ...(weaken.bindWork ? ['-v', `${checkout}:${checkout}`] : vol(volumes.work, checkout, 'work', false)),
    ...(weaken.mounts ?? []).flatMap((m) => ['-v', m]),
  ];
}

// runInGroup's place in launchAndLog. `plan`: prepareLaunch's. `upstream`: the model's API, or a
// stand-in for it (the checks). `command`: what runs instead of claude (the checks).
export async function runInContainer(image, { args, env, cwd, fdToken }, { plan, hostEnv, timeoutMs = 240_000, signal = null, hardAbort = null, onLine = null, onStart = null, upstream = null, command = null, weaken = {}, log = () => {} }) {
  const d = dockerFor(hostEnv);
  const started = Date.now();
  const timing = {};
  const checkout = realpathSync(JSON.parse(readFileSync(join(plan.launchDir, 'input', 'hook-policy.json'), 'utf8')).checkout);
  const id = randomBytes(5).toString('hex');
  const name = `mirai-spike-${id}`;
  const volumes = { ro: `mirai-spike-ro-${id}`, work: `mirai-spike-work-${id}` };
  const call = upstream ?? apiUpstream(fdToken);
  const cleanup = () => {
    if (weaken.keep) return;
    docker(d, ['rm', '-f', name]);
    docker(d, ['volume', 'rm', '-f', volumes.ro, volumes.work]);
  };
  const requests = [];
  const refusedWrites = new Set();
  const applied = new Map();
  const hostServers = new Map();
  try {
    const { hostPolicy, hostMcp, trustDir, replace } = containerInput(plan);
    const { base, tar, left } = workTar(checkout, hostPolicy.readableEnv);
    if (weaken.token) tar.file('work/.token-on-purpose', Buffer.from(fdToken));
    if (weaken.hook) {
      const s = JSON.parse(replace['settings.json']);
      delete s.hooks;
      s.permissions.allow.push('Write', 'Edit');
      replace['settings.json'] = JSON.stringify(s);
    }
    const ro = new Tar();
    ro.tree(join(plan.launchDir, 'input'), 'input', (r) => Object.hasOwn(replace, r) || r === 'mcp-policy.json');
    for (const [n, text] of Object.entries(replace)) ro.file(`input/${n}`, Buffer.from(text));
    ro.tree(trustDir, 'trust');
    timing.pack = Date.now() - started;
    // The seeding container: root, but with no network, no host folder, and only the two rights tar
    // needs to give the files to the agent's user. It never runs a program of the project's.
    const seed = (volume, body) => new Promise((done, fail) => {
      const c = spawn(d.client, ['run', '--rm', '-i', '--name', `${name}-${volume.includes('-ro-') ? 'seed-ro' : 'seed'}`, '--label', 'mirai.spike=seed', '--pull', 'never', '--log-driver', 'none', '--network', 'none', '--read-only', '--user', '0:0', '--cap-drop', 'ALL', '--cap-add', 'CHOWN', '--cap-add', 'DAC_OVERRIDE', '--cap-add', 'FOWNER', '--security-opt', 'no-new-privileges',
        '-v', `${volume}:/v`, '--entrypoint', '/bin/sh', image, '-c', volume.includes('-ro-') ? 'tar -xf - -C /v && chmod -R a-w /v/input /v/trust' : 'tar -xf - -C /v'], { env: d.env, stdio: ['pipe', 'ignore', 'pipe'] });
      let err = '';
      c.stderr.on('data', (x) => (err += x));
      c.on('error', fail);
      c.on('close', (code) => (code === 0 ? done() : fail(refuse(`the agent's container couldn't be filled: ${err.slice(0, 300)}`, 'container-seed'))));
      c.stdin.on('error', () => {});
      c.stdin.end(body);
    });
    await Promise.all([seed(volumes.ro, ro.end()), seed(volumes.work, tar.end())]);
    timing.seed = Date.now() - started - timing.pack;

    const childEnv = { ...env, PATH: '/usr/local/bin:/usr/bin:/bin', HOME: '/tmp/home', ANTHROPIC_BASE_URL: 'http://127.0.0.1:8377', DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' };
    const child = spawn(d.client, [...containerFlags({ name, volumes, checkout, plan, trustDir, weaken }), image, 'run'], { env: d.env, stdio: ['pipe', 'pipe', 'pipe'], detached: true });
    child.stdin.on('error', () => {});
    const send = (f) => child.stdin.write(`${JSON.stringify(f)}\n`);
    const files = [];
    const walk = (dir) => {
      for (const e of existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : []) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.isFile()) files.push({ path: p, d: readFileSync(p).toString('base64') });
      }
    };
    walk(join(plan.launchDir, 'claude-config'));
    send({ t: 'start', command: command?.[0] ?? 'claude', args: command ? command.slice(1) : args, env: childEnv, cwd, checkout, base, scratchDir: plan.scratchDir, configDir: join(plan.launchDir, 'claude-config'), token: weaken.token ? fdToken : PLACEHOLDER, files, keepProcesses: weaken.keep === true, linger: weaken.keep === true });

    return await new Promise((done) => {
      const text8 = new StringDecoder('utf8');
      let stdout = '';
      let stderr = left.length ? `left out of the container (.env files): ${left.join(', ')}\n` : '';
      let pendingLine = '';
      let pendingFrame = '';
      let killedBy = null;
      let timedOut = false;
      let hard = null;
      let exit = null;
      let exportId = 0;
      const exports = new Map();
      const outFiles = [];
      const bodies = new Map();
      const cancels = new Map();
      const kill = (why) => {
        killedBy ??= why;
        send({ t: 'stop' }); // the last changed files come out, then every process goes
        hard ??= setTimeout(() => docker(d, ['kill', name]), 15_000);
      };
      const sync = () => new Promise((ok) => {
        const n = ++exportId;
        exports.set(n, { files: [], bytes: 0, ok });
        send({ t: 'export', id: n });
      });
      const apply = (e, error) => {
        if (error) stderr += `the changed files couldn't be read: ${error}\n`;
        else {
          const r = applyExport({ checkout, policy: hostPolicy, files: e.files, applied, token: fdToken });
          for (const x of r.refused) refusedWrites.add(x);
        }
      };
      // MIRAI's server, one per connection, as mcp.json starts it on the host today. Before a tool
      // call goes to it, the checkout gets the agent's changes, so the tests run on them.
      const openServer = (cid) => {
        if (!hostMcp || hostServers.size >= 4) return send({ t: 'mc', id: cid });
        const s = spawn(hostMcp.command, hostMcp.args, { cwd: checkout, env: {}, stdio: ['pipe', 'pipe', 'ignore'] });
        hostServers.set(cid, { s, buf: '', chain: Promise.resolve() });
        s.stdin.on('error', () => {});
        s.stdout.on('data', (x) => send({ t: 'md', id: cid, d: x.toString('base64') }));
        s.on('close', () => {
          hostServers.delete(cid);
          send({ t: 'mc', id: cid });
        });
        return undefined;
      };
      const toServer = (cid, bytes) => {
        const h = hostServers.get(cid);
        if (!h) return;
        h.buf += bytes.toString('utf8');
        const lines = h.buf.split('\n');
        h.buf = lines.pop();
        for (const l of lines) {
          h.chain = h.chain.then(async () => {
            if (l.includes('"tools/call"')) await sync();
            h.s.stdin.write(`${l}\n`);
          });
        }
      };
      const handle = (f) => {
        if (f.t === 'out') {
          const text = text8.write(Buffer.from(f.d, 'base64'));
          stdout += text;
          if (!onLine) return;
          pendingLine += text;
          const parts = pendingLine.split('\n');
          pendingLine = parts.pop();
          for (const l of parts) onLine(l, kill);
        } else if (f.t === 'err') stderr += Buffer.from(f.d, 'base64').toString('utf8');
        else if (f.t === 'started') timing.started = Date.now() - started;
        else if (f.t === 'req') bodies.set(f.id, { method: f.method, path: f.path, headers: f.headers, parts: [] });
        else if (f.t === 'reqd') bodies.get(f.id)?.parts.push(Buffer.from(f.d, 'base64'));
        else if (f.t === 'reqx') cancels.get(f.id)?.();
        else if (f.t === 'reqe') {
          const r = bodies.get(f.id);
          bodies.delete(f.id);
          if (!r) return;
          const allowed = r.method === 'POST' && API_PATHS.test(r.path);
          requests.push({ method: r.method, path: r.path, allowed });
          log({ api: `${r.method} ${r.path}`, allowed });
          const respond = {
            head: (status, headers) => send({ t: 'res', id: f.id, status, headers: clean(headers) }),
            data: (x) => send({ t: 'resd', id: f.id, d: Buffer.from(x).toString('base64') }),
            end: () => send({ t: 'rese', id: f.id }),
            fail: (status, why) => {
              send({ t: 'res', id: f.id, status, headers: { 'content-type': 'application/json' } });
              send({ t: 'resd', id: f.id, d: Buffer.from(JSON.stringify({ type: 'error', error: { type: 'api_error', message: `MIRAI's gateway: ${why}` } })).toString('base64') });
              send({ t: 'rese', id: f.id });
            },
          };
          if (!allowed && !weaken.gateway) return respond.fail(403, 'only the model API');
          const body = Buffer.concat(r.parts);
          cancels.set(f.id, call({ method: r.method, path: r.path, headers: { ...(weaken.gateway ? r.headers : clean(r.headers)), 'content-length': body.length }, body }, respond));
        } else if (f.t === 'mo') openServer(f.id);
        else if (f.t === 'md') toServer(f.id, Buffer.from(f.d, 'base64'));
        else if (f.t === 'mc') hostServers.get(f.id)?.s.stdin.end();
        else if (f.t === 'file') {
          const e = exports.get(f.id) ?? (f.id === 0 ? exports.set(0, { files: [], bytes: 0, ok: () => {} }).get(0) : null);
          if (!e) return;
          e.bytes += f.d?.length ?? 0;
          if (e.bytes < CHANGED_LIMIT) e.files.push(f);
        } else if (f.t === 'exported') {
          const e = exports.get(f.id) ?? { files: [], ok: () => {} };
          exports.delete(f.id);
          apply(e, f.error);
          e.ok();
        } else if (f.t === 'out-file') outFiles.push(f);
        else if (f.t === 'exit') {
          exit = f;
          timing.exit = Date.now() - started;
          if (weaken.keep) child.kill('SIGKILL');
        }
      };
      if (child.pid) onStart?.(child.pid, kill);
      child.stdout.on('data', (x) => {
        pendingFrame += x.toString('latin1');
        const parts = pendingFrame.split('\n');
        pendingFrame = parts.pop();
        for (const p of parts) {
          let f;
          try {
            f = JSON.parse(p);
          } catch {
            stderr += 'a line from the container that isn\'t a frame\n';
            continue;
          }
          handle(f);
        }
      });
      child.stderr.on('data', (x) => (stderr += x));
      const timer = setTimeout(() => {
        timedOut = true;
        kill('timeout');
      }, timeoutMs);
      const onAbort = () => kill('interrupted');
      const onHard = () => {
        killedBy ??= 'interrupted';
        docker(d, ['kill', name]);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      hardAbort?.addEventListener('abort', onHard, { once: true });
      if (signal?.aborted) onAbort();
      child.on('close', async (code) => {
        clearTimeout(timer);
        clearTimeout(hard);
        signal?.removeEventListener('abort', onAbort);
        hardAbort?.removeEventListener('abort', onHard);
        for (const e of exports.values()) e.ok();
        for (const { s } of hostServers.values()) s.kill('SIGTERM'); // it cleans up its test containers
        for (let i = 0; i < 150 && hostServers.size; i++) await new Promise((r) => setTimeout(r, 200));
        if (onLine && pendingLine) onLine(pendingLine, kill);
        // The session and the scratch folder's files, back where MIRAI looks for them.
        for (const f of outFiles) {
          if (!f.path.split('/').every((p) => p && p !== '.' && p !== '..')) continue;
          const to = join(f.kind === 'config' ? join(plan.launchDir, 'claude-config', 'projects') : plan.scratchDir, f.path);
          const bytes = Buffer.from(f.d, 'base64');
          if (bytes.length > 32 * 1024 * 1024 || containsToken(bytes.toString('latin1'), fdToken)) continue;
          mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
          writeFileSync(to, bytes, { mode: 0o600 });
        }
        if (refusedWrites.size) stderr += `changes MIRAI didn't take out of the container: ${[...refusedWrites].join('; ')}\n`;
        cleanup();
        timing.total = Date.now() - started;
        const left2 = docker(d, ['ps', '-aq', '--filter', `name=^${name}$`]).stdout.trim();
        done({
          exit: exit?.code ?? (exit?.sig ? -1 : code ?? -1), stdout, stderr: `${stderr}${exit?.error ?? ''}`, timedOut, killedBy,
          processes: { killed: 0, survivors: left2 ? [left2] : [], suspects: [], unproven: [], unverified: false },
          container: { name, volumes, requests, refusedWrites: [...refusedWrites], timing, changed: applied.size },
        });
      });
    });
  } catch (err) {
    cleanup();
    throw err;
  }
}
