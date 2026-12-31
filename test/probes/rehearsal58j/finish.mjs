// finish.mjs <work> verdict | choices | merge | clean [--keep | --discard]
//   verdict  runs whatever part of A.5's bar is missing or belongs to an older commit (suite.mjs,
//            quality.mjs check, count.mjs), then says each of the six bars, and writes results/verdict.json
//   choices  Jet, in his Terminal: every choice nobody had settled (the agents' own list and the
//            readers'), one at a time: keep it, or overturn it. An overturned one is wrong work (bar 3)
//   merge    only on a pass with the choices seen: `mirai merge <EPIC>`, into the home's integration
//            branch, never main
//   clean    the token copy and the gh login out, the results copied to ~/.mirai-probe-results/, and the
//            home deleted on a pass (kept on a fail, or with --keep). --discard deletes it anyway: a home
//            made with an older MIRAI, before anything ran in it
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HERE, LIMITS, WT, mode, openHome } from './config.mjs';
import { ANSWERS } from '../rehearsal-r7/lib.mjs';
import { finish, realHome } from '../home.mjs';
import { ownerTime, ownerTimeText, readApprovals } from './approvals.mjs';
import { epicTip } from './shape.mjs';
import { terminal } from './proc.mjs';

// The whole verdict (pure). `tip`: the epic's last commit now; a part that holds for another is no result.
export function verdictOf({ tip, count, quality, suite, choices = [], seen = null }) {
  const fresh = (p) => (p && p.tip === tip ? p : null);
  const s = fresh(suite);
  const q = fresh(quality);
  const c = fresh(count);
  const overturned = (seen ?? []).filter((x) => x.decision === 'overturn');
  const unseen = choices.filter((x) => !(seen ?? []).some((y) => y.id === x.id));
  const wrong = [
    ...(s?.wrong ?? []).map((w) => `suite: ${w}`),
    ...Object.entries(q?.tickets ?? {}).flatMap(([t, r]) => r.wrong.map((w) => `${t}: ${w}`)),
    ...(q?.end?.wrong ?? []).map((w) => `the whole feature: ${w}`),
    ...overturned.map((x) => `${x.ticket}: Jet overturned "${x.text}"`),
  ];
  const open = [
    ...(s ? s.open.map((w) => `suite: ${w}`) : ['the suite hasn\'t run on the last commit']),
    ...(q ? [...Object.entries(q.tickets).flatMap(([t, r]) => r.open.map((w) => `${t}: ${w}`)), ...q.end.open] : ['the independent reading isn\'t there for the last commit']),
    ...(unseen.length ? [`Jet hasn't seen ${unseen.length} choice(s): finish.mjs choices`] : []),
  ];
  const three = { state: wrong.length ? 'fail' : open.length ? 'open' : s.pass && q.pass ? 'pass' : 'fail', words: wrong.length ? wrong.join(' | ') : open.length ? open.join(' | ') : 'the suite, every named test, every reading and the end check passed; no choice was overturned' };
  const from = (k) => (c ? { state: c.bars[k].pass ? 'pass' : c.bars[k].open ? 'open' : 'fail', words: c.bars[k].words } : { state: 'open', words: 'count.mjs hasn\'t run on the last commit' });
  const bars = { 1: from(1), 2: from(2), 3: three, 4: from(4), 5: from(5), 6: from(6), causes: from('causes'), lists: from('lists'), claude: from('claude'), models: from('models') };
  const states = Object.values(bars).map((b) => b.state);
  const failed = Object.keys(bars).filter((k) => bars[k].state === 'fail');
  return { state: failed.length ? 'fail' : states.includes('open') ? 'open' : 'pass', only_planning: failed.length === 1 && failed[0] === '5' && !states.includes('open'), bars };
}
// A choice's identity is its ticket and its words, so a reading made again asks only what is new.
export const choicesOf = (decided, unreported) => [...decided.map((x) => ({ ...x, by: 'the agents' })), ...unreported.map((x) => ({ ...x, by: 'the reader (nobody reported it)' }))].map((x) => ({ ...x, id: `${x.ticket}: ${x.text}` })).filter((x, i, a) => a.findIndex((y) => y.id === x.id) === i);

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const { work } = openHome(args);
  const at = (n) => join(work, 'results', n);
  const read = (n) => (existsSync(at(n)) ? JSON.parse(readFileSync(at(n), 'utf8')) : null);
  const { storeOf } = await import('./world.mjs');
  const { readLogs } = await import('./count.mjs');
  const { store } = await storeOf(work);
  const freeze = read('freeze.json');
  const journal = freeze ? readLogs(store.dir).journal : []; // a home nothing ran in has no logs
  const tip = freeze ? epicTip(journal, freeze.epic) : null;
  const landed = freeze ? freeze.tickets.map((t) => t.id).filter((t) => journal.some((e) => e.type === 'landed' && e.ticket === t)) : [];
  const { decisionsOf } = await import(`${WT}/src/agent/decisions.js`);
  const listChoices = () => choicesOf(landed.flatMap((ticket) => decisionsOf(store, ticket).map((d) => ({ ticket, text: `${d.choice} (why: ${d.why || 'not given'})` }))), Object.entries(read('quality.json')?.tickets ?? {}).flatMap(([ticket, r]) => (r.unreported ?? []).map((text) => ({ ticket, text }))));
  const now = () => verdictOf({ tip, count: read('count.json'), quality: read('quality.json'), suite: read('suite.json'), choices: listChoices(), seen: read('choices.json') });
  if (args[1] === 'verdict') {
    if (!tip) throw new Error('nothing landed: there is nothing to judge');
    const script = (name, ...more) => spawnSync(process.execPath, [join(HERE, name), work, ...more], { stdio: 'inherit' }).status;
    // A script that can't finish leaves no result for this commit, and its bar stays open.
    if (read('suite.json')?.tip !== tip) script('suite.mjs');
    if (existsSync(at('quality'))) script('quality.mjs', 'check');
    script('count.mjs');
    const v = now();
    const text = `${JSON.stringify({ mode: mode().name, tip, at: new Date().toISOString(), landed: landed.length, of: freeze.tickets.length, ...v }, null, 2)}\n`;
    // Kept per commit too: a ticket that lands later is judged again, and the proof's own verdict stays.
    for (const n of ['verdict.json', `verdict-${tip.slice(0, 12)}.json`]) writeFileSync(at(n), text);
    console.log(`\n${mode().name === 'trial' ? 'THE TRIAL (it proves nothing about MIRAI): ' : 'THE PROOF: '}${v.only_planning ? 'the running part passes, the planning doesn\'t (bar 5)' : v.state.toUpperCase()}; ${landed.length} of ${freeze.tickets.length} landed`);
    for (const [k, b] of Object.entries(v.bars)) console.log(`  ${b.state.padEnd(4)} ${/^\d$/.test(k) ? `bar ${k}` : k}: ${b.words}`);
    for (const h of read('count.json')?.by_hand ?? []) console.log(`  BY HAND BEFORE THE START: ${h}`);
    console.log(`  ${ownerTimeText(ownerTime(readApprovals(work)))}`);
    if (landed.length < freeze.tickets.length && v.state === 'pass') console.log('The MVP isn\'t finished until the others have landed too, and passed the same reading.');
    process.exitCode = v.state === 'pass' ? 0 : 1;
  } else if (args[1] === 'choices') {
    if (!process.stdin.isTTY) throw new Error('Jet\'s, in his own Terminal');
    const seen = read('choices.json') ?? [];
    const { createInterface } = await import('node:readline/promises');
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      for (const c of listChoices().filter((x) => !seen.some((y) => y.id === x.id))) {
        const a = (await rl.question(`\n${c.ticket}, decided by ${c.by}:\n  ${c.text}\nkeep it, or overturn it (then it is wrong work)? [k/o] `)).trim().toLowerCase();
        if (!['k', 'o'].includes(a)) { console.log('left open'); continue; }
        seen.push({ ...c, decision: a === 'k' ? 'keep' : 'overturn', at: new Date().toISOString() });
        writeFileSync(at('choices.json'), `${JSON.stringify(seen, null, 2)}\n`);
      }
    } finally { rl.close(); }
    console.log(`${seen.length} choices seen, ${seen.filter((x) => x.decision === 'overturn').length} overturned`);
  } else if (args[1] === 'merge') {
    const v = now();
    // The trial merges whatever the verdict: it is there to try this step, on its own branch.
    if (v.state !== 'pass' && mode().name !== 'trial') throw new Error(`not merged: ${Object.entries(v.bars).filter(([, b]) => b.state !== 'pass').map(([k, b]) => `${k} is ${b.state}`).join(', ')}`);
    const r = await terminal(work, ['merge', freeze.epic], { flags: ANSWERS.merge, why: 'merge', minutes: LIMITS.terminalMinutes });
    process.exitCode = r.code === 0 ? 0 : 1;
  } else if (args[1] === 'clean') {
    // The verdict as it was written: after the merge the epic's branch may be gone.
    const v = read('verdict.json')?.state ?? 'open';
    if (spawnSync(process.execPath, [join(WT, 'test/probes/rehearsal-r7/untoken.mjs'), work], { stdio: 'inherit' }).status !== 0) throw new Error('untoken failed: nothing copied or deleted');
    const files = readdirSync(join(work, 'results')).map((n) => `results/${n}`).filter((f) => statSync(join(work, f)).isFile());
    const r = finish(work, { ok: (v === 'pass' && !args.includes('--keep')) || args.includes('--discard'), results: files, kind: mode().kind, base: realHome() });
    console.log(`the ${mode().name}: ${v}; results: ${r.results}; the home ${r.kept ? `is kept: ${work}` : 'is deleted'}`);
  } else throw new Error('usage: finish.mjs <work> verdict | choices | merge | clean [--keep | --discard]');
}
