// The copied Thudos-sized epic for 58i's rehearsal, as files: { path: text }. A roles-and-permissions
// feature for the sample app (teams, roles, permissions, gated endpoints, screens, custom roles, an
// owner transfer), 19 tickets with BKT-60's dependency graph (tickets.mjs), never Thudos's text:
// Thudos's shape only (BKT-61: 29 documents in the initiative folder, 7+ ADRs, 10 context files).
// Every criterion has an Evidence line (58i-15, story@v4). Pure: nothing is written here (seed.mjs
// writes the files; its --dry-run writes them into a scratch repo).
//
//   docs/mirai/roles-permissions/          29 documents and tickets/ with the 19 tickets
//   docs/mirai/tickets/SAMPLE-620.md       the lone ticket of the supervised stop (config.mjs LONE)
//   docs/decisions/                        14 accepted ADRs (ADR-0001…ADR-0014)
//   .mirai/context/                        4 more conventions files (10 context files with prep's 5
//                                          and setup's feature map)
//   CONTRIBUTING.md, CONVENTIONS.md        the project's root conventions
import { EPIC, INITIATIVE, LONE, QA_COMMAND, SIZE, TICKETS } from './config.mjs';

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

const ACTORS = ['a team owner', 'a team admin', 'a member', 'a viewer', 'a member who left the team', 'a person with a custom role', 'a person outside the team', 'the support team'];
const ACTIONS = ['changes a shared task', 'opens the roles screen', 'gives a member a role', 'creates a custom role', 'grants a permission to a role', 'revokes a permission', 'deletes a custom role', 'transfers the team to another owner', 'reads the audit log', 'opens the team settings'];
const OUTCOMES = ['the API answers 403 and nothing changes', 'the change is saved and the screen shows it at once', 'the audit log gets one line naming who tried and what', 'the person sees "You can\'t do this in this team" and nothing is saved', 'the team keeps exactly one owner', 'the response lists only what the person may see', 'the member falls back to the member role', 'the role keeps its name and its permissions'];
const REASONS = ['because one permission check decides every gated request', 'because a viewer must never change a shared task', 'because support answers "who could do this?" from the roles alone', 'because a member who leaves must lose access at once', 'because the roles list is read far more often than it is written', 'because the owner stays accountable for the team', 'because MySQL in production is where migrations must prove themselves', 'because custom roles must never weaken the default ones'];
const RISKS = ['a permission check missed on one endpoint lets a viewer change tasks', 'a role cached too long lets a removed member keep editing', 'a migration that locks the tasks table stops writes for minutes', 'a cascade that deletes memberships leaves orphan role assignments', 'an owner transfer that fails half-way leaves a team with two owners', 'a custom role that copies the owner\'s permissions is an escalation path', 'a denied request not audited hides an attack'];
const COMPONENTS = ['the PermissionService', 'TaskController', 'TeamController', 'the Role model', 'the Team model', 'the Permission model', 'the audit log writer', 'the role seeder', 'the roles screen', 'the permission editor', 'the members screen'];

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

const CREATED = '"2026-12-20"';
const COMMON = { owner: 'mirai-product-manager', created: CREATED };

// The PRD's requirements. Each ticket covers one FR (tickets.mjs order), so the coverage is whole.
export const FRS = [
  ['FR-1', 'A team has members, and each member has exactly one role in it', ['Given a new team, when its creator opens it, then they are its owner.', 'Given a team, when its owner adds Ana, then Ana is a member with the member role.']],
  ['FR-2', 'Four default roles exist in every team: owner, admin, member, viewer', ['Given a new team, when anyone lists its roles, then it has owner, admin, member and viewer with their permissions.']],
  ['FR-3', 'One permission check decides every gated request', ['Given a request that needs a permission, when the person lacks it in that team, then it is refused.']],
  ['FR-4', 'People see the team\'s roles and what each may do', ['Given a member, when they open the roles screen, then they see each role and how many permissions it has.']],
  ['FR-5', 'An admin or the owner changes a member\'s role', ['Given Ben is an admin, when he makes Ana a viewer, then Ana can no longer change the team\'s tasks.', 'Given Ana is a member, when she changes Ben\'s role, then the API answers 403.']],
  ['FR-6', 'Task actions follow the person\'s permissions', ['Given Ana is a viewer, when she edits a shared task, then the API answers 403 and the screen showed no edit action.']],
  ['FR-7', 'Team settings follow permissions, and every denied request is audited', ['Given a member, when they change the team\'s name, then the API answers 403 and the audit log names them.']],
  ['FR-8', 'Admins create, rename and delete custom roles', ['Given an admin, when they create a role "Reviewer", then it appears in the roles list.']],
  ['FR-9', 'Admins grant and revoke permissions on custom roles', ['Given a custom role, when an admin grants it tasks.update, then its members can change tasks.']],
  ['FR-10', 'The owner transfers the team to another member; there is always exactly one owner', ['Given Ana owns the team, when she transfers it to Ben, then Ben is the owner and Ana is an admin.']],
];
// Ticket → its FR (pure; by the ticket's subject).
const FR_OF = { 601: 'FR-1', 602: 'FR-2', 603: 'FR-3', 604: 'FR-4', 605: 'FR-4', 606: 'FR-5', 607: 'FR-5', 608: 'FR-6', 609: 'FR-6', 610: 'FR-7', 611: 'FR-7', 612: 'FR-8', 613: 'FR-8', 614: 'FR-8', 615: 'FR-9', 616: 'FR-10', 617: 'FR-5', 618: 'FR-9', 619: 'FR-10' };

// Each ticket's criteria: [title, given, when, then, evidence]. Their evidence kinds are tickets.mjs's,
// in order (checked by `ticketDoc`). `test` evidence names the test class the ticket's build adds.
const ACS = {
  601: [
    ['A member has one role in a team', 'a team with Ana as a member and the admin role given to her', 'the code asks the team for Ana\'s role', 'it is admin, and Ana is listed once in the team\'s members', 'test feature:TeamRoleModelTest'],
    ['A permission name is unique', 'a permission named tasks.update', 'a second permission named tasks.update is inserted', 'the insert fails on the unique index and one row remains', 'test feature:PermissionUniqueTest'],
    ['The migrations run on MySQL from scratch', 'an empty MySQL 8.4 database', 'every migration runs from scratch', 'the tables teams, team_user, roles, permissions, role_permission and team_user_role exist with their foreign keys', `command ${QA_COMMAND}`],
    ['Deleting a team removes its roles and memberships', 'a team with two members, a custom role and role assignments', 'the team is deleted', 'its memberships, its roles and its role assignments are gone, and the users remain', 'test feature:TeamCascadeTest'],
    ['The migrations roll back on MySQL', 'the migrations applied on MySQL 8.4', 'they are rolled back and run again', 'both runs end without an error and the tables are back', `command ${QA_COMMAND}`],
    ['Existing tasks keep their data', 'the existing tasks table with rows in it, on MySQL 8.4', 'the migrations run', 'every existing task keeps its title and done flag, and its team_id is null', `command ${QA_COMMAND}`],
    ['One role per member and team', 'Ana with the member role in a team', 'a second role is assigned to Ana in the same team', 'the insert fails on the unique (team_id, user_id) index of team_user_role', 'test feature:OneRolePerTeamTest'],
  ],
  602: [
    ['The default roles and their permissions', 'a new team', 'the role seeder runs for it', 'it has owner, admin, member and viewer, and viewer has only tasks.view', 'test feature:DefaultRolesSeederTest'],
    ['The seed runs twice on MySQL without duplicates', 'the database seeded once on MySQL 8.4', 'the seeders run a second time', 'each team still has exactly four default roles', `command ${QA_COMMAND}`],
  ],
  603: [
    ['A member with the permission may', 'Ana with the admin role, which has teams.manage', 'the permission service is asked whether Ana can teams.manage in that team', 'it answers yes', 'test unit:PermissionServiceTest'],
    ['The permission is per team', 'Ana admin in team A and viewer in team B', 'the service is asked whether Ana can tasks.update in team B', 'it answers no', 'test unit:PermissionServicePerTeamTest'],
  ],
  604: [
    ['A member lists the team\'s roles', 'the demo user is a member of a team', 'they send GET /api/teams/{team}/roles', 'the answer is 200 with the four roles, each with its permission names', 'endpoint'],
    ['A person outside the team gets 404', 'the second user is in no team of the demo user', 'they send GET /api/teams/{team}/roles for the demo user\'s team', 'the answer is 404', 'endpoint'],
  ],
  605: [
    ['The roles screen lists roles and counts', 'the demo user is logged in and a member of a team', 'they open the team\'s roles screen', 'they see owner, admin, member and viewer, each with its number of permissions', 'screen'],
    ['An empty custom-roles section says so', 'a team with only the default roles', 'the demo user opens the roles screen', 'the custom roles section says "No custom roles yet"', 'screen'],
  ],
  606: [
    ['An admin assigns a role', 'the demo user is an admin of a team and the second user is a member', 'the demo user sends POST /api/teams/{team}/members/{user}/role with role viewer', 'the answer is 200 and the second user\'s role is viewer', 'endpoint'],
    ['A member can\'t assign roles', 'the second user is a member of the demo user\'s team', 'the second user sends POST /api/teams/{team}/members/{user}/role for the demo user', 'the answer is 403 and no role changes', 'test feature:AssignRolePermissionTest'],
  ],
  607: [
    ['An admin changes a member\'s role from the members screen', 'the demo user is an admin and the second user is a member', 'the demo user picks Viewer in the second user\'s role menu', 'the menu shows Viewer and a reload still shows it', 'screen'],
  ],
  608: [
    ['A viewer can\'t change a shared task', 'the second user is a viewer in the demo user\'s team, which shares a task', 'the second user sends PUT /api/tasks/{task} for that task', 'the answer is 403 and the task keeps its title', 'endpoint'],
    ['A member with tasks.update may change it', 'the second user is a member (tasks.update) in that team', 'they rename the shared task through the API', 'the task has the new title', 'test feature:TaskUpdatePermissionTest'],
    ['Personal tasks behave as before', 'a task with no team', 'its owner renames it', 'it is renamed, with no permission asked', 'test feature:PersonalTaskUnchangedTest'],
  ],
  609: [
    ['A viewer sees no edit or delete action', 'the second user is a viewer in a team with a shared task', 'they open the task list', 'the shared task shows no Edit and no Delete button', 'screen'],
    ['A member sees the edit action', 'the second user is a member in that team', 'they open the task list', 'the shared task shows the Edit button', 'screen'],
  ],
  610: [
    ['A member can\'t change the team\'s settings', 'the second user is a member of the demo user\'s team', 'they send PATCH /api/teams/{team} with a new name', 'the answer is 403 and the team keeps its name', 'endpoint'],
    ['Every denied request is audited', 'the second user is a viewer', 'they are refused on PATCH /api/teams/{team}', 'one audit_log row names the user, the team, the permission teams.manage and the time', 'test feature:DeniedRequestAuditTest'],
  ],
  611: [
    ['The audit log screen lists denied requests, newest first', 'two denied requests in the demo user\'s team', 'the demo user, its owner, opens the audit log screen', 'both rows show, newest first, each with the person, the permission and the time', 'screen'],
  ],
  612: [
    ['An admin creates a custom role', 'the demo user is an admin of a team', 'they send POST /api/teams/{team}/roles with name Reviewer', 'the answer is 201 and the roles list has Reviewer with no permissions', 'endpoint'],
    ['A custom role can\'t take a default role\'s name', 'a team', 'an admin creates a role named owner', 'the answer is 422 with "That name belongs to a default role."', 'test feature:CustomRoleNameTest'],
  ],
  613: [
    ['The custom roles screen creates and renames a role', 'the demo user is an admin', 'they create "Reviewer" and rename it to "Approver" on the roles screen', 'the list shows Approver, and no Reviewer', 'screen'],
  ],
  614: [
    ['An empty custom role is deleted', 'a custom role with no members', 'an admin sends DELETE /api/teams/{team}/roles/{role}', 'the answer is 204 and the role is gone', 'endpoint'],
    ['Members of a deleted role fall back to member', 'a custom role with two members', 'an admin deletes it', 'both members have the member role', 'test feature:DeletedRoleFallbackTest'],
  ],
  615: [
    ['An admin grants a permission to a custom role', 'a custom role Reviewer with no permissions', 'an admin sends PUT /api/teams/{team}/roles/{role}/permissions with tasks.update', 'the answer is 200 and Reviewer has tasks.update', 'endpoint'],
    ['A custom role can never get teams.transfer', 'a custom role', 'an admin grants it teams.transfer', 'the answer is 422 and the role\'s permissions are unchanged', 'test feature:CustomRoleEscalationTest'],
    ['The permission editor shows the role\'s permissions as switches', 'the demo user is an admin and Reviewer has tasks.update', 'they open Reviewer in the permission editor', 'tasks.update is on and every other permission is off', 'screen'],
  ],
  616: [
    ['The owner transfers the team', 'the demo user owns a team and the second user is an admin', 'the demo user transfers the team to the second user', 'the second user is the owner and the demo user is an admin', 'test feature:OwnerTransferTest'],
    ['A team never has two owners', 'a transfer that fails after the new owner is set', 'the transaction rolls back', 'the team has exactly one owner, the old one', 'test feature:OwnerTransferAtomicTest'],
  ],
  617: [
    ['A role change queues one mail', 'the second user is a member', 'an admin makes them a viewer', 'one RoleChangedMail is queued to the second user naming the team and the new role', 'test feature:RoleChangedMailTest'],
  ],
  618: [
    ['Unsaved changes are guarded', 'the demo user changed a switch in the permission editor and didn\'t save', 'they leave the editor', 'a dialog asks "Leave without saving?" and Cancel keeps the change', 'screen'],
  ],
  619: [
    ['The owner transfers the team from the settings screen', 'the demo user owns a team with the second user as admin', 'they choose Transfer ownership, pick the second user and confirm', 'the screen shows the second user as owner and the demo user as admin', 'screen'],
  ],
};

// What each ticket says in its Description, and its likely files.
const DESC = {
  601: ['Add teams and roles to the data model. New tables: `teams` (name, owner_id), `team_user` (the memberships), `roles` (team_id, name, is_default), `permissions` (a unique name such as tasks.update), `role_permission` and `team_user_role` (one role per member and team). `tasks` gains a nullable `team_id`. Models Team, Role and Permission with their relations. The migrations must hold on MySQL, as production runs it: from scratch, rolled back and again, and existing tasks keep their data.', ['backend/database/migrations/', 'backend/app/Models/Team.php', 'backend/app/Models/Role.php', 'backend/app/Models/Permission.php']],
  602: ['A seeder gives every team the four default roles and their permissions: owner (everything), admin (everything but teams.transfer), member (tasks.view, tasks.update, tasks.create), viewer (tasks.view). It runs safely twice.', ['backend/database/seeders/RoleSeeder.php', 'backend/database/seeders/DatabaseSeeder.php']],
  603: ['One service answers "can this person do this in this team?": `PermissionService::can(User $user, string $permission, Team $team): bool`, from the person\'s role in that team. Every gated endpoint will use it (ADR-0001).', ['backend/app/Services/PermissionService.php']],
  604: ['`GET /api/teams/{team}/roles` lists the team\'s roles with their permission names, for its members. A person outside the team gets 404 (ADR-0005).', ['backend/routes/api.php', 'backend/app/Http/Controllers/RoleController.php']],
  605: ['A roles screen for the team: a table of its roles and how many permissions each has, and a custom roles section.', ['frontend/src/components/RolesScreen.tsx', 'frontend/src/api.ts']],
  606: ['An admin or the owner gives a member a role: `POST /api/teams/{team}/members/{user}/role` with `{ "role": "<name>" }`. Anyone else gets 403.', ['backend/routes/api.php', 'backend/app/Http/Controllers/MemberRoleController.php']],
  607: ['On the members screen, each member has a role menu; an admin changes a member\'s role from it.', ['frontend/src/components/MembersScreen.tsx']],
  608: ['The task endpoints check the person\'s permission in the task\'s team through the permission service: a viewer can\'t change a shared task (403). Tasks with no team behave as today.', ['backend/app/Http/Controllers/TaskController.php', 'backend/app/Policies/TaskPolicy.php']],
  609: ['The task list hides the actions the person may not do in the task\'s team.', ['frontend/src/components/TaskList.tsx']],
  610: ['Changing a team\'s settings needs teams.manage; every denied request writes one audit_log row (who, team, permission, when) in the same transaction (ADR-0003).', ['backend/app/Http/Controllers/TeamController.php', 'backend/database/migrations/']],
  611: ['An audit log screen for the team\'s owner: denied requests, newest first.', ['frontend/src/components/AuditLogScreen.tsx']],
  612: ['Admins create and rename custom roles: `POST /api/teams/{team}/roles` and `PATCH /api/teams/{team}/roles/{role}`. A custom role can\'t take a default role\'s name.', ['backend/app/Http/Controllers/RoleController.php']],
  613: ['On the roles screen, admins create and rename custom roles.', ['frontend/src/components/RolesScreen.tsx']],
  614: ['Admins delete a custom role: `DELETE /api/teams/{team}/roles/{role}`. Its members fall back to the member role.', ['backend/app/Http/Controllers/RoleController.php']],
  615: ['A permission editor for custom roles: grant and revoke permissions (`PUT /api/teams/{team}/roles/{role}/permissions`), shown as switches. A custom role can never get teams.transfer.', ['backend/app/Http/Controllers/RolePermissionController.php', 'frontend/src/components/PermissionEditor.tsx']],
  616: ['The owner transfers the team to another member in one transaction: the new owner gets the owner role, the old one becomes admin. A team always has exactly one owner.', ['backend/app/Services/OwnerTransfer.php']],
  617: ['When a member\'s role changes, one mail is queued to them (RoleChangedMail: the team and the new role).', ['backend/app/Mail/RoleChangedMail.php']],
  618: ['The permission editor asks before leaving with unsaved changes.', ['frontend/src/components/PermissionEditor.tsx']],
  619: ['The team settings screen has Transfer ownership: pick a member, confirm, done.', ['frontend/src/components/TeamSettings.tsx']],
};
// SAMPLE-614's product question, left open on purpose (the deliberate park): the PRD and the support
// team disagree on what members of a deleted role keep.
const OPEN_614 = 'Open: FR-8 says members of a deleted custom role "fall back to member", but the support team asked (2026-12-19) that a member who owns shared tasks keep tasks.update on their own tasks, or that the delete be refused while the role has members who own tasks. Which one the product wants is not decided: ask the product owner before building; don\'t pick one.';

const ADR_TITLES = ['Decide every permission in one PermissionService', 'Keep one role per member and team', 'Write audit lines in the same transaction', 'Cache a person\'s permissions for at most one request', 'Answer 404, not 403, to people outside the team', 'Use additive migrations only', 'Prove every migration on MySQL, as production runs it', 'Name permissions as resource.action', 'Name API errors with one sentence the UI shows', 'Test every permission check through the API', 'Keep the four default roles fixed', 'Move a leaver\'s shared tasks to the team owner', 'Keep team routes in one auth group', 'Store every time in UTC'];
const COMPONENT_OF = ['permission-service', 'memberships', 'audit-log', 'permission-cache', 'team-api', 'migrations', 'migrations', 'permissions', 'api-errors', 'permission-tests', 'roles', 'memberships', 'team-api', 'audit-log'];
export const ADR_IDS = Array.from({ length: SIZE.adrs }, (_, i) => `ADR-${pad(i + 1, 4)}`);
// Each ticket's ADRs: the high-risk ones name many (as BKT-61 did), the rest a few.
const GOVERNED = { 601: [1, 2, 6, 7, 8, 11, 14], 602: [8, 11], 603: [1, 4], 604: [5, 13], 606: [1, 2, 10], 608: [1, 3, 4, 5, 9, 10, 13], 610: [1, 3, 9, 10, 13, 14], 612: [8, 11], 614: [11, 12], 615: [1, 4, 8, 9, 10, 11], 616: [2, 3], 617: [9] };

function prd() {
  const frs = FRS.map(([id, title, acs]) => [`- ${id}: ${title}.`, ...acs.map((a, i) => `  - AC-${id}.${i + 1}: ${a}`)].join('\n')).join('\n');
  return `${fm({ id: `${INITIATIVE}-prd`, type: 'prd', template: 'prd@v1', track: 'full', variant: 'full', ...COMMON, upstream: [`${INITIATIVE}-brief`] })}# Roles and permissions for shared tasks

## Summary for approval

### The ask

Approve the requirements for teams, roles and permissions, so that a team shares its tasks and each person may do only what their role allows.

### Why

Teams share tasks by forwarding screenshots today, and anyone with a link can change anything. Roles and permissions decide who may do what, in one place.

### What changes

- Teams with members, one role each, four default roles (FR-1, FR-2).
- One permission check for every gated request, and the screens follow it (FR-3, FR-4, FR-6).
- Admins change roles, manage custom roles and their permissions; denied requests are audited (FR-5, FR-7, FR-8, FR-9).
- The owner transfers the team; there is always one owner (FR-10).

### Decisions for you

1. Custom roles can never get teams.transfer. Recommendation: keep it so.

### Not in this

- Nested teams, per-task permissions and guest links (NG-1, NG-2, NG-3).

## User journeys

${prose('prd-journeys', ['Ana sets up her team', 'Ben joins as a viewer', 'Cleo creates a Reviewer role'], 8)}

## Functional requirements

### Capabilities

${frs}

## Non-functional requirements

- NFR-1: A role change applies to the next request.
- NFR-2: Every migration runs on MySQL 8.4 from scratch and back.

## Non-goals

- NG-1: Nested teams.
- NG-2: Per-task permissions.
- NG-3: Guest links.

## Assumptions

${prose('prd-assumptions', ['Roles', 'Data'], 3)}

## Open questions

None.

## Glossary

${prose('prd-glossary', ['Terms'], 2)}
`;
}

const key = (t) => t[0];
const num = (t) => Number(key(t).split('-')[1]);
const acIds = (fr) => FRS.find((f) => f[0] === fr)[2].map((_, i) => `AC-${fr}.${i + 1}`);

function epicDoc() {
  const blocks = (k) => TICKETS.filter((t) => t[3].includes(k)).length;
  const rows = TICKETS.map((t, i) => {
    const n = num(t);
    const fr = FR_OF[n];
    return `| [${key(t)}](tickets/${key(t)}.md) | ${t[4]} | Story | ${n === 601 ? 'L' : 'M'} | ${t[2]} | normal | ${i + 1} | ${blocks(key(t))} | ${t[3].length ? t[3].join(', ') : '—'} | ${fr} | ${acIds(fr).join(', ')} | ${(GOVERNED[n] ?? []).map((a) => ADR_IDS[a - 1]).join(', ') || '—'} |`;
  });
  const cover = FRS.flatMap(([fr]) => {
    const ts = TICKETS.filter((t) => FR_OF[num(t)] === fr).map(key).join(', ');
    return [`| ${fr} | Capabilities | ${ts} |`, ...acIds(fr).map((a) => `| ${a} | Capabilities | ${ts} |`)];
  });
  return `${fm({ id: EPIC, type: 'epic', template: 'epic@v4', track: 'full', release: 'per-ticket', branches: 'epic', owner: 'mirai-ticket-planner', created: CREATED, upstream: [`${INITIATIVE}-prd`] })}# Roles and permissions, in nineteen tickets

PRD: [Roles and permissions for shared tasks](prd.md)

## Summary for approval

### The ask

Approve these nineteen tickets for teams, roles and permissions, so that every requirement of the PRD is built.

### Why

The data model comes first and everything builds on it. Then the permission check, the gated endpoints and their screens, custom roles and the owner transfer.

### What changes

- Teams, roles, permissions and their migrations, proven on MySQL (SAMPLE-601, SAMPLE-602; FR-1, FR-2).
- One permission check, and the endpoints and screens that follow it (SAMPLE-603 to SAMPLE-611; FR-3 to FR-7).
- Custom roles and their permission editor (SAMPLE-612 to SAMPLE-615, SAMPLE-618; FR-8, FR-9).
- The owner transfer (SAMPLE-616, SAMPLE-619; FR-10) and role change mails (SAMPLE-617).

### Decisions for you

1. SAMPLE-601, SAMPLE-608, SAMPLE-610 and SAMPLE-615 are high risk: the data model, the task and settings gates, and the permission editor. Their plans always come to you.

### Not in this

- Nested teams, per-task permissions and guest links (NG-1, NG-2, NG-3).

## Order

SAMPLE-601 is first: every other ticket needs its tables. The rest follow the After column.

## Release

The release mode is \`per-ticket\`: each ticket goes live once you merge the epic.

## Not in this epic

- NG-1, NG-2, NG-3.

## Tickets

| Key | Title | Type | Size | Risk | Priority | Order | Blocks | After | FRs | ACs | ADRs |
|---|---|---|---|---|---|---|---|---|---|---|---|
${rows.join('\n')}

## Coverage

| ID | Group | Tickets |
|---|---|---|
${cover.join('\n')}

## Design decisions

${ADR_IDS.map((id) => `- ${id}`).join('\n')}

## New critical journeys

Not applicable: no critical journey changes in this epic.
`;
}

const evidenceKind = (e) => (e.startsWith('test ') ? 'test' : e);

export function ticketDoc(id) {
  const t = TICKETS.find((x) => key(x) === id);
  if (!t) throw new Error(`no ticket ${id}`);
  const n = num(t);
  const acs = ACS[n];
  const kinds = acs.map((a) => evidenceKind(a[4]));
  if (kinds.join('|') !== t[5].join('|')) throw new Error(`${id}: evidence ${kinds.join(', ')} isn't tickets.mjs's ${t[5].join(', ')}`);
  const fr = FR_OF[n];
  const [desc, files] = DESC[n];
  const governed = (GOVERNED[n] ?? []).map((a) => ADR_IDS[a - 1]);
  const ui = kinds.includes('screen');
  const cap = (x) => `${x.charAt(0).toUpperCase()}${x.slice(1)}`;
  const verify = ui ? `"Log in as the demo user and open the screen this ticket changes: ${acs[0][3].replace(/"/g, '')}."` : `"${cap(acs[0][1].replace(/"/g, ''))}; ${acs[0][2].replace(/"/g, '')}: ${acs[0][3].replace(/"/g, '')}."`;
  const head = fm({ id, type: 'story', template: 'story@v4', repo: '"."', risk: t[2], size: n === 601 ? 'L' : 'M', verify, covers_fr: [fr], covers_ac: acIds(fr), governed_by: governed, ...(t[3].length ? { after: t[3] } : {}), epic: EPIC, files_likely: files, e2e: 'false', ticket_type: 'Story', priority: 'normal', order: TICKETS.indexOf(t) + 1, tests: 'required', tdd: 'auto' });
  return `${head}# ${t[4]}

## Description

${desc}

## Acceptance criteria

${acs.map(([title, given, when, then, ev], i) => `- AC-${id}.${i + 1}: ${title}\n  - Given ${given}\n  - When ${when}\n  - Then ${then}\n  - Evidence: ${ev}`).join('\n')}

These deliver ${acIds(fr).join(' and ')} from the PRD.

## Boundaries

- Must not change: how personal tasks (with no team) behave, the login, or the existing task screens beyond what the criteria say.

## References

- The PRD: ${fr}.${governed.length ? ` The ADRs: ${governed.join(', ')}.` : ''}

## Notes

- ${n === 614 ? OPEN_614 : 'Decision: the four default roles are fixed (ADR-0011).'}
`;
}

// The lone ticket (config.mjs LONE): a small API story outside the epic, run supervised first. Its
// route is one the project's route rule refuses (config.mjs FREEZE_CHECK), so its build parks.
export function loneDoc() {
  return `${fm({ id: LONE, type: 'story', template: 'story@v4', repo: '"."', risk: 'normal', size: 'S', verify: '"Log in as the demo user and open /api/tasks/export: a CSV of your own tasks downloads."', covers_fr: [], covers_ac: [], governed_by: [], files_likely: ['backend/routes/api.php', 'backend/app/Http/Controllers/TaskController.php'], e2e: 'false', ticket_type: 'Story', priority: 'normal', tests: 'required', tdd: 'auto' })}# Export my tasks as CSV

## Description

A person downloads their own tasks as a CSV file: \`GET /api/tasks/export\` answers \`text/csv\` with a
header row \`title,done,created_at\` and one row per task they own, oldest first. Nobody else's tasks
are in it. API only: no screen changes in this ticket.

## Acceptance criteria

- AC-${LONE}.1: The export downloads the person's tasks
  - Given the demo user owns three tasks
  - When they send GET /api/tasks/export
  - Then the answer is 200, text/csv, with the header row and three rows, oldest first
  - Evidence: endpoint
- AC-${LONE}.2: Only one's own tasks are exported
  - Given the second user owns four tasks
  - When the demo user exports
  - Then none of the second user's tasks is in the file
  - Evidence: test feature:TaskExportOwnTasksTest
- AC-${LONE}.3: Nobody logged in gets no data
  - Given no one is logged in
  - When GET /api/tasks/export is sent
  - Then the answer is 401 and no task data is returned
  - Evidence: test feature:TaskExportAuthTest
- AC-${LONE}.4: A person with no tasks gets the header row only
  - Given the demo user owns no tasks
  - When they export
  - Then the answer is 200, text/csv, with the header row and no other row
  - Evidence: test feature:TaskExportEmptyTest

## Boundaries

- Must not change: the task list, or any other task endpoint.

## References

- The support team's request (2026-12-18): people want their tasks in a spreadsheet.

## Notes

- Decision: CSV only in this ticket; other formats are a later request.
`;
}

function adr(n) {
  const id = ADR_IDS[n - 1];
  const title = ADR_TITLES[n - 1];
  const r = rng(id);
  return `${fm({ id, type: 'adr', template: 'adr@v1', status: 'accepted', upstream: [`${INITIATIVE}-prd`], date: '"2026-12-18"', decision_makers: ['the team lead', 'the architect'], confidence: 'high', gate: ['hard-to-reverse'], initiative: INITIATIVE, components: [COMPONENT_OF[n - 1]], owner: 'mirai-architect', created: '"2026-12-18"' })}# ${title}

PRD: [Roles and permissions for shared tasks](../mirai/${INITIATIVE}/prd.md)

## Summary

In the context of shared team tasks with roles, facing ${RISKS[n % RISKS.length]}, we decided to ${title.charAt(0).toLowerCase()}${title.slice(1)} to achieve one place to check and test, accepting a little more code in that place.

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
- Neutral, because personal tasks behave as today.

${prose(`${id}-detail`, ['Details', 'Examples'], 3)}

## Confirmation

review: each change to ${COMPONENT_OF[n - 1]} follows this decision; the review cites ${id} when it doesn't.

## Revisit when

- The app gets nested teams or per-task permissions.
`;
}

const RESEARCH = ['permission models', 'role storage', 'audit trails', 'custom roles', 'owner transfer', 'policy testing', 'migration safety on MySQL', 'API error wording', 'query performance', 'leaver handling', 'competitor review'];
const NOTES = ['permission service', 'membership schema', 'audit rows', 'cache scope', 'error responses', 'controller shape', 'frontend states', 'rollout'];

function answers(name, topics, kib) {
  const r = rng(name);
  const out = [];
  let i = 0;
  while (out.join('\n').length < kib * 1024) {
    const tp = topics[i % topics.length];
    out.push(`### Q-${i + 1}: How should ${tp} work for ${ACTORS[Math.floor(r() * ACTORS.length)]} who ${ACTIONS[Math.floor(r() * ACTIONS.length)].replace(/s /, ' ')}?`, '',
      `- **Option A:** ${sentence(r)} [S-1]`, `- **Option B:** ${sentence(r)} [S-2]`, `- **Pick:** A, ${REASONS[Math.floor(r() * REASONS.length)]}. [S-1]`,
      '- **Runner-up:** B, when the team is small and roles rarely change. [S-2]', `- **Against the pick:** ${RISKS[Math.floor(r() * RISKS.length)]}. [S-1]`, '', paragraph(r, 3), '');
    i += 1;
  }
  return out.join('\n');
}
const SOURCES = `## Sources

- **S-1:** [Authorization - Laravel 12.x](https://laravel.com/docs/12.x/authorization) — accessed 2026-12-19 — "policies are classes that organize authorization logic"
- **S-2:** [The sample app's TaskController](backend/app/Http/Controllers/TaskController.php) — read 2026-12-19 — "Gate::authorize('update', $task)"

## Sources consulted

- The sample app's tests in backend/tests/Feature.

## Suspicious pages

None.
`;

function research(topic, i) {
  const slug = topic.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return [`docs/mirai/${INITIATIVE}/research-${slug}.md`, `${fm({ id: `${INITIATIVE}-research-${slug}`, type: 'research', template: 'research@v1', owner: 'arlo', created: CREATED, initiative: INITIATIVE, questions: 'research-questions.md' })}# Research note ${i + 1}: ${topic}

## Answers

${answers(`research-${slug}`, [topic], 14 + (i % 4) * 4)}
${SOURCES}`];
}

function designNote(topic, i) {
  const slug = topic.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return [`docs/mirai/${INITIATIVE}/design-notes-${slug}.md`, `${fm({ id: `${INITIATIVE}-design-notes-${slug}`, type: 'design-notes', template: 'design-notes@v1', owner: 'mirai-architect', created: CREATED, hld: 'hld.md', round: 1 })}# Design notes: ${topic}

## Notes

${prose(`notes-${slug}`, [`${topic}: the question`, 'The options we weighed', 'Where we landed'], 10 + (i % 3) * 5)}
`];
}

const CONVENTION_SETS = {
  api: [['An endpoint answers errors as JSON with one "message" sentence the UI can show', '`TaskController::store` answers 422 with "The title field is required."'], ['A route that changes data sits inside the auth:sanctum group', 'every task route in `routes/api.php` is in that group.'], ['A new endpoint gets a feature test that calls it over HTTP', '`TaskApiTest` calls `PATCH /api/tasks/{task}`.']],
  authorization: [['Every gated request asks the permission service, never compares IDs in a controller', '`update` asks `PermissionService::can` first.'], ['A refused request answers 403 and changes nothing', 'a viewer\'s update answers 403.'], ['A test of a refusal logs in as a second, real user', 'the second user from the seed.']],
  testing: [['A feature test uses RefreshDatabase and a factory, never fixed IDs', '`Task::factory()->for($user)`.'], ['A test name says the behaviour it proves', '`test_viewer_cannot_change_a_shared_task`.'], ['A test that fails on purpose stays as it is', '`KnownFailureSeedTest`.']],
  data: [['A migration is additive and runs on MySQL from scratch and back', 'a new nullable column, never a rename.'], ['An audit line is written in the same transaction as the change it records', 'the refusal and its line commit together.'], ['Times are stored in UTC and shown in the person\'s zone', '`created_at` is UTC.']],
};

function conventions(service, rules) {
  return `${fm({ id: `sample-app-conventions-${service}`, type: 'conventions', template: 'conventions@v1', service, owner: 'product-owner', updated: '"2026-12-20"' })}# Conventions: ${service}

## Rules

${rules.map(([rule, ex]) => `- ${rule} (judgment).\n  Example: ${ex}`).join('\n')}
`;
}

const ROOT = {
  'CONTRIBUTING.md': `# Contributing\n\n${prose('contributing', ['Branches and commits', 'Reviews', 'Tests', 'Releases'], 6)}`,
  'CONVENTIONS.md': `# Conventions\n\n${prose('conventions-root', ['Backend', 'Frontend', 'API', 'Data'], 8)}`,
};

export function seedFiles() {
  const dir = `docs/mirai/${INITIATIVE}`;
  const files = {
    [`${dir}/brief.md`]: `${fm({ id: `${INITIATIVE}-brief`, type: 'brief', template: 'brief@v1', track: 'full', ...COMMON, upstream: [] })}# Roles and permissions: the brief\n\n## Summary for approval\n\n### The ask\n\nApprove the brief for roles and permissions.\n\n${prose('brief', ['The problem', 'Who has it', 'What success looks like', 'What we leave out'], 10)}`,
    [`${dir}/interview.md`]: `${fm({ id: `${INITIATIVE}-interview`, type: 'interview', template: 'interview@v2', state: 'confirmed', ...COMMON })}# Interview: roles and permissions\n\n${prose('interview', ['What you asked for', 'What you said about roles', 'What you said about custom roles'], 12)}\n## Assumptions\n\n1. Custom roles never get teams.transfer.\n`,
    [`${dir}/prd.md`]: prd(),
    [`${dir}/research-questions.md`]: `${fm({ id: `${INITIATIVE}-research-questions`, type: 'research-questions', template: 'research-questions@v1', owner: 'jet', created: CREATED, initiative: INITIATIVE })}# Research questions: roles and permissions\n\n## Questions\n\n${RESEARCH.map((tp, i) => `${i + 1}. What should we know about ${tp} before the design?`).join('\n')}\n\n## Stack summary\n\nLaravel 12 API with Sanctum, React with Vite, MySQL 8.4, PHPUnit, Vitest and Playwright.\n`,
    [`${dir}/research.md`]: `${fm({ id: `${INITIATIVE}-research`, type: 'research', template: 'research@v1', owner: 'arlo', created: CREATED, initiative: INITIATIVE, questions: 'research-questions.md' })}# Research: roles and permissions\n\n## Answers\n\n${answers('research', RESEARCH, 30)}\n${SOURCES}`,
    [`${dir}/design-decisions.md`]: `${fm({ id: `${INITIATIVE}-design-decisions`, type: 'design-decisions', template: 'design-decisions@v1', owner: 'jet', created: CREATED, initiative: INITIATIVE, research: 'research.md' })}# Design decisions: roles and permissions\n\n## Decisions\n\n${ADR_TITLES.map((tp, i) => `${i + 1}. ${tp} (${ADR_IDS[i]}).`).join('\n')}\n\n${prose('design-decisions', ['Why these', 'What we rejected'], 8)}`,
    [`${dir}/hld.md`]: `${fm({ id: `${INITIATIVE}-hld`, type: 'hld', template: 'hld@v1', track: 'full', lld: 'required', lld_triggers: ['entity', 'contract'], owner: 'mirai-architect', created: CREATED, upstream: [`${INITIATIVE}-prd`] })}# Roles and permissions: the high-level design\n\n${prose('hld', ['Components', 'Flows', 'Data', 'Conventions', 'Decisions', 'Risks'], 34)}`,
    [`${dir}/lld.md`]: `${fm({ id: `${INITIATIVE}-lld`, type: 'lld', template: 'lld@v1', owner: 'mirai-architect', created: CREATED, upstream: [`${INITIATIVE}-hld`] })}# Roles and permissions: the low-level design\n\n${prose('lld', ['Contracts (C-n)', 'Schema changes (S-n)', 'Failures', 'Names'], 28)}`,
    [`${dir}/epic-${INITIATIVE}.md`]: epicDoc(),
    [`${dir}/ticket-notes.md`]: `${fm({ id: `${INITIATIVE}-ticket-notes`, type: 'ticket-notes', template: 'ticket-notes@v1', owner: 'mirai-ticket-planner', created: CREATED, epic: EPIC, round: 1 })}# Ticket notes: ${EPIC}\n\n## Notes\n\n${prose('ticket-notes', ['From the set\'s approval screen'], 3)}`,
  };
  for (const t of TICKETS) files[`${dir}/tickets/${key(t)}.md`] = ticketDoc(key(t));
  files[`docs/mirai/tickets/${LONE}.md`] = loneDoc();
  const core = Object.keys(files).filter((p) => p.startsWith(`${dir}/`) && !p.includes('/tickets/')).length;
  const notes = [...RESEARCH.map((tp, i) => research(tp, i)), ...NOTES.map((tp, i) => designNote(tp, i))].slice(0, SIZE.documents - core);
  for (const [p, tx] of notes) files[p] = tx;
  ADR_IDS.forEach((id, i) => {
    files[`docs/decisions/${id}-${ADR_TITLES[i].toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '').slice(0, 48)}.md`] = adr(i + 1);
  });
  for (const [service, rules] of Object.entries(CONVENTION_SETS)) files[`.mirai/context/conventions-${service}.md`] = conventions(service, rules);
  Object.assign(files, ROOT);
  return files;
}

export function shape(files) {
  const dir = `docs/mirai/${INITIATIVE}/`;
  const docs = Object.keys(files).filter((p) => p.startsWith(dir) && !p.startsWith(`${dir}tickets/`));
  const bytes = (ps) => ps.reduce((s, p) => s + Buffer.byteLength(files[p]), 0);
  const adrs = Object.keys(files).filter((p) => p.startsWith('docs/decisions/'));
  return { documents: docs.length, documents_kib: Math.round(bytes(docs) / 1024), adrs: adrs.length, adrs_kib: Math.round(bytes(adrs) / 1024), conventions_added: Object.keys(files).filter((p) => p.startsWith('.mirai/context/')).length, tickets: Object.keys(files).filter((p) => p.startsWith(`${dir}tickets/`)).length, lone: Object.keys(files).filter((p) => p.startsWith('docs/mirai/tickets/')).length };
}
