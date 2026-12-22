// prep.mjs: the P04 probe home on the Ubuntu laptop (spec A.8), as `miraiprobe`, no launch. Prints
// its path last. From rehearsal-r7/prep.mjs, for Linux:
// - preflight first (test/probes/linux/host.js): Linux, not root, no ssh-agent of yours, no work
//   secret or other checkout in the home folder (names only, nothing opened). Any finding: nothing made.
// - The home: ~/.mirai-probes-p04-XXXXXX through ../home.mjs (span: finish.mjs ends it). Inside:
//   home/ (the probe's HOME: its store lands in home/.local/share/mirai, its key and token in
//   home/.config/mirai, gh's login in home/.config/gh), bin/ (node, and claude: the installed
//   native Claude Code, by its real path), tmp/ (TMPDIR), repo/ (the sample app), log/, results/.
// - The sample app from ~/src/mirai-sample-app at the pinned tree, origin GitHub's HTTPS URL, on
//   its own integration branch mirai/linux-p04; ticket branches mirai/{ticket}-{slug} (spec A.6).
// - MIRAI from this checkout (init, then `mirai init --refresh` in a pty: the hooks and the signed
//   update record), the probe's developer and machine keys, the context and conventions files, the
//   ticket prefix SAMPLE, and R1's hand-written ticket with a stand-in Vera pass (no launch may run
//   before the red team, so no agent can write it).
// - The Claude token: miraiprobe's own (~/.config/mirai/claude-token, set by Jet with `mirai token
//   set`), copied into the probe home by code, never printed. Docker: the rootless daemon of
//   miraiprobe ($XDG_RUNTIME_DIR/docker.sock, from the real env).
// Nothing is pushed here: publish.mjs pushes the integration branch after Jet's gh login.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { BRANCHES, CONVENTIONS, INTEGRATION, KIND, LOCAL_PIN, PIN, PIN_TREE, R1_KEY, R1_TICKET, SAMPLE_HTTPS, WT } from './config.mjs';
import { probeHome } from '../home.mjs';

// The probe's environment (pure; tested): only what a developer's shell on this laptop has that
// MIRAI uses, with the probe's HOME, PATH and TMPDIR. The ssh-agent is never passed.
export function probeEnv({ work, real }) {
  const env = {
    PATH: `${join(work, 'bin')}:/usr/local/bin:/usr/bin:/bin`, HOME: join(work, 'home'), TMPDIR: join(work, 'tmp'),
    USER: real.USER ?? 'miraiprobe', LOGNAME: real.LOGNAME ?? real.USER ?? 'miraiprobe', LANG: 'C.UTF-8', SHELL: '/bin/bash', DISABLE_AUTOUPDATER: '1',
  };
  for (const k of ['XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS']) if (real[k]) env[k] = real[k];
  return env;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { preflight } = await import('../linux/host.js');
  const why = preflight();
  if (!process.env.XDG_RUNTIME_DIR) why.push('XDG_RUNTIME_DIR is not set: log in to a normal session (sudo machinectl shell miraiprobe@), so rootless Docker and D-Bus are found');
  if (why.length) {
    console.log(`refused, nothing made:\n- ${why.join('\n- ')}`);
    process.exit(2);
  }
  const REAL = homedir();
  const source = join(REAL, 'src', 'mirai-sample-app');
  if (!existsSync(join(source, '.git'))) throw new Error(`${source} isn't a clone of the sample app`);
  const { findClaude } = await import(`${WT}/src/redteam/claude.js`);
  const found = findClaude(process.env);
  if (!found) throw new Error('no claude on PATH: install Claude Code with its native installer');
  const claudeReal = realpathSync(found);
  const { readToken, writeToken } = await import(`${WT}/src/sign/token.js`);
  let token;
  try {
    token = readToken(process.env);
  } catch (err) {
    throw new Error(`miraiprobe has no Claude token for MIRAI (${err.code ?? err.message}): Jet sets it himself, in his miraiprobe terminal: node ~/src/mirai/bin/mirai.js token set`);
  }

  const work = realpathSync(probeHome(KIND, { base: REAL, span: true }));
  const home = join(work, 'home'), bin = join(work, 'bin'), tmp = join(work, 'tmp'), root = join(work, 'repo');
  for (const d of [home, bin, tmp, join(work, 'log'), join(work, 'results'), join(home, '.config', 'mirai'), join(work, 'claude-config')]) mkdirSync(d, { recursive: true, mode: 0o700 });
  writeFileSync(join(home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "MIRAI Probe"\nauthor_email = "probe@example.invalid"\n[usage]\nreserve = 25\n', { mode: 0o600 });
  writeFileSync(join(home, '.gitconfig'), '[user]\n\tname = MIRAI Probe\n\temail = probe@example.invalid\n');
  symlinkSync(claudeReal, join(bin, 'claude'));
  symlinkSync(process.execPath, join(bin, 'node'));
  const env = probeEnv({ work, real: process.env });
  process.env.TMPDIR = tmp;
  writeToken(env, token);
  token = null;

  // The source at the pinned tree (GitHub's main on 2026-12-17, or the same tree locally).
  const src = join(work, 'source.git');
  execFileSync('/usr/bin/git', ['clone', '--quiet', '--bare', '--no-local', source, src], { env: { PATH: '/usr/bin:/bin', HOME: REAL } });
  const has = (c) => spawnSync('/usr/bin/git', ['-C', src, 'cat-file', '-e', `${c}^{commit}`], { stdio: 'ignore' }).status === 0;
  const pin = has(PIN) ? PIN : has(LOCAL_PIN) ? LOCAL_PIN : null;
  if (!pin) throw new Error(`${source} has neither ${PIN} nor ${LOCAL_PIN}: git -C ${source} fetch origin, then run prep again`);
  if (execFileSync('/usr/bin/git', ['-C', src, 'rev-parse', `${pin}^{tree}`]).toString().trim() !== PIN_TREE) throw new Error(`${pin}'s tree isn't the pinned tree ${PIN_TREE}`);
  const gitEnv = { PATH: '/usr/bin:/bin', HOME: home, GIT_CONFIG_NOSYSTEM: '1' };
  execFileSync('/usr/bin/git', ['clone', '--quiet', '--no-local', '--no-checkout', src, root], { env: gitEnv });
  rmSync(src, { recursive: true, force: true });
  const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: gitEnv }).toString();
  git('checkout', '-q', '-B', INTEGRATION, pin);
  git('remote', 'set-url', 'origin', SAMPLE_HTTPS);

  const { init } = await import(`${WT}/src/install/init.js`);
  const { createKeyPair, createMachineKey, writePublicKeyFile } = await import(`${WT}/src/sign/keys.js`);
  const { editConfig, fitConventions } = await import('../rehearsal-r7/prep.mjs');
  rmSync(join(root, '.mirai', 'custom'), { recursive: true, force: true });
  rmSync(join(root, 'frontend', 'src', 'flaky-seed.test.ts'), { force: true });
  const cfg0 = join(root, '.mirai', 'config.toml');
  writeFileSync(cfg0, readFileSync(cfg0, 'utf8').replace(/^integration_branch = "main"$/m, `integration_branch = "${INTEGRATION}"`));
  init({ cwd: root, env, refresh: true });
  const key = createKeyPair(env);
  writePublicKeyFile(root, key.keyId, key.publicPem);
  const machine = createMachineKey(env);
  writePublicKeyFile(root, machine.keyId, machine.publicPem, { machine: true });
  const ctx = join(root, '.mirai', 'context');
  mkdirSync(ctx, { recursive: true });
  for (const f of ['business.md', 'journeys.md']) copyFileSync(join(WT, 'registry', 'examples', 'context', f), join(ctx, f));
  const { e2ePathsText } = await import(`${WT}/src/setup/e2e-paths.js`);
  const { parseToml } = await import(`${WT}/src/config/toml.js`);
  let cfg = readFileSync(cfg0, 'utf8');
  const checkNames = Object.keys(parseToml(Buffer.from(cfg)).checks ?? {});
  for (const f of CONVENTIONS) writeFileSync(join(ctx, f), fitConventions(readFileSync(join(WT, 'registry', 'examples', 'context', f), 'utf8'), checkNames));
  const w = e2ePathsText(cfg, parseToml(Buffer.from(cfg)));
  if (w.text) cfg = w.text;
  writeFileSync(cfg0, editConfig(cfg, { branch: INTEGRATION, branches: BRANCHES }));
  mkdirSync(join(root, 'docs', 'mirai', 'tickets'), { recursive: true });
  if (existsSync(join(root, 'docs', 'mirai', 'tickets', `${R1_KEY}.md`))) throw new Error(`${R1_KEY} exists in the sample app already: pick another key in config.mjs`);
  writeFileSync(join(root, 'docs', 'mirai', 'tickets', `${R1_KEY}.md`), R1_TICKET);
  git('add', '-A');
  const miraiSha = execFileSync('/usr/bin/git', ['-C', WT, 'rev-parse', 'HEAD']).toString().trim();
  git('commit', '-qm', `rehearsal prep (P01+P04 part 4): MIRAI at ${miraiSha.slice(0, 12)}, probe keys, context and conventions, branches mirai/…, ticket ${R1_KEY} written by hand`);
  writeFileSync(join(work, 'env.json'), JSON.stringify(env));
  writeFileSync(join(work, 'p04.json'), `${JSON.stringify({ kind: KIND, branch: INTEGRATION, pin, pin_tree: PIN_TREE, mirai: miraiSha, claude: claudeReal, made: new Date().toISOString(), published: null }, null, 2)}\n`);

  // `mirai init --refresh` in a pty (the hooks; the update record signed with the probe's key).
  const { term } = await import('./lib.mjs');
  const r = term(work, 'init-refresh', ['init', '--refresh'], [['--rule', 'type (\\S+) to confirm: ?$=>\\1']]);
  if (r.code !== 0) throw new Error(`mirai init --refresh (exit ${r.code}): ${r.text.slice(-800)}`);
  git('add', '-A');
  if (existsSync(join(root, '.mirai', 'records', '_mirai'))) git('restore', '--staged', '.mirai/records/_mirai');
  if (git('diff', '--cached', '--name-only').trim()) git('commit', '-qm', 'MIRAI refresh');
  if (existsSync(join(root, '.mirai', 'records', '_mirai'))) {
    git('add', '.mirai/records/_mirai');
    if (git('diff', '--cached', '--name-only').trim()) git('commit', '-qm', 'MIRAI refresh: the update record');
  }
  // R1's ticket: a stand-in Vera pass (rehearsal51n's way), so `mirai approve` can sign it.
  const { passVera } = await import(`${WT}/test/helpers/vera.js`);
  passVera({ root, env }, `docs/mirai/tickets/${R1_KEY}.md`);
  console.log(git('log', '--oneline', '-3').trim());
  console.log(`claude: ${claudeReal}`);
  console.log(work);
}
