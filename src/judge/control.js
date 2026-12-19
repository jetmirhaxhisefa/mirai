import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { estimateMinutes } from './time.js';

// Unit 56d (56d-4; A.2 "Controls"): a control task is a plain Claude Code task (no MIRAI), timed
// with `mirai judge --control <name> --start` and `--done`. MIRAI's estimate uses the touches
// between the two: your commits in this repo, and the timestamps (never the text) of your Claude
// Code session's messages in this repo. Idle gaps over 10 minutes are cut, as for a ticket.

export const CONTROL_NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/;

// The open start of a control (a start with no done after it), or null.
export function openControl(events, name) {
  let open = null;
  for (const e of events) {
    if (e.type !== 'judged_control' || e.name !== name) continue;
    open = e.phase === 'start' ? e : null;
  }
  return open;
}

// Your commits' times (ms) in the checkout between `from` and `to` (by your git email, when set).
export function commitTimes({ root, env, from, to }) {
  const git = (args) => execFileSync('/usr/bin/git', args, { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 4 * 1024 * 1024 }).trim();
  let email = '';
  try {
    email = git(['config', 'user.email']);
  } catch {
    email = '';
  }
  try {
    const out = git(['log', '--all', `--since=${new Date(from).toISOString()}`, `--until=${new Date(to).toISOString()}`, '--format=%ct', ...(email ? [`--author=${email}`] : [])]);
    return out.split('\n').filter(Boolean).map((s) => Number(s) * 1000).filter((t) => t >= from && t <= to);
  } catch {
    return [];
  }
}

// Claude Code keeps a session's messages under <config dir>/projects/<the repo path, each
// non-alphanumeric character a dash>/*.jsonl. Only each line's `timestamp` is read.
export function sessionTimes({ checkout, env, from, to }) {
  const base = env?.CLAUDE_CONFIG_DIR || join(env?.HOME ?? '', '.claude');
  const dir = join(base, 'projects', String(checkout).replace(/[^A-Za-z0-9]/g, '-'));
  const out = [];
  let names = [];
  try {
    names = readdirSync(dir).filter((n) => n.endsWith('.jsonl'));
  } catch {
    return out;
  }
  for (const n of names) {
    const path = join(dir, n);
    try {
      if (statSync(path).mtimeMs < from) continue;
      for (const line of readFileSync(path, 'utf8').split('\n')) {
        const m = /"timestamp"\s*:\s*"([0-9T:.\-Z+]{10,40})"/.exec(line);
        if (!m || !/"type"\s*:\s*"(user|assistant)"/.test(line)) continue;
        const t = Date.parse(m[1]);
        if (t >= from && t <= to) out.push(t);
      }
    } catch {
      // a file that can't be read adds nothing
    }
  }
  return out;
}

// The control's estimate in minutes: the start and done themselves, your commits and your session's
// messages between them. `touches(from, to)` (tests) stands in for the two readers.
// Unit 57 (57-58, F194): at least 1 when a session or a commit was found (a real 8-second session
// isn't "nothing"); null ("none found") when neither was, and then no gap flag.
export function controlEstimate({ store, env, from, to, touches = null }) {
  const times = touches ? touches(from, to) : [...commitTimes({ root: store.checkout, env: store.gitEnv ?? env, from, to }), ...sessionTimes({ checkout: store.checkout, env, from, to })];
  if (!times.filter(Number.isFinite).length) return null;
  return Math.max(1, estimateMinutes([from, ...times, to]));
}
// The estimate in words: its minutes, or "none found".
export const estimateWords = (estimate) => (estimate === null || estimate === undefined ? 'none found' : String(estimate));
