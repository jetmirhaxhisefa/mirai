// token.mjs <work>: copies the owner's Claude token into the probe home, by code, never printed.
// It reads the owner's ~/.config/mirai: run it only with the owner's OK. Unit 52: the copy is
// deleted after the rehearsal (untoken.mjs); the probe home is kept for evidence.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const work = process.argv[2];
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const { readToken, writeToken } = await import(`${WT}/src/sign/token.js`);
writeToken(env, readToken(process.env));
console.log('token copied');
