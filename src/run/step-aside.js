import { runLockHolder } from '../store/global.js';
import { readRunState, requestStepAside } from '../store/run.js';

// Unit 58i (58i-9, A.1): the idle run yields. A run that waits (nothing ready, only waits left)
// holds the run lock; a run you start in the same repo asks it to step aside and waits for the lock
// (the waiting run checks every 30 s). It ends `waiting` with its queue kept and is set aside as in
// 56c (F176). A run in another repo isn't asked: the lock's refusal says which run holds it.

export const STEP_ASIDE_WAIT_MS = 45_000;
const POLL_MS = 5_000;

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Returns the run id of a waiting run that was asked and let go of the lock in time, else false.
export async function askWaitingRun(store, runId, env, { sleep = defaultSleep, holder = runLockHolder } = {}) {
  let h = null;
  try {
    h = holder(env);
  } catch {
    return false;
  }
  const s = readRunState(store);
  if (!h || h.repo_id !== store.repoId || s?.state !== 'waiting' || s.run_id !== h.run_id || h.run_id === runId) return false;
  requestStepAside(store, runId);
  for (let waited = 0; waited < STEP_ASIDE_WAIT_MS; waited += POLL_MS) {
    await sleep(POLL_MS);
    try {
      if (!holder(env)) return h.run_id;
    } catch {
      return false;
    }
  }
  return false;
}
