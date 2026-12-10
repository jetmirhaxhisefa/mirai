import { join } from 'node:path';
import { readFileSync, unlinkSync } from 'node:fs';

import { branchKeys } from '../sign/keys.js';
import { readRegistry } from '../store/branches.js';
import { atomicWrite, isAlive, miraiCommand, processInfo, withLock } from '../store/files.js';
import { runLockHolder } from '../store/global.js';
import { openStore } from '../store/home.js';
import { readJournal } from '../store/journal.js';
import { readRunState, runStateMatchesLog } from '../store/run.js';
import { lockFiles, registryFromRecords, runStateFromLog } from './checks.js';

// `mirai doctor --fix` (unit 29c, Jet's decision 1): the three safe repairs, each from what MIRAI
// trusts, in order: a dead process's leftovers (a lock or a lock breaker), the run state (from the
// run log), the branch registry (from the journal and the signed branch records). Each runs only
// when its check is red. Damaged history (journal or run-log lines, the counter, signatures) is
// never written. Returns [{ fix, done, detail }].

// Unit 52 (52-38, F89): the locks stopped processes hold, for --fix to end after you type the pid.
export function stoppedLocks({ cwd, env }) {
  const store = openStore({ cwd, env });
  return lockFiles(store, env).filter((l) => l.holder.alive && l.holder.stopped);
}

// Ends a stopped holder you named by its pid (typed), then removes its lock: only a MIRAI process
// (its command line), SIGTERM, then SIGCONT so it can run its exit; the lock goes only once the
// process is gone and the lock is still its. `signal`, `alive`, `wait`: for tests.
export async function endStopped(lock, typed, { signal = (pid, sig) => process.kill(pid, sig), info = processInfo, alive = isAlive, wait = (ms) => new Promise((r) => setTimeout(r, ms)), waitMs = 15000, also = [] } = {}) {
  const pid = lock.holder.pid;
  if (String(typed ?? '').trim() !== String(pid)) return { fix: 'stopped', done: false, detail: `you typed "${String(typed ?? '').slice(0, 20)}", not ${pid}: nothing was ended` };
  const now = info(pid);
  if (!now?.stopped) return { fix: 'stopped', done: false, detail: `pid ${pid} isn't stopped any more: nothing was ended` };
  const words = miraiCommand(now.command);
  if (!words) return { fix: 'stopped', done: false, detail: `pid ${pid} isn't a MIRAI process (${String(now.command).slice(0, 80)}): end it yourself if you mean to` };
  signal(pid, 'SIGTERM');
  signal(pid, 'SIGCONT');
  for (let waited = 0; alive(pid) && waited < waitMs; waited += 100) await wait(100);
  if (alive(pid)) return { fix: 'stopped', done: false, detail: `pid ${pid} (${words}) didn't end after SIGTERM: kill -9 ${pid}, then mirai doctor --fix` };
  // Its locks go only while they are still its (a process that exited cleanly removed its own).
  const gone = [];
  for (const l of [lock, ...also]) {
    let text = null;
    try {
      text = JSON.parse(readFileSync(l.path, 'utf8'));
    } catch {
      text = null;
    }
    if (pidOf(text) === pid) unlinkSync(l.path);
    gone.push(l.path);
  }
  return { fix: 'stopped', done: true, detail: `ended pid ${pid} (${words}); ${gone.length === 1 ? `its lock ${gone[0]} is gone` : `its locks are gone: ${gone.join(', ')}`}` };
}

// A lock file's pid: a JSON record's, or the trust root's bare pid.
const pidOf = (x) => (Number.isSafeInteger(x) ? x : x?.pid);

const BRANCHES = 'branches.json';
const STATE = 'state.json';

export function fixAll({ cwd, env, wanted }) {
  const store = openStore({ cwd, env });
  const out = [];
  const step = (fix, fn) => {
    if (!wanted.has(fix)) return;
    try {
      out.push({ fix, done: true, detail: fn() });
    } catch (err) {
      out.push({ fix, done: false, detail: String(err.message ?? err).slice(0, 300) });
    }
  };
  step('locks', () => {
    const removed = [];
    for (const l of lockFiles(store, env)) {
      if (l.holder.unreadable || l.holder.alive) continue;
      // Gone only while it's still the same dead holder's (read again just before).
      let text;
      try {
        text = JSON.parse(readFileSync(l.path, 'utf8'));
      } catch {
        continue;
      }
      if (pidOf(text) !== l.holder.pid || isAlive(pidOf(text))) continue;
      unlinkSync(l.path);
      removed.push(`${l.path} (pid ${l.holder.pid})`);
    }
    return removed.length ? `removed ${removed.length}: ${removed.join(', ')}` : 'none left';
  });
  step('run-state', () => {
    const holder = runLockHolder(env);
    if (holder && holder.alive) throw new Error(`a run holds the run lock (pid ${holder.pid}); the run state is left as it is`);
    let current = null;
    try {
      current = readRunState(store);
    } catch {
      current = null;
    }
    if (current && runStateMatchesLog(store)) return 'already matches its log';
    const rebuilt = runStateFromLog(store, current?.run_id ?? null);
    if (!rebuilt) throw new Error('there is no run log to rebuild it from');
    atomicWrite(join(store.dir, STATE), `${JSON.stringify(rebuilt, null, 2)}\n`);
    return `rebuilt from run ${rebuilt.run_id}'s log: ${rebuilt.state}`;
  });
  step('registry', () => {
    // Under the journal's lock, so no branch is registered while it's rebuilt.
    return withLock(join(store.dir, 'locks', 'journal.lock'), 'rebuilding the branch registry', () => {
      const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
      const events = readJournal(store, { keys }).events;
      let current = null;
      try {
        current = readRegistry(store);
      } catch {
        current = null;
      }
      const r = registryFromRecords(store, { events, keys, current });
      atomicWrite(join(store.dir, BRANCHES), `${JSON.stringify({ schema_version: 1, entries: r.entries }, null, 2)}\n`);
      return `rebuilt: ${r.entries.length} entr${r.entries.length === 1 ? 'y' : 'ies'}${r.skipped.length ? `; left out ${r.skipped.length} that don't verify (${r.skipped.map((x) => `${x.branch}: ${x.why}`).join('; ').slice(0, 200)})` : ''}`;
    }, { waitMs: 5000 });
  });
  return out;
}
