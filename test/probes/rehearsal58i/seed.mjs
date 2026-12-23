// seed.mjs <work> | --dry-run [--keep]
//
// The copied Thudos-sized epic (docs.mjs: 19 tickets, BKT-60's graph) on the probe's integration
// branch, after prep (`prep.mjs`) and before publish. One commit: the pinned sample app's old
// docs/mirai removed (56d's seed: its old tickets would wait in the inbox), the epic's 29 documents
// and 19 tickets, the lone ticket SAMPLE-620, 14 accepted ADRs, 4 more conventions files, the root
// CONTRIBUTING.md and CONVENTIONS.md, and the project's route rule ([checks] route-freeze, the
// forced park and the supervised stop). Then, in the probe home only (never Jet's):
//   - its personal usage caps (config.mjs USAGE) and run.idle_hours / run.max_hours (the store's
//     config.user.toml);
//   - the stand-in host: <work>/bin/gh in front of the real gh (the forced unknown stop), recorded
//     as the store's host CLI;
//   - the stand-in green red-team result again (rehearsal56/green.mjs): the seed's [checks] line
//     moved the key prep's stand-in was written for. No red team runs.
// No launch, no token. The MySQL service the migration criteria need is in the sample app's compose
// already (mysql 8.4, `app` depends on it; the unit tests run on it); nothing is added there.
//
// --dry-run: the same seed in a scratch clone of the local sample app (~/Projects/mirai-sample-app at
// the pin, MIRAI from this checkout, a scratch HOME under the system temp folder; never a probe home):
// the documents lint (information only), the 19 tickets approved there with `mirai approve` in-process,
// `mirai run --plan SAMPLE-E60` (the order, the gates, the epic preflight's list: no launch), the
// route rule tried on a stand-in routes file, and qa-mysql-migrate added to a copy of the config: it
// parses, and the red team's testing key doesn't move (58i-16). The scratch folder is deleted at the
// end (--keep keeps it).
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { EPIC, FREEZE_CHECK, FREEZE_LINE, GH_REAL, IDLE_HOURS, INITIATIVE, KIND, LONE, QA_COMMAND, QA_LEVEL, SIZE, TICKETS, U58I_BRANCH, U58I_BRANCHES, UNKNOWN_TICKET, USAGE, WT } from './config.mjs';
import { seedFiles, shape } from './docs.mjs';

const REAL = process.env.HOME;
const LOCAL_SAMPLE = join(REAL, 'Projects', 'mirai-sample-app');

// The project config with the route rule under [checks] (pure; tested by the dry run).
export function withFreezeCheck(cfg) {
  if (cfg.includes(`${FREEZE_CHECK} = `)) return cfg;
  if (!/^\[checks\]$/m.test(cfg)) throw new Error('the config has no [checks] section');
  return cfg.replace(/^\[checks\]$/m, `[checks]\n${FREEZE_LINE}`);
}
// The config with Jet's QA command appended (pure): what the loop commits when the preflight asks.
export const withQaCommand = (cfg) => (cfg.includes(`name = "${QA_COMMAND}"`) ? cfg : `${cfg.replace(/\n*$/, '\n')}${QA_LEVEL}`);

export function applySeed(root, git) {
  if (existsSync(join(root, 'docs', 'mirai'))) git('rm', '-rq', 'docs/mirai');
  const files = seedFiles();
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  }
  const cfgPath = join(root, '.mirai', 'config.toml');
  writeFileSync(cfgPath, withFreezeCheck(readFileSync(cfgPath, 'utf8')));
  git('add', '-A');
  const s = shape(files);
  // --no-verify: the ADRs are written accepted (MIRAI's pre-commit lets only MIRAI write an ADR's
  // status), as 58h's seed. The pre-push (the secret scan) still runs at publish.
  git('commit', '-q', '--no-verify', '-m', `rehearsal prep (58i): a copied Thudos-sized epic, ${EPIC} (${s.documents} documents and ${s.tickets} tickets in docs/mirai/${INITIATIVE}, the lone ${LONE}, ${s.adrs} accepted ADRs, ${s.conventions_added} more conventions files; synthetic content), the route rule [checks] ${FREEZE_CHECK}; the old MIRAI documents removed`);
  return git('log', '--oneline', '-1').trim();
}

// The stand-in host (config.mjs UNKNOWN_TICKET): a shell script in front of the real gh.
export function ghStandIn(work) {
  return `#!/bin/sh
# MIRAI 58i rehearsal: the stand-in host in front of the real gh (test/probes/rehearsal58i/config.mjs).
# The first read of ${UNKNOWN_TICKET}'s branch tip gets a page that isn't JSON, once; every other
# call goes to the real gh untouched.
STATE='${join(work, 'inject')}'
if [ "$1" = "api" ] && [ ! -e "$STATE/unknown.done" ]; then
  for a in "$@"; do
    case "$a" in
      *git/ref/heads/*${UNKNOWN_TICKET}*)
        mkdir -p "$STATE"
        date -u +%Y-%m-%dT%H:%M:%SZ > "$STATE/unknown.done"
        printf '<html><head><title>502 Bad Gateway</title></head><body>502 Bad Gateway</body></html>\\n'
        exit 0;;
    esac
  done
fi
exec '${GH_REAL}' "$@"
`;
}

// The probe's personal usage caps, replacing prep's [usage] reserve = 25 (pure).
export function withUsage(text, usage = USAGE) {
  const body = `[usage]\nreserve = ${usage.reserve}\nnight_max = ${usage.night_max}\nweek_max = ${usage.week_max}\n`;
  return /^\[usage\]\n(?:[a-z_]+ = .*\n)*/m.test(text) ? text.replace(/^\[usage\]\n(?:[a-z_]+ = .*\n)*/m, body) : `${text.replace(/\n*$/, '\n')}${body}`;
}

async function homeSettings(work, env, root) {
  const cfg = join(env.HOME, '.config', 'mirai', 'config.toml');
  writeFileSync(cfg, withUsage(readFileSync(cfg, 'utf8')), { mode: 0o600 });
  const { openStore } = await import(`${WT}/src/store/home.js`);
  const store = openStore({ cwd: root, env });
  writeFileSync(join(store.dir, 'config.user.toml'), `schema_version = 1\n\n[run]\nidle_hours = ${IDLE_HOURS}\nmax_hours = 24\n`, { mode: 0o600 });
  const gh = join(work, 'bin', 'gh');
  rmSync(gh, { force: true });
  writeFileSync(gh, ghStandIn(work), { mode: 0o755 });
  chmodSync(gh, 0o755);
  const { recordCli } = await import(`${WT}/src/ship/host.js`);
  const tools = recordCli(store, env, root);
  if (tools.github !== realpathSync(gh)) throw new Error(`the store recorded ${tools.github ?? 'no gh'}, not the stand-in ${gh}`);
  return { usage: cfg, user: join(store.dir, 'config.user.toml'), gh: tools.github };
}

// `mirai …` in-process with a tty stand-in (as 58h's seed): the dry run's approvals and plan.
async function tty(argv, io, answers) {
  const { main } = await import(`${WT}/src/cli/main.js`);
  let out = '';
  let err = '';
  const stdin = Readable.from([`${answers.join('\n')}\n`]);
  stdin.isTTY = true;
  const code = await main(argv, { stdin, stdout: { isTTY: true, write: (s) => (out += s) }, stderr: { write: (s) => (err += s) }, env: io.env, cwd: io.cwd });
  return { code, text: `${out}${err}` };
}

async function scratchRepo() {
  const { LOCAL_PIN, CONVENTIONS } = await import('../rehearsal-r7/config.mjs');
  const { editConfig, fitConventions } = await import('../rehearsal-r7/prep.mjs');
  const { parseToml } = await import(`${WT}/src/config/toml.js`);
  const { init } = await import(`${WT}/src/install/init.js`);
  const { createKeyPair, writePublicKeyFile } = await import(`${WT}/src/sign/keys.js`);
  if (!existsSync(join(LOCAL_SAMPLE, '.git'))) throw new Error(`the dry run clones the local sample app: ${LOCAL_SAMPLE} isn't there`);
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'mirai-58i-dry-')));
  const home = join(top, 'home');
  const root = join(top, 'repo');
  for (const d of [home, join(home, '.config', 'mirai'), join(top, 'tmp')]) mkdirSync(d, { recursive: true, mode: 0o700 });
  writeFileSync(join(home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "MIRAI Dry Run"\nauthor_email = "dry@example.invalid"\n', { mode: 0o600 });
  writeFileSync(join(home, '.gitconfig'), '[user]\n\tname = MIRAI Dry Run\n\temail = dry@example.invalid\n');
  const env = { PATH: '/usr/bin:/bin', HOME: home, TMPDIR: join(top, 'tmp') };
  const genv = { PATH: '/usr/bin:/bin', HOME: home, GIT_CONFIG_NOSYSTEM: '1' };
  execFileSync('/usr/bin/git', ['clone', '--quiet', '--no-local', '--no-checkout', LOCAL_SAMPLE, root], { env: genv });
  const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: genv }).toString();
  git('checkout', '-q', '-B', U58I_BRANCH, LOCAL_PIN);
  git('remote', 'set-url', 'origin', 'https://github.com/acme/app.git');
  rmSync(join(root, '.mirai', 'custom'), { recursive: true, force: true });
  const cfgPath = join(root, '.mirai', 'config.toml');
  writeFileSync(cfgPath, readFileSync(cfgPath, 'utf8').replace(/^integration_branch = "main"$/m, `integration_branch = "${U58I_BRANCH}"`));
  init({ cwd: root, env, refresh: true });
  const key = createKeyPair(env);
  writePublicKeyFile(root, key.keyId, key.publicPem);
  const ctx = join(root, '.mirai', 'context');
  mkdirSync(ctx, { recursive: true });
  for (const f of ['business.md', 'journeys.md']) copyFileSync(join(WT, 'registry', 'examples', 'context', f), join(ctx, f));
  chmodSync(cfgPath, 0o644);
  const cfg = readFileSync(cfgPath, 'utf8');
  const checkNames = Object.keys(parseToml(Buffer.from(cfg)).checks ?? {});
  for (const f of CONVENTIONS) writeFileSync(join(ctx, f), fitConventions(readFileSync(join(WT, 'registry', 'examples', 'context', f), 'utf8'), checkNames));
  writeFileSync(cfgPath, editConfig(cfg, { branch: U58I_BRANCH, branches: U58I_BRANCHES }));
  git('add', '-A');
  git('commit', '-qm', 'dry run: prep (58i)');
  return { top, root, env, git };
}

// The route rule, tried with sh on stand-in routes files: the pinned api.php passes; 606's and 620's
// routes are refused (pure but for sh and a temp folder).
function tryFreeze(root, top) {
  const cmd = /command = \["sh", "-c", "(.*)"\], service/.exec(FREEZE_LINE)[1].replace(/\\"/g, '"');
  const dir = join(top, 'freeze');
  mkdirSync(join(dir, 'routes'), { recursive: true });
  const base = readFileSync(join(root, 'backend', 'routes', 'api.php'), 'utf8');
  const run = (extra) => {
    writeFileSync(join(dir, 'routes', 'api.php'), `${base}${extra}`);
    return spawnSync('/bin/sh', ['-c', cmd], { cwd: dir, encoding: 'utf8' }).status;
  };
  return {
    pinned: run(''),
    sample606: run("\nRoute::post('/teams/{team}/members/{user}/role', [MemberRoleController::class, 'update']);\n"),
    sample620: run("\nRoute::get('/tasks/export', [TaskController::class, 'export']);\n"),
    sample604: run("\nRoute::get('/teams/{team}/roles', [RoleController::class, 'index']);\n"),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  if (args.includes('--dry-run')) {
    const s = await scratchRepo();
    process.env.TMPDIR = s.env.TMPDIR;
    let ok = true;
    const bad = (why) => {
      ok = false;
      console.log(`NOT OK: ${why}`);
    };
    try {
      console.log(`dry run: a scratch clone of ${LOCAL_SAMPLE} at ${s.root} (no probe home, no token, no launch)`);
      console.log(`seed: ${applySeed(s.root, s.git)}`);
      const sh = shape(seedFiles());
      console.log(`shape: ${JSON.stringify(sh)} (the spec: ${SIZE.documents} documents, 7+ ADRs, ${SIZE.context} context files with prep's 5 and setup's feature map)`);
      if (sh.documents !== SIZE.documents || sh.tickets !== TICKETS.length) bad('the shape');
      const io = { cwd: s.root, env: s.env };
      const lint = await tty(['lint', `docs/mirai/${INITIATIVE}`, 'docs/mirai/tickets', 'docs/decisions', '.mirai/context'], io, []);
      const errors = lint.text.split('\n').filter((l) => /^\S+:\d+:\d+: /.test(l) && !/^\S+:\d+:\d+: warning:/.test(l));
      const files = [...new Set(errors.map((l) => /^(\S+?):\d+/.exec(l)?.[1]).filter(Boolean))];
      const ticketErrors = errors.filter((l) => /\/tickets\//.test(l));
      console.log(`mirai lint (information only for the prose): ${errors.length} error line(s) in ${files.length} file(s); in tickets: ${ticketErrors.length}${ticketErrors.length ? `\n  ${ticketErrors.slice(0, 12).join('\n  ')}` : ''}`);
      let approved = 0;
      for (const [id] of TICKETS) {
        const file = `docs/mirai/${INITIATIVE}/tickets/${id}.md`;
        const r = await tty(['approve', id, '--file', file], io, ['a', id]);
        if (r.code === 0) approved += 1;
        else bad(`mirai approve ${id} --file ${file}: exit ${r.code}\n${r.text.slice(-1500)}`);
      }
      console.log(`mirai approve <ticket> --file …: ${approved} of ${TICKETS.length} approved`);
      const plan = await tty(['run', '--plan', EPIC], io, []);
      console.log(`mirai run --plan ${EPIC}: exit ${plan.code}\n${plan.text.split('\n').map((l) => `  | ${l}`).join('\n')}`);
      const lone = await tty(['run', '--plan', LONE], io, []);
      console.log(`mirai run --plan ${LONE}: exit ${lone.code}\n${lone.text.split('\n').slice(0, 20).map((l) => `  | ${l}`).join('\n')}`);
      const f = tryFreeze(s.root, s.top);
      console.log(`route rule (${FREEZE_CHECK}) on stand-in routes: pinned exit ${f.pinned}, 606's route exit ${f.sample606}, 620's route exit ${f.sample620}, 604's route exit ${f.sample604}`);
      if (f.pinned !== 0 || f.sample606 === 0 || f.sample620 === 0 || f.sample604 !== 0) bad('the route rule');
      const { parseToml } = await import(`${WT}/src/config/toml.js`);
      const { testingKey } = await import(`${WT}/src/redteam/key.js`);
      const cfg = readFileSync(join(s.root, '.mirai', 'config.toml'), 'utf8');
      const before = parseToml(Buffer.from(cfg));
      const after = parseToml(Buffer.from(withQaCommand(cfg)));
      const same = JSON.stringify(testingKey(before.testing)) === JSON.stringify(testingKey(after.testing)) && JSON.stringify(before.checks) === JSON.stringify(after.checks) && JSON.stringify(before.compose) === JSON.stringify(after.compose);
      console.log(`${QA_COMMAND} added to a copy of the config: ${after.testing.levels.length} levels (was ${before.testing.levels.length}); the red team's testing key ${same ? 'unchanged' : 'MOVED'}`);
      if (!same) bad('the testing key moved');
      writeFileSync(join(s.root, '.mirai', 'config.toml'), withQaCommand(cfg));
      const doc = await tty(['lint', '.mirai/config.toml'], io, []);
      console.log(`mirai lint .mirai/config.toml with ${QA_COMMAND}: exit ${doc.code}${doc.code === 0 ? '' : `\n${doc.text.slice(-800)}`}`);
      s.git('checkout', '-q', '--', '.mirai/config.toml');
      console.log(`the stand-in host script (written at seed time into <work>/bin/gh):\n${ghStandIn('<work>').split('\n').map((l) => `  | ${l}`).join('\n')}`);
    } finally {
      if (args.includes('--keep')) console.log(`kept: ${s.top}`);
      else {
        execFileSync('/bin/chmod', ['-R', 'u+rwX', s.top]);
        rmSync(s.top, { recursive: true, force: true });
      }
    }
    console.log(ok ? 'seed dry run: ok' : 'seed dry run: NOT OK');
    process.exitCode = ok ? 0 : 1;
  } else {
    const { probeHomes } = await import('../rehearsal-r7/token.mjs');
    const [work] = probeHomes(args.slice(0, 1));
    const meta = JSON.parse(readFileSync(join(work, 'r7.json'), 'utf8'));
    if (meta.kind !== KIND) throw new Error(`${work} isn't a 58i home (kind ${meta.kind})`);
    if (meta.published) throw new Error(`${work} is published already: seed before publish`);
    const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
    process.env.TMPDIR = env.TMPDIR;
    const root = join(work, 'repo');
    const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: { PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' } }).toString();
    if (git('rev-parse', '--abbrev-ref', 'HEAD').trim() !== meta.branch) throw new Error(`the probe repo isn't on ${meta.branch}`);
    if (existsSync(join(root, 'docs', 'mirai', INITIATIVE))) throw new Error(`${work} is seeded already`);
    console.log(`seed: ${applySeed(root, git)}`);
    const h = await homeSettings(work, env, root);
    console.log(`probe settings: usage caps ${JSON.stringify(USAGE)} (${h.usage}); run.idle_hours ${IDLE_HOURS}, run.max_hours 24 (${h.user}); host CLI ${h.gh} (the stand-in host)`);
    // The stand-in green again, for the seeded key (from your shell: your installed Claude Code copy).
    const g = spawnSync(process.execPath, [join(WT, 'test', 'probes', 'rehearsal56', 'green.mjs'), work, meta.claude], { stdio: 'inherit' });
    if (g.status !== 0) throw new Error('green.mjs failed');
    mkdirSync(join(work, 'results'), { recursive: true });
    writeFileSync(join(work, 'results', 'seed.json'), `${JSON.stringify({ at: new Date().toISOString(), commit: git('rev-parse', 'HEAD').trim(), shape: shape(seedFiles()), usage: USAGE, idle_hours: IDLE_HOURS, gh: h.gh }, null, 2)}\n`);
    console.log(`seeded: ${work}`);
  }
}
