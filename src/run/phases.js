import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { atomicWrite, ensurePrivateDir } from '../store/files.js';

// Unit 56d (56d-10): the phase machine, in shadow. One table names a ticket's phases, the moves each
// step's outcome allows, and who owns each phase. MIRAI stores each ticket's phase
// (`<store>/phases/<KEY>.json`) and, after every step, compares the phase the table expects with
// the one `nextStep` gives; a difference is logged as `phase_disagree` and `nextStep`'s answer is
// kept. It decides nothing until 58b, which flips it to deciding and generates the `next` text from
// it. Borrowed from bmad-loop's one transition table with a refusing `advance`
// (~/Projects/mirai-sources/bmad-loop, src/bmad_loop/statemachine.py:27-76).

export const STEP_PHASES = Object.freeze(['plan', 'build', 'recheck', 'fix', 'e2e', 'review', 'qa', 'proofs', 'ship', 'rebase', 'land']);
export const GATE_PHASES = Object.freeze(['gate-plan', 'gate-qa']);
export const END_PHASES = Object.freeze(['opened', 'landed', 'merged']);
export const WAIT_PHASES = Object.freeze(['parked', 'needs-you']);
export const PHASES = Object.freeze([...STEP_PHASES, ...GATE_PHASES, ...END_PHASES, ...WAIT_PHASES]);

// Who owns each phase: MIRAI's steps, your gates and waits. A `needs-you` wait is owned by whoever
// the recovery map names for its stop (src/run/exits.js); the table says `map`.
export const OWNERS = Object.freeze({
  ...Object.fromEntries(STEP_PHASES.map((p) => [p, 'mirai'])),
  'gate-plan': 'you', 'gate-qa': 'you', parked: 'you', 'needs-you': 'map',
  opened: 'you', landed: 'you', merged: 'you',
});

// A step that stopped the run: the run ends in a wait, and the next `mirai run` reads the step
// again (`nextStep` re-derives it) or the same wait. Both are this table's moves.
const stopped = (step) => [step, 'needs-you', 'parked'];

// The moves: phase → outcome → the phases it may go to ('*': any other outcome). Every step's
// `usage-limit`, `env-fault` and `killed` run the same step again or stop the run; they are not
// compared (the run never asks `nextStep` after them in the same step).
export const TRANSITIONS = Object.freeze({
  plan: { 'auto-approved': ['build'], waiting: ['gate-plan'], parked: ['parked'], 'bad-plan': ['parked'], '*': stopped('plan') },
  'gate-plan': { approved: ['build'], rejected: ['plan'] },
  build: {
    // Handed over: in-review, so Ivy's E2E step (an e2e: true ticket) or Rex's review comes next.
    // Unit 57 (57-50, F180): after a re-plan, Ivy's step again (`plan-changed`) is this same move.
    'handed-over': ['review', 'e2e'],
    'checks-failed': ['fix', 'recheck'],
    // 56c-2: a wrong locked red test sent the ticket back to its plan.
    replan: ['plan', 'parked'],
    // F295: your plan rejection acted on (the work set aside, ready-for-dev): the re-plan.
    'plan-withdrawn': ['plan'],
    parked: ['parked'],
    '*': stopped('build'),
  },
  recheck: { 'handed-over': ['review', 'e2e'], 'checks-failed': ['fix'], replan: ['plan', 'parked'], 'plan-withdrawn': ['plan'], parked: ['parked'], '*': stopped('recheck') },
  fix: {
    'handed-over': ['review', 'e2e', 'proofs', 'qa'],
    'checks-failed': ['fix', 'recheck'],
    // fix.js's "rounds in one command": the same fix again.
    'needs-you': ['fix', 'needs-you', 'parked'],
    replan: ['plan', 'parked'],
    'plan-withdrawn': ['plan'],
    parked: ['parked'],
    '*': stopped('fix'),
  },
  e2e: { written: ['review'], fail: ['fix'], parked: ['parked'], '*': stopped('e2e') },
  review: {
    // A pass goes to QA, to the proofs when QA passed this code already, or to Ivy's round on a
    // trace miss (56c-9); `changes` to the developer's fix round.
    pass: ['qa', 'proofs', 'gate-qa', 'e2e', 'ship'],
    changes: ['fix'],
    replan: ['plan', 'parked'],
    'plan-withdrawn': ['plan'],
    parked: ['parked'],
    '*': stopped('review'),
  },
  // Unit 57 (57-55, F191): QA never opened a screen: QA again (the map's fresh try, at once).
  qa: { pass: ['proofs', 'gate-qa', 'ship'], fail: ['fix'], 'no-screen-evidence': ['qa', 'needs-you'], parked: ['parked'], '*': stopped('qa') },
  'gate-qa': { approved: ['proofs'], rejected: ['needs-you'] },
  // A failing trace sends the ticket back to the fix loop, to Ivy (56c-9), or to its re-plan.
  proofs: { recorded: ['ship', 'land', 'rebase'], 'trace-failed': ['fix', 'e2e', 'plan', 'parked'], parked: ['parked'], '*': stopped('proofs') },
  ship: { opened: ['opened', 'land', 'rebase'], updated: ['opened', 'land', 'rebase'], unchanged: ['opened', 'land', 'rebase'], '*': stopped('ship') },
  rebase: { rebased: ['land', 'ship', 'proofs', 'qa', 'review', 'build', 'fix', 'e2e'], attempted: ['fix', 'build', 'review', 'e2e'], parked: ['parked'], '*': stopped('rebase') },
  land: { landed: ['landed'], moved: ['rebase', 'land'], parked: ['parked'], '*': stopped('land') },
});

// Outcomes the run steps again on, or stops at without asking nextStep in the same step.
export const NOT_COMPARED = Object.freeze(['usage-limit', 'env-fault', 'killed']);

// The phases a step's outcome may lead to, or null for a move the table refuses (bmad-loop's
// `advance` raises IllegalTransition; in shadow, a refusal is a logged disagreement).
export function advance(phase, outcome) {
  const moves = TRANSITIONS[phase];
  if (!moves) return null;
  return moves[outcome] ?? moves['*'] ?? null;
}

// The phase `nextStep`'s answer means.
export function phaseOf(n) {
  if (!n) return null;
  if (n.merged) return 'merged';
  if (n.done) return n.done.landed ? 'landed' : 'opened';
  if (n.step) return STEP_PHASES.includes(n.step) ? n.step : null;
  const kind = n.stop?.kind;
  if (GATE_PHASES.includes(kind)) return kind;
  if (kind === 'parked') return 'parked';
  return 'needs-you';
}

// Known differences between the table and nextStep: each with its reason and the finding it is
// tracked under. A disagreement matching one is explained; any other is unexplained.
export const KNOWN_DIFFERENCES = Object.freeze([
  // Not MIRAI's: the run tests' plan stand-ins (queue, any-time, end-words, error-stop) return
  // `waiting` without moving the ticket; the real plan step moves it to in-progress before its gate.
  { from: 'plan', outcome: 'waiting', derived: 'plan', reason: 'a test stand-in for the plan step that leaves the ticket ready-for-dev', finding: 'stand-in' },
  // Not MIRAI's: unit 58i's BKT-60 stand-in build (test/helpers/bkt60.js) lands the ticket at once
  // (mr_merged) so its `after` tickets are free; a real build hands over to review.
  { from: 'build', outcome: 'handed-over', derived: 'merged', reason: 'a test stand-in for the build step that lands the ticket at once', finding: 'stand-in' },
]);

export const explained = (d) => KNOWN_DIFFERENCES.find((k) => k.from === d.expectedFrom && k.outcome === d.outcome && k.derived === d.derived) ?? null;

// The stored phase of a ticket.
export const phasePath = (store, ticket) => join(store.dir, 'phases', `${ticket}.json`);
export function readPhase(store, ticket) {
  try {
    const p = JSON.parse(readFileSync(phasePath(store, ticket), 'utf8'));
    return p && typeof p === 'object' ? p : null;
  } catch {
    return null;
  }
}
export function writePhase(store, ticket, fields) {
  ensurePrivateDir(join(store.dir, 'phases'));
  const before = readPhase(store, ticket) ?? {};
  const next = { schema: 1, ticket, ...before, ...fields };
  atomicWrite(phasePath(store, ticket), `${JSON.stringify(next, null, 2)}\n`);
  return next;
}

// The compare, after one step (drive.js's one call site). `derive()` is nextStep's answer now (a
// throw is no answer: nothing is compared). Returns { phase, disagree } and never throws: a shadow
// must never stop a run. `log(line)` writes the run-log line.
export function shadowStep({ store, runId, ticket, step, outcome, derive, log }) {
  try {
    if (NOT_COMPARED.includes(outcome)) return { phase: step, disagree: null };
    let n;
    try {
      n = derive();
    } catch {
      return { phase: null, disagree: null };
    }
    const derived = phaseOf(n);
    const stored = readPhase(store, ticket);
    // A ticket with no phase file is seeded from nextStep, and that step is not compared.
    if (!stored?.phase) {
      writePhase(store, ticket, { phase: derived, last_outcome: outcome, run: runId, seeded: true });
      return { phase: derived, disagree: null };
    }
    const allowed = advance(step, outcome);
    const disagree = derived && (!allowed || !allowed.includes(derived)) ? { ticket, expected: allowed ? allowed.join('|') : 'refused', expectedFrom: step, derived, step, outcome } : null;
    if (disagree) {
      const known = explained(disagree);
      log({ item: ticket, event: 'phase_disagree', ticket, expected: disagree.expected.slice(0, 120), derived, step, outcome: String(outcome).slice(0, 40), ...(known ? { known: known.finding } : {}) });
      replayRecord({ ...disagree, known: known?.finding ?? null });
    } else replayRecord({ ticket, expectedFrom: step, outcome, derived, agree: true });
    writePhase(store, ticket, { phase: derived, last_outcome: outcome, run: runId, seeded: false, ...(disagree && !explained(disagree) ? { disagreements: (stored.disagreements ?? 0) + 1 } : {}) });
    return { phase: derived, disagree };
  } catch {
    return { phase: null, disagree: null };
  }
}

// The phase a run starts or stops at (no compare): kept so the next step has a phase to move from.
export function notePhase(store, ticket, n, runId) {
  try {
    const phase = phaseOf(n);
    if (!phase) return;
    const stored = readPhase(store, ticket);
    writePhase(store, ticket, { phase, run: runId, ...(stored?.phase ? {} : { seeded: true }) });
  } catch {
    // a shadow record only
  }
}

// The replay (56d-10's test): with MIRAI_PHASE_REPLAY set to a file, every compare is also written
// there as one JSON line, so scripts/phase-replay.mjs can collect the run tests' moves.
function replayRecord(line) {
  const file = process.env.MIRAI_PHASE_REPLAY;
  if (!file) return;
  try {
    appendFileSync(file, `${JSON.stringify(line)}\n`);
  } catch {
    // a test aid only
  }
}

// The one line `mirai show --full` prints.
export function phaseLine(store, ticket) {
  const p = readPhase(store, ticket);
  const disagreements = p?.disagreements ?? 0;
  if (!p?.phase) return `phase (shadow): none stored yet`;
  const level = p.stop?.level >= 0 && p.stop?.ladder ? `; last stop ${p.stop.code ?? '?'} at level ${p.stop.ladder[p.stop.level] ?? '?'}` : '';
  return `phase (shadow): ${p.phase}${p.seeded ? ' (seeded from nextStep)' : ''}${disagreements ? `; ${disagreements} unexplained disagreement${disagreements === 1 ? '' : 's'} with nextStep logged (phase_disagree in the run log)` : '; agrees with nextStep'}${level}`;
}
