// Unit 56d's J2 (spec A.11, the forced escalation), copied from 56c's R3 prep, itself 56b's prep (itself 56's): a clone of the sample app in
// its own MIRAI home (~/.mirai-probes-r56b-*), stand-ins only: the git host (a fake `gh` over a bare
// repo), Vera's pass for the hand-written tickets, a stand-in claude (steps.mjs) and the red team's
// status (green). No Claude token and no real Claude Code: a dummy token (dummytoken.mjs) signs
// nothing in, and every launch is the stand-in. The probe's Docker socket is a link to Jet's, for
// MIRAI's named checks (Docker Desktop is never stopped). Logs go to <home>/log.
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newProbeHome } from '../../home.mjs';
const WT = fileURLToPath(new URL('../../../..', import.meta.url)).replace(/\/$/, '');
const REAL = process.env.HOME;
// Unit 57 (R1 (c)): PROBE_KIND names the home's kind (u57-r1c for 57's rehearsal); 56d's is u56d.
const work = realpathSync(newProbeHome(process.env.PROBE_KIND ?? 'u56d', { base: REAL, span: true }));
const home = join(work, 'home'), bin = join(work, 'bin'), tmp = join(work, 'tmp'), root = join(work, 'repo');
for (const d of [home, bin, tmp, join(home, '.config', 'mirai'), join(home, 'Library', 'Preferences'), join(home, 'Library', 'Keychains'), join(home, '.docker', 'run'), join(work, 'claude-config')]) mkdirSync(d, { recursive: true, mode: 0o700 });
writeFileSync(join(home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "MIRAI Probe"\nauthor_email = "probe@example.invalid"\n[usage]\nreserve = 25\n', { mode: 0o600 });
writeFileSync(join(home, '.gitconfig'), '[user]\n\tname = MIRAI Probe\n\temail = probe@example.invalid\n');
symlinkSync(join(REAL, '.docker', 'run', 'docker.sock'), join(home, '.docker', 'run', 'docker.sock'));
symlinkSync(process.execPath, join(bin, 'node'));
// A stand-in terminal-notifier (MIRAI's desktop notification finds it on PATH): it writes each
// notification to <work>/notify.log, one line of its arguments, and shows nothing on the screen.
writeFileSync(join(bin, 'terminal-notifier'), `#!/bin/sh\nfor a in "$@"; do printf '%s\\t' "$a"; done >> '${join(work, 'notify.log')}'\necho >> '${join(work, 'notify.log')}'\n`, { mode: 0o755 });
const env = { PATH: `${bin}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: home, TMPDIR: tmp, ...(process.env.SSH_AUTH_SOCK ? { SSH_AUTH_SOCK: process.env.SSH_AUTH_SOCK } : {}), USER: process.env.USER, LANG: 'en_US.UTF-8', DISABLE_AUTOUPDATER: '1', SHELL: '/bin/zsh' };
// The stand-in GitHub: test/helpers/fake-hosts.js over a bare repo.
const bare = join(work, 'host.git');
execFileSync('/usr/bin/git', ['clone', '--quiet', '--bare', '--no-local', '--branch', 'main', join(REAL, 'Projects', 'mirai-sample-app'), bare]);
process.env.TMPDIR = tmp;
const { fakeGh } = await import(`${WT}/test/helpers/fake-hosts.js`);
const gh = fakeGh(bare);
const ghDir = join(work, 'ghstate'); mkdirSync(ghDir);
writeFileSync(join(bin, 'gh-fake'), readFileSync(gh.path, 'utf8').replaceAll(dirname(gh.path), ghDir), { mode: 0o755 });
// 56c R3 (d), F175: GitHub's passing fault. While <work>/ghfail holds a count above 0, each
// `gh pr create` fails as GitHub's GraphQL error does, and the count goes down by one.
writeFileSync(join(bin, 'gh'), `#!/bin/sh
F='${join(work, 'ghfail')}'
if [ "$1" = pr ] && [ "$2" = create ] && [ -f "$F" ] && [ "$(cat "$F")" -gt 0 ]; then
  echo $(( $(cat "$F") - 1 )) > "$F"; echo "$(date -u +%FT%TZ) pr create: GraphQL fault" >> '${join(work, 'ghfail.log')}'
  echo 'GraphQL: Something went wrong while executing your query. This may be the result of a timeout, or it could be a GitHub bug. (createPullRequest)' >&2; exit 1
fi
exec '${join(bin, 'gh-fake')}' "$@"
`, { mode: 0o755 });
writeFileSync(join(ghDir, 'state.json'), readFileSync(join(dirname(gh.path), 'state.json')));
const gitEnv = { PATH: '/usr/bin:/bin', HOME: home, GIT_CONFIG_NOSYSTEM: '1' };
execFileSync('/usr/bin/git', ['clone', '--quiet', '--no-local', bare, root], { env: gitEnv });
const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: gitEnv }).toString();
git('remote', 'set-url', 'origin', 'https://github.com/acme/app.git');
const { init } = await import(`${WT}/src/install/init.js`);
const { createKeyPair, writePublicKeyFile } = await import(`${WT}/src/sign/keys.js`);
const { readToken, writeToken } = await import(`${WT}/src/sign/token.js`);
rmSync(join(root, '.mirai', 'custom'), { recursive: true, force: true });
rmSync(join(root, 'frontend', 'src', 'flaky-seed.test.ts'), { force: true });
init({ cwd: root, env, refresh: true });
const key = createKeyPair(env);
writePublicKeyFile(root, key.keyId, key.publicPem);
// Unit 53: the probe's machine key, committed on main (53-16).
const { createMachineKey } = await import(`${WT}/src/sign/keys.js`);
const machine = createMachineKey(env);
writePublicKeyFile(root, machine.keyId, machine.publicPem, { machine: true });
mkdirSync(join(root, '.mirai', 'context'), { recursive: true });
for (const f of ['business.md', 'journeys.md']) writeFileSync(join(root, '.mirai', 'context', f), readFileSync(join(WT, 'registry', 'examples', 'context', f)));
const { e2ePathsText } = await import(`${WT}/src/setup/e2e-paths.js`);
const { parseToml } = await import(`${WT}/src/config/toml.js`);
const cfgPath = join(root, '.mirai', 'config.toml');
let cfg = readFileSync(cfgPath, 'utf8');
const w = e2ePathsText(cfg, parseToml(Buffer.from(cfg)));
if (w.text) cfg = w.text;
if (!/^host\s*=/m.test(cfg)) cfg = cfg.replace('integration_branch = "main"', 'integration_branch = "main"\nhost = "github"');
cfg += '\n[tickets]\nkey_prefix = "SAMPLE"\n';
// Unit 55 (55-11): the project allows the autonomous preset.
cfg = cfg.replace('schema_version = 1\n', 'schema_version = 1\nautonomous_allowed = true\n');
if (!/^autonomous_allowed = true$/m.test(cfg)) throw new Error('autonomous_allowed not set');
writeFileSync(cfgPath, cfg);
// The owner's token is NOT copied here (token.mjs, with the owner's OK).
void readToken;
git('add', '-A');
git('commit', '-qm', 'rehearsal prep (56d J2): MIRAI refreshed, probe key, machine key, context, e2e_paths, ticket prefix, autonomous_allowed');
git('push', '-q', bare, 'main');
git('update-ref', 'refs/remotes/origin/main', 'HEAD');
git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
writeFileSync(join(work, 'env.json'), JSON.stringify(env));
// Unit 55: the stand-in claude and its answers (steps.mjs), used once <work>/standin.json exists.
const { writeFake } = await import(join(dirname(fileURLToPath(import.meta.url)), 'steps.mjs'));
writeFake(work);
// Every ticket is a stand-in (no real launch).
writeFileSync(join(work, 'standin.json'), '{"real":[]}\n');
// The dummy token (no Claude token: every launch is the stand-in).
writeToken(env, `sk-ant-oat01-${'Ag3_-k'.repeat(16)}`);
// MIRAI's hooks, as `mirai init --refresh` in a terminal installs them.
const { spawnSync } = await import('node:child_process');
const ini = spawnSync('python3', [join(dirname(fileURLToPath(import.meta.url)), 'run.py'), work, 'init-refresh', '--', 'init', '--refresh'], { encoding: 'utf8', env: { ...process.env, TAILN: '5' } });
if (!/\[exit 0,/.test(ini.stdout)) throw new Error(`mirai init --refresh: ${ini.stdout}`);
if (git('status', '--porcelain')) {
  git('add', '-A');
  git('commit', '-qm', 'rehearsal prep (56d J2): mirai init --refresh');
  git('push', '-q', bare, 'main');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
}
console.log(work);
