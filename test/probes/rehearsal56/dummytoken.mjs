// dummytoken.mjs <work>: a dummy login token in a dry-run probe home (R56_DRY=1), so the harness can
// be tried before Jet copies the real one (token.mjs). It signs nothing in: no real launch uses it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const work = process.argv[2];
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const { writeToken } = await import(`${WT}/src/sign/token.js`);
writeToken(env, `sk-ant-oat01-${'Ag3_-k'.repeat(16)}`);
console.log('dummy token written');
