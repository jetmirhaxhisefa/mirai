// jet.mjs trial|proof setup | approve | choices | what
//   Everything Jet does, in his own Terminal. It finds the one home by itself, so his commands never change.
//   setup    once per home: publishes the home's branch, logs gh in (a browser opens), copies the Claude token
//   approve  the approval that waits now, one of three: the page, MIRAI's own screen, his minutes
//   choices  at the end: each choice nobody had settled, keep or overturn
//   what     what waits for him now, and nothing else
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HERE, MODES, WT, openHome } from './config.mjs';
import { HOME_PREFIX } from '../rehearsal-r7/config.mjs';
import { STAGES, readApprovals, writeApprovals } from './approvals.mjs';
import { logAction } from './proc.mjs';

export function homeOf(name, names, base) {
  const kind = Object.values(MODES).find((m) => m.name === name)?.kind;
  if (!kind) throw new Error('usage: jet.mjs trial|proof setup | approve | choices | what');
  const found = names.filter((n) => n.startsWith(HOME_PREFIX[kind]));
  if (found.length !== 1) throw new Error(found.length ? `${found.length} homes for the ${name}: ${found.join(', ')}; the coordinator has to say which` : `there is no home for the ${name} yet: the coordinator makes it first`);
  return join(base, found[0]);
}
// His minutes: the wall clock without the agents that ran meanwhile (the last approval may start a reader).
export const ownMinutes = (start, end, agents) => Math.max(0, Math.round(((end - start) / 60_000 - agents) * 10) / 10);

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
  else if (what === 'what') console.log(a.waiting ? `approval ${a.waiting.stage} of 3 waits for you: ${STAGES[a.waiting.stage].name}` : 'nothing waits for you');
  else if (what === 'approve') {
    if (!a.waiting) { console.log('Nothing waits for you now.'); process.exit(0); }
    const w = a.waiting;
    const { createInterface } = await import('node:readline/promises');
    const say = async (q) => { const rl = createInterface({ input: process.stdin, output: process.stdout }); try { return (await rl.question(q)).trim(); } finally { rl.close(); } };
    const start = new Date();
    console.log(`${readFileSync(w.page, 'utf8')}\n(the same page: ${w.page})\n`);
    await say('Read it now. Press Enter when you are ready for MIRAI\'s screen: ');
    const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
    const r = spawnSync(join(work, 'bin', 'node'), [join(WT, 'bin', 'launch.js'), ...w.argv], { cwd: join(work, 'repo'), env, stdio: 'inherit' });
    const end = new Date();
    const { storeOf } = await import('./world.mjs');
    const { readLogs } = await import('./count.mjs');
    const agents = readLogs((await storeOf(work)).store.dir).runs.filter((l) => l.event === 'agent_run' && l.ts >= start.toISOString() && l.ts <= end.toISOString()).reduce((n, l) => n + (Number(l.minutes) || 0), 0);
    const measured = ownMinutes(start, end, agents);
    const typed = await say(`\nMeasured: ${measured} minutes. Your own number, if you broke off or read before (Enter: ${measured}): `);
    const own2 = Number(typed.replace(',', '.'));
    logAction(work, { kind: 'terminal', why: `approval ${w.stage}`, by: 'Jet', command: `mirai ${w.argv.join(' ')}`, start: start.toISOString(), end: end.toISOString(), code: r.status });
    // Kept, whatever he decided: the planning reads from MIRAI's own journal what it was.
    writeApprovals(work, { waiting: null, done: [...a.done, { stage: w.stage, id: w.id, argv: w.argv, start: start.toISOString(), end: end.toISOString(), code: r.status, agent_minutes: Math.round(agents * 10) / 10, minutes: { measured, own: typed === '' || !Number.isFinite(own2) ? measured : own2 } }] });
    console.log(r.status === 0 ? 'Written down. The planning goes on by itself.' : `MIRAI's screen ended with ${r.status}; the coordinator sees it and calls you again if it's needed.`);
  } else throw new Error('usage: jet.mjs trial|proof setup | approve | choices | what');
}
