import { plain } from '../status/text.js';

// Unit 51o (F128): the words of a command's end that the session worker needs, with no import of the
// run's own code (the worker is in the red team's cage: src/redteam/cage.js). src/run/end-report.js
// builds a run's report on these.

// A fix line that is a command to type, not words.
const COMMAND_LINE = /^(?:git|mirai|cd|npm|docker|brew|gh|glab) \S/;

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
  // A refusal prints `mirai: <why>`, then its fix line, then Next (src/cli/main.js). The why is what
  // happened; a fix line that is a command is the first step (rehearsal R2: the fix line was taken
  // as the state and the step to take it was lost).
  const at = lines.findLastIndex((l) => l.startsWith('mirai: '));
  const fix = at >= 0 && lines[at + 1] && !lines[at + 1].startsWith('Next: ') ? lines[at + 1] : null;
  const fixStep = fix && COMMAND_LINE.test(fix) ? { say: 'first, in your terminal', command: fix.replace(/\s*\(.*\)\s*$/, '').trim() } : null;
  const last = at >= 0 ? `${lines[at].slice('mirai: '.length)}${fix && !fixStep ? `; ${fix}` : ''}` : ([...lines].reverse().find((l) => !l.startsWith('Next: ')) ?? '');
  const happened = plain(why ?? last ?? '').slice(0, 300) || 'nothing to say';
  const word = { done: 'done', waiting: 'waiting for you', stopped: 'stopped', failed: 'failed' }[outcome];
  const first = happened.split(/[.;]\s/)[0].slice(0, 160);
  const you = youFromNext(next);
  if (fixStep && !you.some((y) => y.command === fixStep.command)) you.unshift(fixStep);
  return { outcome, state: first.includes(`${word}:`) ? first : `${word}: ${first}`, happened, running: 'nothing', you, next };
}
