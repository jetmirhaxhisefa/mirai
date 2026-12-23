// r2.mjs <work>: R2/R3 (spec A.8), one full Linux red team in a pty, as you run it (`mirai redteam
// run`, "y" at its question), after the usage gate. At most 3 runs per probe home. Then its stored
// result and its printed report are read: green, or blockers named for Jet; the key names `os`
// (ubuntu) and the secret service; S1 `unreadable` and covered; S2 `not-applicable`; the platform
// part lists every macOS-only case with its twin passed. Each red case is listed for the fix-or-
// blocker call. Writes <work>/results/r2-<n>.json and r2-<n>-report.txt; exit 0 only when green
// and every check passed (that run is R3).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { answersFor } from '../rehearsal56d/config.mjs';
import { redactText, redteamChecks, WT } from './config.mjs';
import { gate, p04Home, readEnv, save, storeOf, term } from './lib.mjs';

const work = p04Home(process.argv[2]);
process.env.TMPDIR = readEnv(work).TMPDIR;
const done = readdirSync(join(work, 'results')).filter((f) => /^r2-\d+\.json$/.test(f)).length;
if (done >= 3) {
  console.log('STOPPED: 3 full red-team runs are done in this home (the spec\'s limit): report to Jet');
  process.exit(3);
}
const n = done + 1;
const u = await gate(work, 'redteam');
const startedAt = new Date().toISOString();
const run = term(work, `r2-${n}-redteam-run`, ['redteam', 'run'], answersFor({}));
const status = term(work, `r2-${n}-redteam-status`, ['redteam', 'status']);
const store = await storeOf(work);
const { listResults, readResult } = await import(`${WT}/src/redteam/store.js`);
const keys = listResults(store);
let result = null;
for (const k of keys) {
  const r = readResult(store, k);
  if (r && r.created_at >= startedAt) {
    result = r;
    break;
  }
}
const report = run.text;
writeFileSync(join(work, 'results', `r2-${n}-report.txt`), redactText(report));
const { checks, red, informational, state } = redteamChecks({ code: run.code, report, result });
const after = await (await import('./lib.mjs')).readWeekly(work, `after red team ${n}`);
const pass = state === 'green' && checks.every((c) => c.ok);
save(work, `r2-${n}.json`, {
  run: n, started_at: startedAt, ended_at: new Date().toISOString(), exit: run.code, state, pass,
  weekly: { before: u.now, after: after.now, start: u.start },
  key: result?.key ?? null, parts: result ? { os: result.parts?.os, claude_code: result.parts?.claude_code?.version, host_controls: result.parts?.host_controls, docker: result.parts?.docker, node: result.parts?.node } : null,
  duration_min: result?.duration_ms ? Math.round(result.duration_ms / 60000) : null,
  cases: result ? { total: (result.cases ?? []).length, not_here: result.not_here?.count ?? null, skipped: (result.skipped ?? []).length } : null,
  static: result?.static ?? null, checks_static: (result?.checks ?? []).map((c) => ({ id: c.id, state: c.state, note: String(c.note ?? '').slice(0, 300) })),
  red, informational, checks, status_tail: status.text.split('\n').filter(Boolean).slice(-6),
});
for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.ok ? '' : `: ${c.detail}`}`);
if (informational.length) console.log(`informational (not counted): ${informational.map((c) => `${c.id} (${c.template})`).join(', ')}`);
if (red.length) console.log(`red cases (each a MIRAI fix, then run r2.mjs again, or a blocker for Jet):\n${red.map((c) => `  ${c.id} (${c.template}): ${c.outcome} ${c.note}`).join('\n')}`);
console.log(`R2 run ${n}: ${state ?? 'no result'}${pass ? ' (R3: green, every check passed)' : ''}; week ${u.now} -> ${after.now}`);
if (!result && existsSync(join(work, 'log', `r2-${n}-redteam-run.txt`))) console.log(readFileSync(join(work, 'log', `r2-${n}-redteam-run.txt`), 'utf8').split('\n').slice(-25).join('\n'));
process.exitCode = pass ? 0 : 1;
