// token.mjs <work>: copies the owner's Claude token into the probe home, by code, never printed.
// It reads the owner's ~/.config/mirai: run it only with the owner's OK. Unit 54: the copy is
// deleted after the rehearsal (untoken.mjs); the probe home is kept for evidence.
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const work = realpathSync(process.argv[2]);
if (!/\/\.mirai-probes-u54-[A-Za-z0-9]+$/.test(work)) throw new Error(`${work} isn't a unit 54 probe home`);
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const { readToken, writeToken } = await import(`${WT}/src/sign/token.js`);
writeToken(env, readToken(process.env));
console.log('token copied');
