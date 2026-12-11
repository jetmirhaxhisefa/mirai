// (seed.mjs's helpers)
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
// seed-e2.mjs <work> (R10): a second epic, SAMPLE-E2 (SAMPLE-102..104), committed on A's main and
// pushed; B's main follows; the tickets ready-for-dev in both stores (each with its own key).
const dir = join(root, 'docs', 'mirai', 'health');
mkdirSync(join(dir, 'tickets'), { recursive: true });
writeFileSync(join(dir, 'epic-health.md'), `${fm({ id: 'SAMPLE-E2', type: 'epic', branches: 'epic', release: 'per-ticket' })}# Health notes\n\nThree small notes, landed by two laptops.\n`);
const ids = { 'SAMPLE-102': 'The health note names the app', 'SAMPLE-103': 'The health note names the database', 'SAMPLE-104': 'The health note names the queue' };
for (const [id, title] of Object.entries(ids)) writeFileSync(join(dir, 'tickets', `${id}.md`), story(id, title, title + '.', `backend/notes/${id}.txt`, `${title}.`, { epic: 'SAMPLE-E2' }));
git('switch', '-q', 'main');
git('add', '-A');
git('commit', '-qm', 'rehearsal (53): epic SAMPLE-E2 with SAMPLE-102..104');
git('push', '-q', join(work, 'host.git'), 'HEAD:main');
git('update-ref', 'refs/remotes/origin/main', 'HEAD');
const envB = JSON.parse(readFileSync(join(work, 'b', 'env.json'), 'utf8'));
const gitB = (...a) => execFileSync('/usr/bin/git', a, { cwd: join(work, 'b', 'repo'), env: { ...gitEnv, HOME: envB.HOME } }).toString();
gitB('fetch', '-q', join(work, 'host.git'), 'main:refs/remotes/origin/main');
if (gitB('symbolic-ref', '--short', 'HEAD').trim() === 'main') gitB('merge', '-q', '--ff-only', 'refs/remotes/origin/main');
else gitB('update-ref', 'refs/heads/main', 'refs/remotes/origin/main');
const { openStore } = await import(`${WT}/src/store/home.js`);
const { loadSigner } = await import(`${WT}/src/sign/signer.js`);
const { signHumanMove, readTicketStatus } = await import(`${WT}/src/store/tickets.js`);
for (const [e, r] of [[env, root], [envB, join(work, 'b', 'repo')]]) {
  const store = openStore({ cwd: r, env: e });
  const signer = loadSigner(e, store);
  for (const id of Object.keys(ids)) {
    const cur = readTicketStatus(store, id)?.status ?? null;
    if (cur?.state !== 'ready-for-dev') signHumanMove(store, signer, { ticket: id, state: 'ready-for-dev' }, { expectSeq: cur?.seq ?? null });
  }
}
console.log('seeded SAMPLE-E2 (SAMPLE-102..104), ready-for-dev on A and B');
