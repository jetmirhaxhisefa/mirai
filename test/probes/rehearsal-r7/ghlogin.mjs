// ghlogin.mjs <work>: Jet logs gh in for one R7 probe home (host "github"), in his own terminal:
// gh's browser login, its token kept in the probe home's own keychain or gh config, never in
// Jet's. MIRAI's pushes and pull requests (and the session's worker, which runs with the probe's
// HOME) then reach the real sample app. untoken.mjs logs it out. Nothing here reads a token.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { probeHomes } from './token.mjs';

const [work] = probeHomes(process.argv.slice(2, 3));
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const genv = { PATH: '/usr/bin:/bin', HOME: env.HOME, GH_CONFIG_DIR: join(env.HOME, '.config', 'gh'), GH_PROMPT_DISABLED: '', BROWSER: 'open' };
const r = spawnSync('/opt/homebrew/bin/gh', ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web', '--scopes', 'repo'], { env: genv, stdio: 'inherit' });
// git over HTTPS (the probe's origin) through gh's login, as a developer's machine has it: else a
// `git pull` of the merged documents fails (R7 run 1, 2026-12-17). Config only; no token is read.
if (r.status === 0) spawnSync('/opt/homebrew/bin/gh', ['auth', 'setup-git', '--hostname', 'github.com'], { env: genv, stdio: 'inherit' });
spawnSync('/opt/homebrew/bin/gh', ['auth', 'status', '--hostname', 'github.com'], { env: genv, stdio: 'inherit' });
process.exitCode = r.status ?? 1;
