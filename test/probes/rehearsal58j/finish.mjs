// finish.mjs <work> merge | clean [--keep]
//   merge   only when count.json and quality.json both pass: `mirai merge <EPIC>` as the owner, into
//           r58j/integration (never main)
//   clean   the token copy and the gh login out, the results copied to ~/.mirai-probe-results/u58j/, and
//           the home deleted on a pass (kept on a fail, or with --keep)
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { KIND, LIMITS, WT } from './config.mjs';
import { ANSWERS } from '../rehearsal-r7/lib.mjs';
import { probeHomes } from '../rehearsal-r7/token.mjs';
import { finish, realHome } from '../home.mjs';
import { terminal } from './proc.mjs';

export const verdict = (count, quality) => (count?.pass === true && quality?.pass === true ? 'pass' : count && quality ? 'fail' : 'open');
if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const [work] = probeHomes(args.slice(0, 1));
  if (JSON.parse(readFileSync(join(work, 'r7.json'), 'utf8')).kind !== KIND) throw new Error(`${work} isn't a 58j home`);
  const read = (n) => (existsSync(join(work, 'results', n)) ? JSON.parse(readFileSync(join(work, 'results', n), 'utf8')) : null);
  const v = verdict(read('count.json'), read('quality.json'));
  if (args[1] === 'merge') {
    if (v !== 'pass') throw new Error(`not merged: the proof is ${v}`);
    const r = await terminal(work, ['merge', read('freeze.json').epic], { flags: ANSWERS.merge, why: 'merge', minutes: LIMITS.terminalMinutes });
    process.exitCode = r.code === 0 ? 0 : 1;
  } else if (args[1] === 'clean') {
    if (spawnSync(process.execPath, [join(WT, 'test/probes/rehearsal-r7/untoken.mjs'), work], { stdio: 'inherit' }).status !== 0) throw new Error('untoken failed: nothing copied or deleted');
    const files = readdirSync(join(work, 'results')).map((n) => `results/${n}`).filter((f) => statSync(join(work, f)).isFile());
    const r = finish(work, { ok: v === 'pass' && !args.includes('--keep'), results: files, kind: KIND, base: realHome() });
    console.log(`the proof: ${v}; results: ${r.results}; the home ${r.kept ? `is kept: ${work}` : 'is deleted'}`);
  } else throw new Error('usage: finish.mjs <work> merge | clean [--keep]');
}
