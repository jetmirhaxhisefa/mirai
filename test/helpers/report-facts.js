// Unit 56: the report model's facts (src/reports/model.js gatherFacts' shape), for tests that build
// a model with no store: a 3-ticket epic, one plan waiting (from before this run), one park, one
// lone MR open, a skip, a run that ended with nothing ready.

export const WEEK = {
  window: { from: '2026-12-07T10:00:00.000Z', to: '2026-12-14T10:00:00.000Z', source: 'ledger' },
  merged_mrs: 2, merged_tickets: 4,
  m1: { as_is: 3, edited: 1, handed_back: 0, closed: 0, unknown: 0, rate: 0.75 },
  review: { timed: 2, untimed: 0, avg_seconds: 240, total_seconds: 480, upper_bound_avg_seconds: 3600 },
  usage: { week_share: 18, per_merged_ticket: 4.5, incomplete: [] },
  loops: { avg_rounds: 1.5, rounds_cap: 3, replans: 0, parked_share: 0.25, parks_by_reason: [{ reason: 'disputed', count: 1 }] },
};

export function facts(over = {}) {
  return {
    run: { id: 'r-20261213-140000-abcd', state: 'finished', partial: false, preset: 'autonomous', queue: true, reason: 'nothing-ready', fault_code: null, auto_approved: 1, limit_share: 3.2, ended_at: '2026-12-13T14:00:00.000Z' },
    host: 'github', short: 'PR', long: 'pull request', originHost: 'github.com',
    waits: [
      { ticket: 'SAMPLE-93', kind: 'parked', reasons: [], condition: null, step: null, parkReason: 'disputed', thisRun: true, epic: null, age: 40 },
      { ticket: 'SAMPLE-94', kind: 'gate-plan', reasons: ['high-risk'], condition: null, step: null, parkReason: null, thisRun: false, epic: null, age: 12, plan: 'file:///store/tickets/SAMPLE-94/plan.md' },
      { ticket: 'SAMPLE-96', kind: 'needs-you', reasons: [], condition: 'ci-failed', step: 'land', parkReason: null, thisRun: true, epic: 'SAMPLE-E2', age: 50 },
    ],
    inbox: [],
    epics: [{ epic: 'SAMPLE-E1', title: 'Holidays', total: 3, landed: 3, complete: true, merged: false, blocked: false, mr: 'https://github.com/o/r/pull/5', verify: 'green', notReviewed: ['SAMPLE-91', 'SAMPLE-92'], planAuto: ['SAMPLE-92'], unread: [{ ticket: 'SAMPLE-91', files: ['src/a.ts', 'src/b.ts'] }] }],
    mrs: [{ ticket: 'SAMPLE-95', title: 'Lone ticket', mr: 'https://github.com/o/r/pull/9', verify: 'pending', planAuto: false, unread: [] }],
    tickets: [
      { ticket: 'SAMPLE-91', title: 'One', state: 'integrated', epic: 'SAMPLE-E1', skip: null, landed: true, mr: null, steps: [{ step: 'build', turns: 20, tokens: 50000, minutes: 5 }, { step: 'e2e', turns: 114, tokens: 300000, minutes: 25 }] },
      { ticket: 'SAMPLE-92', title: 'Two', state: 'integrated', epic: 'SAMPLE-E1', skip: null, landed: true, mr: null, steps: [{ step: 'build', turns: 10, tokens: 20000, minutes: 3 }] },
      { ticket: 'SAMPLE-95', title: 'Lone ticket', state: 'built', epic: null, skip: null, landed: false, mr: 'https://github.com/o/r/pull/9', mrState: 'open', steps: [{ step: 'review', turns: 30, tokens: 90000, minutes: 7 }] },
      { ticket: 'SAMPLE-97', title: null, state: null, epic: null, skip: 'ticket-busy', landed: false, mr: null, steps: [] },
    ],
    usage: [{ ticket: 'SAMPLE-91', turns: 134, tokens: 350000, minutes: 30, limit_share: 2.1 }, { ticket: 'SAMPLE-92', turns: 10, tokens: 20000, minutes: 3 }],
    judgement: [{ ticket: 'SAMPLE-91', step: 'review-high-risk', tier: 'deep', model: 'claude-sonnet-5', flag: 'outside-family' }],
    gaps: [{ template: 'prd', section: 'Scope', count: 2 }],
    red_team: { state: 'green', claude_code: '2.1.340' },
    merge_gate: 'on', notes: ['your battery is at 40%'], setting: null, week: WEEK, week_error: null,
    team: null, ready_tickets: 0, root: '/Users/x/app', home: '/Users/x',
    ...over,
  };
}
