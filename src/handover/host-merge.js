import { hostFor } from '../ship/host.js';
import { shortRef, wordsOfHost } from '../ship/words.js';
import { plain } from '../status/text.js';
import { remotes } from '../store/git.js';
import { allTicketFacts, appendEvent, readJournal } from '../store/journal.js';
import { readTicketStatus, ticketsInStore } from '../store/tickets.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';
const lastHandover = (events, ticket) => [...events].reverse().find((e) => e.type === 'ticket_handed_over' && e.ticket === ticket && e.by === 'human') ?? null;

// A merge you make on the host (unit 46, K-2 "B", Jet 2026-11-29): a ticket you took over and
// merged by hand on GitHub or GitLab never went through `mirai merge`, so nothing wrote its
// `mr_merged`. `mirai inbox` and `mirai show <ticket>` ask the host, for each taken-over ticket
// not merged yet, about the MR of its handed-over branch (`findMr`, else the MR MIRAI opened by
// number, `mrState`). Merged into the integration branch: MIRAI's own line, `mr_merged` with
// `by_hand: true`, and the ticket derives `done`, "finished by hand, no MIRAI proofs". A host that
// can't be asked is a note, never a failure. `mirai status` never calls this (it stays offline).
// The host is the project's (`hostFor`: GitLab only through its own GLAB_CONFIG_DIR handling).
// Returns { recorded: [ticket], notes: [{ ticket, text }] }.
export function seeHandMerges({ cwd, env, store, only = null, hostOf = null }) {
  const out = { recorded: [], notes: [] };
  const { events } = readJournal(store);
  const facts = allTicketFacts(events);
  const tickets = (only ? [only] : ticketsInStore(store)).filter((t) => {
    try {
      return readTicketStatus(store, t)?.status?.state === 'taken-over' && facts.get(t)?.mr !== 'merged';
    } catch {
      return false; // an unreadable status has its own line
    }
  });
  if (!tickets.length) return out;
  const remoteUrl = remotes(store.checkout, store.gitEnv).get('origin') ?? null;
  if (!remoteUrl && !hostOf) return out; // no host: nothing can be merged there
  const note = (ticket, text) => out.notes.push({ ticket, text: plain(text).slice(0, 300) });
  let host;
  try {
    const config = trustedConfig(snapshot({ cwd, env }));
    host = (hostOf ?? hostFor)({ config, remoteUrl, store, env, root: store.checkout });
    host.checkAuth();
  } catch (err) {
    for (const t of tickets) note(t, `the host couldn't be asked whether you merged it: ${err?.message ?? err}`);
    return out;
  }
  for (const ticket of tickets) {
    try {
      const branch = lastHandover(events, ticket)?.branch ?? null;
      const number = facts.get(ticket)?.number ?? null;
      let mr = branch ? host.findMr(branch) : null;
      if (!mr && number) mr = { number, ...host.mrState(number) };
      if (mr?.state !== 'merged') continue;
      if (mr.base && mr.base !== store.branch) {
        note(ticket, `its ${mr.url ? `${wordsOfHost(host).short} ${mr.url}` : shortRef(wordsOfHost(host), mr.number)} was merged into ${mr.base}, not ${store.branch}: not recorded as done`);
        continue;
      }
      const sha = (x) => (typeof x === 'string' && /^[0-9a-f]{40}$/.test(x) ? x : undefined);
      appendEvent(store, { type: 'mr_merged', by: 'script', ticket, target: 'integration', by_hand: true, ...(sha(mr.head) ? { head: mr.head } : {}), ...(sha(mr.mergeSha) ? { merge_sha: mr.mergeSha } : {}) });
      out.recorded.push(ticket);
    } catch (err) {
      note(ticket, `the host couldn't say whether you merged it: ${err?.message ?? err}`);
    }
  }
  return out;
}
