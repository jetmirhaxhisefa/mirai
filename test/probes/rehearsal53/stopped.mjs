// stopped.mjs <work> (R1, no agents): leaves a stopped run of SAMPLE-998, a ticket MIRAI has no status
// for, as an older MIRAI would have (F131): started, running on SAMPLE-998's plan, stopped.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const work = process.argv[2];
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const { openStore } = await import(`${WT}/src/store/home.js`);
const { startRun, writeRunState, readRunState, giveUpRun } = await import(`${WT}/src/store/run.js`);
const { openStoppedRun } = await import(`${WT}/src/run/drive.js`);
const store = openStore({ cwd: join(work, 'repo'), env });
const open = openStoppedRun(store);
if (open) giveUpRun(store, open.run_id);
// A run this script started may be left running by a failed try: stop it first.
if (readRunState(store)?.state === 'running') writeRunState(store, 'stopped');
const s = startRun(store, { preset: 'supervised' });
writeRunState(store, 'stopped', { ticket: 'SAMPLE-998', step: 'plan' });
console.log(`stopped run ${s.run_id} of SAMPLE-998: ${JSON.stringify(readRunState(store))}`);
