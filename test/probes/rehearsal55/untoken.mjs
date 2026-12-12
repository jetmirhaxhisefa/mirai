// untoken.mjs <work> [<work> …]: deletes the token copies token.mjs made, after checking each path is
// inside its probe home. The probe homes themselves are kept for evidence.
import { existsSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { join, sep } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const { tokenPath } = await import(`${WT}/src/sign/token.js`);
for (const arg of process.argv.slice(2)) {
  const work = realpathSync(arg);
  if (!/\/\.mirai-probes-u55b?-[A-Za-z0-9]+(\/b)?$/.test(work)) throw new Error(`${work} isn't a unit 55 probe home`);
  const path = tokenPath(JSON.parse(readFileSync(join(work, 'env.json'), 'utf8')));
  if (!path.startsWith(`${work}${sep}`)) throw new Error(`the token path ${path} isn't inside ${work}: nothing deleted`);
  if (existsSync(path)) rmSync(path);
  console.log(existsSync(path) ? `still there: ${path}` : `token copy deleted (${path})`);
}
