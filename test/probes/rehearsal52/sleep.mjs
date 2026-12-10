// sleep.mjs <work> (R6 a, no agents): driveTicket on the probe with a stand-in plan step (it ends
// at the plan gate, no launch), a stand-in sysctl reader and stand-in power readers; MIRAI's real
// recheck against the probe's own Docker socket link.
//   a1 SAMPLE-90: a 47-minute sleep during the plan, Docker answering → one note, the run goes on.
//   a2 SAMPLE-93: on battery at 64% → the start warning, the run goes on.
//   a3 SAMPLE-92: on battery at 18% before the step → the stop `power`, before the plan.
//   a4 SAMPLE-91: the sleep, with the socket link pointed at nothing → after 3 minutes, stop `sleep`.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const S = new URL('.', import.meta.url).pathname;
const work = process.argv[2];
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
process.env.TMPDIR = env.TMPDIR;
const cwd = join(work, 'repo');
const { driveTicket, STEPS } = await import(`${WT}/src/run/drive.js`);
const { readRunLog } = await import(`${WT}/src/store/run-log.js`);
const { openStore } = await import(`${WT}/src/store/home.js`);
const steps = { ...STEPS, probeUsage: async () => ({ outcome: 'ok' }), runPlan: async () => ({ outcome: 'waiting', path: null }) };
const AC = () => ({ source: 'ac', percent: 100 });
const say = (label) => (e) => { if (e.line) console.log(`  [${label}] ${e.line}`); };
const report = (label, r) => {
  const log = readRunLog(openStore({ cwd, env }), r.runId).lines;
  console.log(`${label}: stop ${r.stop?.kind}${r.stop?.fault_code ? ` (${r.stop.fault_code})` : ''}${r.stop?.why ? `: ${r.stop.why}` : ''}${r.stop?.next ? ` · next: ${r.stop.next}` : ''}`);
  for (const n of r.notes ?? []) console.log(`  note: ${n}`);
  for (const l of log.filter((x) => ['wake_gap', 'env_fault', 'power', 'run_finished'].includes(x.event))) console.log(`  log: ${JSON.stringify(l)}`);
};
const { openStoppedRun } = await import(`${WT}/src/run/drive.js`);
const { giveUpRun } = await import(`${WT}/src/store/run.js`);
// Each scenario starts with no open run: the one before stopped (as `mirai resume --abandon` would).
const run = (label, ticket, extra) => {
  const store = openStore({ cwd, env });
  const open = openStoppedRun(store);
  if (open) giveUpRun(store, open.run_id);
  return driveTicket({ cwd, env, ticket, steps, preflight: null, onEvent: say(label), ...extra });
};
// A stand-in sysctl: the Mac went to sleep now and woke 47 minutes later (after the step began).
const wake = () => { const t = Date.now(); return { sleep: t, wake: t + 47 * 60_000 }; };
let started = 0;

report('a1', await run('a1', 'SAMPLE-90', { power: AC, wake }));
report('a2', await run('a2', 'SAMPLE-93', { power: () => ({ source: 'battery', percent: 64 }), wake: () => null }));
let calls = 0;
report('a3', await run('a3', 'SAMPLE-92', { power: () => (calls++ === 0 ? { source: 'battery', percent: 64 } : { source: 'battery', percent: 18 }), wake: () => null }));
execFileSync(process.execPath, [join(S, 'dockerdown.mjs'), work, 'down'], { stdio: 'inherit' });
try {
  started = 0;
  const t0 = Date.now();
  report('a4', await run('a4', 'SAMPLE-91', { power: AC, wake }));
  console.log(`  a4 waited ${Math.round((Date.now() - t0) / 1000)} s`);
} finally {
  execFileSync(process.execPath, [join(S, 'dockerdown.mjs'), work, 'up'], { stdio: 'inherit' });
}
