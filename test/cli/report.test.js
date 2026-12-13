import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { EXIT } from '../../src/cli/exit-codes.js';
import { reportFiles } from '../../src/reports/save.js';
import { tty } from '../proofs/fixture.js';
import { GREEN, reportRun } from '../helpers/report-run.js';

// Unit 56 (56-7): mirai report [<run-id>] [--json] [--open]; --m1 and --qa as aliases of metrics'.

test('56-7: each form: the text view rebuilt now, --json the model, --open opens the page once; the aliases byte-equal', async () => {
  const { f, r, store } = await reportRun();
  const extra = { redTeamStatus: GREEN, reportTeam: null };
  const text = await tty(['report'], f.io, [], extra);
  assert.equal(text.code, EXIT.OK);
  // Rebuilt from the store (C12): the stand-in plans wrote nothing, so the tickets read as ready.
  assert.match(text.out, /\nThe rest\n {2}PMT-31: ready-for-dev/);
  assert.match(text.out, /^Next: mirai run --plan --all$/m);
  // The file saved at the run's end keeps its end state (the waits the run handed over).
  assert.match(readFileSync(reportFiles(store, r.runId).txt, 'utf8'), /\nNeeds you\n {2}PMT-31 waits for your plan approval/);
  assert.equal((text.out.match(/^Next:/gm) ?? []).length, 1);
  assert.match(text.out, /the page: file:\/\/\/.*\/reports\/r-[0-9a-f-]+\.html\n$/);
  const named = await tty(['report', r.runId], f.io, [], extra);
  assert.equal(named.out.replace(/\(as of [^)]+\)/g, ''), text.out.replace(/\(as of [^)]+\)/g, ''));
  const json = JSON.parse((await tty(['report', '--json'], f.io, [], extra)).out);
  assert.equal(json.schema, 'report/2');
  assert.equal(json.run.id, r.runId);
  assert.ok(json.rest.notes.length >= 0);
  const opened = [];
  const o = await tty(['report', '--open'], f.io, [], { ...extra, openFile: (p) => { opened.push(p); return { ok: true }; } });
  assert.equal(o.code, EXIT.OK);
  assert.deepEqual(opened, [reportFiles(store, r.runId).html]);
  assert.match(readFileSync(reportFiles(store, r.runId).latest, 'utf8'), /<meta http-equiv="Content-Security-Policy"/);
  for (const flag of ['--m1', '--qa']) {
    const a = await tty(['report', flag], f.io, [], extra);
    const b = await tty(['metrics', flag], f.io, [], extra);
    assert.equal(a.out, b.out, flag);
    assert.equal(a.code, b.code, flag);
  }
  assert.equal((await tty(['report', 'nope'], f.io, [], extra)).code, EXIT.USAGE);
});
