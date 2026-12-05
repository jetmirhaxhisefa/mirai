import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { readFrontmatter } from '../lint/frontmatter.js';
import { repoReader } from '../lint/repo.js';
import { runTest } from '../tests/run.js';
import { composeEnvironment, findTestUser, referencingVar } from './login.js';
import { MAP_FILE, scriptLevel } from './verify-skill.js';

// Unit 51f (pilot findings F65, F68, F69): QA logs in as the seeded test user, so setup checks that
// it can, instead of that a seeder exists:
// 1. the qa-explore service has a variable with the test password (checked in the compose files,
//    for setup and doctor: no Docker);
// 2. a real login works in a fresh test copy (the containers started the way QA's are), driven by
//    a browser script MIRAI writes, with no model. `mirai setup done verify-app` runs it and the
//    stage doesn't finish until it passes.
// MIRAI changes no project file for it: it says what to add.

// { needed: false, why } or { needed: true, service, passwordVar, loginVar, login, passwordEnv, setIn,
// routes, level }. Read from the work tree's approved-to-be map and compose files.
export function loginSetup({ root, config }) {
  const level = scriptLevel(config);
  let fm = null;
  let text = '';
  try {
    text = readFileSync(join(root, MAP_FILE), 'utf8');
    fm = readFrontmatter(Buffer.from(text))?.value ?? null;
  } catch {
    fm = null;
  }
  if (config?.qa?.app === false) return { needed: false, why: 'the project has no app' };
  if (!fm) return { needed: false, why: 'there is no feature map' };
  if (fm.login !== 'seeded') return { needed: false, why: `the feature map says login: ${fm.login}` };
  const reader = repoReader(root);
  const found = findTestUser({ reader, config, scriptService: level?.service ?? null });
  const env = new Map();
  if (level) for (const f of config.compose?.files ?? []) for (const [k, v] of composeEnvironment(reader.text(f), level.service)) env.set(k, v);
  const passwordEnv = fm.login_password_env ?? found.password_env ?? null;
  const has = (k) => (typeof k === 'string' && env.has(k) ? k : null);
  const passwordVar = has(fm.script_password_env) ?? found.script_env?.password ?? referencingVar(env, passwordEnv);
  const loginVar = has(fm.script_login_env) ?? found.script_env?.login ?? referencingVar(env, found.login_env ?? null);
  const routes = [...text.matchAll(/^\|\s*(?:log ?in|sign ?in|login)\b[^|]*\|\s*`([^`<]+)`/gim)].map((m) => m[1]);
  return {
    needed: true, level, service: level?.service ?? null, passwordVar, loginVar, passwordEnv,
    login: typeof fm.login_name === 'string' ? fm.login_name : found.login ?? null,
    setIn: fm.login_env_file ?? found.set_in ?? null,
    composeFile: config.compose?.files?.[0] ?? 'the compose file', envFile: config.compose?.env_file ?? null,
    routes: [...new Set([...routes, '/', '/login'])],
  };
}

// What to add when the script's service has no password variable; null when it has one.
export function missingVariable(s) {
  if (!s.needed) return null;
  if (!s.service) return 'QA logs in with a browser, and the config has no qa-explore level: add a Playwright service to the compose file, then run mirai setup verify-app again';
  if (s.passwordVar) return null;
  const name = s.passwordEnv ?? 'TEST_USER_PASSWORD';
  const value = s.setIn && s.setIn === s.envFile ? `\${${name}}` : `<the dummy value of ${name}${s.setIn ? ` in ${s.setIn}` : ''}>`;
  return `QA can't log in: the ${s.service} service has no variable with the test user's password. Add to ${s.composeFile}, under services.${s.service}.environment:  ${name}: ${value}  (commit it, then run the red team again: mirai redteam run --kept)`;
}

// The browser library is the container's own, never MIRAI's: the script is content, not an import
// of MIRAI's (which has no dependencies).
const IN_CONTAINER = 'require';

// The browser script. Names only in it: the values are read in the container. It prints one line,
// `MIRAI login: <result> [detail]`.
export function loginScript({ passwordVar, loginVar, login, routes }) {
  return `'use strict';
// MIRAI (unit 51f): can the seeded test user log in? Fills the app's own login form.
const { chromium } = ${IN_CONTAINER}('@playwright/test');
const base = (process.env.BASE_URL || process.env.APP_URL || process.env.PLAYWRIGHT_BASE_URL || '').replace(/\\/+$/, '');
const password = process.env[${JSON.stringify(passwordVar)}] || '';
const name = ${loginVar ? `process.env[${JSON.stringify(loginVar)}] || ` : ''}${JSON.stringify(login ?? '')};
const routes = ${JSON.stringify(routes)};
const end = (line, code) => { console.log('MIRAI login: ' + line); process.exit(code); };
const NAME_FIELDS = ['input[type="email"]', 'input[autocomplete="username"]', 'input[name*="email" i]', 'input[name*="user" i]', 'input[name*="login" i]', 'input[type="text"]', 'input:not([type])'];
(async () => {
  if (!base) end('no-base-url', 1);
  if (!password) end('no-password-value', 1);
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const refused = [];
  page.on('response', (r) => {
    if (r.request().method() === 'POST' && (r.status() >= 500 || [401, 403, 404, 419, 422, 429].includes(r.status()))) refused.push(r.status() + ' ' + new URL(r.url()).pathname);
  });
  const pw = () => page.locator('input[type="password"]:visible').first();
  const appears = async (l, ms) => l.waitFor({ state: 'visible', timeout: ms }).then(() => true, () => false);
  const field = async () => {
    for (const s of NAME_FIELDS) {
      const l = page.locator(s + ':visible').first();
      if (await l.count()) return l;
    }
    return null;
  };
  let found = false;
  for (const route of routes) {
    await page.goto(base + route, { timeout: 60000 }).catch(() => null);
    if (await appears(pw(), 10000)) { found = true; break; }
    // A form that asks for the name first.
    const first = await field();
    if (first && name) {
      await first.fill(name);
      await first.press('Enter');
      if (await appears(pw(), 5000)) { found = true; break; }
    }
  }
  if (!found) end('no-form ' + routes.join(' '), 1);
  const user = await field();
  if (user && name) await user.fill(name);
  await pw().fill(password);
  await pw().press('Enter');
  const left = await page.locator('input[type="password"]:visible').first().waitFor({ state: 'hidden', timeout: 20000 }).then(() => true, () => false);
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => null);
  await page.screenshot({ path: (process.argv[2] || '.') + '/login.png' }).catch(() => null);
  const still = await page.locator('input[type="password"]:visible').count();
  if (refused.length) end('refused ' + refused.slice(0, 3).join(', '), 1);
  if (!left || still) end('still-on-the-form', 1);
  end('ok', 0);
})().catch((e) => end('error ' + String(e && e.message).split('\\n')[0].slice(0, 200), 1));
`;
}

const ADVICE = {
  'no-base-url': (s) => `the ${s.service} service has no BASE_URL (the app's address on the containers' network): add it to its environment`,
  'no-password-value': (s) => `${s.passwordVar} is empty in the ${s.service} container: set it from the test env (${s.envFile})`,
  'no-form': (s, d) => `no login form found at ${d}. Is the screen's route in the feature map's "Log in" row? If the app doesn't log in with a form, say how: mirai setup verify-app --login stub --note "<how a test logs in>"`,
  refused: (s, d) => `the app refused the login (${d}). Most likely the test database isn't migrated and seeded: make the app's start run both when APP_ENV is testing (for Laravel: php artisan migrate --force && php artisan db:seed --force, in the entrypoint), rebuild its image, commit`,
  'still-on-the-form': () => 'the form was sent and the page still asks for the password: check that the seeder ran for the test database and that the user\'s password is the one in the test env',
  error: (s, d) => `the login check broke: ${d}`,
};

// The real login in a fresh test copy: { ok: true } or { ok: false, why }; { ok: true, skipped }
// when no login is needed.
export async function proveLogin({ cwd, env, root, config, run = runTest, say = () => {} }) {
  const s = loginSetup({ root, config });
  if (!s.needed) return { ok: true, skipped: s.why };
  const missing = missingVariable(s);
  if (missing) return { ok: false, why: missing };
  say(`logging in as the test user in a fresh test copy (the app's containers start first; a few minutes)`);
  let r;
  try {
    r = await run({ cwd, env, name: s.level.name, by: 'you', script: loginScript(s) });
  } catch (err) {
    r = err.result ?? { outcome: 'env-fault', code: err.code, output: { tail: err.message } };
  }
  const tail = String(r?.output?.tail ?? '');
  const m = [...tail.matchAll(/^MIRAI login: (\S+) ?(.*)$/gm)].at(-1);
  if (m?.[1] === 'ok' && r.outcome === 'pass') return { ok: true, run: r.id ?? null };
  if (m && ADVICE[m[1]]) return { ok: false, why: ADVICE[m[1]](s, m[2].trim().slice(0, 300)), run: r.id ?? null };
  return { ok: false, why: `the app didn't start or the check didn't finish (${r?.outcome ?? 'no result'}${r?.code ? `, ${r.code}` : ''}): ${tail.trim().slice(-600)}`, run: r?.id ?? null };
}
