// untoken.mjs <work> [<work> …]: deletes the Claude token copies token.mjs made (each path checked
// to be inside its probe home), and logs gh out of a probe home ghlogin.mjs logged in (its own
// config and keychain only). The probe homes are kept for evidence until the results are recorded.
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, sep } from 'node:path';
import { probeHomes } from './token.mjs';

const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const { tokenPath } = await import(`${WT}/src/sign/token.js`);
for (const work of probeHomes(process.argv.slice(2))) {
  const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
  const path = tokenPath(env);
  if (!path.startsWith(`${work}${sep}`)) throw new Error(`the token path ${path} isn't inside ${work}: nothing deleted`);
  if (existsSync(path)) rmSync(path);
  console.log(existsSync(path) ? `still there: ${path}` : `token copy deleted (${path})`);
  const ghConfig = join(env.HOME, '.config', 'gh');
  if (existsSync(join(ghConfig, 'hosts.yml'))) {
    spawnSync('/opt/homebrew/bin/gh', ['auth', 'logout', '--hostname', 'github.com'], { env: { PATH: '/usr/bin:/bin', HOME: env.HOME, GH_CONFIG_DIR: ghConfig }, stdio: 'inherit' });
    rmSync(join(ghConfig, 'hosts.yml'), { force: true });
    console.log(existsSync(join(ghConfig, 'hosts.yml')) ? `gh still logged in: ${ghConfig}` : `gh logged out (${ghConfig})`);
  }
}
