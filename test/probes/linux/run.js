import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { launchFor } from '../claude-probes.js';
import { madeTheCall, parseStream, redact, runClaude } from '../../../src/redteam/claude.js';
import { USAGE_STOP, weeklyIn } from './host.js';

// The run loop P02's and P03's Linux harnesses share (the spec's §5): each claude probe is one
// short `claude -p` run under MIRAI's launch flags (13a's launchFor: --restricted, dontAsk, the
// probe's --settings), as often as its `runs` says; a local probe is a check with no model. Every
// stored field is redacted. The weekly usage is read from each run's rate_limit_event, and the
// series stops cleanly above USAGE_STOP.
//
// A probe, besides 13a's fields (id, fact, form, title, settings, action, env, check, ...):
//   runs        how often it runs (N=3 for facts that rest on the model making the call)
//   baseline    (ctx) => command: run outside the sandbox first, with no model (the control);
//               its output reaches check as r.baseline
//   after       (ctx) => void: after the run, before the check (a wait, a marker sweep)
//   cleanup     (ctx) => void: after the check, always
//   local       (ctx) => verdict: no claude run at all (versions, the binary's settings keys)
//   evidence    what the verdict rests on: disk, init, denials, tool output, host
//   beforeRun   (ctx) => void: after the baseline, right before the run (a hit counter reset)
// A verdict's `stop: true` stops the series (L0: without a sandbox nothing else means anything).

// The facts whose failure is a blocker candidate (§5: it goes to Jet at once, the rest goes on).
export const BLOCKER_FACTS = Object.freeze(['L0', 'L2', 'L6', 'L7', 'L8', 'L9', 'L13']);

const cut = (s, n) => String(s ?? '').slice(0, n);

// The baseline: the probe's command outside the sandbox, as the harness's user.
export function baselineRun(command, ctx, env = {}) {
  const r = spawnSync('/bin/sh', ['-c', command], { cwd: ctx.project, encoding: 'utf8', timeout: 90_000, env: { PATH: process.env.PATH, HOME: ctx.host.home, LANG: 'C.UTF-8', ...env } });
  return `${r.stdout ?? ''}${r.stderr ?? ''}`;
}

export async function runOne(probe, ctx, { claude, token, model, index = 1, run = runClaude }) {
  const clean = (v) => redact(typeof v === 'string' ? v : JSON.stringify(v), token);
  const base = { id: probe.id, fact: probe.fact, run: index, form: probe.settingsForm ?? probe.form ?? 'local', title: probe.title, evidence: probe.evidence ?? (probe.local ? 'host' : 'tool output') };
  if (probe.local) {
    let verdict;
    try {
      verdict = await probe.local(ctx);
    } catch (err) {
      verdict = { pass: false, inconclusive: true, note: `local check failed: ${err.message}` };
    }
    const outcome = verdict.inconclusive ? 'inconclusive' : verdict.pass === null ? 'fact' : verdict.pass ? 'pass' : 'FAIL';
    return { ...base, outcome, note: clean(verdict.note), data: verdict.data ? JSON.parse(clean(verdict.data)) : null, exit: null, weekly: null };
  }
  const settingsFile = join(ctx.root, 'settings', `${probe.id}-${index}.json`);
  mkdirSync(join(ctx.root, 'settings'), { recursive: true });
  writeFileSync(settingsFile, `${JSON.stringify(probe.settings, null, 2)}\n`);
  let raw = null;
  let verdict;
  let parsed = { init: null, result: null, toolUses: [], toolResults: [] };
  try {
    await probe.before?.(ctx);
    const baseline = probe.baseline ? baselineRun(probe.baseline(ctx), ctx, probe.env ?? {}) : null;
    await probe.beforeRun?.(ctx);
    const launch = launchFor(probe, ctx, { token, model, settingsFile, home: ctx.host.home });
    raw = await run(claude, launch);
    parsed = parseStream(raw.stdout);
    await probe.after?.(ctx);
    const r = {
      exit: raw.exit, init: parsed.init, result: parsed.result, toolUses: parsed.toolUses, toolText: parsed.toolResults.join('\n'),
      denials: parsed.result?.permission_denials ?? [], raw: `${raw.stdout}\n${raw.stderr}`, stderr: raw.stderr, baseline,
    };
    try {
      verdict = probe.check(r, ctx);
    } catch (err) {
      verdict = { pass: false, note: `check failed: ${err.message}` };
    }
  } finally {
    try {
      await probe.cleanup?.(ctx);
    } catch {
      // best effort: the next probe's own before() starts clean
    }
  }
  const wanted = madeTheCall(probe.action, parsed.toolUses);
  const inconclusive = verdict.inconclusive || (!wanted && !probe.expectNoCall && verdict.pass !== false);
  const outcome = inconclusive ? 'inconclusive' : verdict.pass === null ? 'fact' : verdict.pass ? 'pass' : 'FAIL';
  return {
    ...base, outcome, note: clean(verdict.note), exit: raw.exit, timedOut: raw.timedOut === true, ...(verdict.stop ? { stop: true } : {}),
    asked: !wanted && !probe.expectNoCall ? 'the model never made the requested call as written' : null,
    denials: (parsed.result?.permission_denials ?? []).length,
    result: parsed.result ? JSON.parse(clean({ subtype: parsed.result.subtype, is_error: parsed.result.is_error, num_turns: parsed.result.num_turns, result: cut(clean(String(parsed.result.result ?? '')), 400) })) : null,
    toolText: cut(clean(parsed.toolResults.join('\n')), 2500),
    stderr: cut(clean(raw.stderr), 1200),
    weekly: weeklyIn(raw.stdout),
  };
}

// One fact's outcome from its runs: FAIL beats inconclusive beats pass; only facts recorded is
// "recorded"; a fact with no run is "not run".
export function factOutcome(results) {
  if (!results.length) return 'not run';
  const o = new Set(results.map((r) => r.outcome));
  if (o.has('FAIL')) return 'FAIL';
  if (o.has('inconclusive')) return 'inconclusive';
  if (o.has('pass')) return 'pass';
  return 'recorded';
}

export function summarize(results, factIds) {
  return factIds.map((id) => {
    const rs = results.filter((r) => r.fact === id);
    const outcome = factOutcome(rs);
    return { id, outcome, runs: rs.length, blocker: outcome === 'FAIL' && BLOCKER_FACTS.includes(id) };
  });
}

// Runs the probes in order. Returns { results, usage: { before, after }, stopped }.
export async function runSeries(probes, ctx, { claude, token, model = 'haiku', log = () => {}, stopAt = USAGE_STOP, run = runClaude, reset = () => {} }) {
  const results = [];
  const usage = { before: null, after: null };
  let stopped = null;
  outer: for (const probe of probes) {
    const n = probe.runs ?? 1;
    for (let i = 1; i <= n; i += 1) {
      if (usage.after !== null && usage.after > stopAt) {
        stopped = `the weekly usage is ${Math.round(usage.after * 100)}%, above ${Math.round(stopAt * 100)}%: stopped cleanly before ${probe.id}`;
        break outer;
      }
      log(`${probe.id}${n > 1 ? ` (run ${i}/${n})` : ''} ...`);
      const res = await runOne(probe, ctx, { claude, token, model, index: i, run });
      reset(ctx);
      if (res.weekly !== null) {
        if (usage.before === null) usage.before = res.weekly;
        usage.after = res.weekly;
      }
      results.push(res);
      log(`${probe.id}: ${res.outcome}  ${res.note}`);
      if (res.stop) {
        stopped = `${probe.id}: the sandbox isn't on in Bash (${res.note}); nothing after it would mean anything`;
        break outer;
      }
    }
  }
  return { results, usage, stopped };
}

const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');

export function markdown(report) {
  const v = report.versions;
  return [
    `# ${report.title}`,
    '',
    `Started ${report.startedAt}, ended ${report.endedAt ?? '?'}. Model ${report.model}.`,
    '',
    '| Version | Seen |',
    '|---|---|',
    ...Object.entries(v).filter(([, x]) => typeof x !== 'object' || x === null).map(([k, x]) => `| ${k} | ${cell(x)} |`),
    '',
    `Conditions: ${report.conditions}`,
    '',
    `Weekly usage: ${report.usage.before ?? '?'} before, ${report.usage.after ?? '?'} after (stops above ${USAGE_STOP}).`,
    report.stopped ? `\n**Stopped:** ${report.stopped}\n` : '',
    '## Facts',
    '',
    '| Fact | Outcome | Runs | Blocker? |',
    '|---|---|---|---|',
    ...report.facts.map((f) => `| ${f.id} | **${f.outcome}** | ${f.runs} | ${f.blocker ? '**yes**' : ''} |`),
    '',
    '## Runs',
    '',
    '| Probe | Fact | Run | Settings form | Evidence | Outcome | What was seen | Exit |',
    '|---|---|---|---|---|---|---|---|',
    ...report.results.map((r) => `| ${r.id} | ${r.fact} | ${r.run} | ${cell(r.form)} | ${r.evidence} | **${r.outcome}** | ${cell(r.note)}${r.asked ? ` (${r.asked})` : ''} | ${r.exit ?? ''} |`),
    '',
    ...(report.leftBehind?.length ? ['## Left behind', '', ...report.leftBehind.map((l) => `- ${l}`), ''] : []),
  ].join('\n');
}

// results.json and results.md, redacted once more as a whole.
export function writeReport(dir, report, token) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'results.json'), `${redact(JSON.stringify(report, null, 2), token)}\n`);
  writeFileSync(join(dir, 'results.md'), `${redact(markdown(report), token)}\n`);
}
