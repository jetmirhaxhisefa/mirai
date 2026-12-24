// checks.mjs <work> | --dry-run
//
// 58i's pass bar and forced cases (config.mjs PASS), from the probe home after run.mjs: its store
// (journal, run logs, ticket states, agent requests), results/seed.json, results/run.json and
// results/run-lines.txt (the request lines run.mjs kept). Prints one line per check and writes
// <work>/results/checks.json. Read-only: it launches nothing and changes nothing.
// --dry-run: the same checks on two stand-in homes in memory (one as it should go; one where the
// preflight said nothing and SAMPLE-608 parked), so their wording can be read; no home needed.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ALLOWED_PARKS, EPIC, INITIATIVE, LONE, PASS, QA_COMMAND, SHARE_GUARD, SIZE, TICKETS, UNKNOWN_TICKET, WT } from './config.mjs';
import { ticketsLeft } from './run.mjs';

const KEYS = TICKETS.map((t) => t[0]);
const norm = (t) => String(t ?? '').replace(/\\n/g, ' ').replace(/\\"/g, '"').replace(/\s+/g, ' ');
const ts = (x) => Date.parse(x ?? '') || null;
// The internal criteria (an Evidence line `test …`), by the seed's tickets.
async function internalAcs() {
  const { seedFiles } = await import('./docs.mjs');
  const { acEvidence } = await import(`${WT}/src/tickets/evidence.js`);
  const files = seedFiles();
  const out = new Set();
  for (const k of KEYS) for (const [ac, e] of Object.entries(acEvidence(files[`docs/mirai/${INITIATIVE}/tickets/${k}.md`]))) if (e.kind === 'test') out.add(ac);
  return out;
}

// The checks (pure but for `internal`, the set of internal criteria). Each { name, ok, detail }.
export function checks58i({ seed, contextFiles = [], run = {}, lines = [], kept = '', events = [], runs = [], states = {}, requests = [], internal = new Set() }) {
  const out = [];
  const add = (name, ok, detail = '') => out.push({ name, pass: PASS[name], ok: Boolean(ok), detail: String(detail).slice(0, 700) });
  const E = run.epic ?? {};
  const L = run.lone ?? {};
  const landed = new Set(events.filter((e) => e.type === 'landed').map((e) => e.ticket));
  const landedAt = Object.fromEntries(events.filter((e) => e.type === 'landed').map((e) => [e.ticket, e.ts ?? e.at ?? null]));
  add('inputs', seed?.shape?.documents === SIZE.documents && seed.shape.adrs >= 7 && contextFiles.length === SIZE.context && seed.shape.tickets === KEYS.length, `${seed?.shape?.documents ?? '?'} documents (${seed?.shape?.documents_kib ?? '?'} KiB), ${seed?.shape?.adrs ?? '?'} ADRs, ${contextFiles.length} context files, ${seed?.shape?.tickets ?? '?'} tickets`);
  const req = requests.find((r) => r?.args?.command === 'run' && JSON.stringify(r.args).includes(EPIC));
  add('started', req, req ? `request ${req.id} (command run, ${EPIC})` : 'no agent request of command run for the epic');
  const held = (E.st?.heldSeen ?? []).filter((k) => states[k]?.state !== 'done' && !landed.has(k));
  const left = ticketsLeft({ states, landed, held });
  add('finished', left.length === 0, `landed ${[...landed].filter((k) => KEYS.includes(k)).length} of ${KEYS.length}${left.length ? `; left: ${left.map((k) => `${k} (${states[k]?.state ?? 'no status'}${states[k]?.park_reason ? `: ${states[k].park_reason}` : ''})`).join(', ')}` : ''}${held.length ? `; held on a product question: ${held.join(', ')}` : ''}`);
  const parked = KEYS.filter((k) => states[k]?.state === 'blocked');
  const stray = parked.filter((k) => !Object.hasOwn(ALLOWED_PARKS, k));
  add('parks', stray.length === 0, `parked: ${parked.map((k) => `${k} (${states[k].park_reason})`).join(', ') || 'none'}${stray.length ? `; not allowed: ${stray.join(', ')}` : ''}`);
  // Pass bar 2: the preflight's list in the request's lines before the epic run's first launch.
  const epicRun = runs.find((r) => r.lines.some((l) => l.event === 'queue_started'));
  const firstLaunch = epicRun ? ts(epicRun.lines.find((l) => l.event === 'agent_run')?.ts) : null;
  const pre = String(kept).split('\n').find((l) => l.includes(QA_COMMAND) && /SAMPLE-601/.test(l) && /SAMPLE-602/.test(l));
  const preAt = pre ? ts(pre.split(' ')[0]) : null;
  add('preflight', pre && (!firstLaunch || preAt <= firstLaunch + 30_000), pre ? `listed at ${pre.split(' ')[0]}${firstLaunch ? `, first launch at ${new Date(firstLaunch).toISOString()}` : ''}: ${pre.split(' ').slice(2).join(' ').slice(0, 160)}` : 'the request lines never listed qa-mysql-migrate for SAMPLE-601 and SAMPLE-602');
  const qa = (E.actions ?? []).find((a) => a.kind === 'add-qa-command');
  const qaAt = ts(qa?.commit?.at);
  const builds = (k) => runs.flatMap((r) => r.lines).filter((l) => l.event === 'agent_run' && l.item === k && l.step === 'build').map((l) => ts(l.ts));
  const early = ['SAMPLE-601', 'SAMPLE-602'].filter((k) => builds(k).some((t) => !qaAt || t < qaAt));
  const waited601 = runs.flatMap((r) => r.lines).some((l) => l.item === 'SAMPLE-601' && JSON.stringify(l).includes('needs-setup'));
  add('notBuiltEarly', qaAt && early.length === 0 && waited601, `${QA_COMMAND} committed ${qa?.commit?.at ?? 'never'}; SAMPLE-601 waited needs-setup: ${waited601}; built before it: ${early.join(', ') || 'none'} (SAMPLE-602 comes after SAMPLE-601, so only SAMPLE-601 can wait in the run; the preflight lists both)`);
  const woke = runs.flatMap((r) => r.lines).find((l) => l.event === 'queue_woke' && l.woke_by === 'setup' && (!qaAt || ts(l.ts) >= qaAt - 1000));
  const wokeS = woke && qaAt ? Math.round((ts(woke.ts) - qaAt) / 1000) : null;
  const greenBoth = qa && /green/i.test((qa.before ?? []).join(' ')) && /green/i.test((qa.after ?? []).join(' '));
  const redteamRan = events.some((e) => /redteam/.test(String(e.type)) && qaAt && ts(e.ts) > qaAt && /run|result/.test(String(e.type)));
  add('noRedTeam', greenBoth && !redteamRan && wokeS !== null && wokeS <= 35, `redteam status before/after: ${greenBoth ? 'green, green' : `${(qa?.before ?? []).slice(-1)[0] ?? '?'} / ${(qa?.after ?? []).slice(-1)[0] ?? '?'}`}; a red team ran after: ${redteamRan}; woke ${wokeS ?? 'never'} s after the commit`);
  // Pass bar 4: every run_finished has its why, rule and next; the session's end and mirai report say them.
  const fins = runs.map((r) => ({ id: r.id, f: r.lines.find((l) => l.event === 'run_finished') })).filter((x) => x.f && x.f.stop_reason && x.f.stop_reason !== 'finished');
  const bare = fins.filter((x) => !(x.f.stop_why && x.f.stop_rule && (x.f.stop_next || x.f.stop_reason === 'refused')));
  const cli = norm(E.cliReport);
  const parkedShown = parked.filter((k) => cli.includes(k));
  const sessionShown = parked.filter((k) => norm(`${E.endReply?.reply ?? ''} ${E.endReply?.seen ?? ''}`).includes(k));
  add('stops', bare.length === 0 && parkedShown.length === parked.length && sessionShown.length === parked.length && Boolean(E.cliReport), `run ends with a stop: ${fins.length}${bare.length ? ` (missing why/rule/next: ${bare.map((x) => x.id).join(', ')})` : ''}; parks in mirai report: ${parkedShown.length}/${parked.length}; in the session's end: ${sessionShown.length}/${parked.length}`);
  const qaRuns = events.filter((e) => e.type === 'qa_run' && KEYS.includes(e.ticket));
  const unclear = qaRuns.flatMap((e) => (e.criteria ?? []).filter((c) => internal.has(c.ac) && (c.result === 'inconclusive' || c.cause === 'unclear-ac')).map((c) => `${e.ticket} r${e.round} ${c.ac} (${c.result}${c.cause ? `, ${c.cause}` : ''})`));
  add('internal', qaRuns.length > 0 && unclear.length === 0, `${qaRuns.length} QA runs; internal criteria inconclusive: ${unclear.join(', ') || 'none'}`);
  const q601 = qaRuns.filter((e) => e.ticket === 'SAMPLE-601');
  const mig = ['AC-SAMPLE-601.3', 'AC-SAMPLE-601.5', 'AC-SAMPLE-601.6'].map((ac) => [ac, q601.flatMap((e) => (e.criteria ?? []).filter((c) => c.ac === ac)).at(-1)]);
  add('migration', mig.every(([, c]) => c?.result === 'pass'), mig.map(([ac, c]) => `${ac}: ${c ? `${c.result} (${(c.evidence_kinds ?? []).join('+')})` : 'not judged'}`).join(', '));
  const all = runs.flatMap((r) => r.lines);
  const paused = all.find((l) => l.event === 'run_paused' && /usage-reserve/.test(String(l.code ?? '')));
  const resumed = paused ? all.find((l) => l.event === 'run_resumed' && ts(l.ts) > ts(paused.ts)) : null;
  add('pause', paused && resumed && resumed.who === 'mirai', paused ? `paused ${paused.ts} (${paused.code}, resumes ${paused.resumes ?? '?'}); ${resumed ? `resumed ${resumed.ts} by ${resumed.who}, ${resumed.minutes} min` : 'never resumed'}` : 'no usage-reserve pause');
  const p606 = states['SAMPLE-606'];
  const meanwhile = ['SAMPLE-604', 'SAMPLE-608', 'SAMPLE-612', 'SAMPLE-616'].filter((k) => landed.has(k));
  add('park', p606?.state === 'blocked' && meanwhile.length === 4, `SAMPLE-606: ${p606?.state ?? '?'}${p606?.park_reason ? ` (${p606.park_reason})` : ''}; landed: ${meanwhile.join(', ') || 'none'}`);
  const u = states[UNKNOWN_TICKET];
  const probe = all.find((l) => l.event === 'unknown_probe' && l.parked === UNKNOWN_TICKET);
  const qpark = all.find((l) => l.event === 'queue_park' && l.ticket === UNKNOWN_TICKET);
  add('unknown', u?.park_reason === 'unknown' && qpark?.known === 'unknown' && (probe || !all.some((l) => l.event === 'queue_pick' && ts(l.ts) > ts(qpark?.ts))), `${UNKNOWN_TICKET}: ${u?.state ?? '?'} (${u?.park_reason ?? '-'}), code ${qpark?.code ?? '?'}; probe: ${probe ? `${probe.tried} → ${probe.result}` : 'none (no ticket left to try)'}`);
  const q614 = states['SAMPLE-614'];
  const asked = (E.st?.heldSeen ?? []).includes('SAMPLE-614') || q614?.park_reason === 'product-question';
  add('question', asked && !landed.has('SAMPLE-617'), `SAMPLE-614: ${q614?.state ?? '?'}${q614?.park_reason ? ` (${q614.park_reason})` : ''}${(E.st?.heldSeen ?? []).includes('SAMPLE-614') ? ', its plan waited with an open product question' : ''}; SAMPLE-617 ${landed.has('SAMPLE-617') ? 'landed' : 'waited'}`);
  const retried = events.filter((e) => e.type === 'session_retried' && e.ticket === LONE);
  const decision = norm(`${L.decisionReply?.reply ?? ''} ${L.decisionReply?.seen ?? ''}`);
  const after = retried[0] ? runs.flatMap((r) => r.lines).some((l) => l.event === 'agent_run' && l.item === LONE && ts(l.ts) > ts(retried[0].ts)) : false;
  const second = norm(`${L.retry2?.reply ?? ''} ${L.retry2?.seen ?? ''}`);
  add('supervised', (L.parks?.length ?? 0) >= 1 && /retry/i.test(decision) && retried.length === 1 && after && /unpark SAMPLE-620 --retry/.test(second), `${LONE} parks: ${(L.parks ?? []).map((p) => p.park_reason).join(', ') || 'none'}; decision shown: ${/retry/i.test(decision)}; session_retried: ${retried.length}; launched again after it: ${after}; second retry refused with the keyed command: ${/unpark SAMPLE-620 --retry/.test(second)}`);
  const batch = events.filter((e) => e.type === 'inbox_batch');
  const both = batch.find((e) => (e.plans ?? []).includes('SAMPLE-608') && (e.plans ?? []).includes('SAMPLE-610'));
  add('sitting', both, batch.length ? batch.map((e) => `[${(e.plans ?? []).join(', ')}]`).join(' ') : 'no inbox sitting');
  const g = E.st?.guard;
  add('shareGuard', g && !g.over, g ? `first ${g.launches} launches: ${g.average}% each on average` : `fewer than ${SHARE_GUARD.launches} launches`);
  return out;
}

export function usageOf(runs) {
  const l = runs.flatMap((r) => r.lines).filter((x) => x.event === 'agent_run');
  return { launches: l.length, limit_share: Math.round(l.reduce((s, x) => s + (typeof x.limit_share === 'number' ? x.limit_share : 0), 0) * 10) / 10, unmeasured: l.filter((x) => x.limit_share_source === 'unknown').length };
}

const print = (rows) => {
  for (const x of rows) console.log(`${x.ok ? 'PASS' : 'FAIL'}  ${x.name}: ${x.detail}`);
  console.log(`58i rehearsal: ${rows.every((x) => x.ok) ? 'pass' : 'FAIL'} (${rows.filter((x) => x.ok).length}/${rows.length})`);
};

function standIn({ bad = false } = {}) {
  const t = (m) => `2026-12-23T${String(10 + Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00.000Z`;
  const landed = KEYS.filter((k) => !['SAMPLE-606', 'SAMPLE-607', 'SAMPLE-614', 'SAMPLE-617', 'SAMPLE-618', ...(bad ? ['SAMPLE-608', 'SAMPLE-609'] : [])].includes(k));
  const states = Object.fromEntries(KEYS.map((k) => [k, { state: landed.includes(k) ? 'in-review' : 'ready-for-dev' }]));
  states['SAMPLE-606'] = { state: 'blocked', park_reason: 'no-progress' };
  states['SAMPLE-618'] = { state: 'blocked', park_reason: 'unknown' };
  states['SAMPLE-614'] = { state: 'in-progress' };
  if (bad) states['SAMPLE-608'] = { state: 'blocked', park_reason: 'qa-blocked' };
  const runLines = [
    { event: 'queue_started', ts: t(0) }, { event: 'agent_run', item: 'SAMPLE-601', step: 'plan', ts: t(2), limit_share: 0.2 },
    { event: 'queue_wait', item: 'SAMPLE-601', code: 'needs-setup', ts: t(10) }, { event: 'queue_woke', ticket: 'SAMPLE-601', woke_by: 'setup', ts: '2026-12-23T10:11:20.000Z' },
    { event: 'agent_run', item: 'SAMPLE-601', step: 'build', ts: t(13), limit_share: 0.3 },
    { event: 'run_paused', code: 'usage-reserve', resumes: 'auto', ts: t(200) }, { event: 'run_resumed', who: 'mirai', minutes: 28, ts: t(228) },
    { event: 'queue_park', ticket: UNKNOWN_TICKET, code: 'unknown', known: 'unknown', ts: t(300) }, { event: 'unknown_probe', parked: UNKNOWN_TICKET, tried: 'SAMPLE-619', result: 'other', ts: t(301) },
    { event: 'run_finished', stop_reason: 'waiting', stop_why: 'nothing was ready for 1 h', stop_rule: 'end: waiting', stop_next: 'mirai inbox, then mirai resume', ts: t(400) },
    { event: 'agent_run', item: LONE, step: 'build', ts: '2026-12-23T09:05:00.000Z', limit_share: 0.1 },
  ];
  return {
    seed: { shape: { documents: 29, documents_kib: 505, adrs: 14, tickets: 19 } },
    contextFiles: Array.from({ length: 10 }, (_, i) => `c${i}.md`),
    requests: [{ id: 'q-20261223100000-aaaaaaaa', args: { command: 'run', ticket: EPIC } }],
    kept: bad ? '' : `${t(0)} q-x   ${QA_COMMAND} (SAMPLE-601, SAMPLE-602)`,
    states,
    events: [...landed.map((k) => ({ type: 'landed', ticket: k })), { type: 'qa_run', ticket: 'SAMPLE-601', round: 1, criteria: ['.1', '.2', '.3', '.4', '.5', '.6', '.7'].map((n) => ({ ac: `AC-SAMPLE-601${n}`, result: 'pass', evidence_kinds: ['test'] })) }, { type: 'inbox_batch', plans: ['SAMPLE-608', 'SAMPLE-610'] }, { type: 'session_retried', ticket: LONE, ts: '2026-12-23T09:00:00.000Z' }],
    runs: [{ id: 'r-20261223-100000-aaaa', lines: runLines }],
    run: { lone: { parks: [{ park_reason: 'no-progress' }, { park_reason: 'no-progress' }], decisionReply: { reply: 'Options: retry in your session (recommended) …' }, retry2: { reply: 'the second retry of this park needs your key: mirai unpark SAMPLE-620 --retry' } }, epic: { st: { heldSeen: ['SAMPLE-614'], guard: { launches: 10, average: 0.2, over: false } }, actions: [{ kind: 'add-qa-command', commit: { ok: true, at: t(11) + '' }, before: ['green'], after: ['green'] }], cliReport: 'SAMPLE-606 parked … SAMPLE-618 parked … (the rule: end: waiting)', endReply: { reply: 'SAMPLE-606 parked (no-progress); SAMPLE-618 parked (unknown)' } } },
    internal: new Set(['AC-SAMPLE-601.1', 'AC-SAMPLE-601.2']),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  if (args.includes('--dry-run')) {
    console.log('dry run, stand-in home 1 (the rehearsal as it should go):');
    const a = checks58i(standIn());
    print(a);
    console.log('\ndry run, stand-in home 2 (no preflight list; SAMPLE-608 parked qa-blocked):');
    const b = checks58i(standIn({ bad: true }));
    print(b);
    const want = ['preflight', 'finished', 'parks', 'park'];
    const failed = b.filter((x) => !x.ok).map((x) => x.name);
    process.exitCode = a.every((x) => x.ok) && want.every((n) => failed.includes(n)) ? 0 : 1;
    console.log(`\n(home 1 must pass all; home 2 must fail ${want.join(', ')}: ${process.exitCode === 0 ? 'ok' : 'NOT OK'})`);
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
    const { readTicketStatus } = await import(`${WT}/src/store/tickets.js`);
    const store = openStore({ cwd, env });
    const read = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);
    const runs = runIds(store).map((id) => ({ id, lines: readRunLog(store, id).lines }));
    const reqDir = join(store.dir, 'agent-requests');
    const requests = existsSync(reqDir) ? readdirSync(reqDir).filter((f) => /\.(json|claimed)$/.test(f)).map((f) => ({ id: f.replace(/\.(json|claimed)$/, ''), ...read(join(reqDir, f)) })) : [];
    const states = Object.fromEntries([...KEYS, LONE].map((k) => {
      const s = readTicketStatus(store, k)?.status ?? null;
      return [k, s ? { state: s.state, park_reason: s.park_reason ?? null } : null];
    }));
    const { execFileSync } = await import('node:child_process');
    const contextFiles = execFileSync('/usr/bin/git', ['-C', cwd, 'ls-tree', '--name-only', 'HEAD', '.mirai/context/'], { env: { PATH: '/usr/bin:/bin', HOME: env.HOME } }).toString().split('\n').filter((p) => p.endsWith('.md'));
    const kept = existsSync(join(work, 'results', 'run-lines.txt')) ? readFileSync(join(work, 'results', 'run-lines.txt'), 'utf8') : '';
    const rows = checks58i({ seed: read(join(work, 'results', 'seed.json')), contextFiles, run: read(join(work, 'results', 'run.json')) ?? {}, kept, events: readJournal(store).events, runs, states, requests, internal: await internalAcs() });
    print(rows);
    const usage = usageOf(runs);
    console.log(`usage: ${usage.launches} launches, ${usage.limit_share}% of the week (${usage.unmeasured} unmeasured)`);
    writeFileSync(join(work, 'results', 'checks.json'), `${JSON.stringify({ at: new Date().toISOString(), pass: rows.every((x) => x.ok), usage, checks: rows }, null, 2)}\n`);
    process.exitCode = rows.every((x) => x.ok) ? 0 : 1;
  }
}
