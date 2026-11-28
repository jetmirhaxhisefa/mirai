import { test } from 'node:test';
import assert from 'node:assert/strict';

import { findingSections, lintFinding } from '../../src/lint/finding.js';

// Unit 42b, T4: the finding's lint (Scope 4).

const FILE = ['<?php', '', 'namespace App\\Jobs;', '', 'class ImportCsv implements ShouldQueue', '{', '    public $timeout = 600;', '}'].join('\n');
const RUN = 't-20261128-101500-a1b2c3';
const ctx = (over = {}) => ({
  readAt: (p) => (p === 'app/Jobs/ImportCsv.php' ? FILE : null),
  testRun: (id) => (id === RUN ? { level: 'unit', outcome: 'pass', launch: 'L1' } : null),
  launches: ['L1'],
  research: { sources: new Map([['S-1', { url: 'https://laravel.com/docs/11.x/queues', quote: 'Laravel queues' }]]), evidence: [{ url: 'https://laravel.com/docs/11.x/queues', result: 'Laravel queues provide a unified API across a variety of queue backends.' }] },
  ...over,
});
const finding = (o = {}) => [
  '## Looked at', '', o.looked ?? '- `app/Jobs/ImportCsv.php`: the import job', '',
  '## Finding', '', o.finding ?? 'The import already runs on the queue [C-1], and its tests pass [T-1].\nThe queue API is the same on every backend [S-1].', '',
  '## Next steps', '', o.next ?? '- Nothing: the question is answered.', '',
  '## Sources', '', ...(o.sources ?? [
    '- **C-1:** `app/Jobs/ImportCsv.php` lines 5–7 — "class ImportCsv implements ShouldQueue"',
    `- **T-1:** run_tests run \`${RUN}\`, level \`unit\` — pass`,
    '- **S-1:** web, from research.md: [Queues](https://laravel.com/docs/11.x/queues) — "a unified API across a variety of queue backends"',
    '- **Start:** the import job, the planner\'s',
  ]), '',
].join('\n');
const codes = (text, c = ctx()) => lintFinding(text, c).map((p) => p.code);

test('42b T4: a clean finding passes, with its code, test and web sources checked', () => {
  assert.deepEqual(lintFinding(finding(), ctx()), []);
  assert.deepEqual([...findingSections(finding()).sections.keys()], ['Looked at', 'Finding', 'Next steps', 'Sources']);
  // Without a record, only the shape is checked.
  assert.deepEqual(lintFinding(finding(), {}), []);
});

test('42b T4: each failing case: no sources, a claim without one, an undefined id, a section missing, empty or "Not applicable", out of order or extra', () => {
  assert.ok(codes(finding({ finding: 'It runs on the queue.', sources: ['- **Start:** the job'] })).includes('finding-no-sources'));
  assert.ok(codes(finding({ finding: 'It runs on the queue [C-1].\n\nAnd the tests pass.' })).includes('finding-cite'));
  assert.ok(lintFinding(finding({ finding: 'It runs on the queue [C-9].' }), ctx()).some((p) => /cites C-9, which Sources doesn't define/.test(p.reason)));
  assert.ok(codes(finding().replace('## Next steps', '## Later')).includes('finding-section'));
  assert.ok(lintFinding(finding({ next: 'Not applicable — written by the investigation run.' }), ctx()).some((p) => /"Next steps" says "Not applicable"/.test(p.reason)));
  assert.ok(lintFinding(finding({ looked: '' }), ctx()).some((p) => /"Looked at" is empty/.test(p.reason)));
  const swapped = finding().replace('## Looked at', '## X').replace('## Next steps', '## Looked at').replace('## X', '## Next steps');
  assert.ok(lintFinding(swapped, ctx()).some((p) => /out of order/.test(p.reason)));
  assert.ok(lintFinding(`${finding()}\n## Extra\n\nmore\n`, ctx()).some((p) => /"Extra" isn't one of/.test(p.reason)));
  assert.ok(codes(finding({ sources: ['- **C-1:** app/Jobs/ImportCsv.php — no backticks', `- **T-1:** run_tests run \`${RUN}\`, level \`unit\` — pass`, '- **S-1:** web, from research.md: [Queues](https://laravel.com/docs/11.x/queues) — "a unified API across a variety of queue backends"'] })).includes('finding-source'));
  // A source never cited.
  assert.ok(codes(finding({ finding: 'It runs on the queue [C-1] and the tests pass [T-1].' })).includes('finding-uncited'));
});

test('42b T4: the code quote must be in those lines of that file at the run\'s commit', () => {
  const src = (line) => finding({ sources: [line, `- **T-1:** run_tests run \`${RUN}\`, level \`unit\` — pass`, '- **S-1:** web, from research.md: [Queues](https://laravel.com/docs/11.x/queues) — "a unified API across a variety of queue backends"'] });
  const reasons = (line) => lintFinding(src(line), ctx()).map((p) => p.reason).join('\n');
  assert.match(reasons('- **C-1:** `app/Jobs/ImportCsv.php` lines 1–3 — "class ImportCsv implements ShouldQueue"'), /quote isn't in lines 1–3/);
  assert.match(reasons('- **C-1:** `app/Jobs/Gone.php` lines 1–3 — "class Gone extends Job"'), /isn't in the project at the run's commit/);
  assert.match(reasons('- **C-1:** `app/Jobs/ImportCsv.php` lines 5–90 — "class ImportCsv implements ShouldQueue"'), /past the end/);
  assert.match(reasons('- **C-1:** `../secrets.php` lines 1–2 — "class Secret extends X"'), /isn't a file of the project/);
  assert.match(reasons('- **C-1:** `.env` lines 1–2 — "APP_KEY=base64"'), /isn't a file of the project/);
  // One line, and quotes compared with spaces and quote marks folded.
  assert.equal(reasons('- **C-1:** `app/Jobs/ImportCsv.php` line 7 — "public  $timeout = 600;"'), '');
});

test('42b T4: a test run must exist, be this investigation\'s, at that level, with that result', () => {
  const src = (line) => finding({ sources: ['- **C-1:** `app/Jobs/ImportCsv.php` lines 5–7 — "class ImportCsv implements ShouldQueue"', line, '- **S-1:** web, from research.md: [Queues](https://laravel.com/docs/11.x/queues) — "a unified API across a variety of queue backends"'] });
  const reasons = (line, c = ctx()) => lintFinding(src(line), c).map((p) => p.reason).join('\n');
  assert.match(reasons('- **T-1:** run_tests run `t-20261128-101500-ffffff`, level `unit` — pass'), /doesn't exist/);
  assert.match(reasons(`- **T-1:** run_tests run \`${RUN}\`, level \`e2e\` — pass`), /ran level unit, not e2e/);
  assert.match(reasons(`- **T-1:** run_tests run \`${RUN}\`, level \`unit\` — fail`), /ended pass, not fail/);
  assert.match(reasons(`- **T-1:** run_tests run \`${RUN}\`, level \`unit\` — pass`, ctx({ launches: ['L2'] })), /isn't one of this investigation's/);
});

test('42b T4: a web source must be research.md\'s, its quote in what that fetch returned; none without a web launch', () => {
  const src = (line) => finding({ sources: ['- **C-1:** `app/Jobs/ImportCsv.php` lines 5–7 — "class ImportCsv implements ShouldQueue"', `- **T-1:** run_tests run \`${RUN}\`, level \`unit\` — pass`, line] });
  const reasons = (line, c = ctx()) => lintFinding(src(line), c).map((p) => p.reason).join('\n');
  assert.match(reasons('- **S-1:** web, from research.md: [Other](https://example.com/x) — "a unified API across a variety"'), /isn't one of research\.md's sources/);
  assert.match(reasons('- **S-1:** web, from research.md: [Queues](https://laravel.com/docs/11.x/queues) — "queues are always synchronous"'), /quote isn't in what the research run's fetch/);
  assert.match(reasons('- **S-1:** web, from research.md: [Queues](https://laravel.com/docs/11.x/queues) — "a unified API across a variety of queue backends"', ctx({ research: null })), /had no web launch/);
});
