// quality.mjs <work> packets | app up|down | choices | check
//   packets   one folder per landed ticket (results/quality/<ticket>/) for the independent reader, with
//             quality/reader.md as its prompt, and results/quality/end-check/ for the whole feature
//   app up    the app at the epic's last commit, its own copy and compose project, on localhost:8180
//   app down  removes that copy's containers and data
//   choices   after every ticket's reading: all choices, reported or not, in one neutral list for two more
//             fresh readers (results/quality/choices-1/ and choices-2/, prompt quality/serious.md; rule C,
//             proposed). Again: new folders, and the old answers are gone, because the numbers change
//   check     the readers' verdicts and the end check: complete, with their proof files, and all done.
//             One wrong ticket fails the proof.
// The reader is a fresh agent the coordinator starts, one per ticket, that saw nothing of this proof.
// Each verdict that isn't "done" gets a second fresh reader, who isn't told the first one's result; the
// coordinator settles a disagreement by looking, never by majority.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HERE, openHome, ownerFile, WT } from './config.mjs';
import { choicesOf } from './finish.mjs';
import { criteriaOf, epicTip } from './shape.mjs';

// Pure: one ticket's verdict against its ticket. Returns { ok, wrong, open }.
export function judge(ticket, v, { high = false, has = () => true } = {}) {
  const open = [];
  if (!v || v.ticket !== ticket.id || !Array.isArray(v.criteria)) return { ok: false, wrong: [], open: [`${ticket.id}: no verdict in the form asked for`] };
  const wrong = [];
  for (const c of ticket.criteria) {
    const r = v.criteria.filter((x) => x.id === c.id);
    if (r.length !== 1) { open.push(`${c.id}: ${r.length ? 'two results' : 'no result'}`); continue; }
    const [x] = r;
    if (x.result === 'not-done') wrong.push(`${c.id}: ${x.saw}`);
    else if (x.result !== 'done') open.push(`${c.id}: ${x.result}`);
    else if (!x.proof?.length || !x.proof.every(has)) open.push(`${c.id}: done, but its proof file is missing`);
    else if ((x.tried_to_break?.length ?? 0) < (high ? 2 : 1)) open.push(`${c.id}: done, but nobody tried to break it`);
  }
  for (const p of v.problems ?? []) if (p.wrong) wrong.push(`${p.kind}: ${p.what} (${p.where})`);
  if (!wrong.length && !open.length && v.result !== 'done') open.push(`${ticket.id}: the verdict says ${v.result} but names no reason`);
  return { ok: !wrong.length && !open.length, wrong, open };
}
// Pure: the readers' list. Only the choice itself, in the order of its words: a reason, or the place in the
// list, would show which ones the builders reported.
export function neutralList(decided, unreported) {
  const words = (x) => ({ ticket: x.ticket, text: (typeof x.text === 'string' ? x.text : JSON.stringify(x.text)).replace(/\s+/g, ' ').trim() });
  const key = (x) => `${x.ticket} ${x.text}`;
  return choicesOf(decided.map(words), unreported.map(words)).sort((a, b) => (key(a) < key(b) ? -1 : 1)).map((x, i) => ({ k: `K${i + 1}`, ticket: x.ticket, text: x.text }));
}
export const listText = (list) => list.map((c) => `${c.k} (${c.ticket}): ${c.text}\n`).join('\n');
export const walksOf = (text) => [...text.matchAll(/^\| (W-\d+) \|/gm)].map((m) => m[1]);
export function judgeEnd(walks, v, { has = () => true } = {}) {
  const wrong = []; const open = [];
  for (const w of walks) {
    const r = (v?.walks ?? []).filter((x) => x.id === w);
    if (r.length !== 1 || !['pass', 'fail'].includes(r[0].result)) open.push(`${w}: no result`);
    else if (r[0].result === 'fail') wrong.push(`${w}: ${r[0].saw}`);
    else if (!r[0].proof?.length || !r[0].proof.every(has)) open.push(`${w}: passed, but its proof file is missing`);
  }
  return { ok: !wrong.length && !open.length, wrong, open };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const { work } = openHome(args);
  const root = join(work, 'repo');
  const q = join(work, 'results', 'quality');
  const read = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);
  const freeze = read(join(work, 'results', 'freeze.json'));
  const env = { PATH: '/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin', HOME: join(work, 'home'), GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...a) => { const r = spawnSync('/usr/bin/git', a, { cwd: root, env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }); if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`); return r.stdout; };
  const { storeOf } = await import('./world.mjs');
  const { readLogs } = await import('./count.mjs');
  const { journal } = readLogs((await storeOf(work)).store.dir);
  const merged = journal.filter((e) => e.type === 'mr_merged' && e.target === 'epic' && e.epic === freeze.epic);
  const tip = epicTip(journal, freeze.epic);
  const code = join(q, 'code');
  // Every choice as it is now, and the tickets whose reader hasn't listed the unreported ones.
  const choicesNow = async () => {
    const { decisionsOf } = await import(`${WT}/src/agent/decisions.js`);
    const { store } = await storeOf(work);
    const lists = merged.map((m) => ({ ticket: m.ticket, list: read(join(q, m.ticket, 'verdict.json'))?.unreported_choices }));
    return {
      list: neutralList(merged.flatMap(({ ticket }) => decisionsOf(store, ticket).map((d) => ({ ticket, text: d.choice }))), lists.flatMap(({ ticket, list }) => (Array.isArray(list) ? list.map((text) => ({ ticket, text })) : []))),
      open: lists.filter((l) => !Array.isArray(l.list)).map((l) => `${l.ticket}: its reader's list of unreported choices is missing`),
    };
  };
  const compose = (...a) => { const r = spawnSync('docker', ['compose', '-p', 'mirai-58j-quality', ...a], { cwd: code, stdio: 'inherit', env: { ...env, HOME: process.env.HOME } }); if (r.status !== 0) throw new Error(`docker compose ${a[0]} failed`); };
  if (args[1] === 'packets') {
    if (!tip) throw new Error('nothing landed');
    // Again after a later ticket landed: a fresh copy, its app and data gone first.
    if (existsSync(join(code, 'backend', '.env'))) compose('down', '-v');
    rmSync(code, { recursive: true, force: true });
    mkdirSync(code, { recursive: true });
    git('archive', '-o', join(q, 'code.tar'), tip);
    if (spawnSync('/usr/bin/tar', ['-xf', join(q, 'code.tar'), '-C', code]).status !== 0) throw new Error('tar failed');
    const dir = join(freeze.epic_path, '..');
    const { decisionLines } = await import(`${WT}/src/agent/decisions.js`);
    const { store } = await storeOf(work);
    const app = { address: 'http://localhost:8180', logins: ['demo@example.test', 'second@example.test', 'empty@example.test'], password: 'demo-password', note: 'These are public test logins. A request needs the XSRF cookie: GET /sanctum/csrf-cookie first, as the app does.' };
    for (const m of merged) {
      const f = join(q, m.ticket);
      mkdirSync(join(f, 'proof'), { recursive: true });
      if (!existsSync(join(f, 'code'))) symlinkSync(join('..', 'code'), join(f, 'code'));
      const text = git('show', `${tip}:${dir}/tickets/${m.ticket}.md`);
      const covers = new Set(/^covers_fr: \[(.*)\]$/m.exec(text)?.[1].split(',').map((x) => x.trim()).filter(Boolean));
      const prd = git('show', `${tip}:${dir}/prd.md`).split('\n');
      const req = []; let on = false;
      for (const l of prd) { const id = /^- ((?:N?FR|UJ|NG)-\d+):/.exec(l)?.[1]; if (id || /^#/.test(l)) on = covers.has(id); if (on) req.push(l); }
      writeFileSync(join(f, 'ticket.md'), text);
      writeFileSync(join(f, 'requirements.md'), `${req.join('\n')}\n`);
      writeFileSync(join(f, 'change.diff'), git('diff', `${m.merge_sha}^1`, m.merge_sha, '--', '.', ':!.mirai'));
      writeFileSync(join(f, 'decisions.md'), `${decisionLines(store, [m.ticket]).join('\n') || 'None reported.'}\n`);
      writeFileSync(join(f, 'app.json'), `${JSON.stringify(app, null, 2)}\n`);
      copyFileSync(join(HERE, 'quality', 'reader.md'), join(f, 'PROMPT.md'));
      writeFileSync(join(f, 'owner.md'), `${ownerFile('idea.md')}\n${ownerFile('answers.md')}`);
    }
    const e = join(q, 'end-check');
    mkdirSync(join(e, 'proof'), { recursive: true });
    writeFileSync(join(e, 'PROMPT.md'), ownerFile('end-check.md'));
    writeFileSync(join(e, 'app.json'), `${JSON.stringify(app, null, 2)}\n`);
    console.log(`${merged.length} packets in ${q}; the code of each: ${code} (commit ${tip})`);
  } else if (args[1] === 'app') {
    if (args[2] === 'down') compose('down', '-v');
    else {
      if (spawnSync('/bin/sh', ['scripts/make-env.sh'], { cwd: code, stdio: 'inherit' }).status !== 0) throw new Error('make-env.sh failed');
      compose('up', '-d', '--build', '--wait', '--wait-timeout', '900');
    }
  } else if (args[1] === 'choices') {
    const { list, open } = await choicesNow();
    if (!merged.length || open.length) throw new Error(open.join('; ') || 'nothing landed');
    const dir = join(freeze.epic_path, '..');
    for (const n of [1, 2]) {
      const f = join(q, `choices-${n}`);
      rmSync(f, { recursive: true, force: true });
      for (const d of ['tickets', 'requirements']) mkdirSync(join(f, d), { recursive: true });
      for (const t of freeze.tickets) writeFileSync(join(f, 'tickets', `${t.id}.md`), git('show', `${tip}:${dir}/tickets/${t.id}.md`));
      for (const m of merged) copyFileSync(join(q, m.ticket, 'requirements.md'), join(f, 'requirements', `${m.ticket}.md`));
      copyFileSync(join(q, merged[0].ticket, 'owner.md'), join(f, 'owner.md'));
      copyFileSync(join(HERE, 'quality', 'serious.md'), join(f, 'PROMPT.md'));
      writeFileSync(join(f, 'choices.md'), listText(list));
    }
    writeFileSync(join(q, 'choices.json'), `${JSON.stringify(list, null, 2)}\n`);
    console.log(`${list.length} choices of ${merged.length} tickets: one fresh reader each for ${join(q, 'choices-1')} and ${join(q, 'choices-2')}`);
  } else if (args[1] === 'check') {
    const has = (dir) => (p) => /^proof\/[\w. -]+$/.test(p) && existsSync(join(dir, p)) && statSync(join(dir, p)).size > 0;
    const out = { tip, tickets: {}, end: null };
    for (const m of merged) {
      const dir = join(q, m.ticket);
      out.tickets[m.ticket] = judge({ id: m.ticket, criteria: criteriaOf(readFileSync(join(dir, 'ticket.md'), 'utf8')) }, read(join(dir, 'verdict.json')), { high: freeze.tickets.find((t) => t.id === m.ticket)?.risk === 'high', has: has(dir) });
      out.tickets[m.ticket].unreported = read(join(dir, 'verdict.json'))?.unreported_choices ?? [];
    }
    // Rule C (proposed): counted in count.mjs. An answer that isn't JSON is no answer.
    const answer = (n) => { try { return read(join(q, `choices-${n}`, 'answer.json')); } catch { return null; } };
    const now = await choicesNow();
    out.choices = { given: read(join(q, 'choices.json')), current: now.list, answers: [answer(1), answer(2)], open: now.open };
    const e = join(q, 'end-check');
    out.end = judgeEnd(walksOf(readFileSync(join(e, 'PROMPT.md'), 'utf8')), read(join(e, 'verdict.json')), { has: has(e) });
    out.pass = merged.length > 0 && out.end.ok && Object.values(out.tickets).every((t) => t.ok);
    writeFileSync(join(work, 'results', 'quality.json'), `${JSON.stringify(out, null, 2)}\n`);
    for (const [t, r] of [...Object.entries(out.tickets), ['the whole feature', out.end]]) console.log(`${r.ok ? 'ok ' : 'NOT'} ${t}${r.wrong.length ? `; wrong: ${r.wrong.join(' | ')}` : ''}${r.open.length ? `; open: ${r.open.join(' | ')}` : ''}`);
    console.log(out.pass ? 'quality: PASS' : 'quality: FAIL');
    process.exitCode = out.pass ? 0 : 1;
  } else throw new Error('usage: quality.mjs <work> packets | app up|down | choices | check');
}
