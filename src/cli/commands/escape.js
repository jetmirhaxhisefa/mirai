import { EXIT } from '../exit-codes.js';
import { UsageError } from '../errors.js';
import { checkTicketArg } from '../human-move.js';
import { viaOf } from '../tty.js';
import { documentTypes } from '../../metrics/metrics.js';
import { branchKeys } from '../../sign/keys.js';
import { openStore } from '../../store/home.js';
import { allTicketFacts, appendEvent, readJournal } from '../../store/journal.js';
import { escapeInvisible, plain } from '../../status/text.js';

// mirai escape <ticket> --by qa|you|production [--doc <type>] [--note "<one line>"]; mirai escape --list
// (unit 56, 56-21; R-M18; M2 and M7's third source): a bug found after the ticket passed review and
// QA. MIRAI's journal line `escape`: the ticket, who found it, the document at fault when you name
// one (a document type from the registry: the only link from a build-time problem back to a
// document, design/13 §2), your note (one line, at most 200 characters, plain; kept in the journal
// only, never shown in a view), and where it came from (your terminal or your session). Not a gate
// (D-34): nothing is decided, so your session's `/mirai escape` may record it too.

export const NOTE_MAX = 200;
const FOUND_BY = ['qa', 'you', 'production'];

// "Passed review and QA": its MR merged (into the integration branch or as a land into its epic),
// or open at a head whose proofs MIRAI checked (since unit 51 the proofs include QA's).
export function passedReviewAndQa(events, ticket) {
  const f = allTicketFacts(events).get(ticket) ?? { mr: 'none' };
  if (f.mr === 'merged') return true;
  if (events.some((e) => e.type === 'landed' && e.ticket === ticket)) return true;
  return f.mr === 'open' && f.proofsValidAtHead === true;
}

// The note as it is stored: control characters and line breaks become spaces, whitespace runs one
// space, invisible characters escaped, cut to 200 characters.
export function plainNote(raw) {
  const one = escapeInvisible(String(raw ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ')).replace(/\s+/g, ' ').trim();
  return [...one].slice(0, NOTE_MAX).join('');
}

export default {
  name: 'escape',
  summary: 'Record a bug found after a ticket passed review and QA (M2), or list them',
  usage: 'mirai escape <ticket> --by <qa|you|production> [--doc <type>] [--note "<one line>"] | mirai escape --list',
  positionals: { min: 0, max: 1 },
  options: {
    by: { type: 'string', description: 'who found it: qa, you or production' },
    doc: { type: 'string', description: 'the document at fault, by its type (prd, tech-note, story, …)' },
    note: { type: 'string', description: 'one line on the bug, kept in the journal only' },
    list: { type: 'boolean', description: 'list the escapes recorded so far' },
  },
  async run(args, io) {
    const [ticket] = args.positionals;
    const v = args.values;
    if (v.list) {
      if (ticket !== undefined || v.by !== undefined || v.doc !== undefined || v.note !== undefined) throw new UsageError('--list takes nothing else', 'mirai escape --list');
      const store = openStore({ cwd: io.cwd, env: io.env });
      const list = readJournal(store, { keys: branchKeys(store.checkout, store.branch, store.gitEnv) }).events.filter((e) => e.type === 'escape');
      if (!list.length) io.stdout.write('no escape recorded yet\n');
      // The note stays in the journal (56-21): `mirai log` shows it, never this list.
      for (const e of list) io.stdout.write(`${String(e.ts ?? '').slice(0, 10)}  ${e.ticket.padEnd(12)} found by ${e.found_by}${e.doc ? ` · document at fault: ${e.doc}` : ''} · from your ${e.source} (seq ${e.seq})\n`);
      return EXIT.OK;
    }
    if (ticket === undefined) throw new UsageError('which ticket?', 'mirai escape <ticket> --by qa|you|production, or mirai escape --list');
    checkTicketArg(ticket);
    if (!FOUND_BY.includes(v.by)) throw new UsageError(v.by === undefined ? 'who found it? --by is missing' : `--by ${plain(String(v.by)).slice(0, 20)} isn't one of qa, you, production`, 'mirai escape <ticket> --by qa|you|production');
    const types = documentTypes();
    if (v.doc !== undefined && !types.includes(v.doc)) throw new UsageError(`--doc ${plain(String(v.doc)).slice(0, 40)} isn't a document type`, `one of: ${types.join(', ')}`);
    const note = v.note === undefined ? null : plainNote(v.note);
    if (v.note !== undefined && !note) throw new UsageError('the note is empty', 'say what the bug was in one line, or leave --note out');
    const source = viaOf(io, 'mirai escape', 'escape');
    const store = openStore({ cwd: io.cwd, env: io.env });
    const events = readJournal(store, { keys: branchKeys(store.checkout, store.branch, store.gitEnv) }).events;
    if (!passedReviewAndQa(events, ticket)) throw Object.assign(new UsageError(`${ticket} never passed review and QA, so a bug in it isn't an escape`, `while it is being built a bug is a finding: mirai send-back ${ticket}, or mirai show ${ticket}`), { code: 'not-passed' });
    const seq = appendEvent(store, { type: 'escape', by: 'script', item: ticket, ticket, found_by: v.by, ...(v.doc ? { doc: v.doc } : {}), ...(note ? { note } : {}), source });
    io.stdout.write(`recorded: an escape on ${ticket}, found by ${v.by === 'you' ? 'you' : v.by === 'qa' ? 'QA' : 'production'}${v.doc ? `, the ${v.doc} at fault` : ''}, from your ${source} (seq ${seq})\n`);
    return EXIT.OK;
  },
};
