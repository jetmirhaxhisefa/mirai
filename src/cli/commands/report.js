import { join } from 'node:path';

import { EXIT } from '../exit-codes.js';
import { UsageError } from '../errors.js';
import { renderRunReport } from '../../reports/render.js';
import { readSavedReport, REPORTS, runReportData } from '../../reports/run-report.js';
import { reportModel } from '../../reports/model.js';
import { pageLink, reportFiles } from '../../reports/save.js';
import { renderHtml } from '../../reports/views/html.js';
import { renderText } from '../../reports/views/text.js';
import { openFile } from '../../os/open.js';
import { atomicWrite, ensurePrivateDir } from '../../store/files.js';
import { openStore } from '../../store/home.js';
import { runIds } from '../../store/run-log.js';
import { plain } from '../../status/text.js';
import { writeEnd } from '../../agent/requests.js';

// The session's end record of `mirai report` (R8): what the report says, in words.
export function sessionReportEnd(model, link) {
  const you = model.needs_you.filter((n) => n.command).slice(0, 5).map((n) => ({ say: 'in your terminal', command: n.command }));
  const ready = model.ready.length;
  return { outcome: 'done', state: `done: ${model.header.lines.at(-1) ?? `run ${model.run.id}`}`.slice(0, 300), happened: `${model.needs_you.length} need${model.needs_you.length === 1 ? 's' : ''} you, ${ready} ready to merge`, running: 'nothing', you, next: `Next: ${model.next.line}`, ...(link ? { read: link } : {}) };
}

// mirai report [<run-id>] [--json] [--open] (unit 29a; unit 56, 56-7): the end-of-run report of the
// last run (or the named one), rebuilt now (C12): what needs you, what is ready to merge, the rest,
// one Next line, the week's numbers on top. `--json` prints the model (`report/2`); `--open`
// rewrites the page and opens it with the system's opener. A running run gives the report so far
// (C3). The page is rewritten each time, marked "as of"; the files saved at the run's end stay its
// end state. Read-only bar the page, so /mirai report too (the session gets the page's link).
// `--m1` and `--qa` stay as aliases of `mirai metrics --m1` and `--qa` (the same functions).
const RUN_ID = /^r-\d{8}-\d{6}-[0-9a-f]{4}$/;

export default {
  name: 'report',
  summary: 'Print the end-of-run report (the last run by default): what needs you, what is ready to merge, the rest',
  usage: 'mirai report [<run-id>] [--json] [--open] | mirai report --m1 | mirai report --qa [--json]',
  positionals: { min: 0, max: 1 },
  options: {
    json: { type: 'boolean', description: 'the report\'s model as JSON (report/2), for scripts' },
    open: { type: 'boolean', description: 'rewrite the report\'s page and open it in your browser' },
    m1: { type: 'boolean', description: 'the M1 acceptance rate (the same as mirai metrics --m1)' },
    qa: { type: 'boolean', description: 'every QA run so far, per ticket type (the same as mirai metrics --qa)' },
  },
  async run(args, io) {
    const [runId] = args.positionals;
    if (runId !== undefined && !RUN_ID.test(runId)) throw new UsageError(`${plain(runId).slice(0, 40)} isn't a run id`, 'run ids look like r-20261114-124456-5474; mirai status names the last one');
    if (args.values.qa) {
      if (runId !== undefined || args.values.m1) throw new UsageError('--qa covers every QA run, not one run', 'mirai report --qa');
      return (await import('./metrics.js')).metricsQa(args, io);
    }
    if (args.values.m1) {
      if (runId !== undefined) throw new UsageError('--m1 covers every merged or closed one, not one run', 'mirai report --m1');
      return (await import('./metrics.js')).metricsM1(args, io);
    }
    const store = openStore({ cwd: io.cwd, env: io.env });
    // The notes the run's end saved stay (they are known only then).
    const last = runId ?? runIds(store).at(-1) ?? null;
    const saved = last ? readSavedReport(store, last) : null;
    let model;
    try {
      model = await reportModel({
        cwd: io.cwd, env: io.env, runId: runId ?? null, extra: { notes: saved?.schema === 'report/2' ? saved.rest?.notes ?? [] : [] },
        ...(io.hostOf ? { hostOf: io.hostOf } : {}), ...(io.redTeamStatus ? { redTeam: io.redTeamStatus } : {}), ...(io.reportTeam !== undefined ? { team: io.reportTeam } : {}), ...(io.now ? { now: io.now } : {}),
      });
    } catch (err) {
      if (err.code === 'no-run' || err.exitCode === EXIT.USAGE) throw err;
      // A report saved before unit 56 (report/1), or 29a's data when the model can't be built.
      const old = saved && saved.schema !== 'report/2' ? saved : runId ? null : await runReportData({ cwd: io.cwd, env: io.env, partial: true }).catch(() => null);
      if (!old) throw err;
      io.stderr.write(`note: the report couldn't be built (${plain(err.message).slice(0, 200)}); the run's log instead\n`);
      io.stdout.write(args.values.json ? `${JSON.stringify(old, null, 2)}\n` : renderRunReport(old, { format: 'text' }));
      return EXIT.OK;
    }
    // The page, rewritten as of now; latest.html too.
    const p = reportFiles(store, model.run.id);
    let link = null;
    try {
      ensurePrivateDir(join(store.dir, REPORTS));
      const html = renderHtml(model);
      atomicWrite(p.html, html);
      atomicWrite(p.latest, html);
      link = pageLink(p.html);
    } catch (err) {
      io.stderr.write(`note: the page wasn't written (${plain(err.message).slice(0, 200)})\n`);
    }
    if (args.values.json) io.stdout.write(`${JSON.stringify(model, null, 2)}\n`);
    else {
      io.stdout.write(renderText(model));
      // 56-9 (F84): the page's link, one click from the terminal and the session.
      if (link) io.stdout.write(`the page: ${link}\n`);
    }
    // R8 (56-9): from your session, the end record carries the report's own words, its commands, its
    // Next and the page's whole link (the worker's minimal report cut the link at 160 characters).
    if (io.env?.MIRAI_SESSION_REQUEST) {
      try {
        writeEnd(store, io.env.MIRAI_SESSION_REQUEST, sessionReportEnd(model, link));
      } catch {
        // the worker makes a minimal report from the output
      }
    }
    if (args.values.open && link) {
      const r = (io.openFile ?? openFile)(p.html, { env: io.env });
      if (!r?.ok) io.stderr.write(`note: the page couldn't be opened (${plain(r?.why ?? 'unknown').slice(0, 200)}); open it yourself: ${link}\n`);
    }
    return EXIT.OK;
  },
};
