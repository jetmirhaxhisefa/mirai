// The three state machines (unit 04; D-07, design/02 view (h)). Hard-coded in Milestone A;
// unit 37 can move them into registry definitions (D-37).
//
// A move: { from, to, by: ['human'] | ['script'] | both, needs: [...], why }
// - `by`: who may make it. Agents never move a status themselves; the orchestrator (a
//   script) does, and human moves need you (signed in unit 06, D-17).
// - `needs`: what the move must carry: `park_reason`, `note`, `choice`, `reason`.
// `derived` states are computed from facts and can never be written.

const human = ['human'];
const script = ['script'];
const either = ['human', 'script'];

function machine(name, { states, initial, derived = [], final = [], moves }) {
  return Object.freeze({
    name,
    states: Object.freeze(states),
    initial,
    derived: Object.freeze(derived),
    final: Object.freeze(final),
    moves: Object.freeze(moves.map((m) => Object.freeze({ needs: [], ...m }))),
  });
}

export const DOCUMENT = machine('document', {
  states: ['draft', 'in-review', 'changes-requested', 'approved', 'superseded', 'obsolete', 'dropped'],
  initial: 'draft',
  final: ['superseded', 'obsolete', 'dropped'],
  moves: [
    { from: 'draft', to: 'in-review', by: script, why: 'author done and lint passes' },
    { from: 'in-review', to: 'changes-requested', by: either, why: 'verifier blocking findings, or you request changes' },
    { from: 'changes-requested', to: 'draft', by: script, why: 'the author picks it up' },
    { from: 'in-review', to: 'approved', by: human, why: 'verifier pass and your approval' },
    { from: 'approved', to: 'superseded', by: human, why: 'a newer version is approved' },
    { from: 'approved', to: 'obsolete', by: human, why: 'no longer relevant, not replaced' },
    { from: 'draft', to: 'dropped', by: human, why: 'you drop it' },
    { from: 'in-review', to: 'dropped', by: human, why: 'you drop it' },
    { from: 'changes-requested', to: 'dropped', by: human, why: 'you drop it' },
  ],
});

// Why a ticket is parked (D-07: `blocked` always carries one).
// Unit 24a adds the review's: a finding Kai disputes (L3; yours to settle), a high-risk ticket after
// the normal pass (until 24b), and a verdict that didn't come back valid at night. Unit 25a adds
// `deps-review` (unit 30b): an approved package's install would change an existing version, take
// a package from outside the registry, or add more than max_added.
// `sign-proofs`: proofs are signed from your terminal only until row 29b's machine key.
// Unit 50: `qa-blocked`, a QA run with a criterion it couldn't check (a QA command missing, a
// criterion too vague, test data the app can't reach): yours to settle; no round is used.
export const PARK_REASONS = Object.freeze(['cap', 'repeat', 'no-progress', 'environment', 'rebase-conflict', 'bad-plan', 'scope', 'disputed', 'high-risk-review', 'bad-verdict', 'sign-proofs', 'deps-review', 'adr-conflict', 'qa-blocked',
  // Unit 58i (58i-4, 58i-5, 58i-7): a ticket-scoped refusal (its code kept in the note and the park
  // line), an unknown stop, a product question for you. `hard-to-undo` is in
  // old stores only (58j-T2, F299: such a plan just waits at its gate, and one approval clears it).
  'refused', 'unknown', 'product-question', 'hard-to-undo',
  // Unit 58i (58i-19, F282): a step of an epic ticket that stopped for you (it no longer holds the
  // epic), and a ticket that needs another ticket of its epic that hasn't landed (it wakes when it does).
  'needs-you', 'after-missing']);

// Unit 58j (S2): where a parked ticket goes on: its plan, its build (or fix round), or the checks after
// the hand-over (review, E2E, QA, proofs, ship, land). Stored at the park, so a retry or a wake
// goes back to that state and nothing has to be guessed from the park's note.
export const RESUME = Object.freeze({ plan: 'ready-for-dev', build: 'in-progress', check: 'in-review' });

// Unit 58j (S3): why a ticket's new attempt started: your rejection of its plan, a retry or restart from
// the start, the ticket it needed landed, the same problem again or a wrong locked red test (a new
// plan). A closed list: metrics count by it.
// MIRAI_PLANS (T4): the ones where MIRAI writes the plan again by itself, at most two per ticket;
// `session-replan` is asked from your session with no key, and takes one of the same two.
export const MIRAI_PLANS = Object.freeze(['same-problem', 'red-test-wrong', 'missing-in-plan', 'qa-unreachable', 'old-test-changes', 'blocked-by-plan', 'rounds-used', 'no-rebase', 'epic-moved', 'session-replan']);
export const ATTEMPT_CAUSES = Object.freeze(['rejected', 'retry', 'restart', 'wake', ...MIRAI_PLANS]);

// Why a ticket goes back to planning: you rejected the plan, or the same failure repeated
// (a bad plan).
// Unit 42b: `investigation-failed`, an investigation whose run failed (its finding still failed the
// lint after its fix round, or a launch failed): back to ready-for-dev with the reason, to run again.
// Unit 56c (56c-2, F171): `red-test-wrong`, MIRAI's own re-plan when the developer's locked red test is
// itself wrong (only those test rows change).
export const REPLAN_REASONS = Object.freeze(['plan-rejected', 'bad-plan', 'investigation-failed', 'red-test-wrong']);

// `mirai unpark` choices and where each one leads (three, decided 2026-10-23).
// Unit 24a: `accept`, for a disputed park only (mirai unpark checks it): the disputed findings you
// accepted are dropped and none stand, so the ticket goes back to in-review for Rex's next round.
export const UNPARK_CHOICES = Object.freeze({ 're-plan': 'ready-for-dev', retry: 'in-progress', drop: 'dropped', accept: 'in-review' });

// Unit 46: where `mirai handover` may start (in-progress only when no build runs; the command checks).
export const TAKE_OVER_FROM = Object.freeze(['in-progress', 'in-review', 'blocked', 'built']);

export const TICKET = machine('ticket', {
  states: ['draft', 'ready-for-dev', 'in-progress', 'in-review', 'built', 'integrated', 'done', 'blocked', 'dropped', 'taken-over'],
  initial: 'draft',
  derived: ['built', 'integrated', 'done'],
  final: ['done', 'dropped'],
  moves: [
    { from: 'draft', to: 'ready-for-dev', by: human, why: 'ticket set approved' },
    { from: 'ready-for-dev', to: 'in-progress', by: script, why: 'plan written' },
    { from: 'in-progress', to: 'ready-for-dev', by: either, needs: ['reason'], why: 're-plan: plan rejected, or a plan that turned out wrong' },
    { from: 'in-progress', to: 'in-review', by: script, why: 'handover, checks green' },
    { from: 'in-review', to: 'in-progress', by: script, why: 'blocking finding or QA fail (uses a round)' },
    // Unit 58j (S3): shipped, and the epic moved before it landed: MIRAI's one conflict attempt.
    { from: 'built', to: 'in-progress', by: script, needs: ['choice'], choice: 'base-moved', why: 'its change conflicts with what landed since: one attempt to resolve it' },
    { from: 'built', to: 'in-progress', by: human, needs: ['note'], why: 'comments on the host or red CI: you grant a new budget' },
    // Unit 53 (53-27): your send-back of a ticket MIRAI landed in its epic branch: a fix round on top.
    { from: 'integrated', to: 'in-progress', by: human, needs: ['note'], why: 'you send a landed ticket back: a fix round on the latest epic tip' },
    { from: 'built', to: 'ready-for-dev', by: human, needs: ['note'], why: 'closed on the host, you send it back' },
    { from: 'built', to: 'dropped', by: human, why: 'closed on the host, you drop it' },
    { from: 'in-progress', to: 'blocked', by: script, needs: ['park_reason'], why: 'parked' },
    { from: 'in-review', to: 'blocked', by: script, needs: ['park_reason'], why: 'parked' },
    // Unit 58i (58i-4): a queue run parks a ticket refused before its plan was written (its unpark
    // --retry goes back to ready-for-dev: there is no plan to build).
    { from: 'ready-for-dev', to: 'blocked', by: script, needs: ['park_reason'], why: 'parked by a queue run before its plan' },
    ...Object.entries(UNPARK_CHOICES).map(([choice, to]) => (
      { from: 'blocked', to, by: human, needs: ['note', 'choice'], choice, why: `unpark: ${choice}` })),
    // Unit 58i (58i-14, Jet's A): the session's retry, no key, once per cause (src/run/session-retry.js
    // checks the once; a second retry of the same park needs your signed unpark).
    ...['in-progress', 'in-review', 'ready-for-dev'].map((to) => (
      { from: 'blocked', to, by: script, needs: ['note', 'choice'], choice: 'session-retry', why: 'session retry: no key, once per cause' })),
    // Unit 58i (58i-19, F282): an `after-missing` park wakes when the ticket it needs lands (src/run/needs.js
    // checks the once per ticket and dependency).
    ...['in-progress', 'in-review', 'ready-for-dev'].map((to) => (
      { from: 'blocked', to, by: script, needs: ['note', 'choice'], choice: 'needs-landed', why: 'the ticket it needs landed' })),
    // Unit 58j (T4): a park that a new plan answers (src/run/new-plan.js).
    { from: 'blocked', to: 'ready-for-dev', by: script, needs: ['note', 'choice'], choice: 'new-plan', why: 'MIRAI plans it again' },
    { from: 'draft', to: 'dropped', by: human, why: 'you drop it' },
    { from: 'ready-for-dev', to: 'dropped', by: human, why: 'you drop it' },
    // Unit 51i (pilot F100): a ticket half built can be dropped too (its branch stays). A parked one
    // already can: mirai unpark's drop choice.
    { from: 'in-progress', to: 'dropped', by: human, why: 'you drop it' },
    // Unit 42b: an investigation's finding, closed without a follow-up (your choice 3, signed). Its
    // `done` (choices 1 and 2) is derived from your signed approval, as no MR exists (derive.js).
    { from: 'in-review', to: 'dropped', by: human, why: 'an investigation closed without a follow-up' },
    // Unit 46 (J-1, Scope 5 and 6): `mirai handover` gives you the branch (a signed handover.json),
    // and the ticket leaves MIRAI's queue; `mirai handback` takes it back, for the developer and the
    // reviewer (`--kai`) or the reviewer only (`--rex-only`). Merged on the host, it derives `done`.
    // ("handed-over" stays the build's outcome: the developer's handover of a green step.)
    ...TAKE_OVER_FROM.map((from) => ({ from, to: 'taken-over', by: human, why: 'mirai handover: the branch is yours to finish' })),
    { from: 'taken-over', to: 'in-progress', by: human, needs: ['choice'], choice: 'kai', why: 'mirai handback --kai: the developer does the rest' },
    { from: 'taken-over', to: 'in-review', by: human, needs: ['choice'], choice: 'rex-only', why: 'mirai handback --rex-only: the reviewer reviews your commits' },
    { from: 'taken-over', to: 'dropped', by: human, why: 'you drop it' },
  ],
});

export const RUN = machine('run', {
  // Unit 58i (58i-9): `waiting`, a queue run with nothing ready and only waits left: it stays alive
  // and picks up your approval or unpark.
  states: ['running', 'paused', 'stopped', 'finished', 'waiting'],
  initial: 'running',
  final: ['finished'],
  moves: [
    { from: 'running', to: 'waiting', by: script, why: 'nothing ready, only waits left (58i-9)' },
    { from: 'waiting', to: 'running', by: script, why: 'your approval or unpark made a ticket ready' },
    { from: 'waiting', to: 'stopped', by: script, why: 'run.idle_hours, run.max_hours, you, or a run you started set it aside' },
    { from: 'running', to: 'paused', by: script, why: 'usage limit hit' },
    { from: 'paused', to: 'running', by: script, why: 'limit reset, resume from checkpoint' },
    { from: 'paused', to: 'stopped', by: script, why: 'a wait past run.max_hours, or the weekly limit' },
    { from: 'running', to: 'stopped', by: either, why: 'circuit breaker, cut-off, or you' },
    { from: 'stopped', to: 'running', by: human, why: 'mirai resume' },
    { from: 'running', to: 'finished', by: script, why: 'queue empty' },
  ],
});

export const MACHINES = Object.freeze({ document: DOCUMENT, ticket: TICKET, run: RUN });
