import { EXIT } from '../exit-codes.js';
import { UsageError } from '../errors.js';
import { m1, m1Line } from '../../reports/m1.js';
import { qaSummary, qaSummaryText } from '../../reports/qa-summary.js';
import { reviewTimeText } from '../../review/review-time.js';
import { hostFor } from '../../ship/host.js';
import { wordsFor } from '../../ship/words.js';
import { branchKeys } from '../../sign/keys.js';
import { remotes } from '../../store/git.js';
import { openStore } from '../../store/home.js';
import { readJournal } from '../../store/journal.js';
import { plain } from '../../status/text.js';
import { writeEnd } from '../../agent/requests.js';

// The session's end record of `mirai metrics` (R8): the window line, and M1's and M6's first lines.
export function sessionMetricsEnd(text) {
  const lines = String(text).split('\n');
  const first = (id) => {
    const at = lines.findIndex((l) => l.startsWith(`${id} `));
    return at >= 0 && lines[at + 1]?.startsWith('  ') ? `${id}: ${lines[at + 1].trim()}` : null;
  };
  return { outcome: 'done', state: `done: ${(lines[0] ?? '').slice(0, 280)}`, happened: [first('M1'), first('M6')].filter(Boolean).join('; ').slice(0, 600) || 'no numbers in this window', running: 'nothing', you: [], next: '' };
}
import { snapshot, trustedConfig } from '../../trust/snapshot.js';
import { collectMetrics, metricsModel, metricsText, ticketInfo, toolsText } from '../../metrics/metrics.js';
import { judgedMarkdown, judgedModel, judgedText } from '../../metrics/judged.js';
import { judgedMarks } from '../../judge/marks.js';
import { docsOf } from '../../epic/flow.js';
import { readRunLines } from '../../metrics/runs.js';
import { weekWindow } from '../../metrics/week.js';

// mirai metrics [--week | --since <YYYY-MM-DD> | --all] [--json] [--m1] [--qa] [--tools <launch-id|ticket>]
// (unit 56, 56-16..56-26; design/13 §2, design/00 M1–M9): the metrics over a window, everything by
// default. The text has one block per metric, its definition and the counts it rests on; `--json`
// is schema `metrics/1` (every raw field per ticket, the computed metrics, `marks: null`). `--m1` and
// `--qa` are 29a's and 50's views, moved here (`mirai report --m1` and `--qa` call the same
// functions, so their output is byte-for-byte the same). `--tools`: a launch's tool calls in order,
// names and project paths only. Read-only, so `/mirai metrics` too. No clock decides anything: the
// week is the subscription's window (56-42), `--since` a date you give.

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export default {
  name: 'metrics',
  summary: 'Print MIRAI\'s metrics M1–M9 and the raw fields behind them (read-only)',
  usage: 'mirai metrics [--week | --since <YYYY-MM-DD> | --all] [--json] | mirai metrics --m1 [--json] | mirai metrics --qa [--json] | mirai metrics --tools <launch-id|ticket> | mirai metrics --judged [--json | --md]',
  positionals: { min: 0, max: 0 },
  options: {
    week: { type: 'boolean', description: 'this subscription week (the usage ledger\'s window, else the last 168 hours)' },
    since: { type: 'string', description: 'from this date (YYYY-MM-DD) until now' },
    all: { type: 'boolean', description: 'everything so far (the default)' },
    json: { type: 'boolean', description: 'the metrics/1 JSON, for scripts' },
    m1: { type: 'boolean', description: 'the M1 acceptance rate per ticket: merged as is, edited, handed back, closed' },
    qa: { type: 'boolean', description: 'every QA run so far, per ticket type (M8\'s raw part)' },
    tools: { type: 'string', description: 'a launch\'s tool calls in order (a launch id), or every launch of a ticket' },
    judged: { type: 'boolean', description: 'unit 56d: the judged run: per ticket pass or fail with the reason, the totals against the marks' },
    md: { type: 'boolean', description: 'with --judged: Markdown with keys, numbers and codes only (for the checkpoint\'s folder)' },
  },
  async run(args, io) {
    const v = args.values;
    const windows = ['week', 'since', 'all'].filter((k) => v[k] !== undefined && v[k] !== false);
    if (windows.length > 1) throw new UsageError(`--${windows.join(' and --')} pick different windows`, 'give one of --week, --since <YYYY-MM-DD>, --all');
    const views = ['m1', 'qa', 'tools', 'judged'].filter((k) => v[k] !== undefined && v[k] !== false);
    if (views.length > 1) throw new UsageError(`--${views.join(' and --')} are different views`, 'give one at a time');
    if (v.md && !v.judged) throw new UsageError('--md goes with --judged', 'mirai metrics --judged --md');
    if (v.judged) {
      if (windows.length) throw new UsageError('--judged covers every judged ticket: it takes no window', 'mirai metrics --judged');
      if (v.json && v.md) throw new UsageError('--json and --md are different views', 'give one at a time');
      return metricsJudged(args, io);
    }
    if (v.qa) return metricsQa(args, io);
    if (v.m1) return metricsM1(args, io);
    if (v.tools !== undefined) return metricsTools(args, io);
    const now = io.now ? io.now() : new Date();
    let window = null;
    if (v.week) window = weekWindow({ env: io.env, now });
    else if (v.since !== undefined) {
      const m = DATE.exec(String(v.since));
      const from = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
      if (!m || !from || from.getMonth() !== Number(m[2]) - 1) throw new UsageError(`${plain(String(v.since)).slice(0, 20)} isn't a date`, 'give it as YYYY-MM-DD, such as 2026-12-01');
      window = { from: from.toISOString(), to: now.toISOString(), source: 'since' };
    }
    const store = openStore({ cwd: io.cwd, env: io.env });
    let config = {};
    let trustBase = null;
    try {
      const trust = snapshot({ cwd: io.cwd, env: io.env });
      config = trustedConfig(trust);
      trustBase = trust.baseSha ?? null;
    } catch {
      config = {};
    }
    const remoteUrl = remotes(store.checkout, store.gitEnv).get('origin') ?? null;
    const words = wordsFor({ config, remoteUrl });
    const events = readJournal(store, { keys: branchKeys(store.checkout, store.branch, store.gitEnv) }).events;
    const model = collectMetrics({ store, events, config, words, window, trustBase });
    const text = metricsText(model, words);
    io.stdout.write(v.json ? `${JSON.stringify(model, null, 2)}\n` : text);
    // R8: from your session, the end record carries the numbers' first lines (M1, M6) and the window.
    if (io.env?.MIRAI_SESSION_REQUEST && !v.json) {
      try {
        writeEnd(store, io.env.MIRAI_SESSION_REQUEST, sessionMetricsEnd(text));
      } catch {
        // the worker makes a minimal report from the output
      }
    }
    return EXIT.OK;
  },
};

// `mirai metrics --qa` and `mirai report --qa` (unit 50, Decision 6): every QA run so far, per
// ticket type: runs, re-runs, criteria by surface, the FAILs found and their kinds, inconclusives by
// cause, rounds used by QA FAILs, time and cost.
export async function metricsQa(args, io) {
  const store = openStore({ cwd: io.cwd, env: io.env });
  const s = qaSummary({ events: readJournal(store).events, store });
  io.stdout.write(args.values.json ? `${JSON.stringify(s, null, 2)}\n` : qaSummaryText(s));
  return EXIT.OK;
}

// `mirai metrics --m1` and `mirai report --m1` (unit 29a; 48's review time; unit 56's classes): the
// acceptance rate over every merged or closed MR so far, reading a final head the journal doesn't
// have from the host.
export async function metricsM1(args, io) {
  const store = openStore({ cwd: io.cwd, env: io.env });
  const config = trustedConfig(snapshot({ cwd: io.cwd, env: io.env }));
  let host = null;
  const remoteUrl = remotes(store.checkout, store.gitEnv).get('origin') ?? null;
  const words = wordsFor({ config, remoteUrl });
  try {
    const h = hostFor({ config, remoteUrl: remotes(store.checkout, store.gitEnv).get('origin') ?? null, store, env: io.env, root: store.checkout });
    host = { name: h.name, pushUrl: h.pushUrl, helper: h.helper ?? null, ca: h.ca ?? null };
  } catch (err) {
    io.stderr.write(`note: the host can't be read (${plain(err.message)}); a final head not on record stays unknown\n`);
  }
  const events = readJournal(store, { keys: branchKeys(store.checkout, store.branch, store.gitEnv) }).events;
  const r = m1({ root: store.checkout, env: store.gitEnv, events, codePaths: config.gate?.code_paths ?? ['**'], integration: config.git?.integration_branch ?? store.branch, host, words });
  if (args.values.json) {
    io.stdout.write(`${JSON.stringify(r, null, 2)}\n`);
    return EXIT.OK;
  }
  const text = { 'as-is': 'merged as is', edited: 'edited before the merge', 'handed-back': 'handed back to you', closed: 'closed without merge', unknown: 'unknown' };
  const lines = [m1Line(r.rate, words), ''];
  // Unit 48: each merged MR's review time (incomplete when none was timed in mirai review-mr).
  const time = (row) => (row.review_time === undefined ? '' : row.review_time === null ? ' · review time incomplete' : ` · reviewed${row.review_time.with ? ` with ${row.review_time.with}` : ''} in ${reviewTimeText(row.review_time.seconds)} (${row.review_time.sessions} session${row.review_time.sessions === 1 ? '' : 's'})`);
  for (const row of r.rows) lines.push(`${row.ticket.padEnd(12)} ${text[row.class].padEnd(24)}${row.mr?.url ? ` ${plain(row.mr.url)}` : ''}${row.why ? `  (${plain(row.why)})` : ''}${time(row)}`);
  if (!r.rows.length) lines.push(`no ${words.long} MIRAI opened has been merged or closed yet`);
  io.stdout.write(`${lines.join('\n')}\n`);
  return EXIT.OK;
}

// `mirai metrics --tools <launch-id|ticket>` (56-26): the run log's `agent_tools` lines.
export async function metricsTools(args, io) {
  const which = String(args.values.tools ?? '');
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(which)) throw new UsageError(`${plain(which).slice(0, 40)} isn't a launch id or a ticket`, 'mirai metrics --tools <launch-id|ticket>; mirai report names a run\'s launches');
  const store = openStore({ cwd: io.cwd, env: io.env });
  const text = toolsText(readRunLines(store), which);
  if (text === null) {
    io.stdout.write(`no tool calls on record for ${which} (a launch before unit 56 has only the counts: mirai report)\n`);
    return EXIT.OK;
  }
  io.stdout.write(text);
  return EXIT.OK;
}

// Unit 56d (56d-5): `mirai metrics --judged [--json | --md]`, the judged run (src/metrics/judged.js).
// M1 is read with the host, as --m1 reads it (a final head the journal doesn't have); the older
// marks come from the metrics/1 model; the mix from each ticket's file at the trust root's commit.
export async function metricsJudged(args, io) {
  const store = openStore({ cwd: io.cwd, env: io.env });
  let config = {};
  let trust = null;
  try {
    trust = snapshot({ cwd: io.cwd, env: io.env });
    config = trustedConfig(trust);
  } catch {
    config = {};
  }
  const remoteUrl = remotes(store.checkout, store.gitEnv).get('origin') ?? null;
  const words = wordsFor({ config, remoteUrl });
  const events = readJournal(store, { keys: branchKeys(store.checkout, store.branch, store.gitEnv) }).events;
  const lines = readRunLines(store);
  let host = null;
  try {
    const h = (io.hostOf ?? hostFor)({ config, remoteUrl, store, env: io.env, root: store.checkout });
    host = { name: h.name, pushUrl: h.pushUrl, helper: h.helper ?? null, ca: h.ca ?? null };
  } catch {
    host = null;
  }
  let m1Rows = [];
  try {
    m1Rows = m1({ root: store.checkout, env: store.gitEnv, events, codePaths: config.gate?.code_paths ?? ['**'], integration: config.git?.integration_branch ?? store.branch, host, words }).rows;
  } catch {
    m1Rows = [];
  }
  const judged = [...judgedMarks(events).keys()];
  const tInfos = new Map(judged.map((t) => [t, ticketInfo({ store, ticket: t, events, lines, config, trustBase: trust?.baseSha ?? null })]));
  const metrics = metricsModel({ events, lines, infos: tInfos, m1Rows, config });
  const infos = new Map();
  for (const t of judged) {
    let fm = null;
    try {
      fm = trust ? docsOf({ store, trust, config, ticket: t }).ticket : null;
    } catch {
      fm = null;
    }
    const ui = events.some((e) => e.type === 'e2e_run' && e.ticket === t && e.result === 'written');
    infos.set(t, { size: ['S', 'M', 'L'].includes(fm?.size) ? fm.size : null, type: /bug/i.test(String(fm?.ticket_type ?? '')) ? 'bug' : typeof fm?.type === 'string' ? fm.type : null, ui });
  }
  const model = judgedModel({ events, lines, m1Rows, infos, metrics });
  const now = io.now ? io.now() : new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  io.stdout.write(args.values.json ? `${JSON.stringify(model, null, 2)}\n` : args.values.md ? judgedMarkdown(model, { date }) : judgedText(model));
  return EXIT.OK;
}
