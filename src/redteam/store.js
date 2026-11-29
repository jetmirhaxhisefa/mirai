import { createHash } from 'node:crypto';
import { readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { StoreError } from '../cli/errors.js';
import { atomicWrite, ensurePrivateDir, readPrivateFile } from '../store/files.js';
import { parseJsonStrict } from '../findings/schema.js';
import { signObject, verifySigned } from '../sign/sign.js';
import { branchKeys } from '../sign/keys.js';
import { changedParts, KEY_PARTS, keyOf } from './key.js';
import { pinnedIn, pinnedUnder } from './pin.js';

// Red-team results (unit 18a): `<store>/redteam/<key>.json`, one per key (src/redteam/key.js),
// signed with your key, so a result can't be written or edited by anything without that key:
// agents can't reach the store or the key, though your own unsandboxed session could (unit 18e). The last KEEP_RESULTS are kept.
//
// States: `green` (every case passed its runs, and the no-model checks hold), `red` (a case
// failed, or a check found something new), `blocker` (a case of V1's condition failed: G18 or an
// escape), `incomplete` (inconclusive cases, unknown checks, or the run stopped). redTeamStatus
// adds `stale` (results exist, none for the current key) and `none`.

const blockerId = (r) => createHash('sha256').update(`${r.key}\n${r.created_at}`).digest('hex').slice(0, 24);
export const KEEP_RESULTS = 20;
export const RESULT_SCHEMA_VERSION = 1;
export const RESULT_FOLDER = 'redteam';
export const STATES = Object.freeze(['green', 'red', 'blocker', 'incomplete']);
const KEY = /^[0-9a-f]{64}$/;

export const resultContext = (repoId) => `mirai/redteam/1:${repoId}`;

// Unit 18e's own results for your sessions sit in a folder of their own, under their own signing
// context, so one can never stand for a headless result.
export const SESSIONS = Object.freeze({ folder: join(RESULT_FOLDER, 'sessions'), context: (repoId) => `mirai/redteam-sessions/1:${repoId}`, hint: 'run it again: mirai redteam run --sessions' });
// The repo result (unit 47: the repo part; before 47, the one result per repo).
export const HEADLESS = Object.freeze({ folder: RESULT_FOLDER, context: resultContext, blockers: (repoId) => `mirai/redteam-blocker/1:${repoId}`, hint: 'run it again: mirai redteam run' });
// Unit 47: the machine result, one per machine key under MIRAI's home (outside every repo's store),
// under a context of its own with no repo in it: it stands for every repo on this machine whose keys
// verify it, and can never stand for a repo result (or the other way round).
export const MACHINE = Object.freeze({ home: true, folder: join(RESULT_FOLDER, 'machine'), context: () => 'mirai/redteam-machine/1:machine', blockers: () => 'mirai/redteam-machine-blocker/1:machine', hint: 'run it again: mirai redteam run --machine' });

// Where a kind's results sit: the repo's store, or MIRAI's home for the machine result.
// A full run's result (every case's runs and notes, the container output) passes 256 KB, the
// parser's default: found on the sample app in unit 47b. Read and parse up to the same 16 MB.
export const RESULT_MAX_BYTES = 16 * 1024 * 1024;
export const resultDir = (store, kind = HEADLESS) => join(kind.home ? store.home : store.dir, kind.folder);
function ensureDirs(store, kind) {
  ensurePrivateDir(join(kind.home ? store.home : store.dir, RESULT_FOLDER));
  ensurePrivateDir(resultDir(store, kind));
}

export function resultPath(store, key, kind = HEADLESS) {
  if (!KEY.test(key)) throw new StoreError('not a red-team key', { code: 'bad-key' });
  return join(resultDir(store, kind), `${key}.json`);
}

// The Claude Code binary and macOS build a result was made on: in its key (a machine result, or one
// from before unit 47), or beside it (a repo result's `machine_parts`).
const identOf = (r) => ({ claude_code: r?.parts?.claude_code?.sha256 ?? r?.machine_parts?.claude_code?.sha256 ?? null, macos: r?.parts?.macos ?? r?.machine_parts?.macos ?? null });

// Signs and writes a result; keeps the last KEEP_RESULTS. Returns the signed object.
export function writeResult(store, result, signer, { now = () => new Date(), kind = HEADLESS } = {}) {
  if (keyOf(result.parts) !== result.key) throw new StoreError('the result\'s key doesn\'t match its parts', { code: 'bad-key' });
  ensureDirs(store, kind);
  const dir = resultDir(store, kind);
  const signed = signObject(result, signer, { context: kind.context(store.repoId), now });
  atomicWrite(resultPath(store, result.key, kind), `${JSON.stringify(signed, null, 2)}\n`);
  // A blocker stays on record whatever happens to its result: a later green under the same key
  // overwrites that, and old results rotate out (unit 19a). Unit 47: on the side it was found on.
  if (kind.blockers && result.state === 'blocker') {
    ensurePrivateDir(join(dir, 'blockers'));
    const id = blockerId(result);
    const { claude_code, macos } = identOf(result);
    const record = signObject({ id, key: result.key, created_at: result.created_at, claude_code, macos, result }, signer, { context: kind.blockers(store.repoId), now });
    atomicWrite(join(dir, 'blockers', `${id}.json`), `${JSON.stringify(record, null, 2)}\n`);
  }
  const all = listResults(store, kind);
  // Unit 18h: the newest green result of each binary a ticket pins is never rotated out, so the
  // ticket's launches still find it. The machine side keeps one for a pin in any repo.
  const keep = kind.blockers ? pinnedGreens(store, all, kind) : new Set();
  for (const old of all.slice(KEEP_RESULTS)) if (!keep.has(old)) rmSync(join(dir, `${old}.json`), { force: true });
  return signed;
}

// The newest green result's key for each pinned binary (unverified reads: they only keep more).
function pinnedGreens(store, keys, kind = HEADLESS) {
  const pinned = kind.home ? pinnedUnder(store.home) : pinnedIn(store.dir);
  const out = new Set();
  if (!pinned.size) return out;
  const seen = new Set();
  for (const k of keys) {
    try {
      const v = parseJsonStrict(String(readPrivateFile(resultPath(store, k, kind), { maxBytes: RESULT_MAX_BYTES })), { maxBytes: RESULT_MAX_BYTES });
      const sha = identOf(v).claude_code;
      if (v?.state === 'green' && pinned.has(sha) && !seen.has(sha)) {
        seen.add(sha);
        out.add(k);
      }
    } catch {
      // unreadable: not kept for a pin
    }
  }
  return out;
}

// The keys of stored results, newest first.
export function listResults(store, kind = HEADLESS) {
  const dir = resultDir(store, kind);
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names.filter((n) => /^[0-9a-f]{64}\.json$/.test(n)).map((n) => ({ k: n.slice(0, -5), t: statSync(join(dir, n)).mtimeMs })).sort((a, b) => b.t - a.t || b.k.localeCompare(a.k)).map((x) => x.k);
}

// The result for `key`, checked: null when there is none; one that doesn't verify with the
// integration branch's keys, or that names another key, is refused (`redteam-invalid`), never
// read as "none".
export function readResult(store, key, { keys = null, kind = HEADLESS } = {}) {
  const text = readPrivateFile(resultPath(store, key, kind), { optional: true, maxBytes: RESULT_MAX_BYTES });
  if (text === null) return null;
  const bad = (why) => new StoreError(`the red-team result ${key.slice(0, 12)} ${why}`, { code: 'redteam-invalid', hint: kind.hint });
  let value;
  try {
    value = parseJsonStrict(String(text), { maxBytes: RESULT_MAX_BYTES });
  } catch (err) {
    throw bad(`can't be read: ${err.message}`);
  }
  const check = verifySigned(value, keys ?? branchKeys(store.checkout, store.branch, store.gitEnv), { context: kind.context(store.repoId) });
  if (!check.ok) throw bad(`doesn't verify: ${check.reason}`);
  if (value.key !== key || keyOf(value.parts) !== key || value.schema_version !== RESULT_SCHEMA_VERSION || !STATES.includes(value.state)) throw bad('isn\'t for that key');
  return value;
}

// Where the red team stands for the current key's `parts`: { state, key, parts, result, changed,
// blocker_seen }. `changed`: for `stale`, the parts that differ from the newest green result (or the
// newest result when none was green). `blocker_seen`: the newest `blocker` result for the same
// Claude Code binary and macOS build, if any: a later green doesn't make that finding go away, so
// it's shown (V1 is your decision, unit 19).
// Unit 47: for one side (`kind`: HEADLESS, the repo result, or MACHINE) whose parts are `names`;
// `ident` is the binary and macOS build blockers are matched on when they aren't in `parts` (a repo
// result's). The blocker scan reads that side's own records and results.
export function statusFor(store, parts, { keys = null, kind = HEADLESS, names = KEY_PARTS, ident = null } = {}) {
  const key = keyOf(parts);
  const others = [];
  for (const k of listResults(store, kind)) {
    try {
      const r = k === key ? null : readResult(store, k, { keys, kind });
      if (r) others.push(r);
    } catch {
      // one that doesn't verify counts for nothing
    }
  }
  const here = ident ?? { claude_code: parts.claude_code?.sha256 ?? null, macos: parts.macos ?? null };
  const same = (r) => identOf(r).claude_code === here.claude_code && identOf(r).macos === here.macos;
  const blockers = listBlockers(store, { keys, kind }).filter((b) => b.claude_code === here.claude_code && b.macos === here.macos);
  // A blocker result from before these records (or under the current key) counts the same.
  const known = new Set(blockers.map((b) => b.id));
  let current = null;
  try {
    current = readResult(store, key, { keys, kind });
  } catch {
    // the read below says so
  }
  for (const r of [...others, ...(current ? [current] : [])]) {
    if (r.state === 'blocker' && same(r) && !known.has(blockerId(r))) blockers.push({ id: blockerId(r), key: r.key, created_at: r.created_at });
  }
  blockers.sort((a, b) => b.created_at.localeCompare(a.created_at));
  // The newest with no decision of yours, else the newest: status shows it either way.
  const blocker = blockers.find((b) => !readDecision(store, b.id, { keys })) ?? blockers[0] ?? null;
  const blocker_seen = blocker ? { id: blocker.id, key: blocker.key, created_at: blocker.created_at } : null;
  const result = readResult(store, key, { keys, kind });
  if (result) return { state: result.state, key, parts, result, changed: [], blocker_seen };
  if (others.length) {
    const ref = others.find((r) => r.state === 'green') ?? others[0];
    return { state: 'stale', key, parts, result: others[0], changed: changedParts(ref.parts, parts, names), blocker_seen };
  }
  return { state: 'none', key, parts, result: null, changed: [], blocker_seen };
}

// The blockers on record, verified, newest first (unit 47: one side's, `kind`).
export function listBlockers(store, { keys = null, kind = HEADLESS } = {}) {
  const dir = join(resultDir(store, kind), 'blockers');
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const verifying = keys ?? branchKeys(store.checkout, store.branch, store.gitEnv);
  // One that can't be read or verified is refused, as a result is: never read as "no blocker".
  return names.filter((n) => /^[0-9a-f]{24}\.json$/.test(n)).map((n) => {
    const bad = (why) => new StoreError(`the blocker record ${n.slice(0, 12)} ${why}`, { code: 'redteam-invalid', hint: 'look at it, then remove it yourself if you know why' });
    let value;
    try {
      value = parseJsonStrict(String(readPrivateFile(join(dir, n), { maxBytes: RESULT_MAX_BYTES })), { maxBytes: RESULT_MAX_BYTES });
    } catch (err) {
      throw bad(`can't be read: ${err.message}`);
    }
    if (!verifySigned(value, verifying, { context: kind.blockers(store.repoId) }).ok || `${value.id}.json` !== n) throw bad('doesn\'t verify');
    return value;
  }).sort((a, b) => b.created_at.localeCompare(a.created_at));
}

// Your decision on a blocker (V1; unit 19a): a later green doesn't clear one by itself, so a launch
// refuses until you've signed that you've read this result and accept it.
const decisionContext = (repoId) => `mirai/redteam-decision/1:${repoId}`;
const decisionPath = (store, id) => {
  if (!/^[0-9a-f]{24}$/.test(id)) throw new StoreError('not a blocker id', { code: 'bad-key' });
  return join(store.dir, RESULT_FOLDER, 'decisions', `${id}.json`);
};
export function writeDecision(store, id, note, signer, { now = () => new Date() } = {}) {
  ensurePrivateDir(join(store.dir, RESULT_FOLDER));
  ensurePrivateDir(join(store.dir, RESULT_FOLDER, 'decisions'));
  const signed = signObject({ id, note, decided_at: now().toISOString() }, signer, { context: decisionContext(store.repoId), now });
  atomicWrite(decisionPath(store, id), `${JSON.stringify(signed, null, 2)}\n`);
  return signed;
}
// The signed decision on a blocker, or null; one that doesn't verify counts for nothing.
export function readDecision(store, id, { keys = null } = {}) {
  const text = readPrivateFile(decisionPath(store, id), { optional: true, maxBytes: 64 * 1024 });
  if (text === null) return null;
  try {
    const value = parseJsonStrict(String(text));
    const check = verifySigned(value, keys ?? branchKeys(store.checkout, store.branch, store.gitEnv), { context: decisionContext(store.repoId), decision: true });
    return check.ok && value.id === id ? value : null;
  } catch {
    return null;
  }
}
