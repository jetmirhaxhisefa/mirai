// stale.mjs <work> <version> (R5): the probe's Claude Code version key changes: Claude Code
// <version> (installed in ~/.local/share/claude/versions) is kept as MIRAI's newest tested copy,
// with no red-team result for it, and <work>/stale tells the stand-in launches to take the real
// red-team status. Run from your own shell (the binary is your installed copy). Afterwards a green
// probe red team for it (green.mjs <work> <version>) and `rm <work>/stale` put it back.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const [work, version] = process.argv.slice(2);
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const cwd = join(work, 'repo');
const real = join(process.env.HOME, '.local', 'share', 'claude', 'versions', version);
const { openStore } = await import(`${WT}/src/store/home.js`);
const { loadSigner } = await import(`${WT}/src/sign/signer.js`);
const { keepTested, stageTested } = await import(`${WT}/src/redteam/tested.js`);
const store = openStore({ cwd, env });
const staged = await stageTested({ env, claude: { real, version } });
keepTested({ env, store, staged, signer: loadSigner(env, store) });
writeFileSync(join(work, 'stale'), `${new Date().toISOString()} Claude Code ${version} kept, no red-team result\n`);
console.log(`kept ${version} as the newest tested copy, no red-team result; ${join(work, 'stale')} written`);
