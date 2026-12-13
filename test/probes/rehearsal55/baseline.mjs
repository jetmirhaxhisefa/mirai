// baseline.mjs <work> [--home b]: a stand-in test baseline for the integration commit (the test
// containers are stood in for stand-in tickets, steps.mjs): every test level passing, signed with
// the probe's key, as `mirai baseline` records it. A probe with a real ticket records the real one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const [work, ...rest] = process.argv.slice(2);
const side = rest.includes('--home') ? join(work, rest[rest.indexOf('--home') + 1]) : work;
const env = JSON.parse(readFileSync(join(side, 'env.json'), 'utf8'));
process.env.TMPDIR = env.TMPDIR;
const cwd = join(side, 'repo');
const { openStore } = await import(`${WT}/src/store/home.js`);
const { snapshot, trustedConfig } = await import(`${WT}/src/trust/snapshot.js`);
const { loadSigner } = await import(`${WT}/src/sign/signer.js`);
const { writeBaseline } = await import(`${WT}/src/baseline/store.js`);
const store = openStore({ cwd, env });
const trust = snapshot({ cwd, env });
const levels = Object.fromEntries((trustedConfig(trust).testing?.levels ?? []).filter((l) => !l.script).map((l) => [l.name, { state: 'pass', known_failures: [], tests: { total: 3, skipped: 0 } }]));
writeBaseline(store, { schema_version: 1, sha: trust.baseSha, levels }, loadSigner(env, store));
console.log(`stand-in baseline for ${trust.baseSha.slice(0, 12)}: ${Object.keys(levels).join(', ')}`);
