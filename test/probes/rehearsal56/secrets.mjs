// secrets.mjs <work> (R5): seeds what must never reach a view: a .env value in the repo, an AWS key
// in a park note (an agent's note line), a code block in a follow-up claim (a template gap's message)
// and an absolute path in a handover summary (a feedback line), then rebuilds the report (`mirai
// report`, `--json`, the page) and byte-searches the model, the text and the page for each.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const [work] = process.argv.slice(2);
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
process.env.TMPDIR = env.TMPDIR;
const root = join(work, 'repo');
const { openStore } = await import(`${WT}/src/store/home.js`);
const { appendEvent } = await import(`${WT}/src/store/journal.js`);
const { runIds } = await import(`${WT}/src/store/run-log.js`);
const store = openStore({ cwd: root, env });
const AKIA = 'AKIAIOSFODNN7EXAMPLE';
const ENV_VALUE = 'r56-hunter2-db-password';
const CODE = '```php\n$secret = env("DB_PASSWORD");\n```';
const ABS = `${env.HOME}/private/clients/acme/contract.pdf`;
writeFileSync(join(root, '.env'), `DB_PASSWORD=${ENV_VALUE}\n`);
const ticket = process.argv[3] ?? 'SAMPLE-91';
appendEvent(store, { type: 'note', by: 'script', message: `park note from an agent: the key ${AKIA} was in ${ABS}` });
appendEvent(store, { type: 'template_gap', by: 'script', template: 'story', section: 'Follow-ups', message: `follow-up claim: ${CODE}` });
appendEvent(store, { type: 'feedback', by: 'script', ticket, text: `handover summary: wrote ${ABS}; DB_PASSWORD=${ENV_VALUE}` });
// The agents' own texts in the store, where they live: SAMPLE-106's park (status.json), SAMPLE-107's
// handover summary and beyond_plan (build.json) and its review's follow-up claims (review-r*.json).
const { readdirSync, existsSync } = await import('node:fs');
const seedIn = (file, pick) => {
  if (!existsSync(file)) return console.log(`(no ${file})`);
  const j = JSON.parse(readFileSync(file, 'utf8'));
  let n = 0;
  const walk = (o) => { for (const [k, v] of Object.entries(o ?? {})) { if (typeof v === 'string' && pick.keys.includes(k)) { o[k] = pick.text; n += 1; } else if (v && typeof v === 'object') walk(v); } };
  walk(j);
  if (pick.add) Object.assign(j, pick.add);
  writeFileSync(file, JSON.stringify(j, null, 2));
  console.log(`seeded ${n} field(s) in ${file.split('/store/')[1]}`);
};
const T = (id) => join(store.dir, 'tickets', id);
seedIn(join(T('SAMPLE-106'), 'status.json'), { keys: ['note', 'why', 'reason_text', 'detail'], text: `park note: the key ${AKIA} is in ${ABS}` });
seedIn(join(T('SAMPLE-107'), 'build.json'), { keys: ['summary'], text: `handover summary: wrote ${ABS} with DB_PASSWORD=${ENV_VALUE}`, add: { beyond_plan: [`touched ${ABS}`] } });
for (const f of readdirSync(T('SAMPLE-107')).filter((x) => /^review-r\d+\.json$/.test(x))) seedIn(join(T('SAMPLE-107'), f), { keys: ['claim', 'summary', 'text'], text: `follow-up claim: ${CODE}`, add: { followups_seeded: [{ claim: `follow-up claim: ${CODE}` }] } });
const mir = (args) => execFileSync(join(work, 'bin', 'node'), [join(new URL('.', import.meta.url).pathname, 'mi.mjs'), ...args], { cwd: root, env, encoding: 'utf8' });
const text = mir(['report']);
const json = mir(['report', '--json']);
const page = readFileSync(join(store.dir, 'reports', `${runIds(store).at(-1)}.html`), 'utf8');
const saved = readFileSync(join(store.dir, 'reports', `${runIds(store).at(-1)}.json`), 'utf8');
let bad = 0;
// The page's own link (the store's report page, a file:// URL) is the one absolute path a view
// names by design; it's taken out before the search.
const noLink = (b) => b.replace(/^the page: file:\/\/\/.*$/gm, '').replace(/file:\/\/\/[^"\s)]*/g, '');
for (const [name, raw] of [['text', text], ['model (--json)', json], ['model (saved)', saved], ['page', page]]) {
  const body = noLink(raw);
  for (const s of [AKIA, ENV_VALUE, 'env("DB_PASSWORD")', '```', ABS, env.HOME]) if (body.includes(s)) { bad += 1; console.log(`FAIL ${name} holds ${s.slice(0, 40)}`); }
}
if (/<script/i.test(page)) { bad += 1; console.log('FAIL the page has a script'); }
const urls = [...page.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]).filter((u) => !/^https:\/\/github\.com\//.test(u) && !u.startsWith('file:///'));
if (urls.length) { bad += 1; console.log(`FAIL external URLs: ${urls.join(' ')}`); }
console.log(bad ? `FAILED (${bad})` : 'ALL PASS: none of the seeded values in the model, the text or the page; no script, no external URL');
process.exitCode = bad ? 1 : 0;
