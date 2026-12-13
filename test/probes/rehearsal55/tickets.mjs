// Unit 55's rehearsal tickets, one set per scenario, and what the stand-in agents write for each:
// the plan (Kai's plan step), the red test (Kai's red half) and the code (Kai's green half). A
// stand-in ticket's test is a real PHPUnit test that fails until its line is in TaskController.php,
// so a real ticket's real test run on top of them passes too.
export const C = 'backend/app/Http/Controllers/TaskController.php';

const fm = (o) => `---\n${Object.entries(o).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n`;
const BASE = { type: 'story', template: 'story@v3', repo: '"."', size: 'S', covers_fr: '[]', covers_ac: '[]', governed_by: '[]', e2e: 'false', ticket_type: 'Story', priority: 'normal', tests: 'required', tdd: 'auto' };

// A scenario's tickets: [id, title, what, { epic, risk, variant }]. variant: 'red' (default, one red
// row), 'after' (F104: only an after row), 'scripts' (F14: a package.json scripts change).
export const SCENARIOS = {
  r1: {
    epics: { 'SAMPLE-E1': 'Task list counts' },
    tickets: [
      ['SAMPLE-91', 'The task list sorts open tasks first', 'Open tasks come before done ones in the list.', { epic: 'SAMPLE-E1' }],
      ['SAMPLE-92', 'The task list caps titles at 120 characters', 'A longer title is cut with an ellipsis in the list.', { epic: 'SAMPLE-E1' }],
      ['SAMPLE-93', 'The task list says how many are open', 'The list answer carries the open count.', { epic: 'SAMPLE-E1' }],
    ],
  },
  r2: {
    epics: { 'SAMPLE-E2': 'Task list risks' },
    tickets: [
      ['SAMPLE-94', 'A task keeps its creation time in the list', 'Each item carries created_at.', { epic: 'SAMPLE-E2', risk: 'high' }],
      ['SAMPLE-95', 'The task list pages by 50', 'The list answer pages by 50 items.', { epic: 'SAMPLE-E2', variant: 'after' }],
      ['SAMPLE-96', 'The frontend has a typecheck script', 'npm run typecheck checks the frontend types.', { epic: 'SAMPLE-E2', variant: 'scripts' }],
      ['SAMPLE-101', 'The health check names its version', 'GET /api/health carries the app version.', {}],
      ['SAMPLE-102', 'The task list says how many are done', 'The list answer carries the done count.', {}],
    ],
  },
  r4: {
    epics: { 'SAMPLE-E3': 'Task list for two' },
    tickets: [
      ['SAMPLE-97', 'The task list names its owner', 'The list answer carries the owner name.', { epic: 'SAMPLE-E3' }],
      ['SAMPLE-98', 'The task list says when it was read', 'The list answer carries read_at.', { epic: 'SAMPLE-E3' }],
      ['SAMPLE-99', 'The task list says how many there are', 'The list answer carries the total.', { epic: 'SAMPLE-E3' }],
      ['SAMPLE-103', 'A task says who made it', 'Each item carries created_by.', {}],
      ['SAMPLE-104', 'A task says its position', 'Each item carries its position.', {}],
    ],
  },
  r5: {
    epics: { 'SAMPLE-E5': 'Task list, stale red team' },
    tickets: [
      ['SAMPLE-111', 'The task list carries an etag', 'The list answer carries an etag.', { epic: 'SAMPLE-E5' }],
      ['SAMPLE-112', 'The task list says its version', 'The list answer carries a version.', { epic: 'SAMPLE-E5' }],
      ['SAMPLE-113', 'The task list says if it is empty', 'The list answer carries empty.', { epic: 'SAMPLE-E5' }],
    ],
  },
  // R1's second half of the day (55-40): the same shape as r5, run with the clock 12 hours on.
  r1b: {
    epics: { 'SAMPLE-E6': 'Task list, the other half of the day' },
    tickets: [
      ['SAMPLE-131', 'The task list says its locale', 'The list answer carries a locale.', { epic: 'SAMPLE-E6' }],
      ['SAMPLE-132', 'The task list says its time zone', 'The list answer carries a time zone.', { epic: 'SAMPLE-E6' }],
      ['SAMPLE-133', 'The task list says its server time', 'The list answer carries the server time.', { epic: 'SAMPLE-E6' }],
    ],
  },
  // …and its pair at the hour it is, to compare with (55-40).
  r1c: {
    epics: { 'SAMPLE-E7': 'Task list, the hour it is' },
    tickets: [
      ['SAMPLE-141', 'The task list says its region', 'The list answer carries a region.', { epic: 'SAMPLE-E7' }],
      ['SAMPLE-142', 'The task list says its build', 'The list answer carries a build.', { epic: 'SAMPLE-E7' }],
      ['SAMPLE-143', 'The task list says its node', 'The list answer carries a node.', { epic: 'SAMPLE-E7' }],
    ],
  },
  r6: {
    epics: { 'SAMPLE-E4': 'Task list from the session' },
    tickets: [
      ['SAMPLE-121', 'The task list says how many are overdue', 'The list answer carries the overdue count.', { epic: 'SAMPLE-E4' }],
      ['SAMPLE-122', 'The task list says its oldest open task', 'The list answer names the oldest open task.', { epic: 'SAMPLE-E4' }],
    ],
  },
};

export const n = (id) => id.replace(/^SAMPLE-/, '');
const slug = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 60);
export const testPath = (id) => `backend/tests/Feature/R55Sample${n(id)}Test.php`;
export const testName = (id, title) => `test_ac_sample_${n(id)}_1_${slug(title)}`;
export const marker = (id) => `// r55: ${id}`;

export function storyDoc(id, title, what, { epic = null, risk = 'normal' } = {}) {
  return fm({ id, ...BASE, risk, after: '[]', ...(epic ? { epic } : {}), verify: `"GET /api/tasks shows it: ${title.toLowerCase()}."`, files_likely: `[${C}]` }) + `# ${title}

## Description

${what}

## Acceptance criteria

- AC-${id}.1: ${title}
  - Given a signed-in user
  - When the request is made
  - Then the answer holds what the title says

## Boundaries

Not applicable — a small change for the 55 rehearsal.

## References

Not applicable — written by hand for the 55 rehearsal.

## Notes

Not applicable — no notes.
`;
}

export function epicDoc(id, title) {
  return `${fm({ id, type: 'epic', branches: 'epic', release: 'per-ticket' })}# ${title}\n\nSmall changes to the task API, landed on one epic branch (unit 55 rehearsal).\n`;
}

// The stand-in plan (Kai's plan step): the body; MIRAI adds the front matter.
export function planBody(id, title, { variant = 'red' } = {}) {
  const kind = variant === 'after' ? 'after: the count is glue over the existing query' : 'red';
  const scripts = variant === 'scripts';
  return `# The plan for this ticket

<!-- frozen:start -->
## Intent

**Problem:** ${title} is not true today: the task list answer doesn't carry it.

**Approach:** Add it in \`TaskController::index\`, the one place the list answer is built, and pin it with one feature test.

## Boundaries

- Always: only the signed-in user's own tasks are returned, as today.
- Never: no change to the auth rules, or to how a task is created, edited or deleted.${scripts ? '' : ' No new package.'}

## Edge cases

| Case | Input or state | Expected | On error |
|---|---|---|---|
| Signed in | a user with tasks | the answer holds it | no error expected |
| Not signed in | no user | 401, as today | unchanged |
<!-- frozen:end -->

## Code map

| Path | Symbols | Change |
|---|---|---|
| \`${C}\` | \`index\` | change |
| \`${testPath(id)}\` | none | add |${scripts ? '\n| `frontend/package.json` | `scripts` | change |' : ''}

## Tasks

- [ ] \`${testPath(id)}\`: ${kind === 'red' ? 'red test' : 'test'} \`${testName(id, title)}\`. It checks that \`index\` builds the answer with it.
- [ ] \`${C}\`: \`index\` adds it to the answer.${scripts ? '\n- [ ] `frontend/package.json`: a `typecheck` script, `tsc --noEmit`.' : ''}

## Test list

| Test | Test ID | Symbol | AC | Level | Kind |
|---|---|---|---|---|---|
| ${title} | \`${testPath(id)}::${testName(id, title)}\` | \`index\` | AC-${id}.1 | unit | ${kind} |

## QA needs

| AC | Needs | A command like |
|---|---|---|
| none | | |

## Declared changes

| Kind | Item | Why |
|---|---|---|
| none | | |

## Verification

- \`mcp__mirai__run_tests\` level unit on \`backend/tests/Feature\`: the new test and all existing tests pass.

## Design notes

- A stand-in plan for the unit 55 rehearsal: the change is one line in \`index\`.

## Implementation log

## Change log

## Review triage log
`;
}

// The stand-in red test: a real PHPUnit test, red until the ticket's line is in the controller.
export function redTest(id, title) {
  return `<?php

namespace Tests\\Feature;

use Tests\\TestCase;

class R55Sample${n(id)}Test extends TestCase
{
    public function ${testName(id, title)}(): void
    {
        $this->assertStringContainsString('${marker(id)}', file_get_contents(app_path('Http/Controllers/TaskController.php')));
    }
}
`;
}

export const allTickets = () => Object.values(SCENARIOS).flatMap((s) => s.tickets);
export const ticketOf = (id) => allTickets().find((t) => t[0] === id) ?? null;
