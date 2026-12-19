import { join } from 'node:path';

import { EXIT } from '../cli/exit-codes.js';
import { createPrompter } from '../cli/tty.js';
import { readPrivateFile } from '../store/files.js';
import { openStore } from '../store/home.js';
import { allTicketFacts, readJournal } from '../store/journal.js';
import { epicTicketKeys, judgedNow } from './marks.js';
import { owedTimes, seeJudgedHostMerges } from './pending.js';
import { judgedMergeQuestions } from './merge-questions.js';
import { minutesRefusal, touch, TOUCH_COMMANDS } from './time.js';

// Unit 56d (56d-2; A.2 "can't be skipped"): what every command does first once a ticket is judged
// (hooked in src/cli/main.js, the spec's src/cli/index.js).
//   - A touch: the start (and, after it ran, the end) of a command about a judged ticket (A.3).
//   - The minutes question: a judged ticket merged (here or on the host) whose minutes aren't in yet
//     is asked first, in your terminal, with MIRAI's estimate. Ctrl-C ends the command without
//     running it. Outside a terminal (a script, your session's worker) the command refuses and
//     names `mirai judge --time <KEY>`. Never asked: judge, help, version, doctor; nor MIRAI's own
//     machinery that runs without you (git's hooks, the session registration, CI's check).
// A running worker is never interrupted: this runs before a command starts, never inside one.
// Anything that fails here other than your Ctrl-C or the refusal is ignored: never a block.

export const NOT_ASKED = Object.freeze(['judge', 'help', 'version', 'doctor', 'hook', 'session', 'session-server', 'ci']);

const journalFile = (store) => join(store.dir, 'journal.jsonl');

// The judged tickets a command is about: its ticket arguments (an epic: its judged tickets), and for
// `inbox` or `run --all` every judged ticket still open.
export function commandTickets({ name, args, events, io, store }) {
  const judged = judgedNow(events);
  if (!judged.size) return [];
  const facts = allTicketFacts(events);
  const open = () => [...judged.keys()].filter((t) => !(facts.get(t)?.mr === 'merged' && facts.get(t).mergedInto === 'integration'));
  if (name === 'inbox' || (name === 'run' && args.values?.all)) return open();
  const out = new Set();
  for (const p of args.positionals ?? []) {
    if (typeof p !== 'string') continue;
    if (judged.has(p)) out.add(p);
    else if (/^[A-Za-z][A-Za-z0-9]*-[0-9]+$/.test(p)) for (const t of epicTicketKeys({ cwd: io.cwd, env: io.env, store, key: p })) if (judged.has(t)) out.add(t);
  }
  return [...out];
}

// Before the command. Returns { store, tickets, prompter } (prompter: the one the minutes were asked
// on, for the command to reuse: two line readers on one input would split its lines), or null.
export async function judgedBefore({ name, args, io, argv = null, now = () => new Date() }) {
  let store;
  let events;
  try {
    store = openStore({ cwd: io.cwd, env: io.env });
    const raw = readPrivateFile(journalFile(store), { optional: true });
    if (!raw || !raw.includes('"judged_marked"')) return null;
    events = readJournal(store).events;
  } catch {
    return null;
  }
  let tickets = [];
  try {
    if (TOUCH_COMMANDS.includes(name)) {
      tickets = commandTickets({ name, args, events, io, store });
      touch(store, { tickets, command: name, at: 'start', now: now() });
    }
  } catch {
    tickets = [];
  }
  if (NOT_ASKED.includes(name)) return { store, tickets, prompter: null };
  let owed = [];
  try {
    if (seeJudgedHostMerges({ store, io, events, now: now().getTime() }).length) events = readJournal(store).events;
    owed = owedTimes(events);
  } catch {
    owed = [];
  }
  if (!owed.length) return { store, tickets, prompter: null };
  if (io.stdin?.isTTY !== true || io.stdout?.isTTY !== true) throw minutesRefusal(owed, argv);
  const prompter = createPrompter(io);
  try {
    io.stdout.write(`first, your minutes for ${owed.length === 1 ? 'a judged ticket' : `${owed.length} judged tickets`} merged since your last MIRAI command (Ctrl-C: nothing runs)\n`);
    // The same questions as at `mirai merge`: the minutes, then why when M1 says edited (56d-3).
    await judgedMergeQuestions({ store, io, prompter, tickets: owed, asked: 'next-command' });
    io.stdout.write('\n');
  } catch (err) {
    prompter.close();
    if (err?.exitCode === EXIT.INTERRUPTED) err.message = `${err.message}; the command didn't run`;
    throw err;
  }
  return { store, tickets, prompter };
}

// After the command: the end touch, and the prompter closed.
export function judgedAfter(before, { name, now = () => new Date() } = {}) {
  if (!before) return;
  try {
    if (before.tickets?.length) touch(before.store, { tickets: before.tickets, command: name, at: 'end', now: now() });
  } catch {
    // a lost touch only lowers the estimate
  }
  try {
    before.prompter?.close();
  } catch {
    // closed already
  }
}
