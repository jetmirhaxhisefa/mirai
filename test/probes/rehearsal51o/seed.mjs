// seed.mjs <work>: the rehearsal's four small stories (SAMPLE-80..83, the spec's 8a..8d), written by
// hand, committed and pushed to the stand-in host. Then per ticket: vera-ticket.mjs <work>
// docs/mirai/tickets/<id>.md, and `run.py <work> approve-<id> --answer 'a\]=>a' -- approve <id>`.
//   SAMPLE-80 (8a): R1, /mirai run in the session to the plan gate; R4 asks who re-plans it.
//   SAMPLE-81 (8b): R1, mirai run in a terminal (pty) to the plan gate.
//   SAMPLE-82 (8c): R2, a reserve stop answered yes in the session; on to the plan gate, then on again.
//   SAMPLE-83 (8d): R2, another ticket: stops on the reserve, answered no.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const work = process.argv[2];
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const root = join(work, 'repo');
const gitEnv = { PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' };
const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: gitEnv }).toString();
const fm = (o) => `---\n${Object.entries(o).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n`;
const base = { type: 'story', template: 'story@v3', repo: '"."', risk: 'normal', size: 'S', covers_fr: '[]', covers_ac: '[]', governed_by: '[]', after: '[]', e2e: 'false', ticket_type: 'Story', priority: 'normal', tests: 'required', tdd: 'auto' };
const story = (id, title, what, path, verify) => fm({ id, ...base, verify: `"${verify}"`, files_likely: `[${path}]` }) + `# ${title}

## Description

${what}

## Acceptance criteria

- AC-${id}.1: ${title}
  - Given no signed-in user
  - When the request is made
  - Then the answer is 401 and holds no task data

## Boundaries

Not applicable — a test-and-route change, no limit beyond the AC.

## References

Not applicable — written by hand for the 51o rehearsal.

## Notes

Not applicable — no notes.
`;
const tickets = {
  'SAMPLE-80': story('SAMPLE-80', 'The task summary refuses a signed-out request', 'A request to the task summary without a sign-in is refused, as the task list is.', 'backend/tests/Feature/TaskSummaryTest.php', 'GET /api/tasks/summary answers 401 to a signed-out request.'),
  'SAMPLE-81': story('SAMPLE-81', 'Marking a task done refuses a signed-out request', 'Marking a task done without a sign-in is refused, as the task list is.', 'backend/tests/Feature/TaskApiTest.php', 'PATCH /api/tasks/1 answers 401 to a signed-out request.'),
  'SAMPLE-82': story('SAMPLE-82', 'Deleting a task refuses a signed-out request', 'Deleting a task without a sign-in is refused, as the task list is.', 'backend/tests/Feature/TaskApiTest.php', 'DELETE /api/tasks/1 answers 401 to a signed-out request.'),
  'SAMPLE-83': story('SAMPLE-83', 'Creating a task refuses a signed-out request', 'Creating a task without a sign-in is refused, as the task list is.', 'backend/tests/Feature/TaskApiTest.php', 'POST /api/tasks answers 401 to a signed-out request.'),
};
mkdirSync(join(root, 'docs', 'mirai', 'tickets'), { recursive: true });
for (const [id, text] of Object.entries(tickets)) writeFileSync(join(root, 'docs', 'mirai', 'tickets', `${id}.md`), text);
git('add', '-A');
git('commit', '-qm', 'rehearsal (51o): tickets SAMPLE-80..83, written by hand');
git('push', '-q', join(work, 'host.git'), 'HEAD:main');
git('update-ref', 'refs/remotes/origin/main', 'HEAD');
console.log('seeded SAMPLE-80..83');
