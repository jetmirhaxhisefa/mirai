// one.mjs '<json>': one plan of one ticket in a fresh home, started by compare.mjs from the code of one
// side (its own src/ and registry/). { id, ticket, out, tally, stop, deadline, dry, tokenHome }
//
// The home is a copy of the trial's repo and MIRAI store, wound back to the moment before that ticket's
// plan: the journal cut there, each ticket's status as its last line then says, the branches at their
// commits of then. The owner's approvals are the trial's own lines, copied as they are: nothing is
// signed here. This side's MIRAI is put in by `mirai init --refresh`, as a trial's refresh did. Then
// MIRAI's own runPlan, without the plan's check by a second agent (no `nextToken`): only the plan step.
import { execFileSync } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { runPlan } from '../../../src/agent/plan.js';
import { mintLaunchToken } from '../../../src/agent/requests.js';
import { launchInRun } from '../../../src/agent/run.js';
import { init } from '../../../src/install/init.js';
import { resolveClaude } from '../../../src/redteam/key.js';
import { readToken, writeToken } from '../../../src/sign/token.js';
import { openStore } from '../../../src/store/home.js';
import { readRunLog } from '../../../src/store/run-log.js';
import { newProbeHome } from '../home.mjs';
import { CASES, CLAUDE } from './cases.mjs';
import { guardToken, holdHome } from './token-file.mjs';

const o = JSON.parse(process.argv[2]);
const c = CASES[o.ticket];
const log = (l) => console.log(`[${o.id}] ${l}`);
const REAL = process.env.HOME;
const started = Date.now();
const keep = (name, value) => writeFileSync(join(o.out, name), typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`);

// ---- the trial, only read -----------------------------------------------------------------------
const trial = join(REAL, `.mirai-probes-${c.home}`);
const homes = join(trial, 'home/Library/Application Support/mirai');
const repoId = readdirSync(homes).find((n) => n.startsWith('mirai-sample-app-'));
const from = join(homes, repoId, 'store');
const lines = (f) => readFileSync(f, 'utf8').split('\n').filter(Boolean);
const record = lines(join(from, 'agent-runs', `${c.launch}.jsonl`)).map((l) => JSON.parse(l));
const at = record.find((e) => e.timestamp).timestamp;
// What the planner read then, by file name, from its own transcript (`cat -n` lines, whole files only).
const names = new Map(record.flatMap((e) => (Array.isArray(e.message?.content) ? e.message.content : [])).filter((x) => x.type === 'tool_use' && x.name === 'Read' && !x.input.offset && !x.input.limit).map((x) => [x.id, x.input.file_path]));
const readThen = new Map(record.flatMap((e) => (Array.isArray(e.message?.content) ? e.message.content : [])).filter((x) => x.type === 'tool_result' && typeof x.content === 'string' && names.get(x.tool_use_id)?.includes('/input/files/')).map((x) => [names.get(x.tool_use_id).split('/input/files/')[1], x.content.split('\n').map((l) => l.replace(/^\s*\d+\t/, '')).join('\n')]));
const indexThen = JSON.parse(readThen.get('index.json'));

// ---- the home -----------------------------------------------------------------------------------
const workdir = realpathSync(newProbeHome('keep-text', { base: o.dry ? tmpdir() : REAL }));
holdHome(workdir);
log(`home: ${workdir}`);
keep('home.txt', workdir); // compare.mjs drops the token there too, whatever happens here
const ended = new AbortController();
guardToken(workdir, { stop: () => ended.abort() });
setTimeout(() => { log('time is up'); ended.abort(); }, Math.max(0, o.deadline - Date.now())).unref();
const root = join(workdir, 'repo');
const home = join(workdir, 'home');
mkdirSync(home, { recursive: true, mode: 0o700 });
const env = { PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, USER: process.env.USER, LANG: 'C' };
if (!o.dry) {
  const token = readToken(JSON.parse(readFileSync(join(o.tokenHome, 'env.json'), 'utf8')));
  if (!token) throw new Error('no Claude login token');
  writeToken(env, token);
}
const genv = { PATH: '/usr/bin:/bin', HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_OPTIONAL_LOCKS: '0' };
const git = (...a) => execFileSync('/usr/bin/git', ['-c', 'user.email=p@example.invalid', '-c', 'user.name=p', ...a], { cwd: root, env: genv, encoding: 'utf8' }).trim();
mkdirSync(root);
git('init', '-q', '-b', c.branch);
git('fetch', '-q', '--no-tags', join(trial, 'repo'), '+refs/heads/*:refs/then/*', '+refs/remotes/origin/*:refs/then-origin/*');
const base = git('rev-parse', `${c.base}^{commit}`);
git('reset', '-q', '--hard', base);
if (c.tip) git('update-ref', `refs/heads/${c.epic}`, c.tip);
for (const r of git('for-each-ref', '--format=%(refname)', 'refs/then', 'refs/then-origin').split('\n')) git('update-ref', '-d', r);
// The address is part of the store's id. No host is given to runPlan, so nothing is fetched or pushed.
git('remote', 'add', 'origin', execFileSync('/usr/bin/git', ['-C', join(trial, 'repo'), 'remote', 'get-url', 'origin'], { env: genv, encoding: 'utf8' }).trim());
init({ cwd: root, env, refresh: true });
git('add', '-A');
if (git('status', '--porcelain')) git('commit', '-qm', 'MIRAI refresh', '--no-verify');

// ---- the store, wound back ------------------------------------------------------------------------
const to = join(home, 'Library/Application Support/mirai', repoId);
const dir = join(to, 'store');
const secret = (d) => mkdirSync(d, { recursive: true, mode: 0o700 });
const put = (f, text) => writeFileSync(f, text, { mode: 0o600 });
for (const d of ['locks', 'tickets']) secret(join(dir, d));
const journal = lines(join(from, 'journal.jsonl')).filter((l) => JSON.parse(l).ts < at);
const events = journal.map((l) => JSON.parse(l));
const last = events.at(-1).seq;
put(join(dir, 'journal.jsonl'), `${journal.join('\n')}\n`);
put(join(dir, 'seq'), `${last}\n`);
const branches = JSON.parse(readFileSync(join(from, 'branches.json'), 'utf8'));
put(join(dir, 'branches.json'), `${JSON.stringify({ ...branches, entries: branches.entries.filter((e) => e.seq <= last) }, null, 2)}\n`);
put(join(to, 'store.json'), `${JSON.stringify({ ...JSON.parse(readFileSync(join(homes, repoId, 'store.json'), 'utf8')), checkout: root }, null, 2)}\n`);
for (const n of ['setup.json', 'adr']) if (existsSync(join(from, n))) cpSync(join(from, n), join(dir, n), { recursive: true });
for (const t of new Set(events.filter((e) => e.type === 'status_written').map((e) => e.ticket))) {
  const s = events.findLast((e) => e.type === 'status_written' && e.ticket === t);
  secret(join(dir, 'tickets', t));
  // A ticket that had landed keeps its plan with that plan's check and approval; the others had none yet.
  if (t !== o.ticket && events.some((e) => e.type === 'landed' && e.ticket === t)) for (const n of ['plan.md', 'plan-approval.json', 'plan-check.json', 'plan-decisions.json']) if (existsSync(join(from, 'tickets', t, n))) cpSync(join(from, 'tickets', t, n), join(dir, 'tickets', t, n));
  put(join(dir, 'tickets', t, 'status.json'), `${JSON.stringify({ schema_version: 1, ticket: t, state: s.state, ...(s.park_reason ? { park_reason: s.park_reason } : {}), ...(s.note ? { note: s.note } : {}), seq: s.seq, written_at: s.ts.replace(/\.\d{3}Z$/, 'Z'), written_by: s.by }, null, 2)}\n`);
}
const store = openStore({ cwd: root, env });
if (existsSync(join(dir, 'tickets', o.ticket, 'plan.md'))) throw new Error(`${o.ticket} has a plan already`);

// ---- the run --------------------------------------------------------------------------------------
let fault = null; // a login, a usage limit or the set-up, not this run's text: compare.mjs stops for it
const FAULTS = ['usage-limit', 'env-fault', 'killed', 'refused'];
const OFFLINE = /extra folders are none, expected|API Error|ENOTFOUND/;
const online = async () => {
  for (let said = false; !o.dry && Date.now() < o.deadline && !ended.signal.aborted; said = true) {
    try { await lookup('api.anthropic.com'); return; } catch { if (!said) log('no network: waiting for it'); }
    await new Promise((ok) => setTimeout(ok, 10_000));
  }
};
let launches = 0;
const claim = (what) => {
  if (Date.now() >= o.deadline || ended.signal.aborted) return (fault = 'the test\'s time is up');
  for (let n = 1; n <= o.stop; n += 1) {
    try {
      writeFileSync(join(o.tally, String(n)), `${o.id}: ${what}\n`, { flag: 'wx' });
      launches += 1;
      log(`launch ${launches} (${n} of at most ${o.stop} in all): ${what}`);
      return null;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }
  return (fault = `the test's limit of ${o.stop} launches`);
};
// The planner's folder against the trial's: the same files, the same bytes; a difference stops the run
// before it costs anything. Two may differ: MIRAI's own template, and epic-now.json (kept, to be read).
const MAY = ['plan-template.md', 'epic-now.json'];
const compareInputs = (inputs) => {
  const then = new Map(indexThen.files.map((f) => [f.name, f.bytes]));
  const now = new Map(Object.entries(inputs).filter(([n]) => n !== 'index.json').map(([n, t]) => [n, Buffer.byteLength(t)]));
  const differs = [...new Set([...then.keys(), ...now.keys()])].filter((n) => then.get(n) !== now.get(n) || (readThen.has(n) && readThen.get(n).trimEnd() !== inputs[n].trimEnd()));
  keep('inputs.json', { files: Object.fromEntries(now), differs: differs.map((n) => ({ name: n, then: then.get(n) ?? null, now: now.get(n) ?? null })) });
  for (const n of differs.filter((x) => MAY.includes(x))) { keep(`${n}.now`, inputs[n] ?? ''); keep(`${n}.then`, readThen.get(n) ?? ''); }
  log(`inputs: ${now.size} files${differs.length ? `; not as in the trial: ${differs.join(', ')}` : ', as in the trial'}`);
  const bad = differs.filter((n) => !MAY.includes(n));
  if (bad.length) throw new Error(`the old state isn't rebuilt: ${bad.join(', ')}`);
};
const rounds = [];
const own = (n) => readFileSync(join(from, 'tickets', o.ticket, n), 'utf8');
const launch = async (l) => {
  if (!rounds.length) { try { compareInputs(l.inputs); } catch (err) { fault = err.message; throw err; } }
  if (!rounds.length) for (const [n, t] of Object.entries(l.inputs)) if (!['index.json', 'plan-template.md'].includes(n)) { mkdirSync(join(o.out, 'documents'), { recursive: true }); keep(join('documents', n), t); }
  if (!rounds.length && git('rev-parse', 'HEAD') !== (c.tip ?? git('rev-parse', c.branch))) throw new Error((fault = 'the checkout isn\'t the epic\'s code of then'));
  keep(`prompt-${rounds.length + 1}.txt`, l.prompt);
  await online();
  const why = claim(`${l.agent}, step ${l.step}`);
  if (why) return { outcome: 'ended', why };
  const { decisions, questions } = o.dry ? JSON.parse(own('plan-decisions.json')) : {};
  const done = await (o.dry ? async () => ({ outcome: 'ok', why: null, launchId: '20261231000000-00000000', line: {}, structured: { plan: own('plan.md'), decisions, questions } }) : launchInRun)(l).catch((err) => { fault = err.message; throw err; });
  if (FAULTS.includes(done.outcome) || (done.outcome !== 'ok' && OFFLINE.test(`${done.why} ${done.text ?? ''}`))) fault = `${done.outcome}: ${done.why} ${String(done.text ?? '').slice(0, 200)}`;
  rounds.push(done.structured ?? null);
  keep(`answer-${rounds.length}.json`, done.structured ?? { outcome: done.outcome, why: done.why });
  return done;
};
const checks = [];
const launchOptions = { claude: o.dry ? '/usr/bin/true' : resolveClaude(process.env, join(REAL, CLAUDE)).real, status: async () => ({ state: 'green', blocker_seen: null, changed: [] }), signal: ended.signal, hardSignal: ended.signal, hostOf: () => null, onCheck: (e) => { if (e.kind === 'check') { checks.push(e); log(`${e.name}: ${e.state}`); } } };
const r = await runPlan({ cwd: root, env, ticket: o.ticket, launchTokens: [mintLaunchToken(), mintLaunchToken()], launchOptions, launch }).catch((err) => ({ outcome: 'failed', why: err.message, problems: [] }));

// ---- what is kept ----------------------------------------------------------------------------------
const mine = join(dir, 'tickets', o.ticket);
const planned = existsSync(join(mine, 'plan.md'));
const words = planned ? readFileSync(join(mine, 'plan.md'), 'utf8').split(/\s+/).filter(Boolean).length : null;
for (const n of ['plan.md', 'plan-decisions.json', 'plan-lint.json']) if (existsSync(join(mine, n))) cpSync(join(mine, n), join(o.out, n));
const lastRound = rounds.at(-1) ?? {};
const ran = (existsSync(join(dir, 'runs')) ? readdirSync(join(dir, 'runs')) : []).flatMap((f) => { try { return readRunLog(store, f.replace(/\.jsonl$/, '')).lines; } catch { return []; } }).filter((l) => l.event === 'agent_run').map((l) => ({ step: l.step, model: l.model_used ?? l.model, claude_code: l.claude_code, minutes: l.minutes, cost_usd: l.cost_usd, outcome: l.outcome }));
const complete = ['waiting', 'auto-approved', 'bad-plan', 'parked'].includes(r.outcome) && planned && !fault;
// `first_round`: a question the first answer had; the second launch (a lint fix) may have dropped it.
keep('result.json', { id: o.id, ticket: o.ticket, complete, fault, outcome: r.outcome, why: r.why ?? null, words, launches, lint: checks, problems: r.problems, questions: lastRound.questions ?? [], first_round_questions: rounds[0]?.questions ?? [], decisions: (lastRound.decisions ?? []).length, waits_for_owner: (r.gate?.waits ?? []).map((w) => w.code), ran, minutes: Math.round((Date.now() - started) / 6000) / 10 });
log(`${r.outcome}${r.why ? `: ${r.why}` : ''}; ${words ?? 0} words, ${launches} launches, ${lastRound.questions?.length ?? 0} questions`);
process.exit(complete ? 0 : 1);
