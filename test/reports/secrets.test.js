import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { reportFiles, writeEndReport } from '../../src/reports/save.js';
import { appendEvent } from '../../src/store/journal.js';
import { GREEN, reportRun, threeTickets } from '../helpers/report-run.js';

// Unit 56 (56-29, C13; Jet: nothing secret in any view): a store whose notes, gaps, feedback and the
// run's own notes carry an AWS key, a .env line, a code block and an absolute path → none of them in
// the model, the text or the page (a byte search over all three).

const AKIA = 'AKIAIOSFODNN7EXAMPLE';
const ENV_VALUE = 'hunter2-db-password-9f8e7d';
const CODE = '```js\nconst secret = process.env.DB_PASSWORD;\n```';
const ABS = '/Users/x/private/clients/acme/contract.pdf';

test('56-29: no secret, code, .env value or absolute path in the model, the text or the page', async () => {
  const f = await threeTickets();
  writeFileSync(join(f.root, '.env'), `DB_PASSWORD=${ENV_VALUE}\n`);
  const { store } = { store: (await import('../../src/store/home.js')).openStore(f.io) };
  appendEvent(store, { type: 'note', by: 'script', message: `park note: key ${AKIA} at ${ABS}` });
  appendEvent(store, { type: 'template_gap', by: 'script', template: 'prd', section: 'Scope', message: `follow-up claim: ${CODE}` });
  appendEvent(store, { type: 'feedback', by: 'script', ticket: 'PMT-31', text: `handover summary: wrote ${ABS}; DB_PASSWORD=${ENV_VALUE}` });
  const saver = (o) => writeEndReport({ ...o, redTeam: GREEN, team: null, extra: { ...o.extra, notes: [...(o.extra?.notes ?? []), `a note naming ${ABS} and ${AKIA} and DB_PASSWORD=${ENV_VALUE}`] } });
  const { r } = await reportRun({ f, saver });
  const p = reportFiles(store, r.runId);
  const all = ['json', 'txt', 'html'].map((k) => readFileSync(p[k], 'utf8'));
  for (const [i, text] of all.entries()) {
    for (const bad of [AKIA, ENV_VALUE, 'process.env.DB_PASSWORD', '```', ABS, '/Users/x']) assert.ok(!text.includes(bad), `${['model', 'text', 'page'][i]} holds ${bad}`);
  }
  assert.doesNotMatch(all[2], /<script/i);
  assert.doesNotMatch(all[2], /(src|href)="https?:\/\/(?!github\.com|gitlab\.com)/);
});
