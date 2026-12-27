import { plain } from '../status/text.js';
import { move } from '../status/move.js';
import { RESUME, TICKET } from '../status/machines.js';
import { readTicketStatus, writeTicketStatus } from '../store/tickets.js';
import { fullName } from '../agent/names.js';

// Parking notes (unit 20; D-18): a fixed note per reason, naming the evidence by path, written by
// the script. Rewording one on the light tier is unit 28's. A ticket parks through unit 04's state
// machine: `blocked`, with its park reason.

const SAYS = Object.freeze({
  cap: 'Its rounds are used up.',
  repeat: 'The same problem came back after MIRAI\'s new plans.',
  'no-progress': 'It isn\'t getting closer: the open problems didn\'t drop, or a file went back to an earlier version.',
  environment: 'Environment faults kept stopping it.',
  scope: 'A run changed files its role may not; they were left as they are.',
  'bad-plan': 'The same problem came back: the plan needs another look.',
  'rebase-conflict': 'Its branch no longer rebases cleanly.',
  disputed: `${fullName('mirai-developer')} disputes a review finding: yours to settle (mirai unpark <ticket> --retry: the finding stands; --accept <finding-id>: it's dropped).`,
  'high-risk-review': 'The review passed, but the change touches a protected path (instruction files, hooks, auto-run config), which always waits for you.',
  'bad-verdict': `${fullName('mirai-reviewer')}'s or ${fullName('mirai-qa')}'s verdict didn't come back as valid structured output.`,
  // Unit 50: QA couldn't check a criterion; no round was used.
  'qa-blocked': `${fullName('mirai-qa')} couldn't check a criterion: a QA command or a named test is missing, a criterion is too vague, or test data can't be reached (each one's proposal: mirai show <ticket>). Settle it, then /mirai retry <ticket>, or mirai unpark <ticket> --retry, runs QA again.`,
  'deps-review': 'Installing its approved packages needs you: an existing version would change, a package comes from outside the registry, or too many are added. Nothing was committed.',
  // Unit 61 (decision 5): the plan can't be made without going against an accepted ADR.
  'adr-conflict': 'Its plan would go against an accepted ADR, and that is yours to decide: change the ticket, or supersede the ADR with a new one; then mirai unpark <ticket> --retry for a new plan.',
  'sign-proofs': 'It passed its review and is ready for its proofs, which are signed from your terminal only: mirai gate record <ticket>.',
  // Unit 58i: a queue run parks the ticket and goes on with the others.
  refused: 'A step of it was refused for this ticket alone; the run went on with the others.',
  unknown: 'It stopped in a way MIRAI doesn\'t know; the run parked it and went on with the others.',
  'product-question': 'Its developer has a product question for you; the run went on with the others.',
  'hard-to-undo': 'Its plan is hard to undo or touches what is protected (protected paths, new dependencies, install scripts): it waits for you in a run.',
  // Unit 58i (58i-19, F282).
  'needs-you': 'A step of it stopped for you; parked so the rest of its epic goes on.',
  'after-missing': 'It needs another ticket of its epic that hasn\'t landed yet (its after: didn\'t name it); it builds again by itself once that ticket lands.',
});

// Unit 51: a park reason's causes with a note of their own (`cause`). `qa-blocked` gains two from
// Ivy's E2E step: the project has no E2E level, and a journey changed on a ticket that isn't e2e: true.
const CAUSE_SAYS = Object.freeze({
  'qa-blocked': Object.freeze({
    'no-e2e-level': `Cause no-e2e-level: the ticket is e2e: true, but the project has no E2E level with [testing] e2e_paths, so ${fullName('mirai-qa')} has nowhere to write its journey's test. Add the Playwright level (mirai setup verify-app --e2e-paths fills e2e_paths), or make the ticket e2e: false; then /mirai retry <ticket>, or mirai unpark <ticket> --retry.`,
    'e2e-flag': `Cause e2e-flag: the end-to-end test fails because the journey changed on purpose, on a ticket that isn't e2e: true. Set e2e: true on the ticket (journeys.md's critical journey changes), approve it, then /mirai retry <ticket>, or mirai unpark <ticket> --retry: ${fullName('mirai-qa')} updates the test.`,
  }),
});

// `own`: the record of a fixed check that refused the same way again (src/run/own-check.js).
const ownSays = (o) => `Likely MIRAI's own check, not the work: the same refusal came back after a retry. The rule: ${plain(o.rule).slice(0, 60)}. It refused: ${plain(o.input).slice(0, 150)}. What ran: ${plain(o.ran).slice(0, 80)}. No more retries until MIRAI changes; the other tickets go on.`;

export function parkingNote({ reason, why = null, evidence = [], cause = null, own = null }) {
  const lines = own ? [ownSays(own)] : [(cause && CAUSE_SAYS[reason]?.[cause]) || SAYS[reason] || 'Parked.', ...(why ? [plain(String(why)).slice(0, 300)] : [])];
  if (evidence.length) lines.push(`Evidence: ${evidence.slice(0, 5).map((p) => plain(String(p))).join(', ')}`);
  // One line, as the status file's note takes it (at most 500 characters).
  return [...lines.join(' ')].slice(0, 500).join('');
}

// Unit 58j (S2): the parks whose way on is a new plan, whatever state they were parked from.
export const PLAN_PARKS = Object.freeze(['bad-plan', 'adr-conflict']);
// The step a ticket in `state` goes on with.
const stepIn = (state) => Object.keys(RESUME).find((k) => RESUME[k] === state) ?? 'build';

// Parks the ticket: `blocked`, with the reason, the note and the step it goes on with (`park.resume`
// when that isn't the step it was in: findings that need a fix round). Its `cause` is the step, the reason
// and the detailed code: the session's retry counts by it (src/run/session-retry.js). Refused by 04's machine where
// that move isn't allowed.
export function parkTicket(store, ticket, park) {
  const current = readTicketStatus(store, ticket)?.status ?? null;
  if (!current) throw new TypeError(`no status for ${ticket}`);
  // Already parked (a retry after a crash between the two writes): nothing to do.
  if (current.state === 'blocked') return current.seq;
  const note = parkingNote(park);
  move(TICKET, current.state, 'blocked', { by: 'script', item: ticket, park_reason: park.reason, note });
  const cause = [park.step, park.reason, park.cause].filter(Boolean).join(':').replace(/[^A-Za-z0-9_:,.-]/g, '-').slice(0, 200);
  // The re-plan count goes with it (04: one per ticket, whatever happens).
  return writeTicketStatus(store, { ticket, state: 'blocked', park_reason: park.reason, resume: PLAN_PARKS.includes(park.reason) ? 'plan' : park.resume ?? stepIn(current.state), cause, ...(park.own ? { own_check: true } : {}), note }, { expectSeq: current.seq });
}
