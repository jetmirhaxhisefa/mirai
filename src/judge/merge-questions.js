import { plainNote } from '../cli/commands/escape.js';
import { m1 } from '../reports/m1.js';
import { plain } from '../status/text.js';
import { appendEvent, readJournal } from '../store/journal.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';
import { EDIT_CODES, judgedNow } from './marks.js';
import { askAndRecordTime } from './time.js';

// Unit 56d (56d-2, 56d-3): the questions after a merge MIRAI made (`mirai merge`, review-mr's merge,
// an epic's merge: asked per ticket), for each judged ticket in it: your hands-on minutes, with
// MIRAI's estimate (they can't be skipped; Ctrl-C leaves them for your next command), then, when M1
// says `edited` or `handed-back`, the reason: a code and one line (`judged_edit`). The ticket fails
// either way; the reason is the next unit's input.

const has = (events, type, ticket) => events.some((e) => e.type === type && e.ticket === ticket);

// The edit's reason: a code from the list (asked until one is typed), then one line (not empty).
export async function askEditReason({ store, io, prompter, ticket, cls }) {
  io.stdout.write(`${ticket}: M1 says ${cls === 'edited' ? 'edited (the code merged isn\'t MIRAI\'s last push)' : 'handed back (a person\'s code went in)'}; a judged ticket fails either way. Why?\n`);
  let code;
  for (;;) {
    code = String(await prompter.ask(`  the reason, one of ${EDIT_CODES.join(' | ')}: `)).trim().toLowerCase();
    if (EDIT_CODES.includes(code)) break;
    io.stdout.write(`  ${plain(code).slice(0, 20) || 'an empty answer'} isn't one of them\n`);
  }
  let line;
  for (;;) {
    line = plainNote(await prompter.ask('  one line on what you changed and why: '));
    if (line) break;
    io.stdout.write('  the line can\'t be empty\n');
  }
  const seq = appendEvent(store, { type: 'judged_edit', by: 'script', item: ticket, ticket, code, line });
  io.stdout.write(`recorded: ${ticket}'s edit, reason ${code} (seq ${seq})\n`);
  return { code, line, seq };
}

// After the merge. `tickets`: the tickets it merged (one, or an epic's). Nothing to ask: nothing done.
export async function judgedMergeQuestions({ store, io, prompter, tickets }) {
  const events = readJournal(store).events;
  const judged = judgedNow(events);
  const list = tickets.filter((t) => judged.has(t) && !has(events, 'judged_time', t));
  const edits = tickets.filter((t) => judged.has(t) && !has(events, 'judged_edit', t));
  if (!list.length && !edits.length) return;
  let rows = [];
  try {
    const config = trustedConfig(snapshot({ cwd: io.cwd, env: io.env }));
    rows = m1({ root: store.checkout, env: store.gitEnv, events, codePaths: config.gate?.code_paths ?? ['**'], integration: config.git?.integration_branch ?? store.branch, tickets: edits }).rows;
  } catch (err) {
    io.stdout.write(`note: M1 couldn't be read for the judged ticket${edits.length === 1 ? '' : 's'} (${plain(String(err?.message ?? err)).slice(0, 200)}); mirai metrics --judged reads it again\n`);
  }
  io.stdout.write(`\n${list.length ? `your minutes for ${list.length === 1 ? 'this judged ticket' : `each of its ${list.length} judged tickets`} (it can't be skipped):\n` : ''}`);
  for (const t of tickets) {
    if (list.includes(t)) await askAndRecordTime({ store, io, prompter, ticket: t, asked: 'merge' });
    const cls = rows.find((r) => r.ticket === t)?.class;
    if (edits.includes(t) && (cls === 'edited' || cls === 'handed-back')) await askEditReason({ store, io, prompter, ticket: t, cls });
  }
}
