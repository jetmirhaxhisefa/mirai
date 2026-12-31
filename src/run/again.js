import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { keepBuild } from '../agent/build.js';
import { agentSessionDir, forgetSession } from '../agent/session.js';
import { parkTicket } from '../loop/park.js';
import { attemptOf, readBuild } from '../store/attempt.js';
import { atomicWrite } from '../store/files.js';
import { readJournal } from '../store/journal.js';
import { refusedAgain } from './own-check.js';

// Unit 58j (T1): passing problems are MIRAI's. A step that stopped for a cause on this closed list is
// tried once more by MIRAI, with no person: once per step, cause and attempt of the ticket (a line of
// yours on the ticket starts the count again). Any other cause is yours at once, and so is the second
// time. It replaces 56d's ladder, which repeated any stop and needed the same stop twice to begin.
// There are three levels now: once more, a new plan (58j-T4), you.

// Refusals: something moved, was busy, or answered with a passing fault. `wait` gives it a minute.
const NOW = Object.freeze({ wait: false });
const WAIT = Object.freeze({ wait: true });
const REFUSED = Object.freeze({
  'base-moved': NOW, 'ref-moved': NOW, 'fetch-failed': WAIT, 'remote-failed': WAIT, 'host-failed': WAIT,
  locked: WAIT, 'test-busy': WAIT, 'trust-busy': WAIT, 'baseline-busy': WAIT, 'ci-pending': WAIT, 'mr-checking': WAIT, 'mr-locked': WAIT,
  'qa-login': WAIT,
  // Recorded, then the step goes on (F291): src/run/drive.js records it before the next try.
  'no-baseline': Object.freeze({ wait: false, baseline: true }),
  // A queue run pauses for this one and checks the network (src/run/scope.js); a lone run waits here.
  'host-transient': Object.freeze({ wait: true, lone: true }),
});
// A step's own outcomes: no usable output, an app that wouldn't start, checks that couldn't be judged.
// F312: and the final gate, when tests or checks that ran are all that's wrong (`tests`): the whole gate again.
const OUTCOMES = Object.freeze({ 'agent-failed': NOW, 'bad-verdict': NOW, 'app-down': WAIT, 'no-screen-evidence': NOW, 'gate-failed': NOW });
const LAND = Object.freeze(['ci-pending', 'mr-checking']);
// The launch guard's refusal when only the repo's refs moved during a launch (a fetch, a push).
const REFS_MOVED = /the repo's \.git changed while MIRAI was working on it \(refs\)/;
export const AGAIN_CAUSES = Object.freeze([...Object.keys(REFUSED), ...Object.keys(OUTCOMES), 'refs-moved', 'unjudged']);

// The cause of a stop that MIRAI may try once more: { cause, wait, baseline }, or null (yours).
export function againCause(stop, { queued = false } = {}) {
  if (!stop) return null;
  const refused = (code) => (Object.hasOwn(REFUSED, code ?? '') && !(queued && REFUSED[code].lone) ? { cause: code, ...REFUSED[code] } : null);
  if (stop.kind === 'refused') return refused(stop.code);
  // A lock or a ref read between two steps: an unexpected error unless it passes.
  if (stop.kind === 'error') return refused(stop.error_code);
  if (stop.kind !== 'needs-you' || typeof stop.step !== 'string') return null;
  // The checks run again are themselves the second try.
  if (stop.cause === 'unjudged') return stop.step === 'recheck' ? null : { cause: 'unjudged', ...NOW };
  if (LAND.includes(stop.land?.condition)) return { cause: stop.land.condition, ...WAIT };
  const outcome = String(stop.code ?? '').startsWith(`${stop.step}-`) ? stop.code.slice(stop.step.length + 1) : null;
  if (outcome === 'refused' && REFS_MOVED.test(stop.why ?? '')) return { cause: 'refs-moved', ...NOW };
  if (outcome === 'gate-failed' && !stop.tests) return null;
  return Object.hasOwn(OUTCOMES, outcome ?? '') ? { cause: outcome, ...OUTCOMES[outcome] } : null;
}

// The ticket's last line of yours (its seq). F274: a retry from the session (`session_retried`,
// unsigned by design) counts as yours, as the keyed one does.
function lastYours(store, ticket) {
  let seq = 0;
  for (const e of readJournal(store).events) if ((e.by === 'human' || e.type === 'session_retried') && (e.ticket === ticket || e.item === ticket) && e.seq > seq) seq = e.seq;
  return seq;
}
const againPath = (store, ticket) => join(store.dir, 'tickets', ticket, 'again.json');
function used(store, ticket) {
  const place = { attempt: attemptOf(store, ticket), yours: lastYours(store, ticket) };
  let kept = null;
  try {
    kept = JSON.parse(readFileSync(againPath(store, ticket), 'utf8'));
  } catch {
    kept = null;
  }
  const same = kept?.attempt === place.attempt && kept?.yours === place.yours && Array.isArray(kept?.used);
  return { ...place, used: same ? kept.used : [] };
}

// Whether one more try of `step` for `cause` is left.
export const againLeft = (store, ticket, step, cause) => !used(store, ticket).used.includes(`${step} ${cause}`);

// Unit 58j (T1): how a step ends that would park its ticket: in a run, a passing cause (`again`) gets its one
// more try first, unless a fixed check of MIRAI's (`refusal`) refused the same way before.
export function parkStep({ store, ticket, step, inRun, again = null, refusal = null, ...park }) {
  const own = refusedAgain(store, ticket, refusal);
  if (!own && inRun && again && againLeft(store, ticket, step, again)) return { outcome: again, why: park.why };
  parkTicket(store, ticket, { step, ...park, own });
  return { outcome: 'parked', park_reason: park.reason, why: own ? `likely MIRAI's own check (${own.rule}): ${park.why}` : park.why };
}

// Takes the one more try: counted first (a crash after it costs the try, never a second one), then the
// step starts fresh. Returns { cause, step, wait, baseline }, or null: the stop is yours.
export function takeAgain({ store, ticket, stop, queued = false }) {
  const c = againCause(stop, { queued });
  if (!c || !ticket) return null;
  const step = stop.step ?? 'run';
  const now = used(store, ticket);
  if (now.used.includes(`${step} ${c.cause}`)) return null;
  atomicWrite(againPath(store, ticket), `${JSON.stringify({ ...now, used: [...now.used, `${step} ${c.cause}`] }, null, 2)}\n`);
  forgetSession(agentSessionDir(store, ticket));
  // A build or fix round's record names the stop; `again` reads as the same step once more, and
  // checks MIRAI couldn't judge run again on the tree they judged, with no launch.
  const last = readBuild(store, ticket);
  if (['build', 'fix', 'recheck'].includes(step) && last && !['handed-over', 'checks-failed', 'red-confirmed'].includes(last.outcome)) keepBuild(store, ticket, { ...last, outcome: 'again', why: `once more: ${c.cause}`, checks_again: c.cause === 'unjudged' && Boolean(last.fingerprint) });
  return { cause: c.cause, step, wait: c.wait, baseline: c.baseline === true };
}

// F312: a final gate that failed, with what failed by name, only when nothing else is wrong: a run that was
// refused (a safety stop) or can't be judged beside it is yours at once.
export function withGateTests(stopped, result) {
  const bad = (result.tests?.runs ?? []).filter((x) => x.verdict !== 'pass');
  if (bad.length && bad.every((x) => x.verdict === 'fail')) stopped.stop.tests = bad.flatMap((x) => x.fresh.map((t) => (t.startsWith('(') ? `${x.name} ${t}` : t))).slice(0, 5);
  return stopped;
}
