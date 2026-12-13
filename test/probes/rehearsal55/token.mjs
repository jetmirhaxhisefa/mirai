// token.mjs <work> [<work> …]: copies the owner's Claude token into each unit 55 probe home, by code,
// never printed. It reads the owner's ~/.config/mirai: only the owner runs it. The copies are
// deleted after the rehearsal (untoken.mjs); the probe homes are kept for evidence until recorded.
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const { readToken, writeToken } = await import(`${WT}/src/sign/token.js`);
const works = process.argv.slice(2).map((p) => realpathSync(p));
for (const work of works) if (!/\/\.mirai-probes-u55b?-[A-Za-z0-9]+(\/b)?$/.test(work)) throw new Error(`${work} isn't a unit 55 probe home: nothing copied`);
const token = readToken(process.env);
for (const work of works) {
  writeToken(JSON.parse(readFileSync(join(work, 'env.json'), 'utf8')), token);
  console.log(`token copied: ${work}`);
}
