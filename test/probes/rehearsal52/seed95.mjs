// seed95.mjs <work> (R5): SAMPLE-95, a story whose AC needs the clock moved, written by hand,
// committed and pushed. Then: vera-ticket.mjs and run.py … approve SAMPLE-95 --file ….
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const work = process.argv[2];
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const root = join(work, 'repo');
const gitEnv = { PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' };
const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: gitEnv }).toString();
const text = `---
id: SAMPLE-95
type: story
template: story@v3
repo: "."
risk: normal
size: S
covers_fr: []
covers_ac: []
governed_by: []
after: []
e2e: false
ticket_type: Story
priority: normal
tests: required
tdd: auto
verify: "GET /api/holidays on 2027-03-01 lists 2027's public holidays."
files_likely: [backend/app/Http/Controllers/HolidayController.php, backend/routes/api.php]
---
# The holiday list follows the current year

## Description

A signed-in user's holiday list (GET /api/holidays) shows the public holidays of the current year: New Year's Day (01-01), Labour Day (05-01) and Christmas Day (12-25), each with its date in that year.

## Acceptance criteria

- AC-SAMPLE-95.1: The holiday list shows the current year's holidays
  - Given a signed-in user
  - When the request is made on 2027-03-01
  - Then the answer lists 2027-01-01, 2027-05-01 and 2027-12-25, and no other year's dates
- AC-SAMPLE-95.2: The holiday list refuses a signed-out request
  - Given no signed-in user
  - When the request is made
  - Then the answer is 401 and holds no holiday data

## Boundaries

Only the holiday endpoint, its route and its tests change; the holidays are a fixed list in the code, no table.

## References

Not applicable — written by hand for the 52 rehearsal (R5).

## Notes

Not applicable — no notes.
`;
writeFileSync(join(root, 'docs', 'mirai', 'tickets', 'SAMPLE-95.md'), text);
git('add', '-A');
git('commit', '-qm', 'rehearsal (52): ticket SAMPLE-95, written by hand');
git('push', '-q', join(work, 'host.git'), 'HEAD:main');
git('update-ref', 'refs/remotes/origin/main', 'HEAD');
console.log('seeded SAMPLE-95');
