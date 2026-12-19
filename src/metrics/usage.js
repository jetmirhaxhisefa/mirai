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

// Unit 57 (57-10; C4): weighted tokens, defined once: input + output + 0.1 × cached input.
export const CACHED_WEIGHT = 0.1;
export const weightedTokens = (l) => Math.round((l.tokens_in ?? 0) + (l.tokens_out ?? 0) + CACHED_WEIGHT * (l.tokens_cached ?? 0));

// Unit 57 (57-10): one row per launch of a ticket, in run-log order: its id, step, round, tier,
// model, outcome, turns, tokens (in, out, cached apart, and weighted), minutes, limit share and its
// run_tests calls (from the launch's `agent_tools` line; null when the launch has none). Numbers,
// codes and ids only.
export function launchRows(runLines, ticket) {
  const tools = new Map(runLines.filter((l) => l.event === 'agent_tools' && l.item === ticket).map((l) => [l.launch_id, l]));
  return runLines.filter((l) => l.event === 'agent_run' && l.item === ticket).sort((a, b) => a.seq - b.seq).map((l) => {
    const t = tools.get(l.launch_id);
    return {
      launch_id: l.launch_id ?? null, step: l.step ?? 'other', round: l.round ?? null, tier: l.tier ?? null, model_used: l.model_used ?? l.model ?? null, outcome: l.outcome ?? null,
      turns: l.turns ?? 0, tokens_in: l.tokens_in ?? 0, tokens_out: l.tokens_out ?? 0, tokens_cached: l.tokens_cached ?? 0, weighted_tokens: weightedTokens(l),
      minutes: round1(l.minutes ?? 0), limit_share: shareKnown(l) ? l.limit_share : null,
      run_tests: t ? t.calls.filter((c) => c.tool === 'run_tests').length : null,
      // 57-24 (F106): the launch's run → edit → run cycles, per file (null: no tool calls recorded).
      cycles: t ? runEditCycles(t.calls) : null,
    };
  });
}

// Unit 57 (57-24, F106): why a launch iterates. A cycle on a file is a run_tests call, then an Edit
// or Write (or MultiEdit) of that file, then the next run_tests call. Per file (describeTool's
// relative path): { file, cycles, calls: [tool calls each cycle took, from run to run] }, the most
// cycles first. A path outside the project (null) isn't counted.
const EDITS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
export function runEditCycles(calls) {
  const byFile = new Map();
  let lastRun = null;
  let edited = new Set();
  for (const c of [...(calls ?? [])].sort((a, b) => a.i - b.i)) {
    if (c.tool === 'run_tests') {
      if (lastRun !== null) for (const f of edited) {
        if (!byFile.has(f)) byFile.set(f, []);
        byFile.get(f).push(c.i - lastRun);
      }
      lastRun = c.i;
      edited = new Set();
    } else if (EDITS.has(c.tool) && typeof c.target === 'string' && lastRun !== null) edited.add(c.target);
  }
  return [...byFile].map(([file, list]) => ({ file, cycles: list.length, calls: list })).sort((a, b) => b.cycles - a.cycles || (a.file < b.file ? -1 : 1));
}

// Unit 56 (56-24): the costliest steps by tokens across a set of tickets' usage: [{ ticket, step,
// tokens, turns, minutes }], at most `n`.
export function costliestSteps(usages, n = 3) {
  const all = [];
  for (const u of usages) for (const s of u.steps) all.push({ ticket: u.ticket, step: s.step, tokens: s.tokens, turns: s.turns, minutes: s.minutes });
  return all.sort((a, b) => b.tokens - a.tokens || b.turns - a.turns).slice(0, n);
}
