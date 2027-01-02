import { TICKET_ID } from '../status/ticket-file.js';
import { hostWords } from '../ship/words.js';
import { CAUSES, routeOf } from './scope.js';

// Unit 55 (55-24): the one line a notification carries, built from a fixed template with ticket
// and epic keys (checked against the key pattern), counts and stop-reason words only. Nothing here
// takes code, file paths, branch names, MR titles, agent output, a land's `why` (SHAs, host text)
// or secrets: every input that isn't a key or a count is a code looked up in a fixed table, and an
// unknown code is left out. A key that fails the pattern is "a ticket".

// A ticket or epic key as notifications show it: PROJECT-123, SAMPLE-E1. Stricter than TICKET_ID
// (which takes any file-name-like word), so a path or a branch name never passes.
export const NOTIFY_KEY = /^[A-Za-z][A-Za-z0-9]{0,19}-[A-Za-z]{0,3}[0-9]{1,9}$/;
export const keyWords = (k) => (typeof k === 'string' && NOTIFY_KEY.test(k) && TICKET_ID.test(k) ? k : 'a ticket');

// Why a plan waits under the autonomous preset: the always-wait list's codes (src/agent/always-wait.js,
// 55-17) and 55-45's missing machine key.
export const WAIT_REASON_WORDS = Object.freeze({
  'high-risk': 'high risk',
  'protected-path': 'protected paths',
  dependency: 'new dependencies',
  'test-change': 'changes existing tests',
  'tech-note': 'departs from the technical note',
  'no-test': 'a no-test row',
  'install-scripts': 'install scripts',
  'no-red': 'nothing seen failing first',
  replan: 'a re-plan after your rejection',
  'no-machine-key': 'no machine key here',
  // Unit 58i (58i-7, F241).
  'sensitive-path': 'auth, permission, migration or secret paths',
  checkpoint: 'the ticket asks to see its plan',
  'product-question': 'an open product question',
  'session-replan': 'the session asked for a new plan over one you approved',
  'qa-command-missing': 'a QA command it needs doesn\'t exist yet',
});

// A land's `needs-you` (C10, K5): the condition's fixed words, never its `why`.
export const LAND_WORDS = Object.freeze({
  'mirai-verify': 'mirai-verify is red',
  'ci-failed': 'CI failed',
  'ci-pending': 'CI still running',
  'merge-method': 'the host doesn\'t allow merge commits',
});
export const LAND_OTHER = 'the land was refused';

const STEPS = new Set(['plan', 'build', 'recheck', 'fix', 'review', 'judge', 'qa', 'e2e', 'proofs', 'ship', 'land', 'rebase']);
const PARK = /^[a-z][a-z-]{0,30}$/;

// The stop reasons of a run (run_finished.stop_reason) in words. Unit 56 (56-47, K10): the one
// table the notification, the text view and the page use; every value of `stop_reason`, and
// `fault` with `fault_code: docker-down` is "Docker is down" (stopWords).
export const STOP_WORDS = Object.freeze({
  'nothing-ready': 'run ended: nothing ready',
  'usage-reserve': 'run stopped: the usage reserve is reached',
  'usage-week-max': 'run stopped: the weekly usage cap is reached',
  'usage-night-max': 'run stopped: the 12-hour usage cap is reached',
  'usage-unknown': 'run stopped: the usage can\'t be read',
  'usage-stale': 'run stopped: the usage reading is out of date',
  breaker: 'run stopped: environment faults in a row',
  'max-hours': 'run ended: run.max_hours reached',
  'redteam-stale': 'run stopped: red team stale',
  'docker-down': 'run stopped: Docker is down',
  fault: 'run stopped: an environment fault',
  power: 'run stopped: the battery is low',
  interrupted: 'run stopped by you',
  limit: 'run stopped: a usage limit',
  refused: 'run stopped: a step was refused',
  // Unit 56b (B2): an unexpected throw ended the run.
  error: 'run stopped: an unexpected error',
  // Unit 58i (58i-9, 58i-3): nothing ready for run.idle_hours, the queue kept; a pause that ran out.
  waiting: 'run ended: waiting for you',
  'paused-out': 'run stopped: paused, waits for you',
});
// The one command a stop needs, said last.
export const STOP_NEXT = Object.freeze({ waiting: 'mirai inbox, then mirai resume', 'paused-out': 'mirai resume', 'redteam-stale': 'mirai redteam run --kept, then mirai resume', breaker: 'mirai resume', 'docker-down': 'start Docker, then mirai resume', error: 'mirai show <ticket>, then mirai resume' });
// A stop's next command with its ticket: `<ticket>` filled in, or, with no ticket, the part after it.
export function stopNext(key, ticket = null) {
  const next = STOP_NEXT[key];
  if (!next || !next.includes('<ticket>')) return next ?? null;
  return typeof ticket === 'string' && NOTIFY_KEY.test(ticket) && TICKET_ID.test(ticket) ? next.replace('<ticket>', ticket) : next.replace(/^.*<ticket>[^,]*, then /, '');
}

// A stop reason (and a fault's code) → its key in STOP_WORDS: `fault` with `docker-down` is
// Docker's; an unknown reason is null.
export function stopKey(reason, faultCode = null) {
  if (reason === 'fault' && faultCode === 'docker-down') return 'docker-down';
  if (typeof reason === 'string' && Object.hasOwn(STOP_WORDS, reason)) return reason;
  return null;
}
export const stopWords = (reason, faultCode = null) => STOP_WORDS[stopKey(reason, faultCode)] ?? 'run ended';

const MAX = 300;
const cap = (s) => (s.length > MAX ? `${s.slice(0, MAX - 1)}…` : s);
const count = (n) => (Number.isInteger(n) && n > 0 ? n : 0);

// What a waiting ticket waits for, without the key: "waits for your plan approval (high risk)".
export function waitWords({ kind, reasons = [], condition = null, step = null, parkReason = null } = {}) {
  if (kind === 'gate-plan') {
    const why = (Array.isArray(reasons) ? reasons : []).map((r) => WAIT_REASON_WORDS[r]).filter(Boolean);
    return `waits for your plan approval${why.length ? ` (${[...new Set(why)].join(', ')})` : ''}`;
  }
  if (kind === 'gate-qa') return 'waits for your QA approval';
  if (kind === 'parked') return `is parked${typeof parkReason === 'string' && PARK.test(parkReason) ? ` (${parkReason})` : ''}`;
  if (step === 'land' || condition) return `waits for you: ${LAND_WORDS[condition] ?? LAND_OTHER}`;
  return `waits for you${typeof step === 'string' && STEPS.has(step) ? ` (at ${step})` : ''}`;
}

// One ticket waits for a person (`gate-plan`, `gate-qa`, `needs-you`, a park).
// `{ ticket, kind, reasons, condition, step, parkReason }`.
// Unit 58i (58i-10, A.1): the second plan's notification of a sitting says how many wait.
export function waitLine(w = {}) {
  const sitting = w.kind === 'gate-plan' && Number.isInteger(w.plans) && w.plans >= 2 ? `; ${w.plans} plans wait for your approval` : '';
  return cap(`MIRAI: ${keyWords(w.ticket)} ${waitWords(w)}${sitting}`);
}

// Unit 58i (58i-11): a run paused, in words. Fixed words per code; a code not here is "a machine
// problem".
export const PAUSE_WORDS = Object.freeze({
  'docker-down': 'Docker is down',
  sleep: 'the Mac slept and Docker didn\'t come back',
  'no-image': 'a service image is missing',
  'disk-full': 'the disk is full',
  'stack-down': 'the app\'s containers won\'t start',
  api: 'Claude\'s API kept failing',
  offline: 'no internet',
  'host-transient': 'the host can\'t be reached or kept failing',
  login: 'the Claude login was refused',
  'gh-auth': 'the GitHub login doesn\'t work',
  'glab-auth': 'the GitLab login doesn\'t work',
  power: 'the battery is low',
  usage: 'a usage limit',
  'redteam-stale': 'the red team is stale',
  'redteam-blocker-seen': 'the red team saw a blocker',
  'tested-claude-changed': 'Claude Code changed since the red team',
  'baseline-grew': 'the baseline grew',
  'needs-machine-key': 'the machine key isn\'t ready',
  unknown: 'the same unknown stop came back',
});
const pauseKey = (reason) => (typeof reason === 'string' && /^usage-[a-z_-]{1,30}$/.test(reason) ? 'usage' : typeof reason === 'string' && Object.hasOwn(PAUSE_WORDS, reason) ? reason : null);

// `{ reason, cause, manual }`: "MIRAI: run paused: <reason>, resumes when <cause> clears", or
// "…, resumes on mirai resume" (a manual pause, or a cause MIRAI doesn't check).
export function pausedLine({ reason, cause = null, manual = false } = {}) {
  const words = PAUSE_WORDS[pauseKey(reason)] ?? 'a machine problem';
  const auto = !manual && typeof cause === 'string' && Object.hasOwn(CAUSES, cause);
  return cap(`MIRAI: run paused: ${words}, ${auto ? `resumes when ${CAUSES[cause]} clears` : 'resumes on mirai resume'}`);
}

// A parked ticket's reason in words: a few short ones, else the scope table's words for a known
// code, else "an unknown stop".
const PARKED_WORDS = Object.freeze({
  'inputs-too-large': 'its inputs are too large',
  'product-question': 'a product question for you',
  'hard-to-undo': 'its plan is hard to undo',
  // Unit 58i (58i-19, F282).
  'after-missing': 'it needs a ticket of its epic that hasn\'t landed',
  'needs-cycle': 'it and another ticket need each other',
  'needs-again': 'it stopped again for the same ticket',
  'needs-foreign': 'it needs a ticket outside its epic',
  'needs-unknown': 'it needs a ticket MIRAI doesn\'t know',
  'needs-landed': 'it stopped for a ticket that already landed',
});
export function parkedWords(code) {
  if (typeof code !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(code)) return 'an unknown stop';
  if (Object.hasOwn(PARKED_WORDS, code)) return PARKED_WORDS[code];
  const r = routeOf({ kind: 'refused', code });
  return r.known && r.scope === 'ticket' ? r.words : 'an unknown stop';
}

// `{ ticket, reason, waiting }`: "MIRAI: parked: <ticket>, <reason>, <n> tickets wait on it".
export function parkedLine({ ticket, reason, waiting = 0 } = {}) {
  const n = count(waiting);
  return cap(`MIRAI: parked: ${keyWords(ticket)}, ${parkedWords(reason)}, ${n} ${n === 1 ? 'ticket waits' : 'tickets wait'} on it`);
}

// The run ended (any reason). Unit 56 (56-47, K6): the counts are the report's (landed into an
// epic, MRs open, parked, skipped) and a land that stopped is a wait, never "ready for your
// review". `{ reason, faultCode, landed, mrs, parked, skipped, waits: [{ ticket, kind, … }], short }`
// (`short`: the host's word, MR or PR).
export function runEndedLine({ reason, faultCode = null, landed = 0, mrs = 0, parked = 0, skipped = 0, waits = [], short = hostWords(null).short, ticket = null } = {}) {
  const head = stopWords(reason, faultCode);
  const word = short === hostWords('github').short ? short : hostWords(null).short;
  const parts = [];
  if (count(landed)) parts.push(`${count(landed)} landed`);
  if (count(mrs)) parts.push(`${count(mrs)} ${word}${count(mrs) === 1 ? '' : 's'} open`);
  if (count(parked)) parts.push(`${count(parked)} parked`);
  if (count(skipped)) parts.push(`${count(skipped)} skipped`);
  const list = Array.isArray(waits) ? waits.filter((w) => w && w.kind !== 'parked') : [];
  for (const w of list.slice(0, 3)) parts.push(`${keyWords(w.ticket)} ${waitWords(w)}`);
  if (list.length > 3) parts.push(`${list.length - 3} more wait for you`);
  const next = stopNext(stopKey(reason, faultCode), ticket);
  return cap(`MIRAI: ${head}.${parts.length ? ` ${parts.join(', ')}.` : ''}${next ? ` ${next}` : ''}`.replace(/\.$/, ''));
}

// `mirai notify test`.
export const TEST_LINE = 'MIRAI: test';
