// checks.mjs <work> [--no-finish]: R2's pass conditions (spec A.4) from its probe home, the launches
// it used and their share of the week. Writes <work>/results/r2-checks.json and prints it. On a pass
// it finishes the home (57-54): the results copied to ~/.mirai-probe-results/u57-r2/<stamp>/, then
// the home deleted (run untoken.mjs first: it refuses to finish while a token copy or gh login is
// still in the home). On a failure the home is kept and its path printed.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GOLDEN, TICKETS, WT } from './config.mjs';
import { finish } from '../home.mjs';

// R2's checks over the judged report, the journal's judged lines, the run logs and the slots (pure; tested).
export function r2Checks({ report, events, lines, slots, logs }) {
  const out = [];
  const add = (name, ok, detail = '') => out.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 800) });
  const A = slots.A ?? {};
  const B = slots.B ?? {};
  // B2, when B parked on a wrong premise: the ticket that must merge and be listed by the inbox.
  const M = slots.B2 ?? B;
  const row = (k) => report.tickets.find((t) => t.ticket === k) ?? null;
  // F191, watched: A's QA runs. If round 1 never opened a screen, the re-run fired and nothing parked.
  const qa = events.filter((e) => e.type === 'qa_run' && e.ticket === A.key);
  const shaped = qa.filter((e) => e.no_screen_evidence === true);
  const parkedQa = events.some((e) => e.type === 'status_written' && e.ticket === A.key && e.park_reason === 'qa-blocked');
  const rerun = lines.some((l) => l.event === 'stop_escalated' && l.ticket === A.key && l.code === 'qa-no-screen-evidence' && l.level === 'fresh');
  add('A (F191, watched): QA never-opened-a-screen re-ran by itself and nothing parked, or the shape didn\'t show', shaped.length ? rerun && !parkedQa : !parkedQa, `${qa.length} QA runs; shaped ${shaped.length}; re-run ${rerun}; qa-blocked park ${parkedQa}`);
  add('A (F193): review-mr → m after the owner\'s edit refused, naming both ways on, no review-mr loop', A.hand_edit?.ok && A.edited_refusal && A.edited_refusal.code !== 0 && A.edited_refusal.both_ways && (A.terminal ?? []).filter((t) => /^mirai review-mr /.test(t.command)).length === 1, JSON.stringify({ edit: A.hand_edit, refusal: A.edited_refusal }));
  add('A: merged on GitHub by the harness', A.host_merge?.ok, JSON.stringify(A.host_merge));
  const times = events.filter((e) => e.type === 'judged_time' && e.ticket === A.key);
  const edits = events.filter((e) => e.type === 'judged_edit' && e.ticket === A.key);
  add('A: the next command asked the minutes, then why (one judged_time at next-command, one edit reason)', times.length === 1 && times[0].asked === 'next-command' && edits.length === 1 && logs.questions.some((q) => /MIRAI's estimate: \d+/.test(q)), JSON.stringify({ times: times.map((t) => t.asked), edits: edits.length }));
  const a = row(A.key);
  add('metrics --judged: A fails "edited" with its reason', a?.result === 'fail' && a?.m1 === 'edited' && Boolean(a?.edit), JSON.stringify(a ? { result: a.result, why: a.why, m1: a.m1, edit: a.edit } : null));
  add('B (F192): its session\'s first command was refused for A\'s minutes, naming the command to run again', (B.run_again ?? []).length > 0 && (B.run_again[0]?.turn ?? 99) <= 2, JSON.stringify(B.run_again ?? null));
  // interview.md is the session's own record (the mirai-interview skill writes it): not hand work.
  const hand = [...(A.hand_work ?? []), ...(B.hand_work ?? []), ...(slots.B2?.hand_work ?? [])].filter((x) => !/interview\.md$/.test(x));
  add('B (F192): no ticket file written by hand, no git push (A and B)', hand.length === 0, hand.join('; '));
  add('B (F190): the inbox listed B for approval with its approve command', logs.inbox.some((t) => M.key && new RegExp(`${M.key}[\\s\\S]{0,400}(approve|waits for your approval)`).test(t)), `${logs.inbox.length} inbox outputs`);
  const b = row(M.key);
  add(`B merges${slots.B2 ? ' (B2, after B parked)' : ''}`, b?.merged === true, JSON.stringify(b ? { result: b.result, why: b.why } : null));
  const steps = ['A', 'B', 'B2'].flatMap((s) => (slots[s]?.terminal ?? []).map((x) => ({ ...x, slot: s })));
  const gaps = steps.filter((s) => s.by !== 'harness' && !GOLDEN.includes(String(s.command).replace(/^mirai\s+/, '').split(/\s+/)[0]) && !s.named && !/^mirai judge --time /.test(s.command));
  const jet = [...(A.needs_jet ?? []), ...(B.needs_jet ?? []), ...(slots.B2?.needs_jet ?? [])];
  add('0 interventions and 0 golden-path gaps', gaps.length === 0 && jet.length === 0, `gaps ${gaps.map((g) => `${g.slot} ${g.command}`).join('; ') || 'none'}; needs Jet: ${jet.join('; ') || 'none'}`);
  const dis = lines.filter((l) => l.event === 'phase_disagree');
  add('the shadow: 0 unexplained phase_disagree', dis.every((d) => d.known), `${dis.length} in all, ${dis.filter((d) => !d.known).length} unexplained`);
  return out;
}

// The launches R2 used and their share of the week (each launch's measured limit share, in percent).
export function usageOf(lines) {
  const runs = lines.filter((l) => l.event === 'agent_run');
  return { launches: runs.length, limit_share: Math.round(runs.reduce((s, l) => s + (typeof l.limit_share === 'number' ? l.limit_share : 0), 0) * 10) / 10, unmeasured: runs.filter((l) => l.limit_share_source === 'unknown').length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { probeHomes } = await import('../rehearsal-r7/token.mjs');
  const { readEnv } = await import('../rehearsal-r7/lib.mjs');
  const [work] = probeHomes(process.argv.slice(2, 3));
  const env = readEnv(work);
  process.env.TMPDIR = env.TMPDIR;
  const slots = Object.fromEntries(TICKETS.map((t) => [t.slot, existsSync(join(work, 'results', `r2-${t.slot}.json`)) ? JSON.parse(readFileSync(join(work, 'results', `r2-${t.slot}.json`), 'utf8')) : null]));
  const logDir = join(work, 'log');
  const logs = existsSync(logDir) ? readdirSync(logDir).filter((f) => /^r2(A|B|B2)-/.test(f) && f.endsWith('.txt')).sort() : [];
  const text = (f) => readFileSync(join(logDir, f), 'utf8');
  const session = existsSync(join(logDir, 'session.txt')) ? text('session.txt') : '';
  const all = session + logs.map(text).join('\n');
  for (const s of Object.values(slots)) for (const x of s?.terminal ?? []) x.named = all.includes(x.command);
  const r = spawnSync(join(work, 'bin', 'node'), [join(WT, 'bin', 'launch.js'), 'metrics', '--judged', '--json'], { cwd: join(work, 'repo'), env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const report = JSON.parse(r.stdout);
  const { openStore } = await import(`${WT}/src/store/home.js`);
  const { readJournal } = await import(`${WT}/src/store/journal.js`);
  const store = openStore({ cwd: join(work, 'repo'), env });
  const events = readJournal(store).events;
  const runDir = join(store.dir, 'runs');
  const lines = existsSync(runDir) ? readdirSync(runDir).filter((f) => f.endsWith('.jsonl')).flatMap((f) => readFileSync(join(runDir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))) : [];
  const questions = logs.flatMap((f) => text(f).split('\n').filter((l) => /your hands-on minutes/.test(l)));
  const inbox = logs.filter((f) => /-inbox\.txt$/.test(f)).map(text);
  const res = { at: new Date().toISOString(), usage: usageOf(lines), report_totals: report.totals, tickets: report.tickets, checks: r2Checks({ report, events, lines, slots, logs: { questions, inbox } }) };
  res.pass = res.checks.every((c) => c.ok);
  writeFileSync(join(work, 'results', 'r2-checks.json'), `${JSON.stringify(res, null, 2)}\n`);
  console.log(JSON.stringify({ usage: res.usage, checks: res.checks }, null, 2));
  const { tokenPath } = await import(`${WT}/src/sign/token.js`);
  const tokened = existsSync(tokenPath(env)) || existsSync(join(env.HOME, '.config', 'gh', 'hosts.yml'));
  if (!process.argv.includes('--no-finish')) {
    if (res.pass && tokened) console.log(`not finished: run untoken.mjs first (a token copy or gh login is still in ${work})`);
    else finish(work, { ok: res.pass, results: ['results/r2-checks.json', 'results/r2-A.json', 'results/r2-B.json', 'results/r2-B2.json', 'log/commands.tsv'] });
  }
  process.exitCode = res.pass ? 0 : 1;
}
