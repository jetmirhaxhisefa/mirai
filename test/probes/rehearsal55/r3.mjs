// r3.mjs <work> <item> <label> -- <mirai args>: one R3 start refusal. Before and after `mirai <args>`
// (in a pty, run.py): the store's files hashed (trust.json and its lock aside: every command
// refreshes the trust root's record), the launches folder counted, the run lock's holder. Prints the
// output's tail, the exit and whether anything changed. The item's condition is set and put back by
// the caller (dockerdown.mjs, ghapi.mjs, …); this only measures.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
const [work, item, label, sep, ...args] = process.argv.slice(2);
if (sep !== '--') throw new Error('usage: r3.mjs <work> <item> <label> -- <mirai args>');
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const { openStore } = await import(`${WT}/src/store/home.js`);
const store = openStore({ cwd: join(work, 'repo'), env });
const SKIP = new Set(['trust.json', 'trust.lock']);
const files = (dir) => (existsSync(dir) ? readdirSync(dir).flatMap((n) => (SKIP.has(n) ? [] : statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)])) : []);
const snap = () => {
  const h = createHash('sha256');
  const list = files(store.dir).sort();
  const each = new Map();
  for (const f of list) {
    const b = readFileSync(f);
    h.update(f).update(b);
    each.set(f, createHash('sha256').update(b).digest('hex'));
  }
  return { hash: h.digest('hex'), n: list.length, each, launches: existsSync(join(dirname(store.dir), 'launches')) ? readdirSync(join(dirname(store.dir), 'launches')).length : 0 };
};
const journal = () => (existsSync(join(store.dir, 'journal.jsonl')) ? readFileSync(join(store.dir, 'journal.jsonl'), 'utf8').split('\n').filter(Boolean) : []);
const j0 = journal().length;
const before = snap();
const r = spawnSync('python3', [join(new URL('.', import.meta.url).pathname, 'run.py'), work, label, '--', ...args], { encoding: 'utf8', env: { ...process.env, TAILN: '25' } });
const after = snap();
const added = journal().slice(j0).map((l) => JSON.parse(l).type);
const same = before.hash === after.hash;
const diff = [...new Set([...before.each.keys(), ...after.each.keys()])].filter((f) => before.each.get(f) !== after.each.get(f)).map((f) => f.slice(store.dir.length + 1));
const onlyNight = !same && diff.every((f) => f === 'journal.jsonl' || f === 'seq') && added.length > 0 && added.every((t) => t === 'doctor_night');
const out = `${r.stdout}\n[R3 ${item}] store ${same ? 'unchanged' : onlyNight ? `unchanged but for doctorNight's own no-go line (${added.length} doctor_night, 47's record of the start)` : `CHANGED (${before.n} → ${after.n} files: ${diff.join(', ')})`}; launches ${before.launches} → ${after.launches}\n`;
appendFileSync(join(work, 'log', 'r3.txt'), `\n===== ${item} (${label}): mirai ${args.join(' ')}\n${out}`);
console.log(out);
