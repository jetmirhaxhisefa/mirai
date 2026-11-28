import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { REGISTRY_DIR } from '../../src/cli/commands/lint.js';
import { mintLaunchToken } from '../../src/agent/requests.js';
import { openStore } from '../../src/store/home.js';
import { readJournal } from '../../src/store/journal.js';
import { runInvestigation } from '../../src/investigate/run.js';
import { answerOf, runInvestigations, waitingInvestigations } from '../../src/investigate/summary.js';
import { runReportData } from '../../src/reports/run-report.js';
import { appendRunLineRaw } from '../../src/store/run-log.js';
import { renderRunReport } from '../../src/reports/render.js';
import { approvedTicket, tty } from '../proofs/fixture.js';

// Unit 42b, T7: an investigation waiting for your choice in `mirai status`, and a line per
// investigation in the run's report (its key, its answer's first sentence or why it failed, the
// command). A stand-in launcher; no model runs.

const INV = readFileSync(join(REGISTRY_DIR, 'examples', 'investigation.md'), 'utf8').replace(/PMT-14/g, 'PMT-40').replace('web: true\n', '');
const CODE = 'app/Team.php';
const RUN = 't-20261128-101500-a1b2c3';
const FINDING = (quote = '// one') => `## Looked at

- \`${CODE}\`: the code the question is about

## Finding

The code has **two** comment lines [C-1], and its unit tests pass [T-1]. Nothing else is needed.

## Next steps

- Nothing: the question is answered.

## Sources

- **C-1:** \`${CODE}\` lines 2–3 — "${quote}"
- **T-1:** run_tests run \`${RUN}\`, level \`unit\` — pass
`;

async function fixture() {
  const f = await approvedTicket({ extra: { 'docs/mirai/tickets/PMT-40.md': INV } });
  const a = await tty(['approve', 'PMT-40', '--file', 'docs/mirai/tickets/PMT-40.md'], f.io, ['a', 'PMT-40']);
  assert.equal(a.code, 0, a.err);
  f.git('switch', '-qc', 'investigate-pmt-40');
  return { ...f, store: openStore(f.io) };
}

// The run's log as the real launcher writes it (a stand-in launcher writes none): started, finished.
function runLog(store, runId) {
  appendRunLineRaw(store, runId, 1, { event: 'run_started', item: 'run', preset: 'supervised', plan: 'max-20x' });
  appendRunLineRaw(store, runId, 2, { event: 'run_state', item: 'run', from: 'running', to: 'finished' });
}

function stand(store, results) {
  let n = 0;
  return async () => {
    const i = n++;
    const launchId = `2026112810150${i}-0000000${i}`;
    const dir = join(store.dir, 'tests', RUN);
    mkdirSync(dir, { recursive: true });
    if (i === 0) writeFileSync(join(dir, 'result.json'), JSON.stringify({ id: RUN, name: 'unit', outcome: 'pass', launch_id: launchId }));
    return { outcome: 'ok', launchId, line: { tier: 'standard', model: 'claude-sonnet-5-5' }, collected: results[i] };
  };
}

test('42b T7: the answer is the Finding\'s first sentence, without its citations or marks', () => {
  assert.equal(answerOf(FINDING()), 'The code has two comment lines, and its unit tests pass.');
  assert.equal(answerOf('## Finding\n\nNot reviewed: closed without a follow-up\n\nUse the queue [C-2]\n'), 'Use the queue');
  assert.equal(answerOf('## Looked at\n\n- x\n'), null);
  assert.equal(answerOf(`## Finding\n\n${'word '.repeat(80)}.\n`).length, 200);
  assert.equal(answerOf(`## Finding\n\nThe key is sk-ant-oat01-${'Ag3_-k'.repeat(16)} in the file.\n`), null, 'never a token');
});

test('42b T7: only in-review tickets whose last investigation run is done wait for your choice; a run\'s lines are its own', () => {
  const events = [
    { type: 'investigation', item: 'A-1', run_id: 'r-1', state: 'running' },
    { type: 'investigation', item: 'A-1', run_id: 'r-1', state: 'done', answer: 'Yes.' },
    { type: 'investigation', item: 'A-2', run_id: 'r-1', state: 'failed', why: 'the lint' },
    { type: 'investigation', item: 'A-3', run_id: 'r-2', state: 'done' },
  ];
  const rows = [{ ticket: 'A-1', state: 'in-review' }, { ticket: 'A-2', state: 'ready-for-dev' }, { ticket: 'A-3', state: 'in-review' }, { ticket: 'B-1', state: 'in-review' }];
  assert.deepEqual(waitingInvestigations(rows, events), [
    { ticket: 'A-1', answer: 'Yes.', command: 'mirai investigate A-1 --decide' },
    { ticket: 'A-3', answer: null, command: 'mirai investigate A-3 --decide' },
  ]);
  assert.deepEqual(runInvestigations(events, 'r-1'), [
    { ticket: 'A-1', state: 'done', text: 'Yes.', command: 'mirai investigate A-1 --decide' },
    { ticket: 'A-2', state: 'failed', text: 'failed: the lint', command: 'mirai investigate A-2' },
  ]);
});

test('42b T7: after a run, mirai status lists the investigation with its answer and --decide; the run\'s report has its line', async () => {
  const f = await fixture();
  const r = await runInvestigation({ cwd: f.root, env: f.env, key: 'PMT-40', nextToken: mintLaunchToken, launch: stand(f.store, [{ text: FINDING() }]) });
  assert.equal(r.state, 'done', r.why);
  const line = readJournal(f.store).events.filter((e) => e.type === 'investigation').at(-1);
  assert.equal(line.answer, 'The code has two comment lines, and its unit tests pass.');

  const s = await tty(['status'], f.io);
  assert.match(s.out, /investigations waiting for your choice:\n {2}PMT-40 +The code has two comment lines, and its unit tests pass\.\n +choose: mirai investigate PMT-40 --decide\n/);
  const j = JSON.parse((await tty(['status', '--json'], f.io)).out);
  assert.deepEqual(j.waiting_for_your_choice, [{ ticket: 'PMT-40', answer: 'The code has two comment lines, and its unit tests pass.', command: 'mirai investigate PMT-40 --decide' }]);

  runLog(f.store, r.run_id);
  const data = await runReportData({ cwd: f.root, env: f.env, runId: r.run_id, redTeam: async () => ({ state: 'green' }) });
  assert.deepEqual(data.investigations, [{ ticket: 'PMT-40', state: 'done', text: 'The code has two comment lines, and its unit tests pass.', command: 'mirai investigate PMT-40 --decide' }]);
  const text = renderRunReport(data, { format: 'text' });
  assert.match(text, /Investigations\n-+\n\n- PMT-40: The code has two comment lines, and its unit tests pass\. Choose what it leads to: mirai investigate PMT-40 --decide\n/);
  assert.match(renderRunReport(data, { format: 'markdown' }), /## Investigations\n\n- PMT-40: .* Choose what it leads to: `mirai investigate PMT-40 --decide`\n/);
});

test('42b T7: a failed run: no status line, and the report says why and how to run it again', async () => {
  const f = await fixture();
  const r = await runInvestigation({ cwd: f.root, env: f.env, key: 'PMT-40', nextToken: mintLaunchToken, launch: stand(f.store, [{ text: FINDING('nope') }, { text: FINDING('still nope') }]) });
  assert.equal(r.state, 'failed');
  const s = await tty(['status'], f.io);
  assert.doesNotMatch(s.out, /waiting for your choice/);
  runLog(f.store, r.run_id);
  const data = await runReportData({ cwd: f.root, env: f.env, runId: r.run_id, redTeam: async () => ({ state: 'green' }) });
  assert.equal(data.investigations.length, 1);
  assert.match(data.investigations[0].text, /^failed: the finding still has 1 lint problem/);
  assert.match(renderRunReport(data, { format: 'text' }), /- PMT-40: failed: .* Run it again: mirai investigate PMT-40\n/);
});

test('42b T7: a report saved before 42b (no investigations) still renders, with None.', () => {
  const data = { run: { id: 'r-20261024-010203-abc1', date: '2026-10-24', preset: 'supervised', state: 'finished' }, done: [], parked: [], paused: [], followups: [], usage: [], inbox: [], template_gaps: [], known_failures: [], branch_warnings: [], clean_due: false };
  assert.match(renderRunReport(data, { format: 'text' }), /Investigations\n-+\n\nNone\./);
});
