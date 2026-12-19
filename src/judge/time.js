import { join } from 'node:path';

import { EXIT } from '../cli/exit-codes.js';
import { MiraiError } from '../cli/errors.js';
import { appendEvent } from '../store/journal.js';
import { appendLine, ensurePrivateDir, jsonLine, readJsonLines } from '../store/files.js';

// Unit 56d (56d-2; A.3): your time on a judged ticket. Your own number decides; MIRAI's estimate is
// shown beside it, from a touch log: the start and end of every MIRAI command about a judged ticket
// (from your terminal or your session) and review-mr's key times. The estimate is the sum of the
// gaps between touches in time order, where a gap over 10 minutes is cut (idle). A worker's own
// steps are not touches. What it misses: reading on the host and thinking away from the keyboard.
//
// The touches are many and only feed the estimate, so they live in a private store file,
// `judged/touches.jsonl`: one line per touch, its time, the ticket and the command's name only.

export const IDLE_CUT_MINUTES = 10;
export const MINUTES_MAX = 1440;
// The commands whose start and end are touches (A.3).
export const TOUCH_COMMANDS = Object.freeze(['approve', 'inbox', 'run', 'unpark', 'discard', 'review-mr', 'merge', 'judge']);

export const touchesPath = (store) => join(store.dir, 'judged', 'touches.jsonl');

// One touch per ticket: { ts, ticket, command, at: 'start' | 'end' | 'key' }.
export function touch(store, { tickets, command, at, now = new Date() }) {
  if (!tickets?.length) return;
  ensurePrivateDir(join(store.dir, 'judged'));
  const ts = now.toISOString();
  for (const ticket of tickets) appendLine(touchesPath(store), jsonLine({ ts, ticket, command, at }));
}

export function readTouches(store) {
  try {
    return readJsonLines(touchesPath(store)).entries.map((e) => e.value).filter((v) => v && typeof v.ts === 'string' && typeof v.ticket === 'string');
  } catch {
    return [];
  }
}

// The estimate in whole minutes from touch times (ms): the gaps in time order, each over the cut left out.
export function estimateMinutes(times, { cutMinutes = IDLE_CUT_MINUTES } = {}) {
  const list = times.filter(Number.isFinite).sort((a, b) => a - b);
  let ms = 0;
  for (let i = 1; i < list.length; i++) {
    const gap = list[i] - list[i - 1];
    if (gap <= cutMinutes * 60_000) ms += gap;
  }
  return Math.round(ms / 60_000);
}

// A ticket's estimate from the touch log (`from`/`to`: an optional window, ms).
export function ticketEstimate(store, ticket, { from = -Infinity, to = Infinity, touches = null } = {}) {
  const list = (touches ?? readTouches(store)).filter((t) => t.ticket === ticket).map((t) => Date.parse(t.ts)).filter((t) => t >= from && t <= to);
  return estimateMinutes(list);
}

// The gap flag: your number and the estimate differ by more than max(10 min, 50% of your number).
export const gapFlag = (minutes, estimate) => Math.abs(minutes - estimate) > Math.max(10, minutes * 0.5);

export const minutesQuestion = (ticket, estimate) => `${ticket}: your hands-on minutes (plan read, approve, review, merge)? MIRAI's estimate: ${estimate}: `;

// Asks until a whole number of minutes is typed: an empty answer is refused (it can't be skipped).
// Ctrl-C or a closed input ends it (the prompter throws), nothing written.
export async function askMinutes(prompter, io, question) {
  for (;;) {
    const a = String(await prompter.ask(question)).trim();
    if (/^(0|[1-9][0-9]{0,3})$/.test(a) && Number(a) <= MINUTES_MAX) return Number(a);
    io.stdout.write(a === '' ? 'your minutes can\'t be skipped: type a whole number (0 when you spent none)\n' : `${a.slice(0, 20)} isn't a whole number of minutes (0 to ${MINUTES_MAX})\n`);
  }
}

// The `judged_time` line; returns { seq, flagged }.
export function recordTime(store, { ticket, minutes, estimate, asked }) {
  const seq = appendEvent(store, { type: 'judged_time', by: 'script', item: ticket, ticket, minutes, estimate, asked });
  return { seq, flagged: gapFlag(minutes, estimate) };
}

// Asks and records one ticket's minutes, saying the gap flag when it is up.
export async function askAndRecordTime({ store, io, prompter, ticket, asked }) {
  const estimate = ticketEstimate(store, ticket);
  const minutes = await askMinutes(prompter, io, minutesQuestion(ticket, estimate));
  const r = recordTime(store, { ticket, minutes, estimate, asked });
  io.stdout.write(`recorded: ${ticket}, your ${minutes} min (MIRAI's estimate ${estimate})${r.flagged ? ' · the gap is flagged (over max(10 min, half your number))' : ''}\n`);
  return { minutes, estimate, ...r };
}

// Refused outside a terminal: the minutes are your own number, never a session's or a script's.
// Unit 57 (57-56, F192): the hint ends with the refused command, to run again afterwards.
const word = (x) => (/^[A-Za-z0-9_./=:,@%+-]+$/.test(x) ? x : `'${x.replace(/'/g, "'\\''")}'`);
export const refusedCommand = (argv) => (Array.isArray(argv) && argv.length ? `mirai ${argv.map((x) => word(String(x).replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, 300))).join(' ')}`.slice(0, 400) : null);
export function minutesRefusal(tickets, argv = null) {
  const t = tickets[0];
  const err = new MiraiError(`${tickets.join(', ')} ${tickets.length === 1 ? 'was' : 'were'} merged and your minutes ${tickets.length === 1 ? 'aren\'t' : 'aren\'t'} in yet: they are your own number, typed in your terminal`, EXIT.NEEDS_HUMAN);
  err.code = 'judged-time';
  const again = refusedCommand(argv);
  err.hint = `in your terminal: mirai judge --time ${t}${again ? `; then run it again: ${again}` : ''}`;
  return err;
}
