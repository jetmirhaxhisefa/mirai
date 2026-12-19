import { docsOf } from '../epic/flow.js';

// Unit 57 (57-10; K2-6): the one reader of what a ticket's own file declares, for `metrics/1` and
// `mirai metrics --judged`'s mix alike: the declared size (S, M or L), the ticket type (bug, story,
// ...) and the e2e flag, from the ticket file at the trust root's commit; plus `ui`, whether Ivy
// wrote an e2e test for it (an `e2e_run` line with result `written`). Each part it can't read is
// null, never a guess.

const TYPE = /^[A-Za-z][A-Za-z0-9 ._-]{0,39}$/;

// The facts from a ticket's front matter (`fm`, or null) and the journal.
export function declaredFacts(fm, events = [], ticket = null) {
  const rawType = TYPE.test(String(fm?.ticket_type ?? '')) ? String(fm.ticket_type) : TYPE.test(String(fm?.type ?? '')) ? String(fm.type) : null;
  return {
    size_declared: ['S', 'M', 'L'].includes(fm?.size) ? fm.size : null,
    ticket_type: rawType === null ? null : /bug/i.test(rawType) ? 'bug' : rawType.toLowerCase(),
    e2e: fm ? fm.e2e === true : null,
    ui: ticket ? events.some((e) => e.type === 'e2e_run' && e.ticket === ticket && e.result === 'written') : null,
  };
}

// The facts read from the store's trust root (null trust: every part null but `ui`).
export function ticketFacts({ store, trust, config = {}, ticket, events = [] }) {
  let fm = null;
  try {
    fm = trust ? docsOf({ store, trust, config, ticket }).ticket : null;
  } catch {
    fm = null;
  }
  return declaredFacts(fm, events, ticket);
}
