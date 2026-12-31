import { EXIT } from '../exit-codes.js';
import { MiraiError, UsageError } from '../errors.js';
import { closest } from '../../util/closest.js';
import { shown } from '../../status/text.js';
import { openStore } from '../../store/home.js';
import { STRING_MAX } from '../../store/files.js';
import { appendEvent, checkEvent, EVENT_TYPES, LOG_TYPES } from '../../store/journal.js';
import { readTicketStatus } from '../../store/tickets.js';
import { checkTicketArg } from '../human-move.js';
import { requireTty } from '../tty.js';

// mirai log <type> --message <text> [--item <id>] [--template <t> --section <s>] (unit 05b).
// Appends a journal line with `by: "unverified"`. Only the journal's LOG_TYPES may be written
// (D-17); agents write the same types through MIRAI's MCP server (`log_event`, unit 15a).
// `mirai log feedback <ticket> --message <text>` (unit 29a; until 58j the command `mirai feedback`): your
// words on how the work with an agent went, kept in the ticket's journal and shown by `mirai show`.
// From your terminal it is MIRAI's line (unsigned, 29b: no decision); your session's form is log_event's
// feedback type. Agents can never write it.
export { LOG_TYPES };
export const FEEDBACK_MAX = 2000;
function logFeedback(args, io) {
  const ticket = args.positionals[1];
  if (ticket === undefined) throw new UsageError('feedback is on a ticket', 'mirai log feedback <ticket> --message "<text>"');
  checkTicketArg(ticket);
  const text = String(args.values.message ?? '').trim();
  if (text === '') throw new UsageError('the feedback is empty', 'say what went well or badly, in one line: --message "<text>"');
  if (/[\n\r]/.test(text)) throw new UsageError('feedback is one line', 'put it on one line');
  if ([...text].length > FEEDBACK_MAX) throw new UsageError(`feedback is at most ${FEEDBACK_MAX} characters`, 'shorten it');
  requireTty(io, 'mirai log feedback');
  const store = openStore({ cwd: io.cwd, env: io.env });
  if (!readTicketStatus(store, ticket)?.status) throw Object.assign(new UsageError(`${ticket} has nothing in MIRAI yet`, `approve it first: mirai approve ${ticket} --file <path>`), { code: 'unknown-ticket' });
  const seq = appendEvent(store, { type: 'feedback', by: 'script', item: ticket, ticket, text });
  io.stdout.write(`recorded: your feedback on ${ticket}, from your terminal (seq ${seq})\n`);
  return EXIT.OK;
}
const ITEM = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/;

export default {
  name: 'log',
  summary: 'Add a note, a template gap or your feedback on a ticket to the journal',
  usage: 'mirai log <note|template_gap> --message <text> [--item <id>] [--template <t> --section <s>] | mirai log feedback <ticket> --message <text>',
  positionals: { min: 1, max: 2 },
  options: {
    message: { type: 'string', description: 'what to record' },
    item: { type: 'string', description: 'the ticket or document it is about' },
    template: { type: 'string', description: 'with template_gap: the template' },
    section: { type: 'string', description: 'with template_gap: the missing section' },
  },
  run(args, io) {
    const [type, extra] = args.positionals;
    if (type === 'feedback') return logFeedback(args, io);
    if (extra !== undefined) throw new UsageError(`unexpected argument ${shown(extra)}`, 'see: mirai log --help');
    const { message, item, template, section } = args.values;
    if (!LOG_TYPES.includes(type)) {
      if (Object.hasOwn(EVENT_TYPES, type)) {
        throw new MiraiError(`${type} is written only by MIRAI itself (D-17)`, EXIT.BLOCKED);
      }
      const near = closest(type, LOG_TYPES);
      throw new UsageError(`unknown type ${shown(type)}`, near ? `did you mean "${near}"?` : `types: ${LOG_TYPES.join(', ')}`);
    }
    for (const [flag, value] of [['message', message], ['template', template], ['section', section]]) {
      if (value !== undefined && (!/\S/.test(value) || value.length > STRING_MAX)) {
        throw new UsageError(`--${flag} must be text of 1 to ${STRING_MAX} characters`, 'store bulky text as a file and reference it');
      }
    }
    if (message === undefined) throw new UsageError('--message is required', `see: mirai log --help`);
    if (item !== undefined && !ITEM.test(item)) throw new UsageError(`${shown(item)} is not a ticket or document id`, 'for example --item PROJ-12');
    if (type === 'template_gap' && (template === undefined || section === undefined)) {
      throw new UsageError('template_gap needs --template and --section', 'see: mirai log --help');
    }
    if (type === 'note' && (template !== undefined || section !== undefined)) {
      throw new UsageError('--template and --section are for template_gap', 'see: mirai log --help');
    }

    const fields = type === 'note' ? { message } : { template, section, message };
    const event = { type, by: 'unverified', ...(item ? { item } : {}), ...fields };
    try {
      checkEvent(event); // the whole line, in bytes too, before the store is touched
    } catch (err) {
      if (err instanceof RangeError) throw new UsageError('the text is too long for one journal line (16 KB)', 'store bulky text as a file and reference it');
      throw err;
    }
    const store = openStore({ cwd: io.cwd, env: io.env });
    const seq = appendEvent(store, event);
    io.stdout.write(`logged ${type} (seq ${seq})\n`);
    return EXIT.OK;
  },
};
