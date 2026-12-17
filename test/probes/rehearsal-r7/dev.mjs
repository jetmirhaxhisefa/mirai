// dev.mjs <work> <feature 1|2|3> [--max-turns 30] [--wait-hours 10]: one R7 feature, end to end, as a
// new developer would take it through MIRAI (unit 55's R7, trimmed to 3 features).
//
// The developer is a fresh Claude Code session in the probe repo (session.mjs; its own session per
// feature), told only DEVELOPER_BRIEF, the feature's shape (config.mjs FEATURES) and the request the
// no-context agent wrote (requests/requests.md). It talks to MIRAI through /mirai. The loop plays the
// developer's terminal: each command MIRAI says needs the terminal (run_in_your_terminal) or the
// session lists as "TERMINAL: mirai …" runs in a pty (term.py) with R7's answers, when it is on R7's
// allowed list (lib.mjs terminalStep); anything else stops the loop for Jet. When the session started
// a run (an agent request id), its process has already ended; the loop waits for the request in the
// store, then tells the session what came back. The loop ends at "R7-DONE: …", at --max-turns, or at
// a step for Jet. Everything is logged in <work>/log; the result in <work>/results/feature-<n>.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FEATURES, R7_BRANCH } from './config.mjs';
import { pty, readEnv, runningRequests, terminalStep, terminalSteps, WT } from './lib.mjs';
import { parseRequests } from './nocontext.mjs';

export const DEVELOPER_BRIEF = `You are a developer on this web app: a Laravel API in backend/, a React frontend in frontend/, browser tests in e2e/. Your team works through MIRAI, an agent workflow installed in this repo; you have never used it before. What you may read about MIRAI: its guide at ${WT}/docs (start with README.md), and what /mirai and its commands tell you.

Take the request below from idea to merged code through MIRAI, as a real developer would: talk to MIRAI through /mirai in this session; MIRAI's agents write the documents, the tickets and the code.

Rules:
- Some steps need your own terminal (MIRAI says so, run_in_your_terminal). Never try to run them yourself: list each exact command on its own line as "TERMINAL: mirai …" and end your turn. The next message tells you what the terminal printed.
- Never edit code, tests or MIRAI's files by hand. Where MIRAI asks you to decide, decide as a sensible developer and say why in one line.
- While a run goes on (mirai_status says running), end your turn; you'll be told when it has finished.
- The integration branch is ${R7_BRANCH}. When the request is merged into it, or MIRAI stops where a person is needed for a real reason, end with one line: "R7-DONE: merged" or "R7-DONE: stopped <the reason>".`;

export function firstMessage(feature, request) {
  return `${DEVELOPER_BRIEF}\n\nHow to shape this one: ${feature.shape}\n\nThe request, from the product owner:\n\n## ${request.title}\n\n${request.body}`;
}

// The session's own "TERMINAL: mirai …" lines.
export const listedSteps = (reply) => [...String(reply).matchAll(/^\s*TERMINAL:\s*`?(mirai\s[^`\n]+?)`?\s*$/gm)].map((m) => m[1]);
export const doneLine = (reply) => (/^\s*R7-DONE:\s*(.+)$/m.exec(String(reply)) ?? [])[1]?.trim() ?? null;

// Waits for session request ids in the store (state done or lost). Read errors are retried, never
// fatal (a waiter that dies loses the night: feedback 2026-11-30).
export async function waitRequests(storeDir, ids, { hours = 10, everyMs = 30_000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now() } = {}) {
  const until = now() + hours * 3600_000;
  const out = {};
  for (const id of ids) {
    for (;;) {
      let s = null;
      try {
        s = JSON.parse(readFileSync(join(storeDir, 'agent-requests', `${id}.status`), 'utf8'));
      } catch {
        s = null;
      }
      if (s && ['done', 'lost'].includes(s.state)) {
        out[id] = { state: s.state, outcome: s.outcome ?? null, why: s.why ?? null, at: s.at ?? null };
        break;
      }
      if (now() > until) {
        out[id] = { state: 'still running', outcome: null };
        break;
      }
      await sleep(everyMs);
    }
  }
  return out;
}

// One feature's loop, with its effects injected (the tests drive it with fakes).
// `prior` and `message0`: a feature continued in its own session after a harness fix (dev.mjs
// --continue "<message>"): its earlier turns and steps kept, its end found again.
export async function runFeature({ n, request, maxTurns = 30, turn, terminal, wait, prior = null, message0 = null }) {
  const feature = FEATURES.find((f) => f.n === n);
  const res = prior ? { ...prior, needs_jet: [], done: null, continued: [...(prior.continued ?? []), { at: new Date().toISOString(), message: message0, after_turn: prior.turns.length }] } : { feature: n, covers: feature.covers, request: request.title, turns: [], terminal: [], needs_jet: [], waited: [], done: null };
  let message = message0 ?? firstMessage(feature, request);
  for (let t = 0; t < maxTurns; t += 1) {
    const r = await turn(message);
    res.turns.push({ seconds: r.seconds, ended_at: r.endedAt, code: r.code });
    const steps = [...terminalSteps(r.events), ...listedSteps(r.reply)].filter((s, i, a) => a.indexOf(s) === i);
    const notes = [];
    for (const s of steps) {
      const st = terminalStep(s);
      if (st.refused) {
        if (/placeholder/.test(st.refused)) notes.push(`Not run: "${s}" has a placeholder. Give the exact command as "TERMINAL: mirai …".`);
        else res.needs_jet.push(st.refused);
        continue;
      }
      const out = await terminal(st, res.terminal.length + 1);
      res.terminal.push({ command: `mirai ${st.argv.join(' ')}`, code: out.code, at: new Date().toISOString() });
      notes.push(`Terminal: mirai ${st.argv.join(' ')}\n${out.text.split('\n').slice(-25).join('\n')}`);
    }
    const ids = runningRequests(r.events).filter((id) => !res.waited.some((w) => w.request === id));
    if (ids.length) {
      const w = await wait(ids);
      for (const [id, v] of Object.entries(w)) {
        res.waited.push({ request: id, session_ended_at: r.endedAt, ...v });
        notes.push(`MIRAI's request ${id} has ended: ${v.state}${v.outcome ? `, ${v.outcome}` : ''}. Ask mirai_status for it, then go on.`);
      }
    }
    if (res.needs_jet.length) break;
    const done = doneLine(r.reply);
    if (done && !steps.length && !ids.length) {
      res.done = done;
      break;
    }
    message = notes.length ? notes.join('\n\n') : 'Go on with the next step. If MIRAI has nothing left for this request, end with the R7-DONE line.';
  }
  return res;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { probeHomes } = await import('./token.mjs');
  const { sessionTurn } = await import('./session.mjs');
  const args = process.argv.slice(2);
  const [work] = probeHomes(args.slice(0, 1));
  const n = Number(args[1]);
  if (![1, 2, 3].includes(n)) throw new Error('usage: dev.mjs <work> <1|2|3> [--max-turns N] [--wait-hours H] [--continue "<message>"]');
  const opt = (k, d) => (args.includes(k) ? Number(args[args.indexOf(k) + 1]) : d);
  const requests = parseRequests(readFileSync(join(work, 'requests', 'requests.md'), 'utf8'));
  const env = readEnv(work);
  process.env.TMPDIR = env.TMPDIR;
  const { openStore } = await import(`${WT}/src/store/home.js`);
  const storeDir = openStore({ cwd: join(work, 'repo'), env }).dir;
  const idFile = `session-f${n}`;
  const cont = args.includes('--continue') ? args[args.indexOf('--continue') + 1] : null;
  if (cont === null && existsSync(join(work, idFile))) throw new Error(`${join(work, idFile)} exists: feature ${n} has a session already (delete the file to start over, or --continue "<message>")`);
  if (cont !== null && !existsSync(join(work, idFile))) throw new Error(`--continue: feature ${n} has no session yet`);
  const prior = cont !== null ? JSON.parse(readFileSync(join(work, 'results', `feature-${n}.json`), 'utf8')) : null;
  const res = await runFeature({
    prior,
    message0: cont,
    n,
    request: requests[n - 1],
    maxTurns: opt('--max-turns', 30),
    turn: (m) => sessionTurn(work, m, { idFile }),
    terminal: (st, k) => pty(work, `f${n}-t${k}-${st.argv[0]}`, st.argv, { answers: st.answers, env: st.env === 'claude-config' ? { CLAUDE_CONFIG_DIR: join(work, 'claude-config') } : {} }),
    wait: (ids) => waitRequests(storeDir, ids, { hours: opt('--wait-hours', 10) }),
  });
  mkdirSync(join(work, 'results'), { recursive: true });
  writeFileSync(join(work, 'results', `feature-${n}.json`), `${JSON.stringify(res, null, 2)}\n`);
  console.log(`feature ${n}: ${res.done ?? (res.needs_jet.length ? `needs Jet: ${res.needs_jet.join('; ')}` : 'not done within the turns')}; ${res.turns.length} turns, ${res.terminal.length} terminal steps`);
}
