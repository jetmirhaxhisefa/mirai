// seed.mjs <work>: unit 53's epic SAMPLE-E1 (branches: epic) with its tickets SAMPLE-91..96, and
// SAMPLE-101 (no epic, for R7), written by hand, committed and pushed to the stand-in host. The
// tickets are moved to ready-for-dev with the probe's own key (a stand-in for `mirai approve`, which
// the rehearsal's subject isn't).
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const work = process.argv[2];
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
process.env.TMPDIR = env.TMPDIR;
const root = join(work, 'repo');
const gitEnv = { PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' };
const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: gitEnv }).toString();
const fm = (o) => `---\n${Object.entries(o).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n`;
const base = { type: 'story', template: 'story@v3', repo: '"."', risk: 'normal', size: 'S', covers_fr: '[]', covers_ac: '[]', governed_by: '[]', e2e: 'false', ticket_type: 'Story', priority: 'normal', tests: 'required', tdd: 'auto' };
const story = (id, title, what, path, verify, extra = {}) => fm({ id, ...base, after: '[]', ...extra, verify: `"${verify}"`, files_likely: `[${path}]` }) + `# ${title}

## Description

${what}

## Acceptance criteria

- AC-${id}.1: ${title}
  - Given a signed-in user
  - When the request is made
  - Then the answer holds what the title says

## Boundaries

Not applicable — a small change for the 53 rehearsal.

## References

Not applicable — written by hand for the 53 rehearsal.

## Notes

Not applicable — no notes.
`;
const C = 'backend/app/Http/Controllers/TaskController.php';
const dir = join(root, 'docs', 'mirai', 'tasks');
mkdirSync(join(dir, 'tickets'), { recursive: true });
writeFileSync(join(dir, 'epic-tasks.md'), `${fm({ id: 'SAMPLE-E1', type: 'epic', branches: 'epic', release: 'per-ticket' })}# Task list polish\n\nSix small changes to the task API, landed on one epic branch.\n`);
const tickets = {
  'SAMPLE-91': ['The task list sorts open tasks first', 'Open tasks come before done ones in the list.'],
  'SAMPLE-92': ['The task list caps titles at 120 characters', 'A longer title is cut with an ellipsis in the list.'],
  'SAMPLE-93': ['The task list says how many are open', 'The list answer carries the open count.'],
  'SAMPLE-94': ['A task keeps its creation time in the list', 'Each item carries created_at.'],
  'SAMPLE-95': ['The task list pages by 50', 'The list answer pages by 50 items.'],
  'SAMPLE-96': ['A done task says when it was done', 'Each done item carries done_at.'],
};
for (const [id, [title, what]] of Object.entries(tickets)) writeFileSync(join(dir, 'tickets', `${id}.md`), story(id, title, what, C, `GET /api/tasks shows it: ${title.toLowerCase()}.`, { epic: 'SAMPLE-E1' }));
mkdirSync(join(root, 'docs', 'mirai', 'tickets'), { recursive: true });
writeFileSync(join(root, 'docs', 'mirai', 'tickets', 'SAMPLE-101.md'), story('SAMPLE-101', 'The health check names its version', 'GET /api/health carries the app version.', 'backend/routes/api.php', 'GET /api/health shows a version.'));
git('add', '-A');
git('commit', '-qm', 'rehearsal (53): epic SAMPLE-E1 with SAMPLE-91..96, and SAMPLE-101, written by hand');
git('push', '-q', join(work, 'host.git'), 'HEAD:main');
git('update-ref', 'refs/remotes/origin/main', 'HEAD');
const { openStore } = await import(`${WT}/src/store/home.js`);
const { loadSigner } = await import(`${WT}/src/sign/signer.js`);
const { signHumanMove, readTicketStatus } = await import(`${WT}/src/store/tickets.js`);
const store = openStore({ cwd: root, env });
const signer = loadSigner(env, store);
for (const id of [...Object.keys(tickets), 'SAMPLE-101']) {
  const cur = readTicketStatus(store, id)?.status ?? null;
  if (cur?.state === 'ready-for-dev') continue;
  signHumanMove(store, signer, { ticket: id, state: 'ready-for-dev' }, { expectSeq: cur?.seq ?? null });
}
console.log('seeded SAMPLE-E1 (SAMPLE-91..96) and SAMPLE-101, ready-for-dev');
