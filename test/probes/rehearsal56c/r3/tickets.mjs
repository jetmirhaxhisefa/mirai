// Unit 56c R3's tickets: 56's helpers (../../rehearsal56/tickets.mjs, the r55 names kept so the
// stand-in steps work unchanged), one lone ticket per case.
export { C, F26_BEYOND, F26_TASK, e2ePath, epicDoc, marker, n, planBody, redTest, storyDoc, testName, testPath } from '../../rehearsal56/tickets.mjs';

const lone = (id, what) => [id, `The task list says how many are ${what}`, `The list answer carries the ${what} count.`, {}];
export const SCENARIOS = {
  // (a) F172 and (b) F173: a blocked green half, then a discard on its branch.
  a: { epics: {}, tickets: [lone('SAMPLE-150', 'flagged'), lone('SAMPLE-151', 'snoozed')] },
  // (c) F176: A stopped for you, B started, A continued.
  c: { epics: {}, tickets: [lone('SAMPLE-152', 'starred today'), lone('SAMPLE-153', 'starred this week')] },
  // (c), second shape: A stopped at its plan gate (for you), B run to its end, then A.
  c2: { epics: {}, tickets: [lone('SAMPLE-158', 'pinned today'), lone('SAMPLE-159', 'pinned this week')] },
  // (c) again: c2's first pass had no stand-in answers (seeded after prep's writeFake).
  // (c), final shape: A stopped by a blocked build (a stop that isn't a gate: a gate blocks nothing).
  c4: { epics: {}, tickets: [lone('SAMPLE-162', 'shared today'), lone('SAMPLE-163', 'shared this week')] },
  c3: { epics: {}, tickets: [lone('SAMPLE-160', 'pinned this month'), lone('SAMPLE-161', 'pinned this year')] },
  // (d) F175: one GraphQL fault at pr create, then two.
  d: { epics: {}, tickets: [lone('SAMPLE-154', 'labelled'), lone('SAMPLE-155', 'unlabelled')] },
  // (e) F171: a second wrong test; a first one after your rejection.
  e: { epics: {}, tickets: [lone('SAMPLE-156', 'overdue'), lone('SAMPLE-157', 'overdue by a week')] },
};
export const allTickets = () => Object.values(SCENARIOS).flatMap((s) => s.tickets);
