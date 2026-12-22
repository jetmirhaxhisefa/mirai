// ghtoken.mjs <work>: Jet logs gh in for the P04 probe home with his fine-grained GitHub token
// (only jetmirhaxhisefa/mirai-sample-app; Contents and Pull requests read and write), in his own
// miraiprobe terminal, never through a Claude Code session. The token is read with echo off and
// goes to `gh auth login --with-token` on stdin; gh keeps it in the probe home's own gh config
// (home/.config/gh, plain-text storage inside the probe home: never miraiprobe's keyring, never
// ~/.config/gh). Then `gh auth setup-git` makes the probe's git push over HTTPS through that login,
// and `gh auth status` shows the account (gh masks the token). finish.mjs logs it out and deletes it.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { GH, p04Home, readEnv } from './lib.mjs';

const work = p04Home(process.argv[2]);
const env = readEnv(work);
const genv = { PATH: '/usr/bin:/bin', HOME: env.HOME, GH_CONFIG_DIR: join(env.HOME, '.config', 'gh'), GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' };
mkdirSync(genv.GH_CONFIG_DIR, { recursive: true, mode: 0o700 });
if (!process.stdin.isTTY) throw new Error('run it in your own terminal (it reads the token with echo off)');

process.stdout.write('Paste the fine-grained GitHub token for mirai-sample-app, then Enter (nothing is shown): ');
spawnSync('stty', ['-echo'], { stdio: 'inherit' });
let token = '';
try {
  token = await new Promise((done) => {
    let buf = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (d) => {
      buf += d;
      if (buf.includes('\n') || buf.includes('\r')) {
        process.stdin.pause();
        done(buf.split(/[\r\n]/)[0].trim());
      }
    });
  });
} finally {
  spawnSync('stty', ['echo'], { stdio: 'inherit' });
  process.stdout.write('\n');
}
if (!/^github_pat_[A-Za-z0-9_]{20,}$/.test(token)) {
  token = '';
  console.log('That isn\'t a fine-grained token (they start with github_pat_): nothing saved. Run it again.');
  process.exit(1);
}
const login = spawnSync(GH, ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--with-token', '--insecure-storage'], { env: genv, input: `${token}\n`, stdio: ['pipe', 'inherit', 'inherit'] });
token = '';
if (login.status !== 0) process.exit(login.status ?? 1);
spawnSync(GH, ['auth', 'setup-git', '--hostname', 'github.com'], { env: genv, stdio: 'inherit' });
const status = spawnSync(GH, ['auth', 'status', '--hostname', 'github.com'], { env: genv, stdio: 'inherit' });
// What the token may do: the sample app readable, its permissions as GitHub reports them for it.
const repo = spawnSync(GH, ['api', 'repos/jetmirhaxhisefa/mirai-sample-app', '--jq', '.full_name + " push=" + (.permissions.push|tostring)'], { env: genv, encoding: 'utf8' });
console.log(repo.status === 0 ? `the token reaches ${repo.stdout.trim()}` : `the token can't read the sample app: ${String(repo.stderr).trim().slice(0, 200)}`);
const other = spawnSync(GH, ['api', 'repos/jetmirhaxhisefa/mirai', '--jq', '.permissions.push'], { env: genv, encoding: 'utf8' });
console.log(other.status === 0 && other.stdout.trim() === 'true' ? 'WARNING: the token can push to jetmirhaxhisefa/mirai too: limit it to mirai-sample-app only' : 'ok: the token can\'t push to jetmirhaxhisefa/mirai');
process.exitCode = status.status ?? 1;
