import { contentHash } from '../sign/sign.js';
import { readFrontmatter } from '../lint/frontmatter.js';
import { scanMarkdown } from '../lint/markdown.js';
import { referencingVar, composeEnvironment } from './login.js';

// The verify-<app> skill (unit 49; D-37: a rendered file). Its fixed part is the registry's
// templates/verify-app-skill.md; the rest comes from the project config (the qa-explore level, the
// compose services), the feature map (the app's name, the login, the screens and the journeys) and
// journeys.md. The map and the journeys are shown as of their last approval: a file that isn't
// approved as it is now is named, not shown. Never a password: the login names variables only.
//
// Two placements of one text, as D-37 says: your sessions' `.claude/skills/verify-<app>/SKILL.md`
// (src/install/render.js), and a headless run's, rendered from the trust root's own files
// (`trustedVerifySkill`), never from the committed copy.

export const VERIFY_TEMPLATE = 'templates/verify-app-skill.md';
export const MAP_FILE = '.mirai/context/feature-map.md';
export const JOURNEYS_FILE = '.mirai/context/journeys.md';
export const CONFIG_FILE = '.mirai/config.toml';
const APP = /^[a-z0-9][a-z0-9-]{0,39}$/;

// Whether a context file's bytes are what you last approved, from the journal's events (as
// src/cli/commands/approve.js's contextApproval, which this file can't import: approve renders).
export function approvedNow(events, rel, bytes) {
  if (!bytes) return false;
  const last = (events ?? []).filter((e) => e.type === 'approval' && e.by === 'human' && e.kind === 'context' && e.path === rel).at(-1);
  return Boolean(last && last.decision !== 'rejected' && last.content_hash === contentHash(bytes));
}

// The script level (qa-explore): the first level with script = true, or null.
export const scriptLevel = (config) => (config?.testing?.levels ?? []).find((l) => l.script === true && typeof l.service === 'string') ?? null;

// The app's name from the map's frontmatter, or null.
export function appOf(mapText) {
  if (typeof mapText !== 'string') return null;
  try {
    const app = readFrontmatter(Buffer.from(mapText, 'utf8'))?.value?.app;
    return typeof app === 'string' && APP.test(app) ? app : null;
  } catch {
    return null;
  }
}

// The compose services, each with its health check, from the compose files' text: lines for the
// skill. A minimal read of `services:` (two-space keys) and `healthcheck:` under each.
export function servicesOf(composeTexts) {
  const out = [];
  for (const text of composeTexts) {
    const lines = String(text ?? '').split(/\r?\n/);
    const at = lines.findIndex((l) => /^services:\s*(?:#.*)?$/.test(l));
    if (at < 0) continue;
    let cur = null;
    for (let i = at + 1; i < lines.length; i++) {
      const l = lines[i];
      if (/^\S/.test(l)) break;
      const svc = /^ {2}([A-Za-z0-9][A-Za-z0-9_.-]*):\s*(?:#.*)?$/.exec(l);
      if (svc) {
        cur = { name: svc[1], health: false, profiles: false };
        out.push(cur);
        continue;
      }
      if (cur && /^ {4}healthcheck:/.test(l)) cur.health = true;
      if (cur && /^ {4}profiles:/.test(l)) cur.profiles = true;
    }
  }
  return out;
}

const tableBody = (text, name) => {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => l.trim() === `## ${name}`);
  if (at < 0) return null;
  const rest = lines.slice(at + 1);
  const end = rest.findIndex((l) => /^#{1,2} /.test(l));
  return rest.slice(0, end < 0 ? rest.length : end).filter((l) => !/^<!--.*-->$/.test(l.trim())).join('\n').trim();
};

// The body of a document without its frontmatter and its comments.
function bodyOf(text) {
  let body = text;
  try {
    const fm = readFrontmatter(Buffer.from(text, 'utf8'));
    if (fm?.body !== undefined) body = fm.body;
  } catch {
    // shown as it is
  }
  return body.replace(/<!--[\s\S]*?-->\n?/g, '').replace(/^\s*#\s+.*\n/, '').trim();
}

// The skill: { name, text } for `config`, the map's and the journeys' text (null when missing),
// whether each is approved as it is now, the compose files' texts, and the template's text. Null when
// there's no map with an app name, or no script level.
export function verifySkill({ config, mapText, journeysText = null, approved = { map: false, journeys: false }, composeTexts = [], template }) {
  const app = appOf(mapText);
  const level = scriptLevel(config);
  if (!app || !level) return null;
  let fm = {};
  try {
    fm = readFrontmatter(Buffer.from(mapText, 'utf8'))?.value ?? {};
  } catch {
    fm = {};
  }
  const services = servicesOf(composeTexts);
  const env = new Map();
  for (const t of composeTexts) for (const [k, v] of composeEnvironment(t, level.service)) env.set(k, v);
  const baseVar = ['BASE_URL', 'APP_URL', 'PLAYWRIGHT_BASE_URL'].find((k) => env.has(k));
  // The base URL is an address on the containers' own network, not a secret.
  const baseUrl = baseVar ? `\`process.env.${baseVar}\` (${env.get(baseVar)})` : 'the address of the app\'s web service on the containers\' network, such as `http://frontend:8080`';
  const svcLines = services.length
    ? services.map((s) => `- \`${s.name}\`${s.name === level.service ? ' (where your script runs)' : ''}${s.health ? ': healthy when its health check passes' : ': started, with no health check'}${s.profiles && s.name !== level.service ? ' (a profile service: started only when another depends on it)' : ''}`).join('\n')
    : `- \`${level.service}\` (where your script runs), and the services it depends on`;
  const v = (k) => (typeof fm[k] === 'string' && fm[k].trim() ? fm[k].trim() : null);
  let login;
  let scriptLogin;
  if (fm.login === 'seeded') {
    const user = v('login_user') ?? 'the seeded test user';
    const name = v('login_name');
    // Unit 51f: a variable added after the map was drafted counts, without a new draft.
    const pw = v('script_password_env') ?? referencingVar(env, v('login_password_env'));
    const nameVar = v('script_login_env');
    login = [
      `Log in as the seeded test user, **${user}**${name ? `, with the login name \`${name}\`` : ''}.`,
      `Its password is a dummy value in the test env${v('login_env_file') ? ` (\`${v('login_env_file')}\`, as \`${v('login_password_env') ?? '?'}\`)` : v('login_password_env') ? ` (as \`${v('login_password_env')}\`)` : ''}. Never write it into a script, a screenshot's name or your output:`,
      pw ? `in the script, read it from \`process.env.${pw}\`${nameVar ? `, and the login name from \`process.env.${nameVar}\`` : ''} (the \`${level.service}\` container has them).` : `the \`${level.service}\` container has no variable holding it yet: say so in your result, and don't guess one.`,
      'The **Log in** screen\'s handles are in the feature map below.',
    ].join('\n');
    // The login screen's handles, from the map: its labelled fields and its button.
    const row = (mapText.match(/^\|[^\n]*$/gm) ?? []).find((l) => /^\|\s*(?:log ?in|sign ?in|login)\b/i.test(l)) ?? '';
    const labels = [...row.matchAll(/`label "([^"]+)"`/g)].map((m) => m[1]);
    const button = /`button "([^"]+)"`/.exec(row)?.[1] ?? 'Log in';
    const nameLabel = labels.find((l) => !/pass/i.test(l)) ?? 'Email';
    const pwLabel = labels.find((l) => /pass/i.test(l)) ?? 'Password';
    const q = (t) => JSON.stringify(t).replace(/^"|"$/g, "'");
    scriptLogin = pw
      ? `await page.goto(${baseVar ? `process.env.${baseVar}` : '\'<base url>\''} + '/');\n    // the login screen's handles, from the feature map\n    await page.getByLabel(${q(nameLabel)}).fill(${nameVar ? `process.env.${nameVar}` : `'${name ?? '<login name>'}'`});\n    await page.getByLabel(${q(pwLabel)}).fill(process.env.${pw});\n    await page.getByRole('button', { name: ${q(button)} }).click();`
      : `await page.goto(${baseVar ? `process.env.${baseVar}` : '\'<base url>\''} + '/');`;
  } else if (fm.login === 'stub') {
    login = `The app has no seeded test user; it's logged in through a stub: ${v('login_note') ?? '(the map doesn\'t say how)'}.`;
    scriptLogin = `await page.goto(${baseVar ? `process.env.${baseVar}` : '\'<base url>\''} + '/');\n    // log in through the stub, as "Logging in" says`;
  } else if (fm.login === 'none') {
    login = 'The app has no login: open its screens directly.';
    scriptLogin = `await page.goto(${baseVar ? `process.env.${baseVar}` : '\'<base url>\''} + '/');`;
  } else {
    login = 'The feature map doesn\'t say how a test logs in yet: run `mirai setup verify-app`, then approve the map.';
    scriptLogin = `await page.goto(${baseVar ? `process.env.${baseVar}` : '\'<base url>\''} + '/');`;
  }
  const notApproved = (file) => `Not shown: \`${file}\` isn't approved as it is now. Approve it (\`mirai approve --file ${file}\`); the skill is rendered again then.`;
  let map;
  if (!approved.map) map = notApproved(MAP_FILE);
  else {
    const screens = tableBody(mapText, 'Screens');
    const journeys = tableBody(mapText, 'Journeys');
    map = [`As approved (\`${MAP_FILE}\`). A handle is how a test finds the part: \`getByRole(role, { name })\`, \`getByLabel(name)\` for a label, \`getByTestId(id)\`; a part written <like-this> changes.`, '', screens ?? '(no Screens table)', ...(journeys ? ['', 'The critical journeys go through these screens, in order:', '', journeys] : [])].join('\n');
  }
  let journeys;
  if (journeysText === null) journeys = `There's no \`${JOURNEYS_FILE}\` yet.`;
  else if (!approved.journeys) journeys = notApproved(JOURNEYS_FILE);
  else {
    // The journeys' own section, its headings one level down.
    const body = bodyOf(journeysText);
    const doc = scanMarkdown(body);
    const sources = doc.headings.find((h) => h.level === 2 && h.text === 'Sources');
    const lines = body.split('\n');
    const kept = sources ? lines.slice(0, sources.line - 1) : lines;
    journeys = [`As approved (\`${JOURNEYS_FILE}\`):`, '', kept.join('\n').replace(/^## Journeys\s*\n/m, '').replace(/^### /gm, '### ').trim()].join('\n');
  }
  const fill = { app, level: level.name, service: level.service, services: svcLines, base_url: baseUrl, login, script_login: scriptLogin, map, journeys };
  const text = template.replace(/\{(app|level|service|services|base_url|login|script_login|map|journeys)\}/g, (_, k) => fill[k]);
  return { name: `verify-${app}`, text: `${text.replace(/\n{3,}/g, '\n\n').replace(/\s*$/, '')}\n` };
}

// The skill as the trust root renders it (D-37: headless runs never read the committed copy): the
// trust root's own config, map, journeys, compose files and template, each hashed against its
// manifest on the read; approvals from the store's journal now. { name, text, from } or null.
export function trustedVerifySkill({ trust, events, trustedFile, config }) {
  const read = (p) => {
    try {
      return trustedFile(trust, p);
    } catch (err) {
      if (err.code === 'trust-tampered') throw err;
      return null;
    }
  };
  const map = read(MAP_FILE);
  if (!map) return null;
  const journeys = read(JOURNEYS_FILE);
  const template = read(`.mirai/framework/registry/${VERIFY_TEMPLATE}`);
  if (!template) return null;
  const compose = (config.compose?.files ?? []).map(read).filter(Boolean).map((b) => b.toString('utf8'));
  const skill = verifySkill({
    config, mapText: map.toString('utf8'), journeysText: journeys ? journeys.toString('utf8') : null,
    approved: { map: approvedNow(events, MAP_FILE, map), journeys: approvedNow(events, JOURNEYS_FILE, journeys) }, composeTexts: compose, template: template.toString('utf8'),
  });
  return skill ? { ...skill, from: { base_sha: trust.baseSha, map: contentHash(map), ...(journeys ? { journeys: contentHash(journeys) } : {}) } } : null;
}
