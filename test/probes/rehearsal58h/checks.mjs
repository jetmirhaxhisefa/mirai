// checks.mjs <work> | --dry-run
//
// 58h's pass conditions (config.mjs PASS), from the probe home after run.mjs: its store (journal, run
// logs, review records, agent requests), results/inputs-preview.json and results/run.json. Prints one
// line per check and writes <work>/results/checks.json. Read-only: it launches nothing and changes
// nothing. --dry-run: the same checks on two stand-in homes in memory (one that passes, one where
// the run ended at QA and the refusal never came), so their wording can be read; no home needed.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EPIC, FORCED, FORCED_CODE, HIGH, INITIATIVE, OLD_COUNT, PASS, SIZE, WT } from './config.mjs';

export const LENS_NAMES = ['blind-hunter', 'edge-cases', 'verification-gap', 'intent-alignment', 'security', 'architecture'];
const REFUSED_INPUTS = /bad-inputs|inputs-over-budget|inputs-too-large/;

// A text as the session or a pty saw it, JSON escapes undone and spaces collapsed, for "it says X".
export const norm = (t) => String(t ?? '').replace(/\\n/g, ' ').replace(/\\"/g, '"').replace(/\\u2019/g, '’').replace(/\s+/g, ' ');
// The refusal's three parts in a text: its why (the first 50 characters), its rule (the code) and its
// Next (the first 30 characters of stop_next), each found or not (pure).
export function showsRefusal(text, refusal) {
  const t = norm(text);
  const part = (s, n) => norm(s).trim().slice(0, n);
  return { why: Boolean(refusal?.why) && t.includes(part(refusal.why, 50)), rule: Boolean(refusal?.code) && t.includes(refusal.code), next: Boolean(refusal?.next) && t.includes(part(refusal.next, 30)) };
}

// The checks (pure). Each { name, ok, detail }.
export function checks58h({ preview, contextFiles = [], run, events = [], runs = [], review = null, requests = [] }) {
  const out = [];
  const add = (name, ok, detail = '') => out.push({ name, pass: PASS[name], ok: Boolean(ok), detail: String(detail).slice(0, 600) });
  const lensCounts = preview?.lenses ? Object.fromEntries(Object.entries(preview.lenses).map(([k, v]) => [k, v.files])) : {};
  add('inputs', preview?.ok && preview.shape?.documents === SIZE.documents && preview.shape?.adrs >= 7 && contextFiles.length === SIZE.context, `${preview?.shape?.documents ?? '?'} documents, ${preview?.shape?.adrs ?? '?'} ADRs, ${contextFiles.length} context files; lens files ${JSON.stringify(lensCounts)} (old count ${OLD_COUNT})`);
  const req = requests.find((r) => r?.args?.command === 'run' && JSON.stringify(r.args).includes(EPIC));
  add('started', req, req ? `request ${req.id ?? '?'} (command run, ${EPIC})` : 'no agent request of command run for the epic');
  const planOk = events.find((e) => e.type === 'approval' && e.kind === 'plan' && e.item === HIGH && e.decision === 'accepted');
  add('plan', planOk, planOk ? `approved at seq ${planOk.seq ?? '?'}` : `no approval of ${HIGH}'s plan`);
  const passes = review?.passes ?? {};
  const notReturned = LENS_NAMES.filter((n) => passes[n]?.state !== 'returned');
  add('lenses', review && notReturned.length === 0, review ? (notReturned.length ? `not returned: ${notReturned.map((n) => `${n} (${passes[n]?.state ?? 'missing'}${passes[n]?.why ? `: ${passes[n].why}` : ''})`).join(', ')}` : `all ${LENS_NAMES.length} returned`) : `no review record of ${HIGH}`);
  const hits = [...runs.flatMap((r) => r.lines.map((l) => [r.id, JSON.stringify(l)])), ...events.map((e) => ['journal', JSON.stringify(e)]), ['review', JSON.stringify(review ?? {})]].filter(([, t]) => REFUSED_INPUTS.test(t));
  add('noRefusedLaunch', hits.length === 0, hits.length ? hits.slice(0, 3).map(([w, t]) => `${w}: ${t.slice(0, 160)}`).join(' | ') : 'none');
  const qa = events.filter((e) => e.type === 'qa_run' && e.ticket === HIGH);
  add('qa', qa.some((e) => e.verdict === 'pass'), qa.length ? qa.map((e) => `round ${e.round}: ${e.verdict}`).join(', ') : 'no QA run');
  const landed = events.find((e) => e.type === 'landed' && e.ticket === HIGH);
  add('landed', landed, landed ? `landed by ${landed.by} in ${landed.epic}, MR ${landed.mr ?? '?'}` : 'no landed line');
  const r = run?.refusal ?? null;
  const fin = r ? runs.find((x) => x.id === r.run)?.lines.find((l) => l.event === 'run_finished') : null;
  add('refusedRun', r && fin && fin.stop_code === FORCED_CODE && fin.stop_why && fin.stop_next, r ? `run ${r.run}: stop_code ${fin?.stop_code ?? '?'}, stop_why ${fin?.stop_why ? `"${fin.stop_why.slice(0, 140)}"` : 'none'}, stop_next ${fin?.stop_next ? `"${fin.stop_next.slice(0, 100)}"` : 'none'}${run?.fallback ? ' (after the fallback start)' : ''}` : `no run ended refused at ${FORCED}`);
  const s = showsRefusal(run?.session_run_end, r);
  add('refusedSession', r && s.why && s.rule && s.next, r ? `why ${s.why}, rule ${s.rule}, Next ${s.next}` : 'no refusal');
  const c = showsRefusal(run?.cli_report, r);
  const cRule = r ? norm(run?.cli_report).includes(`(the rule: ${r.code})`) : false;
  const sr = showsRefusal(run?.session_report, r);
  add('refusedReport', r && c.why && cRule && c.next && sr.why && sr.rule, r ? `mirai report: why ${c.why}, "(the rule: ${r.code})" ${cRule}, Next ${c.next}; /mirai report: why ${sr.why}, rule ${sr.rule}, Next ${sr.next}` : 'no refusal');
  return out;
}

// The launches the rehearsal used and their share of the week (57's usageOf).
export function usageOf(runs) {
  const lines = runs.flatMap((r) => r.lines).filter((l) => l.event === 'agent_run');
  return { launches: lines.length, limit_share: Math.round(lines.reduce((s, l) => s + (typeof l.limit_share === 'number' ? l.limit_share : 0), 0) * 10) / 10, unmeasured: lines.filter((l) => l.limit_share_source === 'unknown').length, left_out_launches: lines.filter((l) => Array.isArray(l.inputs_left_out) && l.inputs_left_out.length).length };
}

const print = (rows) => {
  for (const x of rows) console.log(`${x.ok ? 'PASS' : 'FAIL'}  ${x.name}: ${x.detail}`);
  console.log(`58h rehearsal: ${rows.every((x) => x.ok) ? 'pass' : 'FAIL'} (${rows.filter((x) => x.ok).length}/${rows.length})`);
};

function standIn({ endsAtQa = false } = {}) {
  const refusal = { run: 'r-20261222-100000-1234', code: FORCED_CODE, why: `plan of ${FORCED}: ${FORCED} on the integration branch (docs/mirai/${INITIATIVE}/tickets/${FORCED}.md) isn't the file you approved`, next: `on the integration branch, read it and approve it as merged: mirai approve ${FORCED} --file docs/mirai/${INITIATIVE}/tickets/${FORCED}.md` };
  const said = `stopped: ${refusal.why} (the rule: ${refusal.code})\nNext: ${refusal.next}`;
  return {
    preview: { ok: true, shape: { documents: 29, adrs: 14 }, lenses: Object.fromEntries(LENS_NAMES.map((n) => [n, { files: n === 'blind-hunter' ? 3 : 36 }])) },
    contextFiles: Array.from({ length: 10 }, (_, i) => `c${i}.md`),
    requests: [{ id: 'q-20261222090000-aaaaaaaa', args: { command: 'run', ticket: EPIC } }],
    events: [{ type: 'approval', kind: 'plan', item: HIGH, decision: 'accepted', seq: 40 }, { type: 'qa_run', ticket: HIGH, round: 1, verdict: endsAtQa ? 'fail' : 'pass' }, ...(endsAtQa ? [] : [{ type: 'landed', by: 'machine', ticket: HIGH, epic: EPIC, mr: 70 }])],
    review: { passes: Object.fromEntries(LENS_NAMES.map((n) => [n, { state: 'returned' }])) },
    runs: endsAtQa ? [] : [{ id: refusal.run, lines: [{ event: 'agent_run', limit_share: 0.1 }, { event: 'run_finished', stop_code: refusal.code, stop_why: refusal.why, stop_next: refusal.next }] }],
    run: endsAtQa ? { refusal: null } : { refusal, session_run_end: JSON.stringify({ state: said }), session_report: said, cli_report: said },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  if (args.includes('--dry-run')) {
    console.log('dry run, stand-in home 1 (the run as it should go):');
    const a = checks58h(standIn());
    print(a);
    console.log('\ndry run, stand-in home 2 (QA failed; no landing, no refusal):');
    const b = checks58h(standIn({ endsAtQa: true }));
    print(b);
    process.exitCode = a.every((x) => x.ok) && !b.every((x) => x.ok) ? 0 : 1;
  } else {
    const { probeHomes } = await import('../rehearsal-r7/token.mjs');
    const { readEnv } = await import('../rehearsal-r7/lib.mjs');
    const [work] = probeHomes(args.slice(0, 1));
    const env = readEnv(work);
    process.env.TMPDIR = env.TMPDIR;
    const cwd = join(work, 'repo');
    const { openStore } = await import(`${WT}/src/store/home.js`);
    const { readJournal } = await import(`${WT}/src/store/journal.js`);
    const { readRunLog, runIds } = await import(`${WT}/src/store/run-log.js`);
    const { reviewPath } = await import(`${WT}/src/agent/review.js`);
    const store = openStore({ cwd, env });
    const read = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);
    const runs = runIds(store).map((id) => ({ id, lines: readRunLog(store, id).lines }));
    const reqDir = join(store.dir, 'agent-requests');
    const requests = existsSync(reqDir) ? readdirSync(reqDir).filter((f) => /\.(json|claimed)$/.test(f)).map((f) => ({ id: f.replace(/\.(json|claimed)$/, ''), ...read(join(reqDir, f)) })) : [];
    const { execFileSync } = await import('node:child_process');
    const contextFiles = execFileSync('/usr/bin/git', ['-C', cwd, 'ls-tree', '--name-only', 'HEAD', '.mirai/context/'], { env: { PATH: '/usr/bin:/bin', HOME: env.HOME } }).toString().split('\n').filter((p) => p.endsWith('.md'));
    const rows = checks58h({ preview: read(join(work, 'results', 'inputs-preview.json')), contextFiles, run: read(join(work, 'results', 'run.json')), events: readJournal(store).events, runs, review: read(reviewPath(store, HIGH, 1)), requests });
    print(rows);
    const usage = usageOf(runs);
    console.log(`usage: ${usage.launches} launches, ${usage.limit_share}% of the week (${usage.unmeasured} unmeasured); ${usage.left_out_launches} launch(es) with files left out by the fitter`);
    writeFileSync(join(work, 'results', 'checks.json'), `${JSON.stringify({ at: new Date().toISOString(), pass: rows.every((x) => x.ok), usage, checks: rows }, null, 2)}\n`);
    process.exitCode = rows.every((x) => x.ok) ? 0 : 1;
  }
}
