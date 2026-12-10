// untoken.mjs <work>: deletes the token copy token.mjs made, after checking its path is inside the
// probe home. The probe home itself is kept for evidence.
import { existsSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { join, sep } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const work = realpathSync(process.argv[2]);
if (!/\/\.mirai-probes-u52-[A-Za-z0-9]+$/.test(work)) throw new Error(`${work} isn't a unit 52 probe home`);
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const { tokenPath } = await import(`${WT}/src/sign/token.js`);
const path = tokenPath(env);
if (!path.startsWith(`${work}${sep}`)) throw new Error(`the token path ${path} isn't inside ${work}: nothing deleted`);
if (existsSync(path)) rmSync(path);
console.log(existsSync(path) ? 'still there' : `token copy deleted (${path})`);
