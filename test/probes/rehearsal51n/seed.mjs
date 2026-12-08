// seed.mjs <work>: the rehearsal's three tickets, written by hand as BKT-59 was (spec "Done when" 2),
// committed and pushed to the stand-in host, and a 0.4.6-shape pin planted for SAMPLE-72 (signed with
// the probe's record key, the probe's store only). Then, per ticket: vera-ticket.mjs <work>
// docs/mirai/tickets/<id>.md, and `run.py <work> approve-<id> --answer 'a\]=>a' -- approve <id>`.
//   SAMPLE-70 (7x): test-only, BKT-59's shape: one existing test file changes, a date helper, a
//                   diff-fact AC (AC-SAMPLE-70.3). Plan, gate, run to the MR.
//   SAMPLE-71 (7y): a second test-only ticket; its plan is replaced at the gate by a BKT-59
//                   round-2 shape that fails the lint (badplan.mjs) for the F117 terminal check.
//   SAMPLE-72 (7z): a small story planned on kept 2.1.337, built after green.mjs moves to 2.1.339.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const work = process.argv[2];
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const root = join(work, 'repo');
const gitEnv = { PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' };
const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: gitEnv }).toString();
const fm = (o) => `---\n${Object.entries(o).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n`;
const base = { type: 'story', template: 'story@v3', repo: '"."', risk: 'normal', size: 'S', covers_fr: '[]', covers_ac: '[]', governed_by: '[]', after: '[]', e2e: 'false', ticket_type: 'Story', priority: 'normal' };
const tickets = {
  'SAMPLE-70': fm({ id: 'SAMPLE-70', ...base, verify: '"In backend/, php artisan test passes with the clock set to 2020-01-15 and to 2037-06-30."', files_likely: '[backend/tests/Feature/TaskApiTest.php]', tests: 'required', tdd: 'auto' }) + `# The task API tests don't depend on today's date

## Description

The task API tests in \`backend/tests/Feature/TaskApiTest.php\` build their tasks with the real
clock, so a run on another day could see other dates. They should run the same on any day: a small
helper in that test file freezes the clock, and the older tests use it. No application code changes.

## Acceptance criteria

- AC-SAMPLE-70.1: The task API tests pass in the past
  - Given the clock set to 2020-01-15 10:00
  - When the task API tests run
  - Then they all pass
- AC-SAMPLE-70.2: The task API tests pass in the future
  - Given the clock set to 2037-06-30 23:30
  - When the task API tests run
  - Then they all pass
- AC-SAMPLE-70.3: Only the task API test file changes
  - Given the ticket's change
  - When its diff is read
  - Then only \`backend/tests/Feature/TaskApiTest.php\` changes outside \`docs/\`

## Boundaries

- Limit: only \`backend/tests/Feature/TaskApiTest.php\` changes outside \`docs/\`; no application code.

## References

Not applicable — written by hand for the 51n rehearsal.

## Notes

Not applicable — no notes.
`,
  'SAMPLE-71': fm({ id: 'SAMPLE-71', ...base, verify: '"In backend/, php artisan test passes with the clock set to 2020-01-15."', files_likely: '[backend/tests/Feature/AuthTest.php]', tests: 'required', tdd: 'auto' }) + `# The auth tests don't depend on today's date

## Description

The auth tests in \`backend/tests/Feature/AuthTest.php\` use the real clock. A helper in that file
freezes it, and the older tests use it. No application code changes.

## Acceptance criteria

- AC-SAMPLE-71.1: The auth tests pass in the past
  - Given the clock set to 2020-01-15 10:00
  - When the auth tests run
  - Then they all pass

## Boundaries

- Limit: only \`backend/tests/Feature/AuthTest.php\` changes outside \`docs/\`.

## References

Not applicable — written by hand for the 51n rehearsal.

## Notes

Not applicable — no notes.
`,
  'SAMPLE-72': fm({ id: 'SAMPLE-72', ...base, verify: '"GET /api/tasks/summary answers 401 to a signed-out request."', files_likely: '[backend/tests/Feature/TaskSummaryTest.php]', tests: 'required', tdd: 'auto' }) + `# The task summary refuses a signed-out request

## Description

A request to the task summary without a sign-in is refused, as the task list is.

## Acceptance criteria

- AC-SAMPLE-72.1: A signed-out request is refused
  - Given no signed-in user
  - When the task summary is requested
  - Then the answer is 401 and holds no counts

## Boundaries

Not applicable — a test-and-route change, no limit beyond the AC.

## References

Not applicable — written by hand for the 51n rehearsal.

## Notes

Not applicable — no notes.
`,
};
mkdirSync(join(root, 'docs', 'mirai', 'tickets'), { recursive: true });
for (const [id, text] of Object.entries(tickets)) writeFileSync(join(root, 'docs', 'mirai', 'tickets', `${id}.md`), text);
git('add', '-A');
git('commit', '-qm', 'rehearsal (51n): tickets SAMPLE-70, 71, 72, written by hand');
git('push', '-q', join(work, 'host.git'), 'HEAD:main');
git('update-ref', 'refs/remotes/origin/main', 'HEAD');
// The 0.4.6 pin for SAMPLE-72: the shape 18h's writePin signed, naming kept 2.1.337.
const { openStore } = await import(`${WT}/src/store/home.js`);
const { loadSigner } = await import(`${WT}/src/sign/signer.js`);
const { signObject } = await import(`${WT}/src/sign/sign.js`);
const { testedClaude } = await import(`${WT}/src/redteam/tested.js`);
const store = openStore({ cwd: root, env });
const kept = await testedClaude({ env, store });
const signer = loadSigner(env, store);
const pin = signObject({ schema_version: 1, ticket: 'SAMPLE-72', version: kept.version, sha256: kept.sha256, path: kept.path, pinned_at: new Date().toISOString() }, signer, { context: `mirai/ticket-claude/1:${store.repoId}` });
mkdirSync(join(store.dir, 'tickets', 'SAMPLE-72'), { recursive: true, mode: 0o700 });
writeFileSync(join(store.dir, 'tickets', 'SAMPLE-72', 'claude-code.json'), `${JSON.stringify(pin, null, 2)}\n`, { mode: 0o600 });
console.log(`seeded SAMPLE-70..72; SAMPLE-72's 0.4.6 pin names ${kept.version}`);
