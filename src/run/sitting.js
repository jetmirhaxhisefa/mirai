import { declaredChanges, readPlan } from '../agent/plan.js';
import { plain } from '../status/text.js';
import { WAIT_REASON_WORDS } from './notify-text.js';

// Unit 58i (58i-10): an approval sitting. When two or more plans wait at once, the session's run
// status and run end show them as one block: each plan's ticket, risk, why it waits and its
// declared changes, then one command, `mirai inbox` (one key unlock, as today).

const RISK = /^risk:\s*(high|normal|low)\s*$/m;

// One waiting plan: { ticket, risk, why, declared: [{ kind, item }] }. `reasons`: the always-wait
// codes the plan stopped on.
export function sittingPlan(store, ticket, reasons = []) {
  let text = null;
  try {
    text = readPlan(store, ticket);
  } catch {
    text = null;
  }
  const risk = RISK.exec(String(text ?? ''))?.[1] ?? 'normal';
  const words = [...new Set((Array.isArray(reasons) ? reasons : []).map((r) => WAIT_REASON_WORDS[r]).filter(Boolean))];
  let declared = [];
  try {
    declared = text ? declaredChanges(text).filter((d) => d.kind && d.kind !== 'none').slice(0, 10).map((d) => ({ kind: plain(d.kind).slice(0, 40), item: plain(d.item).slice(0, 120) })) : [];
  } catch {
    declared = [];
  }
  return { ticket, risk, why: words.length ? words.join(', ') : 'it waits for your approval', declared };
}

// The block, or null with fewer than two plans. `waits`: [{ ticket, reasons }].
export function sittingBlock(store, waits) {
  const plans = (waits ?? []).map((w) => sittingPlan(store, w.ticket, w.reasons));
  if (plans.length < 2) return null;
  const rows = plans.map((p) => `  ${p.ticket} (risk ${p.risk}): ${p.why}; declares ${p.declared.length ? p.declared.map((d) => `${d.kind} ${d.item}`).join(', ') : 'nothing'}`);
  return { plans, line: [`${plans.length} plans wait for your approval, one sitting:`, ...rows, 'in your terminal: mirai inbox'].join('\n') };
}
