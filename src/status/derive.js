import { StatusError } from '../cli/errors.js';
import { shown } from './text.js';
import { hostWords } from '../ship/words.js';

// Derived ticket states (unit 04; D-06, D-07, design/02 view (h)). `built`, `integrated` and
// `done` are computed from facts and never written; derived states win over the status file.
//
// Order is decided by the store journal's sequence numbers (D-06: "the latest event by seq
// wins"), never by clocks, so time differences between your machine and the git host can't
// flip a result.

// The written states that may take over from `built` while the MR is open, when written after
// the latest push: a fix round (in-progress, in-review), a stacked wait, a parked ticket, and (unit
// 46) a ticket handed over to you (`taken-over`): you finish it on the host. Unit 58j (T4): a new plan
// too; the next ship brings the open MR up to date with what is built from it.
const TAKES_OVER_OPEN_MR = new Set(['ready-for-dev', 'in-progress', 'in-review', 'blocked', 'taken-over']);

// Unit 46 (Scope 5): a ticket you finished by hand and merged on the host is done, without MIRAI's
// proofs for what you added; `mirai status` and the report say so.
export const BY_HAND = 'finished by hand, no MIRAI proofs';

// `status`: the ticket's status file ({ state, seq, … }), or null.
// `facts`: what git and the MR say (units 22, 25 and 27 provide them):
//   mr: 'none' | 'open' | 'merged' | 'closed'
//   mergedInto: 'integration' | 'epic'     required when merged
//   epicMerged: boolean                    feature/<epic> is merged into the integration branch
//   proofsValidAtHead: boolean             signed proofs match the MR head the orchestrator shipped
//   pushSeq: journal seq of the latest push of the MR head (required when open)
//   closeSeq: journal seq of the MR closing (required when closed)
// Returns { state, source: 'derived' | 'written', why }. Malformed facts throw: a merged
// ticket must never fall back to a written state by accident. `words`: the host's (unit 38b,
// src/ship/words.js), for the `why` texts; "MR" when not given.
export function deriveTicketState(status, facts = {}, words = hostWords(null)) {
  const term = words.short;
  const written = status?.state ?? 'draft';
  const writtenSeq = status?.seq ?? -1;
  const f = checkFacts(facts, status?.ticket);

  // Unit 42b: an investigation merges nothing: it is done when you approved its finding (choice 1),
  // or the ticket written from it (choice 2), both signed.
  if (f.investigationDone && f.mr === 'none') return { state: 'done', source: 'derived', why: 'its finding is approved, or the ticket written from it' };
  if (f.mr === 'merged') {
    if (f.mergedInto === 'integration' || f.epicMerged) {
      if (written === 'taken-over') return { state: 'done', source: 'derived', why: `merged: ${BY_HAND}`, byHand: true };
      return { state: 'done', source: 'derived', why: f.mergedInto === 'integration' ? 'merged into the integration branch' : 'its epic branch is merged' };
    }
    // Unit 53 (53-27): your send-back after the land (a signed move later than the merge) takes over:
    // the fix round runs on top of the epic branch.
    if (Number.isSafeInteger(f.mergeSeq) && writtenSeq > f.mergeSeq && TAKES_OVER_OPEN_MR.has(written)) return { state: written, source: 'written', why: 'sent back after its land' };
    return { state: 'integrated', source: 'derived', why: 'landed in its epic branch' };
  }
  if (f.mr === 'open') {
    if (writtenSeq > f.pushSeq) {
      if (TAKES_OVER_OPEN_MR.has(written)) return { state: written, source: 'written', why: 'written after the latest push' };
      throw bad(status?.ticket, `the status ${shown(written)} can't be written while its ${term} is open`);
    }
    if (f.proofsValidAtHead) return { state: 'built', source: 'derived', why: `${term} open with valid proofs at its head` };
    return { state: written, source: 'written', why: `${term} open, but no valid proofs at its head` };
  }
  if (f.mr === 'closed') {
    // Your decision comes next: send it back or drop it (moves from `built`).
    if (writtenSeq > f.closeSeq) return { state: written, source: 'written', why: `your decision after the ${term} closed` };
    return { state: 'built', source: 'derived', why: `${term} closed, waiting for your decision (send back or drop)` };
  }
  return { state: written, source: 'written', why: `no ${term} yet` };
}

function bad(ticket, why) {
  return new StatusError(`${shown(ticket ?? 'ticket')}: ${why}`, { machine: 'ticket', item: ticket, code: 'bad-facts' });
}

function checkFacts(facts, ticket) {
  const f = facts ?? {};
  const mr = f.mr ?? 'none';
  if (!['none', 'open', 'merged', 'closed'].includes(mr)) throw bad(ticket, 'facts.mr must be none, open, merged or closed');
  for (const key of ['epicMerged', 'proofsValidAtHead', 'investigationDone']) {
    if (f[key] !== undefined && typeof f[key] !== 'boolean') throw bad(ticket, `facts.${key} must be true or false`);
  }
  if (mr === 'merged' && !['integration', 'epic'].includes(f.mergedInto)) throw bad(ticket, 'facts.mr merged needs facts.mergedInto: integration or epic');
  if (mr === 'open' && !Number.isSafeInteger(f.pushSeq)) throw bad(ticket, 'facts.mr open needs facts.pushSeq (the journal seq of the latest push)');
  if (mr === 'closed' && !Number.isSafeInteger(f.closeSeq)) throw bad(ticket, 'facts.mr closed needs facts.closeSeq (the journal seq of the close)');
  return { mr, mergedInto: f.mergedInto, epicMerged: f.epicMerged === true, proofsValidAtHead: f.proofsValidAtHead === true, investigationDone: f.investigationDone === true, pushSeq: f.pushSeq, closeSeq: f.closeSeq, mergeSeq: f.mergeSeq };
}

// Whether a ticket's `after` dependency lets it start: `done` always; `integrated` only inside
// the same `release: together` epic, so that epic can't deadlock (D-07, R2-M5).
// Unit 53 (53-10): `integrated` counts inside the same epic branch (`sameEpicBranch`); unit 38's
// `sameTogetherEpic` is kept as its old name.
export function isDependencySatisfied(dependencyState, { sameEpicBranch = false, sameTogetherEpic = false } = {}) {
  if (dependencyState === 'done') return true;
  return dependencyState === 'integrated' && (sameEpicBranch === true || sameTogetherEpic === true);
}
