// Unit 56's rehearsal tickets (copied from 55's; the folder and test names keep 55's r55 prefix, so
// 55's stand-in steps work unchanged), one set per scenario, and what the stand-in agents write for each:
// the plan (Kai's plan step), the red test (Kai's red half) and the code (Kai's green half). A
// stand-in ticket's test is a real PHPUnit test that fails until its line is in TaskController.php,
// so a real ticket's real test run on top of them passes too.
export const C = 'backend/app/Http/Controllers/TaskController.php';

const fm = (o) => `---\n${Object.entries(o).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n`;
const BASE = { type: 'story', template: 'story@v3', repo: '"."', size: 'S', covers_fr: '[]', covers_ac: '[]', governed_by: '[]', e2e: 'false', ticket_type: 'Story', priority: 'normal', tests: 'required', tdd: 'auto' };

// A scenario's tickets: [id, title, what, { epic, risk, variant }]. variant: 'red' (default, one red
// row), 'after' (F104: only an after row), 'scripts' (F14: a package.json scripts change).
export const SCENARIOS = {
  // The spike spike/agents-in-container: one lone ticket, every launch real, in a container.
  box: { epics: {}, tickets: [['SAMPLE-181', 'The task list says how many are open', 'The list answer carries the open count.', {}]] },
  r1: {
    epics: { 'SAMPLE-E1': 'Task list counts' },
    tickets: [
      ['SAMPLE-91', 'The task list sorts open tasks first', 'Open tasks come before done ones in the list.', { epic: 'SAMPLE-E1' }],
      ['SAMPLE-92', 'The task list caps titles at 120 characters', 'A longer title is cut with an ellipsis in the list.', { epic: 'SAMPLE-E1' }],
      ['SAMPLE-93', 'The task list says how many are open', 'The list answer carries the open count.', { epic: 'SAMPLE-E1', risk: 'high' }],
      // Unit 56 R2: two lone tickets, one merged after a hand edit, one handed back (--rex-only).
      ['SAMPLE-105', 'The health check says its uptime', 'GET /api/health carries the uptime in seconds.', {}],
      ['SAMPLE-106', 'The task list says how many are archived', 'The list answer carries the archived count.', {}],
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
  // Unit 56 R4: laptop A's epic and laptop B's, both changing TaskController.php.
  r56r4a: {
    epics: { 'SAMPLE-E8': 'Task list, laptop A' },
    tickets: [
      ['SAMPLE-171', 'The task list says its owner id', 'The list answer carries the owner id.', { epic: 'SAMPLE-E8' }],
      ['SAMPLE-172', 'The task list says its page size', 'The list answer carries the page size.', { epic: 'SAMPLE-E8' }],
    ],
  },
  r56r4b: {
    epics: { 'SAMPLE-E9': 'Task list, laptop B' },
    tickets: [
      ['SAMPLE-173', 'The task list says its sort order', 'The list answer carries the sort order.', { epic: 'SAMPLE-E9' }],
      ['SAMPLE-174', 'The task list says its filter', 'The list answer carries the filter.', { epic: 'SAMPLE-E9' }],
    ],
  },
  // Unit 56 R2, second try: a lone ticket handed over, finished by hand, handed back --rex-only.
  r56r2b: {
    epics: {},
    tickets: [
      ['SAMPLE-107', 'The task list says how many are shared', 'The list answer carries the shared count.', {}],
    ],
  },
  // Unit 56 R7, as run: the same plan, on a ticket without `e2e: true`, so no e2e step launches
  // (it would be a real launch: Ivy has no stand-in); the spec under e2e_paths comes with the code,
  // and review-mr takes it by 56-37's fallback (no E2E record names a commit: any file under
  // e2e_paths on a plan with an e2e row).
  r56r7b: {
    epics: {},
    tickets: [
      ['SAMPLE-162', 'The task list says how many are starred', 'The list answer carries the starred count.', { variant: 'f26', noE2e: true }],
    ],
  },
  // Unit 56 R7, F26 alone (162 showed Kai may not write under e2e_paths, a protected path: only
  // Ivy's step does, and Ivy has no stand-in): the plan's F26 strings, a file outside its Code map
  // and a beyond_plan line; no e2e row.
  r56r7c: {
    epics: {},
    tickets: [
      ['SAMPLE-163', 'The task list says how many are muted', 'The list answer carries the muted count.', { variant: 'f26', noE2e: true, noE2eRow: true }],
    ],
  },
  // Unit 56 R6: one lone ticket, its build launch real (Sonnet).
  r56r6: {
    epics: {},
    tickets: [
      ['SAMPLE-151', 'The health check says its name', 'GET /api/health carries the app name.', {}],
    ],
  },
  // Unit 56 R7 (F26, F107): a plan with F26's strings and an e2e row; the green half also writes a
  // spec under e2e_paths and reports a change beyond the plan.
  r56r7: {
    epics: {},
    tickets: [
      ['SAMPLE-161', 'The task list says how many are pinned', 'The list answer carries the pinned count.', { variant: 'f26' }],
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

// Unit 56 R7 (F26): a task line with code spans next to punctuation, longer than the MR's line.
export const F26_TASK = 'The storybook packages (`@storybook/addon-docs`, `@storybook/addon-themes`; both pinned) stay as they are, and the list view keeps `MemoryRouter`, `Tooltip` and the counts that would fail without the line in `TaskController::index`, which the feature test pins, as the ticket says in its description and acceptance criteria, word for word, so nothing in the MR is cut in the middle of a word.';
export const F26_BEYOND = 'Renamed the `pinnedCount` helper (`app/Support/Counts.php`) to match the list, which the plan did not list.';
export const e2ePath = (id) => `e2e/tests/r56-${n(id)}.spec.ts`;
export const n = (id) => id.replace(/^SAMPLE-/, '');
const slug = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 60);
export const testPath = (id) => `backend/tests/Feature/R55Sample${n(id)}Test.php`;
export const testName = (id, title) => `test_ac_sample_${n(id)}_1_${slug(title)}`;
export const marker = (id) => `// r55: ${id}`;

export function storyDoc(id, title, what, { epic = null, risk = 'normal', variant = 'red', noE2e = false } = {}) {
  return fm({ id, ...BASE, ...(variant === 'f26' && !noE2e ? { e2e: 'true' } : {}), risk, after: '[]', ...(epic ? { epic } : {}), verify: `"GET /api/tasks shows it: ${title.toLowerCase()}."`, files_likely: `[${C}]` }) + `# ${title}

## Description

${what}

## Acceptance criteria

- AC-${id}.1: ${title}
  - Given a signed-in user
  - When the request is made
  - Then the answer holds what the title says

## Boundaries

Not applicable — a small change for the 56 rehearsal.

## References

Not applicable — written by hand for the 56 rehearsal.

## Notes

Not applicable — no notes.
`;
}

export function epicDoc(id, title) {
  return `${fm({ id, type: 'epic', branches: 'epic', release: 'per-ticket' })}# ${title}\n\nSmall changes to the task API, landed on one epic branch (unit 55 rehearsal).\n`;
}

// The stand-in plan (Kai's plan step): the body; MIRAI adds the front matter.
export function planBody(id, title, { variant = 'red', noE2eRow = false } = {}) {
  const kind = variant === 'after' ? 'after: the count is glue over the existing query' : 'red';
  const scripts = variant === 'scripts';
  const f26 = variant === 'f26';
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
- [ ] \`${C}\`: \`index\` adds it to the answer.${scripts ? '\n- [ ] `frontend/package.json`: a `typecheck` script, `tsc --noEmit`.' : ''}${f26 ? `\n- [ ] ${F26_TASK}` : ''}

## Test list

| Test | Test ID | Symbol | AC | Level | Kind |
|---|---|---|---|---|---|
| ${title} | \`${testPath(id)}::${testName(id, title)}\` | \`index\` | AC-${id}.1 | unit | ${kind} |${f26 && !noE2eRow ? `\n| The list shows the pinned count | \`${e2ePath(id)}\` | J-1 | AC-${id}.1 | e2e | e2e |` : ''}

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
