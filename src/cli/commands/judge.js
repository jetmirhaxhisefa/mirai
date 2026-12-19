import { EXIT } from '../exit-codes.js';
import { MiraiError, UsageError } from '../errors.js';
import { checkTicketArg } from '../human-move.js';
import { createPrompter, viaOf } from '../tty.js';
import { plainNote } from './escape.js';
import { controlEstimate, CONTROL_NAME, estimateWords, openControl } from '../../judge/control.js';
import { epicTicketKeys, judgedMarks, judgedNow, startedWhy } from '../../judge/marks.js';
import { askEditReason, judgedM1Rows, judgedMergeQuestions } from '../../judge/merge-questions.js';
import { owedTimes, seeJudgedHostMerges } from '../../judge/pending.js';
import { askMinutes, gapFlag } from '../../judge/time.js';
import { readRunLines } from '../../metrics/runs.js';
import { plain } from '../../status/text.js';
import { openStore } from '../../store/home.js';
import { allTicketFacts, appendEvent, readJournal } from '../../store/journal.js';

// mirai judge <KEY> [--docs] | --skip <KEY> "<reason>" | --note <KEY> "<one line>" | --time <KEY> |
// --control <name> --start [--size S|M|L] [--type story|bug|ui] | --control <name> --done
// (unit 56d, 56d-1, 56d-2, 56d-4; A.2): the judged run of the C checkpoint.
//   - A mark: the ticket (an epic: each of its tickets) is judged, mode `mirai`, or `docs` when you
//     run it strictly from the docs. Only before its first plan launch; after that the mark stays:
//     a stop or a drop is a fail, never a skip.
//   - A skip, with your reason (one line), before the start only.
//   - A note: an author intervention (one line), any time.
//   - Your minutes for a judged ticket merged on the host (the command the refusal names). Terminal
//     only: your own number, never typed by your session's model (A.2).
//   - A control task: a plain Claude Code task timed from --start to --done; --done asks your
//     minutes (terminal only) beside MIRAI's estimate.
// Not gates: they sign nothing. Marks, skips, notes and a control's start run from your session's
// `/mirai judge` too; the minutes answer there with the terminal command.

const SIZES = ['S', 'M', 'L'];
const KINDS = ['story', 'bug', 'ui'];
const shown = (v) => plain(String(v)).slice(0, 40);

function terminalOnly(io, what, command) {
  if (io.stdin?.isTTY === true && io.stdout?.isTTY === true) return;
  const err = new MiraiError(`${what} is your own number: typed in your terminal, never from a session or a script`, EXIT.NEEDS_HUMAN);
  err.code = 'judged-time';
  err.hint = `in your terminal: ${command}`;
  throw err;
}

export default {
  name: 'judge',
  summary: 'Mark a ticket as judged for the C checkpoint; skip it, note an intervention, give your minutes, time a control task',
  usage: 'mirai judge <key> [--docs] | mirai judge --skip <ticket> "<reason>" | mirai judge --note <ticket> "<one line>" | mirai judge --time <ticket> | mirai judge --control <name> --start|--done',
  positionals: { min: 0, max: 2 },
  options: {
    docs: { type: 'boolean', description: 'with a mark: you run the ticket strictly from the docs (mode docs)' },
    skip: { type: 'boolean', description: 'skip a judged ticket, with your reason (before it starts only)' },
    note: { type: 'boolean', description: 'an author intervention on a judged ticket, one line' },
    time: { type: 'boolean', description: 'your minutes for a judged ticket merged on the host (your terminal)' },
    control: { type: 'string', description: 'a control task (a plain Claude Code task), by a name you choose' },
    start: { type: 'boolean', description: 'with --control: it starts now' },
    done: { type: 'boolean', description: 'with --control: it is done; asks your minutes (your terminal)' },
    size: { type: 'string', description: 'with --control --start: S, M or L' },
    type: { type: 'string', description: 'with --control --start: story, bug or ui' },
  },
  async run(args, io) {
    const v = args.values;
    const [key, line] = args.positionals;
    const modes = ['skip', 'note', 'time'].filter((k) => v[k]);
    if (v.control !== undefined) {
      if (modes.length || v.docs || args.positionals.length) throw new UsageError('--control takes a name and --start or --done, nothing else', 'mirai judge --control <name> --start|--done');
      return control(io, v);
    }
    if (v.start || v.done || v.size !== undefined || v.type !== undefined) throw new UsageError('--start, --done, --size and --type go with --control', 'mirai judge --control <name> --start|--done');
    if (modes.length > 1) throw new UsageError(`--${modes.join(' and --')} are different things`, 'give one at a time');
    if (key === undefined) throw new UsageError('which ticket?', this.usage);
    checkTicketArg(key);
    if (v.docs && modes.length) throw new UsageError('--docs goes with a mark only', 'mirai judge <ticket> --docs');
    if ((v.skip || v.note) && line === undefined) throw new UsageError(v.skip ? 'why is it skipped? one line' : 'what happened? one line', v.skip ? `mirai judge --skip ${key} "<reason>"` : `mirai judge --note ${key} "<one line>"`);
    if (!(v.skip || v.note) && line !== undefined) throw new UsageError(`unexpected argument "${shown(line)}"`, this.usage);
    if (v.time) return time(io, key);
    if (v.skip) return skip(io, key, line);
    if (v.note) return note(io, key, line);
    return mark(io, key, v.docs ? 'docs' : 'mirai');
  },
};

function storeAndEvents(io) {
  const store = openStore({ cwd: io.cwd, env: io.env });
  return { store, events: readJournal(store).events };
}

async function mark(io, key, mode) {
  const source = viaOf(io, 'mirai judge', 'judge');
  const { store, events } = storeAndEvents(io);
  const epic = epicTicketKeys({ cwd: io.cwd, env: io.env, store, key });
  const tickets = epic.length ? epic : [key];
  const lines = readRunLines(store);
  const started = tickets.map((t) => ({ t, why: startedWhy({ events, lines, ticket: t }) })).filter((x) => x.why);
  const marks = judgedMarks(events);
  if (started.length) {
    const err = new MiraiError(`${started.map((x) => `${x.t} has started (${x.why})`).join('; ')}: a ticket is marked judged before its first plan launch only`, EXIT.BLOCKED);
    err.code = 'judged-started';
    err.hint = started.every((x) => marks.get(x.t) && !marks.get(x.t).skipped) ? 'it is judged already, and stays so: a stop or a drop counts as a fail' : 'judge the next ticket before you run it';
    throw err;
  }
  const now = judgedNow(events);
  const todo = tickets.filter((t) => now.get(t) !== mode);
  for (const t of todo) appendEvent(store, { type: 'judged_marked', by: 'script', item: t, ticket: t, mode });
  const same = tickets.filter((t) => !todo.includes(t));
  if (todo.length) io.stdout.write(`judged: ${todo.join(', ')}${epic.length ? ` (epic ${key})` : ''}, mode ${mode}, from your ${source}; the mark stays once its plan launches\n`);
  if (same.length) io.stdout.write(`already judged, mode ${mode}: ${same.join(', ')}\n`);
  return EXIT.OK;
}

async function skip(io, key, raw) {
  const source = viaOf(io, 'mirai judge --skip', 'judge');
  const reason = plainNote(raw);
  if (!reason) throw new UsageError('the reason is empty', `mirai judge --skip ${key} "<reason>"`);
  const { store, events } = storeAndEvents(io);
  if (!judgedNow(events).has(key)) throw new UsageError(`${key} isn't judged`, `mirai judge ${key} marks it`);
  const why = startedWhy({ events, lines: readRunLines(store), ticket: key });
  if (why) {
    const err = new MiraiError(`${key} has started (${why}): a judged ticket can't be skipped after it starts; a stop or a drop counts as a fail`, EXIT.BLOCKED);
    err.code = 'judged-started';
    throw err;
  }
  const seq = appendEvent(store, { type: 'judged_skip', by: 'script', item: key, ticket: key, reason });
  io.stdout.write(`skipped: ${key} is no longer judged, from your ${source} (seq ${seq})\n`);
  return EXIT.OK;
}

async function note(io, key, raw) {
  const source = viaOf(io, 'mirai judge --note', 'judge');
  const text = plainNote(raw);
  if (!text) throw new UsageError('the note is empty', `mirai judge --note ${key} "<one line>"`);
  const { store, events } = storeAndEvents(io);
  if (!judgedNow(events).has(key)) throw new UsageError(`${key} isn't judged`, `mirai judge ${key} marks it (before its plan)`);
  const seq = appendEvent(store, { type: 'judged_note', by: 'script', item: key, ticket: key, line: text });
  io.stdout.write(`noted: an intervention on ${key}, from your ${source} (seq ${seq})\n`);
  return EXIT.OK;
}

async function time(io, key) {
  terminalOnly(io, 'your minutes', `mirai judge --time ${key}`);
  const store = openStore({ cwd: io.cwd, env: io.env });
  let events = readJournal(store).events;
  if (!judgedNow(events).has(key)) throw new UsageError(`${key} isn't judged`, 'mirai metrics --judged lists the judged tickets');
  if (events.some((e) => e.type === 'judged_time' && e.ticket === key)) {
    // The minutes are in; why it was edited may still be owed (M1 couldn't read the merge then).
    if (!events.some((e) => e.type === 'judged_edit' && e.ticket === key)) {
      const cls = editClass(store, io, events, key);
      if (cls === 'edited' || cls === 'handed-back') {
        const p = createPrompter(io);
        try {
          await askEditReason({ store, io, prompter: p, ticket: key, cls });
        } finally {
          p.close();
        }
        return EXIT.OK;
      }
    }
    throw Object.assign(new UsageError(`${key}'s minutes are in already`, 'mirai metrics --judged shows them'), { code: 'judged-timed' });
  }
  try {
    if (seeJudgedHostMerges({ store, io, events, now: (io.now ?? (() => new Date()))().getTime() }).length) events = readJournal(store).events;
  } catch {
    // the facts MIRAI has
  }
  if (!owedTimes(events).includes(key)) {
    const f = allTicketFacts(events).get(key);
    throw Object.assign(new UsageError(`${key} isn't merged yet${f?.mr === 'merged' ? ' into the integration branch (its epic isn\'t merged)' : ''}: your minutes are asked at its merge`, `mirai review-mr ${key}`), { code: 'not-merged' });
  }
  const p = createPrompter(io);
  try {
    await judgedMergeQuestions({ store, io, prompter: p, tickets: [key], asked: 'next-command' });
  } finally {
    p.close();
  }
  return EXIT.OK;
}

// M1's class for one ticket ('edited', 'handed-back', 'as-is', 'unknown'), or null when it can't be read.
function editClass(store, io, events, key) {
  try {
    return judgedM1Rows({ store, io, events, tickets: [key] }).find((r) => r.ticket === key)?.class ?? null;
  } catch {
    return null;
  }
}

async function control(io, v) {
  const name = String(v.control);
  if (!CONTROL_NAME.test(name)) throw new UsageError(`${shown(name)} isn't a control name`, 'lower case letters, digits, - and _, such as c1-rename-button');
  if (Boolean(v.start) === Boolean(v.done)) throw new UsageError('--start or --done, one of them', `mirai judge --control ${name} --start`);
  if (v.done && (v.size !== undefined || v.type !== undefined)) throw new UsageError('--size and --type go with --start', `mirai judge --control ${name} --done`);
  if (v.size !== undefined && !SIZES.includes(v.size)) throw new UsageError(`--size ${shown(v.size)} isn't S, M or L`, `mirai judge --control ${name} --start --size M`);
  if (v.type !== undefined && !KINDS.includes(v.type)) throw new UsageError(`--type ${shown(v.type)} isn't story, bug or ui`, `mirai judge --control ${name} --start --type bug`);
  if (v.start) {
    const source = viaOf(io, 'mirai judge --control', 'judge');
    const { store, events } = storeAndEvents(io);
    if (openControl(events, name)) throw new UsageError(`control ${name} has started already`, `mirai judge --control ${name} --done`);
    const seq = appendEvent(store, { type: 'judged_control', by: 'script', name, phase: 'start', ...(v.size ? { size: v.size } : {}), ...(v.type ? { kind: v.type } : {}) });
    io.stdout.write(`control ${name} started, from your ${source} (seq ${seq}); when it is done, in your terminal: mirai judge --control ${name} --done\n`);
    return EXIT.OK;
  }
  terminalOnly(io, 'a control\'s minutes', `mirai judge --control ${name} --done`);
  const { store, events } = storeAndEvents(io);
  const start = openControl(events, name);
  if (!start) throw new UsageError(`control ${name} hasn't started`, `mirai judge --control ${name} --start`);
  const to = (io.now ?? (() => new Date()))().getTime();
  const estimate = controlEstimate({ store, env: io.env, from: Date.parse(start.ts), to, touches: io.controlTouches ?? null });
  const p = createPrompter(io);
  let minutes;
  try {
    minutes = await askMinutes(p, io, `control ${name}: your hands-on minutes? MIRAI's estimate: ${estimateWords(estimate)}: `);
  } finally {
    p.close();
  }
  // Unit 57 (57-58): "none found" is no estimate field and no gap flag.
  const est = estimate === null ? {} : { estimate };
  appendEvent(store, { type: 'judged_control', by: 'script', name, phase: 'done', ...(start.size ? { size: start.size } : {}), ...(start.kind ? { kind: start.kind } : {}), minutes, ...est });
  appendEvent(store, { type: 'judged_time', by: 'script', control: name, minutes, ...est, asked: 'control' });
  io.stdout.write(`recorded: control ${name}, your ${minutes} min (MIRAI's estimate ${estimateWords(estimate)})${estimate !== null && gapFlag(minutes, estimate) ? ' · the gap is flagged (over max(10 min, half your number))' : ''}\n`);
  return EXIT.OK;
}
