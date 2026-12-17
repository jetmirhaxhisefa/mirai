// Unit 56b's rehearsal tickets: 56's helpers (../rehearsal56/tickets.mjs, the r55 names kept so the
// stand-in steps work unchanged), with 56b's own scenarios.
export { C, F26_BEYOND, F26_TASK, e2ePath, epicDoc, marker, n, planBody, redTest, storyDoc, testName, testPath } from '../rehearsal56/tickets.mjs';

export const SCENARIOS = {
  // R1 (B1): one lone ticket through plan, build, review and one fix round; one more plan after the
  // api rules merge.
  r1: { epics: {}, tickets: [['SAMPLE-140', 'The task list says how many are starred', 'The list answer carries the starred count.', {}]] },
  r1b: { epics: {}, tickets: [['SAMPLE-141', 'The task list says how many are shared', 'The list answer carries the shared count.', {}]] },
  // R2 (B2): a two-ticket queue, unattended.
  r2: { epics: {}, tickets: [['SAMPLE-142', 'The task list says how many are due today', 'The list answer carries the due-today count.', {}], ['SAMPLE-143', 'The task list says how many are due this week', 'The list answer carries the due-this-week count.', {}]] },
  // R3 (F160): SAMPLE-106's shape, a lone ticket whose line conflicts with a line merged on main.
  r3: { epics: {}, tickets: [['SAMPLE-144', 'The task list says how many are pinned', 'The list answer carries the pinned count.', {}], ['SAMPLE-145', 'The task list says how many are muted', 'The list answer carries the muted count.', {}]] },
};
export const allTickets = () => Object.values(SCENARIOS).flatMap((s) => s.tickets);
