import { MiraiError } from '../../cli/errors.js';
import { EXIT } from '../../cli/exit-codes.js';
import { hostWords, longRef } from '../../ship/words.js';
import { snapshot, trustedConfig } from '../../trust/snapshot.js';
import { openStore } from '../home.js';
import { readJournal } from '../journal.js';
import { readTicketStatus } from '../tickets.js';
import { refuseUnsignedContext } from './context-files.js';
import { loneLanding, ticketApproval } from './lone.js';
import { docsMerge, docsPublish } from './publish.js';

// Unit 56d (56d-11, pilot F98, F113): `/mirai run <KEY>` (driveTicket) takes an approved lone
// ticket's own docs merge request through itself, before the plan: `mirai docs publish <KEY>`
// when it isn't published yet, then `mirai docs merge <KEY>`, the same functions those commands
// run, so the ticket's file reaches the integration branch and your checkout with it. It decides
// nothing new and is no gate: the merge goes only where your signed ticket approval already covers
// both files (51j); every refusal of publish or merge stands as it is, naming what closes it. Kept
// apart from lone.js, which publish.js imports.
//
// Returns the notes to show ([] when there is nothing to do: not a lone ticket, already on the
// integration branch, not ready-for-dev, a resume, or the local store). A merge request the host
// still holds (its checks running, a host rule) stops the run, with the command to run again.
export async function landLoneTicket({ cwd, env, ticket, resume = null, hostOf = null, publish = docsPublish, merge = docsMerge }) {
  if (resume) return [];
  const store = openStore({ cwd, env });
  // 58j: a context file a docs merge left other than you signed it stops every ticket's start.
  refuseUnsignedContext({ store, events: readJournal(store).events, tip: store.branch });
  if (readTicketStatus(store, ticket)?.status?.state !== 'ready-for-dev') return [];
  const { events } = readJournal(store);
  if (!ticketApproval(events, ticket)) return [];
  let config;
  try {
    config = trustedConfig(snapshot({ cwd, env }));
  } catch {
    return []; // the run's own start check refuses it, as before 56d
  }
  const landing = loneLanding({ store, events, ticket, docsRoot: config.docs?.root ?? 'docs/mirai', integration: config.git?.integration_branch ?? store.branch });
  if (!landing) return [];
  const host = hostOf ? { hostOf } : {};
  const notes = [];
  if (landing.command === `mirai docs publish ${ticket}`) {
    const p = await publish({ cwd, env, initiative: ticket, ...host });
    if (p.outcome === 'local') return [];
    const w = p.words ?? hostWords(null);
    notes.push(`${ticket} is a lone ticket whose file isn't on the integration branch yet: MIRAI published its ticket and interview, as you approved them, as ${longRef(w, p.mr.number)}${p.mr.url ? ` (${p.mr.url})` : ''}`);
  }
  const m = await merge({ cwd, env, initiative: ticket, ...host });
  if (m.outcome === 'local') return notes;
  const w = m.words ?? hostWords(null);
  if (m.outcome === 'waiting') {
    throw Object.assign(new MiraiError(`${ticket}'s docs ${w.long} isn't merged yet, so its plan doesn't start: waiting for ${m.waitingFor}`, EXIT.BLOCKED), { code: 'lone-docs-waiting', hint: `run it again once the host lets it merge: mirai run ${ticket}`, notes });
  }
  const ref = m.mr?.url ?? longRef(w, m.mr?.number);
  notes.push(m.outcome === 'merged' ? `MIRAI merged ${ticket}'s docs ${w.long} (${ref}) into ${m.integration}: its ticket is on the integration branch` : `${ticket}'s docs ${w.long} (${ref}) was merged already`);
  for (const n of m.notes ?? []) notes.push(n);
  return notes;
}
