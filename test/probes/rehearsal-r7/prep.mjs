// prep.mjs [--kind r7|before] [--host github|standin] [--source <path or url>] [--claude <version>]
//
// One probe home for R7 (kind r7, ~/.mirai-probes-r7-*) or for unit 57's before arm (kind before,
// ~/.mirai-probes-u57-before-*), from rehearsal56/prep.mjs. No launch, no token: Jet copies his token
// afterwards (token.mjs). Prints the home's path.
//
// - The sample app at the pinned tree (config.mjs PIN_TREE), MIRAI from this checkout (`init
//   --refresh`), the probe's developer key and machine key, autonomous_allowed = true, the ticket
//   prefix SAMPLE, e2e_paths, the context files, and B1's conventions files (the sample app's own
//   conventions-backend.md and conventions-frontend.md) merged on the integration branch.
// - Host "github" (R7's default; F152 needs a real host): the repo's remote is GitHub's sample app
//   and the integration branch is config.mjs R7_BRANCH. Nothing is pushed here: publish.mjs pushes
//   the branch once Jet says so, and Jet logs gh in for the probe (ghlogin.mjs).
// - Host "standin" (the before arm's default): a fake gh over a bare repo (<work>/host.git), main.
// - At the end, refresh.mjs: `mirai init --refresh` in a pty (the hooks, the signed update record).
// - No feature map: `mirai setup verify-app` writes and proves it (a real launch: runbook step).
// - The probe's own ~/.config/mirai/config.toml with [usage] reserve = 25 (never Jet's config), its
//   own keychain, its own Docker socket link to Jet's Docker, Claude Code <version> kept with a
//   stand-in green red-team result (rehearsal56/green.mjs) until the release's full red team.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CLAUDE_VERSION, CONVENTIONS, HOME_PREFIX, LOCAL_PIN, PIN, PIN_TREE, R7_BRANCH, SAMPLE_HTTPS, SAMPLE_SSH, U56C_BRANCH, U56D_BRANCH, U56D_BRANCHES, U57_BRANCH, U57_BRANCHES, U58H_BRANCH, U58H_BRANCHES, U58I_BRANCH, U58I_BRANCHES, U58J_BRANCH, U58J_BRANCHES, U58T_BRANCH, U58T_BRANCHES } from './config.mjs';
import { newProbeHome } from '../home.mjs';

const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const HERE = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
const REAL = process.env.HOME;

export function parseArgs(argv) {
  const get = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
  const kind = get('--kind', 'r7');
  // Unit 56c: `u56c`, the 56c rehearsal's homes (test/probes/rehearsal56c), on U56C_BRANCH.
  // Unit 56d: `u56d` (test/probes/rehearsal56d), on U56D_BRANCH with its own branch names.
  // Unit 57: `u57` (test/probes/rehearsal57's R2), on U57_BRANCH with its own branch names.
  // Unit 58h: `u58h` (test/probes/rehearsal58h), on U58H_BRANCH with its own branch names.
  // Unit 58i: `u58i` (test/probes/rehearsal58i), on U58I_BRANCH with its own branch names.
  // The 58j proof: `u58j` (test/probes/rehearsal58j), on U58J_BRANCH with its own branch names;
  // its short trial: `u58t`, on U58T_BRANCH.
  if (!['r7', 'before', 'u56c', 'u56d', 'u57', 'u58h', 'u58i', 'u58j', 'u58t'].includes(kind)) throw new Error(`--kind is r7 or before (or u56c, u56d, u57, u58h, u58i, u58j, u58t), not ${kind}`);
  const host = get('--host', kind === 'before' ? 'standin' : 'github');
  if (!['github', 'standin'].includes(host)) throw new Error(`--host is github or standin, not ${host}`);
  const source = get('--source', host === 'github' ? SAMPLE_SSH : join(REAL, 'Projects', 'mirai-sample-app'));
  return { kind, host, source, claude: get('--claude', CLAUDE_VERSION), branch: host === 'github' ? ({ u56c: U56C_BRANCH, u56d: U56D_BRANCH, u57: U57_BRANCH, u58h: U58H_BRANCH, u58i: U58I_BRANCH, u58j: U58J_BRANCH, u58t: U58T_BRANCH }[kind] ?? R7_BRANCH) : 'main' };
}

// The project config's edits, as text (pure; tested): the integration branch, the host, the ticket
// prefix, autonomous_allowed.
export function editConfig(cfg, { branch, branches = null }) {
  let out = cfg;
  const line = /^integration_branch = "([^"]+)"$/m.exec(out);
  if (!line || ![branch, 'main'].includes(line[1])) throw new Error(`the config has no integration_branch = "main" (or "${branch}") to edit`);
  out = out.replace(line[0], `integration_branch = "${branch}"\nhost = "github"${branches ? Object.entries(branches).map(([k, v]) => `\n${k} = "${v}"`).join('') : ''}`);
  if (!/^\[tickets\]/m.test(out)) out += '\n[tickets]\nkey_prefix = "SAMPLE"\n';
  out = out.replace('schema_version = 1\n', 'schema_version = 1\nautonomous_allowed = true\n');
  if (!/^autonomous_allowed = true$/m.test(out)) throw new Error('autonomous_allowed not set');
  return out;
}

// B1's conventions files, fitted to the sample app's config (pure; tested): a rule "(enforced by X)"
// whose check X the project doesn't name is left out, as setup would never write it; the context lint
// would refuse the whole file otherwise (and 56b-1 leaves a refused file out of the inputs).
export function fitConventions(text, checks) {
  const out = [];
  let skip = false;
  for (const line of text.split('\n')) {
    const m = /^- .*\(enforced by\s+`?([^`)]+?)`?\)\.?\s*$/.exec(line);
    if (m) {
      skip = !checks.includes(m[1].trim());
      if (skip) continue;
    } else if (skip && /^\s+\S/.test(line)) continue;
    else skip = false;
    out.push(line);
  }
  return out.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const o = parseArgs(process.argv.slice(2));
  const work = realpathSync(newProbeHome(HOME_PREFIX[o.kind], { base: REAL, span: true }));
  const home = join(work, 'home'), bin = join(work, 'bin'), tmp = join(work, 'tmp'), root = join(work, 'repo');
  for (const d of [home, bin, tmp, join(work, 'log'), join(work, 'results'), join(home, '.config', 'mirai'), join(home, 'Library', 'Preferences'), join(home, 'Library', 'Keychains'), join(home, '.docker', 'run'), join(work, 'claude-config')]) mkdirSync(d, { recursive: true, mode: 0o700 });
  writeFileSync(join(home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "MIRAI Probe"\nauthor_email = "probe@example.invalid"\n[usage]\nreserve = 25\n', { mode: 0o600 });
  writeFileSync(join(home, '.gitconfig'), '[user]\n\tname = MIRAI Probe\n\temail = probe@example.invalid\n');
  symlinkSync(join(REAL, '.docker', 'run', 'docker.sock'), join(home, '.docker', 'run', 'docker.sock'));
  for (const a of [['create-keychain', '-p', 'probe', 'probe.keychain-db'], ['default-keychain', '-s', 'probe.keychain-db'], ['list-keychains', '-s', 'probe.keychain-db'], ['set-keychain-settings', 'probe.keychain-db']]) execFileSync('/usr/bin/security', a, { env: { HOME: home } });
  if (!existsSync(join(REAL, '.local', 'share', 'claude', 'versions', o.claude))) throw new Error(`Claude Code ${o.claude} isn't installed`);
  symlinkSync(join(REAL, '.local', 'share', 'claude', 'versions', o.claude), join(bin, 'claude'));
  symlinkSync(process.execPath, join(bin, 'node'));
  const env = { PATH: `${bin}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: home, TMPDIR: tmp, ...(process.env.SSH_AUTH_SOCK ? { SSH_AUTH_SOCK: process.env.SSH_AUTH_SOCK } : {}), USER: process.env.USER, LANG: 'en_US.UTF-8', DISABLE_AUTOUPDATER: '1', SHELL: '/bin/zsh' };
  process.env.TMPDIR = tmp;

  // The source at the pinned tree: GitHub's PIN, or the local checkout's LOCAL_PIN (the same tree).
  // The clone of a GitHub URL uses your own SSH agent and known_hosts (your HOME), read only.
  const src = join(work, 'source.git');
  execFileSync('/usr/bin/git', ['clone', '--quiet', '--bare', ...(o.source.includes(':') && !o.source.startsWith('/') ? [] : ['--no-local']), o.source, src], { env: process.env });
  const has = (c) => { try { execFileSync('/usr/bin/git', ['-C', src, 'cat-file', '-e', `${c}^{commit}`], { stdio: 'ignore' }); return true; } catch { return false; } };
  const pin = has(PIN) ? PIN : has(LOCAL_PIN) ? LOCAL_PIN : null;
  if (!pin) throw new Error(`${o.source} has neither ${PIN} nor ${LOCAL_PIN}`);
  if (execFileSync('/usr/bin/git', ['-C', src, 'rev-parse', `${pin}^{tree}`]).toString().trim() !== PIN_TREE) throw new Error(`${pin}'s tree isn't the pinned tree ${PIN_TREE}`);

  const gitEnv = { PATH: '/usr/bin:/bin', HOME: home, GIT_CONFIG_NOSYSTEM: '1' };
  if (o.host === 'standin') {
    const bare = join(work, 'host.git');
    execFileSync('/usr/bin/git', ['clone', '--quiet', '--bare', '--no-local', src, bare]);
    execFileSync('/usr/bin/git', ['-C', bare, 'update-ref', 'refs/heads/main', pin]);
    const { fakeGh } = await import(`${WT}/test/helpers/fake-hosts.js`);
    const gh = fakeGh(bare);
    const ghDir = join(work, 'ghstate');
    mkdirSync(ghDir);
    writeFileSync(join(bin, 'gh'), readFileSync(gh.path, 'utf8').replaceAll(dirname(gh.path), ghDir), { mode: 0o755 });
    writeFileSync(join(ghDir, 'state.json'), readFileSync(join(dirname(gh.path), 'state.json')));
  }
  execFileSync('/usr/bin/git', ['clone', '--quiet', '--no-local', '--no-checkout', src, root], { env: gitEnv });
  const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: gitEnv }).toString();
  git('checkout', '-q', '-B', o.branch, pin);
  git('remote', 'set-url', 'origin', o.host === 'github' ? SAMPLE_HTTPS : 'https://github.com/acme/app.git');

  const { init } = await import(`${WT}/src/install/init.js`);
  const { createKeyPair, createMachineKey, writePublicKeyFile } = await import(`${WT}/src/sign/keys.js`);
  rmSync(join(root, '.mirai', 'custom'), { recursive: true, force: true });
  rmSync(join(root, 'frontend', 'src', 'flaky-seed.test.ts'), { force: true });
  // The integration branch first: init's store remembers it, and a later change is refused
  // (branch-changed). R7's is r7/integration (D-1).
  const cfg0 = join(root, '.mirai', 'config.toml');
  writeFileSync(cfg0, readFileSync(cfg0, 'utf8').replace(/^integration_branch = "main"$/m, `integration_branch = "${o.branch}"`));
  init({ cwd: root, env, refresh: true });
  const key = createKeyPair(env);
  writePublicKeyFile(root, key.keyId, key.publicPem);
  const machine = createMachineKey(env);
  writePublicKeyFile(root, machine.keyId, machine.publicPem, { machine: true });
  const ctx = join(root, '.mirai', 'context');
  mkdirSync(ctx, { recursive: true });
  rmSync(join(ctx, 'feature-map.md'), { force: true });
  for (const f of ['business.md', 'journeys.md']) copyFileSync(join(WT, 'registry', 'examples', 'context', f), join(ctx, f));
  const { e2ePathsText } = await import(`${WT}/src/setup/e2e-paths.js`);
  const { parseToml } = await import(`${WT}/src/config/toml.js`);
  const cfgPath = join(root, '.mirai', 'config.toml');
  let cfg = readFileSync(cfgPath, 'utf8');
  const checkNames = Object.keys(parseToml(Buffer.from(cfg)).checks ?? {});
  for (const f of CONVENTIONS) writeFileSync(join(ctx, f), fitConventions(readFileSync(join(WT, 'registry', 'examples', 'context', f), 'utf8'), checkNames));
  const w = e2ePathsText(cfg, parseToml(Buffer.from(cfg)));
  if (w.text) cfg = w.text;
  writeFileSync(cfgPath, editConfig(cfg, { branch: o.branch, branches: { u56d: U56D_BRANCHES, u57: U57_BRANCHES, u58h: U58H_BRANCHES, u58i: U58I_BRANCHES, u58j: U58J_BRANCHES, u58t: U58T_BRANCHES }[o.kind] ?? null }));
  // The owner's setup answer (verify-app, "more test accounts"), as in 55's and 56's rehearsals: a
  // second user and an empty account in the seed, their logins in the script container. Ivy uses
  // the second user to try another user's task (seed s2's planted bug).
  const edit = (rel, old, text) => {
    const path = join(root, rel);
    const before = readFileSync(path, 'utf8');
    if (!before.includes(old)) throw new Error(`${rel} doesn't have what the rehearsal edits`);
    writeFileSync(path, before.replace(old, text));
  };
  edit('backend/database/seeders/DatabaseSeeder.php', "            $user->tasks()->create(['title' => 'Try the task list'])->markDone();\n        }\n", "            $user->tasks()->create(['title' => 'Try the task list'])->markDone();\n        }\n\n        // A second user with four open tasks, and an account with none (for checks of the app).\n        $second = User::updateOrCreate(['email' => 'second@example.test'], ['name' => 'Second User', 'password' => $password]);\n        if ($second->tasks()->doesntExist()) {\n            foreach (range(1, 4) as $n) {\n                $second->tasks()->create(['title' => \"Second task {$n}\"]);\n            }\n        }\n        User::updateOrCreate(['email' => 'empty@example.test'], ['name' => 'Empty User', 'password' => $password]);\n");
  edit('docker-compose.yml', '      E2E_PASSWORD: demo-password\n', '      E2E_PASSWORD: demo-password\n      E2E_SECOND_EMAIL: second@example.test\n      E2E_SECOND_PASSWORD: demo-password\n      E2E_EMPTY_EMAIL: empty@example.test\n      E2E_EMPTY_PASSWORD: demo-password\n');
  git('add', '-A');
  git('commit', '-qm', `rehearsal prep (${{ r7: 'R7', before: '57 before arm', u56c: '56c', u56d: '56d', u57: '57 R2', u58h: '58h', u58i: '58i', u58j: '58j proof', u58t: '58j trial' }[o.kind]}): MIRAI at ${execFileSync('/usr/bin/git', ['-C', WT, 'rev-parse', '--short', 'HEAD']).toString().trim()}, probe key, machine key, context and conventions (B1), e2e_paths, ticket prefix, autonomous_allowed`);
  if (o.host === 'standin') {
    git('push', '-q', join(work, 'host.git'), 'HEAD:main');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
  }
  writeFileSync(join(work, 'env.json'), JSON.stringify(env));
  writeFileSync(join(work, 'r7.json'), `${JSON.stringify({ kind: o.kind, host: o.host, branch: o.branch, pin, pin_tree: PIN_TREE, mirai: execFileSync('/usr/bin/git', ['-C', WT, 'rev-parse', 'HEAD']).toString().trim(), claude: o.claude, made: new Date().toISOString(), published: o.host === 'standin' }, null, 2)}\n`);
  execFileSync(process.execPath, [join(HERE, '..', 'rehearsal56', 'green.mjs'), work, o.claude], { stdio: 'inherit' });
  if (o.kind === 'before') {
    const { writeArmFake } = await import(join(HERE, '..', 'calibration57', 'standins.mjs'));
    writeArmFake(work);
  }
  // `mirai init --refresh` in the pty: the hooks, and the update record signed with the probe's key.
  const { refreshHome } = await import(join(HERE, 'refresh.mjs'));
  console.log(refreshHome(work));
  console.log(work);
}
