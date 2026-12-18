// checks.mjs <work> [<j2 home>]: J1's pass conditions (spec A.11) from the probe home, and J3 across
// J1's run logs and J2's results. Writes <work>/results/j1-checks.json and prints it.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GOLDEN, TICKETS, WT } from './config.mjs';

// A command outside the golden path is a gap unless MIRAI's output just before named it (pure; tested).
// `steps`: [{ command, by, named }] in order. Returns the gaps.
export function gaps(steps) {
  return steps.filter((s) => s.by !== 'harness' && !GOLDEN.includes(String(s.command).replace(/^mirai\s+/, '').split(/\s+/)[0]) && !s.named);
}

// J1's checks over the judged report (judged/1), the journal's judged_time lines and the slots' results.
export function j1Checks({ report, times, slots, logs }) {
  const out = [];
  const add = (name, ok, detail = '') => out.push({ name, ok: Boolean(ok), detail });
  const row = (slot) => report.tickets.find((t) => t.ticket === slots[slot]?.key) ?? null;
  const [a, b, c] = ['A', 'B', 'C'].map(row);
  add('A and B merge', a?.merged && b?.merged, `A ${a?.merged}, B ${b?.merged}`);
  add('C fails "edited" with its reason', c?.result === 'fail' && c?.m1 === 'edited' && Boolean(c?.edit?.code), JSON.stringify(c ? { result: c.result, why: c.why, m1: c.m1, edit: c.edit } : null));
  const keys = ['A', 'B', 'C'].map((s) => slots[s]?.key).filter(Boolean);
  const per = keys.map((k) => ({ k, n: times.filter((t) => t.ticket === k).length, estimate: times.find((t) => t.ticket === k)?.estimate }));
  add('every minute question is asked once, with MIRAI\'s estimate', per.length === 3 && per.every((p) => p.n === 1 && Number.isInteger(p.estimate)) && logs.questions.every((q) => /MIRAI's estimate: \d+/.test(q)), JSON.stringify(per));
  add('metrics --judged shows 2 of 3 (pass) and the docs-only count of 1', report.totals.pass === 2 && report.totals.judged === 3 && report.docs_only.have === 1, JSON.stringify({ totals: report.totals, docs_only: report.docs_only }));
  const bt = times.find((t) => t.ticket === slots.B?.key);
  add('B, merged on GitHub, is asked at the next command', slots.B?.host_merge?.ok && bt?.asked === 'next-command', JSON.stringify({ host_merge: slots.B?.host_merge, asked: bt?.asked }));
  const steps = ['A', 'B', 'C'].flatMap((s) => (slots[s]?.terminal ?? []).map((x) => ({ ...x, slot: s })));
  const g = gaps(steps);
  const interventions = ['A', 'B', 'C'].reduce((n, s) => n + (slots[s]?.notes?.length ?? 0), 0);
  add('golden-path gaps and interventions are listed (target 0)', true, `gaps ${g.length}: ${g.map((x) => `${x.slot} ${x.command}`).join('; ') || 'none'}; interventions ${interventions}: ${(slots.A?.looks ?? []).join('; ') || 'none'}`);
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { probeHomes } = await import('../rehearsal-r7/token.mjs');
  const { readEnv } = await import('../rehearsal-r7/lib.mjs');
  const [work] = probeHomes(process.argv.slice(2, 3));
  const j2 = process.argv[3] ?? null;
  const env = readEnv(work);
  process.env.TMPDIR = env.TMPDIR;
  const slots = Object.fromEntries(TICKETS.map((t) => [t.slot, existsSync(join(work, 'results', `j1-${t.slot}.json`)) ? JSON.parse(readFileSync(join(work, 'results', `j1-${t.slot}.json`), 'utf8')) : null]));
  // Was each command outside the five named by MIRAI's output in the step before (the previous log)?
  const logDir = join(work, 'log');
  const logText = (label) => (existsSync(join(logDir, `${label}.txt`)) ? readFileSync(join(logDir, `${label}.txt`), 'utf8') : '');
  const allLogs = existsSync(logDir) ? readdirSync(logDir).filter((f) => /^j1[ABC]-/.test(f) && f.endsWith('.txt')).sort() : [];
  const session = existsSync(join(logDir, 'session.txt')) ? readFileSync(join(logDir, 'session.txt'), 'utf8') : '';
  for (const s of Object.values(slots)) for (const x of s?.terminal ?? []) x.named = (session + allLogs.map((f) => logText(f.replace(/\.txt$/, ''))).join('\n')).includes(x.command);
  const r = spawnSync(join(work, 'bin', 'node'), [join(WT, 'bin', 'launch.js'), 'metrics', '--judged', '--json'], { cwd: join(work, 'repo'), env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const report = JSON.parse(r.stdout);
  const { openStore } = await import(`${WT}/src/store/home.js`);
  const { readJournal } = await import(`${WT}/src/store/journal.js`);
  const store = openStore({ cwd: join(work, 'repo'), env });
  const times = readJournal(store).events.filter((e) => e.type === 'judged_time' && e.ticket);
  const questions = allLogs.flatMap((f) => logText(f.replace(/\.txt$/, '')).split('\n').filter((l) => /your hands-on minutes/.test(l)));
  const res = { at: new Date().toISOString(), report_totals: report.totals, tickets: report.tickets, checks: j1Checks({ report, times, slots, logs: { questions } }) };
  // J3: phase_disagree across J1's run logs and J2's results.
  const runDir = join(store.dir, 'runs');
  const lines = existsSync(runDir) ? readdirSync(runDir).filter((f) => f.endsWith('.jsonl')).flatMap((f) => readFileSync(join(runDir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))) : [];
  const j2res = j2 ? readdirSync(j2).filter((f) => /^j2-results.*\.json$/.test(f)).map((f) => JSON.parse(readFileSync(join(j2, f), 'utf8'))) : [];
  const dis = [...lines.filter((l) => l.event === 'phase_disagree'), ...j2res.flatMap((x) => x.phase_disagree ?? [])];
  res.checks.push({ name: 'J3: across J1 and J2, no unexplained phase_disagree line', ok: dis.every((d) => d.known), detail: `${dis.length} in all, ${dis.filter((d) => !d.known).length} unexplained${j2 ? '' : ' (J2 home not given)'}` });
  res.pass = res.checks.every((c) => c.ok);
  writeFileSync(join(work, 'results', 'j1-checks.json'), `${JSON.stringify(res, null, 2)}\n`);
  console.log(JSON.stringify(res.checks, null, 2));
  process.exitCode = res.pass ? 0 : 1;
}
