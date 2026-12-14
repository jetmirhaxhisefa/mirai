// regh.mjs <work>: writes the probe's stand-in `gh` again from test/helpers/fake-hosts.js (unit 56
// added the login and the pull lists the team section reads), keeping its state (<work>/ghstate).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const [work] = process.argv.slice(2);
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
process.env.TMPDIR = env.TMPDIR;
const { fakeGh } = await import(`${WT}/test/helpers/fake-hosts.js`);
const gh = fakeGh(join(work, 'host.git'));
writeFileSync(join(work, 'bin', 'gh'), readFileSync(gh.path, 'utf8').replaceAll(dirname(gh.path), join(work, 'ghstate')), { mode: 0o755 });
console.log(`gh rewritten in ${work}/bin (state kept)`);
