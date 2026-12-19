// Unit 56d J2's ticket (from 56c R3's tickets): 56's helpers (../../rehearsal56/tickets.mjs, the r55 names kept so the
// stand-in steps work unchanged), one lone ticket per case.
export { C, F26_BEYOND, F26_TASK, e2ePath, epicDoc, marker, n, planBody, redTest, storyDoc, testName, testPath } from '../../rehearsal56/tickets.mjs';

const lone = (id, what) => [id, `The task list says how many are ${what}`, `The list answer carries the ${what} count.`, {}];
export const SCENARIOS = {
  // J2 (56d-9): SAMPLE-D, whose build a stand-in Kai blocks the same way, run after run.
  j2: { epics: {}, tickets: [lone('SAMPLE-190', 'escalated')] },
};
export const allTickets = () => Object.values(SCENARIOS).flatMap((s) => s.tickets);
