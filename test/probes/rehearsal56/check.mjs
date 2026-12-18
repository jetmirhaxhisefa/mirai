// check.mjs <work> [<run-id>]: unit 56's checks of a run's saved report (R1, R3, R5): the header at
// most three lines, Needs you first, exactly one Next line in the text and in the page, the page's
// items equal to the text's (the same ids, the same order), `report_saved` before `notified` by seq,
// the page has no script and no external URL. Prints one line per check and "ALL PASS" or the fails.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const [work, wanted] = process.argv.slice(2);
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
process.env.TMPDIR = env.TMPDIR;
const { openStore } = await import(`${WT}/src/store/home.js`);
const { readJournal } = await import(`${WT}/src/store/journal.js`);
const { readRunLog, runIds } = await import(`${WT}/src/store/run-log.js`);
const { itemLine } = await import(`${WT}/src/reports/views/common.js`);
const store = openStore({ cwd: join(work, 'repo'), env });
const id = wanted ?? runIds(store).at(-1);
const dir = join(store.dir, 'reports');
const model = JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8'));
const text = readFileSync(join(dir, `${id}.txt`), 'utf8');
const html = readFileSync(join(dir, `${id}.html`), 'utf8');
const un = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#96;/g, '`').replace(/&amp;/g, '&');
const fails = [];
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); if (!ok) fails.push(name); };
check('schema report/2', model.schema === 'report/2');
check('header ≤ 3 lines', model.header.lines.length <= 3, model.header.lines.join(' | '));
const firstSection = text.split('\n').find((l) => ['Needs you', 'Ready to merge', 'The rest'].includes(l));
check('Needs you is the first section', firstSection === 'Needs you');
check('one Next in the text', (text.match(/^Next:/gm) ?? []).length === 1, (text.match(/^Next: .*$/m) ?? [''])[0]);
check('one Next in the page', (html.match(/Next:/g) ?? []).length === 1);
const items = [...model.needs_you, ...model.ready, ...model.rest.tickets];
const pageIds = [...html.matchAll(/<li data-id="([^"]+)"><span class="w">([^<]*)<\/span>/g)].map((m) => [un(m[1]), un(m[2])]);
check('the page: the model\'s items in order', JSON.stringify(pageIds.map((x) => x[0])) === JSON.stringify(items.map((i) => i.id)), pageIds.map((x) => x[0]).join(', '));
const textLines = text.split('\n').filter((l) => l.startsWith('  ') && !l.startsWith('    ')).map((l) => l.slice(2));
const want = items.map(itemLine);
check('the text: the same item lines in the same order', JSON.stringify(textLines.filter((l) => want.includes(l))) === JSON.stringify(want) && JSON.stringify(pageIds.map((x) => x[1])) === JSON.stringify(want));
check('the page: no script', !/<script/i.test(html));
const hrefs = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => un(m[1]));
check('the page: links only to the host or the store', hrefs.every((h) => /^https:\/\/github\.com\//.test(h) || h.startsWith('file:///')), hrefs.join(' '));
const lines = readRunLog(store, id).lines;
const saved = lines.filter((l) => l.event === 'report_saved' && l.partial === false).at(-1)?.seq;
const fin = lines.find((l) => l.event === 'run_finished')?.seq;
const notified = readJournal(store).events.filter((e) => e.type === 'notified' && e.event === 'run-ended' && e.seq > (fin ?? 0)).at(0)?.seq;
if (lines.some((l) => l.event === 'queue_started')) check('run_finished < report_saved < notified (seq)', fin < saved && saved < notified, `${fin} < ${saved} < ${notified}`);
else check('one-ticket run: report_saved after run_finished, nothing notified', fin < saved && notified === undefined, `${fin} < ${saved}`);
console.log(`run ${id}: ${model.needs_you.length} needs you, ${model.ready.length} ready, Next: ${model.next.line}`);
console.log(fails.length ? `FAILED: ${fails.join('; ')}` : 'ALL PASS');
process.exitCode = fails.length ? 1 : 0;
void readdirSync;
