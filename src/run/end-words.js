import { plain } from '../status/text.js';

// Unit 51o (F128): the words of a command's end that the session worker needs, with no import of the
// run's own code (the worker is in the red team's cage: src/redteam/cage.js). src/run/end-report.js
// builds a run's report on these.

export const OUTCOMES = Object.freeze(['done', 'waiting', 'stopped', 'failed']);

// The outcome from an exit code: 0 done; 5 (NEEDS_HUMAN, a gate) waiting; 4 (BLOCKED) and 130
// (INTERRUPTED) stopped; anything else, a timeout or a start that failed, failed.
export function outcomeOf(code) {
  if (code === 0) return 'done';
  if (code === 5) return 'waiting';
  if (code === 4 || code === 130) return 'stopped';
  return 'failed';
}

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
