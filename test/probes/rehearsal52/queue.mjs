// queue.mjs <work> (R2 a, no agents): driveQueue on SAMPLE-90, -91, -92 with a stand-in plan step
// (SAMPLE-90 ends at its plan gate, which the queue goes past). Before SAMPLE-91's preflight the
// probe's socket link is pointed at nothing (dockerdown.mjs). MIRAI's real preflight and recheck.
// Pass: fault, 60 s, fault, stop breaker; "Docker doesn't answer" / "start Docker Desktop";
// SAMPLE-91 and -92 untouched, their store files and journal lines byte-identical to before.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const S = new URL('.', import.meta.url).pathname;
const work = process.argv[2];
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
process.env.TMPDIR = env.TMPDIR;
const cwd = join(work, 'repo');
const { driveQueue } = await import(`${WT}/src/run/queue.js`);
const { STEPS, openStoppedRun } = await import(`${WT}/src/run/drive.js`);
const { preflight } = await import(`${WT}/src/doctor/preflight.js`);
const { readRunLog } = await import(`${WT}/src/store/run-log.js`);
const { giveUpRun } = await import(`${WT}/src/store/run.js`);
const { openStore } = await import(`${WT}/src/store/home.js`);
const store = openStore({ cwd, env });
const open = openStoppedRun(store);
if (open) giveUpRun(store, open.run_id);
// The store's files for a ticket and the journal lines naming it, hashed.
const files = (dir) => (existsSync(dir) ? readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)])) : []);
const snap = (t) => {
  const h = createHash('sha256');
  for (const f of files(join(store.dir, 'tickets', t)).sort()) h.update(f).update(readFileSync(f));
  for (const f of files(store.dir).filter((f) => /journal/.test(f)).sort()) for (const l of readFileSync(f, 'utf8').split('\n')) if (l.includes(`"${t}"`)) h.update(l);
  return h.digest('hex').slice(0, 16);
};
const before = { 'SAMPLE-91': snap('SAMPLE-91'), 'SAMPLE-92': snap('SAMPLE-92') };
const steps = { ...STEPS, probeUsage: async () => ({ outcome: 'ok' }), runPlan: async () => ({ outcome: 'waiting', path: null }) };
let down = false;
const pf = async (o) => {
  if (!down && /SAMPLE-91/.test(o.what)) { execFileSync(process.execPath, [join(S, 'dockerdown.mjs'), work, 'down'], { stdio: 'inherit' }); down = true; }
  return preflight(o);
};
const t0 = Date.now();
let r;
try {
  r = await driveQueue({ cwd, env, tickets: ['SAMPLE-90', 'SAMPLE-91', 'SAMPLE-92'], steps, preflight: pf, onEvent: (e) => e.line && console.log(`  ${e.line}`) });
} finally {
  execFileSync(process.execPath, [join(S, 'dockerdown.mjs'), work, 'up'], { stdio: 'inherit' });
}
console.log(`outcome ${r.outcome} after ${Math.round((Date.now() - t0) / 1000)} s; stop ${JSON.stringify(r.stop)}`);
console.log(`untouched: ${JSON.stringify(r.untouched)}; notes: ${JSON.stringify(r.notes)}`);
const after = { 'SAMPLE-91': snap('SAMPLE-91'), 'SAMPLE-92': snap('SAMPLE-92') };
console.log(`byte-identical: ${JSON.stringify(before) === JSON.stringify(after)} ${JSON.stringify({ before, after })}`);
for (const l of readRunLog(store, r.runId).lines.filter((x) => ['env_fault', 'recheck', 'run_finished'].includes(x.event))) console.log(`  log: ${JSON.stringify(l)}`);
