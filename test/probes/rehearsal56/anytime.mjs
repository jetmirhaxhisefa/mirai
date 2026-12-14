// anytime.mjs <work> [<run-id>] (R3, 56-44): the run's report rebuilt now and with the clock 12 hours
// on (the other half of the day): the same model but for `as_of` and the times shown.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const [work, runId] = process.argv.slice(2);
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const root = join(work, 'repo');
const mir = (shift) => execFileSync(join(work, 'bin', 'node'), [join(new URL('.', import.meta.url).pathname, 'mi.mjs'), 'report', ...(runId ? [runId] : []), '--json'], { cwd: root, env: { ...env, ...(shift ? { R56_SHIFT_HOURS: String(shift) } : {}) }, encoding: 'utf8' });
const strip = (s) => s.replace(/\(as of \d\d:\d\d, \d{1,2} [A-Z][a-z]{2}\)/g, '(as of <time>)').replace(/"as_of": "[^"]+"/, '"as_of": "<iso>"');
const a = JSON.parse(mir(0));
const b = JSON.parse(mir(12));
console.log(`as_of now: ${a.as_of}; 12 h on: ${b.as_of}`);
const same = strip(JSON.stringify(a, null, 1)) === strip(JSON.stringify(b, null, 1));
console.log(same ? 'ALL PASS: the same model but for as_of and the times shown' : 'FAILED: the models differ');
if (!same) {
  const x = strip(JSON.stringify(a, null, 1)).split('\n');
  const y = strip(JSON.stringify(b, null, 1)).split('\n');
  for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) { console.log(`- ${x[i]}\n+ ${y[i]}`); }
}
process.exitCode = same ? 0 : 1;
