// jet.mjs trial|proof setup | approve | choices | what
//   Everything Jet does, in his own Terminal. It finds the one home by itself, so his commands never change.
//   setup    once per home: publishes the home's branch, logs gh in (a browser opens), copies the Claude token
//   approve  what waits now: MIRAI's open decisions, one at a time, then the approval (one of three): the page,
//            MIRAI's own screen, his minutes
//   choices  at the end: each choice nobody had settled, keep or overturn
//   what     what waits for him now, and nothing else
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HERE, LIMITS, MODES, WT, openHome } from './config.mjs';
import { HOME_PREFIX } from '../rehearsal-r7/config.mjs';
import { STAGES, readApprovals, writeApprovals } from './approvals.mjs';
import { outcomeOf, understand } from './decisions.mjs';
import { logAction, sleep } from './proc.mjs';

export function homeOf(name, names, base) {
  const kind = Object.values(MODES).find((m) => m.name === name)?.kind;
  if (!kind) throw new Error('usage: jet.mjs trial|proof setup | approve | choices | what');
  const found = names.filter((n) => n.startsWith(HOME_PREFIX[kind]));
  if (found.length !== 1) throw new Error(found.length ? `${found.length} homes for the ${name}: ${found.join(', ')}; the coordinator has to say which` : `there is no home for the ${name} yet: the coordinator makes it first`);
  return join(base, found[0]);
}
// His minutes: the wall clock without the agents that ran meanwhile (the last approval may start a reader).
export const ownMinutes = (start, end, agents) => Math.max(0, Math.round(((end - start) / 60_000 - agents) * 10) / 10);

// The decisions put to him, one at a time: { id: { words, expect, reason? } }. `say(question)` returns a line.
export async function askDecisions({ items, change = false, say, print }) {
  for (;;) {
    const answers = {};
    for (const [n, i] of items.entries()) {
      const key = (k) => (k.length > 1 ? k : k.toUpperCase());
      print(`\n${n + 1} of ${items.length} · ${i.id}: ${i.question}${i.path ? `\n   (${i.path})` : ''}`);
      for (const o of i.options) print(`   ${key(o.key)}. ${o.text}${o.key === i.recommended ? ' (recommended)' : ''}${(o.lines ?? []).map((l) => `\n        ${l}`).join('')}`);
      const enter = change && i.now ? i.now.pick : i.recommended;
      if (change && i.now) print(`   Now: ${key(i.now.pick)}${i.now.left ? ' (left to MIRAI)' : ''}`);
      const typed = await say(`Your answer (${i.options.map((o) => key(o.key)).join(' / ')}, or your own words; Enter = ${key(enter)}): `);
      let a = understand(i, typed, { enter });
      // Kept as it is, an ADR's no needs no second reason.
      if (a.reason === true && change && typed === '' && i.now?.pick === 'no') a = { words: 'no', expect: 'no' };
      while (a.ask) { const more = await say(a.ask); a = a.reason ? understand(i, 'no', { reason: more.slice(0, 480) }) : understand(i, more, { enter }); }
      answers[i.id] = a;
    }
    print(`\nYour answers:\n${items.map((i) => `   ${i.id}: ${answers[i.id].words}${answers[i.id].expect ? ` (${i.options.find((o) => o.key === answers[i.id].expect).text})` : ''}`).join('\n')}`);
    if (!/^n/i.test(await say('Send them? (Enter = yes, n = ask me again): '))) return answers;
  }
}
// Whether what follows his answers takes too long to wait for: the ticket set is written and read again (up to
// half an hour), or the architect changes the design.
export const longAfter = (w, answers) => w.stage === 3 || w.items.some((i) => answers[i.id].expect && answers[i.id].expect !== i.writtenFor);

if (import.meta.url === `file://${process.argv[1]}`) {
  // He sees one sentence, never a stack.
  process.on('uncaughtException', (err) => { console.error(`\n${err.message}`); process.exit(1); });
  const [name, what] = process.argv.slice(2);
  const { work } = openHome([homeOf(name, readdirSync(process.env.HOME), process.env.HOME)]);
  const own = (script, ...more) => { const r = spawnSync(process.execPath, [script, work, ...more], { stdio: 'inherit' }); if (r.status !== 0) throw new Error(`${script.split('/').at(-1)} ended with ${r.status}: tell the coordinator`); };
  const a = readApprovals(work);
  if (what !== 'what' && !process.stdin.isTTY) throw new Error('this is Jet\'s, in his own Terminal');
  if (what === 'setup') {
    const meta = JSON.parse(readFileSync(join(work, 'r7.json'), 'utf8'));
    if (typeof meta.published !== 'string') own(join(WT, 'test/probes/rehearsal-r7/publish.mjs'));
    own(join(WT, 'test/probes/rehearsal-r7/ghlogin.mjs'));
    own(join(WT, 'test/probes/rehearsal-r7/token.mjs'));
    console.log('\nDone. Nothing more for you until the first approval.');
  } else if (what === 'choices') own(join(HERE, 'finish.mjs'), 'choices');
  else if (what === 'what') console.log(a.waiting ? `${a.waiting.kind === 'decisions' ? `${a.waiting.items.length} decision(s) before approval` : 'approval'} ${a.waiting.stage} of 3 waits for you: ${STAGES[a.waiting.stage].name}` : 'nothing waits for you');
  else if (what === 'approve') {
    if (!a.waiting) { console.log('Nothing waits for you now.'); process.exit(0); }
    const { createInterface } = await import('node:readline/promises');
    const say = async (q) => { const rl = createInterface({ input: process.stdin, output: process.stdout }); try { return (await rl.question(q)).trim(); } finally { rl.close(); } };
    const { storeOf } = await import('./world.mjs');
    const finish = async (w, start, agents, more) => {
      const end = new Date();
      const measured = ownMinutes(start, end, agents);
      const typed = await say(`\nMeasured: ${measured} minutes. Your own number, if you broke off or read before (Enter: ${measured}): `);
      const own2 = Number(typed.replace(',', '.'));
      writeApprovals(work, { waiting: null, done: [...readApprovals(work).done, { stage: w.stage, id: w.id, kind: w.kind, start: start.toISOString(), end: end.toISOString(), agent_minutes: Math.round(agents * 10) / 10, minutes: { measured, own: typed === '' || !Number.isFinite(own2) ? measured : own2 }, ...more }] });
    };
    for (let w = a.waiting; w;) {
      const start = new Date();
      console.log(`${readFileSync(w.page, 'utf8')}\n(the same page: ${w.page})\n`);
      if (w.kind === 'decisions') {
        await say(w.change ? 'Press Enter to go through your answers: ' : 'Read it now. Press Enter when you are ready to decide: ');
        const answers = await askDecisions({ items: w.items, change: w.change, say, print: console.log });
        await finish(w, start, 0, { answers });
        if (longAfter(w, answers)) { console.log('Sent. MIRAI now works your answers in and has the result read; that can take half an hour or more. You are done for now: the coordinator calls you for the signature.'); break; }
        console.log('Sent. MIRAI writes them down.');
      } else {
        await say('Read it now. Press Enter when you are ready for MIRAI\'s screen: ');
        const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
        const r = spawnSync(join(work, 'bin', 'node'), [join(WT, 'bin', 'launch.js'), ...w.argv], { cwd: join(work, 'repo'), env, stdio: 'inherit' });
        const end = new Date().toISOString();
        const { store } = await storeOf(work);
        const { readLogs } = await import('./count.mjs');
        const { readJournal } = await import(`${WT}/src/store/journal.js`);
        const agents = (existsSync(join(store.dir, 'runs')) ? readLogs(store.dir).runs : []).filter((l) => l.event === 'agent_run' && l.ts >= start.toISOString() && l.ts <= end).reduce((n, l) => n + (Number(l.minutes) || 0), 0);
        const o = outcomeOf(readJournal(store).events, w.doc, start.toISOString());
        logAction(work, { kind: 'terminal', why: `approval ${w.stage}`, by: 'Jet', command: `mirai ${w.argv.join(' ')}`, start: start.toISOString(), end, code: r.status });
        await finish(w, start, agents, { argv: w.argv, code: r.status, ...o });
        if (o.decision || o.notes) { console.log('Written down. The planning goes on by itself.'); break; }
        console.log('Nothing was signed.');
      }
      // The next visit often waits a moment later: the same command goes on with it.
      console.log(`Wait here: what comes next opens by itself, within ${LIMITS.jetWaitMinutes} minutes. (Closing this window loses nothing.)`);
      const id = w.id;
      w = null;
      for (let i = 0; i < LIMITS.jetWaitMinutes * 20 && !w; i += 1) { await sleep(3000); const n = readApprovals(work).waiting; if (n && n.id !== id) w = n; }
      if (!w) console.log('It takes longer. You are done for now: the coordinator calls you when it is your turn.');
    }
  } else throw new Error('usage: jet.mjs trial|proof setup | approve | choices | what');
}
