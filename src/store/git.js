import { execFileSync } from 'node:child_process';
import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdtempSync, openSync, readSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';

import { StoreError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { globalConfigPath, personalRepoConfigAllow } from '../config/load.js';
import { noConnection } from '../run/faults.js';
import { DIFF_FLAGS, excludesFor, pinArgs, pinEnv } from './git-pins.js';
import { checkConfig, checkLfs, checkNested, checkShape, configSignature, gitFileError, parseConfigList } from './repo-check.js';
import { checkGuards } from './repo-state.js';
import { parseDiff } from '../tests/diff.js';

// The git calls MIRAI makes on your machine. Since unit 14b every one is pinned (D-54;
// src/store/git-pins.js, probed in unit 14a): `/usr/bin/git` only, never a shell, the repo
// named outright (GIT_DIR/GIT_WORK_TREE), MIRAI's empty global config, hooks folder and HOME,
// the `-c` pins, replace refs off, a time and output limit. Before the first call on a checkout
// (and again when its config changes) the repo check runs (src/store/repo-check.js): keys the
// pins can't switch off are refused before git ever reads them. While a run's guard is active
// (src/store/repo-state.js), each call first checks that `.git` hasn't changed.
//
// Calls used: `rev-parse`, `rev-list`, `config --file`, (unit 06) `ls-tree` / `cat-file`,
// (unit 07b) `ls-files`, (unit 10) `symbolic-ref` and `check-ignore`, (unit 12) `diff
// --name-only` and `merge-base`, (unit 13b) `ls-files` for `.env*` files, (unit 16b) `diff -U0`,
// (unit 17a) `for-each-ref` and `log`, (unit 18a) `clone`, (unit 24a) `diff -U<n> --text` between
// two commits for the reviewer, (unit 25a) `diff -U3 --text` over literal paths for the proof hash, (unit 26a) `log` for a push's commits and their `-p --text -U0` diffs, `for-each-ref` on a remote's tracking refs, `config --file .git/config core.hooksPath`, (unit 38) the docs commit on a private index (`read-tree`, `rm --cached`, `hash-object -w --stdin`, `update-index --index-info`, `write-tree`, `commit-tree`) and `update-ref` of a docs branch. A new call needs its own probe (test/probes/git-probes.js
// --mirai).

const TIMEOUT_MS = 10_000;
const MAX_OUTPUT = 1024 * 1024;

// The only git binary MIRAI runs (14b, your decision): the one 14a probed. Tests swap it.
let gitBinary = '/usr/bin/git';
export function setGitBinaryForTests(path) {
  const before = gitBinary;
  gitBinary = path;
  checked.clear();
  return before;
}
// The git binary in use (a cache of what git read keys on it: unit 58i's base-read memo).
export const currentGitBinary = () => gitBinary;

// Checkouts whose repo check passed in this process, with what it depended on.
const checked = new Map();

function exec(cwd, args, env, { timeout = TIMEOUT_MS, raw = false, input, maxBuffer = MAX_OUTPUT } = {}) {
  const started = Date.now();
  try {
    const out = execFileSync(gitBinary, args, {
      cwd,
      env,
      encoding: raw ? 'buffer' : 'utf8',
      timeout,
      maxBuffer,
      ...(input !== undefined ? { input } : {}),
      stdio: [input !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    });
    return { ok: true, out: raw ? out : out.trim() };
  } catch (err) {
    if (err.code === 'ENOENT') {
      if (!existsSync(gitBinary)) throw new StoreError(`git is not installed at ${gitBinary}`, { code: 'no-git', hint: 'MIRAI runs only that git (on macOS: xcode-select --install)' });
      throw new StoreError(`${cwd} doesn't exist`, { path: cwd, code: 'no-folder' });
    }
    if (err.code === 'ENOBUFS') throw new StoreError(`git ${args.find((a) => !a.startsWith('-') && !a.includes('=')) ?? ''} wrote more than MIRAI reads at once`, { code: 'git-output-too-large' });
    // Unit 54 (54-66, F140): a child ended by a signal is a timeout only when the limit ran out (the
    // timeout's own SIGTERM). Ctrl-C (SIGINT reaches git too) or a SIGTERM before the limit is you
    // stopping it: `git-interrupted`, which the run treats as the interrupt it is.
    if (err.signal) {
      if (err.signal !== 'SIGINT' && Date.now() - started >= timeout) throw new StoreError(`git took longer than ${timeout / 1000} s`, { code: 'git-timeout' });
      throw new StoreError(`git was stopped (${err.signal})`, { code: 'git-interrupted', hint: 'continue: mirai resume' });
    }
    return { ok: false, status: err.status, out: String(err.stdout ?? '').trim(), err: String(err.stderr ?? '') };
  }
}

// A pinned call outside any repo (reading one config file): no GIT_DIR, run in `/`.
function pinnedNoRepo(args, opts) {
  return exec('/', ['--no-replace-objects', ...pinArgs(), ...args], pinEnv(), opts);
}

// One pinned call on the checkout `root` (its top folder).
// `opts.identity`: GIT_AUTHOR_*/GIT_COMMITTER_* for a commit (unit 22): the environment beats every
// config file, the repo's [committer] and [author] sections included.
function pinned(root, args, env, { identity = null, ...opts } = {}) {
  const { path: excludesFile } = excludesFor(env, root, gitBinary);
  return exec(root, ['--no-replace-objects', ...pinArgs({ excludesFile }), ...args], { ...pinEnv({ top: root }), ...(identity ?? {}) }, opts);
}

// The repo check for `root`: the shape on every call (a few lstats), the config and LFS check
// when what they read has changed.
export function checkRepo(root, env) {
  checkShape(root);
  const sig = `${configSignature(root)}|${statSignature(globalConfigPath(env.HOME ?? '/nonexistent'))}`;
  if (checked.get(root) === sig) return;
  const listConfig = (file) => {
    const r = pinnedNoRepo(['config', '--file', file, '--list', '--null'], { raw: true });
    if (!r.ok) throw new StoreError(`${file}: git can't read it`, { path: file, code: 'repo-config', hint: 'check the file with: git config --file <it> --list' });
    return parseConfigList(r.out);
  };
  checkConfig(root, { listConfig, allow: personalRepoConfigAllow(env.HOME) });
  checkLfs(root, {
    attributeFiles: () => {
      const r = pinned(root, ['ls-files', '-z', '--cached', '--', ':(glob)**/.gitattributes'], env, { raw: true, maxBuffer: 16 * MAX_OUTPUT });
      if (!r.ok) throw new StoreError('git ls-files failed', { code: 'git-failed' });
      return nulList(r.out);
    },
  });
  checked.set(root, sig);
}

// What `mirai trust` shows about MIRAI's git on a checkout whose repo check passed.
export function pinnedGitInfo(root, env) {
  checkRepo(root, env);
  return { binary: gitBinary, excludes: excludesFor(env, root, gitBinary) };
}

function statSignature(path) {
  try {
    const s = statSync(path);
    return `${s.ino}:${s.size}:${s.mtimeMs}:${s.ctimeMs}`;
  } catch {
    return '-';
  }
}

// What every git call checks first (the guards, then the repo check), for a caller that answers
// from what it kept instead of calling git (unit 58i: repoIdentity's memo).
export function gitChecks(root, env) {
  checkGuards(root);
  checkRepo(root, env);
}

function git(root, args, env, opts) {
  // The guard first: a change during a run is reported as one (repo-changed).
  checkGuards(root);
  checkRepo(root, env);
  return pinned(root, args, env, opts);
}

// A file's content at a commit (a string), or null when it isn't there or isn't readable (unit 51h).
export function fileAt(root, ref, path, env, { maxBytes = 1024 * 1024 } = {}) {
  const r = git(root, ['show', `${ref}:${path}`], env, { raw: true, maxBuffer: maxBytes * 2 });
  return r.ok && r.out.length <= maxBytes ? String(r.out) : null;
}

// The checkout's top folder (its real path), or null when `cwd` is not inside one: the first
// folder up from `cwd` holding `.git`. Found without git, so a `core.worktree` can't move it;
// a `.git` that is a file (a worktree, a submodule, a link to another repo) is refused.
export function topLevel(cwd) {
  let dir;
  try {
    dir = realpathSync(cwd);
  } catch {
    return null;
  }
  for (;;) {
    let info = null;
    try {
      info = lstatSync(join(dir, '.git'));
    } catch {
      // not here
    }
    if (info?.isDirectory()) return dir;
    if (info?.isFile()) throw gitFileError(join(dir, '.git'));
    if (info?.isSymbolicLink()) throw new StoreError(`${join(dir, '.git')} is a symbolic link`, { path: join(dir, '.git'), code: 'git-file', exitCode: EXIT.BLOCKED, hint: 'MIRAI runs in the main checkout of a repo, whose .git is a real folder' });
    if (info) return null; // something else: not a checkout MIRAI runs in
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

export function isShallow(root, env) {
  const r = git(root, ['rev-parse', '--is-shallow-repository'], env);
  return r.ok && r.out === 'true';
}

// The root commits of `ref`, sorted; null when the ref doesn't exist or has no commits. This
// walks the whole history, so it gets more time than the other calls.
export function rootCommits(root, ref, env) {
  const r = git(root, ['rev-list', '--max-parents=0', ref, '--'], env, { timeout: 60_000 });
  if (!r.ok || r.out === '') return null;
  const roots = r.out.split('\n').sort();
  if (!roots.every((sha) => /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(sha))) {
    throw new StoreError('git returned something that is not a commit id', { code: 'git-output' });
  }
  return roots;
}

export function refExists(root, ref, env) {
  return git(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], env).ok;
}

// One config value from the repo's own config files (config.worktree first, as git reads it
// when that file is in use), or null. Read by file, so a pin never hides the repo's value (unit
// 14b); includes are refused by the repo check anyway.
export function configValue(root, key, env) {
  for (const file of ['config.worktree', 'config']) {
    if (file === 'config.worktree' && !existsSync(join(root, '.git', file))) continue;
    const r = git(root, ['config', '--file', join(root, '.git', file), '--get', key], env);
    if (r.ok && r.out !== '') return r.out;
  }
  return null;
}

// The remotes with a URL, from the repo's own config file: a Map from name to its (first) URL.
export function remotes(root, env) {
  const r = git(root, ['config', '--file', join(root, '.git', 'config'), '--null', '--get-regexp', '^remote\\..*\\.url$'], env);
  const found = new Map();
  if (!r.ok) return found;
  for (const entry of r.out.split('\0')) {
    const nl = entry.indexOf('\n');
    if (nl === -1) continue;
    const name = entry.slice(0, nl).replace(/^remote\./, '').replace(/\.url$/, '');
    if (!found.has(name)) found.set(name, entry.slice(nl + 1));
  }
  return found;
}

// The entries of a tree path on a ref: [{ mode, type, sha, path }], plus each blob's `size`
// with `sizes` (unit 17a). Null when the ref or path is missing. Used to read committed public
// keys from the integration branch (unit 06).
export function lsTree(root, ref, path, env, { recursive = false, sizes = false, maxBuffer = 16 * MAX_OUTPUT, timeout = TIMEOUT_MS } = {}) {
  // Literal pathspecs: a path is a path, never a pattern (`:(glob)…`), wherever it came from.
  const r = git(root, ['--literal-pathspecs', 'ls-tree', '-z', ...(recursive ? ['-r'] : []), ...(sizes ? ['-l'] : []), `${ref}^{tree}`, '--', path], env, { maxBuffer, timeout });
  if (!r.ok) return null;
  return r.out.split('\0').filter(Boolean).map((line) => {
    const tab = line.indexOf('\t');
    const [mode, type, sha, size] = line.slice(0, tab).split(/ +/);
    return { mode, type, sha, path: line.slice(tab + 1), ...(sizes ? { size: size === '-' ? null : Number(size) } : {}) };
  });
}

// The id of a tree path on a ref (to cache what was read from it), or null.
export function treeId(root, ref, path, env) {
  const r = git(root, ['rev-parse', '--verify', '--quiet', `${ref}:${path}`], env);
  return r.ok && /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(r.out) ? r.out : null;
}

// Several blobs' exact bytes in one git call (cat-file --batch): a Map from id to a Buffer, or
// to null when the blob is missing or larger than `maxBytes`.
export function catBlobs(root, shas, env, { maxBytes = 16 * 1024, maxTotal = MAX_OUTPUT } = {}) {
  const found = new Map();
  if (shas.length === 0) return found;
  for (const sha of shas) {
    if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(sha)) throw new StoreError('not a blob id', { code: 'git-output' });
  }
  const r = git(root, ['cat-file', '--batch'], env, { raw: true, input: Buffer.from(`${shas.join('\n')}\n`), maxBuffer: maxTotal + shas.length * 128 });
  if (!r.ok) throw new StoreError('git cat-file failed', { code: 'git-output' });
  const out = r.out;
  let at = 0;
  for (const sha of shas) {
    const nl = out.indexOf(0x0a, at);
    if (nl === -1) throw new StoreError('git cat-file returned less than asked', { code: 'git-output' });
    const head = out.subarray(at, nl).toString('latin1');
    at = nl + 1;
    const m = /^([0-9a-f]+) (\w+) (\d+)$/.exec(head);
    if (!m) {
      found.set(sha, null); // "<sha> missing"
      continue;
    }
    const size = Number(m[3]);
    const body = out.subarray(at, at + size);
    at += size + 1; // the content, then a newline
    found.set(sha, m[2] === 'blob' && size <= maxBytes ? Buffer.from(body) : null);
  }
  return found;
}

// The files git knows under `paths` (repo-relative; '.' for all): tracked ones plus new ones
// that .gitignore doesn't exclude (unit 07b). Relative paths with "/", or null when git fails.
// A nested repo there is refused (unit 14b: `add -A` would run its config).
export function lsFiles(root, paths, env) {
  // The index once, with modes (a gitlink is a nested repo), then the new files.
  const staged = git(root, ['ls-files', '-z', '--stage', '--', ...paths], env, { raw: true, timeout: 60_000, maxBuffer: 256 * 1024 * 1024 });
  const others = git(root, ['ls-files', '-z', '--others', '--exclude-standard', '--', ...paths], env, { raw: true, timeout: 60_000, maxBuffer: 64 * 1024 * 1024 });
  if (!staged.ok || !others.ok) return null;
  const untracked = nulList(others.out);
  checkNested(staged.out, untracked);
  const cached = nulList(staged.out).map((line) => line.slice(line.indexOf('\t') + 1));
  return [...new Set([...cached, ...untracked])];
}

// `ls-files --stage` output for `paths`, for the nested-repo check (a gitlink has mode 160000).
function stageOf(root, paths, env) {
  const r = git(root, ['ls-files', '-z', '--stage', '--', ...paths], env, { raw: true, timeout: 60_000, maxBuffer: 256 * 1024 * 1024 });
  if (!r.ok) throw new StoreError('git ls-files failed', { code: 'git-failed' });
  return r.out;
}

// The checkout's `.env*` files at any depth, whatever their case: tracked, untracked and ignored
// (unit 13b: each real one is denied to agents by exact path, besides the `.env*` glob deny).
// Only those names are output, though git still walks ignored folders to apply the pathspec.
// Files inside nested repos and submodules aren't listed: the glob denies cover them.
export function envFiles(root, env) {
  const spec = ':(glob,icase)**/.env*';
  const out = new Set();
  for (const args of [['--cached', '--others', '--exclude-standard'], ['--others', '--ignored', '--exclude-standard']]) {
    const r = git(root, ['ls-files', '-z', ...args, '--', spec], env, { raw: true, timeout: 60_000, maxBuffer: 16 * MAX_OUTPUT });
    if (!r.ok) throw new StoreError('git ls-files failed', { code: 'git-failed' });
    for (const n of r.out.toString('utf8').split('\0').filter(Boolean)) out.add(n);
  }
  return [...out].sort();
}

// The branch a symbolic ref points at (`refs/remotes/origin/HEAD` -> "main"; `HEAD` -> the
// current branch), or null when it isn't a symbolic ref (a detached HEAD, no origin/HEAD).
export function symbolicBranch(root, ref, env) {
  const r = git(root, ['symbolic-ref', '--quiet', ref], env);
  // The exact prefix, not --short: a short name can be ambiguous (a tag or a remote with a
  // slash in its name).
  const prefix = ref === 'HEAD' ? 'refs/heads/' : ref.replace(/HEAD$/, '');
  if (!r.ok || !r.out.startsWith(prefix) || r.out.length === prefix.length) return null;
  return r.out.slice(prefix.length);
}

// Whether another work tree of this repo (git worktree add) has `branch` checked out, or git can't say:
// moving the branch then would leave that one's files behind it.
export function checkedOutElsewhere(root, branch, env) {
  const r = git(root, ['worktree', 'list', '--porcelain'], env);
  return !r.ok || r.out.split(/\n\n/).slice(1).some((w) => w.split('\n').includes(`branch refs/heads/${branch}`));
}

// The paths git would ignore, of `paths` (relative to `root`), given every ignore rule: the
// repo's .gitignore files, .git/info/exclude and the user's global excludes (unit 10).
export function ignoredPaths(root, paths, env) {
  if (paths.length === 0) return [];
  const r = git(root, ['check-ignore', '--stdin', '-z'], env, { input: `${paths.join('\0')}\0` });
  if (r.ok) return r.out.split('\0').filter(Boolean);
  if (r.status === 1) return [];
  throw new StoreError('git check-ignore failed', { code: 'git-failed' });
}

// Diffs as data (unit 12): no external diff driver, no textconv, no rename detection (a rename
// counts as both paths), whatever the repo's config says. Submodule changes count; a nested repo
// in the work tree is refused before the diff looks into it (unit 14b).
const DIFF_ARGS = ['diff', '--name-only', '-z', '--no-renames', ...DIFF_FLAGS, '--ignore-submodules=none'];

// The paths that differ between two commits, or between a commit and the work tree (`to`
// omitted), sorted. With the work tree, untracked files git doesn't ignore count too.
export function changedNames(root, from, to, env) {
  let untracked = [];
  if (!to) {
    const u = git(root, ['ls-files', '-z', '--others', '--exclude-standard'], env, { raw: true, maxBuffer: 16 * MAX_OUTPUT });
    if (!u.ok) throw new StoreError('git ls-files failed', { code: 'git-failed' });
    untracked = nulList(u.out);
    checkNested(stageOf(root, ['.'], env), untracked);
  }
  // Raw output: trimming would eat a leading space of the first path.
  const r = git(root, [...DIFF_ARGS, from, ...(to ? [to] : []), '--'], env, { raw: true, maxBuffer: 16 * MAX_OUTPUT });
  if (!r.ok) throw new StoreError(`git diff ${from}${to ? `..${to}` : ''} failed`, { code: 'git-failed' });
  const names = new Set(nulList(r.out));
  for (const n of untracked) names.add(n);
  return [...names].sort();
}

const nulList = (bytes) => bytes.toString('utf8').split('\0').filter(Boolean);

// Unit 54 (54-29, the key-change rule in CI): each path two commits differ in, with git's letter
// (A added, M modified, D deleted, T type changed): [{ path, status }], sorted by path.
export function changedStatus(root, from, to, env) {
  const r = git(root, ['diff', '--name-status', '-z', '--no-renames', ...DIFF_FLAGS, '--ignore-submodules=none', from, to, '--'], env, { raw: true, maxBuffer: 16 * MAX_OUTPUT });
  if (!r.ok) throw new StoreError(`git diff ${from}..${to} failed`, { code: 'git-failed' });
  const parts = nulList(r.out);
  const out = [];
  for (let i = 0; i + 1 < parts.length; i += 2) out.push({ status: parts[i][0], path: parts[i + 1] });
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

// The lines a change touched (unit 16b), for diff coverage: `git diff -U0` from a commit to a
// commit or to the work tree, with DIFF_ARGS' pins, the default prefixes and a fixed algorithm
// whatever the repo's config says, read by src/tests/diff.js. With the work tree, an untracked
// file git doesn't ignore is wholly added (a binary one has no lines). Renames are off, so a moved
// file is wholly added (a known limit for units 26 and 54). Returns parseDiff's { files }.
const UNIFIED_ARGS = ['diff', '-U0', '--no-renames', ...DIFF_FLAGS, '--ignore-submodules=none', '--src-prefix=a/', '--dst-prefix=b/', '--diff-algorithm=myers', '--no-relative'];
export const UNTRACKED_MAX_BYTES = 4 * 1024 * 1024;
// `text` (unit 24a, the review; TL3-12): `--text`, so a branch's `.gitattributes` (`-diff`,
// `binary`) can't make git print "Binary files differ" for a file and hide its lines; the caller
// tells real binary files apart by their bytes. `near`: parseDiff's lines beside each removal.
// `renames: 'exact'` (unit 26b, diff coverage; Jet's decision 4): git looks for renames with
// identical content only (--find-renames=100%, which needs no similarity guess, so another git
// finds the same), and a pure move has no added lines; a moved file with any edit stays wholly
// added. Commits only.
export function changedLines(root, from, to, env, { text = false, near = false, renames = false } = {}) {
  if (renames && !to) throw new StoreError('exact renames are read between two commits only', { code: 'bad-diff-args' });
  // With the work tree, a nested repo is refused before the diff looks into it (as changedNames).
  let untracked = [];
  if (!to) {
    const u = git(root, ['ls-files', '-z', '--others', '--exclude-standard'], env, { raw: true, maxBuffer: 16 * MAX_OUTPUT });
    if (!u.ok) throw new StoreError('git ls-files failed', { code: 'git-failed' });
    untracked = nulList(u.out);
    checkNested(stageOf(root, ['.'], env), untracked);
  }
  const args = renames === 'exact' ? UNIFIED_ARGS.map((a) => (a === '--no-renames' ? '--find-renames=100%' : a)) : UNIFIED_ARGS;
  const r = git(root, [...args, ...(text ? ['--text'] : []), from, ...(to ? [to] : []), '--'], env, { raw: true, maxBuffer: 64 * MAX_OUTPUT, timeout: 120_000 });
  if (!r.ok) throw new StoreError(`git diff ${from}${to ? `..${to}` : ''} failed`, { code: 'git-failed' });
  const { files } = parseDiff(r.out, undefined, { near, renames: renames === 'exact' ? 'exact' : false });
  for (const path of untracked) files.push(untrackedFile(root, path));
  return { files };
}

// The patch a reviewer reads (unit 24a): `git diff` between two commits with UNIFIED_ARGS' pins,
// `context` lines around each change and `--text` (see changedLines). Commits only: never the work
// tree. Returns the raw bytes, for src/review/diff.js to split by file.
export function reviewPatch(root, from, to, env, { context = 3 } = {}) {
  if (!Number.isInteger(context) || context < 0 || context > 50) throw new StoreError('a review patch\'s context is 0 to 50 lines', { code: 'bad-context' });
  const args = ['diff', `-U${context}`, ...UNIFIED_ARGS.slice(2), '--text', from, to, '--'];
  const r = git(root, args, env, { raw: true, maxBuffer: 64 * MAX_OUTPUT, timeout: 120_000 });
  if (!r.ok) throw new StoreError(`git diff ${from}..${to} failed`, { code: 'git-failed' });
  return r.out;
}

// The patch a proof hashes (unit 25a; D-16, G14): `git diff` between two commits over exactly
// `paths` (literal pathspecs), every flag that changes the output named here whatever the repo's
// config says: D-16's quotePath, prefixes, no renames, 3 lines of context, myers; and the settings
// AR3-6 lists (no inter-hunk merging, the default indent heuristic, no order file, blank context
// lines as " "). `--text` instead of D-16's `--binary`: every file's bytes as lines, so a binary
// file's content counts without git's delta encoding (which can differ between git versions, and
// CI's git isn't yours), and a `.gitattributes` (`-diff`, `binary`) can't change the patch (as
// TL3-12 for the review). Commits only. Many paths are diffed a batch at a time (`git diff` reads
// no pathspec file): the caller sorts the sections, so the batches don't matter. Returns the raw
// bytes; an empty `paths` is an empty patch.
const PROOF_ARGS = ['diff', '-U3', '--no-renames', ...DIFF_FLAGS, '--ignore-submodules=none', '--src-prefix=a/', '--dst-prefix=b/', '--diff-algorithm=myers', '--no-relative', '--inter-hunk-context=0', '--indent-heuristic', '--text', '-O/dev/null'];
const PATHS_PER_CALL_BYTES = 128 * 1024;
export function proofPatch(root, from, to, paths, env) {
  const out = [];
  let batch = [];
  let size = 0;
  const flush = () => {
    if (!batch.length) return;
    const args = ['-c', 'core.quotePath=true', '-c', 'diff.suppressBlankEmpty=false', ...PROOF_ARGS, from, to, '--', ...batch];
    const r = git(root, args, env, { raw: true, maxBuffer: 256 * MAX_OUTPUT, timeout: 300_000 });
    if (!r.ok) throw new StoreError(`git diff ${from.slice(0, 12)}..${to.slice(0, 12)} failed`, { code: 'git-failed' });
    out.push(r.out);
    batch = [];
    size = 0;
  };
  for (const p of paths) {
    const spec = `:(literal)${p}`;
    if (size + spec.length > PATHS_PER_CALL_BYTES) flush();
    batch.push(spec);
    size += spec.length + 1;
  }
  flush();
  return Buffer.concat(out);
}

// An untracked file as a diff would show it: every line added. Read without following a link
// (a link is one line, its target, as git would store it), and never opened as anything but a
// regular file. Larger than UNTRACKED_MAX_BYTES: `too_large`, its lines not counted.
function untrackedFile(root, path) {
  const abs = join(root, path);
  const file = { path, status: 'added', added: [], removed: [], binary: false };
  if (lstatSync(abs).isSymbolicLink()) return { ...file, added: [1] };
  let fd;
  try {
    fd = openSync(abs, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch {
    return file;
  }
  let bytes;
  try {
    const info = fstatSync(fd);
    if (!info.isFile()) return file;
    if (info.size > UNTRACKED_MAX_BYTES) return { ...file, too_large: true };
    bytes = Buffer.alloc(info.size);
    readSync(fd, bytes, 0, info.size, 0);
  } finally {
    closeSync(fd);
  }
  // Git's own test: a NUL in the first 8,000 bytes.
  if (bytes.subarray(0, 8000).includes(0)) return { ...file, binary: true };
  const text = bytes.toString('utf8');
  const count = text === '' ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
  return { ...file, added: Array.from({ length: count }, (_, i) => i + 1) };
}

// The work tree's files that git ignores (unit 12): ignored folders come as one entry ending in
// "/", not their contents.
export function ignoredNames(root, env) {
  const r = git(root, ['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory'], env, { raw: true, maxBuffer: 16 * MAX_OUTPUT });
  if (!r.ok) throw new StoreError('git ls-files failed', { code: 'git-failed' });
  // git lists a folder whose contents are all ignored both as "x/" and file by file: keep the
  // files then, and the folder only when its contents aren't listed.
  const all = nulList(r.out);
  return all.filter((n) => !n.endsWith('/') || !all.some((m) => m !== n && m.startsWith(n)));
}

// What `git status` shows in the work tree (unit 14d's gate): changed, staged and new files that
// aren't ignored, at any depth, as porcelain v2 entries. Empty means clean. No optional locks, so
// it never rewrites the index.
export function workTreeChanges(root, env) {
  const r = git(root, ['--no-optional-locks', 'status', '--porcelain=v2', '--untracked-files=all', '--ignore-submodules=none', '-z'], env, { raw: true, timeout: 60_000, maxBuffer: 16 * MAX_OUTPUT });
  if (!r.ok) throw new StoreError('git status failed', { code: 'git-failed' });
  return nulList(r.out);
}

// Tracked files `git status` doesn't look at: marked assume-unchanged (a lowercase tag in
// `ls-files -v`) or skip-worktree (`S`). Their work-tree edits never show as changes.
export function hiddenFromStatus(root, env) {
  const r = git(root, ['ls-files', '-v', '-z'], env, { raw: true, timeout: 60_000, maxBuffer: 16 * MAX_OUTPUT });
  if (!r.ok) throw new StoreError('git ls-files failed', { code: 'git-failed' });
  return nulList(r.out).filter((e) => /^([a-z]|S) /.test(e)).map((e) => e.slice(2));
}

// The names of the local and remote-tracking branches (unit 17a, for the branch pattern): full ref
// names, at most `max`, sorted; a remote's HEAD isn't one.
export function branchRefs(root, env, { max = 2000 } = {}) {
  const r = git(root, ['for-each-ref', `--count=${max}`, '--format=%(refname)', 'refs/heads/', 'refs/remotes/'], env, { maxBuffer: 16 * MAX_OUTPUT });
  if (!r.ok) throw new StoreError('git for-each-ref failed', { code: 'git-failed' });
  return r.out.split('\n').filter((n) => n !== '' && !n.endsWith('/HEAD')).sort();
}

// The full messages of the last `max` commits on `ref` that aren't merges (unit 17a, for the
// commit format), newest first, as UTF-8 text. No signature check, no notes, no mailmap.
export function commitMessages(root, ref, env, { max = 200 } = {}) {
  const r = git(root, ['log', '-z', '--no-merges', `--max-count=${max}`, '--no-show-signature', '--no-notes', '--no-decorate', '--no-color', '--encoding=UTF-8', '--format=%B', `${ref}^{commit}`, '--'], env, { raw: true, maxBuffer: 16 * MAX_OUTPUT });
  if (!r.ok) throw new StoreError(`git log ${ref} failed`, { code: 'git-failed' });
  return r.out.toString('utf8').split('\0').filter((m) => m.trim() !== '');
}

// Unit 55 (R4): the newest commit on `ref` whose message has the trailer line `Mirai-Ticket:
// <ticket>` (every commit MIRAI makes on a ticket's branch carries it), or null.
export function ticketCommitOn(root, ref, ticket, env) {
  const esc = String(ticket).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const r = git(root, ['log', '-E', `--grep=^Mirai-Ticket: ${esc}$`, '--max-count=1', '--no-show-signature', '--no-notes', '--no-decorate', '--no-color', '--format=%H', `${ref}^{commit}`, '--'], env);
  if (!r.ok) return null;
  const sha = String(r.out).trim();
  return /^[0-9a-f]{40,64}$/.test(sha) ? sha : null;
}

// Unit 58j (F326): every commit on `ref` with the ticket's trailer line. Throws when git can't say.
export function ticketCommitsOn(root, ref, ticket, env, { trailer = 'Mirai-Ticket' } = {}) {
  const esc = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const r = git(root, ['log', '-E', `--grep=^${esc(trailer)}: ${esc(ticket)}$`, '--no-show-signature', '--no-notes', '--no-decorate', '--no-color', '--format=%H', `${ref}^{commit}`, '--'], env, { maxBuffer: 16 * MAX_OUTPUT });
  if (!r.ok) throw new StoreError(`git log ${ref} failed`, { code: 'git-failed' });
  return r.out.split('\n').filter(Boolean);
}

// The commit a ref points at, or null.
export function commitOf(root, ref, env) {
  const r = git(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], env);
  return r.ok && /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(r.out) ? r.out : null;
}

// A copy of the checkout's `branch` in `dest` (unit 18a: the red-team runner's own clone), with
// no work tree yet: `--no-local`, so objects are copied through git's transport, never hard-linked
// or read as files; no hooks run, no checkout, and the clone gets no config from `root`. The
// repo check runs on `root` first, as for every call.
export function cloneTo(root, dest, branch, env) {
  checkGuards(root);
  checkRepo(root, env);
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,200}$/.test(branch) || branch.includes('..')) throw new StoreError('not a branch name', { code: 'bad-branch' });
  const r = exec('/', ['--no-replace-objects', ...pinArgs(), 'clone', '--quiet', '--no-local', '--no-hardlinks', '--no-checkout', '--single-branch', '--branch', branch, '--', root, dest], pinEnv(), { timeout: 600_000 });
  if (!r.ok) throw new StoreError(`git clone of ${branch} failed`, { code: 'git-failed' });
}

// Switches the checkout to `branch` at commit `start` (unit 21b, a ticket's branch): created
// there, or moved there when the caller has checked it holds no commits of its own. Pinned as every
// call, so no hook runs. Throws when git refuses (a change in the tree it would overwrite).
export const BRANCH_NAME = /^(?!.*\.\.)(?!.*\/\/)(?!.*\.lock(?:\/|$))(?!.*\/$)[A-Za-z0-9][A-Za-z0-9._/-]{0,200}$/;
// With `start` null, it switches to the existing branch as it is (unit 22: a MIRAI branch with
// MIRAI's commits on it).
export function switchBranch(root, branch, start, env) {
  if (!BRANCH_NAME.test(branch)) throw new StoreError(`${JSON.stringify(branch.slice(0, 60))} isn't a branch name MIRAI uses`, { code: 'bad-branch' });
  if (start !== null && !/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(start)) throw new StoreError('not a commit id', { code: 'bad-branch' });
  switchTo(root, ['--no-guess', ...(start === null ? [branch] : ['-C', branch, start])], branch, env);
}

// Never over a file of yours: git replaces one it ignores without a word, unless told not to.
function switchTo(root, args, name, env) {
  const r = git(root, ['switch', '--quiet', '--no-overwrite-ignore', ...args], env, { timeout: 120_000 });
  if (r.ok) return;
  const files = [...r.err.matchAll(/^\t(.+)$/gm)].map((m) => m[1]);
  throw new StoreError(`git couldn't switch to ${name}${files.length ? `: it would overwrite ${files.slice(0, 5).join(', ')} (move it away first)` : ''}`, { code: 'git-failed', ...(files.length ? { hint: `move ${files.length === 1 ? 'that file' : 'those files'} out of the project (${name} has its own), then run it again` } : {}) });
}

// The checkout at commit `sha`, on no branch (a detached HEAD).
export function switchDetached(root, sha, env) {
  if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(sha)) throw new StoreError('not a commit id', { code: 'bad-ref' });
  switchTo(root, ['--detach', sha], sha.slice(0, 12), env);
}

// Whether `branch` (null: a detached HEAD) holds commits that no other branch or tag has, or git can't say.
export function holdsOwnCommits(root, branch, env) {
  const r = git(root, ['rev-list', '--count', branch === null ? 'HEAD' : `refs/heads/${branch}`, '--not', ...(branch === null ? [] : [`--exclude=${branch}`]), '--branches', '--tags', '--remotes'], env);
  return !r.ok || r.out.trim() !== '0';
}

// The number of commits reachable from `to` and not from `from`, or null.
export function commitsBetween(root, from, to, env) {
  const r = git(root, ['rev-list', '--count', `${from}..${to}`], env);
  return r.ok && /^\d+$/.test(r.out) ? Number(r.out) : null;
}

// MIRAI's commits (unit 22): everything git sees (tracked and new, never ignored) staged and
// committed in one step, pinned as every call (no hook, no signing program, no user config).
// `author` and `committer`: { name, email }, checked by the caller; `message`: the whole message.
// `paths`: these alone, each taken literally (`[id].vue` is one file, not a pattern); everything else
// stays as it is, staged or not.
// Returns the new commit's id. Throws when git refuses (nothing to commit is refused too).
export function commitAll(root, env, { message, author, committer, paths = null }) {
  // A nested repo is refused before anything is staged (14b: `add` would read its config).
  if (lsFiles(root, ['.'], env) === null) throw new StoreError('git couldn\'t list the project\'s files', { code: 'git-failed' });
  const add = git(root, ['--literal-pathspecs', 'add', '--all', '--', ...(paths ?? ['.'])], env, { timeout: 120_000 });
  if (!add.ok) throw new StoreError('git couldn\'t stage the changes', { code: 'git-failed' });
  const identity = { GIT_AUTHOR_NAME: author.name, GIT_AUTHOR_EMAIL: author.email, GIT_COMMITTER_NAME: committer.name, GIT_COMMITTER_EMAIL: committer.email };
  const r = git(root, ['--literal-pathspecs', 'commit', '--quiet', '--no-verify', '--no-edit', '--cleanup=verbatim', '--file=-', ...(paths ? ['--only', '--', ...paths] : [])], env, { input: message, timeout: 120_000, identity });
  if (!r.ok) throw new StoreError('git couldn\'t make the commit', { code: 'git-failed' });
  const sha = commitOf(root, 'HEAD', env);
  if (!sha) throw new StoreError('the commit has no id', { code: 'git-failed' });
  // Read back: what git wrote must be what MIRAI asked for (unit 22 review: no config may override it).
  const back = git(root, ['log', '-1', '--no-show-signature', '--format=%an%x00%ae%x00%cn%x00%ce', sha], env);
  const [an, ae, cn, ce] = back.ok ? back.out.split('\0') : [];
  if (an !== author.name || ae !== author.email || cn !== committer.name || ce !== committer.email) throw new StoreError(`the commit ${sha.slice(0, 12)} doesn't carry the identity MIRAI gave it`, { code: 'identity-changed' });
  return sha;
}

// The refs under a refs/mirai/ prefix, loose or packed (F302: a count of the files missed packed ones).
export function miraiRefsUnder(root, prefix, env) {
  if (!/^refs\/mirai\/[A-Za-z0-9._/-]{1,200}\/$/.test(prefix) || prefix.includes('..')) throw new StoreError('not a MIRAI ref prefix', { code: 'bad-ref' });
  const r = git(root, ['for-each-ref', '--format=%(refname)', prefix], env);
  if (!r.ok) throw new StoreError('git for-each-ref failed', { code: 'git-failed' });
  return r.out.split('\n').filter(Boolean);
}

// Sets `ref` (under refs/mirai/) to commit `sha`; with `create`, only if it doesn't exist yet.
export function setRef(root, ref, sha, env, { create = false } = {}) {
  if (!/^refs\/mirai\/[A-Za-z0-9._/-]{1,200}$/.test(ref) || ref.includes('..')) throw new StoreError('not a MIRAI ref', { code: 'bad-ref' });
  if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(sha)) throw new StoreError('not a commit id', { code: 'bad-ref' });
  const r = git(root, ['update-ref', ref, sha, ...(create ? ['0'.repeat(sha.length)] : [])], env);
  if (!r.ok) throw new StoreError(`git couldn't set ${ref}`, { code: 'git-failed' });
}

// Unit 53: refs/heads/<branch> set to `sha`, only if it is still at `expect` (null: only if it
// doesn't exist yet). Never the checked-out branch: the caller switches away first, or resets it.
export function moveBranchRef(root, branch, sha, expect, env) {
  if (!BRANCH_NAME.test(branch)) throw new StoreError(`${JSON.stringify(String(branch).slice(0, 60))} isn't a branch name MIRAI uses`, { code: 'bad-branch' });
  if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(sha) || (expect !== null && !/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(expect))) throw new StoreError('not a commit id', { code: 'bad-ref' });
  const r = git(root, ['update-ref', `refs/heads/${branch}`, sha, expect ?? '0'.repeat(sha.length)], env);
  if (!r.ok) throw new StoreError(`git couldn't move ${branch} (it moved, or it exists already)`, { code: 'ref-moved' });
}

// Unit 53: a branch deleted locally, only if it is still at `expect` (never the checked-out one).
export function deleteBranchRef(root, branch, expect, env) {
  if (!BRANCH_NAME.test(branch) || !/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(expect)) throw new StoreError('a branch and its commit', { code: 'bad-ref' });
  const r = git(root, ['update-ref', '-d', `refs/heads/${branch}`, expect], env);
  if (!r.ok) throw new StoreError(`git couldn't delete ${branch}`, { code: 'git-failed' });
}

// Puts the checkout back at commit `sha` (unit 22's discard): tracked files reset, and new files
// git sees removed. Ignored files are never touched.
// Unit 56c (56c-7, F173): `clean`, a list of paths, removes only those new files (literal paths,
// never a pattern); [] removes none. Left out, every new file git sees goes, as before.
export function resetTo(root, sha, env, { clean: only } = {}) {
  if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(sha)) throw new StoreError('not a commit id', { code: 'bad-ref' });
  if (only !== undefined && (!Array.isArray(only) || only.some((p) => typeof p !== 'string' || !p || p.startsWith('/') || p.includes('\0')))) throw new StoreError('the paths to clean are repo paths', { code: 'bad-path' });
  const reset = git(root, ['reset', '--quiet', '--hard', sha], env, { timeout: 120_000 });
  if (!reset.ok) throw new StoreError('git couldn\'t reset the tree', { code: 'git-failed' });
  if (only !== undefined && !only.length) return;
  const clean = git(root, ['clean', '--quiet', '--force', '-d', '--', ...(only === undefined ? ['.'] : only.map((p) => `:(literal)${p}`))], env, { timeout: 120_000 });
  if (!clean.ok) throw new StoreError('git couldn\'t remove the new files', { code: 'git-failed' });
}

// Unit 52 (52-14): the uncommitted changes of the checkout as one binary patch against HEAD, new
// files git sees included (never ignored ones), read through a throw-away index so the real one is
// untouched; and the list of the new files. Returns { patch: Buffer, untracked: [paths] }.
export function uncommittedPatch(root, env, { maxBytes = 64 * 1024 * 1024 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'mirai-cut-'));
  const index = { GIT_INDEX_FILE: join(dir, 'index') };
  try {
    if (!git(root, ['read-tree', 'HEAD'], env, { identity: index }).ok) throw new StoreError('git couldn\'t read HEAD', { code: 'git-failed' });
    if (!git(root, ['add', '--all', '--', '.'], env, { identity: index, timeout: 120_000 }).ok) throw new StoreError('git couldn\'t list the changes', { code: 'git-failed' });
    const d = git(root, ['diff', '--cached', '--binary', ...DIFF_FLAGS, '--src-prefix=a/', '--dst-prefix=b/', '--no-relative', 'HEAD'], env, { identity: index, raw: true, maxBuffer: maxBytes, timeout: 120_000 });
    if (!d.ok) throw new StoreError('git couldn\'t write the patch', { code: 'git-failed' });
    const u = git(root, ['ls-files', '-z', '--others', '--exclude-standard'], env, { raw: true });
    return { patch: d.out, untracked: u.ok ? nulList(u.out) : [] };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Unit 58i (F298, the queue's net): uncommittedPatch for `paths` only (literal repo paths), and
// those paths put back as HEAD has them (tracked: restored; new: removed). Nothing else is read or
// touched, so a change outside `paths` (yours) stays exactly as it is.
const literal = (paths) => paths.map((p) => {
  if (typeof p !== 'string' || !p || p.startsWith('/') || p.includes('\0')) throw new StoreError('the paths are repo paths', { code: 'bad-path' });
  return `:(literal)${p}`;
});
export function pathsPatch(root, env, paths, { maxBytes = 64 * 1024 * 1024 } = {}) {
  const specs = literal(paths);
  const dir = mkdtempSync(join(tmpdir(), 'mirai-cut-'));
  const index = { GIT_INDEX_FILE: join(dir, 'index') };
  try {
    if (!git(root, ['read-tree', 'HEAD'], env, { identity: index }).ok) throw new StoreError('git couldn\'t read HEAD', { code: 'git-failed' });
    if (!git(root, ['add', '--all', '--', ...specs], env, { identity: index, timeout: 120_000 }).ok) throw new StoreError('git couldn\'t list the changes', { code: 'git-failed' });
    const d = git(root, ['diff', '--cached', '--binary', ...DIFF_FLAGS, '--src-prefix=a/', '--dst-prefix=b/', '--no-relative', 'HEAD', '--', ...specs], env, { identity: index, raw: true, maxBuffer: maxBytes, timeout: 120_000 });
    if (!d.ok) throw new StoreError('git couldn\'t write the patch', { code: 'git-failed' });
    const u = git(root, ['ls-files', '-z', '--others', '--exclude-standard', '--', ...specs], env, { raw: true });
    return { patch: d.out, untracked: u.ok ? nulList(u.out) : [] };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
export function restorePaths(root, env, paths) {
  const tracked = paths.filter((p) => (lsTree(root, 'HEAD', p, env) ?? []).some((e) => e.path === p));
  const added = paths.filter((p) => !tracked.includes(p));
  if (tracked.length && !git(root, ['checkout', '--quiet', 'HEAD', '--', ...literal(tracked)], env, { timeout: 120_000 }).ok) throw new StoreError('git couldn\'t put the files back', { code: 'git-failed' });
  if (added.length) {
    git(root, ['rm', '--quiet', '--cached', '--ignore-unmatch', '--', ...literal(added)], env);
    if (!git(root, ['clean', '--quiet', '--force', '--', ...literal(added)], env, { timeout: 120_000 }).ok) throw new StoreError('git couldn\'t remove the new files', { code: 'git-failed' });
  }
}

// The commits on `to` and not on `from`: [{ sha, committerEmail, message }], newest first, at most `max`.
export function commitsSince(root, from, to, env, { max = 500 } = {}) {
  const r = git(root, ['log', `--max-count=${max}`, '--no-show-signature', '--format=%H%x00%ce%x00%B%x01', `${from}..${to}`], env, { maxBuffer: 16 * MAX_OUTPUT });
  if (!r.ok) return null;
  return r.out.split('\x01').map((x) => x.replace(/^\n/, '')).filter(Boolean).map((x) => {
    const [sha, committerEmail, message] = x.split('\0');
    return { sha, committerEmail, message: message ?? '' };
  });
}

// The commits of `range` (such as "base..sha") for the push check (unit 26a): [{ sha, parents,
// committerEmail, message }], newest first, at most `max`; null when git can't list them.
export function rangeCommits(root, range, env, { max = 10_000 } = {}) {
  // Unit 54 (54-56): the author's name and email too (a dependency bot's PR is named, never trusted).
  const r = git(root, ['log', `--max-count=${max}`, '--no-show-signature', '--no-notes', '--no-decorate', '--no-color', '--encoding=UTF-8', '--format=%H%x00%P%x00%ce%x00%an%x00%ae%x00%B%x01', range, '--'], env, { maxBuffer: 64 * MAX_OUTPUT, timeout: 60_000 });
  if (!r.ok) return null;
  return r.out.split('\x01').map((x) => x.replace(/^\n/, '')).filter(Boolean).map((x) => {
    const [sha, parents, committerEmail, authorName, authorEmail, message] = x.split('\0');
    return { sha, parents: (parents ?? '').split(' ').filter(Boolean), committerEmail, authorName: authorName ?? '', authorEmail: authorEmail ?? '', message: message ?? '' };
  });
}

// Whether `remote` has any remote-tracking ref here (unit 26a: the commits a push adds are the
// ones none of them reaches).
export function hasTrackingRefs(root, remote, env) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,100}$/.test(remote)) return false;
  const r = git(root, ['for-each-ref', '--count=1', '--format=%(refname)', `refs/remotes/${remote}/`], env);
  return r.ok && r.out !== '';
}

// What a push adds, for the secret scan (unit 26a): each commit of `head` not reachable from
// `exclude` (commit ids, or `--remotes=<name>`), with its message and its diff against its first
// parent (a root commit against the empty tree): `--text`, no renames, no context, no driver.
// Each commit starts with a line `<marker> <sha>`, and its diff with a line `<marker>`. Raw bytes;
// throws `git-output-too-large` over `maxBytes`.
export function pushLog(root, head, exclude, env, { marker, maxBytes = 64 * MAX_OUTPUT } = {}) {
  if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(head)) throw new StoreError('not a commit id', { code: 'bad-ref' });
  if (!/^[A-Za-z0-9-]{16,64}$/.test(marker ?? '')) throw new TypeError('a marker');
  const r = git(root, ['log', '-p', '--text', '-U0', '--no-renames', ...DIFF_FLAGS, '--ignore-submodules=none', '--diff-merges=first-parent', '--root', '--src-prefix=a/', '--dst-prefix=b/',
    '--no-show-signature', '--no-notes', '--no-decorate', '--encoding=UTF-8', `--format=${marker} %H%n%B%n${marker}`, head, '--not', ...exclude, '--'], env, { raw: true, maxBuffer: maxBytes, timeout: 120_000 });
  if (!r.ok) throw new StoreError('git log for the push failed', { code: 'git-failed' });
  return r.out;
}

// Sets core.hooksPath in the repo's own .git/config (unit 26a; never the global config).
export function setHooksPath(root, path, env) {
  const r = git(root, ['config', '--file', join(root, '.git', 'config'), 'core.hooksPath', path], env);
  if (!r.ok) throw new StoreError('git couldn\'t set core.hooksPath', { code: 'git-failed' });
}

// Commit ids of `range` (such as "base..ref"), oldest first with `reverse`, at most `max` of them
// (taken after the reversal: git applies --max-count before --reverse), or null.
export function revList(root, range, env, { reverse = false, max = 10_000, firstParent = false } = {}) {
  const r = git(root, ['rev-list', ...(firstParent ? ['--first-parent'] : []), range], env, { maxBuffer: 16 * MAX_OUTPUT });
  if (!r.ok) return null;
  const ids = r.out.split('\n').filter((x) => /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(x));
  return (reverse ? ids.reverse() : ids).slice(0, max);
}

// The best common ancestor of two commits, or null (unit 12: a change is measured from where its
// branch left the base, so later commits on the base don't count as the branch's).
// The first-parent commits of `range`, each with its parents (unit 29a: the merge commit an MR
// became, when the host didn't name it): [{ sha, parents: [..] }], newest first.
export function firstParentsWithParents(root, range, env, { max = 5_000 } = {}) {
  const r = git(root, ['rev-list', '--first-parent', '--parents', `--max-count=${max}`, range], env, { maxBuffer: 16 * MAX_OUTPUT });
  if (!r.ok) return null;
  return r.out.split('\n').map((l) => l.trim().split(' ')).filter((ids) => ids.length && ids.every((x) => /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(x))).map(([sha, ...parents]) => ({ sha, parents }));
}
export function mergeBase(root, a, b, env) {
  const r = git(root, ['merge-base', a, b], env);
  return r.ok && /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(r.out) ? r.out : null;
}

// Unit 53: a commit's tree id, or null.
export function treeOf(root, rev, env) {
  const r = git(root, ['rev-parse', '--verify', '--quiet', `${rev}^{tree}`], env);
  return r.ok && /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(r.out) ? r.out : null;
}

// Unit 53 (53-25): the tree git's own merge of `a` and `b` makes, without touching any ref, index
// or work tree (`merge-tree --write-tree`, git 2.38 or later): { tree, clean, files } (the
// conflicting paths when not clean), or null when git can't say.
export function mergeTreeOf(root, a, b, env) {
  const r = git(root, ['merge-tree', '--write-tree', '--name-only', '--no-messages', a, b], env, { maxBuffer: 4 * MAX_OUTPUT });
  if (!r.ok && r.status !== 1) return null;
  const lines = String(r.out ?? '').split('\n').filter(Boolean);
  const tree = lines[0];
  if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(tree ?? '')) return null;
  return { tree, clean: r.ok, files: r.ok ? [] : lines.slice(1) };
}

// Unit 53 (53-20): one commit replayed on the checked-out branch, its author and message kept,
// MIRAI as committer (`committer`: { name, email }). A conflict aborts it: { ok: false }.
export function cherryPick(root, sha, env, { committer }) {
  if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(sha)) throw new StoreError('not a commit id', { code: 'bad-ref' });
  const identity = { GIT_COMMITTER_NAME: committer.name, GIT_COMMITTER_EMAIL: committer.email };
  const r = git(root, ['cherry-pick', '--allow-empty', '--keep-redundant-commits', sha], env, { identity, timeout: 120_000 });
  if (r.ok) return { ok: true };
  git(root, ['cherry-pick', '--abort'], env);
  return { ok: false };
}

// Unit 53 (53-21): the code change from `from` to `to` as a binary patch (MIRAI's records left out).
export function codePatch(root, from, to, env) {
  const r = git(root, ['diff', '--binary', '--no-color', '--no-ext-diff', '--no-renames', from, to, '--', '.', ':(exclude).mirai/records'], env, { raw: true, maxBuffer: 64 * MAX_OUTPUT });
  return r.ok ? r.out : null;
}

// Unit 53 (53-21): `patch` applied to the work tree with a three-way merge. The files git couldn't
// merge keep conflict markers. { ok, conflicted: [paths] }.
export function applyThreeWay(root, patch, env) {
  if (!patch || !patch.length) return { ok: true, conflicted: [] };
  const r = git(root, ['apply', '--3way', '--whitespace=nowarn', '-'], env, { input: patch, timeout: 120_000 });
  const u = git(root, ['diff', '--name-only', '--diff-filter=U', '-z'], env);
  const conflicted = String(u.out ?? '').split('\0').filter(Boolean);
  return { ok: r.ok && conflicted.length === 0, conflicted, failed: !r.ok && conflicted.length === 0 };
}

// Unit 53 (53-20): git's stable patch id of the code change from `from` to `to` (the patch-id
// rule: equal ids mean the same change, wherever it sits), or null.
export function patchIdOf(root, from, to, env) {
  const patch = git(root, ['diff', '--no-color', '--no-ext-diff', '--no-renames', from, to, '--', '.', ':(exclude).mirai/records'], env, { maxBuffer: 64 * MAX_OUTPUT });
  if (!patch.ok) return null;
  if (!patch.out) return 'empty';
  const r = git(root, ['patch-id', '--stable'], env, { input: `${patch.out}\n` });
  return r.ok ? (r.out.split(' ')[0] || null) : null;
}

// Unit 53 (53-41): the host's integration tip, fetched into a private ref (never origin/<branch>,
// which the trust root compares with the local branch). Null when out of reach.
export const HOST_INTEGRATION_REF = (branch) => `refs/mirai/host/${branch}`;
export function fetchHostIntegration(root, host, branch, env) {
  if (!host) return null;
  try {
    return fetchBranch(root, host.pushUrl, branch, env, { helper: host.helper ?? null, ca: host.ca ?? null, into: HOST_INTEGRATION_REF(branch) });
  } catch {
    return null;
  }
}

// Unit 53 (53-23): a commit of `tree` with these parents, made without touching any ref, index or
// work tree (commit-tree). Returns its id.
export function commitTreeOf(root, env, { tree, parents, message, author, committer }) {
  const ident = { GIT_AUTHOR_NAME: author.name, GIT_AUTHOR_EMAIL: author.email, GIT_COMMITTER_NAME: committer.name, GIT_COMMITTER_EMAIL: committer.email };
  const r = git(root, ['commit-tree', tree, ...parents.flatMap((p) => ['-p', p]), '-F', '-'], env, { input: message, identity: ident });
  if (!r.ok || !/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(r.out)) throw new StoreError('git couldn\'t make the merge commit', { code: 'git-failed' });
  return r.out;
}

// Unit 54 (54-33): the commit that added each file under `.mirai/keys/` on `ref`, and its author:
// Map path → { sha, author, email } (the oldest adding commit wins). One `git log --diff-filter=A
// --name-only` limited to that folder; no signature check, no mailmap. null when git can't list it.
export function keyFileOrigins(root, ref, env, { max = 2000 } = {}) {
  const r = git(root, ['log', `--max-count=${max}`, '--diff-filter=A', '--no-renames', '--no-show-signature', '--no-notes', '--no-decorate', '--no-color', '--no-mailmap', '--encoding=UTF-8', '--format=%x01%H%x00%an%x00%ae', '--name-only', `${ref}^{commit}`, '--', '.mirai/keys/'], env, { maxBuffer: 16 * MAX_OUTPUT });
  if (!r.ok) return null;
  const out = new Map();
  for (const block of r.out.split('\x01').filter(Boolean)) {
    const [head, ...files] = block.split('\n');
    const [sha, author, email] = head.split('\0');
    if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(sha ?? '')) continue;
    // Newest first: an older adding commit (a file deleted and added again) overwrites.
    for (const f of files.map((x) => x.trim()).filter(Boolean)) out.set(f, { sha, author: author ?? '', email: email ?? '' });
  }
  return out;
}

// Whether commit `a` is an ancestor of (or equal to) commit `b`.
export function isAncestor(root, a, b, env) {
  return git(root, ['merge-base', '--is-ancestor', a, b], env).ok;
}

// The bytes at `rev:path` in one git call, or null (a missing ref or path, not a blob, or larger
// than `maxBytes`). For the launcher (unit 12b), which runs on every command.
export function blobAt(root, rev, path, env, { maxBytes = 4 * 1024 * 1024 } = {}) {
  let r;
  try {
    r = git(root, ['cat-file', '--batch'], env, { raw: true, input: Buffer.from(`${rev}:${path}\n`), maxBuffer: maxBytes + 1024 });
  } catch (err) {
    if (err.code === 'git-output-too-large') return null;
    throw err;
  }
  if (!r.ok) return null;
  const nl = r.out.indexOf(0x0a);
  const m = /^[0-9a-f]+ (\w+) (\d+)$/.exec(r.out.subarray(0, nl).toString('latin1'));
  if (!m || m[1] !== 'blob' || Number(m[2]) > maxBytes) return null;
  return Buffer.from(r.out.subarray(nl + 1, nl + 1 + Number(m[2])));
}

// A ref's commit id and the bytes at `ref:path`, in one git call: { commit, bytes } (each null
// when missing). For the launcher, which runs on every command (unit 12b).
export function commitAndBlob(root, ref, path, env, { maxBytes = 4 * 1024 * 1024 } = {}) {
  let r;
  try {
    r = git(root, ['cat-file', '--batch'], env, { raw: true, input: Buffer.from(`${ref}^{commit}\n${ref}:${path}\n`), maxBuffer: 2 * maxBytes + 4096 });
  } catch (err) {
    if (err.code === 'git-output-too-large') return { commit: null, bytes: null };
    throw err;
  }
  if (!r.ok) return { commit: null, bytes: null };
  const out = r.out;
  const read = (at) => {
    const nl = out.indexOf(0x0a, at);
    if (nl === -1) return null;
    const m = /^([0-9a-f]+) (\w+) (\d+)$/.exec(out.subarray(at, nl).toString('latin1'));
    if (!m) return { id: null, type: null, body: null, next: nl + 1 };
    const size = Number(m[3]);
    return { id: m[1], type: m[2], body: out.subarray(nl + 1, nl + 1 + size), next: nl + 1 + size + 1 };
  };
  const first = read(0);
  const second = first ? read(first.next) : null;
  return {
    commit: first?.type === 'commit' ? first.id : null,
    bytes: second?.type === 'blob' && second.body.length <= maxBytes ? Buffer.from(second.body) : null,
  };
}

// MIRAI's push (unit 27a; Jet's decision 1): pinned git as every call, plus one credential helper
// for this call only: the host's CLI (`gh` or `glab`, its absolute path recorded by `mirai init`),
// given your HOME and its config folder in the helper's own command, so git itself keeps the
// pinned empty HOME. The pins' empty `credential.helper` comes first and resets every helper a
// config file named; this one is added after it. The token stays between the CLI and git: never
// in arguments, files or the repo. `url` is the repo's https URL (never a remote's name, so
// `remote.*` config isn't read) or, for tests, an absolute path. `sha` goes to
// refs/heads/<branch>; `lease` is the sha the branch must still be at (`--force-with-lease`).
// `ca` (unit 27b): an absolute certificate-authority file, the one glab's config names for a
// self-hosted server, so git trusts the same authority glab does (`http.sslCAInfo`, this push
// only). `helper.vars`: more variables for the helper's own command (glab's quiet switches).
// No hook runs (the pins' hooksPath); the push check ran before this (unit 26a, decision 5).
// Returns { ok, out }; a refused push is { ok: false, why } with git's porcelain line; a host that
// can't be reached throws `host-transient` (F372: nobody refused anything).
export function pushBranch(root, url, branch, sha, env, { helper = null, lease = null, ca = null, timeout = 300_000 } = {}) {
  checkGuards(root);
  checkRepo(root, env);
  if (!(/^https:\/\/[^\s'"\\@]+$/.test(url) || (url.startsWith('/') && !/[\s'"\\]/.test(url)))) throw new StoreError('a push goes to an https URL', { code: 'bad-url' });
  if (!BRANCH_NAME.test(branch)) throw new StoreError(`${JSON.stringify(branch.slice(0, 60))} isn't a branch name MIRAI uses`, { code: 'bad-branch' });
  if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(sha) || (lease !== null && !/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(lease))) throw new StoreError('a push names full commit ids', { code: 'bad-sha' });
  const extra = hostArgs(helper, ca);
  const { path: excludesFile } = excludesFor(env, root, gitBinary);
  const args = ['--no-replace-objects', ...pinArgs({ excludesFile }), ...extra, 'push', '--porcelain', '--no-verify',
    ...(lease ? [`--force-with-lease=refs/heads/${branch}:${lease}`] : []), url, `${sha}:refs/heads/${branch}`];
  const r = exec(root, args, pinEnv({ top: root }), { timeout });
  if (r.ok) return { ok: true, out: r.out };
  if (noConnection(r.err)) throw hostCallFailed(r);
  const line = String(r.out ?? '').split('\n').find((l) => /^[!=*+ -]\t/.test(l)) ?? '';
  return { ok: false, why: line.split('\t').slice(2).join(' ').trim() || 'git refused the push' };
}

// F372: a git call on the host that failed: with no connection the run waits for the network
// (`host-transient`), else the call's own words and code.
const hostCallFailed = (r, message, code) => (noConnection(r.err)
  ? new StoreError('no internet: git can\'t reach the host', { code: 'host-transient', hint: 'check the internet connection; an epic run waits and goes on by itself' })
  : new StoreError(message, { code }));

// The host's credential helper and TLS settings for one git call (pushBranch, remoteRef,
// fetchObjects): see pushBranch.
function hostArgs(helper, ca) {
  const extra = [];
  if (helper) {
    const { command, home, configDir, configVar, vars = {} } = helper;
    if (![command, home, configDir].every((p) => typeof p === 'string' && p.startsWith('/'))) throw new StoreError('the credential helper needs absolute paths', { code: 'bad-helper' });
    if (!/^[A-Z_]{1,40}$/.test(configVar)) throw new StoreError('the credential helper\'s config variable isn\'t a name', { code: 'bad-helper' });
    const more = Object.entries(vars);
    if (!more.every(([k, v]) => /^[A-Z_]{1,40}$/.test(k) && /^[A-Za-z0-9_.-]{0,40}$/.test(v))) throw new StoreError('the credential helper\'s variables aren\'t plain names and values', { code: 'bad-helper' });
    extra.push('-c', `credential.helper=!HOME=${shQuote(home)} ${configVar}=${shQuote(configDir)}${more.map(([k, v]) => ` ${k}=${shQuote(v)}`).join('')} ${shQuote(command)} auth git-credential`);
  }
  extra.push('-c', 'http.sslVerify=true'); // the repo check refuses http.* in the repo's config too
  if (ca !== null) {
    if (typeof ca !== 'string' || !ca.startsWith('/') || /[\n\0]/.test(ca)) throw new StoreError('a certificate authority file is an absolute path', { code: 'bad-ca' });
    extra.push('-c', `http.sslCAInfo=${ca}`);
  }
  return extra;
}

const HOST_URL = (url) => /^https:\/\/[^\s'"\\@]+$/.test(url) || (url.startsWith('/') && !/[\s'"\\]/.test(url));
// An MR's head ref on the host (unit 29a, M1): refs/pull/<n>/head (GitHub) or
// refs/merge-requests/<n>/head (GitLab).
const MR_REF = /^refs\/(pull|merge-requests)\/[1-9][0-9]{0,9}\/head$/;

// The commit an MR's head ref names on the host, or null when it has none (unit 29a). Reads only.
export function remoteRef(root, url, ref, env, { helper = null, ca = null, timeout = 60_000 } = {}) {
  checkGuards(root);
  checkRepo(root, env);
  if (!HOST_URL(url)) throw new StoreError('MIRAI reads from an https URL', { code: 'bad-url' });
  if (!MR_REF.test(ref)) throw new StoreError(`${JSON.stringify(ref.slice(0, 60))} isn't a refs/pull/<n>/head or refs/merge-requests/<n>/head ref`, { code: 'bad-ref' });
  const { path: excludesFile } = excludesFor(env, root, gitBinary);
  const r = exec(root, ['--no-replace-objects', ...pinArgs({ excludesFile }), ...hostArgs(helper, ca), 'ls-remote', '--', url, ref], pinEnv({ top: root }), { timeout });
  if (!r.ok) throw hostCallFailed(r, `git couldn't read ${ref} from the host`, 'remote-failed');
  const m = /^([0-9a-f]{40}([0-9a-f]{24})?)\t/.exec(String(r.out));
  return m ? m[1] : null;
}

// Unit 53 (53-41): the host's branches and their tips, in one read (ls-remote --heads): a Map from
// branch name to sha. Two laptops see each other's work only on the host.
export function remoteHeads(root, url, env, { helper = null, ca = null, timeout = 60_000 } = {}) {
  checkGuards(root);
  checkRepo(root, env);
  if (!HOST_URL(url)) throw new StoreError('MIRAI reads from an https URL', { code: 'bad-url' });
  const { path: excludesFile } = excludesFor(env, root, gitBinary);
  const r = exec(root, ['--no-replace-objects', ...pinArgs({ excludesFile }), ...hostArgs(helper, ca), 'ls-remote', '--heads', '--', url], pinEnv({ top: root }), { timeout, maxBuffer: 16 * MAX_OUTPUT });
  if (!r.ok) throw hostCallFailed(r, 'git couldn\'t read the host\'s branches', 'remote-failed');
  const out = new Map();
  for (const line of String(r.out).split('\n')) {
    const m = /^([0-9a-f]{40}(?:[0-9a-f]{24})?)\trefs\/heads\/(.+)$/.exec(line);
    if (m && BRANCH_NAME.test(m[2])) out.set(m[2], m[1]);
  }
  return out;
}

// Fetches an MR head ref's commits into the object store only: no ref, no FETCH_HEAD, no tags
// (unit 29a: a squash-merged MR's head isn't on the integration branch).
export function fetchObjects(root, url, ref, env, { helper = null, ca = null, timeout = 300_000 } = {}) {
  checkGuards(root);
  checkRepo(root, env);
  if (!HOST_URL(url)) throw new StoreError('MIRAI reads from an https URL', { code: 'bad-url' });
  if (!MR_REF.test(ref)) throw new StoreError(`${JSON.stringify(ref.slice(0, 60))} isn't a refs/pull/<n>/head or refs/merge-requests/<n>/head ref`, { code: 'bad-ref' });
  const { path: excludesFile } = excludesFor(env, root, gitBinary);
  const r = exec(root, ['--no-replace-objects', ...pinArgs({ excludesFile }), ...hostArgs(helper, ca), 'fetch', '--quiet', '--no-tags', '--no-write-fetch-head', '--no-recurse-submodules', '--', url, ref], pinEnv({ top: root }), { timeout });
  return { ok: r.ok };
}

// Fetches the integration branch from the host into refs/remotes/origin/<branch> (unit 29d: your
// main after mirai merge), through the host's credential helper as the push. Returns its commit.
// `into` (unit 53, 53-41): a private ref to fetch into (refs/mirai/host/<branch>), so the epic
// chain can read the host's integration tip without moving origin/<branch> under the trust root.
export function fetchBranch(root, url, branch, env, { helper = null, ca = null, timeout = 300_000, into = null } = {}) {
  checkGuards(root);
  checkRepo(root, env);
  if (!HOST_URL(url)) throw new StoreError('MIRAI reads from an https URL', { code: 'bad-url' });
  if (!BRANCH_NAME.test(branch)) throw new StoreError(`${JSON.stringify(branch.slice(0, 60))} isn't a branch name MIRAI uses`, { code: 'bad-branch' });
  const { path: excludesFile } = excludesFor(env, root, gitBinary);
  const r = exec(root, ['--no-replace-objects', ...pinArgs({ excludesFile }), ...hostArgs(helper, ca), 'fetch', '--quiet', '--no-tags', '--no-write-fetch-head', '--no-recurse-submodules', '--', url, `+refs/heads/${branch}:${into ?? `refs/remotes/origin/${branch}`}`], pinEnv({ top: root }), { timeout });
  if (!r.ok) throw hostCallFailed(r, `git couldn't fetch ${branch} from the host`, 'fetch-failed');
  return commitOf(root, into ?? `refs/remotes/origin/${branch}`, env);
}

const shQuote = (s) => `'${String(s).replace(/'/g, '\'\\\'\'')}'`;

// Unit 38: the docs merge request's commit, made without touching your work tree, your index or
// your current branch: a private temporary index read from `parent`, the initiative's `folder`
// emptied and filled with `files` ([{ path, bytes }], each written as a blob), written as a tree
// and committed with MIRAI's identity (author you, committer MIRAI, as unit 22's commits). Calls:
// `read-tree`, `rm --cached --force` (the temporary index only; the work tree is never read),
// `hash-object -w --stdin`, `update-index --index-info`, `write-tree`,
// `rev-parse <commit>^{tree}` and `commit-tree`. Returns { sha, same } (same: the tree is the
// parent's, so there is nothing to commit and `sha` is the parent).
// Unit 61: `extra` ({ folder, files }) adds or replaces files in one other folder (the ADR folder),
// without taking out the rest of it: an initiative's ADRs ride in its docs merge request.
export function docsCommit(root, env, { parent, folder, files, message, author, committer, extra = null, keep = false }) {
  checkGuards(root);
  checkRepo(root, env);
  if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(parent)) throw new StoreError('not a commit id', { code: 'bad-ref' });
  const safe = (p) => typeof p === 'string' && /^[A-Za-z0-9._/@+-]{1,400}$/.test(p) && !p.split('/').some((x) => x === '' || x === '.' || x === '..');
  if (!safe(folder) || files.some((f) => !safe(f.path) || !f.path.startsWith(`${folder}/`))) throw new StoreError('a docs commit holds files of its folder only', { code: 'bad-path' });
  if (extra && (!safe(extra.folder) || extra.folder === folder || extra.folder.startsWith(`${folder}/`) || folder.startsWith(`${extra.folder}/`) || extra.files.some((f) => !safe(f.path) || posix.dirname(f.path) !== extra.folder))) throw new StoreError('a docs commit\'s other folder holds its own files only', { code: 'bad-path' });
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'mirai-docs-index-')));
  const index = { GIT_INDEX_FILE: join(tmp, 'index') };
  const run = (args, opts = {}) => {
    const r = pinned(root, args, env, { ...opts, identity: { ...index, ...(opts.identity ?? {}) } });
    if (!r.ok) throw new StoreError(`git ${args[0]} failed while making the docs commit`, { code: 'git-failed' });
    return r.out;
  };
  try {
    run(['read-tree', parent]);
    // Unit 51j: a lone ticket's commit adds its files to the tickets folder and keeps the others.
    if (!keep) run(['rm', '--cached', '-r', '-q', '--force', '--ignore-unmatch', '--', `:(literal)${folder}`]);
    const lines = [...files, ...(extra?.files ?? [])].map((f) => `100644 ${run(['hash-object', '-w', '--stdin'], { input: f.bytes })}\t${f.path}\n`).join('');
    if (lines) run(['update-index', '--index-info'], { input: lines });
    const tree = run(['write-tree']);
    if (tree === run(['rev-parse', `${parent}^{tree}`])) return { sha: parent, same: true };
    const ident = { GIT_AUTHOR_NAME: author.name, GIT_AUTHOR_EMAIL: author.email, GIT_COMMITTER_NAME: committer.name, GIT_COMMITTER_EMAIL: committer.email };
    const sha = run(['commit-tree', tree, '-p', parent, '-F', '-'], { input: message, identity: ident });
    if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(sha)) throw new StoreError('the docs commit has no id', { code: 'git-failed' });
    return { sha, same: false };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// Unit 54 (54-19, 54-54): a commit of whole files on top of `parent`, made on a private index
// (the work tree is never read or written): `mirai ci setup`'s commit on its own branch. Each file
// is added or replaced (mode 100644); nothing else changes. The same calls as docsCommit's.
// Returns { sha, same }.
export function filesCommit(root, env, { parent, files, message, author, committer }) {
  checkGuards(root);
  checkRepo(root, env);
  if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(parent)) throw new StoreError('not a commit id', { code: 'bad-ref' });
  const safe = (p) => typeof p === 'string' && /^[A-Za-z0-9._/@+-]{1,400}$/.test(p) && !p.split('/').some((x) => x === '' || x === '.' || x === '..' || x === '.git');
  if (!files.length || files.some((f) => !safe(f.path))) throw new StoreError('a files commit names repo paths only', { code: 'bad-path' });
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'mirai-files-index-')));
  const index = { GIT_INDEX_FILE: join(tmp, 'index') };
  const run = (args, opts = {}) => {
    const r = pinned(root, args, env, { ...opts, identity: { ...index, ...(opts.identity ?? {}) } });
    if (!r.ok) throw new StoreError(`git ${args[0]} failed while making the commit`, { code: 'git-failed' });
    return r.out;
  };
  try {
    run(['read-tree', parent]);
    const lines = files.map((f) => `100644 ${run(['hash-object', '-w', '--stdin'], { input: f.bytes })}\t${f.path}\n`).join('');
    run(['update-index', '--index-info'], { input: lines });
    const tree = run(['write-tree']);
    if (tree === run(['rev-parse', `${parent}^{tree}`])) return { sha: parent, same: true };
    const ident = { GIT_AUTHOR_NAME: author.name, GIT_AUTHOR_EMAIL: author.email, GIT_COMMITTER_NAME: committer.name, GIT_COMMITTER_EMAIL: committer.email };
    const sha = run(['commit-tree', tree, '-p', parent, '-F', '-'], { input: message, identity: ident });
    if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(sha)) throw new StoreError('the commit has no id', { code: 'git-failed' });
    return { sha, same: false };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// Unit 38: moves a docs branch (refs/heads/docs/<initiative>) to `sha`, only if it is still at
// `old` (null: only if it doesn't exist yet).
export function setDocsBranch(root, branch, sha, old, env) {
  if (!/^docs\/[a-z0-9][a-z0-9._-]{0,63}$/.test(branch) || !BRANCH_NAME.test(branch)) throw new StoreError('not a docs branch', { code: 'bad-branch' });
  if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(sha) || (old !== null && !/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(old))) throw new StoreError('not a commit id', { code: 'bad-ref' });
  const r = git(root, ['update-ref', `refs/heads/${branch}`, sha, old ?? '0'.repeat(sha.length)], env);
  if (!r.ok) throw new StoreError(`git couldn't move ${branch} (it moved meanwhile)`, { code: 'git-failed' });
}
