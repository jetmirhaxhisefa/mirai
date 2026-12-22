// refresh.mjs <work>: after a MIRAI fix pulled into ~/src/mirai (a red R2 case fixed on the Mac),
// the probe home's sample app is refreshed to this checkout's code, as a developer does it: `mirai
// init --refresh` in a pty, its two commits on mirai/linux-p04 (rehearsal-r7/refresh.mjs's shape),
// pushed to GitHub through the probe's gh login. The red team then runs on the new code (r2.mjs).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { INTEGRATION } from './config.mjs';
import { ahead, git, p04Home, pushIntegration, readEnv, term } from './lib.mjs';

const work = p04Home(process.argv[2]);
process.env.TMPDIR = readEnv(work).TMPDIR;
if (git(work, ['symbolic-ref', '--short', 'HEAD']) !== INTEGRATION) throw new Error(`the probe repo isn't on ${INTEGRATION}`);
const r = term(work, `init-refresh-${Date.now()}`, ['init', '--refresh'], [['--rule', 'type (\\S+) to confirm: ?$=>\\1']]);
if (r.code !== 0) throw new Error(`mirai init --refresh (exit ${r.code}): ${r.text.slice(-800)}`);
const root = join(work, 'repo');
git(work, ['add', '-A']);
if (existsSync(join(root, '.mirai', 'records', '_mirai'))) git(work, ['restore', '--staged', '.mirai/records/_mirai']);
if (git(work, ['diff', '--cached', '--name-only'])) git(work, ['commit', '-qm', 'MIRAI refresh']);
if (existsSync(join(root, '.mirai', 'records', '_mirai'))) {
  git(work, ['add', '.mirai/records/_mirai']);
  if (git(work, ['diff', '--cached', '--name-only'])) git(work, ['commit', '-qm', 'MIRAI refresh: the update record']);
}
if (ahead(work) > 0) pushIntegration(work);
console.log(git(work, ['log', '--oneline', '-3']));
