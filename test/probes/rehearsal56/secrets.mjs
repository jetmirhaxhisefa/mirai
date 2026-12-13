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
const mir = (args) => execFileSync(join(work, 'bin', 'node'), [join(new URL('.', import.meta.url).pathname, 'mi.mjs'), ...args], { cwd: root, env, encoding: 'utf8' });
const text = mir(['report']);
const json = mir(['report', '--json']);
const page = readFileSync(join(store.dir, 'reports', `${runIds(store).at(-1)}.html`), 'utf8');
const saved = readFileSync(join(store.dir, 'reports', `${runIds(store).at(-1)}.json`), 'utf8');
let bad = 0;
for (const [name, body] of [['text', text], ['model (--json)', json], ['model (saved)', saved], ['page', page]]) {
  for (const s of [AKIA, ENV_VALUE, 'env("DB_PASSWORD")', '```', ABS, env.HOME]) if (body.includes(s)) { bad += 1; console.log(`FAIL ${name} holds ${s.slice(0, 40)}`); }
}
if (/<script/i.test(page)) { bad += 1; console.log('FAIL the page has a script'); }
const urls = [...page.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]).filter((u) => !/^https:\/\/github\.com\//.test(u) && !u.startsWith('file:///'));
if (urls.length) { bad += 1; console.log(`FAIL external URLs: ${urls.join(' ')}`); }
console.log(bad ? `FAILED (${bad})` : 'ALL PASS: none of the seeded values in the model, the text or the page; no script, no external URL');
process.exitCode = bad ? 1 : 0;
