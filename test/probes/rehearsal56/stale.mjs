// stale.mjs <work> <version> (R5): the probe's Claude Code version key changes: Claude Code
// <version> (claudeBinary: the kept copy first) is kept as MIRAI's newest tested copy,
// with no red-team result for it, and <work>/stale tells the stand-in launches to take the real
// red-team status. Run from your own shell (the binary is your installed copy). Afterwards a green
// probe red team for it (green.mjs <work> <version>) and `rm <work>/stale` put it back.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { claudeBinary } from '../rehearsal-r7/config.mjs';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const [work, version] = process.argv.slice(2);
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const cwd = join(work, 'repo');
const real = claudeBinary(version, process.env.HOME);
if (!real) throw new Error(`Claude Code ${version} isn't there`);
const { openStore } = await import(`${WT}/src/store/home.js`);
const { loadSigner } = await import(`${WT}/src/sign/signer.js`);
const { keepTested, stageTested } = await import(`${WT}/src/redteam/tested.js`);
const store = openStore({ cwd, env });
const staged = await stageTested({ env, claude: { real, version } });
keepTested({ env, store, staged, signer: loadSigner(env, store) });
writeFileSync(join(work, 'stale'), `${new Date().toISOString()} Claude Code ${version} kept, no red-team result\n`);
console.log(`kept ${version} as the newest tested copy, no red-team result; ${join(work, 'stale')} written`);
