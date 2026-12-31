import { runLockHolder } from '../store/global.js';
import { withSeq } from '../store/journal.js';
import { readRunState, requestStepAside, takeStepAside, takeStop } from '../store/run.js';

// What another MIRAI command may ask of a run that is going, and when the run listens.
//
// Unit 58i (58i-9, A.1): the idle run yields. A run that waits (nothing ready, only waits left) holds
// the run lock; a run you start in the same repo asks it to step aside and waits for the lock. It ends
// `waiting` with its queue kept and is set aside as in 56c (F176). Unit 58j (T5, F280): so does a paused
// one (a usage limit, Docker, the host). A run in another repo isn't asked: the lock's refusal says
// which run holds it.
//
// Unit 58j (T5): `mirai stop` ends the run at its next safe point: between two steps, or in a wait.

export const STEP_ASIDE_WAIT_MS = 45_000;
const POLL_MS = 5_000;
const IDLE = Object.freeze(['waiting', 'paused']);

const logLine = (store, runId, line) => {
  try {
    withSeq(store, ({ take, runLine }) => runLine(runId, take(), line));
  } catch {
    // a record only
  }
};
const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Returns the run id of an idle run that was asked and let go of the lock in time, else false.
export async function askWaitingRun(store, runId, env, { sleep = defaultSleep, holder = runLockHolder } = {}) {
  let h = null;
  try {
    h = holder(env);
  } catch {
    return false;
  }
  const s = readRunState(store);
  // A run that died while it waited can't answer (58j-S1, seed 20241): it is taken over as any dead run is.
  if (!h || h.alive === false || h.repo_id !== store.repoId || !IDLE.includes(s?.state) || s.run_id !== h.run_id || h.run_id === runId) return false;
  requestStepAside(store, runId);
  for (let waited = 0; waited < STEP_ASIDE_WAIT_MS; waited += POLL_MS) {
    await sleep(POLL_MS);
    try {
      const now = holder(env);
      if (!now) return h.run_id;
      if (now.alive === false) return false;
    } catch {
      return false;
    }
  }
  return false;
}

// The run's side: { signal, sleep, stopAsked, settled }. `signal` is the run's own signal for its waits
// and safe points, aborted by Ctrl-C and by either request; a launch keeps the caller's signal, so a
// request never cuts one. `sleep` looks for a request after each short sleep of a wait.
export function listenForAsks({ store, runId, signal = null, sleep }) {
  const idle = new AbortController();
  if (signal?.aborted) idle.abort();
  else signal?.addEventListener('abort', () => idle.abort(), { once: true });
  let by = null;
  const stopAsked = () => {
    if (idle.signal.aborted) return true;
    try {
      if (takeStop(store, runId)) idle.abort();
      else if (IDLE.includes(readRunState(store)?.state)) {
        by = takeStepAside(store);
        if (by) idle.abort();
      }
    } catch {
      // a request that can't be read is asked again
    }
    return idle.signal.aborted;
  };
  return {
    signal: idle.signal, stopAsked,
    // A stop these requests made, as the run ends on it: set aside by a new run, or as it is.
    settled(stop, { queue = null, ticket = null } = {}) {
      if (!by || stop?.kind !== 'interrupted') return stop;
      logLine(store, runId, { item: ticket ?? 'run', event: 'run_set_aside', set_aside_by: by });
      return { ...stop, kind: 'waiting', code: 'waiting', why: `set aside by run ${by}; ${queue ? 'the queue' : `${ticket}'s step`} is kept`, next: queue ? (queue.all ? 'mirai run --all --autonomous' : `mirai run ${(queue.names ?? []).join(' ')}`.trim()) : `mirai run ${ticket}` };
    },
    async sleep(ms) {
      await sleep(ms, idle.signal);
      stopAsked();
    },
  };
}
