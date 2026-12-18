import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';

import { writeEndReport, reportFiles } from '../../src/reports/save.js';
import { readRunLog } from '../../src/store/run-log.js';
import { readRunState } from '../../src/store/run.js';
import { GREEN, reportRun } from '../helpers/report-run.js';

// Unit 56 (56-5): the report saved when a run ends: model, text and page, 0600, latest.html; a
// failure is a `report_failed` line and never the run's outcome.

test('56-5: the three files and latest.html, each 0600 in the private reports folder', async () => {
  const { r, store } = await reportRun();
  const p = reportFiles(store, r.runId);
  for (const k of ['json', 'txt', 'html', 'latest']) {
    assert.ok(existsSync(p[k]), k);
    assert.equal(statSync(p[k]).mode & 0o777, 0o600, k);
  }
  assert.equal(statSync(p.html.replace(/\/[^/]+$/, '')).mode & 0o777, 0o700);
  const model = JSON.parse(readFileSync(p.json, 'utf8'));
  assert.equal(model.schema, 'report/2');
  assert.equal(model.partial, false);
  assert.equal(readFileSync(p.latest, 'utf8'), readFileSync(p.html, 'utf8'));
  assert.match(readFileSync(p.txt, 'utf8'), /^Next: mirai approve PMT-31 --plan$/m);
  const saved = readRunLog(store, r.runId).lines.filter((l) => l.event === 'report_saved');
  assert.deepEqual(saved.at(-1).files, [`${r.runId}.json`, `${r.runId}.txt`, `${r.runId}.html`]);
  assert.equal(saved.at(-1).partial, false);
  assert.ok(saved.length >= 2, 'the partial ones before each wait notification, then the end one');
});

test('56-5: a failing renderer → report_failed; the run\'s state and outcome unchanged; the notification goes without a link', async () => {
  const boom = (o) => writeEndReport({ ...o, redTeam: GREEN, team: null, render: { text: () => { throw new Error('renderer broke at /Users/x/secret'); }, html: () => '' } });
  const { r, store, sent } = await reportRun({ saver: boom });
  assert.equal(r.outcome, 'finished');
  assert.equal(readRunState(store).state, 'finished');
  const failed = readRunLog(store, r.runId).lines.filter((l) => l.event === 'report_failed');
  assert.ok(failed.length >= 1);
  assert.match(failed.at(-1).why, /renderer broke/);
  assert.ok(r.notes.some((n) => /the run's report wasn't saved/.test(n)));
  const end = sent.find((s) => s.event === 'run-ended');
  assert.ok(end && !end.open, 'no link after a failed save');
  assert.ok(!existsSync(reportFiles(store, r.runId).html));
});
