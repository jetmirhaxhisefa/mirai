// run.mjs <work> [--max-turns 40] [--wait-hours 8] [--max-share 8] [--continue "<message>"] | --dry-run
//
// The rehearsal itself (spec "Done when" 2), after setup.mjs. A developer's Claude Code session in the
// probe repo (R7's session.mjs: the probe's own Claude Code config with MIRAI's server, the token
// from the probe home's copy, Sonnet) gets config.mjs BRIEF, then the harness types
// `/mirai run SAMPLE-E58`, the way Jet starts a run. From there the loop plays Jet:
//   - a terminal step the session names ("TERMINAL: mirai …", or MIRAI's run_in_your_terminal) that is
//     on 56d's allowed list runs in a pty with 56d's answers (approve the high-risk plan, a QA gate,
//     a baseline …); anything else stops the loop for Jet;
//   - a `/mirai run|resume|status|show|report …` the session asks you to type is typed as the next
//     message (Claude Code refuses /mirai from the model);
//   - a run the session started (an agent request) goes on in MIRAI's worker after the session's
//     process ends: the loop waits for it in the store, then tells the session to read it.
// The run's path: SAMPLE-581 (high risk) plan → waits for your plan approval → build → every review
// lens → QA → landed in r58h-epic/SAMPLE-E58; then SAMPLE-582 starts and its plan step is refused
// (ticket-changed: setup's forced edit). When the store shows both, the session is asked how the run
// ended (its words are kept: the why, the rule, the Next), then the harness types
// `/mirai report <run id>` in the session and runs `mirai report <run id>` in the terminal.
// If the run ends after SAMPLE-581 landed without starting SAMPLE-582, the harness types
// `/mirai run SAMPLE-582` once (recorded as `fallback`).
// Usage stop: the loop stops when the home's launches have used --max-share percent of the week (their
// measured limit_share), besides MIRAI's own [usage] reserve = 25 in the probe's config.
// Writes <work>/results/run.json; logs in <work>/log (session.txt redacted, one file per terminal step).
//
// --dry-run: the same loop with stand-ins (a scripted session, terminal, waits and store), no home,
// no token, no launch: prints each turn, so the flow and its stops can be read before a real run.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BRIEF, EPIC, FORCED, FORCED_CODE, HIGH, KIND, WT, answersFor, doneLine } from './config.mjs';
import { runningRequests, terminalSteps } from '../rehearsal-r7/lib.mjs';
import { listedSteps } from '../rehearsal-r7/dev.mjs';
import { terminalStep } from '../rehearsal56d/j1.mjs';

export const START = `/mirai run ${EPIC}`;
export const FALLBACK = `/mirai run ${FORCED}`;

// The `/mirai <command>` the session asks you to type (pure).
export function sessionAsk(reply) {
  const m = /`(\/mirai (?:run|resume|status|show|report)\b[^`\n]*)`/.exec(String(reply));
  return m ? m[1].trim() : null;
}

// Every text the session saw from its tools this turn (MIRAI's answers), and its reply (pure).
export function seenTexts(events) {
  const out = [];
  for (const e of events ?? []) {
    if (e?.type !== 'user') continue;
    for (const c of e.message?.content ?? []) {
      if (c?.type !== 'tool_result') continue;
      for (const t of typeof c.content === 'string' ? [c.content] : (c.content ?? []).filter((x) => x?.type === 'text').map((x) => x.text)) out.push(String(t));
    }
  }
  return out.join('\n');
}

// The store's facts the loop needs (pure, from journal events and run logs): HIGH landed; the run
// that ended refused at FORCED (its run_finished stop fields); the week's share the launches used.
export function storeFacts({ events = [], runs = [] }) {
  const landed = events.some((e) => e?.type === 'landed' && e.ticket === HIGH);
  let refusal = null;
  for (const r of runs) {
    const fin = r.lines.find((l) => l.event === 'run_finished');
    if (fin && typeof fin.stop_why === 'string' && (fin.stop_code === FORCED_CODE || fin.stop_why.includes(FORCED))) refusal = { run: r.id, code: fin.stop_code ?? null, why: fin.stop_why, next: fin.stop_next ?? null };
  }
  const share = Math.round(runs.flatMap((r) => r.lines).filter((l) => l.event === 'agent_run').reduce((s, l) => s + (typeof l.limit_share === 'number' ? l.limit_share : 0), 0) * 100) / 100;
  return { landed, refusal, share };
}

// The loop, with its effects injected: turn(message) → { events, reply, code, seconds, endedAt };
// terminal(argv, n) → { code, text }; wait(ids) → { id: { state, outcome } }; facts() → storeFacts.
export async function runLoop({ turn, terminal, wait, facts, maxTurns = 40, maxShare = 8, prior = null, message0 = null, say = () => {} }) {
  const res = prior ? { ...prior, needs_jet: [], continued: [...(prior.continued ?? []), { at: new Date().toISOString(), message: message0 }] } : { turns: [], terminal: [], needs_jet: [], waited: [], typed: [], phase: 'brief', refusal: null, session_run_end: null, session_report: null, cli_report: null, done: null, stopped_for: null };
  let message = message0 ?? BRIEF;
  for (let t = 0; t < maxTurns; t += 1) {
    const r = await turn(message);
    const seen = `${seenTexts(r.events)}\n${r.reply}`;
    res.turns.push({ phase: res.phase, message: message.slice(0, 120), seconds: r.seconds, ended_at: r.endedAt, code: r.code });
    say(`turn ${res.turns.length} (${res.phase}): ${message.slice(0, 70).replace(/\n/g, ' ')} → ${String(r.reply).split('\n')[0].slice(0, 110)}`);
    if (res.phase === 'brief') {
      res.phase = 'running';
      message = START;
      res.typed.push(START);
      continue;
    }
    if (res.phase === 'run-end') {
      // The session's own words on the refused run's end (its reply and what MIRAI's tools told it).
      res.session_run_end = seen;
      res.phase = 'report';
      message = `/mirai report ${res.refusal.run}`;
      res.typed.push(message);
      continue;
    }
    if (res.phase === 'report') {
      res.session_report = seen;
      const out = await terminal(['report', res.refusal.run], res.terminal.length + 1);
      res.terminal.push({ command: `mirai report ${res.refusal.run}`, code: out.code, by: 'harness', at: new Date().toISOString() });
      res.cli_report = out.text;
      res.phase = 'done';
      res.done = 'the refusal shown in the session and in mirai report';
      break;
    }
    const notes = [];
    const steps = [...terminalSteps(r.events), ...listedSteps(r.reply)].filter((s, i, a) => a.indexOf(s) === i);
    for (const s of steps) {
      const st = terminalStep(s);
      if (st.refused) {
        if (/placeholder/.test(st.refused)) notes.push(`Not run: "${s}" has a placeholder. Give the exact command as "TERMINAL: mirai …".`);
        else res.needs_jet.push(st.refused);
        continue;
      }
      const out = await terminal(st.argv, res.terminal.length + 1);
      res.terminal.push({ command: `mirai ${st.argv.join(' ')}`, code: out.code, at: new Date().toISOString() });
      say(`  terminal: mirai ${st.argv.join(' ')} → exit ${out.code}`);
      notes.push(`Terminal: mirai ${st.argv.join(' ')}\n${String(out.text).split('\n').slice(-30).join('\n')}`);
    }
    const ids = runningRequests(r.events).filter((id) => !res.waited.some((w) => w.request === id));
    if (ids.length) {
      const w = await wait(ids);
      for (const [id, v] of Object.entries(w)) {
        res.waited.push({ request: id, session_ended_at: r.endedAt, ...v });
        say(`  waited: ${id} → ${v.state}${v.outcome ? `, ${v.outcome}` : ''}`);
        notes.push(`MIRAI's request ${id} has ended: ${v.state}${v.outcome ? `, ${v.outcome}` : ''}. Ask mirai_status for it, then tell me how the run ended, in MIRAI's own words (each ticket's state; for a stop: its reason, its rule and its Next exactly as given), then go on.`);
      }
    }
    if (res.needs_jet.length) break;
    const f = await facts();
    res.share = f.share;
    if (f.share > maxShare) {
      res.stopped_for = `usage: the launches used ${f.share}% of the week (--max-share ${maxShare})`;
      break;
    }
    if (f.refusal && f.landed) {
      // The run ended refused at FORCED after HIGH landed: the session tells how it ended next.
      res.refusal = f.refusal;
      res.phase = 'run-end';
      message = notes.length ? notes.join('\n\n') : `The run ${f.refusal.run} has ended. Ask mirai_status, then tell me how it ended, in MIRAI's own words: each ticket's state, and for the stop its reason, its rule and its Next exactly as MIRAI gave them.`;
      continue;
    }
    const ask = !steps.length && !ids.length ? sessionAsk(r.reply) : null;
    if (ask && res.typed.filter((x) => x === ask).length < 5) {
      res.typed.push(ask);
      message = ask;
      continue;
    }
    // HIGH landed and the run ended without starting FORCED (the queue didn't pick it): you start it
    // yourself, once, as the next ticket of the epic; its plan step is then refused the same way.
    const idle = !steps.length && !ids.length;
    if (idle && f.landed && !f.refusal && !res.typed.includes(FALLBACK)) {
      res.typed.push(FALLBACK);
      res.fallback = true;
      message = FALLBACK;
      continue;
    }
    const done = doneLine(r.reply);
    if (done && idle) {
      res.done = `the session ended: ${done}`;
      break;
    }
    message = notes.length ? notes.join('\n\n') : `Go on with the next step. If MIRAI's run has ended and nothing is left for you, end with the ${'R58H-DONE'} line.`;
  }
  return res;
}

// The dry run's script: what a session, the terminal, the waits and the store answer, turn by turn.
function dryScript() {
  const req = (id) => ({ type: 'user', message: { content: [{ type: 'tool_result', content: JSON.stringify({ request: id, state: 'running' }) }] } });
  const term = (cmd) => ({ type: 'user', message: { content: [{ type: 'tool_result', content: JSON.stringify({ run_in_your_terminal: cmd }) }] } });
  const turns = [
    { reply: 'OK' },
    { reply: 'The run is going on in MIRAI\'s worker.', events: [req('q-20261222090000-aaaaaaaa')] },
    { reply: `${HIGH}'s plan waits for you (high risk).\nTERMINAL: mirai approve ${HIGH} --plan` },
    { reply: `Approved. Type \`/mirai run ${EPIC}\` to go on.` },
    { reply: 'The run is going on.', events: [req('q-20261222093000-bbbbbbbb')] },
    { reply: `stopped: plan of ${FORCED}: ${FORCED} on the integration branch isn't the file you approved (the rule: ${FORCED_CODE})\nNext: on the integration branch, read it and approve it as merged: mirai approve ${FORCED} --file …`, events: [term(`mirai approve ${FORCED} --file docs/mirai/team-roles/tickets/${FORCED}.md`)] },
    { reply: 'The report says: stopped … (the rule: ticket-changed) … Next: …' },
  ];
  let n = 0;
  let waits = 0;
  return {
    turn: async () => ({ events: [], code: 0, seconds: 1, endedAt: new Date().toISOString(), ...turns[Math.min(n++, turns.length - 1)] }),
    terminal: async (argv) => ({ code: argv[0] === 'approve' && argv.includes('--file') ? 4 : 0, text: `(stand-in) mirai ${argv.join(' ')}` }),
    wait: async (ids) => Object.fromEntries(ids.map((id) => [id, { state: 'done', outcome: ++waits === 1 ? 'waiting' : 'stopped' }])),
    facts: async () => (waits >= 2 ? { landed: true, refusal: { run: 'r-20261222-100000-1234', code: FORCED_CODE, why: `plan of ${FORCED}: …`, next: 'on the integration branch, read it and approve it as merged: …' }, share: 1.2 } : { landed: false, refusal: null, share: 0.4 }),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
  if (args.includes('--dry-run')) {
    const res = await runLoop({ ...dryScript(), maxTurns: 20, say: (l) => console.log(l) });
    console.log(`dry run: ${res.done ?? res.stopped_for ?? (res.needs_jet.length ? `needs Jet: ${res.needs_jet.join('; ')}` : 'not done')}; ${res.turns.length} turns, ${res.terminal.length} terminal steps, typed: ${res.typed.join(' | ')}`);
    console.log('(the stand-in session above lists the refusal\'s "mirai approve SAMPLE-582 --file …": the loop never runs it, the refusal is the end being tested)');
    process.exitCode = res.done ? 0 : 1;
  } else {
    const { probeHomes } = await import('../rehearsal-r7/token.mjs');
    const { readEnv } = await import('../rehearsal-r7/lib.mjs');
    const { waitRequests } = await import('../rehearsal-r7/dev.mjs');
    const { sessionTurn } = await import('../rehearsal-r7/session.mjs');
    const [work] = probeHomes(args.slice(0, 1));
    const meta = JSON.parse(readFileSync(join(work, 'r7.json'), 'utf8'));
    if (meta.kind !== KIND) throw new Error(`${work} isn't a 58h home (kind ${meta.kind})`);
    const env = readEnv(work);
    process.env.TMPDIR = env.TMPDIR;
    const { tokenPath } = await import(`${WT}/src/sign/token.js`);
    if (!existsSync(tokenPath(env))) throw new Error(`no token copy in ${work}: Jet runs token.mjs first`);
    const setup = existsSync(join(work, 'results', 'setup.json')) ? JSON.parse(readFileSync(join(work, 'results', 'setup.json'), 'utf8')).steps : {};
    const missing = ['verify-app', 'approve-map', 'commit-map', 'approve-high', 'approve-forced', 'forced-edit', 'baseline', 'session-server'].filter((s) => setup[s]?.code !== 0);
    if (missing.length) throw new Error(`setup.mjs isn't done: ${missing.join(', ')}`);
    const { openStore } = await import(`${WT}/src/store/home.js`);
    const { readJournal } = await import(`${WT}/src/store/journal.js`);
    const { readRunLog, runIds } = await import(`${WT}/src/store/run-log.js`);
    const store = () => openStore({ cwd: join(work, 'repo'), env });
    const idFile = 'session-run';
    const resPath = join(work, 'results', 'run.json');
    const cont = opt('--continue', null);
    if (cont === null && existsSync(join(work, idFile))) throw new Error(`${join(work, idFile)} exists: the run has a session already (--continue "<message>")`);
    const prior = cont !== null ? JSON.parse(readFileSync(resPath, 'utf8')) : null;
    const term = (argv, n) => {
      const label = `run-${String(n).padStart(2, '0')}-${argv[0]}`;
      const r = spawnSync('python3', [join(WT, 'test', 'probes', 'rehearsal-r7', 'term.py'), work, label, ...answersFor({ decide: 'm' }).flat(), '--', ...argv], { encoding: 'utf8', env: { ...process.env, TAILN: '60' }, maxBuffer: 64 * 1024 * 1024 });
      const m = /\[exit (-?\d+), \d+s, answers \d+\]\s*$/.exec(String(r.stdout ?? ''));
      const full = existsSync(join(work, 'log', `${label}.txt`)) ? readFileSync(join(work, 'log', `${label}.txt`), 'utf8') : String(r.stdout ?? '');
      return { code: m ? Number(m[1]) : -1, text: full };
    };
    const res = await runLoop({
      prior,
      message0: cont,
      maxTurns: Number(opt('--max-turns', 40)),
      maxShare: Number(opt('--max-share', 8)),
      turn: (m) => sessionTurn(work, m, { idFile }),
      terminal: async (argv, n) => term(argv, n),
      wait: (ids) => waitRequests(store().dir, ids, { hours: Number(opt('--wait-hours', 8)) }),
      facts: async () => {
        const s = store();
        return storeFacts({ events: readJournal(s).events, runs: runIds(s).map((id) => ({ id, lines: readRunLog(s, id).lines })) });
      },
      say: (l) => console.log(l),
    });
    mkdirSync(join(work, 'results'), { recursive: true });
    writeFileSync(resPath, `${JSON.stringify(res, null, 2)}\n`);
    console.log(`58h run: ${res.done ?? res.stopped_for ?? (res.needs_jet.length ? `needs Jet: ${res.needs_jet.join('; ')}` : 'not done within the turns')}; ${res.turns.length} turns, ${res.terminal.length} terminal steps, ${res.share ?? 0}% of the week`);
    process.exitCode = res.done ? 0 : 1;
  }
}
