import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { atomicWrite, ensurePrivateDir } from '../store/files.js';
import { openStore } from '../store/home.js';
import { withSeq } from '../store/journal.js';
import { reportModel } from './model.js';
import { REPORTS } from './run-report.js';
import { renderHtml } from './views/html.js';
import { renderText } from './views/text.js';

// Unit 56 (56-5, C2, K1): the report saved when a run ends: `<store>/reports/<run-id>.json` (the
// model), `.txt` (the text view) and `.html` (the page), each written atomically, 0600, in the
// private reports folder; `latest.html` is replaced by the newest page. It replaces 29a's
// `STEPS.writeRunReport` where driveQueue and driveTicket already call it (after `run_finished`,
// before 55's notification). A failure is the caller's note plus a `report_failed` line, never the
// run's outcome. The page is local only: never sent, never committed.

export const LATEST = 'latest.html';
export const reportFiles = (store, runId) => ({ json: join(store.dir, REPORTS, `${runId}.json`), txt: join(store.dir, REPORTS, `${runId}.txt`), html: join(store.dir, REPORTS, `${runId}.html`), latest: join(store.dir, REPORTS, LATEST) });

const runLine = (store, runId, line) => {
  try {
    withSeq(store, ({ take, runLine: put }) => put(runId, take(), { item: 'run', ...line }));
  } catch {
    // a record only
  }
};

// Writes the three files from one model. Returns their paths. `log`: write `report_saved`.
export function saveReport(store, model, { render = { text: renderText, html: renderHtml }, log = true } = {}) {
  const p = reportFiles(store, model.run.id);
  const text = render.text(model);
  const html = render.html(model);
  ensurePrivateDir(join(store.dir, REPORTS));
  atomicWrite(p.json, `${JSON.stringify(model, null, 2)}\n`);
  atomicWrite(p.txt, text);
  atomicWrite(p.html, html);
  atomicWrite(p.latest, html);
  if (log) runLine(store, model.run.id, { event: 'report_saved', run: model.run.id, partial: model.partial === true, files: [`${model.run.id}.json`, `${model.run.id}.txt`, `${model.run.id}.html`] });
  return { ...p, text };
}

// The `report_failed` line (why: one line, ≤ 200 chars, no URL).
export function logReportFailed(store, runId, err) {
  const why = String(err?.message ?? err ?? 'failed').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/[a-z][a-z0-9+.-]*:\/\/\S*/gi, '<link>').trim().slice(0, 200) || 'failed';
  runLine(store, runId, { event: 'report_failed', why });
}

// The page's file:// link (K2: a store path with a space is %20, which the notifier keeps).
export const pageLink = (path) => (path ? pathToFileURL(path).href : null);

// STEPS.writeRunReport (56-5): builds the model, saves the files, returns { html, model, link }.
// `partial`: a running run (C3, K5). `extra`: what only the run's end knows ({ notes, waits }).
export async function writeEndReport({ cwd, env, runId, extra = {}, hostOf = null, redTeam = undefined, now = () => new Date(), render, team, week }) {
  const store = openStore({ cwd, env });
  try {
    const model = await reportModel({ cwd, env, runId, extra, hostOf, now, ...(redTeam ? { redTeam } : {}), ...(team !== undefined ? { team } : {}), ...(week ? { week } : {}) });
    const p = saveReport(store, model, render ? { render } : {});
    return { html: p.html, model, link: pageLink(p.html) };
  } catch (err) {
    logReportFailed(store, runId, err);
    if (err && typeof err === 'object') err.reportFailedLogged = true;
    throw err;
  }
}
