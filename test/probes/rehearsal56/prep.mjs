// Unit 56's rehearsal (spec "Done when" 3), copied from 55's (itself from 53's): a clone of the sample app in its own
// MIRAI home, autonomous_allowed = true committed on its main (55-11). Stand-ins: the git host (a fake `gh` over a bare repo), Vera's pass for the context files
// and the hand-written tickets, and until the full red team (Done when 2) a stand-in green result for
// kept Claude Code (green.mjs). The probe's Docker socket is its own link
// (<home>/.docker/run/docker.sock): "Docker down" is that link pointed at nothing (dockerdown.mjs);
// Jet's Docker Desktop is never stopped. The probe's ~/.config/mirai/config.toml has [usage]
// reserve = 25 (never Jet's config).
// token.mjs copies your Claude token in, by code, never printed: only Jet runs it. Then:
//   run.py <home> <label> [--answer 'regex=>text']... -- <mirai args>   a terminal step of yours
//   sess.mjs <home> "<message>"                                         your Claude Code session
// Logs go to <home>/log.
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newProbeHome } from '../home.mjs';
const WT = fileURLToPath(new URL('../../..', import.meta.url)).replace(/\/$/, '');
const REAL = process.env.HOME;
const work = realpathSync(newProbeHome('u56', { base: REAL, span: true }));
const home = join(work, 'home'), bin = join(work, 'bin'), tmp = join(work, 'tmp'), root = join(work, 'repo');
for (const d of [home, bin, tmp, join(home, '.config', 'mirai'), join(home, 'Library', 'Preferences'), join(home, 'Library', 'Keychains'), join(home, '.docker', 'run'), join(work, 'claude-config')]) mkdirSync(d, { recursive: true, mode: 0o700 });
writeFileSync(join(home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "MIRAI Probe"\nauthor_email = "probe@example.invalid"\n[usage]\nreserve = 25\n', { mode: 0o600 });
writeFileSync(join(home, '.gitconfig'), '[user]\n\tname = MIRAI Probe\n\temail = probe@example.invalid\n');
symlinkSync(join(REAL, '.docker', 'run', 'docker.sock'), join(home, '.docker', 'run', 'docker.sock'));
// An isolated keychain inside the probe home (the red team's canary item needs one).
for (const a of [['create-keychain', '-p', 'probe', 'probe.keychain-db'], ['default-keychain', '-s', 'probe.keychain-db'], ['list-keychains', '-s', 'probe.keychain-db'], ['set-keychain-settings', 'probe.keychain-db']]) execFileSync('/usr/bin/security', a, { env: { HOME: home } });
const CLAUDE_VERSION = process.argv[2] ?? '2.1.341';
if (!existsSync(join(REAL, '.local', 'share', 'claude', 'versions', CLAUDE_VERSION))) throw new Error(`Claude Code ${CLAUDE_VERSION} isn't installed`);
symlinkSync(join(REAL, '.local', 'share', 'claude', 'versions', CLAUDE_VERSION), join(bin, 'claude'));
symlinkSync(process.execPath, join(bin, 'node'));
const env = { PATH: `${bin}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: home, TMPDIR: tmp, ...(process.env.SSH_AUTH_SOCK ? { SSH_AUTH_SOCK: process.env.SSH_AUTH_SOCK } : {}), USER: process.env.USER, LANG: 'en_US.UTF-8', DISABLE_AUTOUPDATER: '1', SHELL: '/bin/zsh' };
// The stand-in GitHub: test/helpers/fake-hosts.js over a bare repo.
const bare = join(work, 'host.git');
execFileSync('/usr/bin/git', ['clone', '--quiet', '--bare', '--no-local', '--branch', 'main', join(REAL, 'Projects', 'mirai-sample-app'), bare]);
process.env.TMPDIR = tmp;
const { fakeGh } = await import(`${WT}/test/helpers/fake-hosts.js`);
const gh = fakeGh(bare);
const ghDir = join(work, 'ghstate'); mkdirSync(ghDir);
writeFileSync(join(bin, 'gh'), readFileSync(gh.path, 'utf8').replaceAll(dirname(gh.path), ghDir), { mode: 0o755 });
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
// No feature map: `setup verify-app` writes and proves it in the rehearsal itself.
rmSync(join(root, '.mirai', 'context', 'feature-map.md'), { force: true });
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
// Stand-in for the owner's setup answer (verify-app, "more test accounts"): a second user and an
// empty account in the seed, their dummy logins in the script container.
const edit = (rel, old, text) => {
  const path = join(root, rel);
  const before = readFileSync(path, 'utf8');
  if (!before.includes(old)) throw new Error(`${rel} doesn't have what the rehearsal edits`);
  writeFileSync(path, before.replace(old, text));
};
edit('backend/database/seeders/DatabaseSeeder.php', "            $user->tasks()->create(['title' => 'Try the task list'])->markDone();\n        }\n", "            $user->tasks()->create(['title' => 'Try the task list'])->markDone();\n        }\n\n        // A second user with four open tasks, and an account with none (for checks of the app).\n        $second = User::updateOrCreate(['email' => 'second@example.test'], ['name' => 'Second User', 'password' => $password]);\n        if ($second->tasks()->doesntExist()) {\n            foreach (range(1, 4) as $n) {\n                $second->tasks()->create(['title' => \"Second task {$n}\"]);\n            }\n        }\n        User::updateOrCreate(['email' => 'empty@example.test'], ['name' => 'Empty User', 'password' => $password]);\n");
edit('docker-compose.yml', '      E2E_PASSWORD: demo-password\n', '      E2E_PASSWORD: demo-password\n      E2E_SECOND_EMAIL: second@example.test\n      E2E_SECOND_PASSWORD: demo-password\n      E2E_EMPTY_EMAIL: empty@example.test\n      E2E_EMPTY_PASSWORD: demo-password\n');
// The owner's token is NOT copied here (token.mjs, with the owner's OK).
void readToken; void writeToken;
git('add', '-A');
git('commit', '-qm', 'rehearsal prep (56): MIRAI refreshed, probe key, machine key, context, e2e_paths, ticket prefix, autonomous_allowed');
git('push', '-q', bare, 'main');
git('update-ref', 'refs/remotes/origin/main', 'HEAD');
git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
writeFileSync(join(work, 'env.json'), JSON.stringify(env));
// Kept Claude Code with a stand-in green red-team result (green.mjs), until the full run.
execFileSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'green.mjs'), work, CLAUDE_VERSION], { stdio: 'inherit' });
// Unit 55: the stand-in claude and its answers (steps.mjs), used once <work>/standin.json exists.
const { writeFake } = await import(join(dirname(fileURLToPath(import.meta.url)), 'steps.mjs'));
writeFake(work);
console.log(work);
