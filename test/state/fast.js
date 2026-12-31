import cp from 'node:child_process';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import * as mod from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { reader } from './objects.js';

// Unit 58j (the state sequences, test/run/state-sequences.test.js): what makes a whole epic, through
// MIRAI's real commands, queue, steps, store and git, run in about a second. Import this file before
// any file of src/ (it patches node's own modules in this process, and hooks two of src/'s loads).
// No file under src/ changes. What each replacement hides is said beside it.
//
// 1. git: every command that changes something is the real one. A command that only reads is
//    answered from what the same command said before, until anything changes (a git command that
//    writes, or a file write in the checkout); one that names only commit ids is kept for the
//    sequence. The plainest reads (what a branch points at, a tree's entries, an object's bytes, is
//    this commit in that history) come from .git's own files (objects.js), and a fetch that would
//    bring nothing isn't run. MIRAI_STATE_CHECK_GIT=1 asks git each time too and compares.
//    Hides: a second process changing the repo behind MIRAI's back in the middle of a step.
// 2. fsync does nothing. Hides: a disk that loses a finished write at a power cut.
//    A push to the host, and a fetch from it, copies the objects and moves the branch itself, by
//    git's rules. Hides: a transfer cut in the middle.
// 3. The trust root is hashed once per commit, not on every read; .git's shape is looked at once per
//    change; a signature found right isn't computed again. Hides: someone changing MIRAI's
//    own copy during a run (test/trust covers it).
// 4. The clock is the harness's: it moves with MIRAI's waits, launches and your actions.
// 5. A process has a made-up pid, so a crash can leave a lock whose holder is dead.

const real = { execFileSync: cp.execFileSync, spawnSync: cp.spawnSync, kill: process.kill.bind(process), Date: globalThis.Date, wait: Atomics.wait };
export const raw = Object.fromEntries(['readFileSync', 'writeFileSync', 'existsSync', 'rmSync', 'readdirSync', 'lstatSync', 'statSync', 'mkdirSync', 'copyFileSync', 'utimesSync', 'chmodSync', 'symlinkSync', 'readlinkSync', 'renameSync', 'unlinkSync', 'openSync', 'writeSync', 'closeSync', 'appendFileSync', 'mkdtempSync', 'realpathSync'].map((k) => [k, fs[k]]));

// ---- The crash ------------------------------------------------------------------------------
// `crashIn(n)`: the process dies just before its n-th change to the disk from now. From then on
// every change throws, so no `finally` and no `catch` can tidy up after the death; `revive()` is
// the next process: a new pid, the old one's locks held by a dead one.
export class Crash extends Error {
  constructor() {
    super('the process died here (the harness\'s crash)');
    this.code = 'harness-crash';
  }
}
const life = { dead: false, left: null, off: 0, ops: 0, at: null };
export function crashIn(n) {
  life.left = n;
}
export const isDead = () => life.dead;
export const diedAt = () => life.at;
export function revive() {
  Object.assign(life, { dead: false, left: null, at: null });
  pid.alive.delete(pid.now);
  pid.now = pid.last += 1;
  pid.alive.add(pid.now);
}
// A command in another terminal, while the one before it lives on: its own process, which may die.
export async function another(fn) {
  const before = pid.now;
  pid.now = pid.last += 1;
  pid.alive.add(pid.now);
  try {
    return await fn();
  } finally {
    if (life.dead) Object.assign(life, { dead: false, left: null, at: null });
    pid.alive.delete(pid.now);
    pid.now = before;
  }
}
export const disarm = () => {
  life.left = null;
};
// The harness's own writes (the stub host, the template) are never a crash point.
export function outside(fn) {
  life.off += 1;
  try {
    return fn();
  } finally {
    life.off -= 1;
  }
}
function changing(what) {
  if (life.off) return;
  if (life.dead) throw new Crash();
  life.ops += 1;
  if (life.left === null) return;
  life.left -= 1;
  if (life.left > 0) return;
  Object.assign(life, { dead: true, left: null, at: what });
  throw new Crash();
}

// ---- The clock ------------------------------------------------------------------------------
// Every read is 1 ms later than the one before, so two times are never the same by accident.
const START = real.Date.parse('2026-12-24T08:00:00Z');
const clock = { on: false, t: START };
export const advance = (ms) => {
  clock.t += ms;
};
export const nowMs = () => clock.t;
export const setClock = (t) => {
  clock.t = t;
};
class FakeDate extends real.Date {
  constructor(...a) {
    if (a.length) super(...a);
    else super(clock.on ? ++clock.t : real.Date.now());
  }

  static now() {
    return clock.on ? ++clock.t : real.Date.now();
  }
}
export const realNow = () => real.Date.now();

// ---- Processes ------------------------------------------------------------------------------
const pid = { now: 0, last: 9_000_001, own: process.pid, alive: new Set([9_000_001]) };
export const usePids = () => {
  pid.now = 9_000_001;
};
const FAKE = 9_000_000;

// ---- Starting git (git-helper.js) ------------------------------------------------------------
let helper = null;
function startHelper() {
  const dir = raw.mkdtempSync(join(tmpdir(), 'mirai-58j-git-'));
  const [ask, answer] = [join(dir, 'ask'), join(dir, 'answer')];
  real.execFileSync('/usr/bin/mkfifo', [ask, answer]);
  const child = cp.spawn(process.execPath, [fileURLToPath(new globalThis.URL('./git-helper.js', import.meta.url)), ask, answer], { stdio: 'ignore', env: { PATH: '/usr/bin:/bin' } });
  child.unref();
  helper = { out: raw.openSync(ask, 'w'), in: raw.openSync(answer, 'r') };
  raw.rmSync(dir, { recursive: true, force: true });
}
function start(args, opts = {}) {
  const t0 = performance.now();
  try {
  return startIt(args, opts);
  } finally { if (process.env.MIRAI_STATE_STATS) { const k = args.slice(args.lastIndexOf('-c') + 2).slice(0, 4).join(' ').slice(0, 60); const e = (stats.ms ??= {})[k] ??= [0, 0]; e[0]++; e[1] += performance.now() - t0; } }
}
function startIt(args, opts) {
  if (!helper) startHelper();
  const { cwd, env, timeout, maxBuffer, input } = opts;
  const text = Buffer.from(JSON.stringify({ file: GIT_REAL, args, opts: { cwd, env, timeout, maxBuffer }, stdin: input === undefined ? null : Buffer.from(input).toString('base64') }));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(text.length);
  const message = Buffer.concat([length, text]);
  for (let at = 0; at < message.length;) at += raw.writeSync(helper.out, message, at, message.length - at);
  const read = (n) => {
    const b = Buffer.alloc(n);
    for (let at = 0; at < n;) {
      const got = fs.readSync(helper.in, b, at, n - at, null);
      if (got === 0) throw new Error('test/state/git-helper.js ended');
      at += got;
    }
    return b;
  };
  const lengths = read(8);
  const head = JSON.parse(read(lengths.readUInt32BE(0)).toString());
  const out = read(lengths.readUInt32BE(4));
  if (head.status === 0) return out;
  const { message: why, stderr, ...rest } = head;
  throw Object.assign(new Error(why), rest, { code: rest.code ?? undefined, stdout: out, stderr: Buffer.from(stderr) });
}

// ---- git ------------------------------------------------------------------------------------
const GIT = '/usr/bin/git';
// On a Mac /usr/bin/git only finds the real one and starts it, which takes longer than most answers.
const GIT_REAL = (() => {
  if (process.platform !== 'darwin') return GIT;
  try {
    return cp.execFileSync('/usr/bin/xcrun', ['-f', 'git'], { encoding: 'utf8' }).trim() || GIT;
  } catch {
    return GIT;
  }
})();
const memo = { byState: new Map(), forSequence: new Map(), kept: new Map() };
const gen = { repo: 0, tree: 0 };
let watched = null; // the checkout: a file written in it changes what `git status` says
export const stats = { calls: 0, spawned: 0, writes: 0, by: {} };
export const watchCheckout = (root) => {
  watched = root;
};
export const forget = () => {
  gen.repo += 1;
  memo.byState.clear();
};
export function newSequence() {
  forget();
  objects.forget();
  memo.forSequence = new Map(memo.kept);
}
// What the template's own commits say stays true in every sequence.
export const keepWhatWeKnow = () => {
  memo.kept = new Map(memo.forSequence);
};

const READS = new Set(['rev-parse', 'rev-list', 'merge-base', 'ls-tree', 'cat-file', 'log', 'show', 'for-each-ref', 'merge-tree', 'patch-id', 'status', 'ls-files', 'check-ignore', 'diff', 'ls-remote', 'diff-tree', 'show-ref', 'version', '--version']);
const NEEDS_TREE = new Set(['status', 'ls-files', 'check-ignore', 'diff']);
const TIMELESS = new Set(['rev-parse', 'rev-list', 'merge-base', 'ls-tree', 'cat-file', 'log', 'show', 'merge-tree', 'diff', 'patch-id']);
const IDS = /^\^?[0-9a-f]{40}(?:[\^~][^.]*|:.*)?(?:\.\.\.?[0-9a-f]{40}(?:[\^~].*)?)?$/;

// The subcommand and its arguments, without MIRAI's pins.
function parse(args) {
  let i = 0;
  for (; i < args.length; i++) {
    const a = args[i];
    if (a === '-c' || a === '-C' || a === '--git-dir' || a === '--work-tree') i += 1;
    else if (!String(a).startsWith('-')) break;
  }
  return { cmd: args[i], rest: args.slice(i + 1), head: args.slice(0, i).filter((a, k, all) => a !== '-c' && all[k - 1] !== '-c') };
}
const isRead = ({ cmd, rest }) => {
  if (READS.has(cmd)) return true;
  if (cmd === 'symbolic-ref') return rest.filter((a) => !a.startsWith('-')).length === 1;
  if (cmd === 'config') return rest.some((a) => ['--get', '--list', '--get-regexp', '--get-all', '-l'].includes(a));
  if (cmd === 'hash-object') return !rest.includes('-w');
  return false;
};
const gitDirOf = (args, opts) => {
  const at = args.indexOf('--git-dir');
  if (at >= 0) return args[at + 1];
  if (opts?.env?.GIT_DIR) return opts.env.GIT_DIR;
  const c = args.indexOf('-C');
  return join(c >= 0 ? args[c + 1] : opts?.cwd ?? '.', '.git');
};

// A ref as .git's files say it: the commit, null for none, undefined when git itself must say.
function refAt(dir, ref) {
  for (const p of [ref]) {
    if (!/^refs\/[A-Za-z0-9._/-]+$/.test(p)) return undefined;
    try {
      const t = raw.readFileSync(join(dir, p), 'utf8').trim();
      return /^[0-9a-f]{40}$/.test(t) ? t : undefined;
    } catch (err) {
      if (!['ENOENT', 'ENOTDIR', 'EISDIR'].includes(err.code)) return undefined;
    }
  }
  try {
    const line = raw.readFileSync(join(dir, 'packed-refs'), 'utf8').split('\n').find((l) => l.endsWith(` ${ref}`));
    return line ? line.slice(0, 40) : null;
  } catch (err) {
    return err.code === 'ENOENT' ? null : undefined;
  }
}
function headOf(dir) {
  try {
    const t = raw.readFileSync(join(dir, 'HEAD'), 'utf8').trim();
    return t.startsWith('ref: ') ? { ref: t.slice(5) } : { sha: t };
  } catch {
    return null;
  }
}
function fromFiles({ cmd, rest }, dir) {
  if (cmd === 'symbolic-ref' && rest.length === 2 && rest[0] === '--quiet' && rest[1] === 'HEAD') {
    const h = headOf(dir);
    return h?.ref ? `${h.ref}\n` : undefined;
  }
  if (cmd === 'ls-remote' && rest.length === 3 && rest[0] === '--heads' && rest[1] === '--') return headsOf(rest[2]);
  return undefined;
}
const objects = reader({ readFile: raw.readFileSync, refAt, headOf });
// A bare repo's branches, or undefined once git packed them.
function headsOf(dir) {
  if (raw.existsSync(join(dir, 'packed-refs'))) return undefined;
  const out = [];
  const walk = (rel) => {
    for (const e of raw.readdirSync(join(dir, rel), { withFileTypes: true })) e.isDirectory() ? walk(`${rel}/${e.name}`) : out.push(`${rel}/${e.name}`);
  };
  walk('refs/heads');
  return out.sort().map((r) => `${refAt(dir, r)}\t${r}\n`).join('');
}
// A fetch of one branch that is already here, at the host's commit.
// A push of one commit to the bare repo, or a fetch of one branch from it: the objects copied and
// the branch moved, by git's rules (only forward, unless the lease names what is there). Undefined
// when git has to do it.
function carry({ cmd, rest }, dir) {
  const m = cmd === 'push' ? /^([0-9a-f]{40}):(refs\/heads\/.+)$/.exec(rest.at(-1)) : cmd === 'fetch' ? /^\+(refs\/heads\/[^:]+):(refs\/.+)$/.exec(rest.at(-1)) : null;
  const url = String(rest.at(-2));
  if (!m || !url.startsWith('/')) return undefined;
  const [from, to] = cmd === 'push' ? [dir, url] : [url, dir];
  const sha = cmd === 'push' ? m[1] : refAt(from, m[1]);
  const old = refAt(to, m[2]);
  if (!sha || old === undefined || raw.existsSync(join(to, 'packed-refs'))) return undefined;
  if (cmd === 'push' && old && old !== sha) {
    const lease = rest.find((a) => a.startsWith('--force-with-lease='));
    if (lease ? !lease.endsWith(`:${old}`) : objects.inHistory(from, old, sha) !== true) {
      throw failed(1, Buffer.from(`To ${url}\n!\t${sha}:${m[2]}\t[rejected] (${lease ? 'stale info' : 'fetch first'})\nDone\n`));
    }
  }
  const at = (d, id) => join(d, 'objects', id.slice(0, 2), id.slice(2));
  const list = objects.missing(from, sha, (id) => raw.existsSync(at(to, id)));
  if (!list) return undefined;
  for (const id of list) {
    raw.mkdirSync(join(to, 'objects', id.slice(0, 2)), { recursive: true });
    raw.copyFileSync(at(from, id), at(to, id));
  }
  raw.mkdirSync(join(to, m[2], '..'), { recursive: true });
  raw.writeFileSync(join(to, m[2]), `${sha}\n`);
  return Buffer.from('Done\n');
}
function nothingToFetch({ cmd, rest }, dir) {
  const m = cmd === 'fetch' ? /^\+(refs\/heads\/[^:]+):(refs\/.+)$/.exec(rest.at(-1)) : null;
  if (!m || !String(rest.at(-2)).startsWith('/')) return false;
  const there = refAt(rest.at(-2), m[1]);
  return Boolean(there) && there === refAt(dir, m[2]);
}

const failed = (status, stdout, stderr = Buffer.alloc(0)) => Object.assign(new Error(`git ended with ${status}`), { status, signal: null, stdout, stderr });
const as = (buf, opts) => (opts?.encoding && opts.encoding !== 'buffer' ? buf.toString(opts.encoding) : Buffer.from(buf));

function git(args, opts) {
  stats.calls += 1;
  const p = parse(args);
  const dir = gitDirOf(args, opts);
  if (!isRead(p)) {
    if (nothingToFetch(p, dir)) return as(Buffer.alloc(0), opts);
    changing(`git ${p.cmd}`);
    stats.writes += 1;
    if (process.env.MIRAI_STATE_STATS) stats.by[`W ${p.cmd}`] = (stats.by[`W ${p.cmd}`] ?? 0) + 1;
    try {
      const carried = carry(p, dir);
      if (carried) return as(carried, opts);
      return as(start(args, { ...opts, env: { GIT_AUTHOR_DATE: `@${Math.floor(clock.t / 1000)} +0000`, GIT_COMMITTER_DATE: `@${Math.floor(clock.t / 1000)} +0000`, ...opts?.env } }), opts);
    } finally {
      gen.repo += 1;
      gen.tree += 1;
      memo.byState.clear();
    }
  }
  const text = fromFiles(p, dir);
  const known = text !== undefined ? { out: Buffer.from(text) } : opts?.env?.GIT_INDEX_FILE ? undefined : objects.answer(p, dir, opts?.input);
  if (known) {
    if (process.env.MIRAI_STATE_CHECK_GIT) compare(args, opts, known);
    if (known.status) throw failed(known.status, as(known.out, opts));
    return as(known.out, opts);
  }
  const names = p.rest.slice(0, p.rest.indexOf('--') < 0 ? undefined : p.rest.indexOf('--')).filter((a) => !a.startsWith('-'));
  const input = opts?.input === undefined ? '' : String(opts.input);
  // Two commits named for a diff; one alone is compared with the work tree.
  const timeless = TIMELESS.has(p.cmd) && !opts?.env?.GIT_INDEX_FILE && (p.cmd === 'patch-id' || (p.cmd === 'cat-file' ? input.split('\n').filter(Boolean).every((l) => IDS.test(l)) && input !== '' : names.length > (p.cmd === 'diff' ? 1 : 0) && (p.cmd === 'ls-tree' ? IDS.test(names[0]) : names.every((n) => IDS.test(n)))));
  const file = p.cmd === 'config' && p.rest.includes('--file') ? sigOf(p.rest[p.rest.indexOf('--file') + 1]) : '';
  const key = `${dir}\0${opts?.env?.GIT_INDEX_FILE ?? ''}\0${p.head.join(' ')}\0${args.slice(args.indexOf(p.cmd)).join('\0')}\0${input}\0${file}`;
  const map = timeless || file ? memo.forSequence : memo.byState;
  const at = timeless || file ? key : `${gen.repo}:${NEEDS_TREE.has(p.cmd) ? gen.tree : ''}\0${key}`;
  let r = map.get(at);
  if (!r) {
    stats.spawned += 1;
    if (process.env.MIRAI_STATE_STATS) stats.by[`${p.cmd} ${p.rest.filter((a) => a.startsWith('-')).slice(0, 5).join(' ')}`] = (stats.by[`${p.cmd} ${p.rest.filter((a) => a.startsWith('-')).slice(0, 5).join(' ')}`] ?? 0) + 1;
    try {
      r = { out: start(args, opts) };
    } catch (err) {
      if (err.signal || err.code) throw err;
      r = { status: err.status, out: err.stdout ?? Buffer.alloc(0), err: err.stderr ?? Buffer.alloc(0) };
    }
    // A commit that isn't here now may be later: only a yes is kept, and "not an ancestor".
    if (!timeless || !r.status || (r.status === 1 && p.cmd === 'merge-base')) map.set(at, r);
  }
  if (r.status) throw failed(r.status, as(r.out, opts), as(r.err, opts));
  return as(r.out, opts);
}
function compare(args, opts, known) {
  let r;
  try {
    r = { out: start(args, opts) };
  } catch (err) {
    r = { status: err.status, out: err.stdout ?? Buffer.alloc(0) };
  }
  if ((r.status ?? 0) !== (known.status ?? 0) || !r.out.equals(known.out)) {
    process.stderr.write(`test/state: git ${args.slice(-6).join(' ')} (input ${String(opts?.input ?? '').slice(0, 80)})\n  git:  ${r.status ?? 0} ${r.out.toString().slice(0, 400)}\n  here: ${known.status ?? 0} ${known.out.toString().slice(0, 400)}\n`);
    process.exit(97);
  }
}
const sigOf = (path) => {
  try {
    const s = raw.lstatSync(path);
    return `${s.ino}:${s.size}:${s.mtimeMs}`;
  } catch {
    return '-';
  }
};

// ---- Put in place ---------------------------------------------------------------------------
cp.execFileSync = function execFileSync(file, args, opts) {
  const list = Array.isArray(args) ? args : [];
  const o = Array.isArray(args) ? opts : args;
  if (file === GIT || file === 'git') return git(list, o);
  if (String(file).endsWith('getconf')) return constant(file, list, o);
  return real.execFileSync(file, list, o);
};
const constants = new Map();
function constant(file, args, opts) {
  const k = `${file} ${args.join(' ')}`;
  if (!constants.has(k)) constants.set(k, real.execFileSync(file, args, { ...opts, encoding: 'buffer' }));
  return as(constants.get(k), opts);
}
cp.spawnSync = function spawnSync(file, args, opts) {
  const name = String(file).split('/').pop();
  if (name === 'git') {
    try {
      return { status: 0, signal: null, stdout: git(args, opts), stderr: opts?.encoding ? '' : Buffer.alloc(0) };
    } catch (err) {
      if (err instanceof Crash) throw err;
      return { status: err.status ?? 1, signal: null, stdout: err.stdout ?? '', stderr: err.stderr ?? '' };
    }
  }
  if (name === 'ps') return { status: 0, signal: null, stdout: args.join(' ').includes('stat=') ? 'S mirai run\n' : '', stderr: '' };
  if (name === 'claude') return { status: 0, signal: null, stdout: '2.1.339 (Claude Code)\n', stderr: '' };
  return real.spawnSync(file, args, opts);
};

const { O_WRONLY, O_RDWR } = fs.constants;
const touched = (path) => {
  if (life.off === 0 || watched) {
    const p = typeof path === 'string' ? resolve(path) : '';
    if (watched && p.startsWith(`${watched}/`)) p.startsWith(`${watched}/.git/`) ? forget() : (gen.tree += 1);
  }
};
const change = (name, at = 0, { point = true } = {}) => {
  const was = fs[name];
  fs[name] = function changed(...a) {
    if (life.dead && !life.off) throw new Crash();
    if (point) changing(`${name} ${String(a[at]).split('/').slice(-3).join('/')}`);
    try {
      return was.apply(this, a);
    } finally {
      touched(a[at]);
    }
  };
};
change('writeFileSync');
change('renameSync', 1);
change('unlinkSync');
change('rmSync');
change('linkSync', 1);
change('mkdirSync', 0, { point: false });
change('copyFileSync', 1);
change('symlinkSync', 1);
change('appendFileSync');
{
  // A store line is one write on an open file; a temp file's bytes matter only once it's renamed.
  const { openSync, writeSync, closeSync } = raw;
  const open = new Map();
  fs.openSync = function openSyncChanged(path, flags, ...r) {
    const writes = typeof flags === 'number' ? (flags & (O_WRONLY | O_RDWR)) !== 0 : typeof flags === 'string' && /[wa+]/.test(flags);
    if (writes && life.dead && !life.off) throw new Crash();
    const fd = openSync.call(this, path, flags, ...r);
    if (writes) open.set(fd, String(path));
    return fd;
  };
  fs.writeSync = function writeSyncChanged(fd, ...r) {
    const path = open.get(fd);
    if (path === undefined) return writeSync.call(this, fd, ...r);
    if (life.dead && !life.off) throw new Crash();
    if (path.endsWith('.jsonl')) changing(`append ${path.split('/').slice(-2).join('/')}`);
    try {
      return writeSync.call(this, fd, ...r);
    } finally {
      touched(path);
    }
  };
  fs.closeSync = function closeSyncChanged(fd) {
    open.delete(fd);
    return closeSync.call(this, fd);
  };
  fs.fsyncSync = () => {};
}

// `trust/snapshot.js` and `trust/verify.js`: the same functions, their hashing kept per trust root.
const OLD_CHECKOUT = raw.existsSync(new URL('./old-checkout', import.meta.url));
const SWAPS = {
  // A paused run asks whether the network answers: always, here, and nothing leaves the machine.
  // Before F372 it looked the name up: an old checkout (old-faults.js) has only that, stood in for below.
  'src/run/causes.js': [["reaches('api.anthropic.com')", 'true', 'old']],
  'src/trust/verify.js': [['export function verifyTrustRoot({ dir, manifestSha256 }) {', 'export function verifyTrustRoot(o) { return globalThis.__miraiOnce(`verify ${o.dir} ${o.manifestSha256}`, () => verifyTrustRootNow(o)); }\nfunction verifyTrustRootNow({ dir, manifestSha256 }) {']],
  'src/store/repo-check.js': [['export function checkShape(top) {', 'export function checkShape(top) { return globalThis.__miraiOnce(`shape ${globalThis.__miraiGen()} ${top}`, () => (checkShapeNow(top), 1)); }\nfunction checkShapeNow(top) {']],
  'src/trust/snapshot.js': [
    ['function checkAgainstBase(trust, root, env) {', 'function checkAgainstBase(trust, root, env) { return globalThis.__miraiOnce(`base ${trust.dir} ${trust.manifestSha256}`, () => (checkAgainstBaseNow(trust, root, env), 1)); }\nfunction checkAgainstBaseNow(trust, root, env) {'],
    ['export function trustedConfig(trust) {', 'export function trustedConfig(trust) { return structuredClone(globalThis.__miraiOnce(`config ${trust.dir}`, () => trustedConfigNow(trust))); }\nfunction trustedConfigNow(trust) {'],
    ['export function trustedRegistry(trust) {', 'export function trustedRegistry(trust) { return globalThis.__miraiOnce(`registry ${trust.dir}`, () => trustedRegistryNow(trust)); }\nfunction trustedRegistryNow(trust) {'],
  ],
};
const once = new Map();
globalThis.__miraiGen = () => gen.repo;
globalThis.__miraiOnce = (key, fn) => {
  if (!once.has(key)) once.set(key, fn());
  return once.get(key);
};
{
  // A signature that was right is right again: the same bytes, key and signature.
  const { verify } = crypto;
  const known = new Map();
  crypto.verify = function verifyOnce(alg, data, key, sig, ...r) {
    if (r.length || typeof key?.export !== 'function') return verify.call(this, alg, data, key, sig, ...r);
    let id = keys.get(key);
    if (!id) keys.set(key, (id = key.export({ type: 'spki', format: 'der' }).toString('base64')));
    const at = `${id}\0${crypto.createHash('sha256').update(data).digest('base64')}\0${Buffer.from(sig).toString('base64')}`;
    if (!known.has(at)) known.set(at, verify.call(this, alg, data, key, sig));
    return known.get(at);
  };
  const keys = new WeakMap();
}
export const canHook = typeof mod.registerHooks === 'function';
if (canHook) {
  mod.registerHooks({
    load(url, context, next) {
      const r = next(url, context);
      const file = Object.keys(SWAPS).find((k) => url.endsWith(`/${k}`));
      if (!file) return r;
      let source = String(r.source);
      for (const [from, to, old] of SWAPS[file]) {
        if (old && OLD_CHECKOUT && !source.includes(from)) continue;
        if (!source.includes(from)) throw new Error(`test/state/fast.js: ${file} no longer has "${from}": update SWAPS`);
        source = source.replace(from, () => to);
      }
      return { ...r, source };
    },
  });
}

dns.lookup = async () => ({ address: '127.0.0.1', family: 4 });

// The process itself. `start()` is called once the template is built; `stop()` puts it back.
process.kill = (p, sig) => {
  if (p < FAKE) return real.kill(p, sig);
  if (pid.alive.has(p)) return true;
  throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' });
};
Object.defineProperty(process, 'pid', { configurable: true, enumerable: true, get: () => pid.now || pid.own });
Atomics.wait = (a, i, v, ms) => {
  if (!clock.on) return real.wait(a, i, v, ms);
  clock.t += ms;
  return 'timed-out';
};
globalThis.Date = FakeDate;
{
  const { bigint } = process.hrtime;
  process.hrtime.bigint = () => (clock.on ? BigInt(clock.t) * 1_000_000n : bigint.call(process.hrtime));
}
export const startClock = () => {
  clock.on = true;
};
mod.syncBuiltinESMExports();
