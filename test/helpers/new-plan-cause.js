import { afterStep } from '../../src/run/drive.js';
import { newPlanCause } from '../../src/run/new-plan.js';

// The new plan (58j-T4) that a real step's own result asks for, or null: the run's reading of it, with no
// hand-made park between.
export const causeAfter = (store, step, r, ticket = 'PMT-31') => newPlanCause(store, ticket, afterStep(step, r, ticket).stop);
