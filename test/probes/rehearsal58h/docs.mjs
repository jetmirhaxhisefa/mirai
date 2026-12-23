// The Thudos-sized epic for 58h's rehearsal, as files: { path: text }. Synthetic, realistic content
// for the sample app (a "teams and roles" initiative for the task list), never Thudos's text: Thudos's
// shape only (BKT-61: 29 documents in the initiative folder, 7+ ADRs, 10 context files). Pure: no
// file is written here (seed.mjs writes them; its --dry-run writes them into a scratch repo).
//
//   docs/mirai/team-roles/      29 documents: brief, interview, PRD, research questions, research,
//                               design decisions, HLD, LLD, the epic, 11 research notes, 8 design
//                               notes, the ticket notes; and tickets/ with the epic's 2 tickets
//   docs/decisions/             14 accepted ADRs (ADR-0001…ADR-0014), all named by HIGH's governed_by
//   .mirai/context/             4 more conventions files (prep wrote business, journeys, agents-local
//                               and the backend and frontend conventions; setup.mjs's verify-app
//                               writes the feature map): 10 context files
import { EPIC, FORCED, HIGH, INITIATIVE, SIZE } from './config.mjs';

const pad = (n, w = 2) => String(n).padStart(w, '0');
const fm = (o) => `---\n${Object.entries(o).map(([k, v]) => `${k}: ${Array.isArray(v) ? `[${v.join(', ')}]` : v}`).join('\n')}\n---\n`;

// A deterministic pick (mulberry32 on the doc's name), so the set is the same on every run.
function rng(seed) {
  let a = 0;
  for (const c of String(seed)) a = (Math.imul(a ^ c.charCodeAt(0), 2654435761) >>> 0);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The domain: what a team, a role and a shared task are in this app, in plain sentences.
const ACTORS = ['a team owner', 'a team lead', 'an editor', 'a viewer', 'a member who left the team', 'an invited person who has not accepted yet', 'an admin of the workspace', 'a person outside the team'];
const ACTIONS = ['reopens a done task', 'renames a shared task', 'marks a shared task done', 'deletes a task the team shares', 'invites a new member', 'changes a member\'s role', 'removes a member', 'opens the team\'s task list', 'reads the audit log', 'transfers a task to another team'];
const OUTCOMES = ['the API answers 403 and the task stays as it was', 'the change is saved and the list shows it at once', 'the audit log gets one line naming who did it and when', 'the person sees "You can\'t change this task" and nothing is saved', 'the task keeps its owner and its history', 'the response lists only the tasks the person may see', 'the member\'s open tasks move to the team owner', 'the invitation expires after seven days'];
const REASONS = ['because a viewer must never change a shared task', 'because the policy is the only place that decides who may change a task', 'because support needs to answer "who changed this?" from the log alone', 'because a member who left must lose access the moment they leave', 'because the task list is read far more often than it is written', 'because the owner stays accountable for every task in the team', 'because the mobile app caches roles for at most five minutes', 'because the first release keeps the database change additive'];
const RISKS = ['a policy check missed on one endpoint exposes another team\'s tasks', 'a role cached too long lets a removed member keep editing', 'an audit line written outside the transaction is lost on a rollback', 'a reopen without a check lets anyone undo a teammate\'s work', 'a migration that locks the tasks table stops writes for minutes', 'an invitation link that never expires can be forwarded', 'two leads changing one role at once leave it in the wrong state'];
const COMPONENTS = ['TaskPolicy', 'TaskController', 'TeamController', 'the Task model', 'the Team model', 'the Membership model', 'the audit log writer', 'the invitation mailer', 'the role cache', 'the task list page', 'the team settings page'];

function sentence(r) {
  const pick = (xs) => xs[Math.floor(r() * xs.length)];
  switch (Math.floor(r() * 5)) {
    case 0: return `When ${pick(ACTORS)} ${pick(ACTIONS)}, ${pick(OUTCOMES)}.`;
    case 1: return `${pick(COMPONENTS)} owns this rule, ${pick(REASONS)}.`;
    case 2: return `The risk here is that ${pick(RISKS)}; the plan keeps one check per endpoint and one test per check.`;
    case 3: return `For ${pick(ACTORS)}, ${pick(OUTCOMES)}, ${pick(REASONS)}.`;
    default: return `${pick(COMPONENTS)} and ${pick(COMPONENTS)} change together here: when ${pick(ACTORS)} ${pick(ACTIONS)}, ${pick(OUTCOMES)}.`;
  }
}
const paragraph = (r, n = 5) => Array.from({ length: n }, () => sentence(r)).join(' ');
// Sections of prose up to about `kib` KiB: headings from `heads`, paragraphs and short lists.
function prose(name, heads, kib) {
  const r = rng(name);
  const out = [];
  let i = 0;
  while (out.join('\n').length < kib * 1024) {
    const h = heads[i % heads.length];
    out.push(`### ${h}${i >= heads.length ? ` (${Math.floor(i / heads.length) + 1})` : ''}`, '', paragraph(r, 4 + Math.floor(r() * 4)), '', ...Array.from({ length: 3 }, () => `- ${sentence(r)}`), '');
    i += 1;
  }
  return out.join('\n');
}

const CREATED = '"2026-12-10"';
const COMMON = { owner: 'mirai-product-manager', created: CREATED };

// The PRD's requirements: FR-1…FR-10, each with its ACs. HIGH covers FR-3; FORCED covers FR-4.
const FRS = [
  ['FR-1', 'A team has an owner, leads, editors and viewers', ['Given a new team, when its creator opens it, then they are its owner.', 'Given a team, when its owner adds Ana as a viewer, then Ana sees the team\'s tasks and can\'t change them.']],
  ['FR-2', 'Only an owner or a lead changes a member\'s role', ['Given Ben is an editor, when he changes Ana\'s role, then the API answers 403.', 'Given Cleo is a lead, when she makes Ana an editor, then Ana can change the team\'s tasks.']],
  ['FR-3', 'The task\'s owner can reopen a done task; nobody else can', ['Given Ana owns a done task, when she reopens it, then it is open again.', 'Given Ben doesn\'t own Ana\'s done task, when he reopens it, then the API answers 403 and the task stays done.', 'Given Ana owns an open task, when she reopens it, then it stays open and nothing else changes.']],
  ['FR-4', 'Every reopen is written to the task\'s history', ['Given Ana reopens her task, when anyone with access opens its history, then it says "Reopened by Ana" with the time.']],
  ['FR-5', 'A member who leaves loses access at once', ['Given Ana leaves the team, when she opens its task list, then she sees none of its tasks.']],
  ['FR-6', 'An invitation expires after seven days', ['Given an invitation sent on 2027-01-01, when it is opened on 2027-01-09, then it says it has expired.']],
  ['FR-7', 'Viewers never see the invite button', ['Given Ana is a viewer, when she opens the team page, then it shows no invite button.']],
  ['FR-8', 'The audit log names who did what and when', ['Given any change to a shared task, when the owner reads the audit log, then it lists the person, the change and the time.']],
  ['FR-9', 'A person outside the team sees nothing of it', ['Given Dan isn\'t in the team, when he asks for one of its tasks, then the API answers 404.']],
  ['FR-10', 'Tasks without a team behave as today', ['Given a task with no team, when its owner opens the list, then it shows and sorts as before.']],
];

function prd() {
  const frs = FRS.map(([id, title, acs]) => [`- ${id}: ${title}.`, ...acs.map((a, i) => `  - AC-${id}.${i + 1}: ${a}`)].join('\n')).join('\n');
  return `${fm({ id: `${INITIATIVE}-prd`, type: 'prd', template: 'prd@v1', track: 'full', variant: 'full', ...COMMON, upstream: [`${INITIATIVE}-brief`] })}# Teams and roles for the task list

## Summary for approval

### The ask

Approve the requirements for teams and roles, so that a team shares its tasks and only the right people change them.

### Why

People share tasks by sending screenshots today. Teams let them share one list; roles decide who may change what.

### What changes

- A team has an owner, leads, editors and viewers (FR-1, FR-2).
- Done tasks can be reopened by their owner only, and every reopen is in the task's history (FR-3, FR-4).
- Leavers lose access at once; invitations expire (FR-5, FR-6, FR-7).
- Every change to a shared task is in the audit log (FR-8).

### Decisions for you

1. Reopening is the owner's alone in this release. Recommendation: keep it so; a lead's override is a later request.

### Not in this

- Nested teams, guest links and per-task permissions (NG-1, NG-2, NG-3).

## User journeys

${prose('prd-journeys', ['Ana shares her list with her team', 'Ben joins as a viewer', 'Cleo reopens a task she closed too early'], 6)}

## Functional requirements

### Capabilities

${frs}

## Non-functional requirements

- NFR-1: A role change applies to every request within five minutes.
- NFR-2: The task list answers in under 300 ms for a team of 200 tasks.

## Non-goals

- NG-1: Nested teams.
- NG-2: Guest links.
- NG-3: Per-task permissions.

## Assumptions

${prose('prd-assumptions', ['Roles', 'Data'], 3)}

## Open questions

None.

## Glossary

${prose('prd-glossary', ['Terms'], 2)}
`;
}

function epicDoc() {
  return `${fm({ id: EPIC, type: 'epic', template: 'epic@v4', track: 'full', release: 'per-ticket', branches: 'epic', owner: 'mirai-ticket-planner', created: CREATED, upstream: [`${INITIATIVE}-prd`] })}# Teams and roles, the first slice: reopening done tasks

PRD: [Teams and roles for the task list](prd.md)

## Summary for approval

### The ask

Approve these two tickets: a task's owner can reopen a done task, and every reopen is in the task's history.

### Why

Reopening is the first change where who may do it matters, so it comes first and carries the policy pattern the later tickets follow.

### What changes

- The owner of a done task can reopen it; anyone else is refused (${HIGH}; FR-3).
- Every reopen is written to the task's history (${FORCED}; FR-4).

### Decisions for you

1. ${HIGH} is high risk: a missed check lets anyone undo a teammate's work. Its plan always comes to you.

### Not in this

- Roles, invitations and the audit log: later epics of the PRD (FR-1, FR-2, FR-5…FR-9).

## Order

${HIGH} first: it adds the reopen and its policy check. ${FORCED} after it: it writes the history line the reopen produces.

## Release

The release mode is \`per-ticket\`: each ticket goes live once you merge the epic.

## Not in this epic

- FR-1, FR-2 and FR-5…FR-10: later epics.

## Tickets

| Key | Title | Type | Size | Risk | Priority | Order | Blocks | After | FRs | ACs | ADRs |
|---|---|---|---|---|---|---|---|---|---|---|---|
| [${HIGH}](tickets/${HIGH}.md) | The task's owner can reopen a done task; nobody else can | Story | S | high | normal | 1 | 1 | — | FR-3 | AC-FR-3.1, AC-FR-3.2, AC-FR-3.3 | ${ADR_IDS.join(', ')} |
| [${FORCED}](tickets/${FORCED}.md) | Every reopen is written to the task's history | Story | S | normal | normal | 2 | 0 | ${HIGH} | FR-4 | AC-FR-4.1 | — |

## Coverage

| ID | Group | Tickets |
|---|---|---|
| FR-3 | Capabilities | ${HIGH} |
| AC-FR-3.1 | Capabilities | ${HIGH} |
| AC-FR-3.2 | Capabilities | ${HIGH} |
| AC-FR-3.3 | Capabilities | ${HIGH} |
| FR-4 | Capabilities | ${FORCED} |
| AC-FR-4.1 | Capabilities | ${FORCED} |

## Design decisions

${ADR_IDS.map((id) => `- ${id}`).join('\n')}

## New critical journeys

Not applicable: reopening changes no screen a critical journey passes through.
`;
}

export const ADR_IDS = Array.from({ length: SIZE.adrs }, (_, i) => `ADR-${pad(i + 1, 4)}`);
const ADR_TITLES = ['Decide who may change a task in TaskPolicy only', 'Keep roles in a memberships table', 'Write audit lines in the same transaction', 'Cache roles for at most five minutes', 'Answer 404, not 403, to people outside the team', 'Use additive migrations for the first release', 'Expire invitations after seven days', 'Keep task history as append-only rows', 'Name API errors with one sentence the UI shows', 'Test every policy check through the API', 'Keep the task list query to one join', 'Move a leaver\'s open tasks to the team owner', 'Keep task routes in one auth group', 'Store every time in UTC'];
const COMPONENT_OF = ['task-policy', 'memberships', 'audit-log', 'role-cache', 'task-api', 'migrations', 'invitations', 'task-history', 'api-errors', 'policy-tests', 'task-list', 'memberships', 'task-api', 'task-history'];

function adr(n) {
  const id = ADR_IDS[n - 1];
  const title = ADR_TITLES[n - 1];
  const r = rng(id);
  return `${fm({ id, type: 'adr', template: 'adr@v1', status: 'accepted', upstream: [`${INITIATIVE}-prd`], date: '"2026-12-08"', decision_makers: ['the team lead', 'the architect'], confidence: 'high', gate: ['hard-to-reverse'], initiative: INITIATIVE, components: [COMPONENT_OF[n - 1]], owner: 'mirai-architect', created: '"2026-12-08"' })}# ${title}

PRD: [Teams and roles for the task list](../mirai/${INITIATIVE}/prd.md)

## Summary

In the context of shared team tasks, facing ${RISKS[n % RISKS.length]}, we decided to ${title.charAt(0).toLowerCase()}${title.slice(1)} to achieve one place to check and test, accepting a little more code in that place.

## Context and problem

${paragraph(r, 6)}

${paragraph(r, 5)}

## Options considered

### ${title}

- Good, because ${REASONS[n % REASONS.length].replace(/^because /, '')}.
- Bad, because every new endpoint must remember it, and the review checks that it does.

### Leave it to each controller

- Good, because nothing new is needed.
- Bad, because ${RISKS[(n + 2) % RISKS.length]}.

### Do nothing

- Good, because it costs nothing now.
- Bad, because the first shared task makes the gap visible to users.

## Decision

We chose to ${title.charAt(0).toLowerCase()}${title.slice(1)}. ${paragraph(r, 3)}

## Consequences

- Good, because one place answers the question, and one test proves it.
- Bad, because ${RISKS[(n + 4) % RISKS.length]} if the rule is skipped.
- Neutral, because tasks without a team behave as today.

${prose(`${id}-detail`, ['Details', 'Examples'], 3)}

## Confirmation

review: each change to ${COMPONENT_OF[n - 1]} follows this decision; the review cites ${id} when it doesn't.

## Revisit when

- The app gets nested teams or per-task permissions.
`;
}

const RESEARCH = ['permission models', 'role caching', 'audit trails', 'invitation flows', 'reopen semantics', 'policy testing', 'migration safety', 'API error wording', 'query performance', 'leaver handling', 'competitor review'];
const NOTES = ['policy placement', 'membership schema', 'history rows', 'cache invalidation', 'error responses', 'controller shape', 'frontend states', 'rollout'];

// The research template's shape: "### Q-n: <a question>?" with options, a pick and sources [S-n].
function answers(name, topics, kib) {
  const r = rng(name);
  const out = [];
  let i = 0;
  while (out.join('\n').length < kib * 1024) {
    const t = topics[i % topics.length];
    const q = i + 1;
    out.push(`### Q-${q}: How should ${t} work for ${ACTORS[Math.floor(r() * ACTORS.length)]} when ${ACTIONS[Math.floor(r() * ACTIONS.length)].replace(/s /, ' ')}s?`, '',
      `- **Option A:** ${sentence(r)} [S-1]`, `- **Option B:** ${sentence(r)} [S-2]`, `- **Pick:** A, ${REASONS[Math.floor(r() * REASONS.length)]}. [S-1]`,
      `- **Runner-up:** B, when the team is small and roles rarely change. [S-2]`, `- **Against the pick:** ${RISKS[Math.floor(r() * RISKS.length)]}. [S-1]`, '', paragraph(r, 3), '');
    i += 1;
  }
  return out.join('\n');
}
const SOURCES = `## Sources

- **S-1:** [Authorization - Laravel 12.x](https://laravel.com/docs/12.x/authorization) — accessed 2026-12-09 — "policies are classes that organize authorization logic"
- **S-2:** [The sample app's TaskController](backend/app/Http/Controllers/TaskController.php) — read 2026-12-09 — "Gate::authorize('update', $task)"

## Sources consulted

- The sample app's tests in backend/tests/Feature.

## Suspicious pages

None.
`;

function research(topic, i) {
  const slug = topic.toLowerCase().replace(/\s+/g, '-');
  return [`docs/mirai/${INITIATIVE}/research-${slug}.md`, `${fm({ id: `${INITIATIVE}-research-${slug}`, type: 'research', template: 'research@v1', owner: 'arlo', created: CREATED, initiative: INITIATIVE, questions: 'research-questions.md' })}# Research note ${i + 1}: ${topic}

## Answers

${answers(`research-${slug}`, [topic], 14 + (i % 4) * 4)}
${SOURCES}`];
}

function designNote(topic, i) {
  const slug = topic.toLowerCase().replace(/\s+/g, '-');
  return [`docs/mirai/${INITIATIVE}/design-notes-${slug}.md`, `${fm({ id: `${INITIATIVE}-design-notes-${slug}`, type: 'design-notes', template: 'design-notes@v1', owner: 'mirai-architect', created: CREATED, hld: 'hld.md', round: 1 })}# Design notes: ${topic}

## Notes

${prose(`notes-${slug}`, [`${topic}: the question`, 'The options we weighed', 'Where we landed'], 10 + (i % 3) * 5)}
`];
}

export function ticketDoc(id) {
  if (id === HIGH) {
    return `${fm({ id: HIGH, type: 'story', template: 'story@v3', repo: '"."', risk: 'high', size: 'S', verify: '"Log in as the demo user, mark a task done, reopen it through the API: it is open again; as the second user, reopening it is refused."', covers_fr: ['FR-3'], covers_ac: ['AC-FR-3.1', 'AC-FR-3.2', 'AC-FR-3.3'], governed_by: ADR_IDS, epic: EPIC, files_likely: ['backend/app/Http/Controllers/TaskController.php', 'backend/routes/api.php', 'backend/app/Models/Task.php'], e2e: 'false', ticket_type: 'Story', priority: 'normal', order: 1, tests: 'required', tdd: 'auto' })}# The task's owner can reopen a done task; nobody else can

## Description

A person who marked a task done too early can reopen it: \`PATCH /api/tasks/{task}/reopen\` makes a done
task open again. Only the task's owner may do it: the check goes through the task policy
(\`Gate::authorize('update', $task)\`), as every other change to a task does. Anyone else gets 403 and
the task stays done. Reopening an open task changes nothing. API only: no screen changes in this ticket.

## Acceptance criteria

- AC-${HIGH}.1: The owner reopens a done task
  - Given the demo user owns a task that is done
  - When they send PATCH /api/tasks/{task}/reopen
  - Then the answer is 200 with the task, and the task is open (done is false)
- AC-${HIGH}.2: Someone else is refused
  - Given the demo user owns a task that is done
  - When the second user sends PATCH /api/tasks/{task}/reopen
  - Then the answer is 403, and the task is still done
- AC-${HIGH}.3: Reopening an open task changes nothing
  - Given the demo user owns a task that is open
  - When they send PATCH /api/tasks/{task}/reopen
  - Then the answer is 200, and the task is open, with the same title

These deliver AC-FR-3.1, AC-FR-3.2 and AC-FR-3.3 from the PRD.

## Boundaries

- Must not change: how a task is marked done (PATCH /api/tasks/{task}), the task list, or any screen.

## References

- The PRD: FR-3. The ADRs: ${ADR_IDS.join(', ')} (ADR-0001: the policy decides; ADR-0010: every check tested through the API).

## Notes

- Decision: reopen is the owner's alone in this release (the PRD's decision 1).
`;
  }
  return `${fm({ id: FORCED, type: 'story', template: 'story@v3', repo: '"."', risk: 'normal', size: 'S', verify: '"Reopen a task, then read its history: it says Reopened with the time."', covers_fr: ['FR-4'], covers_ac: ['AC-FR-4.1'], governed_by: [], after: [HIGH], epic: EPIC, files_likely: ['backend/app/Http/Controllers/TaskController.php'], e2e: 'false', ticket_type: 'Story', priority: 'normal', order: 2, tests: 'required', tdd: 'auto' })}# Every reopen is written to the task's history

## Description

When a task is reopened, the task's answer carries \`reopened_at\`, the time of its last reopen, so the
history can say "Reopened" with the time. API only.

## Acceptance criteria

- AC-${FORCED}.1: A reopen is dated
  - Given the demo user owns a task that is done
  - When they reopen it
  - Then the task's answer carries reopened_at, the time of the reopen

These deliver AC-FR-4.1 from the PRD.

## Boundaries

- Must not change: the reopen's own rules (${HIGH}).

## References

- The PRD: FR-4.
`;
}

// The edit setup.mjs makes to FORCED after your approval (as a product owner tweaking an AC on the
// integration branch without approving it again): its plan step is then refused before any launch.
export function forcedEdit(text) {
  const out = String(text).replace('  - Then the task\'s answer carries reopened_at, the time of the reopen', '  - Then the task\'s answer carries reopened_at, the time of the reopen, in UTC');
  if (out === text) throw new Error(`${FORCED}'s file doesn't have the line the forced edit changes`);
  return out;
}

// The 4 conventions files added to prep's 5 context files (business, journeys, agents-local and the
// backend and frontend conventions) and setup's feature map: 10 in all, as Thudos's. Each is a valid conventions file
// (judgment rules only: no "enforced by" check the sample app may lack).
const CONVENTION_SETS = {
  api: [['An endpoint answers errors as JSON with one "message" sentence the UI can show', '`TaskController::store` answers 422 with "The title field is required."'], ['A route that changes a task sits inside the auth:sanctum group', 'every task route in `routes/api.php` is in that group.'], ['A new endpoint gets a feature test that calls it over HTTP', '`TaskApiTest` calls `PATCH /api/tasks/{task}`.']],
  authorization: [['Every change to a task is authorized through TaskPolicy, never by comparing IDs in a controller', '`destroy` calls `Gate::authorize(\'update\', $task)` first.'], ['A refused change answers 403 and leaves the task untouched', 'another user\'s delete answers 403.'], ['A test of a refusal logs in as a second, real user', 'the second user from the seed.']],
  testing: [['A feature test uses RefreshDatabase and a factory, never fixed IDs', '`Task::factory()->for($user)`.'], ['A test name says the behaviour it proves', '`test_owner_can_reopen_a_done_task`.'], ['A test that fails on purpose stays as it is', '`KnownFailureSeedTest`.']],
  history: [['A history line is written in the same transaction as the change it records', 'the reopen and its line commit together.'], ['A history line names who, what and when, and is never edited', '"Reopened by Ana at 09:14".'], ['Times are stored in UTC and shown in the person\'s zone', '`reopened_at` is UTC.']],
};

function conventions(service, rules) {
  return `${fm({ id: `sample-app-conventions-${service}`, type: 'conventions', template: 'conventions@v1', service, owner: 'product-owner', updated: '"2026-12-10"' })}# Conventions: ${service}

## Rules

${rules.map(([rule, ex]) => `- ${rule} (judgment).\n  Example: ${ex}`).join('\n')}
`;
}

// The project's root conventions (a real project has them; every lens but the blind hunter gets
// them, as the conventions rank).
const ROOT = {
  'CONTRIBUTING.md': `# Contributing\n\n${prose('contributing', ['Branches and commits', 'Reviews', 'Tests', 'Releases'], 6)}`,
  'CONVENTIONS.md': `# Conventions\n\n${prose('conventions-root', ['Backend', 'Frontend', 'API', 'Data'], 8)}`,
};

// The core 9 documents, then the notes, up to SIZE.documents in the folder (tickets/ not counted).
export function seedFiles() {
  const dir = `docs/mirai/${INITIATIVE}`;
  const files = {
    [`${dir}/brief.md`]: `${fm({ id: `${INITIATIVE}-brief`, type: 'brief', template: 'brief@v1', track: 'full', ...COMMON, upstream: [] })}# Teams and roles: the brief\n\n## Summary for approval\n\n### The ask\n\nApprove the brief for teams and roles.\n\n${prose('brief', ['The problem', 'Who has it', 'What success looks like', 'What we leave out'], 10)}`,
    [`${dir}/interview.md`]: `${fm({ id: `${INITIATIVE}-interview`, type: 'interview', template: 'interview@v2', state: 'confirmed', ...COMMON })}# Interview: teams and roles\n\n${prose('interview', ['What you asked for', 'What you said about roles', 'What you said about reopening'], 12)}\n## Assumptions\n\n1. Reopening is the owner's alone in this release.\n`,
    [`${dir}/prd.md`]: prd(),
    [`${dir}/research-questions.md`]: `${fm({ id: `${INITIATIVE}-research-questions`, type: 'research-questions', template: 'research-questions@v1', owner: 'jet', created: CREATED, initiative: INITIATIVE })}# Research questions: teams and roles\n\n## Questions\n\n${RESEARCH.map((t, i) => `${i + 1}. What should we know about ${t} before the design?`).join('\n')}\n\n## Stack summary\n\nLaravel 12 API with Sanctum, React with Vite, MySQL, PHPUnit, Vitest and Playwright.\n`,
    [`${dir}/research.md`]: `${fm({ id: `${INITIATIVE}-research`, type: 'research', template: 'research@v1', owner: 'arlo', created: CREATED, initiative: INITIATIVE, questions: 'research-questions.md' })}# Research: teams and roles\n\n## Answers\n\n${answers('research', RESEARCH, 30)}\n${SOURCES}`,
    [`${dir}/design-decisions.md`]: `${fm({ id: `${INITIATIVE}-design-decisions`, type: 'design-decisions', template: 'design-decisions@v1', owner: 'jet', created: CREATED, initiative: INITIATIVE, research: 'research.md' })}# Design decisions: teams and roles\n\n## Decisions\n\n${ADR_TITLES.map((t, i) => `${i + 1}. ${t} (${ADR_IDS[i]}).`).join('\n')}\n\n${prose('design-decisions', ['Why these', 'What we rejected'], 8)}`,
    [`${dir}/hld.md`]: `${fm({ id: `${INITIATIVE}-hld`, type: 'hld', template: 'hld@v1', track: 'full', lld: 'required', lld_triggers: ['entity', 'contract'], owner: 'mirai-architect', created: CREATED, upstream: [`${INITIATIVE}-prd`] })}# Teams and roles: the high-level design\n\n${prose('hld', ['Components', 'Flows', 'Data', 'Conventions', 'Decisions', 'Risks'], 34)}`,
    [`${dir}/lld.md`]: `${fm({ id: `${INITIATIVE}-lld`, type: 'lld', template: 'lld@v1', owner: 'mirai-architect', created: CREATED, upstream: [`${INITIATIVE}-hld`] })}# Teams and roles: the low-level design\n\n${prose('lld', ['Contracts (C-n)', 'Schema changes (S-n)', 'Failures', 'Names'], 28)}`,
    [`${dir}/epic-${INITIATIVE}.md`]: epicDoc(),
    [`${dir}/ticket-notes.md`]: `${fm({ id: `${INITIATIVE}-ticket-notes`, type: 'ticket-notes', template: 'ticket-notes@v1', owner: 'mirai-ticket-planner', created: CREATED, epic: EPIC, round: 1 })}# Ticket notes: ${EPIC}\n\n## Notes\n\n${prose('ticket-notes', ['From the set\'s approval screen'], 3)}`,
    [`${dir}/tickets/${HIGH}.md`]: ticketDoc(HIGH),
    [`${dir}/tickets/${FORCED}.md`]: ticketDoc(FORCED),
  };
  const core = Object.keys(files).filter((p) => !p.includes('/tickets/')).length;
  const notes = [...RESEARCH.map((t, i) => research(t, i)), ...NOTES.map((t, i) => designNote(t, i))].slice(0, SIZE.documents - core);
  for (const [p, t] of notes) files[p] = t;
  ADR_IDS.forEach((id, i) => {
    files[`docs/decisions/${id}-${ADR_TITLES[i].toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '').slice(0, 48)}.md`] = adr(i + 1);
  });
  for (const [service, rules] of Object.entries(CONVENTION_SETS)) files[`.mirai/context/conventions-${service}.md`] = conventions(service, rules);
  Object.assign(files, ROOT);
  return files;
}

// What the set is: counts and bytes, for the seed's own check and the README (pure).
export function shape(files) {
  const dir = `docs/mirai/${INITIATIVE}/`;
  const docs = Object.keys(files).filter((p) => p.startsWith(dir) && !p.startsWith(`${dir}tickets/`));
  const bytes = (ps) => ps.reduce((s, p) => s + Buffer.byteLength(files[p]), 0);
  const adrs = Object.keys(files).filter((p) => p.startsWith('docs/decisions/'));
  return { documents: docs.length, documents_kib: Math.round(bytes(docs) / 1024), adrs: adrs.length, adrs_kib: Math.round(bytes(adrs) / 1024), conventions_added: Object.keys(files).filter((p) => p.startsWith('.mirai/context/')).length, tickets: Object.keys(files).filter((p) => p.startsWith(`${dir}tickets/`)).length };
}
