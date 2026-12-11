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
// seed-r8.mjs <work> (R8): SAMPLE-105 (its plan changes .mirai/config.toml) and SAMPLE-106 (adds a
// public key) in SAMPLE-E2, committed on A's main and pushed, ready-for-dev on A.
const dir = join(root, 'docs', 'mirai', 'health');
const ids = { 'SAMPLE-105': ['The gate drops the node pack', '.mirai/config.toml'], 'SAMPLE-106': ['A key file added by a ticket', '.mirai/keys/k-r8.pub'] };
for (const [id, [title, path]] of Object.entries(ids)) writeFileSync(join(dir, 'tickets', `${id}.md`), story(id, title, title + '.', path, `${title}.`, { epic: 'SAMPLE-E2' }));
git('switch', '-q', 'main');
git('add', '-A');
git('commit', '-qm', 'rehearsal (53): SAMPLE-105, SAMPLE-106 for R8');
git('push', '-q', join(work, 'host.git'), 'HEAD:main');
git('update-ref', 'refs/remotes/origin/main', 'HEAD');
const { openStore } = await import(`${WT}/src/store/home.js`);
const { loadSigner } = await import(`${WT}/src/sign/signer.js`);
const { signHumanMove, readTicketStatus } = await import(`${WT}/src/store/tickets.js`);
const store = openStore({ cwd: root, env });
const signer = loadSigner(env, store);
for (const id of Object.keys(ids)) {
  const cur = readTicketStatus(store, id)?.status ?? null;
  if (cur?.state !== 'ready-for-dev') signHumanMove(store, signer, { ticket: id, state: 'ready-for-dev' }, { expectSeq: cur?.seq ?? null });
}
console.log('seeded SAMPLE-105, SAMPLE-106 (SAMPLE-E2), ready-for-dev on A');
