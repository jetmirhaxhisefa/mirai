// token.mjs <work> [<work> …]: copies the owner's Claude token into each R7 or 57-before probe home,
// by code, never printed (rehearsal56/token.mjs). It reads the owner's own MIRAI token: only Jet
// runs it, in his terminal. untoken.mjs deletes the copies after the rehearsal.
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { isProbeHome } from './config.mjs';

export function probeHomes(args) {
  const works = args.map((p) => realpathSync(p));
  for (const work of works) if (!isProbeHome(work)) throw new Error(`${work} isn't an R7, 57-before, 56c or 56d probe home: nothing copied`);
  if (!works.length) throw new Error('usage: token.mjs <probe home> [<probe home> …]');
  return works;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
  const works = probeHomes(process.argv.slice(2));
  const { readToken, writeToken } = await import(`${WT}/src/sign/token.js`);
  const token = readToken(process.env);
  for (const work of works) {
    writeToken(JSON.parse(readFileSync(join(work, 'env.json'), 'utf8')), token);
    console.log(`token copied: ${work}`);
  }
}
