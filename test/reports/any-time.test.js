import { test } from 'node:test';
import assert from 'node:assert/strict';

import { renderText } from '../../src/reports/views/text.js';
import { reportRun } from '../helpers/report-run.js';

// Unit 56 (56-44, Jet): a run ending at 14:00 and one ending at 03:00 give the same report: the
// seeded 3-ticket run of 55-40, every event shifted by the same amount → models equal but for
// `as_of` and the times shown; the same sections, items, order, numbers and Next.

const strip = (m, runId) => JSON.parse(JSON.stringify(m).split(runId).join('<run>')
  .replace(/\(as of \d\d:\d\d, \d{1,2} [A-Z][a-z]{2}\)/g, '(as of <time>)')
  .replace(/file:\/\/\/[^"]+\/store\//g, 'file:///<store>/')
  .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z/g, '<iso>'));

async function at(hour) {
  const { r } = await reportRun({ start: new Date(2026, 11, 10, hour, 0, 0) });
  return { model: r.report.model, runId: r.runId };
}

test('56-44: 14:00 and 03:00 give the same report', async () => {
  const day = await at(14);
  const night = await at(3);
  assert.notEqual(day.model.as_of, night.model.as_of);
  assert.deepEqual(strip(night.model, night.runId), strip(day.model, day.runId));
  assert.equal(renderText(strip(night.model, night.runId)), renderText(strip(day.model, day.runId)));
  assert.equal(day.model.next.line, 'mirai approve PMT-31 --plan');
  assert.deepEqual(day.model.needs_you.map((i) => i.key), ['PMT-31', 'PMT-32', 'PMT-33']);
});
