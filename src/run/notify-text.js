import { TICKET_ID } from '../status/ticket-file.js';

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
});

// A land's `needs-you` (C10, K5): the condition's fixed words, never its `why`.
export const LAND_WORDS = Object.freeze({
  'mirai-verify': 'mirai-verify is red',
  'ci-failed': 'CI failed',
  'ci-pending': 'CI still running',
  'merge-method': 'the host doesn\'t allow merge commits',
});
export const LAND_OTHER = 'the land was refused';

const STEPS = new Set(['plan', 'build', 'recheck', 'fix', 'review', 'qa', 'e2e', 'proofs', 'ship', 'land', 'rebase']);
const PARK = /^[a-z][a-z-]{0,30}$/;

// The stop reasons of a queue run (run_finished.stop_reason) in words.
export const STOP_WORDS = Object.freeze({
  'nothing-ready': 'run ended: nothing ready',
  'usage-reserve': 'run stopped: the usage reserve is reached',
  'usage-week-max': 'run stopped: the weekly usage cap is reached',
  'usage-night-max': 'run stopped: the 12-hour usage cap is reached',
  breaker: 'run stopped: environment faults in a row',
  'max-hours': 'run ended: run.max_hours reached',
  'redteam-stale': 'run stopped: red team stale',
  'docker-down': 'run stopped: Docker is down',
  interrupted: 'run stopped by you',
  limit: 'run stopped: a usage limit',
  refused: 'run stopped: a step was refused',
});
// The one command a stop needs, said last.
const STOP_NEXT = Object.freeze({ 'redteam-stale': 'mirai redteam run --kept, then mirai resume', breaker: 'mirai resume', 'docker-down': 'start Docker, then mirai resume' });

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
export function waitLine(w = {}) {
  return cap(`MIRAI: ${keyWords(w.ticket)} ${waitWords(w)}`);
}

// The run ended (any reason). `{ reason, landed, opened, parked, skipped, waits: [{ ticket, kind, … }] }`.
export function runEndedLine({ reason, landed = 0, opened = 0, parked = 0, skipped = 0, waits = [] } = {}) {
  const head = STOP_WORDS[reason] ?? 'run ended';
  const parts = [];
  if (count(landed)) parts.push(`${count(landed)} landed`);
  if (count(opened)) parts.push(`${count(opened)} ${count(opened) === 1 ? 'MR' : 'MRs'} open`);
  if (count(parked)) parts.push(`${count(parked)} parked`);
  if (count(skipped)) parts.push(`${count(skipped)} skipped`);
  const list = Array.isArray(waits) ? waits.filter((w) => w && w.kind !== 'parked') : [];
  for (const w of list.slice(0, 3)) parts.push(`${keyWords(w.ticket)} ${waitWords(w)}`);
  if (list.length > 3) parts.push(`${list.length - 3} more wait for you`);
  const next = STOP_NEXT[reason];
  return cap(`MIRAI: ${head}.${parts.length ? ` ${parts.join(', ')}.` : ''}${next ? ` ${next}` : ''}`.replace(/\.$/, ''));
}

// `mirai notify test`.
export const TEST_LINE = 'MIRAI: test';
