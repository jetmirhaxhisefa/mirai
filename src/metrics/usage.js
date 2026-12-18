// Unit 56 (56-13, M4; F106's 56 half): what a ticket cost, from its launches' `agent_run` lines (the
// run log; unit 19a's numbers, 20's measured limit share). Per ticket: the sum of its launches'
// limit share, turns, tokens (input, cached input and output) and minutes, and the same per step.
// A launch whose share is unknown (`limit_share_source: 'unknown'`) makes the ticket's share
// "incomplete": counted, named, never read as 0. No clock is read here.

const round1 = (n) => Math.round(n * 10) / 10;
const round2 = (n) => Math.round(n * 100) / 100;
const tokensOf = (l) => (l.tokens_in ?? 0) + (l.tokens_out ?? 0) + (l.tokens_cached ?? 0);
const shareKnown = (l) => l.limit_share_source !== 'unknown' && typeof l.limit_share === 'number';

function total(launches) {
  const known = launches.filter(shareKnown);
  const unknown = launches.length - known.length;
  return {
    launches: launches.length,
    turns: launches.reduce((t, l) => t + (l.turns ?? 0), 0),
    tokens: launches.reduce((t, l) => t + tokensOf(l), 0),
    minutes: round1(launches.reduce((t, l) => t + (l.minutes ?? 0), 0)),
    // The measured part even when incomplete, so a reader sees the floor; `incomplete` says so.
    limit_share: launches.length ? round2(known.reduce((t, l) => t + l.limit_share, 0)) : null,
    incomplete: unknown > 0,
    unknown_launches: unknown,
  };
}

// One ticket's usage from run-log lines (any runs): { ticket, launches, turns, tokens, minutes,
// limit_share, incomplete, unknown_launches, steps: [{ step, ...the same }] } in the order each step
// first ran. `filter` (optional): which launches count (a window, say).
export function ticketUsage(runLines, ticket, { filter = null } = {}) {
  const launches = runLines.filter((l) => l.event === 'agent_run' && l.item === ticket && (!filter || filter(l)));
  const steps = new Map();
  for (const l of [...launches].sort((a, b) => a.seq - b.seq)) {
    const step = l.step ?? 'other';
    if (!steps.has(step)) steps.set(step, []);
    steps.get(step).push(l);
  }
  return { ticket, ...total(launches), steps: [...steps].map(([step, ls]) => ({ step, ...total(ls) })) };
}

// Every ticket's usage: a Map from ticket to ticketUsage's object (tickets with at least one launch).
export function usageByTicket(runLines, { filter = null } = {}) {
  const tickets = [...new Set(runLines.filter((l) => l.event === 'agent_run' && l.item && l.item !== 'run' && (!filter || filter(l))).map((l) => l.item))];
  return new Map(tickets.map((t) => [t, ticketUsage(runLines, t, { filter })]));
}

// The words for one ticket's share: "2.1% of the week" or "at least 1.4% of the week (incomplete:
// 1 launch unmeasured)".
export function usageWords(u) {
  if (!u || u.limit_share === null) return 'no launch';
  if (!u.incomplete) return `${round1(u.limit_share)}% of the week`;
  return `at least ${round1(u.limit_share)}% of the week (incomplete: ${u.unknown_launches} launch${u.unknown_launches === 1 ? '' : 'es'} unmeasured)`;
}

// Unit 56 (56-24): the costliest steps by tokens across a set of tickets' usage: [{ ticket, step,
// tokens, turns, minutes }], at most `n`.
export function costliestSteps(usages, n = 3) {
  const all = [];
  for (const u of usages) for (const s of u.steps) all.push({ ticket: u.ticket, step: s.step, tokens: s.tokens, turns: s.turns, minutes: s.minutes });
  return all.sort((a, b) => b.tokens - a.tokens || b.turns - a.turns).slice(0, n);
}
