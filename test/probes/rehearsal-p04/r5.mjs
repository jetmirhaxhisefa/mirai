// r5.mjs <work> [--max-turns 40] [--wait-hours 6] [--continue "<message>"]: R5 (spec A.8), one real
// sample-app ticket, headless, to a PR on GitHub, with no help. From unit 57's R2 loop (r2.mjs):
// an author session in the probe repo (R7's session.mjs: Sonnet, the probe's own Claude Code config,
// the token on fd 3) is told only config.mjs BRIEF. It writes the ticket with /mirai ticket and runs
// it; the loop plays you in the terminal (R7's term.py with 56d's answers): every command the
// session names ("TERMINAL: mirai …" or MIRAI's run_in_your_terminal) that is on config.mjs ALLOWED
// runs in the pty; anything else stops the loop for Jet. A run the session started is waited for in
// the store. The loop ends at "P04-DONE: …", when the ticket's PR is open on GitHub, at a step for
// Jet, or at --max-turns. Nothing is reviewed or merged. Writes <work>/results/r5.json; logs in log/.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { answersFor } from '../rehearsal56d/config.mjs';
import { runningRequests, terminalSteps } from '../rehearsal-r7/lib.mjs';
import { listedSteps, waitRequests } from '../rehearsal-r7/dev.mjs';
import { handWork, sessionAsk } from '../rehearsal57/r2.mjs';
import { BRIEF, doneLine, R1_KEY, R5, SAMPLE_REPO, terminalStep, WT } from './config.mjs';
import { gate, gh, ghLoggedIn, p04Home, readEnv, readWeekly, storeOf, term } from './lib.mjs';

const args = process.argv.slice(2);
const work = p04Home(args[0]);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const env = readEnv(work);
process.env.TMPDIR = env.TMPDIR;
if (!ghLoggedIn(env)) throw new Error(`gh isn't logged in for ${work}: Jet runs ghtoken.mjs first`);
const resPath = join(work, 'results', 'r5.json');
const cont = opt('--continue', null);
if (cont === null && existsSync(join(work, 'session-r5'))) throw new Error('R5 has a session already: continue it with --continue "<message>"');
const u = cont === null ? await gate(work, 'r5') : await readWeekly(work, 'R5 continued');
const { readJournal } = await import(`${WT}/src/store/journal.js`);
const { sessionTurn } = await import('../rehearsal-r7/session.mjs');
const events = async () => readJournal(await storeOf(work)).events;
const keysIn = (evs) => [...new Set(evs.flatMap((e) => [e.ticket, e.item]).filter((k) => /^SAMPLE-\d+$/.test(String(k ?? ''))))];
const res = cont !== null ? JSON.parse(readFileSync(resPath, 'utf8')) : { line: R5.line, key: null, before: [...keysIn(await events()), R1_KEY], turns: [], terminal: [], hand_work: [], needs_jet: [], waited: [], typed: [], pr: null, done: null, weekly_before: u.now };
const save = () => writeFileSync(resPath, `${JSON.stringify(res, null, 2)}\n`);
const ans = () => answersFor({ minutes: res.key ? { [res.key]: R5.minutes } : {} });
const pty = (label, argv) => term(work, `r5-${String(res.terminal.length + 1).padStart(2, '0')}-${label}`, argv, [...(argv[0] === 'session-server' ? [['--env', `CLAUDE_CONFIG_DIR=${join(work, 'claude-config')}`]] : []), ...ans()]);
const findKey = async () => {
  if (res.key) return;
  const fresh = keysIn(await events()).filter((k) => !res.before.includes(k));
  if (fresh.length) res.key = fresh[0];
};
const openPr = () => {
  if (!res.key) return null;
  const r = gh(env, ['pr', 'list', '--repo', SAMPLE_REPO, '--state', 'open', '--limit', '50', '--json', 'number,url,headRefName,baseRefName,state']);
  return r.code === 0 ? (JSON.parse(r.out).find((p) => p.headRefName.startsWith(`mirai/${res.key}-`)) ?? null) : null;
};

// The session's MIRAI server in the probe's own Claude Code config, as doctor's to-do says.
const cfg = join(work, 'claude-config', '.claude.json');
const served = () => existsSync(cfg) && Boolean(JSON.parse(readFileSync(cfg, 'utf8')).projects?.[join(work, 'repo')]?.mcpServers?.mirai);
if (!served()) {
  const out = pty('session-server', ['session-server', 'install']);
  res.terminal.push({ command: 'mirai session-server install', code: out.code, by: 'harness', at: new Date().toISOString() });
  if (!served()) {
    res.needs_jet.push(`mirai session-server install left no mirai server in the probe's Claude Code config (exit ${out.code}): ${out.text.split('\n').filter(Boolean).slice(-4).join(' | ')}`);
    save();
    console.log(`R5: needs Jet: ${res.needs_jet.at(-1)}`);
    process.exit(1);
  }
}
let message = cont ?? BRIEF();
const maxTurns = Number(opt('--max-turns', 40));
for (let t = 0; t < maxTurns; t += 1) {
  const r = await sessionTurn(work, message, { idFile: 'session-r5' });
  res.turns.push({ seconds: r.seconds, ended_at: r.endedAt, code: r.code });
  res.hand_work.push(...handWork(r.events));
  await findKey();
  const notes = [];
  const steps = [...terminalSteps(r.events), ...listedSteps(r.reply)].filter((s, i, a) => a.indexOf(s) === i);
  for (const s of steps) {
    const st = terminalStep(s);
    if (st.refused) {
      if (/placeholder/.test(st.refused)) notes.push(`Not run: "${s}" has a placeholder. Give the exact command as "TERMINAL: mirai …".`);
      else res.needs_jet.push(st.refused);
      continue;
    }
    const stranger = st.argv.find((a) => /^SAMPLE-\d+$/.test(a) && a !== res.key && a !== R1_KEY);
    if (stranger && res.key) {
      res.needs_jet.push(`needs Jet (a ticket that isn't ${res.key}): mirai ${st.argv.join(' ')}`);
      continue;
    }
    const out = pty(st.argv[0], st.argv);
    res.terminal.push({ command: `mirai ${st.argv.join(' ')}`, code: out.code, at: new Date().toISOString() });
    notes.push(`Terminal: mirai ${st.argv.join(' ')}\n${out.text.split('\n').slice(-30).join('\n')}`);
    await findKey();
  }
  const ids = runningRequests(r.events).filter((id) => !res.waited.some((w) => w.request === id));
  if (ids.length) {
    const w = await waitRequests((await storeOf(work)).dir, ids, { hours: Number(opt('--wait-hours', 6)) });
    for (const [id, v] of Object.entries(w)) {
      res.waited.push({ request: id, session_ended_at: r.endedAt, ...v });
      notes.push(`MIRAI's request ${id} has ended: ${v.state}${v.outcome ? `, ${v.outcome}` : ''}. Ask mirai_status for it, then go on.`);
    }
  }
  await findKey();
  const pr = openPr();
  if (pr) {
    res.pr = pr;
    res.done = `pr ${pr.url}`;
    save();
    break;
  }
  save();
  if (res.needs_jet.length) break;
  const ask = !steps.length && !ids.length ? sessionAsk(r.reply) : null;
  if (ask && res.typed.filter((x) => x === ask).length < 3) {
    res.typed.push(ask);
    message = ask;
    continue;
  }
  const d = doneLine(r.reply);
  if (d && !steps.length && !ids.length) {
    res.done = d;
    break;
  }
  message = notes.length ? notes.join('\n\n') : 'Go on with the next step. If MIRAI has opened the pull request, or nothing is left for this ticket, end with the P04-DONE line.';
}
res.weekly_after = (await readWeekly(work, 'after R5')).now;
save();
console.log(`R5 (${res.key ?? 'no key'}): ${res.done ?? (res.needs_jet.length ? `needs Jet: ${res.needs_jet.join('; ')}` : 'not done within the turns')}; ${res.turns.length} turns, ${res.terminal.length} terminal steps; week ${res.weekly_before} -> ${res.weekly_after}`);
console.log('Next: node test/probes/rehearsal-p04/finish.mjs <work> (it checks R5 and writes the results)');
process.exitCode = res.pr ? 0 : 1;
