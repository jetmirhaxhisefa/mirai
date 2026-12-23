import { latestQa } from '../agent/qa.js';
import { openDisputes, readDisputes } from '../agent/review.js';
import { agentNamer } from '../agent/names.js';
import { readLoop } from '../loop/guard.js';
import { plain } from '../status/text.js';
import { readTicketStatus } from '../store/tickets.js';
import { suggest } from '../unpark/interview.js';
import { keyedRetry, sessionRetryUsed } from './session-retry.js';

// Unit 58i (58i-14, Jet's A 2026-12-22): a supervised run's ticket stop, shown as a decision instead
// of "parked, run two commands": each cause with the agent's proposal (Ivy's per-criterion cause and
// proposal from a QA park, Kai's reason for a dispute, the loop guard's reason), then the options,
// which need your key, and MIRAI's recommendation. The park record stays underneath: this only
// reads it.

const QA_REASONS = ['qa-blocked', 'bad-verdict'];
const one = (s, n = 300) => plain(String(s ?? '').replace(/\s+/g, ' ')).trim().slice(0, n);

export function parkDecision(store, ticket) {
  const st = readTicketStatus(store, ticket)?.status ?? null;
  if (!st || st.state !== 'blocked') return null;
  const reason = st.park_reason ?? 'no-reason';
  const who = agentNamer();
  const causes = [];
  if (QA_REASONS.includes(reason)) {
    let acs = [];
    try {
      acs = latestQa(store, ticket)?.record?.verdict?.acs ?? [];
    } catch {
      acs = [];
    }
    for (const a of acs.filter((x) => x && x.result && x.result !== 'pass').slice(0, 20)) causes.push({ item: one(a.ac, 80), cause: one(a.cause ?? a.claimed_cause ?? a.result, 80), proposal: one(a.proposal ?? a.note ?? '', 300) || null, by: who('mirai-qa') });
  }
  if (reason === 'disputed') {
    let open = [];
    try {
      open = openDisputes(readDisputes(store, ticket));
    } catch {
      open = [];
    }
    for (const x of open.slice(0, 20)) causes.push({ item: one(x.id, 40), cause: one(x.finding?.claim, 300), proposal: one(x.reason, 300) || null, by: who('mirai-developer') });
  }
  const loop = readLoop(store, ticket);
  if (loop.parked) causes.push({ item: 'the loop guard', cause: one(loop.parked.reason, 300), proposal: null, by: 'MIRAI' });
  if (!causes.length) causes.push({ item: reason, cause: one(st.note, 300) || reason, proposal: null, by: 'MIRAI' });

  const replansUsed = Math.max(st.replans ?? 0, loop.replans_used ?? 0);
  const used = sessionRetryUsed(store, ticket, reason);
  const keyedPark = ['deps-review', 'sign-proofs'].includes(reason);
  const options = [
    used || keyedPark
      ? { choice: 'retry', key: true, terminal: keyedRetry(ticket), why: used ? 'the second retry of this park needs your key' : 'this park needs your key' }
      : { choice: 'retry', key: false, session: `/mirai retry ${ticket}`, terminal: `mirai retry ${ticket}`, why: 'no key, once for this park' },
    ...(replansUsed < 1 ? [{ choice: 're-plan', key: true, terminal: `mirai unpark ${ticket} --replan` }] : []),
    { choice: 'drop', key: true, terminal: `mirai unpark ${ticket} --drop` },
  ];
  // F272: a product question is yours to answer (the unpark interview records the answer for the
  // next run); a retry reruns with it still open.
  const question = reason === 'product-question';
  if (question) options.unshift({ choice: 'answer', key: true, terminal: `mirai unpark ${ticket}`, why: 'the interview asks each open question and records your answer' });
  if (reason === 'disputed' && causes.some((c) => c.item !== 'the loop guard')) options.splice(1, 0, { choice: 'accept', key: true, terminal: `mirai unpark ${ticket} --accept ${causes.filter((c) => c.item !== 'the loop guard').map((c) => c.item).join(',')}` });
  const s = suggest({ parkReason: reason, loopParked: Boolean(loop.parked), replansLeft: replansUsed < 1 });
  const pick = s.choice === 'replan' ? 're-plan' : s.choice;
  const recommended = question ? { choice: 'answer', why: 'the developer asked a product question only you can answer; a retry runs with it still open' } : { choice: pick, why: s.why };
  return { ticket, reason, note: one(st.note, 300), causes, options, recommended };
}

export function parkDecisionText(d) {
  if (!d) return '';
  const lines = [`${d.ticket} needs a decision (parked: ${d.reason})`];
  lines.push(`  ${d.causes.length === 1 ? 'the cause' : `the causes (${d.causes.length})`}:`);
  for (const c of d.causes) lines.push(`    ${c.item}: ${c.cause}${c.proposal ? `; proposal: ${c.proposal}` : ''}${c.by && c.by !== 'MIRAI' && c.proposal ? ` (${c.by})` : ''}`);
  lines.push('  the options:');
  for (const o of d.options) lines.push(`    ${o.choice}: ${o.key ? `${o.terminal} (your key)` : `${o.session} in your session, or ${o.terminal} (no key, once for this park)`}`);
  lines.push(`  MIRAI recommends: ${d.recommended.choice}, because ${d.recommended.why}`);
  return `${lines.join('\n')}\n`;
}
