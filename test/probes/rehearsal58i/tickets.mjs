// Unit 58i rehearsal (Done when 2b): the copied epic's tickets, BKT-60's graph on the sample app.
// A roles-and-permissions feature of Thudos's size: data model, migrations, backend-only criteria,
// screens. Synthetic text, never Thudos's. Each forced case is named on the ticket that carries it.
// `node tickets.mjs --check` checks the graph against test/helpers/bkt60.js (no home, no launch).

export const EPIC = 'SAMPLE-E60';
export const N = (i) => `SAMPLE-${600 + i}`; // SAMPLE-601 .. SAMPLE-619 = BKT-61 .. BKT-79

// [key, BKT twin, risk, after, title, evidence kinds, forced case or null]
export const TICKETS = [
  [N(1), 'BKT-61', 'high', [], 'Roles and permissions data model: roles, permissions, role_permission, team_user_role tables and their migrations', ['test', 'test', 'command qa-mysql-migrate', 'test', 'command qa-mysql-migrate', 'command qa-mysql-migrate', 'test'], 'internal criteria proven by tests (58i-15); a migration criterion that needs the production engine (MySQL) via qa-mysql-migrate, missing at start (58i-16 preflight)'],
  [N(2), 'BKT-62', 'normal', [N(1)], 'Seed the default roles (owner, admin, member, viewer) and their permissions', ['test', 'command qa-mysql-migrate'], 'waits needs-setup with SAMPLE-601 until qa-mysql-migrate is added'],
  [N(3), 'BKT-63', 'normal', [N(2)], 'Permission check service: can(user, permission, team)', ['test', 'test'], null],
  [N(4), 'BKT-64', 'normal', [N(1)], 'GET /api/roles: list the team\'s roles with their permissions', ['endpoint', 'endpoint'], null],
  [N(5), 'BKT-65', 'normal', [N(4)], 'Roles screen: a table of roles and their permission counts', ['screen', 'screen'], null],
  [N(6), 'BKT-66', 'normal', [N(1)], 'Assign a role to a team member: POST /api/teams/{team}/members/{user}/role', ['endpoint', 'test'], 'forced park: its stub check fails twice, it parks while independents land'],
  [N(7), 'BKT-67', 'normal', [N(6)], 'Member screen: change a member\'s role from a menu', ['screen'], null],
  [N(8), 'BKT-68', 'high', [N(1)], 'Gate the task endpoints by permission (403 without it)', ['endpoint', 'test', 'test'], 'high-risk, approved in one sitting with SAMPLE-610'],
  [N(9), 'BKT-69', 'normal', [N(8)], 'Hide task actions the user may not do', ['screen', 'screen'], null],
  [N(10), 'BKT-70', 'high', [N(1)], 'Gate the team settings by permission; audit each denied request', ['endpoint', 'test'], 'high-risk, same sitting as SAMPLE-608'],
  [N(11), 'BKT-71', 'normal', [N(10)], 'Audit log screen: denied requests, newest first', ['screen'], null],
  [N(12), 'BKT-72', 'normal', [N(1)], 'Custom roles: create and rename (backend)', ['endpoint', 'test'], 'supervised single-ticket stop answered in the session with mirai retry (58i-14), run before the epic'],
  [N(13), 'BKT-73', 'normal', [N(12)], 'Custom roles screen: create and rename', ['screen'], null],
  [N(14), 'BKT-74', 'normal', [N(13)], 'Delete a custom role; its members fall back to member', ['endpoint', 'test'], 'product question: what happens to members of a deleted role? (deliberate park)'],
  [N(15), 'BKT-75', 'high', [N(12)], 'Permission editor: grant and revoke permissions on a custom role', ['endpoint', 'test', 'screen'], 'forced pause: a usage reserve set just above the share before it, then lowered (auto-resume)'],
  [N(16), 'BKT-76', 'normal', [N(1)], 'Owner transfer: exactly one owner per team (backend)', ['test', 'test'], null],
  [N(17), 'BKT-77', 'normal', [N(14)], 'Role change notifications (mail, queued)', ['test'], null],
  [N(18), 'BKT-78', 'normal', [N(15)], 'Permission editor: unsaved-changes guard', ['screen'], 'forced unknown stop: a refusal code MIRAI doesn\'t know, injected once by the stub host'],
  [N(19), 'BKT-79', 'normal', [N(16)], 'Owner transfer screen', ['screen'], null],
];

if (process.argv.includes('--check')) {
  const { AFTER, HIGH, KEYS } = await import('../../helpers/bkt60.js');
  const twin = Object.fromEntries(TICKETS.map((t) => [t[0], t[1]]));
  const bad = [];
  if (TICKETS.length !== KEYS.length) bad.push(`${TICKETS.length} tickets, BKT-60 has ${KEYS.length}`);
  for (const [key, b, risk, after] of TICKETS) {
    if ((risk === 'high') !== HIGH.has(b)) bad.push(`${key}: risk ${risk}, ${b} is ${HIGH.has(b) ? 'high' : 'normal'}`);
    const want = (AFTER[b] ?? []).join(',');
    const got = after.map((a) => twin[a]).join(',');
    if (want !== got) bad.push(`${key}: after ${got}, ${b} after ${want}`);
  }
  console.log(bad.length ? bad.join('\n') : `ok: ${TICKETS.length} tickets, BKT-60's graph, ${TICKETS.filter((t) => t[2] === 'high').length} high risk`);
  process.exit(bad.length ? 1 : 0);
}
