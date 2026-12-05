import { posix } from 'node:path';

// The login for the verify-<app> skill (unit 49, Decision 1, Jet 2026-11-29: "A, and only if there
// is no test user, C"): the project's seeded test user, its password a dummy value in the test
// env. Setup's scan finds it here, with no model; the skill names the user and the variable that
// holds the password, never the value. For Laravel: a user a seeder creates, whose password comes
// from a config key (config/<file>.php's env('<VAR>')) that a committed test env file sets.
// Found nothing: the setup interview asks you (a seeded user to add, an auth stub, or no login).
//
// Everything read is data. The values read from the committed dummy env files are compared, never
// shown or written: only variable names, the user's name and its login name leave this file.

// KEY=value lines of an env file: Map KEY → value (quotes taken off, comments left out).
export function envValues(text) {
  const out = new Map();
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(raw);
    if (!m) continue;
    let v = m[2].trim();
    const q = /^(['"])(.*)\1$/.exec(v);
    if (q) v = q[2];
    else v = v.replace(/\s+#.*$/, '');
    out.set(m[1], v);
  }
  return out;
}

// A compose file's environment for one service, read from its text (no YAML parser: the two
// common forms, `KEY: value` and `- KEY=value`, under `environment:`): Map KEY → value.
export function composeEnvironment(text, service) {
  const lines = String(text ?? '').split(/\r?\n/);
  const out = new Map();
  const indent = (l) => l.length - l.trimStart().length;
  const svc = lines.findIndex((l) => new RegExp(`^\\s+${service.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:\\s*(?:#.*)?$`).test(l));
  if (svc < 0) return out;
  const base = indent(lines[svc]);
  let envAt = -1;
  for (let i = svc + 1; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim() || l.trim().startsWith('#')) continue;
    if (indent(l) <= base) break;
    if (/^\s*environment:\s*(?:#.*)?$/.test(l)) {
      envAt = i;
      break;
    }
  }
  if (envAt < 0) return out;
  const envIndent = indent(lines[envAt]);
  for (let i = envAt + 1; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim() || l.trim().startsWith('#')) continue;
    if (indent(l) <= envIndent) break;
    const t = l.trim();
    const list = /^-\s*['"]?([A-Za-z_][A-Za-z0-9_]*)=(.*?)['"]?$/.exec(t);
    const map = /^([A-Za-z_][A-Za-z0-9_]*):\s*(.*)$/.exec(t);
    const m = list ?? map;
    if (!m) continue;
    let v = m[2].trim().replace(/\s+#.*$/, '');
    const q = /^(['"])(.*)\1$/.exec(v);
    if (q) v = q[2];
    out.set(m[1], v);
  }
  return out;
}

// A compose value that is `${NAME}`, `${NAME:-…}` or `$NAME`.
const refers = (v, name) => new RegExp(`^\\$(?:\\{${name}(?:[:?+-][^}]*)?\\}|${name})$`).test(v);

// The variable of the script's service that holds `name`'s value: the same name, or one set to
// ${name}, ${name:-…}, $name.
export function referencingVar(env, name) {
  if (!name) return null;
  for (const [k, v] of env) if (refers(v, name)) return k;
  return env.has(name) && env.get(name) !== '' ? name : null;
}

// A PHP expression as the seeder writes a value: { literal } | { config: 'file.key' } | { env: 'VAR' }
// | { variable: 'name' } | null. Hash::make(…) and bcrypt(…) around it are looked through.
function phpValue(expr) {
  const e = String(expr ?? '').trim().replace(/^(?:Hash::make|bcrypt)\s*\(\s*([\s\S]*)\)$/, '$1').trim();
  let m = /^(['"])([^'"]*)\1$/.exec(e);
  if (m) return { literal: m[2] };
  m = /^config\(\s*['"]([A-Za-z0-9_.-]+)['"]\s*(?:,[^)]*)?\)$/.exec(e);
  if (m) return { config: m[1] };
  m = /^env\(\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*(?:,\s*(['"])([^'"]*)\2)?\s*\)$/.exec(e);
  if (m) return { env: m[1], ...(m[3] !== undefined ? { default: m[3] } : {}) };
  m = /^\$([A-Za-z_][A-Za-z0-9_]*)$/.exec(e);
  if (m) return { variable: m[1] };
  return null;
}

// A config key (file.key) of a Laravel app: config/<file>.php's `'key' => env('VAR', 'default')`.
function configEnv(reader, root, key) {
  const [file, ...rest] = key.split('.');
  const text = reader.text(posix.join(root, 'config', `${file}.php`));
  if (text === null || !rest.length) return null;
  const last = rest.at(-1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`['"]${last}['"]\\s*=>\\s*(env\\([^)]*\\))`).exec(text);
  return m ? phpValue(m[1]) : null;
}

// The users a seeder makes: [{ name, email: value, password: value }] from User::create / updateOrCreate /
// firstOrCreate / factory()->create calls with an array of attributes.
function seededUsers(text) {
  const vars = new Map();
  for (const m of text.matchAll(/\$([A-Za-z_][A-Za-z0-9_]*)\s*=(?![=>])\s*([^;]+);/g)) if (!vars.has(m[1])) vars.set(m[1], phpValue(m[2]));
  const out = [];
  for (const m of text.matchAll(/User::(?:create|updateOrCreate|firstOrCreate|updateOrInsert|factory\(\)[^;]*?->create)\s*\(([\s\S]*?)\)\s*;/g)) {
    const body = m[1];
    const attr = (k) => {
      const a = new RegExp(`['"]${k}['"]\\s*=>\\s*((?:Hash::make|bcrypt)\\s*\\([^)]*\\)|config\\([^)]*\\)|env\\([^)]*\\)|'[^']*'|"[^"]*"|\\$[A-Za-z_][A-Za-z0-9_]*)`).exec(body);
      if (!a) return null;
      const v = phpValue(a[1]);
      return v?.variable ? vars.get(v.variable) ?? null : v;
    };
    out.push({ name: attr('name'), email: attr('email'), password: attr('password') });
  }
  return out;
}

// The test user: { found: true, user, login, login_env, password_env, set_in, seeder, script_env }
// or { found: false, why }. `reader`: src/lint/repo.js's repoReader. `config`: the project config
// (its [compose] env_file and [sandbox] readable_env are the committed dummy env files; the compose
// files give the script's service's own variables). `scriptService`: the qa-explore level's service.
export function findTestUser({ reader, config, scriptService = null }) {
  const envFiles = [config?.compose?.env_file, ...(config?.sandbox?.readable_env ?? [])].filter((p) => typeof p === 'string');
  const testEnv = new Map();
  for (const f of envFiles) {
    const t = reader.text(f);
    if (t !== null) for (const [k, v] of envValues(t)) if (!testEnv.has(k)) testEnv.set(k, { value: v, file: f });
  }
  const files = reader.sources(['.']);
  const roots = [...new Set(files.filter((f) => /(?:^|\/)routes\/(?:web|api)\.php$/.test(f.path)).map((f) => posix.dirname(posix.dirname(f.path))))].sort();
  if (!roots.length) return { found: false, why: 'no Laravel app found (MIRAI finds a seeded test user in a Laravel app\'s seeders; for another stack, setup asks you)' };
  const seen = [];
  for (const root of roots) {
    const seeders = files.filter((f) => f.path.startsWith(`${root === '.' ? '' : `${root}/`}database/seeders/`) && f.path.endsWith('.php'));
    for (const s of seeders) {
      for (const u of seededUsers(s.text)) {
        const resolve = (v) => {
          if (!v) return null;
          if (v.config) return configEnv(reader, root, v.config);
          return v;
        };
        const pw = resolve(u.password);
        const mail = resolve(u.email);
        const name = u.name?.literal ?? null;
        seen.push(`${s.path}: ${name ?? 'a user'}`);
        if (!pw?.env) continue;
        const set = testEnv.get(pw.env);
        if (!set || set.value === '') continue;
        const login = mail?.env ? testEnv.get(mail.env)?.value ?? mail.default ?? null : mail?.literal ?? null;
        // The script's service's own variables holding the same values (compared, never shown).
        const scriptEnv = {};
        if (scriptService) {
          for (const f of config?.compose?.files ?? []) {
            const env = composeEnvironment(reader.text(f), scriptService);
            for (const [k, v] of env) {
              // The value itself, or (unit 51f, F65) a reference to the variable that holds it.
              if ((v === set.value || refers(v, pw.env)) && !scriptEnv.password) scriptEnv.password = k;
              if (((login !== null && v === login) || (mail?.env && refers(v, mail.env))) && !scriptEnv.login) scriptEnv.login = k;
            }
          }
        }
        return { found: true, user: name, login, ...(mail?.env ? { login_env: mail.env } : {}), password_env: pw.env, set_in: set.file, seeder: s.path, script_env: scriptEnv };
      }
    }
  }
  return { found: false, why: seen.length ? `the seeders make ${seen.slice(0, 3).join('; ')}, but no user whose password comes from a variable a committed test env file (${envFiles.join(', ') || 'none named'}) sets` : `no seeder under ${roots.map((r) => `${r}/database/seeders/`).join(', ')} makes a user` };
}
