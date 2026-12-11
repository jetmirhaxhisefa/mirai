// closemr.mjs <work> <number>: closes an MR on the stand-in host (as you would on the host's page).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const [work, number] = process.argv.slice(2);
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
process.env.PATH = env.PATH;
const { hostFor } = await import(`${WT}/src/ship/host.js`);
const { openStore } = await import(`${WT}/src/store/home.js`);
const { snapshot, trustedConfig } = await import(`${WT}/src/trust/snapshot.js`);
const cwd = join(work, 'repo');
const store = openStore({ cwd, env });
const h = hostFor({ config: trustedConfig(snapshot({ cwd, env })), remoteUrl: 'https://github.com/acme/app.git', store, env, root: store.checkout });
h.closeMr(Number(number));
console.log(`#${number}: ${h.mrState(Number(number)).state}`);
