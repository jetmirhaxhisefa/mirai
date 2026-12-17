// checks.mjs <r7 home> [--arm <57-before home>]: R7's pass conditions (config.mjs PASS), from the
// probe home's store and logs, after the 3 features. Prints one line per check and writes
// <work>/results/checks.json. Read-only: it launches nothing and changes nothing.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { catchRate } from '../calibration57/compare.mjs';

export const E2E_LABEL = 'Ivy\'s e2e test';
export const B1_FILE = 'context-conventions-backend.md';

// F152: the session's run request (feature 1), its run, and both epic tickets landed after the
// session had ended. `request`: { id, created_at, args }; `runs`: [{ id, lines }]; `sessionEndedAt`.
export function f152({ request, runs, sessionEndedAt }) {
  if (!request) return { pass: false, why: 'no session request was waited for in feature 1' };
  if (request.args?.command !== 'run') return { pass: false, why: `the session's request was ${request.args?.command ?? 'unknown'}, not run` };
  const t0 = Date.parse(request.created_at);
  const run = runs.find((r) => r.lines.some((l) => l.event === 'queue_started') && Date.parse(r.lines[0]?.ts) >= t0 - 1000);
  if (!run) return { pass: false, why: 'no queue run started after the session\'s request' };
  const ended = Date.parse(sessionEndedAt);
  const landed = run.lines.filter((l) => l.event === 'land' && l.outcome === 'landed');
  const after = landed.filter((l) => Date.parse(l.ts) > ended);
  const fin = run.lines.find((l) => l.event === 'run_finished');
  const pass = after.length >= 2 && landed.length === after.length;
  return { pass, run: run.id, landed: landed.map((l) => l.ticket), landed_after_session_ended: after.length, stop_reason: fin?.stop_reason ?? null, why: pass ? null : `${after.length} of ${landed.length} landed after the session ended (2 needed)` };
}

// B2: every queue run ended with run_finished, and its saved report came before its run-ended
// notification. `notified`: journal lines of type notified (seq, event).
export function b2({ runs, notified }) {
  const queue = runs.filter((r) => r.lines.some((l) => l.event === 'queue_started'));
  const rows = queue.map((r) => {
    const fin = r.lines.find((l) => l.event === 'run_finished');
    const saved = r.lines.filter((l) => l.event === 'report_saved' && l.partial === false).at(-1)?.seq;
    const note = notified.find((e) => e.event === 'run-ended' && fin && e.seq > fin.seq)?.seq;
    return { run: r.id, finished: Boolean(fin), stop_reason: fin?.stop_reason ?? null, stop_code: fin?.stop_code ?? null, error: fin?.stop_reason === 'error' || fin?.stop_code === 'unexpected-error' ? { stop_code: fin.stop_code ?? null, code: fin.error_code ?? null, where: fin.error_where ?? null, honest: fin.stop_reason === 'error' && fin.stop_code === 'unexpected-error' && typeof fin.error_where === 'string' } : null, ordered: Boolean(fin && saved && note && fin.seq < saved && saved < note) };
  });
  // 56b-3/56b-5: an unexpected error ends as stop_reason error, stop_code unexpected-error, with error_where.
  return { pass: rows.length > 0 && rows.every((x) => x.finished && x.ordered && (!x.error || x.error.honest)), runs: rows, errors_seen: rows.filter((x) => x.error).length };
}

// F164: the review-mr packet's "Ivy's e2e test" in any log of feature 2 (the session's and the terminal's).
export function f164(texts) {
  const hit = texts.find(([, t]) => t.includes(E2E_LABEL));
  return { pass: Boolean(hit), where: hit?.[0] ?? null };
}

// B1: MIRAI's own input builder (the code every plan, build and review launch uses) on an R7
// ticket at the integration commit. 56b-1 names the file context-conventions-<service>.md.
export async function b1({ wt, cwd, env, tickets }) {
  const { planInputs, CONTEXT_CONVENTIONS_FILE } = await import(`${wt}/src/agent/inputs.js`);
  const { snapshot, trustedConfig, trustedRegistry } = await import(`${wt}/src/trust/snapshot.js`);
  const { openStore } = await import(`${wt}/src/store/home.js`);
  const store = openStore({ cwd, env });
  const trust = snapshot({ cwd, env });
  const out = [];
  for (const id of tickets) {
    let plan = null;
    try {
      plan = readFileSync(join(store.dir, 'tickets', id, 'plan.md'), 'utf8');
    } catch {
      plan = null;
    }
    for (const [step, p] of [['plan', null], ['build and review', plan]]) {
      if (step !== 'plan' && p === null) continue;
      try {
        // As build.js calls it: the store's checkout and git env, the trusted base, and the trusted
        // registry (without it, 56b leaves the conventions out: R7's first check run, 2026-12-17).
        const r = planInputs({ root: store.checkout, env: store.gitEnv, commit: trust.baseSha, ticketId: id, config: trustedConfig(trust), store, plan: p, registry: trustedRegistry(trust) });
        const names = Object.keys(r.inputs);
        const left = (r.index.left_out ?? []).filter((x) => /conventions/.test(x.path)).map((x) => `${x.path}: ${x.why}`);
        out.push({ ticket: id, step, given: names.includes(B1_FILE), files: names.filter((x) => CONTEXT_CONVENTIONS_FILE.test(x)), ...(left.length ? { left_out: left } : {}) });
      } catch (err) {
        // A ticket not on the integration branch (its docs never merged) has no launch inputs.
        if (err.code === 'no-ticket') out.push({ ticket: id, step, given: null, skipped: 'not on the integration branch' });
        else out.push({ ticket: id, step, given: false, error: String(err.message).slice(0, 200) });
      }
    }
  }
  const counted = out.filter((x) => x.given !== null);
  return { pass: counted.length > 0 && counted.every((x) => x.given), rows: out };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
  const { probeHomes } = await import('./token.mjs');
  const args = process.argv.slice(2);
  const [work] = probeHomes(args.slice(0, 1));
  const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
  process.env.TMPDIR = env.TMPDIR;
  const cwd = join(work, 'repo');
  const { openStore } = await import(`${WT}/src/store/home.js`);
  const { readRunLog, runIds } = await import(`${WT}/src/store/run-log.js`);
  const { readJournal } = await import(`${WT}/src/store/journal.js`);
  const store = openStore({ cwd, env });
  const runs = runIds(store).map((id) => ({ id, lines: readRunLog(store, id).lines }));
  const res = (n) => (existsSync(join(work, 'results', `feature-${n}.json`)) ? JSON.parse(readFileSync(join(work, 'results', `feature-${n}.json`), 'utf8')) : null);
  const f1 = res(1);
  // The session's first `run` request of feature 1 (its earlier requests are the documents').
  const readReq = (id) => {
    for (const ext of ['claimed', 'json']) {
      const p = join(store.dir, 'agent-requests', `${id}.${ext}`);
      if (existsSync(p)) return JSON.parse(readFileSync(p, 'utf8'));
    }
    return null;
  };
  let w = null;
  let request = null;
  for (const x of f1?.waited ?? []) {
    const r = readReq(x.request);
    if (r?.args?.command === 'run') {
      w = x;
      request = r;
      break;
    }
  }
  const out = {};
  out.F152 = f152({ request, runs, sessionEndedAt: w?.session_ended_at ?? null });
  const logs = readdirSync(join(work, 'log')).filter((f) => f.endsWith('.txt')).map((f) => [f, readFileSync(join(work, 'log', f), 'utf8')]);
  out.F164 = f164(logs);
  const tickets = existsSync(join(store.dir, 'tickets')) ? readdirSync(join(store.dir, 'tickets')).filter((t) => /^SAMPLE-\d+$/.test(t)) : [];
  out.B1 = await b1({ wt: WT, cwd, env, tickets });
  out.B2 = b2({ runs, notified: readJournal(store).events.filter((e) => e.type === 'notified') });
  const armAt = args.indexOf('--arm');
  if (armAt >= 0) {
    const [arm] = probeHomes([args[armAt + 1]]);
    const files = readdirSync(join(arm, 'results')).filter((f) => /^arm-before-.*\.json$/.test(f)).sort();
    const a = files.length ? JSON.parse(readFileSync(join(arm, 'results', files.at(-1)), 'utf8')) : null;
    out.catchRate = a ? { pass: catchRate(a).total > 0, ...catchRate(a), file: join(arm, 'results', files.at(-1)) } : { pass: false, why: 'no arm-before result in the arm home' };
  } else out.catchRate = { pass: false, why: 'no --arm home given' };
  writeFileSync(join(work, 'results', 'checks.json'), `${JSON.stringify(out, null, 2)}\n`);
  for (const [k, v] of Object.entries(out)) console.log(`${v.pass ? 'ok  ' : 'FAIL'} ${k}${v.why ? `: ${v.why}` : ''}${k === 'catchRate' && v.total ? `: caught ${v.caught} of ${v.total}` : ''}`);
  process.exitCode = Object.values(out).every((v) => v.pass) ? 0 : 1;
}
