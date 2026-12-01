import { posix } from 'node:path';

import { parseToml } from '../config/toml.js';

// The named QA commands setup proposes (unit 50, Scope 3; Jet's Decision 2): a command you approve in
// the config, run by name in the app's service the way its phpunit level runs there (P4: an app image
// whose entrypoint ignores its arguments, such as the sample app's `exec php-fpm`, never runs a
// one-off container's command; `exec` into the started service does), from the frozen compose, the
// test env only, no egress, its output redacted, exactly as a test level; offered to the QA agent
// only. The proposals come from the stack: for Laravel, `schedule:run` and the project's own console
// commands that take no required argument (a command that needs arguments is named, for you to add
// with the values you choose). Nothing is written until you keep them (`mirai setup verify-app
// --qa-commands <names>`). Stack names live here, in setup, never in the executor (14c's rule).

const SLUG = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const one = (s, max = 200) => String(s ?? '').replace(/[\r\n]+/g, ' ').replace(/[\u0000-\u001f\u007f"\\]/g, '').trim().slice(0, max);

// A console command's signature, from its class: { name, required } or null.
export function signatureOf(php) {
  const m = /protected\s+\$signature\s*=\s*(['"])([\s\S]*?)\1\s*;/.exec(String(php ?? ''));
  if (!m) return null;
  const sig = m[2].replace(/\s+/g, ' ').trim();
  const name = /^([A-Za-z0-9:_-]+)/.exec(sig)?.[1];
  if (!name) return null;
  // `{user}` is required; `{user?}`, `{user=1}`, `{--opt}` and `{user*}`… optional ones aren't.
  const required = [...sig.matchAll(/\{\s*([^}]*)\}/g)].map((x) => x[1].trim()).filter((a) => a && !a.startsWith('-') && !/[?=]/.test(a.split(':')[0]) && !a.split(':')[0].endsWith('*')).map((a) => a.split(/[\s:]/)[0]);
  const description = /protected\s+\$description\s*=\s*(['"])([\s\S]*?)\1\s*;/.exec(String(php))?.[2] ?? null;
  return { name, required, description: description ? one(description) : null };
}

// The proposals: [{ name, service, command, purpose, needs? }], from the repo (`reader`, src/lint/repo.js)
// and the project config (the service a phpunit level runs in, where artisan is).
export function proposeQaCommands({ reader, config }) {
  const files = reader.sources(['.']);
  const roots = [...new Set(files.filter((f) => /(?:^|\/)routes\/(?:web|api|console)\.php$/.test(f.path)).map((f) => posix.dirname(posix.dirname(f.path))))].sort();
  const level = (config.testing?.levels ?? []).find((l) => l.adapter === 'phpunit' && typeof l.service === 'string') ?? null;
  if (!roots.length || !level) return [];
  const taken = new Set((config.testing?.levels ?? []).map((l) => l.name));
  const out = [];
  const add = (p) => {
    let name = `qa-${SLUG(p.artisan)}`;
    for (let i = 2; taken.has(name); i++) name = `qa-${SLUG(p.artisan)}-${i}`;
    taken.add(name);
    out.push({ name, service: level.service, run: level.run ?? 'exec', ...(level.workdir ? { workdir: level.workdir } : {}), command: ['php', 'artisan', p.artisan], purpose: p.purpose, ...(p.needs ? { needs: p.needs } : {}) });
  };
  add({ artisan: 'schedule:run', purpose: 'runs the scheduled jobs that are due now (Laravel\'s scheduler, once)' });
  for (const root of roots) {
    const dir = root === '.' ? 'app/Console/Commands/' : `${root}/app/Console/Commands/`;
    for (const f of files.filter((x) => x.path.startsWith(dir) && x.path.endsWith('.php')).sort((a, b) => a.path.localeCompare(b.path))) {
      const sig = signatureOf(f.text);
      if (!sig || out.some((p) => p.command[2] === sig.name)) continue;
      add({ artisan: sig.name, purpose: sig.description ?? `the project's console command ${sig.name} (${f.path})`, ...(sig.required.length ? { needs: sig.required } : {}) });
      if (out.length >= 20) break;
    }
  }
  return out;
}

// A proposal as .mirai/config.toml takes it (appended, every other line kept). One with required
// arguments isn't written as it is: you add it with the values you choose.
export function qaCommandText(p) {
  const q = (s) => JSON.stringify(String(s));
  return `\n# Unit 50: a named QA command, run by name by the QA agent only (never part of a baseline).\n[[testing.levels]]\nname = ${q(p.name)}\ncommand = [${p.command.map(q).join(', ')}]\nservice = ${q(p.service)}\n${p.workdir ? `workdir = ${q(p.workdir)}\n` : ''}run = ${q(p.run ?? 'exec')}\nqa_command = true\ntimeout_minutes = 10\npurpose = ${q(one(p.purpose, 200))}\n`;
}

// Your config with the proposals you keep appended, checked as TOML: { text, kept, refused }.
export function keepQaCommands(configText, proposals, names) {
  const kept = [];
  const refused = [];
  let text = String(configText).replace(/\n*$/, '\n');
  for (const n of names) {
    const p = proposals.find((x) => x.name === n);
    if (!p) refused.push({ name: n, why: 'not one of the proposals' });
    else if (p.needs?.length) refused.push({ name: n, why: `it needs arguments (${p.needs.join(', ')}): add it by hand with the values you choose` });
    else {
      text += qaCommandText(p);
      kept.push(p);
    }
  }
  parseToml(Buffer.from(text), { source: '.mirai/config.toml' });
  return { text, kept, refused };
}

// `[qa] app = false` (Decision 5), appended when the config has no [qa] table.
export function noAppText(configText) {
  const text = String(configText);
  if (/^\[qa\]\s*$/m.test(text)) return null;
  const next = `${text.replace(/\n*$/, '\n')}\n# Unit 50 (Decision 5): this project has no app to start; QA checks it through the named QA\n# commands and the test levels.\n[qa]\napp = false\n`;
  parseToml(Buffer.from(next), { source: '.mirai/config.toml' });
  return next;
}
