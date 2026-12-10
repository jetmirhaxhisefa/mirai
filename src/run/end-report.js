import { pathToFileURL } from 'node:url';

import { plain } from '../status/text.js';
import { planChecks } from './gate-block.js';

// Unit 51o (F128; parts of F87 and F95): a command's end in words, once. MIRAI writes the report;
// the session renders it (the /mirai command file's step 6), never composes its own summary.
//
// The report: { state, happened, running, read?, check?, you: [{ say, command, expect? }], next }
// - state: the state in words ("waiting for you: approve or reject SAMPLE-8a's plan");
// - outcome: done | waiting | stopped | failed (exit 5 is never failed);
// - happened: one or two lines; running: what still runs ("nothing");
// - read: a link to read; check: MIRAI's check lines; you: each step, its command alone;
// - next: the Next line, word for word.

export const OUTCOMES = Object.freeze(['done', 'waiting', 'stopped', 'failed']);

// The outcome from an exit code: 0 done; 5 (NEEDS_HUMAN, a gate) waiting; 4 (BLOCKED) and 130
// (INTERRUPTED) stopped; anything else, a timeout or a start that failed, failed.
export function outcomeOf(code) {
  if (code === 0) return 'done';
  if (code === 5) return 'waiting';
  if (code === 4 || code === 130) return 'stopped';
  return 'failed';
}

const link = (path) => {
  try {
    return pathToFileURL(path).href;
  } catch {
    return path;
  }
};

// The steps a Next line names: "Next: in your terminal: mirai approve X --plan (…); then in your
// session: /mirai run X · in your terminal: mirai run X" → the session's form when there is one.
export function youFromNext(next) {
  const text = String(next ?? '').replace(/^Next:\s*/, '').trim();
  if (!text) return [];
  const out = [];
  for (const part of text.split(/;\s*then\s+/)) {
    const session = /in your session:\s*(\/mirai [^·;]+?)\s*(?:·|;|$)/.exec(part);
    const terminal = /in your terminal(?:, outside Claude Code)?:\s*(mirai [^·;(]+?)\s*(?:\(|·|;|$)/.exec(part);
    if (session) out.push({ say: 'in your session', command: session[1].trim() });
    else if (terminal) out.push({ say: /outside Claude Code/.test(part) ? 'in the Terminal app, outside Claude Code' : /needs your key/.test(part) ? 'in your terminal (it needs your key)' : 'in your terminal', command: terminal[1].trim() });
  }
  return out;
}

// The state of a run's end, in words: { outcome, state }.
export function runStateWords(r, ticket, words = { short: 'MR' }) {
  if (r.outcome === 'finished') return r.merged ? { outcome: 'done', state: `done: ${ticket} merged` } : { outcome: 'done', state: `done: ${ticket} built${r.mr ? `, ${plain(r.mr)}` : ''}` };
  const stop = r.stop ?? {};
  const why = plain(stop.why ?? 'unknown');
  switch (stop.kind) {
    case 'gate-plan': return { outcome: 'waiting', state: `waiting for you: approve or reject ${ticket}'s plan` };
    case 'gate-qa': return { outcome: 'waiting', state: `waiting for you: approve ${ticket}'s QA` };
    case 'gate-proofs': return { outcome: 'waiting', state: `waiting for you: sign ${ticket}'s proofs` };
    case 'limit': {
      if (stop.code === 'usage-reserve') {
        const u = stop.usage ?? {};
        return { outcome: 'waiting', state: `waiting for you: your yes to go past the usage reserve (${Number.isFinite(u.used) ? 100 - u.used : '?'}% left, reserve ${u.reserve ?? '?'}%)` };
      }
      const until = /resets at ([^)]+)\)/.exec(stop.why ?? '')?.[1];
      return { outcome: 'stopped', state: `stopped: the usage limit${until ? `, until ${plain(until)}` : `: ${why}`}` };
    }
    case 'parked': return { outcome: 'stopped', state: `stopped: ${ticket} parked (${why.replace(new RegExp(`^${ticket} is parked \\(`), '').replace(/\).*$/, '')})` };
    case 'breaker':
    case 'fault': return { outcome: 'stopped', state: `stopped: ${why.replace(/ \(the last:.*$/, '')}` };
    case 'interrupted': return { outcome: 'stopped', state: 'stopped: you stopped it' };
    default:
      if (String(stop.code ?? '').startsWith('redteam-')) return { outcome: 'waiting', state: 'waiting for you: a red-team run' };
      return { outcome: stop.kind === 'refused' ? 'stopped' : 'waiting', state: `${stop.kind === 'refused' ? 'stopped' : 'waiting for you'}: ${why}` };
  }
}

// A run's end report (mirai run, mirai resume). `next`: the Next line MIRAI printed. `planText`: the
// plan at a plan gate (its check lines); `redTeamMinutes`: your last full red-team run's minutes.
export function runEndReport(r, ticket, { store = null, planText = null, next = '', redTeamMinutes = null, words } = {}) {
  const { outcome, state } = runStateWords(r, ticket, words);
  const happened = (r.steps ?? []).map((s) => `${s.step}: ${s.outcome}`).join('; ') || (r.stop?.why ? plain(r.stop.why) : 'no step ran');
  const report = { outcome, state, happened: plain(happened).slice(0, 400), running: 'nothing', you: youFromNext(next), next: String(next).trim() };
  const stop = r.stop ?? {};
  if (stop.kind === 'gate-plan') {
    if (store) report.read = link(`${store.dir}/tickets/${ticket}/plan.md`);
    report.check = planChecks(planText ?? '').map((l) => plain(l.replace(/^- /, '')));
    report.you = [
      { say: 'in your terminal (it needs your key): answer a to approve, or r to reject and give your line', command: `mirai approve ${ticket} --plan`, expect: `approved: ${ticket}'s plan (signed …)   or   recorded: ${ticket}'s plan rejected …` },
      { say: 'then, in your session', command: `/mirai run ${ticket}` },
    ];
  } else if (stop.kind === 'gate-qa') {
    report.read = `mirai show ${ticket} --full`;
    report.you = [{ say: 'in your terminal (it needs your key): answer a or r', command: `mirai approve ${ticket} --qa` }, { say: 'then, in your session', command: `/mirai run ${ticket}` }];
  } else if (stop.kind === 'gate-proofs') {
    report.you = [{ say: 'in your terminal (it needs your key)', command: `mirai gate record ${ticket}` }, { say: 'then, in your session', command: `/mirai run ${ticket}` }];
  } else if (stop.kind === 'limit' && stop.code === 'usage-reserve') {
    // The session asks the person (the /mirai command file); nothing to type.
    const u = stop.usage ?? {};
    report.you = [];
    report.stop_code = 'usage-reserve';
    report.ticket = ticket;
    report.usage = { left: Number.isFinite(u.used) ? 100 - u.used : null, reserve: u.reserve ?? null, next: u.next ?? null };
  } else if (String(stop.code ?? '').startsWith('redteam-')) {
    // Unit 51o (F87, the part about stops): the red-team run is yours, in the Terminal app.
    const command = stop.command ?? 'mirai redteam run';
    report.you = [{ say: `in the Terminal app, outside Claude Code; about ${redTeamMinutes ?? 80} minutes; Docker Desktop running and the Mac awake; it is not running unless you start it`, command }];
  }
  return report;
}

// A minimal report for a command that wrote none: its state from the exit code, what happened from
// its last line (or why it failed), its steps and next from its Next line.
export function reportFromOutput({ code, output = '', why = null, timedOut = false }) {
  const outcome = timedOut ? 'failed' : outcomeOf(code);
  const lines = String(output).split('\n').map((l) => l.trim()).filter(Boolean);
  const next = [...lines].reverse().find((l) => l.startsWith('Next: ')) ?? '';
  const last = [...lines].reverse().find((l) => !l.startsWith('Next: ')) ?? '';
  const happened = plain(why ?? last ?? '').slice(0, 300) || 'nothing to say';
  const word = { done: 'done', waiting: 'waiting for you', stopped: 'stopped', failed: 'failed' }[outcome];
  const first = happened.split(/[.;]\s/)[0].slice(0, 160);
  return { outcome, state: first.includes(`${word}:`) ? first : `${word}: ${first}`, happened, running: 'nothing', you: youFromNext(next), next };
}
