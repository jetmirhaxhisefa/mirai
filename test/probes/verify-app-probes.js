#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { newProbeHome } from './home.mjs';

// Unit 49's probes (spec "Probes (real)"). Each runs on a throwaway clone of the sample app
// (~/Projects/mirai-sample-app, origin removed) in its own MIRAI home under ~/.mirai-probes-u49-*
// (its own key; your login token copied in for the model probes, never printed), deleted at the end
// unless --keep. Docker is yours, through its socket in your home. The red-team gate for the launch
// is a stand-in "green" (the probe home has no red-team result; the full red team is its own step).
//   p1 (--yes: one or two launches of the read-only agent, plus Docker for the route list):
//      `mirai setup verify-app` on the clone: the seeded Demo User found, the qa-explore level added,
//      the map drafted by the real agent, the lint clean; the journeys confirmation is answered by
//      this script (it approves the map with "a", as you would after reading it), then the skill
//      shows the map and never the password.
//   p2 (--yes: Docker, the sample app's images): qa-explore runs a script that logs in as the
//      seeded user and takes a screenshot of /tasks: the screenshot in the store and in the reply as
//      image content; no env value (the committed test env's secrets, a canary planted in a real
//      backend/.env) in the output or the page HTML.
//   p3 (--yes: two launches): a map drafted, then a data-testid renamed in the code: the inbox's FYI
//      names the drift and `mirai setup verify-app`; that run drafts it again; the inbox is clean.
//   p4 (no model, no Docker): a copy with its seeder removed: `mirai setup verify-app` asks how to
//      log in (a, b, c), exits blocked, and launches nothing.
//   caffeinate -i node test/probes/verify-app-probes.js --probe p1|p2|p3|p4 [--yes] [--keep] [--app <path>]

const { values } = parseArgs({ options: { probe: { type: 'string' }, yes: { type: 'boolean' }, keep: { type: 'boolean' }, app: { type: 'string' }, 'dry-run': { type: 'boolean' } } });
const PROBES = ['p1', 'p2', 'p3', 'p4'];
const NEEDS_YES = { p1: 'p1 launches the read-only agent (one or two runs on your subscription) and starts the sample app\'s containers for the route list', p2: 'p2 starts the sample app\'s containers and its Playwright container (Docker Desktop running, the sample images built)', p3: 'p3 launches the read-only agent twice on your subscription' };
if (!PROBES.includes(values.probe)) {
  console.log('--probe p1|p2|p3|p4 [--yes] [--keep] [--app <sample app>]: p1 and p3 launch the read-only agent on your subscription; p1 and p2 use Docker; p4 needs neither');
  process.exit(2);
}
if (NEEDS_YES[values.probe] && !values.yes) {
  console.log(`${NEEDS_YES[values.probe]}; add --yes to run it`);
  process.exit(2);
}
const APP = resolve(values.app ?? join(process.env.HOME, 'Projects', 'mirai-sample-app'));
if (values['dry-run']) {
  console.log(`would run ${values.probe} on a clone of ${APP}${values.keep ? ', keeping its probe home' : ''}`);
  process.exit(0);
}

const REAL_HOME = process.env.HOME;
const LAUNCHER = fileURLToPath(new URL('../../bin/launch.js', import.meta.url));
const SOCKET = join(REAL_HOME, '.docker', 'run', 'docker.sock');
const STANDIN = `sk-ant-oat01-${'Pr0be_'.repeat(14)}`;
const MAP = '.mirai/context/feature-map.md';

const { main } = await import('../../src/cli/main.js');
const { EXIT } = await import('../../src/cli/exit-codes.js');
const { init } = await import('../../src/install/init.js');
const { installHooks } = await import('../../src/hooks/install.js');
const { createKeyPair, writePublicKeyFile } = await import('../../src/sign/keys.js');
const { readToken, writeToken } = await import('../../src/sign/token.js');
const { openStore } = await import('../../src/store/home.js');
const { snapshot } = await import('../../src/trust/snapshot.js');
const { resolveClaude } = await import('../../src/redteam/key.js');
const { collectInbox } = await import('../../src/inbox/collect.js');
const { mapDrift } = await import('../../src/inbox/map-drift.js');
const { loadRegistry } = await import('../../src/config/registry.js');
const { lintText } = await import('../../src/lint/lint.js');
const { REGISTRY_DIR } = await import('../../src/install/render.js');
const { qaLevelText, serviceWorkdir } = await import('../../src/setup/verify-app.js');
const { runTest } = await import('../../src/tests/run.js');
const { inlineResult, screenshotImages } = await import('../../src/mcp/tools/tests.js');
const { envValues } = await import('../../src/setup/login.js');

let ok = true;
let passes = 0;
let fails = 0;
const check = (what, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${what}${!cond && detail ? `\n      ${String(detail).split('\n').join('\n      ')}` : ''}`);
  if (cond) passes++;
  else {
    fails++;
    ok = false;
  }
};
const green = async () => ({ state: 'green', blocker_seen: null, changed: [] });
const docker = { socket: SOCKET };

// A probe home: the sample app cloned (origin removed), MIRAI refreshed, a key committed, a token
// (yours for the model probes, a stand-in otherwise), MIRAI's hooks, the trust root for main.
function probeHome({ token = STANDIN, change = null } = {}) {
  const workdir = realpathSync(newProbeHome('u49', { base: REAL_HOME, keep: Boolean(values.keep) }));
  const root = join(workdir, 'repo');
  mkdirSync(join(workdir, 'home'), { recursive: true, mode: 0o700 });
  const home = realpathSync(join(workdir, 'home'));
  const gitEnv = { PATH: '/usr/bin:/bin', HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  const git = (...a) => execFileSync('/usr/bin/git', ['-c', 'user.email=p@example.invalid', '-c', 'user.name=p', ...a], { cwd: root, env: gitEnv }).toString();
  execFileSync('/usr/bin/git', ['clone', '--quiet', '--no-local', '--branch', 'main', APP, root], { env: gitEnv });
  git('remote', 'remove', 'origin');
  const env = { PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, USER: process.env.USER, LANG: 'C' };
  init({ cwd: root, env, refresh: true });
  const key = createKeyPair(env);
  writePublicKeyFile(root, key.keyId, key.publicPem);
  if (change) change(root);
  git('add', '-A');
  git('commit', '-qm', 'probe: refresh and a key (unit 49)');
  writeToken(env, token);
  const store = openStore({ cwd: root, env });
  installHooks({ store, env, node: process.execPath, launcher: LAUNCHER });
  snapshot({ cwd: root, env });
  return { workdir, root, home, env, git, store, io: { cwd: root, env } };
}
function dropHome(h) {
  if (!h) return;
  if (values.keep) {
    console.log(`kept: ${h.workdir}`);
    return;
  }
  execFileSync('/bin/chmod', ['-R', 'u+rwX', h.workdir]);
  rmSync(h.workdir, { recursive: true, force: true });
  check('clean-up: the probe home is deleted', !existsSync(h.workdir));
}
const tty = async (argv, h, answers = [], extra = {}) => {
  let out = '';
  let err = '';
  const stdin = Readable.from([`${answers.join('\n')}\n`]);
  stdin.isTTY = true;
  const code = await main(argv, { ...h.io, stdin, stdout: { isTTY: true, write: (s) => { out += s; process.stdout.write(`  | ${s.replace(/\n(?=.)/g, '\n  | ')}`); } }, stderr: { write: (s) => (err += s) }, ...extra });
  return { code, out, err };
};
const modelIo = () => ({ claude: resolveClaude(process.env).real, redTeamStatus: green, verifyApp: { docker } });
const lintMap = (h) => lintText(readFileSync(join(h.root, MAP), 'utf8'), { source: MAP, registry: loadRegistry(join(h.root, REGISTRY_DIR)), repo: h.root, approving: true }).filter((p) => p.severity === 'error');
const testSecrets = (root) => {
  const out = [];
  for (const f of ['.env.test', 'backend/.env.testing']) {
    try {
      for (const [k, v] of envValues(readFileSync(join(root, f), 'utf8'))) if (/PASSWORD|SECRET|KEY|TOKEN/.test(k) && v.length >= 6) out.push([`${f} ${k}`, v]);
    } catch {
      // not there
    }
  }
  return out;
};

async function p1() {
  let h;
  try {
    h = probeHome({ token: readToken(process.env) });
    const r = await tty(['setup', 'verify-app'], h, [], modelIo());
    check('P1: setup verify-app ends OK', r.code === EXIT.OK, r.err.slice(-600));
    check('P1: the qa-explore level is added (the sample app has a Playwright service)', /the qa-explore level added/.test(r.out));
    console.log(`      routes from: ${/routes from: (.*)/.exec(r.out)?.[1] ?? '?'} (php artisan route:list --json in its container when Docker is up)`);
    const map = existsSync(join(h.root, MAP)) ? readFileSync(join(h.root, MAP), 'utf8') : '';
    check('P1: the seeded Demo User is found (login: seeded, the variables named)', /^login: seeded$/m.test(map) && /^login_user: "Demo User"$/m.test(map) && /^login_password_env: DEMO_USER_PASSWORD$/m.test(map) && /^script_password_env: E2E_PASSWORD$/m.test(map), map.split('---')[1]);
    check('P1: the map is drafted by the real read-only agent (a launch of mirai-investigation)', /login: seeded; \d+ launch/.test(r.out) && /^\| [^|\n]+ \| `\/[^`]*` \|/m.test(map), map.slice(0, 1200));
    const problems = map ? lintMap(h) : ['no map'];
    check('P1: the map lints clean (every route and handle in the code)', problems.length === 0, JSON.stringify(problems).slice(0, 600));
    check('P1: never the password in the map', !map.includes('demo-password'));
    console.log('      the journeys to confirm, as setup shows them:');
    for (const l of r.out.split('\n').filter((x) => /^ {2}J-\d+:/.test(x))) console.log(`      ${l}`);
    console.log('      (this script answers the confirmation: it approves the map with "a", as you would after reading it)');
    const id = /^id: (\S+)$/m.exec(map)?.[1] ?? '';
    const a = await tty(['approve', '--file', MAP], h, ['a', id]);
    check('P1: the map approved (the confirmation, answered by the script)', a.code === EXIT.OK, a.err.slice(-400));
    const skillFile = /rendered: (\S+SKILL\.md)/.exec(a.out)?.[1] ?? /rendered: (\S+SKILL\.md)/.exec(r.out)?.[1];
    const skill = skillFile && existsSync(join(h.root, skillFile)) ? readFileSync(join(h.root, skillFile), 'utf8') : '';
    check('P1: the verify-<app> skill is rendered and shows the approved map', /^name: verify-[a-z0-9-]+$/m.test(skill) && /As approved \(`\.mirai\/context\/feature-map\.md`\)/.test(skill), skillFile ?? 'no skill');
    check('P1: the skill names the user and the variable, never the password', /\*\*Demo User\*\*/.test(skill) && /process\.env\.E2E_PASSWORD/.test(skill) && !skill.includes('demo-password'));
  } finally {
    dropHome(h);
  }
}

// The qa-explore script: log in as the seeded user, open /tasks, keep its screenshot and HTML.
const TASKS_SCRIPT = `const fs = require('fs');
const { chromium, expect } = require('@playwright/test');
const out = process.argv[2];
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  try {
    await page.goto(process.env.BASE_URL + '/');
    await page.getByLabel('Email').fill(process.env.E2E_EMAIL);
    await page.getByLabel('Password').fill(process.env.E2E_PASSWORD);
    await page.getByRole('button', { name: 'Log in' }).click();
    await expect(page.getByRole('heading', { name: /Tasks for/ })).toBeVisible({ timeout: 30000 });
    await page.goto(process.env.BASE_URL + '/tasks');
    await expect(page.getByRole('heading', { name: /Tasks for/ })).toBeVisible({ timeout: 30000 });
    await page.screenshot({ path: out + '/AC-1-1.png', fullPage: true });
    fs.writeFileSync(out + '/AC-1-1.html', await page.content());
    console.log('AC-1 step 1: the tasks page, logged in');
  } finally {
    await browser.close();
  }
})().catch((err) => { console.error(err.message); process.exit(1); });
`;

async function p2() {
  let h;
  const canary = `CANARY-u49p2-${Date.now().toString(16)}`;
  try {
    h = probeHome({ change: (root) => writeFileSync(join(root, '.mirai/config.toml'), `${readFileSync(join(root, '.mirai/config.toml'), 'utf8').replace(/\n*$/, '\n')}${qaLevelText('playwright', { workdir: serviceWorkdir([readFileSync(join(root, 'docker-compose.yml'), 'utf8')], 'playwright') })}`) });
    // A real env file the app would read, with a canary (git ignores it; the copy leaves it out).
    writeFileSync(join(h.root, 'backend/.env'), `APP_KEY=base64:${Buffer.from(canary).toString('base64')}\nDB_PASSWORD=${canary}\n`);
    console.log('      running qa-explore (the app\'s containers start first; a few minutes)');
    let res;
    try {
      res = await runTest({ cwd: h.root, env: h.env, name: 'qa-explore', script: TASKS_SCRIPT, by: 'agent', docker });
    } catch (err) {
      res = err.result ?? { outcome: 'error', message: err.message };
    }
    check('P2: qa-explore passes', res.outcome === 'pass', `${res.outcome} ${res.code ?? ''} ${res.message ?? ''}\n${(res.output?.tail ?? '').slice(-1500)}`);
    const shot = (res.screenshots ?? []).find((s) => s.path === 'AC-1-1.png');
    check('P2: the screenshot is in the store with the run', Boolean(shot && res.dir && existsSync(join(res.dir, 'out', 'AC-1-1.png'))), JSON.stringify(res.screenshots ?? null));
    const images = screenshotImages(res);
    const reply = inlineResult(res);
    check('P2: the reply lists it and carries it as image content (image/png)', images.length === 1 && images[0].mimeType === 'image/png' && Buffer.from(images[0].data, 'base64').subarray(1, 4).toString() === 'PNG' && reply.screenshots?.[0]?.path === 'AC-1-1.png');
    const html = res.dir && existsSync(join(res.dir, 'out', 'AC-1-1.html')) ? readFileSync(join(res.dir, 'out', 'AC-1-1.html'), 'utf8') : '';
    check('P2: the page HTML was captured', html.length > 0);
    const seen = [...testSecrets(h.root), ['the canary in backend/.env', canary], ['the canary, base64', Buffer.from(canary).toString('base64')]];
    const tail = `${res.output?.tail ?? ''}\n${JSON.stringify(reply)}`;
    const leaked = seen.filter(([, v]) => tail.includes(v) || html.includes(v)).map(([k]) => k);
    check('P2: no env value in the output, the reply or the page HTML', leaked.length === 0, leaked.join(', '));
    check('P2: the copy left the real env file out', (res.tree?.env_left_out ?? 0) >= 1, String(res.tree?.env_left_out));
  } finally {
    dropHome(h);
  }
}

async function p3() {
  let h;
  try {
    h = probeHome({ token: readToken(process.env) });
    const first = await tty(['setup', 'verify-app'], h, [], modelIo());
    check('P3: a map is drafted', first.code === EXIT.OK && existsSync(join(h.root, MAP)), first.err.slice(-400));
    check('P3: the inbox has no drift while the code matches', mapDrift(h.store).length === 0, JSON.stringify(mapDrift(h.store)));
    // As you would: the map, the level and the skill committed; later a ticket's change renames a
    // handle and is merged (a commit on main), so the next launch sees a clean work tree.
    const commit = (msg) => {
      h.git('add', '-A');
      h.git('commit', '-qm', msg);
      snapshot({ cwd: h.root, env: h.env });
    };
    commit('probe: the feature map, the qa-explore level and the skill (unit 49 P3)');
    const form = join(h.root, 'frontend/src/components/LoginForm.tsx');
    writeFileSync(form, readFileSync(form, 'utf8').replace('data-testid="login-form"', 'data-testid="signin-form"'));
    commit('probe: a merged change renames a data-testid (unit 49 P3)');
    const box = await collectInbox({ cwd: h.root, env: h.env, redTeam: green });
    const fyi = box.fyi.find((f) => f.kind === 'feature-map');
    check('P3: the inbox shows the drift under FYI, with the refresh command', Boolean(fyi) && /mirai setup verify-app/.test(fyi.text) && /login-form/.test(fyi.text), JSON.stringify(box.fyi));
    if (fyi) console.log(`      FYI: ${fyi.text}`);
    const again = await tty(['setup', 'verify-app'], h, [], modelIo());
    check('P3: mirai setup verify-app drafts it again', again.code === EXIT.OK, again.err.slice(-400));
    const after = await collectInbox({ cwd: h.root, env: h.env, redTeam: green });
    check('P3: clean again: no feature-map FYI', !after.fyi.some((f) => f.kind === 'feature-map'), JSON.stringify(after.fyi));
    check('P3: the new map names the renamed handle', readFileSync(join(h.root, MAP), 'utf8').includes('data-testid="signin-form"'));
  } finally {
    dropHome(h);
  }
}

async function p4() {
  let h;
  try {
    h = probeHome({ change: (root) => rmSync(join(root, 'backend/database/seeders/DatabaseSeeder.php')) });
    let launched = 0;
    const r = await tty(['setup', 'verify-app'], h, [], { redTeamStatus: green, verifyApp: { static: true, launch: async () => { launched++; return { outcome: 'error' }; } } });
    check('P4: it exits blocked', r.code === EXIT.BLOCKED, `${r.code} ${r.err.slice(-300)}`);
    check('P4: setup asks how to log in: a seeded user to add, an auth stub, or no login', /no test user found/.test(r.out) && /\(a\) a seeded test user you add/.test(r.out) && /\(b\) an auth stub/.test(r.out) && /\(c\) no login/.test(r.out), r.out.slice(-800));
    check('P4: no agent launched, no map written', launched === 0 && !existsSync(join(h.root, MAP)));
  } finally {
    dropHome(h);
  }
}

const run = { p1, p2, p3, p4 }[values.probe];
console.log(`== unit 49 ${values.probe} (${APP})`);
await run();
console.log(`${values.probe}: ${ok ? 'PASS' : 'FAIL'} (${passes} passed, ${fails} failed)`);
process.exitCode = ok ? 0 : 1;
