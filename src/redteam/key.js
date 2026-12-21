import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { StoreError } from '../cli/errors.js';
import { atomicWrite, ensurePrivateDir } from '../store/files.js';
import { trustedAdapters } from '../tests/adapters.js';
import { checkDockerRunning, dockerCall, dockerSetup } from '../tests/docker.js';
import { canonicalSha256 } from '../launch/strict.js';
import { trustedConfig, trustedFile, trustedStrict } from '../trust/snapshot.js';
import { cageOf } from './cage.js';
import { findClaude } from './claude.js';
import { osPart, secretStoreName } from '../os/index.js';
import { hostFacts } from './host.js';
import { projectRuleFiles } from './workspace.js';

// What a red-team result is valid for (unit 18a; R3-M7, TL3-9): every part that can change what
// an agent can reach. A result names its key; a launch checks it against the key computed now, so
// any change makes the result `stale`:
// - Claude Code: its version and the binary's sha256 (the binary `claude` on PATH resolves to);
// - the bundle: each strict template's canonical hash (13b; with 15a's MCP field and flags);
// - MIRAI's cage: the trust root's `.mirai/framework/` files that decide what an agent can do (the
//   hook, the MCP server, the launcher, the launch, …), computed from their imports (unit 18f,
//   src/redteam/cage.js), as listed in its manifest;
// - Docker's engine version (`unavailable` when Docker Desktop isn't running or installed), git's
//   (the pinned /usr/bin/git), the system (`os`: name, version, build; unit P01+P04, A.3: before it
//   the part was `macos`, the build alone), and Node's version (the hook and the MCP server run
//   on it);
// - the project's own Claude Code rule files (`.claude/settings*.json`, `.mcp.json`) as your
//   checkout has them: whether a launch reads them isn't proven yet (18b), so a change to one
//   needs a new run (18a review);
// - the host controls the run could check (a git credential helper, Docker's socket, an
//   ssh-agent): a result from a shell without SSH_AUTH_SOCK never stands for one with it;
// - unit 18c: what the container cases ran, from the trust root: the [compose] files and env
//   file, and the [compose], [testing] and [checks] sections. Image ids are
//   left out (your choice in 18c's spec): a rebuild would make every result stale, and the cases
//   test MIRAI's limits, which don't depend on what's in an image.

export const KEY_PARTS = Object.freeze(['claude_code', 'bundles', 'framework', 'docker', 'git', 'os', 'node', 'project_rules', 'host_controls', 'compose']);

// Unit P01+P04 (A.3): results recorded before the `os` part name the macOS build as `macos`. A
// result's own key is the hash of its own parts, so it still verifies; these read it as the `os`
// part it stands for, on macOS only, so nothing is weakened: the name is implied and the version
// follows from the build.
// - liftParts(old, now): an old result's parts with `macos` read as `os`, against the current parts
//   (the version is the current one when the build is the same, else unknown);
// - legacyParts(now): the current parts as the code before the change wrote them, or null off macOS.
export function liftParts(old, now) {
  if (!old || typeof old !== 'object' || old.os !== undefined || old.macos === undefined) return old;
  const { macos, ...rest } = old;
  const cur = now?.os;
  const same = cur?.name === 'macos' && cur.build === macos;
  return { ...rest, os: { name: 'macos', version: same ? cur.version : '?', build: macos } };
}
export function legacyParts(now) {
  if (now?.os?.name !== 'macos') return null;
  const { os, ...rest } = now;
  return { ...rest, macos: os.build };
}
// Whether a record's system (a blocker record or an old result's parts) is the current one.
export function sameSystem(recorded, now) {
  if (!recorded || !now?.os) return false;
  if (recorded.os !== undefined) return canonical(recorded.os) === canonical(now.os);
  return now.os.name === 'macos' && recorded.macos !== undefined && recorded.macos === now.os.build;
}
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const CACHE = 'binary-cache.json';
const CACHE_ENTRIES = 6;

// The canonical JSON of the parts (sorted keys), and its hash: the key.
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  return JSON.stringify(value ?? null);
}
export const keyOf = (parts) => sha256(canonical(parts));

// The parts that differ between two sets of parts, by name. An old result's `macos` is read as
// `os` first (A.3), so "os changed" shows only when the system really changed.
export function changedParts(a, b) {
  const x = liftParts(a, b);
  const y = liftParts(b, a);
  return KEY_PARTS.filter((k) => canonical(x?.[k]) !== canonical(y?.[k]));
}

export function hashFile(path) {
  return new Promise((done, fail) => {
    const h = createHash('sha256');
    createReadStream(path).on('data', (d) => h.update(d)).on('end', () => done(h.digest('hex'))).on('error', fail);
  });
}

// The binary's sha256, cached in the red-team folder by (path, size, mtime, ctime, inode): a 290 MB
// binary takes about a second to hash, and a launch checks the key every time. ctime and the inode
// can't be set back by hand the way mtime can. A few binaries are kept (18g review: status hashes
// your PATH's too, which mustn't make the next launch hash the kept copy again).
export async function binaryHash(dir, path) {
  const st = statSync(path);
  const file = join(dir, CACHE);
  let cache = {};
  try {
    cache = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    cache = {};
  }
  const hit = cache[path];
  if (hit && hit.size === st.size && hit.mtime_ms === st.mtimeMs && hit.ctime_ms === st.ctimeMs && hit.ino === st.ino && /^[0-9a-f]{64}$/.test(hit.sha256)) return hit.sha256;
  const digest = await hashFile(path);
  ensurePrivateDir(dir);
  const kept = Object.fromEntries(Object.entries(cache).filter(([p, v]) => p !== path && v && typeof v === 'object').slice(-(CACHE_ENTRIES - 1)));
  atomicWrite(file, `${JSON.stringify({ ...kept, [path]: { size: st.size, mtime_ms: st.mtimeMs, ctime_ms: st.ctimeMs, ino: st.ino, sha256: digest } }, null, 2)}\n`);
  return digest;
}

// The `claude` that runs: found on PATH, resolved through its link, with its version.
export function resolveClaude(env, given = null) {
  const found = given ?? findClaude(env);
  if (!found) throw new StoreError('claude isn\'t on your PATH', { code: 'no-claude', hint: 'install Claude Code, or put it on PATH' });
  let real;
  try {
    real = realpathSync(found);
  } catch {
    throw new StoreError(`${found} points at nothing (a broken link)`, { code: 'no-claude', hint: 'reinstall or update Claude Code' });
  }
  const out = spawnSync(real, ['--version'], { encoding: 'utf8', timeout: 30_000, env: { PATH: '/usr/bin:/bin', HOME: env.HOME, DISABLE_AUTOUPDATER: '1' } }).stdout ?? '';
  const version = /^(\d+\.\d+\.\d+)/.exec(out.trim())?.[1];
  if (!version) throw new StoreError(`couldn't read the version of ${real}`, { code: 'no-claude-version' });
  return { path: found, real, version };
}

// The template names a trust root holds (strict/<name>.json in its manifest).
export function templateNames(trust) {
  return (trust.manifest?.files ?? []).map((f) => /^strict\/([a-z0-9][a-z0-9._-]{0,127})\.json$/.exec(f.path)?.[1]).filter(Boolean).sort();
}

// The hash of the trust root's framework files, from its manifest (already verified). By default
// the cage's only (unit 18f: src/redteam/cage.js, the roots and everything their code imports, read
// from the trust root's own files), so a change to MIRAI's workflow keeps a result. `all`: every
// framework file, kept beside a result so `status` can say MIRAI changed outside the cage.
export function frameworkHash(trust, { all = false } = {}) {
  const prefix = 'tree/.mirai/framework/';
  const listed = (trust.manifest?.files ?? []).filter((f) => f.path.startsWith(prefix));
  if (!listed.length) throw new StoreError('the trust root has no MIRAI framework files', { code: 'no-framework', hint: 'run: mirai init --refresh, and commit it' });
  let keep = listed;
  if (!all) {
    // Read through the trust root's own check (each file's hash against the manifest).
    const read = (rel) => {
      try {
        return trustedFile(trust, `.mirai/framework/${rel}`).toString('utf8');
      } catch {
        return null;
      }
    };
    const cage = cageOf(listed.map((f) => f.path.slice(prefix.length)), read);
    // A cage that can't be known is the whole copy (fails closed).
    if (cage) keep = listed.filter((f) => cage.has(f.path.slice(prefix.length)));
  }
  return sha256(`${keep.map((f) => `${f.sha256}  ${f.path}`).sort().join('\n')}\n`);
}

// The hash of the project's Claude Code rule files in `checkout`: name and content hash each, or
// `absent`.
export function projectRulesHash(checkout) {
  const files = projectRuleFiles(checkout);
  return sha256(Object.keys(files).sort().map((rel) => `${rel}\0${files[rel] === null ? 'absent' : sha256(files[rel])}`).join('\n'));
}

// The host controls this machine has, from your environment (`hostEnv`): its secret store first
// (the keychain on macOS, the secret service on Linux: P-16; the Mac's list and order unchanged).
export function hostControls(hostEnv) {
  const h = hostFacts(hostEnv);
  return [secretStoreName(), ...(h.credentialHelper ? ['git'] : []), ...(h.dockerSocket ? ['docker'] : []), ...(h.sshAuthSock ? ['ssh'] : [])];
}

// The engine's version and Compose's: Compose is what resolves and runs the frozen file.
async function dockerVersionOf(env, docker) {
  try {
    const setup = dockerSetup(env, docker);
    const engine = await checkDockerRunning(setup);
    const compose = (await dockerCall(setup, ['compose', 'version', '--short'], { timeout: 30_000 })).stdout.trim();
    return compose ? `${engine}, Compose ${compose}` : engine;
  } catch (err) {
    // Unit P01+P04 (F230): on Linux without XDG_RUNTIME_DIR the rootless socket can't be found:
    // Docker is unavailable to MIRAI, as when Docker Desktop is down (a test run says why).
    if (err.code === 'no-docker' || err.code === 'docker-down' || err.code === 'no-docker-host') return 'unavailable';
    throw err;
  }
}

// The trust root's test setup, hashed (unit 18c): `none` with no [compose] section.
export function composeHash(trust) {
  const config = trustedConfig(trust);
  if (!config.compose) return 'none';
  const files = [...(config.compose.files ?? []), ...(config.compose.env_file ? [config.compose.env_file] : [])];
  const bytes = {};
  for (const f of files) {
    try {
      bytes[f] = sha256(trustedFile(trust, f));
    } catch {
      bytes[f] = 'missing';
    }
  }
  // Test adapters decide how a level runs and how its report is read (18c review).
  return sha256(canonical({ files: bytes, compose: config.compose, testing: config.testing ?? null, checks: config.checks ?? null, adapters: trustedAdapters(trust) }));
}

// The key's parts for this machine and trust root. `env`: where MIRAI's store is (the probe's own
// home); `hostEnv`: yours. `docker`: { socket } for tests and probes.
export async function keyParts({ env, hostEnv = env, trust, store, claude = null, docker = {}, dockerVersion = null }) {
  const c = claude ?? resolveClaude(env);
  const bundles = {};
  for (const name of templateNames(trust)) bundles[name] = canonicalSha256(trustedStrict(trust, name));
  const gitOut = spawnSync('/usr/bin/git', ['--version'], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin' } }).stdout?.trim() ?? '';
  const dv = dockerVersion ?? await dockerVersionOf(env, docker);
  return {
    claude_code: { version: c.version, sha256: await binaryHash(join(store.dir, 'redteam'), c.real) },
    bundles,
    framework: frameworkHash(trust),
    docker: dv,
    git: gitOut || 'unknown',
    os: osPart(),
    node: process.version,
    project_rules: projectRulesHash(store.checkout),
    host_controls: hostControls(hostEnv),
    compose: composeHash(trust),
  };
}
